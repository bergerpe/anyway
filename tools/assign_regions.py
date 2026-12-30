#!/usr/bin/env python3
"""Assigns repeaters to their region (NUTS) and writes a small list of regions.

    assign_regions.py [NUTS.geojson] [--data public/data]

NUTS.geojson: Eurostat GISCO, NUTS_RG_20M_2024_4326.geojson (all levels), e.g. from
https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/ – © EuroGeographics for the administrative boundaries.
Only region code, name, centre, equivalent radius, neighbouring countries and simplified outlines end up in the app.

Adds the field "nuts" to every repeaters-<COUNTRY>.json and writes regions.json:
    { "AT32": { "name": "OE2 Salzburg", "country": "AUT", "lat": …, "lon": …, "radiusKm": …, "borders": ["DEU", …] } }
"""
import json, math, os, sys
import channel_slots

# Level per country: NUTS 2 everywhere (Regierungsbezirke in Germany – a whole state would be too large as a zone)
LEVEL: dict = {}
# Austria: call sign district before the names; short names for 16 characters on the display
AT_NAMES = {"AT13": "OE1 Wien", "AT32": "OE2 Salzburg", "AT12": "OE3 Niederöster.", "AT11": "OE4 Burgenland",
            "AT31": "OE5 Oberösterr.", "AT22": "OE6 Steiermark", "AT33": "OE7 Tirol", "AT21": "OE8 Kärnten",
            "AT34": "OE9 Vorarlberg"}
# Austria: the state in the ÖVSV list is more accurate than the simplified boundaries
AT_STATE = {"Wien": "AT13", "Salzburg": "AT32", "Niederösterreich": "AT12", "Burgenland": "AT11", "Oberösterreich": "AT31",
            "Steiermark": "AT22", "Tirol": "AT33", "Kärnten": "AT21", "Vorarlberg": "AT34"}
BORDER_KM = 15  # A region counts as a neighbour of a country if the (simplified) boundaries come this close


def rings(geom):
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    return [p for p in polys]  # per polygon: [outer ring, holes…]


def inside(lon, lat, poly):
    def in_ring(r):
        c = False
        for (x1, y1), (x2, y2) in zip(r, r[1:] + r[:1]):
            if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
                c = not c
        return c
    return in_ring(poly[0]) and not any(in_ring(h) for h in poly[1:])


def km(lat1, lon1, lat2, lon2):
    p = math.pi / 180
    a = math.sin((lat2 - lat1) * p / 2) ** 2 + math.cos(lat1 * p) * math.cos(lat2 * p) * math.sin((lon2 - lon1) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(a))


def centroid_area(polys):
    """Centroid and area (km²) over all outer rings, calculated flat around the middle latitude."""
    lat0 = sum(pt[1] for p in polys for pt in p[0]) / sum(len(p[0]) for p in polys)
    kx, ky = 111.32 * math.cos(lat0 * math.pi / 180), 110.57
    A = cx = cy = 0.0
    for p in polys:
        r = [(x * kx, y * ky) for x, y in p[0]]
        for (x1, y1), (x2, y2) in zip(r, r[1:] + r[:1]):
            c = x1 * y2 - x2 * y1
            A += c; cx += (x1 + x2) * c; cy += (y1 + y2) * c
    A /= 2
    return cy / (6 * A) / ky, cx / (6 * A) / kx, abs(A)


COVER_KM = 62       # radius of the GPS roaming circles (radio: metres as u16, so at most 65 km)
GRID_KM = 6         # distance of the check points in the area
COVER_SHARE = 0.97  # edge pieces without their own circle (the circle of the neighbouring region is there anyway)


def cover_area(polys):
    """Covers the area of a region with as few circles (≤ COVER_KM) as possible: check points in a grid, greedy
    set cover, centres taken from the check points (so they lie inside the region)."""
    lats = [y for p in polys for x, y in p[0]]; lons = [x for p in polys for x, y in p[0]]
    dlat = GRID_KM / 110.57
    dlon = GRID_KM / (111.32 * math.cos(sum(lats) / len(lats) * math.pi / 180))
    pts = []
    y = min(lats)
    while y <= max(lats):
        x = min(lons)
        while x <= max(lons):
            if any(inside(x, y, poly) for poly in polys):
                pts.append((y, x))
            x += dlon
        y += dlat
    if not pts:  # very small region
        lat, lon, _ = centroid_area(polys)
        return [{"lat": round(lat, 4), "lon": round(lon, 4), "radiusKm": 10}]
    left = set(range(len(pts)))
    near = {i: {j for j in range(len(pts)) if km(*pts[i], *pts[j]) <= COVER_KM} for i in range(len(pts))}
    out = []
    while len(left) > len(pts) * (1 - COVER_SHARE):
        best = max(left, key=lambda i: len(near[i] & left))
        got = near[best] & left
        r = max(km(*pts[best], *pts[j]) for j in got) + GRID_KM
        out.append({"lat": round(pts[best][0], 4), "lon": round(pts[best][1], 4), "radiusKm": min(65, math.ceil(r))})
        left -= got
    return out


POINT_KM = 10  # grid points per region for planning GPS roaming in the app (src/lib/gpsroaming.ts)


def grid_points(polys, step=POINT_KM):
    lats = [y for p in polys for x, y in p[0]]; lons = [x for p in polys for x, y in p[0]]
    dlat = step / 110.57
    dlon = step / (111.32 * math.cos(sum(lats) / len(lats) * math.pi / 180))
    pts, y = [], min(lats) + dlat / 2
    while y <= max(lats):
        x = min(lons) + dlon / 2
        while x <= max(lons):
            if any(inside(x, y, poly) for poly in polys):
                pts.append([round(y, 3), round(x, 3)])
            x += dlon
        y += dlat
    if not pts:
        lat, lon, _ = centroid_area(polys)
        pts = [[round(lat, 3), round(lon, 3)]]
    return pts


def simplify(ring, tol):
    """Douglas-Peucker in Grad (tol ≈ 0,01° ≈ 1 km)."""
    if len(ring) < 4:
        return ring
    def rdp(pts):
        (x1, y1), (x2, y2) = pts[0], pts[-1]
        dx, dy = x2 - x1, y2 - y1
        n = math.hypot(dx, dy) or 1e-12
        i, dmax = 0, 0.0
        for k in range(1, len(pts) - 1):
            d = abs(dy * pts[k][0] - dx * pts[k][1] + x2 * y1 - y2 * x1) / n
            if d > dmax:
                i, dmax = k, d
        return rdp(pts[:i + 1])[:-1] + rdp(pts[i:]) if dmax > tol else [pts[0], pts[-1]]
    out = rdp(ring)
    return out if len(out) >= 4 else ring


def outline(polys, tol=0.012):
    """Outer rings only, simplified, to 3 decimals (≈ 100 m) – enough for a selection map."""
    rings = []
    for p in polys:
        r = [[round(x, 3), round(y, 3)] for x, y in simplify(p[0], tol)]
        if len(r) >= 4:
            rings.append(r)
    return rings


NUTS_URL = "https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2024_4326.geojson"
NUTS_CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".cache", "nuts20m.geojson")


def nuts_file():
    """Loads the boundary data once and caches it (Eurostat GISCO, free; © EuroGeographics)."""
    if not os.path.exists(NUTS_CACHE):
        import urllib.request
        os.makedirs(os.path.dirname(NUTS_CACHE), exist_ok=True)
        print("Lade NUTS-Grenzen von Eurostat GISCO …")
        urllib.request.urlretrieve(NUTS_URL, NUTS_CACHE + ".part")
        os.replace(NUTS_CACHE + ".part", NUTS_CACHE)
    return NUTS_CACHE


def main():
    args = [a for i, a in enumerate(sys.argv[1:], 1) if a != "--data" and sys.argv[i - 1] != "--data"]
    src = args[0] if args else nuts_file()
    data = sys.argv[sys.argv.index("--data") + 1] if "--data" in sys.argv else "public/data"
    feats = json.load(open(src, encoding="utf-8"))["features"]
    iso3 = {f["properties"]["CNTR_CODE"]: f["properties"]["ISO3_CODE"] for f in feats if f["properties"]["LEVL_CODE"] == 0}
    countries = {f["properties"]["CNTR_CODE"]: rings(f["geometry"]) for f in feats if f["properties"]["LEVL_CODE"] == 0}
    regions = {}
    for f in feats:
        p = f["properties"]
        if p["LEVL_CODE"] == LEVEL.get(p["CNTR_CODE"], 2):
            regions[p["NUTS_ID"]] = {"cc": p["CNTR_CODE"], "name": p["NAME_LATN"], "polys": rings(f["geometry"])}

    index = json.load(open(os.path.join(data, "index.json"), encoding="utf-8"))
    used = {}
    files = {}
    for land, info in index["countries"].items():
        path = os.path.join(data, info["file"])
        entries = json.load(open(path, encoding="utf-8"))
        cand = [(k, r) for k, r in regions.items() if iso3.get(r["cc"]) == land]
        miss = 0
        for e in entries:
            e.pop("nuts", None)
            e.pop("slot", None)
            if e.get("lat") is None:
                continue
            hit = AT_STATE.get(e.get("state")) if land == "AUT" else None
            hit = hit or next((k for k, r in cand if any(inside(e["lon"], e["lat"], poly) for poly in r["polys"])), None)
            if hit is None:  # just outside the simplified boundary: nearest region of the country
                hit = min(cand, key=lambda kr: min(km(e["lat"], e["lon"], y, x) for poly in kr[1]["polys"] for x, y in poly[0][::3]))[0]
                miss += 1
            e["nuts"] = hit
            used[hit] = used.get(hit, 0) + 1
        files[path] = entries
        print(f"{land}: {len(entries)} Repeater, {miss} knapp außerhalb zugeordnet")

    out = {}
    for code in sorted(used):
        r = regions[code]
        lat, lon, area = centroid_area(r["polys"])
        pts = [(x, y) for poly in r["polys"] for x, y in poly[0]]
        borders = []
        for cc, polys in countries.items():
            if cc == r["cc"] or cc not in iso3:
                continue
            other = [(x, y) for poly in polys for x, y in poly[0]]
            if any(km(y1, x1, y2, x2) < BORDER_KM for x1, y1 in pts[::2] for x2, y2 in other[::2]
                   if abs(x1 - x2) < 0.3 and abs(y1 - y2) < 0.3):
                borders.append(iso3[cc])
        out[code] = {"name": AT_NAMES.get(code, r["name"]), "country": iso3[r["cc"]], "lat": round(lat, 4), "lon": round(lon, 4),
                     "radiusKm": round(math.sqrt(area / math.pi)), "borders": sorted(borders), "repeaters": used[code],
                     "circles": cover_area(r["polys"]), "points": grid_points(r["polys"])}
    # Fixed channel numbers (register in the repository, see tools/channel_slots.py)
    reg_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "channel-slots.json")
    reg = channel_slots.load(reg_path)
    every = {c: {"country": iso3[r["cc"]], "points": grid_points(r["polys"], 20)} for c, r in regions.items() if r["cc"] in iso3}
    channel_slots.assign_blocks(reg, every, index["countries"].keys())
    by_region = {}
    for entries in files.values():
        for e in entries:
            if e.get("nuts") in out:
                by_region.setdefault(e["nuts"], []).append(e)
    channel_slots.assign_positions(reg, by_region)
    channel_slots.save(reg_path, reg)
    for home, blocks in reg["blocks"].items():
        for c, b in blocks.items():
            if c in out:
                out[c].setdefault("blocks", {})[home] = b
    for path, entries in files.items():
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(entries, fh, ensure_ascii=False, separators=(",", ":"))
    # Map: outlines of the regions with repeaters and – as background – of the surrounding countries
    xs = [x for c in out for poly in regions[c]["polys"] for x, y in poly[0]]
    ys = [y for c in out for poly in regions[c]["polys"] for x, y in poly[0]]
    box = (min(xs) - 1.5, min(ys) - 1, max(xs) + 1.5, max(ys) + 1)
    def near(polys):
        return any(box[0] <= x <= box[2] and box[1] <= y <= box[3] for poly in polys for x, y in poly[0][::5])
    karte = {"regions": {c: outline(regions[c]["polys"]) for c in out},
             "countries": {iso3[cc]: outline(polys, 0.03) for cc, polys in countries.items() if cc in iso3 and near(polys)}}
    with open(os.path.join(data, "regions-map.json"), "w", encoding="utf-8") as fh:
        json.dump(karte, fh, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(data, "regions.json"), "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    index["regions"] = {"file": "regions.json", "source": "Eurostat GISCO NUTS 2024 (1:20 Mio.)",
                        "license": "© EuroGeographics für die Verwaltungsgrenzen",
                        "url": "https://ec.europa.eu/eurostat/web/gisco/geodata/statistical-units/territorial-units-statistics"}
    with open(os.path.join(data, "index.json"), "w", encoding="utf-8") as fh:
        json.dump(index, fh, ensure_ascii=False, indent=1)
    print(f"{len(out)} Regionen → regions.json")


if __name__ == "__main__":
    main()
