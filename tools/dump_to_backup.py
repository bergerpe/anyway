#!/usr/bin/env python3
"""Converts a memory dump (folder with <ADDRESS>.bin from `anytone.py read --outdir`) into an
Anyway backup file, which the app opens under "Sicherung › Sicherung öffnen".

    dump_to_backup.py DUMP_DIR OUT.json [--only 01000000,03a00000]
"""
import argparse, base64, datetime, json, os

FORMAT = "anyway.d890uv.backup"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("dump_dir")
    ap.add_argument("out")
    ap.add_argument("--only", help="nur diese Startadressen (hex, kommagetrennt)")
    a = ap.parse_args()
    only = {int(x, 16) for x in a.only.split(",")} if a.only else None

    regions = []
    for f in sorted(os.listdir(a.dump_dir)):
        if not f.endswith(".bin"):
            continue
        addr = int(f[:8], 16)
        if only and addr not in only:
            continue
        data = open(os.path.join(a.dump_dir, f), "rb").read()
        regions.append({"addr": f"{addr:08X}", "data": base64.b64encode(data).decode("ascii")})

    backup = {
        "format": FORMAT,
        "version": 1,
        "createdAt": datetime.datetime.now(datetime.UTC).isoformat(timespec="seconds"),
        "radio": {"model": "D890UV", "variant": 3, "hardware": "V100"},
        "source": "tools/dump_to_backup.py",
        "regions": regions,
    }
    with open(a.out, "w", encoding="ascii") as f:
        json.dump(backup, f, separators=(",", ":"))
    print(f"{len(regions)} Bereiche, {sum(len(base64.b64decode(r['data'])) for r in regions)} Bytes -> {a.out}")


if __name__ == "__main__":
    main()
