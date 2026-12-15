import { useSyncExternalStore } from "react";
import { LAYOUTS, LAYOUT_KEY_MAPS, positionalKeyMap } from "@/components/Keyboards/layouts";
import index from "@/data/osLayoutIndex.json";

/**
 * The generated OS layouts: every keyboard layout Windows ships and every xkb layout and variant,
 * read from the OS itself by scripts/layouts/generate.py, identical maps merged. The index (ids,
 * labels, and which Windows KLID and xkb layout is which entry) is small and always here; the rows
 * load on first use, so the main bundle stays small.
 */
type Index = { list: [string, string][]; windows: Record<string, string>; xkb: Record<string, string> };
const INDEX = index as unknown as Index;

/** Every generated layout, as Key legends choices (A to Z by label). */
export const OS_LAYOUT_ITEMS = INDEX.list.map(([value, label]) => ({ label, value }));
const LABELS = new Map(INDEX.list.map(([value, label]) => [value, label]));

/** A generated layout's id (not the hand-written ones in layouts.ts). */
export const isOsLayoutId = (id: unknown): id is string => typeof id === "string" && LABELS.has(id);

/** Any layout's label: a hand-written one, or a generated one whether or not its rows are loaded. */
export const layoutLabel = (id: string): string => LAYOUTS[id]?.label ?? LABELS.get(id) ?? id;

/** Whether Keybard has legends for `id`: a hand-written layout or a generated one. */
export const isKnownLayout = (id: unknown): id is string => typeof id === "string" && (!!LAYOUTS[id] || LABELS.has(id));

/**
 * The layout for an OS layout id: a Windows keyboard layout ID (KLID, such as 0000041D) or an
 * xkb layout (se, or se(nodeadkeys)). Null when no layout matches it.
 */
export function layoutForOsId(osId: string | null | undefined): string | null {
    if (!osId) return null;
    return INDEX.windows[osId.toUpperCase()] ?? INDEX.xkb[osId] ?? null;
}

/** A generated id as the index spells it, whatever its case ("xkb-de-t3" finds xkb-de-T3); null if none. */
const BY_LOWER = new Map(INDEX.list.map(([value]) => [value.toLowerCase(), value]));
export const osLayoutIdIgnoringCase = (id: string): string | null => BY_LOWER.get(id.toLowerCase()) ?? null;

/**
 * Generated layouts that are the default layout of their language: a Windows KLID with no variant in
 * its high word (0000080A Latin American, not 0001080A), or an xkb layout without a variant (tr, not
 * tr(alt)). When several generated layouts type the same unshifted characters, these are the ones the
 * browser's map names.
 */
const PRIMARY = new Set([
    ...Object.entries(INDEX.windows).filter(([klid]) => klid.startsWith("0000")).map(([, id]) => id),
    ...Object.entries(INDEX.xkb).filter(([name]) => !name.includes("(")).map(([, id]) => id),
]);
export const isPrimaryOsLayout = (id: string): boolean => PRIMARY.has(id);

const FROW = "{escape} {f1} {f2} {f3} {f4} {f5} {f6} {f7} {f8} {f9} {f10} {f11} {f12}";
const MODS = "{controlleft} {altleft} {metaleft} {space} {metaright} {altright} {controlright}";
const wrap = (r: string[]) => [FROW, `${r[0]} {backspace}`, `{tab} ${r[1]}`, `{capslock} ${r[2]} {enter}`, `{shiftleft} ${r[3]} {shiftright}`, MODS];
const wrapAltGr = (r: string[]) => ["", `${r[0]} {none}`, `{none} ${r[1]}`, `{none} ${r[2]} {none}`, `{none} ${r[3]} {none}`, ""];

type Rows = [label: string, base: string[], shift: string[], altgr: string[] | null];

/** Where the generated rows are: not asked for yet, on their way, in LAYOUTS, or failed to load. */
export type OsLayoutsState = "idle" | "loading" | "loaded" | "failed";
let state: OsLayoutsState = "idle";
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const setState = (next: OsLayoutsState) => { if (state !== next) { state = next; listeners.forEach((fn) => fn()); } };

/** Adds the generated layouts' rows to LAYOUTS (and their key maps). */
export function registerOsLayouts(data: Record<string, Rows>) {
    for (const [id, [label, base, shift, altgr]] of Object.entries(data)) {
        if (LAYOUTS[id]) continue;
        LAYOUTS[id] = { label, value: id, default: wrap(base), shift: wrap(shift), ...(altgr ? { altgr: wrapAltGr(altgr) } : {}) };
        LAYOUT_KEY_MAPS[id] = positionalKeyMap(LAYOUTS[id]);
    }
    generationListeners.forEach((fn) => fn());
    setState("loaded");
}
/** Told when the generated rows arrive (autoLegends clears what it built from the earlier set). */
const generationListeners = new Set<() => void>();
export const onOsLayoutsRegistered = (fn: () => void) => { generationListeners.add(fn); };

/**
 * Loads the generated layouts' rows once; calls while they load get the same promise. A failed load
 * (offline, a stale deploy) rejects, and the next call tries again.
 */
export function loadOsLayouts(): Promise<void> {
    if (state === "loaded") return Promise.resolve();
    if (!loading) {
        setState("loading");
        loading = import("@/data/osLayouts.json")
            .then((m) => registerOsLayouts((m.default ?? m) as unknown as Record<string, Rows>))
            .catch((err) => { loading = null; setState("failed"); throw err; });
    }
    return loading;
}

export const osLayoutsLoaded = () => state === "loaded";
export const osLayoutsState = () => state;

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
/** Where the generated rows are; re-renders when that changes. */
export function useOsLayoutsState(): OsLayoutsState {
    return useSyncExternalStore(subscribe, osLayoutsState, osLayoutsState);
}
/** True once the generated layouts' rows are in LAYOUTS; re-renders when they arrive. */
export function useOsLayoutsLoaded(): boolean {
    return useOsLayoutsState() === "loaded";
}

/** The layout to draw for `id` right now: a generated layout whose rows haven't loaded yet draws US meanwhile. */
export function drawableLayout(id: string): string {
    return LAYOUTS[id] ? id : "us";
}
