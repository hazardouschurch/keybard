import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { OS_LAYOUT_ITEMS } from "@/lib/osLayouts";

interface Props {
    /** The Key legends choice now, marked in the list. */
    value: string;
    onChoose: (id: string) => void;
    onClose: () => void;
}

/**
 * Settings' "More layouts…": every generated OS layout (osLayouts.ts) in a list filtered as you type.
 * The filter keeps focus; arrow keys move through the list, Enter chooses, Escape closes.
 */
export default function MoreLayouts({ value, onChoose, onClose }: Props) {
    const [filter, setFilter] = useState("");
    const [active, setActive] = useState(0);
    const listId = useId();
    const listRef = useRef<HTMLUListElement>(null);

    const items = useMemo(() => {
        const terms = filter.toLowerCase().split(/\s+/).filter(Boolean);
        return terms.length ? OS_LAYOUT_ITEMS.filter((i) => terms.every((t) => i.label.toLowerCase().includes(t))) : OS_LAYOUT_ITEMS;
    }, [filter]);
    useEffect(() => setActive(0), [filter]);
    useEffect(() => {
        listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
    }, [active]);

    const optionId = (i: number) => `${listId}-${i}`;
    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
        else if (e.key === "Home") { e.preventDefault(); setActive(0); }
        else if (e.key === "End") { e.preventDefault(); setActive(Math.max(items.length - 1, 0)); }
        else if (e.key === "Enter") { e.preventDefault(); if (items[active]) onChoose(items[active].value); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
    };

    return (
        <div className="mx-3 mb-2 flex flex-col gap-1.5 rounded-md border border-input bg-kb-surface p-2" role="group" aria-label="More layouts">
            <div className="flex items-center gap-2">
                <input
                    type="search"
                    autoFocus
                    role="combobox"
                    aria-label="Filter layouts"
                    aria-controls={listId}
                    aria-expanded="true"
                    aria-autocomplete="list"
                    aria-activedescendant={items[active] ? optionId(active) : undefined}
                    placeholder="Filter layouts"
                    autoComplete="off"
                    spellCheck={false}
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    onKeyDown={onKeyDown}
                    className="h-8 min-w-0 flex-1 rounded-md border border-input bg-kb-surface px-2 text-sm text-kb-ink"
                />
                <button type="button" onClick={onClose} className="h-8 shrink-0 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted">
                    Close
                </button>
            </div>
            <span className="text-xs text-muted-foreground" aria-live="polite">
                {items.length === 1 ? "1 layout" : `${items.length} layouts`}
            </span>
            <ul ref={listRef} id={listId} role="listbox" aria-label="Layouts" className="max-h-64 overflow-y-auto">
                {items.map((item, i) => (
                    <li
                        key={item.value}
                        id={optionId(i)}
                        data-index={i}
                        role="option"
                        aria-selected={item.value === value}
                        onMouseEnter={() => setActive(i)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onChoose(item.value)}
                        className={cn(
                            "cursor-pointer rounded px-2 py-1 text-sm text-kb-ink",
                            i === active && "bg-muted",
                            item.value === value && "font-semibold",
                        )}
                    >
                        {item.label}
                    </li>
                ))}
            </ul>
        </div>
    );
}
