import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import MoreLayouts from "@/layout/SecondarySidebar/Panels/settings/MoreLayouts";
import { OS_LAYOUT_ITEMS } from "@/lib/osLayouts";

describe("More layouts list", () => {
    const turkish = OS_LAYOUT_ITEMS.find((i) => i.label === "Turkish Q")!;

    it("opens on the current choice: highlighted, checked and marked current", () => {
        render(<MoreLayouts value={turkish.value} onChoose={() => {}} onClose={() => {}} />);
        const option = screen.getByRole("option", { name: "Turkish Q" });
        expect(option).toHaveAttribute("aria-selected", "true");
        expect(option).toHaveAttribute("aria-current", "true");
        expect(screen.getByRole("combobox", { name: "Filter layouts" })).toHaveAttribute("aria-activedescendant", option.id);
        expect(screen.getAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true")).toHaveLength(1);
    });

    it("filters, moves with the arrow keys, chooses with Enter and closes with Escape", () => {
        const onChoose = vi.fn(), onClose = vi.fn();
        render(<MoreLayouts value="auto" onChoose={onChoose} onClose={onClose} />);
        const box = screen.getByRole("combobox", { name: "Filter layouts" });
        fireEvent.change(box, { target: { value: "turkish" } });
        const options = screen.getAllByRole("option");
        expect(options[0]).toHaveAttribute("aria-selected", "true");
        fireEvent.keyDown(box, { key: "ArrowDown" });
        expect(options[1]).toHaveAttribute("aria-selected", "true");
        fireEvent.keyDown(box, { key: "Enter" });
        expect(onChoose).toHaveBeenCalledWith(OS_LAYOUT_ITEMS.find((i) => i.label === options[1].textContent)!.value);
        fireEvent.keyDown(box, { key: "Escape" });
        expect(onClose).toHaveBeenCalled();
    });
});
