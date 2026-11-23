#!/usr/bin/env python3
"""Zwei Anyway-Sicherungen vergleichen: geänderte Bytes, nach Tabellen gruppiert.

    backup_diff.py VORHER.json NACHHER.json [--context 16]

Verglichen werden nur Adressen, die in beiden Sicherungen enthalten sind. Die Kopien der
Tabellen (X ± 0x40000) wandern beim Schreiben einen Block weiter; mit --nur-tabellen werden
nur die Tabellen selbst (0x80000-ausgerichtet) verglichen, ohne Kopien.
"""
import argparse, base64, json

# Tabellen liegen an 0x80000-ausgerichteten Adressen X; die ungeraden 0x40000-Blöcke
# dazwischen enthalten Kopien (mal von der Tabelle darunter, mal von der darüber).
TABLES = {  # X: (Name, Eintragsgröße für "Eintrag n, Offset x")
    0x01000000: ("Kanäle Bank 0 (1–128)", 0x80),
    0x01800000: ("Kanäle Bank 16 (2049–2176)", 0x80),
    0x01F80000: ("Kanäle Bank 31 (3969–4000, VFO)", 0x80),
    0x02000000: ("? (u16-Liste)", None),
    0x02080000: ("Roaming", None),
    0x02100000: ("Scanlisten", None),
    0x02980000: ("?", None),
    0x03180000: ("SMS-Vorlagen", None),
    0x03400000: ("UKW-Rundfunk", None),
    0x03480000: ("Allgemein? / Kanal-Bitmap @0x2A00", None),
    0x03500000: ("Einschalttext/Allgemein?", None),
    0x03580000: ("?", None),
    0x03600000: ("Zonen", None),
    0x03680000: ("Radio-IDs", None),
    0x03700000: ("Statusmeldungen", None),
    0x03780000: ("?", None),
    0x03800000: ("Adressbuch analog?", None),
    0x03880000: ("AM-Flugfunk", None),
    0x03900000: ("?", None),
    0x03980000: ("?", None),
    0x03A00000: ("DMR-Sprechgruppen", 200),
    0x03F00000: ("?", None),
}


def load(path):
    j = json.load(open(path))
    mem = {}
    for r in j["regions"]:
        base = int(r["addr"], 16)
        for i, b in enumerate(base64.b64decode(r["data"])):
            mem[base + i] = b
    return mem


def is_copy(addr):
    return addr % 0x80000 >= 0x40000


def where(addr):
    if is_copy(addr):
        return f"Kopie (Block 0x{addr & ~0x3FFFF:08X})"
    x = addr & ~0x7FFFF
    if x in TABLES:
        name, size = TABLES[x]
        rel = addr - x
        entry = f" Eintrag {rel // size + 1}, Offset 0x{rel % size:02X}" if size else f" +0x{rel:X}"
        return name + entry
    return f"unbekannt (Bank 0x{x:08X})"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("before")
    ap.add_argument("after")
    ap.add_argument("--nur-tabellen", action="store_true", help="Kopien (X ± 0x40000) ausblenden")
    a = ap.parse_args()
    m1, m2 = load(a.before), load(a.after)
    common = sorted(set(m1) & set(m2))
    if a.nur_tabellen:
        common = [x for x in common if not is_copy(x) and x >= 0x01000000]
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
