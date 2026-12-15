"""Read a Windows keyboard layout's base, Shift and AltGr characters with ToUnicodeEx.

Loads the layout with LoadKeyboardLayout (KLF_NOTELLSHELL, not activated), reads every key with
ToUnicodeEx's "don't change keyboard state" flag, then unloads it again if it wasn't already loaded.
The computer's input settings are not changed.
"""
import ctypes
from ctypes import wintypes

user32 = ctypes.WinDLL("user32", use_last_error=True)
user32.LoadKeyboardLayoutW.restype = ctypes.c_void_p
user32.LoadKeyboardLayoutW.argtypes = [wintypes.LPCWSTR, wintypes.UINT]
user32.UnloadKeyboardLayout.argtypes = [ctypes.c_void_p]
user32.GetKeyboardLayoutList.argtypes = [ctypes.c_int, ctypes.POINTER(ctypes.c_void_p)]
user32.MapVirtualKeyExW.argtypes = [wintypes.UINT, wintypes.UINT, ctypes.c_void_p]
user32.ToUnicodeEx.argtypes = [wintypes.UINT, wintypes.UINT, ctypes.POINTER(ctypes.c_ubyte),
                               wintypes.LPWSTR, ctypes.c_int, wintypes.UINT, ctypes.c_void_p]

KLF_NOTELLSHELL = 0x80
MAPVK_VSC_TO_VK = 1
VK_SHIFT, VK_CONTROL, VK_MENU, VK_LCONTROL, VK_RMENU = 0x10, 0x11, 0x12, 0xA2, 0xA5

# Scan codes in Keybard's row order (layouts.ts): number row, top, home, bottom.
ROW1 = [0x29] + list(range(0x02, 0x0E))      # ` 1..0 - =
ROW2 = list(range(0x10, 0x1C))               # q..p [ ]
ROW3 = list(range(0x1E, 0x29))               # a..l ; '
ROW4 = list(range(0x2C, 0x36))               # z..m , . /
SC_BACKSLASH, SC_INTL_BACKSLASH, SC_INTL_RO = 0x2B, 0x56, 0x73


def loaded_layouts():
    n = user32.GetKeyboardLayoutList(0, None)
    buf = (ctypes.c_void_p * n)()
    user32.GetKeyboardLayoutList(n, buf)
    return {b for b in buf if b}


def _char(hkl, sc, state):
    vk = user32.MapVirtualKeyExW(sc, MAPVK_VSC_TO_VK, hkl)
    if not vk:
        return None, False
    out = ctypes.create_unicode_buffer(16)
    n = user32.ToUnicodeEx(vk, sc, state, out, 16, 0x4, hkl)
    if n == 0:
        return None, False
    if n < 0:
        return out.value[:1], True
    return out.value[:n], False


def read_layout(klid):
    """{scancode: {"base": (char, dead), "shift": ..., "altgr": ...}} for every key Keybard draws."""
    before = loaded_layouts()
    hkl = user32.LoadKeyboardLayoutW(klid, KLF_NOTELLSHELL)
    if not hkl:
        raise OSError(f"LoadKeyboardLayout({klid}) failed: {ctypes.get_last_error()}")
    try:
        levels = {}
        for name, downs in (("base", []), ("shift", [VK_SHIFT]),
                            ("altgr", [VK_CONTROL, VK_MENU, VK_LCONTROL, VK_RMENU])):
            state = (ctypes.c_ubyte * 256)()
            for vk in downs:
                state[vk] = 0x80
            levels[name] = state
        keys = {}
        for sc in ROW1 + ROW2 + ROW3 + ROW4 + [SC_BACKSLASH, SC_INTL_BACKSLASH, SC_INTL_RO]:
            keys[sc] = {lvl: _char(hkl, sc, st) for lvl, st in levels.items()}
        return keys
    finally:
        if hkl not in before:
            user32.UnloadKeyboardLayout(hkl)
