"""Feste Kanalplätze (Kurzwahl am Gerät) – Nummernregister.

Aufbau der 4000 Kanalplätze (am Gerät per Ziffernblock direkt wählbar):

    0001       APRS
    0002–0003  eigener DMR-Hotspot (TS1, bei Duplex zusätzlich TS2)
    0004–0016  frei für DMR-Simplex
    0017–0047  2 m Simplex (Nummer = V-Kanal, z. B. 0040 = V40/S20 145.500)
    0050–0079  70 cm Simplex (0050 + SU-Nummer, z. B. 0070 = SU20 433.500)
    0081–0096  PMR446 Kanal 1–16 (80 + PMR-Kanal) – hinter dem Amateurfunk
    0100–3999  Repeater: je Region ein Block zu 100 Plätzen (Block b = b·100 … b·100+99)
                 +00…+59 FM, +60…+99 DMR (je Repeater TS1 und TS2 nebeneinander: +60+2p, +61+2p;
                 Platz für 20 DMR-Repeater, weitere bekommen in der App freie Plätze)
               Blöcke 1–9 (bzw. 1–n) für die Regionen des eigenen Landes; Österreich nach Rufzeichenbezirk
               (OE1 Wien = 0100, OE2 Salzburg = 0200 … OE9 Vorarlberg = 0900), sonst nach NUTS-Code.
               Ab Block 10 die Regionen der Nachbarländer in fester Reihenfolge.

Das Register (data/channel-slots.json, im Repository) hält einmal vergebene Plätze fest: Ein Repeater behält seine
Nummer, neue bekommen den ersten freien Platz ihres Blocks, verschwundene hinterlassen eine Lücke (erst wenn ein
Block voll ist, werden solche Lücken wieder vergeben).
"""
import json, math, os

FM_SLOTS, DMR_SLOTS = 60, 40
FIRST_FOREIGN = 10
LAST_BLOCK = 39
FOREIGN_REACH_KM = 150  # Nachbarregionen, die so nahe am eigenen Land liegen, bekommen einen festen Block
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
    """regions: alle NUTS-2-Regionen Europas, code → {country, points} – auch ohne Repeaterdaten, damit Blöcke für
    Nachbarländer schon reserviert sind, bevor ihre Daten kommen. homes: Länder mit Repeaterdaten.
    Ergänzt reg['blocks'][Heimatland][Region] = Block."""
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
        # Neue Nachbarregionen: die nächsten zuerst, beim ersten Lauf in Code-Reihenfolge nummeriert
        chosen = [c for _, c in sorted(near)]
        start = max(FIRST_FOREIGN, max([b for c, b in blocks.items() if regions.get(c, {}).get("country") == home], default=0) + 1)
        free = [b for b in range(start, LAST_BLOCK + 1) if b not in taken]
        chosen = chosen[:len(free)]
        # Feste Folge nach Code (Länder beisammen); spätere Ergänzungen bekommen die nächsten freien Blöcke
        for c, b in zip(sorted(chosen) if not taken - set(range(1, FIRST_FOREIGN)) else chosen, free):
            blocks[c] = b


def assign_positions(reg, entries_by_region):
    """entries_by_region: code → [Repeater-Einträge]. Setzt e['slot'] = {'fm': n, 'dmr': n} (Platz im Block)."""
    for code, entries in entries_by_region.items():
        pos = reg["positions"].setdefault(code, {"fm": {}, "dmr": {}})
        for mode, size in (("fm", FM_SLOTS), ("dmr", DMR_SLOTS)):
            have = pos[mode]
            current = sorted({key(e) for e in entries if e.get(mode)})
            missing = [k for k in current if k not in have]
            if missing:
                taken = set(have.values())
                free = [i for i in range(size) if i not in taken]
                if len(free) < len(missing):  # Block voll: Plätze verschwundener Repeater wieder vergeben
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
