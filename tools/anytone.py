#!/usr/bin/env python3
"""Read-only AnyTone serial tool (AT-D890UV and relatives), stdlib only.

There is deliberately no write command in this file.

Protocol (as known from older AnyTone radios, handshake confirmed on the D890UV):
  PROGRAM            -> "QX" 06          enter programming mode
  02                 -> "I" model ... 06  identify
  "R" addr32 len8    -> "W" addr32 len8 data[len] csum 06
  END                -> 06               leave programming mode
csum = sum(addr bytes + len + data) & 0xff

Usage:
  anytone.py ident [PORT]
  anytone.py read ADDR[:BLOCKS] ... [--port P] [--outdir DIR]   (ADDR in hex, BLOCKS of 16 bytes)
  anytone.py backup OUT.json      komplette Sicherung im Format der App (ca. 3 Minuten)
"""
import argparse, base64, datetime, json, os, select, sys, termios, time

BLOCK = 16


def hexdump(b, base=None):
    lines = []
    for i in range(0, len(b), 16):
        chunk = b[i:i + 16]
        pre = f"{base + i:08x}  " if base is not None else ""
        hx = " ".join(f"{x:02x}" for x in chunk)
        asc = "".join(chr(x) if 32 <= x < 127 else "." for x in chunk)
        lines.append(f"{pre}{hx:<47}  |{asc}|")
    return "\n".join(lines)


class ProtocolError(Exception):
    pass


class Radio:
    def __init__(self, port="/dev/ttyACM0"):
        self.fd = os.open(port, os.O_RDWR | os.O_NOCTTY)
        a = termios.tcgetattr(self.fd)
        a[0] = 0; a[1] = 0
        a[2] = termios.CS8 | termios.CREAD | termios.CLOCAL
        a[3] = 0
        a[4] = a[5] = termios.B115200
        a[6][termios.VMIN] = 0; a[6][termios.VTIME] = 0
        termios.tcsetattr(self.fd, termios.TCSANOW, a)
        termios.tcflush(self.fd, termios.TCIOFLUSH)
        self.in_program = False

    def _recv(self, n, timeout=1.0):
        buf = b""
        end = time.time() + timeout
        while len(buf) < n and time.time() < end:
            r, _, _ = select.select([self.fd], [], [], 0.05)
            if r:
                buf += os.read(self.fd, n - len(buf))
        return buf

    def _xfer(self, data, n, timeout=1.0):
        os.write(self.fd, data)
        return self._recv(n, timeout)

    def enter(self):
        r = self._xfer(b"PROGRAM", 3)
        if r != b"QX\x06":
            raise ProtocolError(f"PROGRAM: unerwartete Antwort {r.hex(' ') or '<nichts>'}")
        self.in_program = True

    def ident(self):
        r = self._xfer(b"\x02", 16)
        if len(r) != 16 or r[0:1] != b"I" or r[-1] != 6:
            raise ProtocolError(f"IDENT: unerwartete Antwort {r.hex(' ') or '<nichts>'}")
        return r

    def read(self, addr, length=BLOCK):
        cmd = b"R" + addr.to_bytes(4, "big") + bytes([length])
        r = self._xfer(cmd, 1 + 4 + 1 + length + 2)
        if len(r) != 8 + length:
            raise ProtocolError(f"READ {addr:08x}: {len(r)} statt {8 + length} Bytes: {r.hex(' ') or '<nichts>'}")
        if r[0:1] != b"W" or r[1:5] != addr.to_bytes(4, "big") or r[5] != length or r[-1] != 6:
            raise ProtocolError(f"READ {addr:08x}: falscher Kopf/ACK: {r.hex(' ')}")
        data = r[6:6 + length]
        csum = sum(r[1:6 + length]) & 0xFF
        if csum != r[6 + length]:
            raise ProtocolError(f"READ {addr:08x}: Prüfsumme {r[6 + length]:02x} != {csum:02x}")
        return data

    def leave(self):
        r = self._xfer(b"END", 1)
        self.in_program = False
        return r

    def close(self):
        try:
            if self.in_program:
                self.leave()
        finally:
            os.close(self.fd)


def parse_ident(r):
    model = r[1:8].split(b"\x00")[0].decode("ascii", "replace")
    return {"model": model,
            "variant": r[8], "hw": r[9:14].split(b"\x00")[0].decode("ascii", "replace"), "raw": r.hex(" ")}


SCAN_START, SCAN_END, PROBE_STEP, BLOCK_SIZE, MAX_READ = 0x00440000, 0x08000000, 0x100, 0x10000, 0x80
MARK_0 = b"\x55" * 10 + b"\xff" * 6          # leere, formatierte Blöcke: Markierung bei +0
MARK_1000 = bytes(range(10)) + b"\xff" * 6     # … und bei +0x1000


def empty_probe(addr, d):
    return d == b"\xff" * BLOCK or (addr % BLOCK_SIZE == 0 and d == MARK_0) or (addr % BLOCK_SIZE == 0x1000 and d == MARK_1000)


def backup(radio, info, out):
    """Wie src/lib/d890/backup.ts: abtasten, dann belegte 64-KB-Blöcke ganz lesen."""
    t0 = time.time()
    used = set()
    for addr in range(SCAN_START, SCAN_END, PROBE_STEP):
        block = addr - addr % BLOCK_SIZE
        if block not in used and not empty_probe(addr, radio.read(addr)):
            used.add(block)
    print(f"Abgetastet in {time.time() - t0:.0f} s: {len(used)} belegte Blöcke")
    regions = []
    for block in sorted(used):
        data = b"".join(radio.read(block + o, MAX_READ) for o in range(0, BLOCK_SIZE, MAX_READ))
        regions.append({"addr": f"{block:08X}", "data": base64.b64encode(data).decode("ascii")})
    doc = {"format": "anyway.d890uv.backup", "version": 1,
           "createdAt": datetime.datetime.now(datetime.UTC).isoformat(timespec="seconds"),
           "radio": {"model": info["model"], "variant": info["variant"], "hardware": info["hw"]},
           "source": "tools/anytone.py backup", "regions": regions}
    with open(out, "w", encoding="ascii") as f:
        json.dump(doc, f, separators=(",", ":"))
    print(f"Fertig in {time.time() - t0:.0f} s: {len(regions)} Blöcke, {len(regions) * 64} KB -> {out}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("ident"); p.add_argument("--port", default="/dev/ttyACM0")
    p = sub.add_parser("read", help="ADDR[:BLOCKS] ... in einer Sitzung lesen")
    p.add_argument("regions", nargs="+", help="hex Adresse, optional :Anzahl 16-Byte-Blöcke (Standard 1)")
    p.add_argument("--port", default="/dev/ttyACM0")
    p.add_argument("--outdir", help="je Bereich ADDR.bin hier speichern")
    p = sub.add_parser("scan", help="je einen Block pro Schrittweite lesen, belegte Bereiche zeigen")
    p.add_argument("start", type=lambda s: int(s, 16))
    p.add_argument("end", type=lambda s: int(s, 16))
    p.add_argument("--step", type=lambda s: int(s, 16), default=0x10000)
    p.add_argument("--port", default="/dev/ttyACM0")
    p.add_argument("--log", help="Ergebnis je Adresse als TSV speichern")
    p = sub.add_parser("backup", help="komplette Sicherung als Anyway-Sicherungsdatei")
    p.add_argument("out")
    p.add_argument("--port", default="/dev/ttyACM0")
    a = ap.parse_args()

    radio = Radio(a.port)
    try:
        radio.enter()
        info = parse_ident(radio.ident())
        print(f"Modell {info['model']}  Variante 0x{info['variant']:02x}  HW {info['hw']}  ({info['raw']})")
        if a.cmd == "backup":
            backup(radio, info, a.out)
        if a.cmd == "scan":
            t0 = time.time(); n = 0; errors = 0
            log = open(a.log, "w") if a.log else None
            for addr in range(a.start, a.end, a.step):
                try:
                    d = radio.read(addr); n += 1
                except ProtocolError as e:
                    errors += 1
                    print(f"{addr:08x}  FEHLER {e}")
                    if log: log.write(f"{addr:08x}\tERR\n")
                    if errors >= 5:
                        print("5 Fehler, breche Scan ab."); break
                    continue
                kind = "ff" if d == b"\xff" * 16 else "00" if d == b"\x00" * 16 else "DATA"
                if log: log.write(f"{addr:08x}\t{kind}\t{d.hex()}\n")
                if kind == "DATA":
                    print(hexdump(d, addr))
            dt = time.time() - t0
            print(f"{n} Blöcke in {dt:.1f}s ({dt / max(n, 1) * 1000:.1f} ms/Block)")
            if log: log.close()
        if a.cmd == "read":
            for reg in a.regions:
                addr_s, _, n_s = reg.partition(":")
                addr, blocks = int(addr_s, 16), int(n_s or 1)
                print(f"== {addr:08x} ({blocks} Blöcke)")
                try:
                    data = b"".join(radio.read(addr + i * BLOCK) for i in range(blocks))
                except ProtocolError as e:
                    print(f"   Fehler: {e}")
                    continue
                print(hexdump(data, addr))
                if a.outdir:
                    path = os.path.join(a.outdir, f"{addr:08x}.bin")
                    with open(path, "wb") as f:
                        f.write(data)
    except ProtocolError as e:
        print(f"Fehler: {e}", file=sys.stderr)
        sys.exit(1)
    finally:
        radio.close()


if __name__ == "__main__":
    main()
