#!/usr/bin/env python3
"""Splits a USB capture (pcapng from usbmon) of the AT-D890UV into bulk transfers.

    usbcap.py CAPTURE.pcapng [--dev 47,48]  → list (time, device, OUT/IN, data)
As a module: transfers(path, devs) yields (t, dev, 'OUT'|'IN', bytes).
"""
import struct, sys

def blocks(path):
    f = open(path, 'rb').read()
    p, le = 0, '<'
    while p + 12 <= len(f):
        btype, blen = struct.unpack_from(le + 'II', f, p)
        if btype == 0x0A0D0D0A:  # Section Header: byte order
            le = '<' if f[p + 8:p + 12] == b'\x4d\x3c\x2b\x1a' else '>'
            blen = struct.unpack_from(le + 'I', f, p + 4)[0]
        yield btype, f[p + 8:p + blen - 4], le
        p += blen

def transfers(path, devs=None):
    for btype, body, le in blocks(path):
        if btype != 6:  # Enhanced Packet Block
            continue
        cap = struct.unpack_from(le + 'I', body, 12)[0]
        pkt = body[20:20 + cap]
        if len(pkt) < 64:
            continue
        typ, xfer, ep, dev = chr(pkt[8]), pkt[9], pkt[10], pkt[11]
        ts_s, ts_us = struct.unpack_from('<qi', pkt, 16)
        length, len_cap = struct.unpack_from('<II', pkt, 32)
        data = pkt[64:64 + len_cap]
        if xfer != 3 or not data or (devs and dev not in devs):
            continue
        out = not (ep & 0x80)
        # OUT data is in the submit, IN data in the complete event
        if (out and typ == 'S') or (not out and typ == 'C'):
            yield ts_s + ts_us / 1e6, dev, 'OUT' if out else 'IN', data

if __name__ == '__main__':
    devs = None
    if '--dev' in sys.argv:
        devs = {int(x) for x in sys.argv[sys.argv.index('--dev') + 1].split(',')}
    t0 = None
    for t, dev, d, data in transfers(sys.argv[1], devs):
        t0 = t0 or t
        print(f'{t - t0:9.3f} {dev:3} {d:3} {len(data):4} {data[:32].hex(" ")}')
