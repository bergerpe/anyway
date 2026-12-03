"""DMR-Sprechgruppen-Katalog für den Assistenten (src/lib/data/talkgroups.json).

Quellen (öffentlich, ohne Anmeldung):
  - BrandMeister: https://api.brandmeister.network/v2/talkgroup  ({"ID": "Name", …})
  - DMR+ (IPSC2-Server des ÖVSV): https://ipsc2.oevsv.at/bridge_.html (überbrückte Gruppen mit Zeitschlitz)
    und https://ipsc2.oevsv.at/service.html (feste Gruppen je Repeater auf TS1/TS2)

Aufgenommen werden alle Gruppen bis 999 (weltweit, Kontinente, Sprachen, Länder) und die regionalen Gruppen
(4–5 Stellen) der Länder im Assistenten und ihrer Nachbarn. Aufruf: python3 tools/talkgroups.py
"""
import html, json, re, sys, urllib.request

UA = {"User-Agent": "anyway-talkgroups"}
OUT = "src/lib/data/talkgroups.json"
# MCC der Länder im Assistenten und ihrer Nachbarn: AT DE CH LI IT SI HR SK HU CZ
MCC = ("232", "262", "263", "228", "295", "222", "293", "219", "231", "216", "230")


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read().decode("utf-8", "replace")


def cells(page):
    page = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", page, flags=re.S)
    rows = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", page, flags=re.S | re.I):
        rows.append([html.unescape(re.sub(r"<[^>]+>", "", c)).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, flags=re.S | re.I)])
    return rows


def regional(tg):
    s = str(tg)
    return 4 <= len(s) <= 5 and s.startswith(MCC)


def main():
    groups = {}

    def add(tg, name, net, ts=None):
        # Gleiche Nummer kann je Netz etwas anderes sein (TG 1: BrandMeister „Local“, DMR+ „world-wide“) – Namen je Netz
        if tg <= 0 or tg > 16777215 or not (tg < 1000 or regional(tg)):
            return
        g = groups.setdefault(tg, {"id": tg})
        name = re.sub(r"\s+", " ", name or "").strip()
        if name or net not in g:
            g[net] = name or g.get(net, "")
        if ts and net == "plus":
            g["ts"] = sorted(set(g.get("ts", [])) | {ts})

    bm = json.loads(get("https://api.brandmeister.network/v2/talkgroup"))
    for k, v in bm.items():
        if k.isdigit():
            add(int(k), v, "bm")

    # DMR+: überbrückte Gruppen (NR | TG | INFO | TS | TYPE | ACTIVE)
    for row in cells(get("https://ipsc2.oevsv.at/bridge_.html")):
        if len(row) >= 4 and row[1].isdigit() and row[3] in ("1", "2"):
            add(int(row[1]), row[2], "plus", int(row[3]))
    # DMR+: feste Gruppen der Repeater (TS1-/TS2-Spalten nach SLOT)
    for row in cells(get("https://ipsc2.oevsv.at/service.html")):
        if len(row) > 26 and re.fullmatch(r"\d{6,7}", row[3] or ""):
            ts1, ts2 = row[7:16], row[16:25]
            for ts, col in ((1, ts1), (2, ts2)):
                for v in col:
                    if v.isdigit() and int(v) and int(v) < 8000:
                        add(int(v), "", "plus", ts)

    out = {
        "sources": {
            "bm": "BrandMeister (api.brandmeister.network)",
            "plus": "DMR+ IPSC2-Server des ÖVSV (ipsc2.oevsv.at)",
        },
        "groups": sorted(groups.values(), key=lambda g: g["id"]),
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(f"{len(out['groups'])} Sprechgruppen → {OUT}", file=sys.stderr)


if __name__ == "__main__":
    main()
