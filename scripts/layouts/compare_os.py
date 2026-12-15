"""Compare what a layout types on Windows (ToUnicodeEx) and on Linux (xkb, compiled in WSL), key by key.

    python scripts/layouts/compare_os.py 0000041D se

Prints every key and level where the two differ; base and Shift first, then AltGr.
Needs Windows with WSL (Ubuntu) and libxkbcommon there.
"""
import json
import os
import subprocess
import sys

import winlayout

HERE = os.path.dirname(os.path.abspath(__file__))


def xkb_keys(layout, variant=""):
    wsl_path = subprocess.run(["wsl", "-d", "Ubuntu", "--", "wslpath", "-a", HERE.replace("\\", "/")],
                              capture_output=True, text=True, check=True).stdout.strip()
    out = subprocess.run(["wsl", "-d", "Ubuntu", "--", "python3", f"{wsl_path}/xkblayout.py", layout, variant],
                         capture_output=True, check=True).stdout.decode("utf-8")
    return {int(k): {lvl: tuple(x) for lvl, x in v.items()} for k, v in json.loads(out).items()}


def show(v):
    ch, dead = v
    return "(nothing)" if ch is None else ch + (" (dead)" if dead else "")


def main():
    klid, layout = sys.argv[1], sys.argv[2]
    variant = sys.argv[3] if len(sys.argv) > 3 else ""
    win, lin = winlayout.read_layout(klid), xkb_keys(layout, variant)
    for levels in (("base", "shift"), ("altgr",)):
        for sc, w in win.items():
            if sc == winlayout.SC_INTL_RO and w["base"][0] is None:
                continue
            for lvl in levels:
                if tuple(w[lvl]) != tuple(lin[sc][lvl]):
                    print(f"scan {sc:#04x} {lvl}: Windows {show(w[lvl])} | Linux {show(lin[sc][lvl])}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
