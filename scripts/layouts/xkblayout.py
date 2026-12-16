"""Read an xkb layout's base, Shift and AltGr characters by compiling the real keymap with libxkbcommon.

Run on Linux (WSL Ubuntu here): python3 xkblayout.py se [variant] -> JSON on stdout, keyed by the PC
scan code Keybard's rows use (the same numbers as evdev codes, except the ABNT/JIS key RO).
Each level is [character or null, dead]. A level that types what the base level types (the key has no
AltGr level) is null, as Windows reports nothing there.
"""
import ctypes
import json
import sys

xkb = ctypes.CDLL("libxkbcommon.so.0")


class RuleNames(ctypes.Structure):
    _fields_ = [(n, ctypes.c_char_p) for n in ("rules", "model", "layout", "variant", "options")]


xkb.xkb_context_new.restype = ctypes.c_void_p
xkb.xkb_keymap_new_from_names.restype = ctypes.c_void_p
xkb.xkb_keymap_new_from_names.argtypes = [ctypes.c_void_p, ctypes.POINTER(RuleNames), ctypes.c_int]
xkb.xkb_state_new.restype = ctypes.c_void_p
xkb.xkb_state_new.argtypes = [ctypes.c_void_p]
xkb.xkb_state_update_key.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int]
xkb.xkb_state_key_get_one_sym.restype = ctypes.c_uint32
xkb.xkb_state_key_get_one_sym.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
xkb.xkb_keysym_to_utf8.argtypes = [ctypes.c_uint32, ctypes.c_char_p, ctypes.c_size_t]
xkb.xkb_keysym_get_name.argtypes = [ctypes.c_uint32, ctypes.c_char_p, ctypes.c_size_t]
xkb.xkb_state_unref.argtypes = [ctypes.c_void_p]
xkb.xkb_keymap_unref.argtypes = [ctypes.c_void_p]

EVDEV_LSHIFT, EVDEV_RALT = 42, 100
DEAD = {"dead_grave": "`", "dead_acute": "´", "dead_circumflex": "^", "dead_tilde": "~", "dead_macron": "¯",
        "dead_breve": "˘", "dead_abovedot": "˙", "dead_diaeresis": "¨", "dead_abovering": "˚",
        "dead_doubleacute": "˝", "dead_caron": "ˇ", "dead_cedilla": "¸", "dead_ogonek": "˛",
        "dead_iota": "ͺ", "dead_belowdot": "̣", "dead_hook": "̉", "dead_horn": "̛", "dead_stroke": "/",
        "dead_greek": "µ", "dead_currency": "¤", "dead_semivoiced_sound": "゜", "dead_voiced_sound": "゛"}

ROW1 = [0x29] + list(range(0x02, 0x0E))
ROW2 = list(range(0x10, 0x1C))
ROW3 = list(range(0x1E, 0x29))
ROW4 = list(range(0x2C, 0x36))
SCANS = ROW1 + ROW2 + ROW3 + ROW4 + [0x2B, 0x56, 0x73]
EVDEV = {0x73: 89}  # RO; every other scan code here is its evdev code


def sym_char(sym):
    if not sym:
        return None, False
    name = ctypes.create_string_buffer(64)
    xkb.xkb_keysym_get_name(sym, name, 64)
    n = name.value.decode()
    if n.startswith("dead_"):
        return DEAD.get(n, n), True
    buf = ctypes.create_string_buffer(16)
    if xkb.xkb_keysym_to_utf8(sym, buf, 16) <= 0:
        return None, False
    ch = buf.value.decode("utf-8")
    return (ch if ch and ch.isprintable() else None), False


def read_layout(layout, variant=""):
    ctx = xkb.xkb_context_new(0)
    names = RuleNames(b"evdev", b"pc105", layout.encode(), variant.encode(), b"")
    keymap = xkb.xkb_keymap_new_from_names(ctx, ctypes.byref(names), 0)
    if not keymap:
        raise SystemExit(f"no keymap for {layout}({variant})")
    keys = {}
    for sc in SCANS:
        code = EVDEV.get(sc, sc) + 8
        out = {}
        for level, held in (("base", []), ("shift", [EVDEV_LSHIFT]), ("altgr", [EVDEV_RALT])):
            st = xkb.xkb_state_new(keymap)
            for k in held:
                xkb.xkb_state_update_key(st, k + 8, 1)
            out[level] = sym_char(xkb.xkb_state_key_get_one_sym(st, code))
            xkb.xkb_state_unref(st)
        if out["altgr"] == out["base"]:
            out["altgr"] = (None, False)
        keys[sc] = out
    xkb.xkb_keymap_unref(keymap)
    return keys


def all_layouts(lst="/usr/share/X11/xkb/rules/evdev.lst"):
    """Every layout and variant evdev.lst names: [(layout, variant, description)]."""
    out, section = [], None
    for line in open(lst, encoding="utf-8"):
        if line.startswith("!"):
            section = line[1:].strip()
            continue
        if not line.strip():
            continue
        name, desc = line.strip().split(None, 1)
        if section == "layout":
            out.append((name, "", desc))
        elif section == "variant":
            layout, desc = desc.split(":", 1)
            out.append((layout.strip(), name, desc.strip()))
    return out


if __name__ == "__main__":
    if sys.argv[1] == "--all":
        result = {}
        for layout, variant, desc in all_layouts():
            try:
                keys = read_layout(layout, variant)
            except SystemExit:
                continue
            xkb_id = f"{layout}({variant})" if variant else layout
            result[xkb_id] = {"name": desc, "keys": {str(k): v for k, v in keys.items()}}
        json.dump(result, sys.stdout, ensure_ascii=False)
    else:
        keys = read_layout(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "")
        json.dump({str(k): v for k, v in keys.items()}, sys.stdout, ensure_ascii=False)
