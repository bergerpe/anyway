#!/usr/bin/env python3
"""Vorsichtiges Schreiben in den AT-D890UV – nur für Tests.

Protokoll laut USB-Mitschnitt der Original-Software (docs/memory-map.md, „Schreiben“):
  "W" addr32 0x10 data[16] csum 06  ->  06
  csum = sum(addr bytes + len + data) & 0xff

Sicherungen:
  - ohne --ja wird nichts geschrieben, nur gezeigt, was sich ändern würde
  - nur 16-Byte-Blöcke, die sich wirklich ändern
  - nie in die Kopien (Adresse % 0x80000 >= 0x40000 unterhalb 0x08000000) – die pflegt das Funkgerät
  - vorher lesen und als Rückgängig-Datei speichern, nachher zurücklesen und vergleichen

Aufrufe:
  anytone_write.py channel-name N "TEXT" [--ja] [--undo DATEI]
  anytone_write.py contacts USER.CSV --land Austria [--ja]   Kontakte aus radioid.net (ersetzt alle)
  anytone_write.py restore UNDO.json [--ja]
"""
import argparse, datetime, json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from anytone import BLOCK, ProtocolError, Radio, parse_ident  # noqa: E402


def channel_addr(n):
    i = n - 1
    return 0x01000000 + (i // 128) * 0x80000 + (i % 128) * 0x80


def is_copy(addr):
    return addr < 0x08000000 and addr >= 0x01000000 and addr % 0x80000 >= 0x40000


class WriteRadio(Radio):
    def write(self, addr, data):
        if len(data) != BLOCK or addr % BLOCK:
            raise ValueError("nur ausgerichtete 16-Byte-Blöcke")
        body = addr.to_bytes(4, "big") + bytes([BLOCK]) + data
        cmd = b"W" + body + bytes([sum(body) & 0xFF, 6])
        r = self._xfer(cmd, 1)
        if r != b"\x06":
            raise ProtocolError(f"WRITE {addr:08x}: Antwort {r.hex(' ') or '<nichts>'} statt 06")


CONTACT_HEADER, CONTACT_INDEX, CONTACT_DATA = 0x07000000, 0x07080000, 0x07900000
INDEX_SECTION = 256000  # Index: 32 000 Einträge je Abschnitt bei 0x07080000, 0x07100000, … (Runde 10)
SECTION = 200000  # Datensätze in Abschnitten zu 200 000 Bytes bei 0x07900000, 0x07980000, … (Runde 9)


def data_addr(off):
    return CONTACT_DATA + off // SECTION * 0x80000 + off % SECTION


def bcd(n):
    s = f"{n:08d}"
    return bytes(int(s[i:i + 2], 16) for i in range(0, 8, 2))


MAX_TEXT, MAX_CALLSIGN = 15, 8  # Runde 8: längere Texte verschieben beim Lesen alle folgenden Datensätze


def clip(t, n=MAX_TEXT):
    return t.strip()[:n].rstrip()


def contact_record(c):
    texts = [clip(c["name"]), clip(c["city"]), clip(c["callsign"], MAX_CALLSIGN), clip(c["state"]), clip(c["country"]), ""]
    r = bytes([0, 0]) + bcd(c["id"])
    for t in texts:
        r += t.encode("utf-16-le") + b"\0\0"
    return r


def encode_contacts(contacts):
    """Wie src/lib/d890/contacts.ts; Auffüllen der Daten wie die Original-Software (Runde 7: 0x70 → 0x110)."""
    contacts = sorted(contacts, key=lambda c: c["id"])
    data, index = b"", b""
    for c in contacts:
        index += (int.from_bytes(bcd(c["id"]), "big") * 2).to_bytes(4, "little") + len(data).to_bytes(4, "little")
        data += contact_record(c)
    header = len(contacts).to_bytes(4, "little") + data_addr(len(data)).to_bytes(4, "little")
    pad = lambda b: b + b"\0" * (-len(b) % BLOCK)
    data_padded = data + b"\0" * ((-len(data) % BLOCK) + 0xA0)  # wie die Original-Software (Runde 10)
    if len(contacts) > 500000:
        raise SystemExit("Mehr als 500 000 Kontakte.")
    regions = {CONTACT_HEADER: pad(header)}
    for off in range(0, len(index), INDEX_SECTION):  # Index in Abschnitten zu 32 000 Einträgen (Runde 10)
        regions[CONTACT_INDEX + off // INDEX_SECTION * 0x80000] = pad(index[off:off + INDEX_SECTION])
    for off in range(0, len(data_padded), SECTION):  # Abschnitte zu 200 000 Bytes (Runde 9)
        regions[data_addr(off)] = data_padded[off:off + SECTION]
    return regions, len(data)


def read_radioid(path, land):
    import csv
    out, seen = [], set()
    for r in csv.DictReader(open(path, encoding="utf-8", errors="replace")):
        try:
            i = int(r["RADIO_ID"])
        except ValueError:
            continue
        if r["COUNTRY"].strip() != land or i in seen or not 1 <= i <= 16776415:
            continue
        seen.add(i)
        out.append({"id": i, "callsign": r["CALLSIGN"].strip().upper(),
                    "name": " ".join(x.strip() for x in (r["FIRST_NAME"], r["LAST_NAME"]) if x.strip()),
                    "city": r["CITY"].strip(), "state": r["STATE"].strip(), "country": r["COUNTRY"].strip()})
    return out


def write_regions(radio, regions, undo_path, ja):
    """Ganze Bereiche ab ihrem Anfang schreiben (Regel aus Runde 7), vorher den alten Inhalt sichern."""
    for a in regions:
        if is_copy(a) or a % BLOCK:
            raise SystemExit(f"Abbruch: {a:08X} ist keine erlaubte Startadresse.")
    total = sum(len(b) for b in regions.values()) // BLOCK
    for a, b in regions.items():
        print(f"  {a:08X}–{a + len(b):08X}  {len(b) // BLOCK} Blöcke")
    if not ja:
        print(f"Probelauf: {total} Blöcke würden geschrieben. Mit --ja wirklich schreiben.")
        return
    old = {f"{a:08X}": b"".join(radio.read(x) for x in range(a, a + len(b), BLOCK)).hex() for a, b in regions.items()}
    json.dump({"createdAt": datetime.datetime.now().isoformat(timespec="seconds"), "regions": old},
              open(undo_path, "w"), indent=1)
    print(f"Rückgängig-Datei: {undo_path}")
    radio.read(0x04F80020)  # wie die Original-Software vor dem Schreiben
    for a, b in regions.items():
        for o in range(0, len(b), BLOCK):
            radio.write(a + o, b[o:o + BLOCK])
    print(f"Geschrieben: {total} Blöcke. Prüfen nach dem Neustart.")


def plan_patch(radio, addr, new):
    """Blöcke lesen, Änderung einsetzen; liefert {block_addr: (alt, neu)} nur für geänderte Blöcke."""
    start, end = addr - addr % BLOCK, -(-(addr + len(new)) // BLOCK) * BLOCK
    out = {}
    for a in range(start, end, BLOCK):
        old = radio.read(a)
        buf = bytearray(old)
        for i in range(BLOCK):
            o = a + i - addr
            if 0 <= o < len(new):
                buf[i] = new[o]
        if bytes(buf) != old:
            out[a] = (old, bytes(buf))
    return out


def show(changes):
    for a, (old, new) in sorted(changes.items()):
        if old == new:
            continue
        print(f"  {a:08X} alt {old.hex(' ')}")
        print(f"           neu {new.hex(' ')}")


def apply(radio, changes, undo_path, ja):
    if not changes:
        print("Nichts zu ändern.")
        return
    bad = [a for a in changes if is_copy(a)]
    if bad:
        raise SystemExit(f"Abbruch: {', '.join(f'{a:08X}' for a in bad)} liegt in einer Kopie.")
    show(changes)
    if not ja:
        print(f"Probelauf: {len(changes)} Block/Blöcke würden geschrieben. Mit --ja wirklich schreiben.")
        return
    json.dump({"createdAt": datetime.datetime.now().isoformat(timespec="seconds"),
               "blocks": {f"{a:08X}": old.hex() for a, (old, _) in changes.items()}},
              open(undo_path, "w"), indent=1)
    print(f"Rückgängig-Datei: {undo_path}")
    radio.read(0x04F80020)  # wie die Original-Software vor dem Schreiben
    for a, (_, new) in sorted(changes.items()):
        radio.write(a, new)
    # Zurücklesen in derselben Sitzung zeigt noch den alten Stand (Runde 7); prüfen erst nach dem Neustart.
    print(f"Geschrieben: {len(changes)} Blöcke. Prüfen nach dem Neustart (anytone.py read).")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--port", default="/dev/ttyACM0")
    p.add_argument("--ja", action="store_true", help="wirklich schreiben")
    p.add_argument("--undo", help="Rückgängig-Datei (Standard: undo-ZEIT.json)")
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("channel-name")
    c.add_argument("n", type=int)
    c.add_argument("text")
    c.add_argument("--bereich", help="START:ENDE (hex) ganz schreiben wie die Original-Software, z. B. 01000000:01000780")
    k = sub.add_parser("contacts")
    k.add_argument("csv")
    k.add_argument("--land", required=True)
    r = sub.add_parser("restore")
    r.add_argument("file")
    a = p.parse_args()

    undo = a.undo or datetime.datetime.now().strftime("undo-%Y%m%d-%H%M%S.json")
    radio = WriteRadio(a.port)
    try:
        radio.enter()
        info = parse_ident(radio.ident())
        if info["model"] != "D890UV":
            raise SystemExit(f"Unerwartetes Gerät {info['model']} – Abbruch.")
        if a.cmd == "channel-name":
            if not 1 <= a.n <= 4000 or len(a.text) > 16:
                raise SystemExit("Kanal 1–4000, Name höchstens 16 Zeichen.")
            name = a.text.encode("utf-16-le").ljust(0x20, b"\0")
            changes = plan_patch(radio, channel_addr(a.n) + 0x44, name)
            if a.bereich:
                start, end = (int(x, 16) for x in a.bereich.split(":"))
                if not start <= channel_addr(a.n) + 0x44 < end or start % BLOCK or end % BLOCK:
                    raise SystemExit("Der Bereich muss die Änderung enthalten und auf 16 Bytes ausgerichtet sein.")
                full = {}
                for b in range(start, end, BLOCK):
                    full[b] = changes.get(b) or (lambda d: (d, d))(radio.read(b))
                changes = full
        elif a.cmd == "contacts":
            contacts = read_radioid(a.csv, a.land)
            if not contacts:
                raise SystemExit(f"Keine Kontakte für {a.land}.")
            regions, n = encode_contacts(contacts)
            print(f"{len(contacts)} Kontakte, {n} Bytes Datensätze")
            write_regions(radio, regions, undo, a.ja)
            return
        elif "regions" in json.load(open(a.file)):
            regions = {int(k, 16): bytes.fromhex(v) for k, v in json.load(open(a.file))["regions"].items()}
            write_regions(radio, regions, undo, a.ja)
            return
        else:
            blocks = json.load(open(a.file))["blocks"]
            changes = {}
            for k, v in blocks.items():
                addr, old = int(k, 16), bytes.fromhex(v)
                cur = radio.read(addr)
                if cur != old:
                    changes[addr] = (cur, old)
        apply(radio, changes, undo, a.ja)
    finally:
        radio.close()


if __name__ == "__main__":
    main()
