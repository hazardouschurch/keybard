"""Generate Keybard's OS keyboard layouts: every layout Windows ships and every xkb layout and variant.

    python scripts/layouts/generate.py

Windows: each keyboard layout in HKLM\\SYSTEM\\CurrentControlSet\\Control\\Keyboard Layouts, read with
ToUnicodeEx (winlayout.py). Linux: every layout and variant in WSL Ubuntu's xkb rules (evdev.lst),
compiled with libxkbcommon (xkblayout.py). Layouts that type exactly the same characters at base,
Shift and AltGr on every key Keybard draws are merged under one entry. A layout that is the same as a
hand-written entry in layouts.ts (by its Windows KLID) maps to that entry and adds nothing.

Writes:
  src/data/osLayouts.json       the rows (loaded only when a generated layout is shown)
  src/data/osLayoutIndex.json   ids, labels, and the OS layout ids Automatic maps (small, in the main bundle)
  tests/fixtures/os-layouts-hand.json  OS readings of the hand-written entries, for tests
"""
import json
import os
import re
import subprocess
import sys
import winreg

import winlayout
from rows import FROW, MODS

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SCANS = winlayout.ROW1 + winlayout.ROW2 + winlayout.ROW3 + winlayout.ROW4
BS, IB, RO = winlayout.SC_BACKSLASH, winlayout.SC_INTL_BACKSLASH, winlayout.SC_INTL_RO

# Windows KLIDs whose layout is a hand-written entry in layouts.ts (the Overlay host's WINDOWS_LAYOUTS).
HAND_WINDOWS = {
    "00000409": "us", "00020409": "us_intl", "00000809": "uk", "00000407": "german", "0000040C": "french",
    "0000040A": "spanish", "00000410": "italian", "00000416": "br", "00010416": "br", "00000406": "danish",
    "00000807": "swiss", "00000419": "russian", "0000041D": "swedish", "0000040B": "swedish", "00000414": "norwegian",
}
POSITION_ROWS = [
    ["KC_GRAVE", "KC_1", "KC_2", "KC_3", "KC_4", "KC_5", "KC_6", "KC_7", "KC_8", "KC_9", "KC_0", "KC_MINUS", "KC_EQUAL"],
    ["KC_Q", "KC_W", "KC_E", "KC_R", "KC_T", "KC_Y", "KC_U", "KC_I", "KC_O", "KC_P", "KC_LBRACKET", "KC_RBRACKET"],
    ["KC_A", "KC_S", "KC_D", "KC_F", "KC_G", "KC_H", "KC_J", "KC_K", "KC_L", "KC_SCOLON", "KC_QUOTE"],
    ["KC_Z", "KC_X", "KC_C", "KC_V", "KC_B", "KC_N", "KC_M", "KC_COMMA", "KC_DOT", "KC_SLASH"],
]
# The listed hand-written entries' labels, so no generated entry repeats one.
HAND_LABELS = ["English (US)", "English (UK)", "English (US-International)", "German", "French", "Spanish", "Italian",
               "Portuguese (Brazil)", "Danish", "Swedish / Finnish", "Norwegian", "Swiss", "Arabic", "Russian"]
# Layouts whose characters depend on the keyboard layer driver (kbd101/kbd106/kbd103): read here they
# type what the driver of this PC types (US), not what a Japanese or Korean keyboard types.
LAYER_DRIVER_FILES = {"KBDJPN.DLL", "KBDKOR.DLL"}
# The words a Windows layout's name shares with a hand-written entry it may be merged into.
HAND_WORDS = {"us": {"us", "english"}, "us_intl": {"united states-international"}, "uk": {"united kingdom", "english"},
              "german": {"german"}, "french": {"french"}, "spanish": {"spanish"}, "italian": {"italian"},
              "br": {"brazilian"}, "danish": {"danish"}, "swiss": {"swiss"}, "russian": {"russian"},
              "swedish": {"swedish", "finnish"}, "norwegian": {"norwegian"}}
# KeyboardEvent.code of each scan code Keybard draws (for the browser-map tests).
SC_CODE = dict(zip([0x29] + list(range(0x02, 0x0E)) + list(range(0x10, 0x1C)) + list(range(0x1E, 0x29)) + list(range(0x2C, 0x36)),
                   ["Backquote"] + [f"Digit{d}" for d in "1234567890"] + ["Minus", "Equal"]
                   + [f"Key{c}" for c in "QWERTYUIOP"] + ["BracketLeft", "BracketRight"]
                   + [f"Key{c}" for c in "ASDFGHJKL"] + ["Semicolon", "Quote"]
                   + [f"Key{c}" for c in "ZXCVBNM"] + ["Comma", "Period", "Slash"]))
SC_CODE.update({0x2B: "Backslash", 0x56: "IntlBackslash", 0x73: "IntlRo"})
LAYOUTS_KEY = r"SYSTEM\CurrentControlSet\Control\Keyboard Layouts"


def windows_layouts():
    out = {}
    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, LAYOUTS_KEY) as root:
        for i in range(winreg.QueryInfoKey(root)[0]):
            klid = winreg.EnumKey(root, i).upper()
            if klid[0] in "EF":  # input method editors, not keyboard layouts
                continue
            with winreg.OpenKey(root, klid) as k:
                try:
                    name = winreg.QueryValueEx(k, "Layout Text")[0]
                    dll = winreg.QueryValueEx(k, "Layout File")[0].upper()
                except OSError:
                    continue
            if dll in LAYER_DRIVER_FILES:
                print(f"skip {klid} {name}: {dll} depends on the keyboard layer driver", file=sys.stderr)
                continue
            try:
                out[klid] = {"name": name, "keys": winlayout.read_layout(klid)}
            except OSError as e:
                print(f"skip {klid} {name}: {e}", file=sys.stderr)
    return out


def xkb_layouts():
    wsl_dir = subprocess.run(["wsl", "-d", "Ubuntu", "--", "wslpath", "-a", HERE.replace("\\", "/")],
                             capture_output=True, text=True, check=True).stdout.strip()
    raw = subprocess.run(["wsl", "-d", "Ubuntu", "--", "python3", f"{wsl_dir}/xkblayout.py", "--all"],
                         capture_output=True, check=True).stdout.decode("utf-8")
    data = json.loads(raw)
    for v in data.values():
        v["keys"] = {int(sc): {lvl: tuple(x) for lvl, x in lv.items()} for sc, lv in v["keys"].items()}
    return data


def tok(entry, level):
    ch, dead = entry
    if ch is None or (dead and level == "altgr") or not ch.isprintable() or any(c.isspace() for c in ch):
        return "{none}"
    return ch


def shape(keys):
    """The layout's shape: iso (the extra key left of Z, and the key left of Enter on the home row) or
    ansi (one key left of Enter, on the top row), and whether it has the ABNT/JIS key right of /.
    The key left of Z is drawn only where it types something no other key types unshifted:
    many layouts give it a copy of another key (US: backslash), which a US-shaped board doesn't have."""
    ib, bs = keys[IB], keys[BS]
    others = {keys[sc]["base"][0] for sc in SCANS + [BS]}
    iso = ib["base"][0] is not None and ib["base"][0] not in others
    ro = keys.get(RO, {}).get("base", (None,))[0] is not None
    return iso, ro


def build_rows(keys):
    iso, ro = shape(keys)
    r1, r2, r3, r4 = list(winlayout.ROW1), list(winlayout.ROW2), list(winlayout.ROW3), list(winlayout.ROW4)
    if iso:
        r3.append(BS)
        r4.insert(0, IB)
    else:
        r2.append(BS)
    if ro:
        r4.append(RO)
    drawn = r1 + r2 + r3 + r4
    codes = dict(zip(winlayout.ROW1 + winlayout.ROW2 + winlayout.ROW3 + winlayout.ROW4, sum(POSITION_ROWS, [])))
    codes.update({BS: "KC_NONUS_HASH" if iso else "KC_BSLASH", IB: "KC_NONUS_BSLASH", RO: "KC_RO"})
    rows, seen = {}, set()
    for level in ("base", "shift", "altgr"):
        out = []
        for r in (r1, r2, r3, r4):
            row = []
            for sc in r:
                t = tok(keys[sc][level], level)
                if level == "base":
                    # A key that types nothing unshifted, or the same character as a key before it, is
                    # named by its position: "{@KC_X:shown}" (layouts.ts keycodeForToken, tokenText).
                    if t == "{none}" or t in seen:
                        t = "{@" + codes[sc] + ":" + ("" if t == "{none}" else t) + "}"
                    seen.add(t)
                row.append(t)
            out.append(" ".join(row))
        rows[level] = out
    return drawn, rows


def problems(keys, drawn, rows):
    return None


def full_rows(rows):
    """Rows 1-4 as Keybard's six rows (function row, number row with backspace, ..., modifiers)."""
    d = rows["base"]
    s = rows["shift"]
    wrap = lambda r: [FROW, r[0] + " {backspace}", "{tab} " + r[1], "{capslock} " + r[2] + " {enter}",
                      "{shiftleft} " + r[3] + " {shiftright}", MODS]
    out = {"default": wrap(d), "shift": wrap(s)}
    a = rows["altgr"]
    if any(t != "{none}" for r in a for t in r.split(" ")):
        n = "{none}"
        out["altgr"] = ["", a[0] + " " + n, n + " " + a[1], n + " " + a[2] + " " + n, n + " " + a[3] + " " + n, ""]
    return out


def label_for(names, first=None):
    """The OS names of a merged entry: `first` leads, then the rest A to Z; past three, a count."""
    rest = sorted(set(names) - {first}, key=str.casefold)
    names = ([first] if first else []) + rest
    if len(names) <= 3:
        return " / ".join(names)
    return f"{' / '.join(names[:2])} and {len(names) - 2} more"


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    sources = []  # (os, os id, name, keys)
    for klid, v in sorted(windows_layouts().items()):
        sources.append(("windows", klid, v["name"], v["keys"]))
    for xid, v in sorted(xkb_layouts().items()):
        sources.append(("xkb", xid, v["name"], v["keys"]))

    groups, skipped, hand_fixture = {}, [], {}
    for os_name, os_id, name, keys in sources:
        drawn, rows = build_rows(keys)
        why = problems(keys, drawn, rows)
        if why:
            skipped.append(f"{os_name} {os_id} {name}: {why}")
            continue
        sig = json.dumps(rows, ensure_ascii=False, sort_keys=True)
        g = groups.setdefault(sig, {"rows": rows, "members": []})
        g["members"].append((os_name, os_id, name))
        if os_name == "windows" and os_id in HAND_WINDOWS and HAND_WINDOWS[os_id] not in hand_fixture:
            dead = {SC_CODE[sc]: keys[sc]["base"][0] for sc in drawn if keys[sc]["base"][1]}
            hand_fixture[HAND_WINDOWS[os_id]] = {"klid": os_id, **full_rows(rows), "dead": dead}

    layouts, index_list, win_map, xkb_map = {}, [], {}, {}
    windows_names = {n for o, _, n, _ in sources if o == "windows"} | set(HAND_LABELS)
    def agrees(hand, name):
        words = set(re.split(r"[\s(),/-]+", name.casefold()))
        return any((w in words) if " " not in w and "-" not in w else (w in name.casefold()) for w in HAND_WORDS[hand])

    # A group holding a hand-written layout keeps only the members named like it; the others (a layout that
    # happens to type the same, such as Maori and US) become an entry of their own under their own names.
    split = []
    for g in groups.values():
        hand = next((HAND_WINDOWS[i] for o, i, _ in g["members"] if o == "windows" and i in HAND_WINDOWS), None)
        if not hand:
            split.append(g)
            continue
        keep = [m for m in g["members"] if m[1] in HAND_WINDOWS or agrees(hand, m[2])]
        rest = [m for m in g["members"] if m not in keep]
        split.append({"rows": g["rows"], "members": keep})
        if rest:
            split.append({"rows": g["rows"], "members": rest, "twin": True})
    entries = []
    for g in split:
        hand = None if g.get("twin") else next((HAND_WINDOWS[i] for o, i, _ in g["members"] if o == "windows" and i in HAND_WINDOWS), None)
        win = [m for m in g["members"] if m[0] == "windows"]
        xkb = [m for m in g["members"] if m[0] == "xkb"]
        if hand:
            gid = hand
        elif win:
            gid = "win-" + min(i for _, i, _ in win).lower()
        else:
            # The plainest member names the entry: a layout with no variant, then the shortest name.
            first = min(xkb, key=lambda m: ("(" in m[1], m[2] not in HAND_LABELS, m[2] not in windows_names,
                                            len(m[2]), m[1]))
            gid = "xkb-" + first[1].replace("(", "-").replace(")", "")
        names = [n for _, _, n in win] or [n for _, _, n in xkb]
        label = label_for(names, None if win else first[2])
        # A Linux layout named like a Windows one types something different (else they'd be one entry).
        if not win and any(n in windows_names for n in names) and "(Windows" not in label:
            label += " (Linux)"
        entries.append((gid, hand, label, g))
    for gid, hand, label, g in entries:
        for o, i, _ in g["members"]:
            (win_map if o == "windows" else xkb_map)[i] = gid
        if hand:
            continue
        layouts[gid] = [label, g["rows"]["base"], g["rows"]["shift"],
                        g["rows"]["altgr"] if "altgr" in full_rows(g["rows"]) else None]
        index_list.append([gid, label])
    # Labels still shared: add the OS layout id.
    seen = {}
    for item in index_list:
        seen.setdefault(item[1], []).append(item)
    for label, items in seen.items():
        if len(items) > 1 or label in HAND_LABELS:
            for item in items:
                item[1] = f"{label} [{item[0]}]"
                layouts[item[0]][0] = item[1]

    index_list.sort(key=lambda x: x[1].casefold())
    data_dir = os.path.join(ROOT, "src", "data")
    os.makedirs(data_dir, exist_ok=True)
    dump = lambda path, obj: open(path, "w", encoding="utf-8", newline="\n").write(
        json.dumps(obj, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n")
    dump(os.path.join(data_dir, "osLayouts.json"), layouts)
    dump(os.path.join(data_dir, "osLayoutIndex.json"),
         {"list": index_list, "windows": dict(sorted(win_map.items())), "xkb": dict(sorted(xkb_map.items()))})
    dump(os.path.join(ROOT, "tests", "fixtures", "os-layouts-hand.json"), hand_fixture)
    print(f"{len(sources)} OS layouts -> {len(groups)} distinct maps -> {len(layouts)} new entries; "
          f"{len(skipped)} skipped")
    for s in skipped:
        print("  skipped:", s)


if __name__ == "__main__":
    main()
