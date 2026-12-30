#!/usr/bin/env python3
"""Data run: fetches repeater and channel lists with the Memory Channels Processor (MCP)
and stores them as compact JSON files for the app.

    python3 tools/build_data.py [--out public/data] [--only AUT,DEU]

Needs `memory-channels-processor` in the PATH (https://gitlab.com/oe3lrt/memory-channels-processor).
Output:
    index.json              date, sources, licences, files
    repeaters-<COUNTRY>.json   repeaters per country (ISO 3166-1 alpha-3)
    channels-common.json    PMR446 and IARU R1 simplex channels
"""
import argparse, datetime, json, os, subprocess, sys, urllib.request

MCP = os.environ.get("MCP_BIN", "memory-channels-processor")

# Country -> MCP source(s). Add further countries here.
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

# If a source fails, the last good list is used instead, marked with its original date ("asOf" in index.json):
# first the one that is online now, then a copy kept in the repository.
PUBLISHED = os.environ.get("PUBLISHED_DATA", "https://anyway.oe2pdr.org/data/")
LAST_GOOD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "last-good")


def fetch_json(url: str):
    with urllib.request.urlopen(url, timeout=30) as r:
        return json.load(r)


def last_good(cc3: str) -> dict | None:
    """Last good list of a country: {"asOf", "entries", "sources"}, or None if there is none."""
    try:
        index = fetch_json(PUBLISHED + "index.json")
        info = index["countries"][cc3]
        entries = fetch_json(PUBLISHED + info["file"])
        if entries:
            for e in entries:  # assigned again by assign_regions.py
                e.pop("nuts", None)
                e.pop("slot", None)
            return {"asOf": info.get("asOf") or index["generated"], "entries": entries,
                    "sources": {s: index["sources"][s] for s in REPEATER_SOURCES[cc3] if s in index["sources"]}}
    except (OSError, KeyError, ValueError) as ex:
        print(f"{cc3}: no published list to fall back to ({ex!r})", file=sys.stderr)
    try:
        with open(os.path.join(LAST_GOOD, f"repeaters-{cc3}.json"), encoding="utf-8") as f:
            d = json.load(f)
        return {"asOf": d["asOf"], "entries": d["entries"], "sources": {d["source"]: d["sourceInfo"]}}
    except FileNotFoundError:
        return None


def run_mcp(source: str) -> list[dict]:
    # JSON via stdout: `--output-file` fails with MCP 0.2.5 under pandas 3.
    p = subprocess.run([MCP, "--source", source, "--output-format", "json"],
                       capture_output=True, text=True, timeout=900)
    if p.returncode != 0:
        raise RuntimeError(f"{source}: MCP-Fehler\n{p.stderr[-2000:]}")
    return json.loads(p.stdout)


def num(v):
    return None if v is None or v == "" else v


def compact(e: dict) -> dict:
    """Only the fields the app needs; empty fields are left out."""
    out = {
        "call": e.get("callsign"),
        "name": e.get("name"),
        "place": e.get("landmark"),
        "state": e.get("state"),
        "cc3": e.get("country_code"),
        "band": e.get("band"),
        "rx": num(e.get("freq_rx")),   # receive frequency of the radio (repeater output)
        "tx": num(e.get("freq_tx")),   # transmit frequency of the radio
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
             "countries": {}, "sources": {}, "failed": [], "missing": []}

    for cc3 in countries:
        entries = []
        for src in REPEATER_SOURCES[cc3]:
            try:
                raw = run_mcp(src)
            except Exception as ex:  # a broken source must not stop the run
                print(f"WARNUNG: {ex}", file=sys.stderr)
                index["failed"].append(src)
                continue
            index["sources"][src] = source_info(raw)
            entries += [compact(e) for e in raw]
        as_of = None
        if not entries:
            old = last_good(cc3)
            if not old:
                index["missing"].append(cc3)
                continue
            entries, as_of = old["entries"], old["asOf"]
            index["sources"].update(old["sources"])
            print(f"{cc3}: source failed, using the last good list of {as_of}")
        name = f"repeaters-{cc3}.json"
        with open(os.path.join(a.out, name), "w", encoding="utf-8") as f:
            json.dump(entries, f, ensure_ascii=False, separators=(",", ":"))
        index["countries"][cc3] = {"file": name, "count": len(entries), **({"asOf": as_of} if as_of else {})}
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
        msg = (f"Sources failed: {', '.join(index['failed'])}; countries without data: {', '.join(index['missing']) or 'none'}")
        print(f"Fehlgeschlagen: {', '.join(index['failed'])}", file=sys.stderr)
        if os.environ.get("GITHUB_ACTIONS"):
            print(f"::warning title=Datenlauf::{msg}")  # appears as a warning on the overview of the run
    if not index["countries"]:
        sys.exit("Keine einzige Repeaterliste geladen – Abbruch.")


if __name__ == "__main__":
    main()
