import { beforeAll, describe, expect, it } from "vitest";
import { LAYOUTS, keycodeForToken, isStructuralToken, tokenText } from "@/components/Keyboards/layouts";
import { classifyLayoutMap, layoutCodeMap, overlayLayoutFor, resolveKeyLegends } from "@/lib/autoLegends";
import { KEY_LEGENDS_ITEMS, LISTED_LAYOUTS, resolveKeyLegendsLayout } from "@/lib/keyLegendsSetting";
import { OS_LAYOUT_ITEMS, drawableLayout, isOsLayoutId, layoutForOsId, layoutLabel, loadOsLayouts, osLayoutsLoaded } from "@/lib/osLayouts";
import handReadings from "../fixtures/os-layouts-hand.json";

/**
 * Per level, each key's character by KeyboardEvent.code (layoutCodeMap's placing). `structure` is the
 * layout's default rows: "{none}" (the key types nothing at this level) counts as a key only where they hold one.
 */
function levelMap(rows: string[], structure: string[]): Record<string, string> {
    const probe = "__probe__";
    const keyed = structure.map((row, r) => {
        const level = (rows[r] ?? "").split(" ");
        return row.split(" ").map((t, i) => (isStructuralToken(t) ? t : level[i] === "{none}" || level[i] === undefined ? "∅" : level[i])).join(" ");
    });
    LAYOUTS[probe] = { label: probe, value: probe, default: keyed, shift: keyed };
    try { return layoutCodeMap(probe); } finally { delete LAYOUTS[probe]; }
}

describe("generated OS layouts: the index (always loaded)", () => {
    it("names every entry once, and no entry repeats a listed layout's label", () => {
        const ids = OS_LAYOUT_ITEMS.map((i) => i.value);
        expect(new Set(ids).size).toBe(ids.length);
        const labels = OS_LAYOUT_ITEMS.map((i) => i.label);
        expect(new Set(labels).size).toBe(labels.length);
        for (const l of LISTED_LAYOUTS) expect(labels).not.toContain(l.label);
        for (const l of labels) expect(l).not.toMatch(/\(Windows[^)]*\).*\(Linux\)/);
        expect(OS_LAYOUT_ITEMS.length).toBeGreaterThan(400);
    });

    it("maps Windows KLIDs and xkb layouts to entries, hand-written ones first", () => {
        expect(layoutForOsId("0000041D")).toBe("swedish");
        expect(layoutForOsId("0000040b")).toBe("swedish");
        expect(layoutForOsId("00000414")).toBe("norwegian");
        expect(layoutForOsId("00000407")).toBe("german");
        expect(isOsLayoutId(layoutForOsId("0000041F"))).toBe(true); // Turkish Q
        expect(isOsLayoutId(layoutForOsId("se"))).toBe(true); // Linux Swedish: its AltGr level differs from Windows
        expect(layoutForOsId("de(nodeadkeys)")).toBeTruthy();
        expect(layoutForOsId("0000FFFF")).toBeNull();
        // Japanese and Korean type what the keyboard layer driver types (US on this PC): not read, not mapped.
        expect(layoutForOsId("00000411")).toBeNull();
        expect(layoutForOsId("00000412")).toBeNull();
        // A layout that types exactly what US types but is named otherwise keeps its own entry and name.
        expect(layoutForOsId("00000481")).not.toBe("us");
        expect(layoutLabel(layoutForOsId("00000481")!)).toMatch(/Maori/);
        expect(layoutForOsId("00000404")).toBe("us"); // Chinese (Traditional) - US Keyboard
        expect(layoutForOsId(null)).toBeNull();
    });

    it("offers them in Key legends after the listed layouts' first two, A to Z", () => {
        const labels = KEY_LEGENDS_ITEMS.map((i) => i.label);
        expect(labels.slice(0, 3)).toEqual(["Automatic", "English (US)", "English (UK)"]);
        const rest = labels.slice(3);
        expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, "en")));
        expect(rest).toContain(layoutLabel(layoutForOsId("0000041F")!));
    });

    it("a stored generated layout is kept, and draws US until its rows load", () => {
        const turkish = layoutForOsId("0000041F")!;
        expect(resolveKeyLegendsLayout(turkish)).toBe(turkish);
        if (!osLayoutsLoaded()) expect(drawableLayout(turkish)).toBe("us");
    });

    it("Automatic picks a generated layout from the Overlay's layout id, when its host doesn't name one", () => {
        const turkish = layoutForOsId("0000041F")!;
        const reading = { available: true, layoutId: null, name: "Turkish Q", id: "0000041F" };
        expect(resolveKeyLegends("auto", reading)).toMatchObject({ layoutId: turkish, source: "overlay" });
        expect(overlayLayoutFor("auto", reading)).toBe(turkish);
        // A host that names a hand-written layout keeps it (xkb de: German's Windows rows).
        expect(resolveKeyLegends("auto", { available: true, layoutId: "german", id: "de" }).layoutId).toBe("german");
    });
});

describe("generated OS layouts: the rows", () => {
    beforeAll(async () => { await loadOsLayouts(); });

    it("every entry's rows line up and every key names one keycode", () => {
        const bad: string[] = [];
        for (const { value: id } of OS_LAYOUT_ITEMS) {
            const l = LAYOUTS[id];
            if (!l) { bad.push(`${id}: not loaded`); continue; }
            const seen = new Map<string, string>();
            l.default.forEach((row, r) => {
                const d = row.split(" "), s = l.shift[r].split(" ");
                if (d.length !== s.length) bad.push(`${id} row ${r}: shift has ${s.length} keys, base ${d.length}`);
                if (l.altgr && l.altgr[r] && l.altgr[r].split(" ").length !== d.length) bad.push(`${id} row ${r}: altgr`);
                if (r === 0 || r === 5) return;
                for (const t of d) {
                    if (isStructuralToken(t)) continue;
                    const kc = keycodeForToken(id, t);
                    if (!kc.startsWith("KC_")) bad.push(`${id} ${t}: ${kc}`);
                    if (seen.has(kc)) bad.push(`${id} ${kc}: ${seen.get(kc)} and ${t}`);
                    seen.set(kc, t);
                }
            });
        }
        expect(bad).toEqual([]);
    });

    it("keys that type nothing unshifted, or a repeated character, are named by their position", () => {
        expect(keycodeForToken("anything", "{@KC_GRAVE:}")).toBe("KC_GRAVE");
        expect(tokenText("{@KC_NONUS_BSLASH:\\}")).toBe("\\");
        expect(tokenText("{@KC_GRAVE:}")).toBe("");
        expect(isStructuralToken("{@KC_GRAVE:}")).toBe(false);
        expect(isStructuralToken("{none}")).toBe(true);
    });

    it("the hand-written layouts type what the OS types, at base, Shift and the AltGr level they draw", () => {
        const bad: string[] = [];
        for (const [id, os] of Object.entries(handReadings as Record<string, { klid: string; default: string[]; shift: string[]; altgr?: string[] }>)) {
            const hand = LAYOUTS[id];
            for (const level of ["default", "shift", "altgr"] as const) {
                const handRows = hand[level], osRows = os[level];
                // A hand-written layout without an AltGr level draws none (English (UK) and Russian: Windows has one).
                if (!handRows) continue;
                const h = levelMap(handRows ?? [], hand.default), o = levelMap(osRows ?? [], os.default);
                for (const code of Object.keys(o)) {
                    if (h[code] === undefined) continue; // a key the hand layout doesn't draw (US has no ISO key)
                    const want = o[code], got = h[code];
                    if (want !== got) bad.push(`${id} (${os.klid}) ${level} ${code}: ${got} vs OS ${want}`);
                }
            }
        }
        expect(bad).toEqual([]);
    });

    it("the browser's map, after the generated rows load: real Windows maps with dead keys still pick the hand-written layout", () => {
        const COMBINING: Record<string, string> = { "´": "\u0301", "`": "\u0300", "^": "\u0302", "~": "\u0303", "¨": "\u0308" }; // US-International's dead apostrophe has no combining twin: it comes back as itself
        type Reading = { klid: string; default: string[]; dead: Record<string, string> };
        for (const [id, os] of Object.entries(handReadings as Record<string, Reading>)) {
            const exact = levelMap(os.default, os.default);
            const want = id === "us_intl" ? "us" : id; // US-International's base characters are US's
            expect(classifyLayoutMap(exact), `${id} exact`).toBe(want);
            const combining = { ...exact, ...Object.fromEntries(Object.entries(os.dead).map(([code, ch]) => [code, COMBINING[ch] ?? ch])) };
            expect(classifyLayoutMap(combining), `${id} dead keys as combining marks`).toBe(want);
            // Two dead keys reported as something else leave US two keys off, as close to US as to UK: unsure, as before.
            if (id === "us_intl") continue;
            const other = { ...exact, ...Object.fromEntries(Object.keys(os.dead).map((code) => [code, "Dead"])) };
            expect(classifyLayoutMap(other), `${id} dead keys reported as "Dead"`).toBe(want);
        }
    });

    it("the browser's map: hand-written layouts still win, and generated ones are found", () => {
        const swedishMap = layoutCodeMap("swedish");
        expect(classifyLayoutMap(swedishMap)).toBe("swedish");
        expect(classifyLayoutMap(layoutCodeMap("danish"))).toBe("danish");
        const turkish = layoutForOsId("0000041F")!;
        expect(classifyLayoutMap(layoutCodeMap(turkish))).toBe(turkish);
    });
});
