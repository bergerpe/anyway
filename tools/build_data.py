#!/usr/bin/env python3
"""Datenlauf: Repeater- und Kanallisten mit dem Memory Channels Processor (MCP) holen
und als kompakte JSON-Dateien für die App ablegen.

    python3 tools/build_data.py [--out public/data] [--only AUT,DEU]

Benötigt `memory-channels-processor` im PATH (https://gitlab.com/oe3lrt/memory-channels-processor).
Ausgabe:
    index.json              Stand, Quellen, Lizenzen, Dateien
    repeaters-<LAND>.json   Repeater je Land (ISO 3166-1 alpha-3)
    channels-common.json    PMR446 und IARU-R1-Simplexkanäle
"""
import argparse, datetime, json, os, subprocess, sys

MCP = os.environ.get("MCP_BIN", "memory-channels-processor")

# Land -> MCP-Quelle(n). Weitere Länder hier ergänzen.
REPEATER_SOURCES = {
    "AUT": ["oevsv-repeater-db"],
    "DEU": ["darc-repeater-list"],
    "CHE": ["uska-repeater-list"],
    "SVN": ["slovenia-repeater-list"],
    "HRV": ["croatia-repeater-list"],
    "SVK": ["slovakia-repeater-list"],
    "HUN": ["ha2to-repeater-list"],
}
COMMON_SOURCES = ["pmr-channels", "fm-channels-iaru-r1"]


def run_mcp(source: str) -> list[dict]:
    # JSON über stdout: `--output-file` scheitert bei MCP 0.2.5 unter pandas 3.
    p = subprocess.run([MCP, "--source", source, "--output-format", "json"],
                       capture_output=True, text=True, timeout=900)
    if p.returncode != 0:
        raise RuntimeError(f"{source}: MCP-Fehler\n{p.stderr[-2000:]}")
    return json.loads(p.stdout)


def num(v):
    return None if v is None or v == "" else v


def compact(e: dict) -> dict:
    """Nur die Felder, die die App braucht; leere Felder weglassen."""
    out = {
        "call": e.get("callsign"),
        "name": e.get("name"),
        "place": e.get("landmark"),
        "state": e.get("state"),
        "cc3": e.get("country_code"),
        "band": e.get("band"),
        "rx": num(e.get("freq_rx")),   # Empfangsfrequenz des Funkgeräts (Repeater-Ausgabe)
        "tx": num(e.get("freq_tx")),   # Sendefrequenz des Funkgeräts
        "bw": num(e.get("bandwidth")),
        "ctcssTx": num(e.get("ctcss_tx")),
        "ctcssRx": num(e.get("ctcss_rx")),
        "dcsTx": num(e.get("dtcs_tx")),
        "dcsRx": num(e.get("dtcs_rx")),
        "fm": bool(e.get("fm")),
        "dmr": bool(e.get("dmr")),
        "c4fm": bool(e.get("c4fm")),
        "dstar": bool(e.get("dstar")),
        "cc": num(e.get("dmr_cc")),
        "dmrId": num(e.get("dmr_id")),
        "lat": num(e.get("lat")),
        "lon": num(e.get("long")),
        "loc": e.get("locator"),
        "asl": num(e.get("sea_level")),
        "note": e.get("comment"),
        "src": e.get("source_id"),
    }
    return {k: v for k, v in out.items() if v not in (None, "", False)}


def source_info(entries: list[dict]) -> dict:
    e = entries[0] if entries else {}
    return {k: e.get(k) for k in ("source_name", "source_provider", "source_license", "source_url") if e.get(k)}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="public/data")
    ap.add_argument("--only", help="nur diese Länder, z. B. AUT,DEU")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    countries = a.only.split(",") if a.only else list(REPEATER_SOURCES)
    index = {"generated": datetime.datetime.now(datetime.UTC).isoformat(timespec="seconds"),
             "countries": {}, "sources": {}, "failed": []}

    for cc3 in countries:
        entries = []
        for src in REPEATER_SOURCES[cc3]:
            try:
                raw = run_mcp(src)
            except Exception as ex:  # eine kaputte Quelle soll den Lauf nicht stoppen
                print(f"WARNUNG: {ex}", file=sys.stderr)
                index["failed"].append(src)
                continue
            index["sources"][src] = source_info(raw)
            entries += [compact(e) for e in raw]
        if not entries:
            continue
        name = f"repeaters-{cc3}.json"
        with open(os.path.join(a.out, name), "w", encoding="utf-8") as f:
            json.dump(entries, f, ensure_ascii=False, separators=(",", ":"))
        index["countries"][cc3] = {"file": name, "count": len(entries)}
        print(f"{cc3}: {len(entries)} Einträge")

    common = []
    for src in COMMON_SOURCES:
        raw = run_mcp(src)
        index["sources"][src] = source_info(raw)
        common += [compact(e) for e in raw]
    with open(os.path.join(a.out, "channels-common.json"), "w", encoding="utf-8") as f:
        json.dump(common, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Gemeinsame Kanäle: {len(common)}")

    with open(os.path.join(a.out, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, indent=1)
    if index["failed"]:
        msg = f"Quelle(n) nicht erreichbar, Daten fehlen: {', '.join(index['failed'])}"
        print(f"Fehlgeschlagen: {', '.join(index['failed'])}", file=sys.stderr)
        if os.environ.get("GITHUB_ACTIONS"):
            print(f"::warning title=Datenlauf::{msg}")  # erscheint als Warnung auf der Lauf-Übersicht
    if not index["countries"]:
        sys.exit("Keine einzige Repeaterliste geladen – Abbruch.")


if __name__ == "__main__":
    main()
