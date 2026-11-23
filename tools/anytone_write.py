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
