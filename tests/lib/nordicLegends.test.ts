import { describe, expect, it } from "vitest";
import { LAYOUTS, keycodeForToken, getLabelForKeycode } from "@/components/Keyboards/layouts";
import { positionalLegends } from "@/lib/shiftedLegends";
import { AUTO_LAYOUT_IDS, classifyLayoutMap, matchLayoutMap, overlayLayoutFor, resolveKeyLegends } from "@/lib/autoLegends";
import { KEY_LEGENDS_ITEMS, keyLegendsOptions, MORE_LAYOUTS, shortLayoutLabel } from "@/lib/keyLegendsSetting";
import { isOsLayoutId, OS_LAYOUT_ITEMS } from "@/lib/osLayouts";

/**
 * What a browser on Windows reports for each key with no modifier (navigator.keyboard.getLayoutMap),
 * written out by hand from the Windows layouts, not read from LAYOUTS.
 */
const LETTERS: Record<string, string> = Object.fromEntries("qwertyuiopasdfghjklzxcvbnm".split("").map((c) => [`Key${c.toUpperCase()}`, c]));
const DIGITS: Record<string, string> = Object.fromEntries("1234567890".split("").map((c) => [`Digit${c}`, c]));
const NORDIC_COMMON = { ...LETTERS, ...DIGITS, Minus: "+", BracketLeft: "å", BracketRight: "¨", Backslash: "'", IntlBackslash: "<", Comma: ",", Period: ".", Slash: "-" };
const SWEDISH_MAP = { ...NORDIC_COMMON, Backquote: "§", Equal: "´", Semicolon: "ö", Quote: "ä" };
const DANISH_MAP = { ...NORDIC_COMMON, Backquote: "½", Equal: "´", Semicolon: "æ", Quote: "ø" };
const NORWEGIAN_MAP = { ...NORDIC_COMMON, Backquote: "|", Equal: "\\", Semicolon: "ø", Quote: "æ" };

const row = (id: string, level: "default" | "shift" | "altgr", r: number) => LAYOUTS[id][level]![r];

describe("Swedish / Finnish and Norwegian rows (the Windows tables, read with ToUnicodeEx)", () => {
    it("Swedish / Finnish: base, Shift and AltGr", () => {
        expect(LAYOUTS.swedish.label).toBe("Swedish / Finnish");
        expect(row("swedish", "default", 1)).toBe("§ 1 2 3 4 5 6 7 8 9 0 + ´ {backspace}");
        expect(row("swedish", "default", 2)).toBe("{tab} q w e r t y u i o p å ¨");
        expect(row("swedish", "default", 3)).toBe("{capslock} a s d f g h j k l ö ä ' {enter}");
        expect(row("swedish", "default", 4)).toBe("{shiftleft} < z x c v b n m , . - {shiftright}");
        expect(row("swedish", "shift", 1)).toBe("½ ! \" # ¤ % & / ( ) = ? ` {backspace}");
        expect(row("swedish", "shift", 3)).toBe("{capslock} A S D F G H J K L Ö Ä * {enter}");
        expect(row("swedish", "shift", 4)).toBe("{shiftleft} > Z X C V B N M ; : _ {shiftright}");
        expect(row("swedish", "altgr", 1)).toBe("{none} {none} @ £ $ € {none} { [ ] } \\ {none} {none}");
        expect(row("swedish", "altgr", 4)).toBe("{none} | {none} {none} {none} {none} {none} {none} µ {none} {none} {none} {none}");
    });

    it("Norwegian: base, Shift and AltGr", () => {
        expect(row("norwegian", "default", 1)).toBe("| 1 2 3 4 5 6 7 8 9 0 + \\ {backspace}");
        expect(row("norwegian", "default", 3)).toBe("{capslock} a s d f g h j k l ø æ ' {enter}");
        expect(row("norwegian", "shift", 1)).toBe("§ ! \" # ¤ % & / ( ) = ? ` {backspace}");
        expect(row("norwegian", "shift", 3)).toBe("{capslock} A S D F G H J K L Ø Æ * {enter}");
        expect(row("norwegian", "altgr", 1)).toBe("{none} {none} @ £ $ € {none} { [ ] } {none} {none} {none}");
    });

    it("Danish, Swedish and Norwegian differ on the ø/æ/ö/ä keys", () => {
        const home = (id: string) => row(id, "default", 3).split(" ").slice(10, 12).join(" ");
        expect(home("danish")).toBe("æ ø");
        expect(home("swedish")).toBe("ö ä");
        expect(home("norwegian")).toBe("ø æ");
    });

    it("each key names its position's keycode", () => {
        expect(keycodeForToken("swedish", "§")).toBe("KC_GRAVE");
        expect(keycodeForToken("swedish", "+")).toBe("KC_MINUS");
        expect(keycodeForToken("swedish", "´")).toBe("KC_EQUAL");
        expect(keycodeForToken("swedish", "¨")).toBe("KC_RBRACKET");
        expect(keycodeForToken("swedish", "ö")).toBe("KC_SCOLON");
        expect(keycodeForToken("swedish", "ä")).toBe("KC_QUOTE");
        expect(keycodeForToken("swedish", "'")).toBe("KC_NONUS_HASH");
        expect(keycodeForToken("swedish", "<")).toBe("KC_NONUS_BSLASH");
        expect(keycodeForToken("swedish", "-")).toBe("KC_SLASH");
        expect(keycodeForToken("norwegian", "|")).toBe("KC_GRAVE");
        expect(keycodeForToken("norwegian", "\\")).toBe("KC_EQUAL");
        expect(keycodeForToken("norwegian", "ø")).toBe("KC_SCOLON");
        expect(keycodeForToken("norwegian", "æ")).toBe("KC_QUOTE");
    });

    it("bound keys show the Swedish legend at their place", () => {
        expect(getLabelForKeycode("KC_SCOLON", "swedish")).toBe("ö");
        expect(getLabelForKeycode("KC_QUOTE", "swedish")).toBe("ä");
        expect(getLabelForKeycode("LSFT(KC_7)", "swedish")).toBe("/");
        expect(getLabelForKeycode("KC_GRAVE", "norwegian")).toBe("|");
    });
});

describe("the key left of Enter: KC_BSLASH and KC_NONUS_HASH are one key on ISO layouts", () => {
    // Windows and Linux type the same character for both keycodes there. The stock keymap uses KC_BSLASH.
    const cases: [string, string, string][] = [["swedish", "'", "*"], ["norwegian", "'", "*"], ["danish", "'", "*"], ["german", "#", "'"], ["uk", "#", "~"], ["us", "\\", "|"]];
    // On US (no ISO key drawn) KC_NONUS_HASH shows the backslash key's legend: Windows types \\ for it there.
    it.each(cases)("%s shows %s (Shift %s) for both keycodes and their short names", (id, base, shifted) => {
        for (const kc of ["KC_BSLASH", "KC_BSLS", "KC_NONUS_HASH", "KC_NUHS"]) {
            expect(getLabelForKeycode(kc, id), `${id} ${kc}`).toBe(base);
            expect(getLabelForKeycode(`LSFT(${kc})`, id), `${id} LSFT(${kc})`).toBe(shifted);
            expect(positionalLegends(kc, id), `${id} ${kc}`).toMatchObject({ base, shifted });
        }
    });
});

describe("Automatic picks the Nordic layouts", () => {
    it("they are Automatic layouts", () => {
        for (const id of ["danish", "swedish", "norwegian"]) expect(AUTO_LAYOUT_IDS).toContain(id);
    });

    it("the browser's map: Swedish for a Swedish map, Danish for a Danish one, Norwegian for a Norwegian one", () => {
        expect(classifyLayoutMap(SWEDISH_MAP)).toBe("swedish");
        expect(classifyLayoutMap(DANISH_MAP)).toBe("danish");
        expect(classifyLayoutMap(NORWEGIAN_MAP)).toBe("norwegian");
        expect(matchLayoutMap(new Map(Object.entries(SWEDISH_MAP)), false)).toBe("swedish");
    });

    it("dead keys reported differently still pick Swedish, never Danish", () => {
        expect(classifyLayoutMap({ ...SWEDISH_MAP, Equal: "Dead", BracketRight: "Dead" })).toBe("swedish");
        expect(classifyLayoutMap({ ...DANISH_MAP, Equal: "Dead", BracketRight: "Dead" })).toBe("danish");
    });

    it("the Overlay's reading of Swedish or Finnish shows Swedish / Finnish", () => {
        const sv = { available: true, layoutId: "swedish", name: "Swedish", id: "0000041D" };
        expect(resolveKeyLegends("auto", sv)).toMatchObject({ layoutId: "swedish", source: "overlay" });
        expect(resolveKeyLegends("auto", { ...sv, name: "Finnish", id: "0000040B" }).layoutId).toBe("swedish");
        expect(overlayLayoutFor("auto", sv)).toBe("swedish");
        expect(overlayLayoutFor("auto", { available: true, layoutId: "norwegian" })).toBe("norwegian");
    });
});

describe("the Key legends list order", () => {
    it("Automatic, English (US), English (UK), then the rest alphabetically", () => {
        const labels = KEY_LEGENDS_ITEMS.map((i) => i.label);
        expect(labels.slice(0, 3)).toEqual(["Automatic", "English (US)", "English (UK)"]);
        const rest = labels.slice(3);
        expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, "en")));
        expect(rest).toContain("English (US-International)");
        expect(rest).toContain("Swedish / Finnish");
        expect(rest).toContain("Norwegian");
        expect(rest.indexOf("Danish")).toBeLessThan(rest.indexOf("English (US-International)"));
        expect(rest.indexOf("English (US-International)")).toBeLessThan(rest.indexOf("French"));
    });

    it("compact selects show short names, not ids", () => {
        const compact = keyLegendsOptions("auto", "swedish", true);
        expect(compact.map((o) => o.label).slice(0, 3)).toEqual(["AUTO", "US", "UK"]);
        expect(compact.find((o) => o.value === "swedish")?.label).toBe("SV/FI");
        expect(compact.find((o) => o.value === "us_intl")?.label).toBe("US-INTL");
        for (const o of compact) expect(o.label).not.toMatch(/_|^WIN-|^XKB-/);
        expect(compact.at(-1)?.label).toBe("MORE…");
    });

    it("compact names of generated layouts keep their variant", () => {
        const short = (label: string) => shortLayoutLabel(OS_LAYOUT_ITEMS.find((i) => i.label === label)!.value);
        expect(short("English (Dvorak)")).toBe("EN DVORAK");
        expect(short("English (Colemak)")).toBe("EN COLEMAK");
        expect(short("German (Neo 2)")).toBe("DE NEO 2");
        expect(short("Turkish Q")).toBe("TR Q");
        expect(short("English (UK, Colemak)")).toBe("EN UK COLEMAK");
        expect(short("English (Dvorak, intl., with dead keys)")).toBe("EN DVORAK INT…");
        for (const { value } of OS_LAYOUT_ITEMS) expect(shortLayoutLabel(value).length).toBeLessThanOrEqual(14);
        // A Linux layout named like a Windows one stays apart from it, and from the hand-written one.
        expect(shortLayoutLabel("xkb-de")).toBe("DE LINUX");
        // Whatever the current choice, no two entries of a compact select share a short name.
        for (const { value } of OS_LAYOUT_ITEMS) {
            const labels = keyLegendsOptions(value, value, true).map((o) => o.label);
            expect(new Set(labels).size, `${value}: ${labels.join(", ")}`).toBe(labels.length);
        }
        for (const id of ["xkb-dk", "xkb-fr", "xkb-ara"]) expect(shortLayoutLabel(id)).toMatch(/ LINUX$/);
    });

    it("the selects beside the key pickers use the same order", () => {
        const values = keyLegendsOptions("auto", "swedish").map((o) => o.value);
        expect(values).toEqual(KEY_LEGENDS_ITEMS.filter((i) => !isOsLayoutId(i.value)).map((i) => i.value).concat(MORE_LAYOUTS));
        expect(keyLegendsOptions("auto", "swedish").at(-1)?.label).toBe("More…");
        expect(keyLegendsOptions("auto", "swedish")[0].label).toBe("Automatic: Swedish / Finnish");
    });
});
