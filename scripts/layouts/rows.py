"""Turn a read layout into Keybard's LAYOUTS rows (default, shift, altgr), ISO or ANSI shape."""
from winlayout import ROW1, ROW2, ROW3, ROW4, SC_BACKSLASH, SC_INTL_BACKSLASH, SC_INTL_RO

FROW = "{escape} {f1} {f2} {f3} {f4} {f5} {f6} {f7} {f8} {f9} {f10} {f11} {f12}"
MODS = "{controlleft} {altleft} {metaleft} {space} {metaright} {altright} {controlright}"


def token(entry, level):
    ch, dead = entry
    if ch is None or (dead and level == "altgr"):
        return "{none}"
    if len(ch) == 1 and (ord(ch) < 0x20 or ch in " \x7f"):
        return "{none}"
    if ch.isspace() or " " in ch:
        return "{none}"
    return ch


def shape(keys):
    """iso: the 0x2B key ends the home row and 0x56 starts the bottom row; ansi: 0x2B ends the top row."""
    has_intl = keys[SC_INTL_BACKSLASH]["base"][0] not in (None, "")
    return "iso" if has_intl else "ansi"


def rows(keys, level, kind=None):
    kind = kind or shape(keys)
    t = lambda sc: token(keys[sc][level], level)
    has_ro = keys[SC_INTL_RO]["base"][0] is not None
    r1 = [t(sc) for sc in ROW1]
    r2 = [t(sc) for sc in ROW2]
    r3 = [t(sc) for sc in ROW3]
    r4 = [t(sc) for sc in ROW4]
    if kind == "iso":
        r3.append(t(SC_BACKSLASH))
        r4.insert(0, t(SC_INTL_BACKSLASH))
    else:
        r2.append(t(SC_BACKSLASH))
    if has_ro:
        r4.append(t(SC_INTL_RO))
    if level == "altgr":
        n = "{none}"
        return ["", " ".join(r1 + [n]), " ".join([n] + r2), " ".join([n] + r3 + [n]), " ".join([n] + r4 + [n]), ""]
    return [FROW, " ".join(r1 + ["{backspace}"]), " ".join(["{tab}"] + r2),
            " ".join(["{capslock}"] + r3 + ["{enter}"]), " ".join(["{shiftleft}"] + r4 + ["{shiftright}"]), MODS]


def layout_rows(keys, kind=None):
    out = {"default": rows(keys, "base", kind), "shift": rows(keys, "shift", kind)}
    alt = rows(keys, "altgr", kind)
    if any(tok != "{none}" for r in alt for tok in r.split() if r):
        out["altgr"] = alt
    return out
