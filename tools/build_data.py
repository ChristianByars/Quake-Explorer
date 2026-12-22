#!/usr/bin/env python3
"""Trim public map data into the small files in data/.

Usage: python3 tools/build_data.py RAW_DIR   (needs shapely)

RAW_DIR holds, unmodified:
  from github.com/nvkelso/natural-earth-vector, geojson/ (public domain)
    ne_50m_admin_0_countries.geojson
    ne_50m_admin_0_boundary_lines_land.geojson
    ne_10m_populated_places_simple.geojson
  from github.com/fraxen/tectonicplates, GeoJSON/ (ODC-By, Bird 2003)
    PB2002_plates.json
    PB2002_boundaries.json

Each plate is stored in its own flat map, centred on the plate, so that it can
be triangulated without trouble at the date line or the poles. Coordinates are
hundredths of a degree, each stored as the step from the one before.
"""
import json
import math
import sys
from pathlib import Path

from shapely.geometry import LineString, Polygon, shape
from shapely.ops import unary_union
from shapely.prepared import prep
from shapely.geometry import Point

OUT = Path(__file__).resolve().parent.parent / "data"
GAP = 0.17  # degrees trimmed from every plate edge, so the seams show
D = math.pi / 180


def load(raw, name):
    return json.loads((raw / name).read_text(encoding="utf-8"))["features"]


def write(name, data):
    path = OUT / name
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"{name}: {path.stat().st_size:,} bytes")


def vec(lon, lat):
    c = math.cos(lat * D)
    return c * math.cos(lon * D), c * math.sin(lon * D), math.sin(lat * D)


def polygons(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    return [g for g in getattr(geom, "geoms", []) if g.geom_type == "Polygon"]


def share(geom):
    """Part of the whole globe inside a shape: longitude times the sine of latitude gives true area."""
    def ring(coords):
        c = [p[:2] for p in coords]
        return abs(sum((a[0] + b[0]) / 2 * (math.sin(b[1] * D) - math.sin(a[1] * D)) for a, b in zip(c, c[1:])))

    return sum(ring(p.exterior.coords) - sum(ring(h.coords) for h in p.interiors) for p in polygons(geom)) / 720


def centre(geom):
    """Middle of the plate on the sphere, from a grid of points inside it."""
    x0, y0, x1, y1 = geom.bounds
    inside, step = prep(geom), max(0.2, min(2.0, (x1 - x0) / 12, (y1 - y0) / 12))
    sx = sy = sz = 0.0
    lat = y0 + step / 2
    while lat < y1:
        lon = x0 + step / 2
        while lon < x1:
            if inside.contains(Point(lon, lat)):
                x, y, z = vec(lon, lat)
                w = math.cos(lat * D)
                sx, sy, sz = sx + x * w, sy + y * w, sz + z * w
            lon += step
        lat += step
    return math.atan2(sy, sx) / D, math.atan2(sz, math.hypot(sx, sy)) / D


class Flat:
    """Azimuthal equidistant map in degrees, centred on (lon, lat)."""

    def __init__(self, lon, lat):
        self.c = vec(lon, lat)
        self.e = (-math.sin(lon * D), math.cos(lon * D), 0.0)
        s = math.sin(lat * D)
        self.n = (-s * math.cos(lon * D), -s * math.sin(lon * D), math.cos(lat * D))

    def point(self, lon, lat):
        p = vec(lon, lat)
        dot = lambda a: sum(i * j for i, j in zip(a, p))
        x, y, z = dot(self.e), dot(self.n), dot(self.c)
        r = math.hypot(x, y)
        if r < 1e-12:
            return 0.0, 0.0
        a = math.atan2(r, z) / D
        return x / r * a, y / r * a

    def ring(self, coords):
        out = []
        for (ax, ay), (bx, by) in zip(coords, coords[1:]):
            n = max(1, math.ceil(max(abs(bx - ax), abs(by - ay)) / 0.5))
            out += [self.point(ax + (bx - ax) * i / n, ay + (by - ay) * i / n) for i in range(n)]
        return out

    def geom(self, geom):
        parts = []
        for p in polygons(geom):
            shell = Polygon(self.ring([c[:2] for c in p.exterior.coords])).buffer(0)
            holes = [Polygon(self.ring([c[:2] for c in h.coords])).buffer(0) for h in p.interiors]
            parts.append(shell.difference(unary_union(holes)) if holes else shell)
        # A hair of overlap closes the cut that the date line leaves.
        return unary_union([p.buffer(1e-3) for p in parts]).buffer(-1e-3)


def steps(coords):
    out, px, py = [], 0, 0
    for x, y in coords:
        qx, qy = round(x * 100), round(y * 100)
        if out and qx == px and qy == py:
            continue
        out += [qx - px, qy - py]
        px, py = qx, qy
    return out


def pack(geom, min_area):
    rows = []
    for p in polygons(geom):
        if p.area < min_area:
            continue
        rings = [steps(list(r.coords)[:-1]) for r in (p.exterior, *(h for h in p.interiors if Polygon(h).area > 0.05))]
        rows.append([r for i, r in enumerate(rings) if len(r) >= 6 or i == 0])
    return [r for r in rows if len(r[0]) >= 6]


def plates(raw):
    by_code = {}
    for f in load(raw, "PB2002_plates.json"):
        entry = by_code.setdefault(f["properties"]["Code"], [f["properties"]["PlateName"], []])
        entry[1].append(shape(f["geometry"]).buffer(0))
    rows = []
    for code, (name, parts) in sorted(by_code.items()):
        whole = unary_union(parts)
        lon, lat = centre(whole)
        flat = Flat(lon, lat)
        body = flat.geom(whole).buffer(-GAP, join_style="mitre", mitre_limit=2).simplify(0.03)
        rows.append(
            {
                "id": code,
                "name": name,
                "at": [round(lon, 2), round(lat, 2)],
                "share": round(share(whole), 6),
                "body": pack(body, 0.02),
            }
        )
    write("plates.json", rows)
    print(f"  {len(rows)} plates, {sum(len(r) // 2 for p in rows for poly in p['body'] for r in poly)} edge points")


def borders(raw):
    rows = []
    for f in load(raw, "ne_50m_admin_0_boundary_lines_land.geojson"):
        g = shape(f["geometry"]).simplify(0.04)
        for line in getattr(g, "geoms", [g]):
            if isinstance(line, LineString) and len(line.coords) > 1:
                rows.append(steps([c[:2] for c in line.coords]))
    write("borders.json", rows)


# Names people use, where Natural Earth spells them out.
SHORT = {"United States of America": "United States", "Dem. Rep. Congo": "DR Congo"}
# The file of cities writes these countries in another way than the file of countries.
SAME = {
    "United States of America": "United States", "Congo (Kinshasa)": "DR Congo", "Congo (Brazzaville)": "Congo", "Ivory Coast": "Côte d'Ivoire",
    "Guinea Bissau": "Guinea-Bissau", "The Gambia": "Gambia", "The Bahamas": "Bahamas", "Cape Verde": "Cabo Verde",
    "Sao Tome and Principe": "São Tomé and Principe", "Faroe Islands": "Faeroe Islands", "Falkland Islands": "Falkland Islands / Malvinas",
    "Hong Kong S.A.R.": "Hong Kong", "Macau S.A.R": "Macao", "East Timor": "Timor-Leste", "Curacao": "Curaçao", "Aland": "Åland",
    "Federated States of Micronesia": "Micronesia", "Necw Zealand": "New Zealand",
}


def inhabited(raw):
    """The countries the site lists, by the name it uses."""
    for f in load(raw, "ne_50m_admin_0_countries.geojson"):
        p = f["properties"]
        if p["POP_EST"] < 1000 and p["NAME"] != "Antarctica":
            continue  # uninhabited specks
        yield SHORT.get(p["NAME"]) or (p["NAME_LONG"] if "." in p["NAME"] else p["NAME"]), f


def places(raw):
    countries = []
    for name, f in inhabited(raw):
        p = f["properties"]
        countries.append([name, round(p["LABEL_Y"], 1), round(p["LABEL_X"], 1), p["MIN_LABEL"]])
    countries.sort(key=lambda c: (c[3], c[0]))
    cities = []
    for f in load(raw, "ne_10m_populated_places_simple.geojson"):
        p = f["properties"]
        cities.append([p["name"], SAME.get(p["adm0name"], p["adm0name"]), round(p["latitude"], 2), round(p["longitude"], 2), max(0, round(p["pop_max"] / 1000)), p["min_zoom"]])
    cities.sort(key=lambda c: (-c[4], c[0]))
    write("countries.json", countries)
    write("cities.json", cities)


def outlines(raw):
    """Every edge of every country, holes included. Even a speck keeps a point, as quakes are looked for around it."""
    rows = {}
    for name, f in inhabited(raw):
        whole = shape(f["geometry"]).simplify(0.04)
        rows[name] = [steps([c[:2] for c in r.coords][:-1]) for p in polygons(whole) for r in (p.exterior, *p.interiors)]
    write("outlines.json", dict(sorted(rows.items())))


def boundaries(raw):
    rows = []
    for f in load(raw, "PB2002_boundaries.json"):
        line = shape(f["geometry"]).simplify(0.05)
        flat = [round(v, 1) for c in line.coords for v in c[:2]]
        rows.append([int(f["properties"]["Type"] == "subduction"), f["properties"]["Name"], flat])
    write("boundaries.json", rows)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = Path(sys.argv[1])
    OUT.mkdir(exist_ok=True)
    plates(source)
    borders(source)
    places(source)
    outlines(source)
    boundaries(source)
