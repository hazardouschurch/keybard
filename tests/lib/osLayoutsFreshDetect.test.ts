import { afterEach, describe, expect, it, vi } from "vitest";
// A fresh page: the generated rows are not loaded until detectBrowserLayout asks for them.
import { detectBrowserLayout, layoutCodeMap } from "@/lib/autoLegends";
import { layoutForOsId, osLayoutsLoaded, osLayoutsState } from "@/lib/osLayouts";
// Chrome's keyboard map on Windows, read with ToUnicodeEx (dead keys as their spacing character).
import windowsMaps from "../fixtures/windows-browser-maps.json";

type WindowsMap = { map: Record<string, string> };
const browserWith = (map: Record<string, string>) =>
    vi.stubGlobal("navigator", { keyboard: { getLayoutMap: async () => new Map(Object.entries(map)) } });
const windows = (klid: string) => (windowsMaps as Record<string, WindowsMap>)[klid].map;

describe("Automatic from the browser's map on a fresh page", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("an exact hand-written match answers without loading the generated rows", async () => {
        browserWith(layoutCodeMap("german"));
        await expect(detectBrowserLayout()).resolves.toBe("german");
        expect(osLayoutsState()).toBe("idle");
        browserWith(windows("00000407"));
        await expect(detectBrowserLayout()).resolves.toBe("german");
        expect(osLayoutsLoaded()).toBe(false);
    });

    it("a hand-written match a key off loads the generated rows, and an exact one of those wins", async () => {
        browserWith(windows("00000438")); // Faeroese: Danish but for ð
        await expect(detectBrowserLayout()).resolves.toBe(layoutForOsId("00000438"));
        expect(osLayoutsLoaded()).toBe(true);
        browserWith(windows("00030407")); // German Extended (E2): German but for a dead ˟
        await expect(detectBrowserLayout()).resolves.toBe(layoutForOsId("00030407"));
    });
});
