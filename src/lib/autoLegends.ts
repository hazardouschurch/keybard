import { useSyncExternalStore } from "react";
import { LAYOUTS, isStructuralToken, tokenText } from "@/components/Keyboards/layouts";
import { isMacOS } from "@/lib/platform";
import { isKnownLayout, isOsLayoutId, layoutForOsId, layoutLabel, loadOsLayouts, onOsLayoutsRegistered, osLayoutsLoaded, OS_LAYOUT_ITEMS } from "@/lib/osLayouts";

/**
 * Key legends: Automatic. The legends follow the keyboard layout the computer is using right now.
 *
 * Who knows the layout, best first:
 *  1. Keybard Overlay, which reads the layout of the window in front (Windows; Linux on X11).
 *  2. The browser's keyboard map (navigator.keyboard.getLayoutMap, Chromium only).
 *  3. Nobody: keys show English (US), and Settings says so.
 */
export const AUTO_LAYOUT = "auto";

/**
 * The layouts Automatic may pick: each one's base and Shift rows were checked against the
 * Windows layout tables (ToUnicodeEx on every key, both levels, and the AltGr level where a layout
 * has one). Arabic's Shift row is not right yet, and the placeholders that borrow another layout's
 * rows were not checked.
 */
export const AUTO_LAYOUT_IDS = ["us", "us_intl", "uk", "german", "french", "spanish", "italian", "br", "danish", "swedish", "norwegian", "swiss", "russian"] as const;
const AUTO_SET = new Set<string>(AUTO_LAYOUT_IDS);
/** Automatic may pick a checked hand-written layout or any generated one (read from the OS itself, osLayouts.ts). */
export const isAutoLayoutId = (id: unknown): id is string => typeof id === "string" && (AUTO_SET.has(id) || isOsLayoutId(id));

/** The layout an Overlay reading names: its layoutId, else Keybard's own match for its OS layout id (KLID or xkb). */
function overlayLayoutId(overlay: OsLayout): string | null {
    return isAutoLayoutId(overlay.layoutId) ? overlay.layoutId : layoutForOsId(overlay.id);
}

/** What Keybard Overlay reports about the computer's layout (its snapshot's osLayout). */
export interface OsLayout {
    /** false: this computer doesn't tell apps its layout (macOS, Wayland). */
    available: boolean;
    /** The Keybard layout for it, or null when Keybard has no legends for it. */
    layoutId?: string | null;
    /** The computer's own name for the layout, such as "Japanese". */
    name?: string | null;
    /** Windows: the keyboard layout ID, such as 00000407. Linux: the xkb layout, such as de. */
    id?: string | null;
}

export interface KeyLegendsStatus {
    /** The layout the keys show. */
    layoutId: string;
    /** Where it came from: the Overlay, the browser, the user's choice, or nothing (US). */
    source: "overlay" | "browser" | "chosen" | "none";
    /** One plain sentence for Settings. Empty for a chosen layout. */
    text: string;
}

const label = layoutLabel;

/**
 * What the browser's keyboard map says: a layout id, null for no layout Keybard has, or `unsure` when it
 * comes close to more than one (Mac British reads almost like US) or to a Windows layout on a Mac,
 * whose own layouts differ from the Windows tables Keybard's legends follow.
 */
export type BrowserLayout = string | null | { unsure: string[] };

/**
 * The layout the keys show for a Key legends choice.
 * overlay: what a connected Keybard Overlay reports (undefined: none connected, or an older one).
 * browser: what the browser's keyboard map matched (undefined: not known; null: no layout matched).
 */
export function resolveKeyLegends(choice: string, overlay?: OsLayout | null, browser?: BrowserLayout): KeyLegendsStatus {
    if (choice !== AUTO_LAYOUT) {
        const layoutId = isKnownLayout(choice) ? choice : "us";
        const text = overlay && !overlay.available
            ? "Automatic doesn't work on this computer because it doesn't tell apps its keyboard layout."
            : "";
        return { layoutId, source: "chosen", text };
    }
    if (overlay?.available) {
        const found = overlayLayoutId(overlay);
        if (found) {
            return { layoutId: found, source: "overlay", text: `Your computer is using ${label(found)}, so keys show ${label(found)}.` };
        }
        const name = overlay.name?.trim();
        return {
            layoutId: "us", source: "overlay",
            text: name
                ? `Keybard has no key legends for ${name} yet, so keys show English (US).`
                : "Keybard has no key legends for your computer's keyboard layout yet, so keys show English (US).",
        };
    }
    if (isAutoLayoutId(browser)) {
        return { layoutId: browser, source: "browser", text: `Your computer is using ${label(browser)}, so keys show ${label(browser)}.` };
    }
    if (browser && typeof browser === "object") {
        // Many layouts can come close: name three at most.
        const names = browser.unsure.slice(0, 3).map(label);
        const which = names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0];
        return {
            layoutId: "us", source: "browser",
            text: names.length
                ? `Keybard can't be sure your computer uses ${which}, so keys show English (US). Choose your layout to change that.`
                : "Keybard can't be sure which keyboard layout your computer uses, so keys show English (US). Choose your layout to change that.",
        };
    }
    if (browser === null) {
        return { layoutId: "us", source: "browser", text: "Keybard has no key legends for your computer's keyboard layout yet, so keys show English (US)." };
    }
    return {
        layoutId: "us", source: "none",
        text: "Keybard can't tell which keyboard layout your computer uses, so keys show English (US). Choose your layout to change that.",
    };
}

/** The layout Keybard Overlay's own page draws for its configured layoutId. */
export function overlayLayoutFor(configLayout: string | undefined, osLayout?: OsLayout | null): string {
    if (configLayout !== AUTO_LAYOUT) return configLayout && isKnownLayout(configLayout) ? configLayout : "us";
    return (osLayout?.available && overlayLayoutId(osLayout)) || "us";
}

// ---- The browser's keyboard map ----

const ROW1 = ["Backquote", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal"];
const ROW2 = ["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP", "BracketLeft", "BracketRight"];
const ROW3 = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyL", "Semicolon", "Quote"];
const ROW4 = ["KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "Period", "Slash"];

const printable = (row: string | undefined, skipFirst: boolean) => {
    const tokens = (row ?? "").split(" ");
    return (skipFirst ? tokens.slice(1) : tokens).filter((t) => t && !isStructuralToken(t));
};

/** A layout's unshifted character per KeyboardEvent.code, from its LAYOUTS rows (the rows' key counts place the ISO keys). */
export function layoutCodeMap(layoutId: string): Record<string, string> {
    const rows = LAYOUTS[layoutId]?.default ?? [];
    const map: Record<string, string> = {};
    const put = (codes: string[], tokens: string[]) => codes.forEach((code, i) => { if (tokens[i] !== undefined) map[code] = tokens[i] === "{cedilla}" ? "ç" : tokenText(tokens[i]); });
    put(ROW1, printable(rows[1], false));
    const r2 = printable(rows[2], true); put(r2.length === 13 ? [...ROW2, "Backslash"] : ROW2, r2);
    const r3 = printable(rows[3], true); put(r3.length === 12 ? [...ROW3, "Backslash"] : ROW3, r3);
    const r4 = printable(rows[4], true);
    put([...(r4.length >= 11 ? ["IntlBackslash"] : []), ...ROW4, ...(r4.length === 12 ? ["IntlRo"] : [])], r4);
    return map;
}

/** US-International types US's base characters, so the browser's map can't tell it from US: it reads as US. */
const BROWSER_LAYOUT_IDS = AUTO_LAYOUT_IDS.filter((id) => id !== "us_intl");

/**
 * The generated layouts the browser's map is compared with, once their rows are loaded: those whose
 * unshifted characters differ from every hand-written layout and every generated one before them (the
 * browser sees only unshifted characters, so layouts that differ only at Shift or AltGr read as the first
 * of them). Windows layouts come before Linux ones, so of two that read the same the Windows one is named.
 */
let generatedCandidates: string[] | null = null;
onOsLayoutsRegistered(() => { generatedCandidates = null; });
function generatedLayoutIds(): string[] {
    if (!osLayoutsLoaded()) return [];
    if (generatedCandidates) return generatedCandidates;
    const seen = new Set(BROWSER_LAYOUT_IDS.map((id) => JSON.stringify(layoutCodeMap(id))));
    const ids: string[] = [];
    const windowsFirst = [...OS_LAYOUT_ITEMS].sort((a, b) => Number(a.value.startsWith("xkb-")) - Number(b.value.startsWith("xkb-")));
    for (const { value } of windowsFirst) {
        const sig = JSON.stringify(layoutCodeMap(value));
        if (!LAYOUTS[value] || seen.has(sig)) continue;
        seen.add(sig);
        ids.push(value);
    }
    return (generatedCandidates = ids);
}

/**
 * A dead key comes back from the browser as its spacing character or as the combining mark (U+0301 for
 * ´); the legends hold the spacing character. Both compare as the spacing one.
 */
const COMBINING: Record<string, string> = {
    "\u0300": "`", "\u0301": "´", "\u0302": "^", "\u0303": "~", "\u0304": "¯", "\u0306": "˘", "\u0307": "˙",
    "\u0308": "¨", "\u030A": "˚", "\u030B": "˝", "\u030C": "ˇ", "\u0327": "¸", "\u0328": "˛",
};
const sameChar = (got: string, want: string) => {
    const g = COMBINING[got] ?? got, w = COMBINING[want] ?? want;
    return g.toLowerCase() === w.toLowerCase();
};

type Get = (code: string) => string | undefined;

/** Each candidate's misses against the browser's map, fewest first (a candidate needs 30 keys compared). */
function score(ids: readonly string[], get: Get): [string, number][] {
    const scores: [string, number][] = [];
    for (const id of ids) {
        let misses = 0, compared = 0;
        for (const [code, want] of Object.entries(layoutCodeMap(id))) {
            const got = get(code);
            if (got === undefined) continue;
            compared++;
            if (!sameChar(got, want)) misses++;
        }
        if (compared >= 30) scores.push([id, misses]);
    }
    return scores.sort((a, b) => a[1] - b[1]);
}

/** The best of `scores`: one layout, unsure between close ones, or null when none is within two keys. */
function decide(scores: [string, number][], mac: boolean): BrowserLayout {
    const [best, next] = scores;
    if (!best || best[1] > 2) return null;
    if (best[1] === 0 && (!next || next[1] > 0)) return best[0];
    const close = scores.filter(([, misses]) => misses <= best[1] + 2).map(([id]) => id);
    if (close.length > 1 || mac) return { unsure: close };
    return best[0];
}

/**
 * The Automatic layout whose unshifted characters match the browser's keyboard map, or null when none does.
 * Each candidate is compared on its own keys; the best may be one or two keys off (a dead key the browser
 * reports differently). It is `unsure` when it is off at all and another layout is within two keys of it,
 * and, on a Mac, whenever it is not an exact match (Mac layouts aren't the Windows tables the legends follow).
 *
 * The hand-written layouts are compared first, and their answer stands when it names one. Only when none
 * of them matches, or the match is unsure, are the generated layouts (once loaded) consulted: one of them
 * is taken when it matches exactly and nothing else, hand-written or generated, is as close.
 */
export function matchLayoutMap(layoutMap: ReadonlyMap<string, string> | Record<string, string>, mac = isMacOS()): BrowserLayout {
    const get: Get = (code) => (layoutMap instanceof Map ? layoutMap.get(code) : (layoutMap as Record<string, string>)[code]);
    const hand = score(BROWSER_LAYOUT_IDS, get);
    const first = decide(hand, mac);
    if (typeof first === "string") return first;
    const generated = generatedLayoutIds();
    if (!generated.length) return first;
    const all = [...hand, ...score(generated, get)].sort((a, b) => a[1] - b[1]);
    const [best, next] = all;
    if (best && best[1] === 0 && (!next || next[1] > 0) && !mac) return best[0];
    // Nothing exact and alone: keep the hand-written answer (unsure), or say how close the generated ones come.
    if (first) return first;
    return decide(all, mac);
}

/** matchLayoutMap's layout, or null when it matches none or is unsure. */
export function classifyLayoutMap(layoutMap: ReadonlyMap<string, string> | Record<string, string>, mac = false): string | null {
    const match = matchLayoutMap(layoutMap, mac);
    return typeof match === "string" ? match : null;
}

interface KeyboardWithMap { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> }

/** The browser's keyboard map, matched to a layout; undefined when the browser can't say (not Chromium, an iframe). */
export async function detectBrowserLayout(): Promise<BrowserLayout | undefined> {
    const keyboard = (typeof navigator !== "undefined" ? (navigator as Navigator & { keyboard?: KeyboardWithMap }).keyboard : undefined);
    if (!keyboard?.getLayoutMap) return undefined;
    let map: ReadonlyMap<string, string>;
    try { map = await keyboard.getLayoutMap(); } catch { return undefined; }
    const first = matchLayoutMap(map);
    // A hand-written layout matched: that stands. Otherwise compare with the generated layouts too,
    // loading them first; if they can't load, the hand-written answer is all there is.
    if (typeof first === "string" || osLayoutsLoaded()) return first;
    try { await loadOsLayouts(); } catch { return first; }
    return matchLayoutMap(map);
}

// ---- What a connected Keybard Overlay reports, shared by the settings sync and the layout settings ----

let overlayLayout: OsLayout | undefined;
const listeners = new Set<() => void>();
const same = (a?: OsLayout, b?: OsLayout) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Set by HostSettingsSync from the Overlay's state; undefined when no Overlay (or an older one) is connected. */
export function setOverlayLayout(value: OsLayout | null | undefined) {
    const next = value && typeof value === "object" && typeof value.available === "boolean" ? value : undefined;
    if (same(next, overlayLayout)) return;
    overlayLayout = next;
    listeners.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const snapshot = () => overlayLayout;
export function useOverlayLayout(): OsLayout | undefined {
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}
