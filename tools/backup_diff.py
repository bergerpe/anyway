#!/usr/bin/env python3
"""Zwei Anyway-Sicherungen vergleichen: geänderte Bytes, nach Tabellen gruppiert.

    backup_diff.py VORHER.json NACHHER.json [--context 16]

Verglichen werden nur Adressen, die in beiden Sicherungen enthalten sind. Die zweite
Kopie jeder Tabelle (+0x40000) wird als "Kopie" markiert, damit man sieht, ob beide
geschrieben wurden.
"""
import argparse, base64, json

TABLES = [  # Start, Name, Eintragsgröße (für "Eintrag n, Offset x")
    (0x01000000, "Kanäle", 0x80),
    (0x02080000, "Roaming-Kanäle", None),
    (0x02100000, "Scanlisten", None),
    (0x03140000, "SMS-Vorlagen", None),
    (0x033C0000, "UKW-Rundfunk", None),
    (0x03500000, "Einschalttext/Allgemein?", None),
    (0x03600000, "Zonen", None),
    (0x03680000, "Radio-IDs", None),
    (0x03700000, "Statusmeldungen", None),
    (0x037C0000, "Adressbuch analog", None),
    (0x03880000, "AM-Flugfunk", None),
    (0x03A00000, "DMR-Sprechgruppen", 200),
]


def load(path):
    j = json.load(open(path))
    mem = {}
    for r in j["regions"]:
        base = int(r["addr"], 16)
        for i, b in enumerate(base64.b64decode(r["data"])):
            mem[base + i] = b
    return mem


def where(addr):
    copy = ""
    for start, name, size in TABLES:
        for off, tag in ((0, ""), (0x40000, " (Kopie)")):
            s = start + off
            if s <= addr < s + 0x40000:
                rel = addr - s
                entry = f" Eintrag {rel // size + 1}, Offset 0x{rel % size:02X}" if size else f" +0x{rel:X}"
                return f"{name}{tag}{entry}"
    return f"unbekannt (Bank 0x{addr & ~0x3FFFF:08X})"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("before")
    ap.add_argument("after")
    a = ap.parse_args()
    m1, m2 = load(a.before), load(a.after)
    common = sorted(set(m1) & set(m2))
    changed = [x for x in common if m1[x] != m2[x]]
    only_after = len(set(m2) - set(m1))
    print(f"{len(common)} gemeinsame Bytes, {len(changed)} geändert, {only_after} nur in NACHHER")

    # zusammenhängende Änderungen (Lücken bis 4 Bytes zusammenfassen)
    runs = []
    for x in changed:
        if runs and x - runs[-1][1] <= 4:
            runs[-1][1] = x
        else:
            runs.append([x, x])
    for s, e in runs:
        old = bytes(m1[i] for i in range(s, e + 1))
        new = bytes(m2[i] for i in range(s, e + 1))
        print(f"{s:08X}  {where(s)}")
        print(f"   vorher  {old.hex(' ')}")
        print(f"   nachher {new.hex(' ')}")


if __name__ == "__main__":
    main()
