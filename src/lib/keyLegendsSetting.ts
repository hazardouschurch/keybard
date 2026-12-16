import { LAYOUTS } from "@/components/Keyboards/layouts";
import { AUTO_LAYOUT } from "@/lib/autoLegends";
import { isOsLayoutId, layoutLabel, OS_LAYOUT_ITEMS } from "@/lib/osLayouts";

/**
 * Settings > Key legends: "auto" (Automatic, the default: follow the computer's layout) or the id of a
 * LAYOUTS entry the user chose.
 */
export const INTERNATIONAL_SETTING = "international-keyboards";
export const DEFAULT_KEY_LEGENDS = AUTO_LAYOUT;

/** Values stored before the setting named the layouts Keybard draws; names without a layout here fall back to US. */
const LEGACY_VALUES: Record<string, string> = {
    "french-azerty": "french",
    "french-mac": "fr_mac",
    "german-qwertz": "german",
    "swiss-qwertz": "swiss",
    "latin-american": "es_latam",
};

/** The stored Key legends choice: "auto", a layout id, or US for a name Keybard doesn't know. Nothing stored is Automatic. */
export function resolveKeyLegendsLayout(stored: unknown): string {
    if (stored === undefined || stored === null || stored === AUTO_LAYOUT) return AUTO_LAYOUT;
    if (typeof stored !== "string") return "us";
    if (LAYOUTS[stored] || isOsLayoutId(stored)) return stored;
    return LEGACY_VALUES[stored] ?? "us";
}

/** Layouts that only borrow another layout's rows. They are not offered, but a stored one still works. */
export const PLACEHOLDER_LAYOUTS = new Set(["zh_pinyin", "zh_zhuyin", "fr_ca", "fr_mac", "japanese", "korean", "pt", "es_latam", "turkish", "ukrainian"]);

/** The layouts listed first, in this order; the rest follow alphabetically by label. */
const FIRST_LAYOUTS = ["us", "uk"];

/** Key legends order: English (US), English (UK), then every other layout alphabetically by label. */
export function compareLayouts(a: { label: string; value: string }, b: { label: string; value: string }): number {
    const rank = (id: string) => (FIRST_LAYOUTS.includes(id) ? FIRST_LAYOUTS.indexOf(id) : FIRST_LAYOUTS.length);
    return rank(a.value) - rank(b.value) || a.label.localeCompare(b.label, "en");
}

/** The layouts offered for Key legends: those with their own key map, in Key legends order. */
export const LISTED_LAYOUTS = Object.values(LAYOUTS).filter((l) => !PLACEHOLDER_LAYOUTS.has(l.value) && !isOsLayoutId(l.value)).sort(compareLayouts);

/**
 * Settings' Key legends choices: Automatic, then every listed layout and every generated OS layout
 * (osLayouts.ts), English (US), English (UK), the rest A to Z.
 */
export const KEY_LEGENDS_ITEMS = [
    { label: "Automatic", value: AUTO_LAYOUT },
    ...[...LISTED_LAYOUTS.map((l) => ({ label: l.label, value: l.value })), ...OS_LAYOUT_ITEMS].sort(compareLayouts),
];

/** The select value that opens the list of every other layout (Settings' "More layouts…"). */
export const MORE_LAYOUTS = "__more__";

/** Automatic, then the listed (hand-written) layouts: what the selects show before "More layouts…". */
const SHORT_ITEMS = [{ label: "Automatic", value: AUTO_LAYOUT }, ...LISTED_LAYOUTS.map((l) => ({ label: l.label, value: l.value }))];

/**
 * The choices for a select showing `choice`: Automatic, the listed layouts, then `choice` itself when it is
 * another layout (a generated one, or a stored placeholder), so the select names it, then "More layouts…",
 * which opens the list of every generated layout.
 */
export function keyLegendsItems(choice: string, more = "More layouts…"): { label: string; value: string }[] {
    const current = SHORT_ITEMS.some((i) => i.value === choice) || !(LAYOUTS[choice] || isOsLayoutId(choice))
        ? [] : [{ label: layoutLabel(choice), value: choice }];
    return [...SHORT_ITEMS, ...current, { label: more, value: MORE_LAYOUTS }];
}

/** Short names for the compact selects beside the key pickers (bottom bar), by layout id. */
const SHORT_LABELS: Record<string, string> = {
    [AUTO_LAYOUT]: "AUTO", us: "US", uk: "UK", us_intl: "US-INTL", german: "DE", french: "FR", spanish: "ES", italian: "IT",
    br: "BR", danish: "DA", swedish: "SV/FI", norwegian: "NO", swiss: "CH", arabic: "AR", russian: "RU",
    zh_pinyin: "ZH-PY", zh_zhuyin: "ZH-ZY", fr_ca: "FR-CA", fr_mac: "FR-MAC", japanese: "JA", korean: "KO", pt: "PT",
    es_latam: "ES-LA", turkish: "TR", ukrainian: "UA",
};
/** Language codes for the short names of generated layouts; other languages keep their first word. */
const LANGUAGE_CODES: Record<string, string> = {
    English: "EN", German: "DE", French: "FR", Spanish: "ES", Italian: "IT", Portuguese: "PT", Danish: "DA",
    Swedish: "SV", Finnish: "FI", Norwegian: "NO", Dutch: "NL", Polish: "PL", Czech: "CS", Slovak: "SK",
    Hungarian: "HU", Turkish: "TR", Greek: "EL", Russian: "RU", Ukrainian: "UA", Japanese: "JA", Korean: "KO",
    Arabic: "AR", Hebrew: "HE", Icelandic: "IS", Estonian: "ET", Latvian: "LV", Lithuanian: "LT", Romanian: "RO",
    Croatian: "HR", Serbian: "SR", Slovenian: "SL", Bulgarian: "BG", Persian: "FA", Hindi: "HI",
};

/**
 * A generated layout's short name for the compact selects: its language and its variant, so variants of
 * one language stay apart ("English (UK, Colemak)" is "EN UK COLEMAK", "German (Neo 2)" "DE NEO 2",
 * "Turkish Q" "TR Q"), cut to 14 characters.
 */
function shortOsLabel(label: string): string {
    const name = label.split(" / ")[0];
    const paren = name.match(/^([^(]+?)\s*\((.*)\)\s*$/);
    const [language, ...rest] = (paren ? paren[1] : name).split(/\s+/);
    const variant = [...rest, ...(paren ? paren[2].split(/,\s*/) : [])].join(" ");
    // A Linux layout named like a Windows one keeps its "(Linux)" mark, which may follow the merged names.
    const linux = / \(Linux\)$/.test(label) && !/\bLinux\b/.test(variant) ? " LINUX" : "";
    const short = `${LANGUAGE_CODES[language] ?? language} ${variant}`.trim().toUpperCase();
    const room = 14 - linux.length;
    return (short.length > room ? `${short.slice(0, room - 1).trimEnd()}…` : short) + linux;
}

export function shortLayoutLabel(id: string): string {
    if (SHORT_LABELS[id]) return SHORT_LABELS[id];
    if (id === MORE_LAYOUTS) return "MORE…";
    if (isOsLayoutId(id)) return shortOsLabel(layoutLabel(id));
    return String(id).toUpperCase();
}

/**
 * The layout selects beside the key pickers: the same short list as Settings, with "More…" opening
 * Settings' Key legends. Automatic names the layout it shows ("Automatic: German"); compact selects
 * show short names ("AUTO", "DE").
 */
export function keyLegendsOptions(choice: string, shownLayout: string, compact = false): { label: string; value: string }[] {
    return keyLegendsItems(choice, "More…").map((item) => {
        if (compact) return { label: shortLayoutLabel(item.value), value: item.value };
        if (item.value === AUTO_LAYOUT) return { label: `Automatic: ${LAYOUTS[shownLayout] || isOsLayoutId(shownLayout) ? layoutLabel(shownLayout) : LAYOUTS.us.label}`, value: item.value };
        return item;
    });
}
