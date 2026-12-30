#!/usr/bin/env python3
"""Decodes channels from a D890UV memory dump and compares them with the CSV export of the original software.

    d890_decode.py DUMP_DIR [Channel.CSV]

DUMP_DIR contains files <ADDRESS>.bin as written by `anytone.py read --outdir`.
State of the interpretation: docs/memory-map.md. Fields with "?" are assumptions.
"""
import csv, os, sys

CH_BASE, CH_SIZE = 0x01000000, 0x80
CTCSS = [62.5, 67.0, 69.3, 71.9, 74.4, 77.0, 79.7, 82.5, 85.4, 88.5, 91.5, 94.8, 97.4, 100.0, 103.5, 107.2,
         110.9, 114.8, 118.8, 123.0, 127.3, 131.8, 136.5, 141.3, 146.2, 151.4, 156.7, 159.8, 162.2, 165.5,
         167.9, 171.3, 173.8, 177.3, 179.9, 183.5, 186.2, 189.9, 192.8, 196.6, 199.5, 203.5, 206.5, 210.7,
         218.1, 225.7, 229.1, 233.6, 241.8, 250.3, 254.1]
TYPE = ["A-Analog", "D-Digital", "A+D TX A", "D+A TX D"]
POWER = ["Low", "Mid", "High", "Turbo"]


def load(dump_dir):
    mem = {}
    for f in os.listdir(dump_dir):
        if f.endswith(".bin"):
            mem[int(f[:8], 16)] = open(os.path.join(dump_dir, f), "rb").read()
    def read(addr, n):
        for base, d in mem.items():
            if base <= addr and addr + n <= base + len(d):
                return d[addr - base:addr - base + n]
        return None
    return read


def bcd(b):
    return int(b.hex())


def decode_channel(r):
    rx = bcd(r[0:4]) / 1e5
    offset = bcd(r[4:8]) / 1e5
    flags = r[8]
    direction = flags >> 6  # 0 simplex, 1 +, 2 -
    tx = rx + offset if direction == 1 else rx - offset if direction == 2 else rx
    tone_flags = r[9]
    def tone(kind, idx):
        return "Off" if kind == 0 else f"{CTCSS[idx]:.1f}" if kind == 1 and idx < len(CTCSS) else f"?{kind}:{idx}"
    return {
        "name": r[0x44:0x64].decode("utf-16-le").split("\0")[0],
        "rx": f"{rx:.5f}",
        "tx": f"{tx:.5f}",
        "type": TYPE[flags & 3],
        "power": POWER[(flags >> 2) & 3],
        "bandwidth": "25K" if flags & 0x10 else "12.5K",
        "ctcss_dec": tone(tone_flags & 3, r[0x0B]),
        "ctcss_enc": tone((tone_flags >> 2) & 3, r[0x0A]),
        "custom_ctcss": f"{int.from_bytes(r[0x10:0x12], 'little') / 10:.1f}",
        "contact_index": int.from_bytes(r[0x14:0x18], "little"),
        "color_code": r[0x20],
        "slot": (r[0x21] & 1) + 1,
        "aprs_rx?": bool(r[0x21] & 0x20),  # or "Ana APRS Mute" – not distinguishable so far
    }


def main():
    read = load(sys.argv[1])
    csv_rows = {}
    if len(sys.argv) > 2:
        csv_rows = {int(r["No."]): r for r in csv.DictReader(open(sys.argv[2], newline=""))}
    talkgroups = None
    tg_path = os.path.join(os.path.dirname(sys.argv[2]), "DMRTalkGroups.CSV") if len(sys.argv) > 2 else None
    if tg_path and os.path.exists(tg_path):
        talkgroups = [r["Name"] for r in csv.DictReader(open(tg_path, newline=""))]

    checks = {"name": "Channel Name", "rx": "Receive Frequency", "tx": "Transmit Frequency", "type": "Channel Type",
              "power": "Transmit Power", "bandwidth": "Band Width", "ctcss_dec": "CTCSS/DCS Decode",
              "ctcss_enc": "CTCSS/DCS Encode", "custom_ctcss": "Custom CTCSS", "color_code": "RX Color Code", "slot": "Slot"}
    ok = bad = 0
    for n in range(1, 4001):
        r = read(CH_BASE + (n - 1) * CH_SIZE, CH_SIZE)
        if r is None or r == b"\xff" * CH_SIZE or r[:4] == b"\0\0\0\0":
            continue
        ch = decode_channel(r)
        line = f"{n:4} {ch['name']:16} {ch['rx']} {ch['tx']} {ch['type']:9} {ch['power']:5} {ch['bandwidth']:5} " \
               f"T{ch['ctcss_enc']:>5}/R{ch['ctcss_dec']:>5} CC{ch['color_code']} TS{ch['slot']} K{ch['contact_index']}"
        exp = csv_rows.get(n)
        if exp:
            diffs = [f"{k}: {ch[k]!s} ≠ {exp[c]}" for k, c in checks.items() if str(ch[k]) != exp[c].strip()]
            if talkgroups and ch["type"] != "A-Analog" and talkgroups[ch["contact_index"]] != exp["Contact/Talk Group"]:
                diffs.append(f"contact: {talkgroups[ch['contact_index']]} ≠ {exp['Contact/Talk Group']}")
            ok += not diffs; bad += bool(diffs)
            line += "  ✓" if not diffs else "  ✗ " + "; ".join(diffs)
        print(line)
    if csv_rows:
        print(f"\n{ok} Kanäle stimmen mit dem CSV überein, {bad} weichen ab.")


if __name__ == "__main__":
    main()
