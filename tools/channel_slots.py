"""Fixed channel numbers (direct dialling on the radio) – number register.

Layout of the 4000 channel numbers (can be selected directly on the keypad of the radio):

    0001       APRS
    0002–0003  own DMR hotspot (TS1, with duplex also TS2)
    0004–0016  free for DMR simplex
    0017–0047  2 m simplex (number = V channel, e.g. 0040 = V40/S20 145.500)
    0050–0079  70 cm simplex (0050 + SU number, e.g. 0070 = SU20 433.500)
    0081–0096  PMR446 channels 1–16 (80 + PMR channel) – after amateur radio
    0100–3999  repeaters: one block of 100 numbers per region (block b = b·100 … b·100+99)
                 +00…+59 FM, +60…+99 DMR (TS1 and TS2 of each repeater side by side: +60+2p, +61+2p;
                 room for 20 DMR repeaters, further ones get free numbers in the app)
               Blocks 1–9 (or 1–n) for the regions of the own country; Austria by call sign district
               (OE1 Vienna = 0100, OE2 Salzburg = 0200 … OE9 Vorarlberg = 0900), otherwise by NUTS code.
               From block 10 on the regions of the neighbouring countries in a fixed order.

The register (data/channel-slots.json, in the repository) records assigned numbers: a repeater keeps its
number, new ones get the first free position of their block, removed ones leave a gap (only when a
block is full are such gaps assigned again).
"""
import json, math, os

FM_SLOTS, DMR_SLOTS = 60, 40
FIRST_FOREIGN = 10
LAST_BLOCK = 39
FOREIGN_REACH_KM = 150  # neighbouring regions this close to the own country get a fixed block
AT_BLOCK = {"AT13": 1, "AT32": 2, "AT12": 3, "AT11": 4, "AT31": 5, "AT22": 6, "AT33": 7, "AT21": 8, "AT34": 9}


def km(lat1, lon1, lat2, lon2):
    p = math.pi / 180
    a = math.sin((lat2 - lat1) * p / 2) ** 2 + math.cos(lat1 * p) * math.cos(lat2 * p) * math.sin((lon2 - lon1) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(a))


def key(e):
    return f"{e.get('call') or e.get('name') or '?'}|{e['rx']:.4f}"


def load(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        return {"blocks": {}, "positions": {}}


def save(path, reg):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"about": "Feste Kanalplätze von Anyway (tools/channel_slots.py). Nicht von Hand ändern.",
                   "blocks": reg["blocks"], "positions": reg["positions"]}, fh, ensure_ascii=False, indent=1, sort_keys=True)
        fh.write("\n")


def assign_blocks(reg, regions, homes):
    """regions: all NUTS 2 regions of Europe, code → {country, points} – even without repeater data, so that blocks for
    neighbouring countries are reserved before their data arrives. homes: countries with repeater data.
    Adds reg['blocks'][home country][region] = block."""
    for home in sorted(homes):
        blocks = reg["blocks"].setdefault(home, {})
        own = sorted(c for c, r in regions.items() if r["country"] == home)
        taken = set(blocks.values())
        for c in own:
            if c in blocks:
                continue
            want = AT_BLOCK.get(c) if home == "AUT" else None
            free = [b for b in range(1, LAST_BLOCK + 1) if b not in taken]
            b = want if want and want not in taken else (free[0] if free else None)
            if b is None:
                print(f"WARNUNG: kein Block mehr frei für {c} ({home})")
                continue
            blocks[c] = b
            taken.add(b)
        home_pts = [p for c in own for p in regions[c]["points"][::2]]
        near = []
        for c, r in regions.items():
            if r["country"] == home or c in blocks:
                continue
            d = min((km(y, x, hy, hx) for y, x in r["points"][::2] for hy, hx in home_pts
                     if abs(y - hy) < 2 and abs(x - hx) < 3), default=1e9)
            if d <= FOREIGN_REACH_KM:
                near.append((d, c))
        # New neighbouring regions: nearest first, numbered in code order on the first run
        chosen = [c for _, c in sorted(near)]
        start = max(FIRST_FOREIGN, max([b for c, b in blocks.items() if regions.get(c, {}).get("country") == home], default=0) + 1)
        free = [b for b in range(start, LAST_BLOCK + 1) if b not in taken]
        chosen = chosen[:len(free)]
        # Fixed order by code (countries together); later additions get the next free blocks
        for c, b in zip(sorted(chosen) if not taken - set(range(1, FIRST_FOREIGN)) else chosen, free):
            blocks[c] = b


def assign_positions(reg, entries_by_region):
    """entries_by_region: code → [repeater entries]. Sets e['slot'] = {'fm': n, 'dmr': n} (position in the block)."""
    for code, entries in entries_by_region.items():
        pos = reg["positions"].setdefault(code, {"fm": {}, "dmr": {}})
        for mode, size in (("fm", FM_SLOTS), ("dmr", DMR_SLOTS)):
            have = pos[mode]
            current = sorted({key(e) for e in entries if e.get(mode)})
            missing = [k for k in current if k not in have]
            if missing:
                taken = set(have.values())
                free = [i for i in range(size) if i not in taken]
                if len(free) < len(missing):  # block full: assign the positions of removed repeaters again
                    gone = sorted((i, k) for k, i in have.items() if k not in current)
                    for i, k in gone[:len(missing) - len(free)]:
                        del have[k]
                        free.append(i)
                    free.sort()
                for k, i in zip(missing, free):
                    have[k] = i
                for k in missing[len(free):]:
                    print(f"WARNUNG: {code} {mode}: kein Platz mehr für {k}")
            for e in entries:
                if e.get(mode) and key(e) in have:
                    e.setdefault("slot", {})[mode] = have[key(e)]
