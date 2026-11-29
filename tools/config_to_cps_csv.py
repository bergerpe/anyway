#!/usr/bin/env python3
"""Konfiguration des Assistenten (anyway-*.json) → CSV-Dateien zum Import in die Original-Software.

    config_to_cps_csv.py KONFIG.json VORLAGEN-ORDNER ZIEL-ORDNER

VORLAGEN-ORDNER ist ein CSV-Export der Original-Software (z. B. d890/runde-9). Aus dessen Channel.CSV dienen
ein analoger und ein digitaler Kanal als Vorlage für alle Spalten, die Anyway nicht setzt. Erzeugt werden
Channel.CSV, DMRZone.CSV, DMRTalkGroups.CSV (vorhandene + fehlende) und eine leere ScanList.CSV.
Zweck: dieselbe Konfiguration einmal von der Original-Software schreiben lassen und mit Anyway vergleichen.
"""
import csv, io, json, os, sys

CTCSS_FMT = "{:.1f}"


def read(path):
    return list(csv.reader(open(path, encoding="cp1252", newline="")))


def write(path, rows):
    buf = io.StringIO()
    w = csv.writer(buf, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    w.writerows(rows)
    open(path, "w", encoding="cp1252", errors="replace", newline="").write(buf.getvalue())


def tone(t):
    if not t:
        return "Off"
    if t["kind"] == "ctcss":
        return CTCSS_FMT.format(t["hz"])
    return f"D{int(t['code']):03d}{'I' if t.get('inverted') else 'N'}"


def main():
    cfg_path, tpl_dir, out_dir = sys.argv[1:4]
    cfg = json.load(open(cfg_path))
    os.makedirs(out_dir, exist_ok=True)

    ch_rows = read(os.path.join(tpl_dir, "Channel.CSV"))
    head = ch_rows[0]
    col = {name: i for i, name in enumerate(head)}
    # Vorlagen: per CSV importierte Kanäle ohne Sonderwerte (Runde 9: Nr. 10 „OE2XZR 2m“, Nr. 12 „OE2XZR DMR1“)
    by_name = {r[col["Channel Name"]]: r for r in ch_rows[1:]}
    analog = by_name.get("OE2XZR 2m") or next(r for r in ch_rows[1:] if r[col["Channel Type"]] == "A-Analog")
    digital = by_name.get("OE2XZR DMR1") or next(r for r in ch_rows[1:] if r[col["Channel Type"]] == "D-Digital")

    tg_rows = read(os.path.join(tpl_dir, "DMRTalkGroups.CSV"))
    tg_head, tgs = tg_rows[0], tg_rows[1:]
    tcol = {name: i for i, name in enumerate(tg_head)}
    tg_name = {int(r[tcol["Radio ID"]]): r[tcol["Name"]] for r in tgs}
    for tg in cfg["talkgroups"]:
        if tg["id"] not in tg_name:
            row = [""] * len(tg_head)
            row[tcol["No."]] = str(len(tgs) + 1)
            row[tcol["Radio ID"]] = str(tg["id"])
            row[tcol["Name"]] = tg["name"]
            row[tcol["Call Type"]] = "Group Call" if tg["kind"] == "group" else "Private Call"
            row[tcol["Call Alert"]] = "None"
            tgs.append(row)
            tg_name[tg["id"]] = tg["name"]
    write(os.path.join(out_dir, "DMRTalkGroups.CSV"), [tg_head] + tgs)

    power = {"low": "Low", "mid": "Mid", "high": "High", "turbo": "Turbo"}  # „Mid“ wie bei anderen AnyTone-Modellen (ungeprüft)
    rows, by_id = [], {}
    chans = [c for c in cfg["channels"] if c["mode"] in ("fm", "dmr")]
    fixed = all(c.get("number") for c in chans)  # feste Kanalplätze (src/lib/channelplan.ts)
    for n, c in sorted(((c["number"] if fixed else i, c) for i, c in enumerate(chans, 1)), key=lambda x: x[0]):
        dmr = c["mode"] == "dmr"
        r = list(digital if dmr else analog)
        tx = c["txMHz"] if c["txMHz"] is not None else c["rxMHz"]
        r[col["No."]] = str(n)
        r[col["Channel Name"]] = c["name"]
        r[col["Receive Frequency"]] = f"{c['rxMHz']:.5f}"
        r[col["Transmit Frequency"]] = f"{tx:.5f}"
        r[col["Transmit Power"]] = power[c["power"]]
        r[col["Band Width"]] = "25K" if (not dmr and c["bandwidthKHz"] == 25) else "12.5K"
        r[col["CTCSS/DCS Decode"]] = "Off" if dmr else tone(c.get("rxTone"))
        r[col["CTCSS/DCS Encode"]] = "Off" if dmr else tone(c.get("txTone"))
        r[col["PTT Prohibit"]] = "On" if c["txMHz"] is None else "Off"
        r[col["Scan List"]] = "None"
        r[col["Receive Group List"]] = "None"
        if dmr:
            tg = c["dmr"]["talkgroup"]
            r[col["Contact/Talk Group"]] = tg_name[tg]
            r[col["Contact/Talk Group Call Type"]] = "Group Call"
            r[col["Contact/Talk Group TG/DMR ID"]] = str(tg)
            r[col["RX Color Code"]] = str(c["dmr"]["colorCode"])
            r[col["txcc"]] = str(c["dmr"]["colorCode"])
            r[col["Slot"]] = str(c["dmr"]["timeslot"])
            r[col["DMR MODE"]] = "0" if tx == c["rxMHz"] else "1"
        rows.append(r)
        by_id[c["id"]] = (c["name"], f"{c['rxMHz']:.5f}", f"{tx:.5f}")
    write(os.path.join(out_dir, "Channel.CSV"), [head] + rows)

    z_head = read(os.path.join(tpl_dir, "DMRZone.CSV"))[0]
    zrows = []
    for n, z in enumerate(cfg["zones"], 1):
        m = [by_id[i] for i in z["channelIds"] if i in by_id]
        a, b = m[0], m[1] if len(m) > 1 else m[0]
        zrows.append([str(n), z["name"], "|".join(x[0] for x in m), "|".join(x[1] for x in m), "|".join(x[2] for x in m),
                      a[0], a[1], a[2], b[0], b[1], b[2], "0"])
    write(os.path.join(out_dir, "DMRZone.CSV"), [z_head] + zrows)

    s_head = read(os.path.join(tpl_dir, "ScanList.CSV"))[0]
    write(os.path.join(out_dir, "ScanList.CSV"), [s_head])
    print(f"{len(rows)} Kanäle, {len(zrows)} Zonen, {len(tgs)} Sprechgruppen → {out_dir}")


if __name__ == "__main__":
    main()
