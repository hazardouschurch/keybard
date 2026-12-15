import { afterEach, describe, expect, it, vi } from "vitest";

// The generated rows can't load (offline, or a deploy replaced the chunk).
vi.mock("@/data/osLayouts.json", () => { throw new Error("chunk failed to load"); });

import { loadOsLayouts, osLayoutsState, drawableLayout, layoutForOsId } from "@/lib/osLayouts";
import { detectBrowserLayout, layoutCodeMap } from "@/lib/autoLegends";

describe("when the generated rows can't load", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("the load rejects, says so, and the next call tries again", async () => {
        await expect(loadOsLayouts()).rejects.toThrow();
        expect(osLayoutsState()).toBe("failed");
        const again = loadOsLayouts();
        expect(osLayoutsState()).toBe("loading");
        await expect(again).rejects.toThrow();
        expect(osLayoutsState()).toBe("failed");
        // Keys keep showing US.
        expect(drawableLayout(layoutForOsId("0000041F")!)).toBe("us");
    });

    it("the browser's map still gives the hand-written answer", async () => {
        const german = { ...layoutCodeMap("german"), Backquote: "°", Equal: "x", Minus: "y" }; // three keys off: no hand-written match
        vi.stubGlobal("navigator", { keyboard: { getLayoutMap: async () => new Map(Object.entries(german)) } });
        await expect(detectBrowserLayout()).resolves.toBeNull();
        vi.stubGlobal("navigator", { keyboard: { getLayoutMap: async () => new Map(Object.entries(layoutCodeMap("danish"))) } });
        await expect(detectBrowserLayout()).resolves.toBe("danish");
    });
});
