#!/usr/bin/env python3
"""Build index.html from template.html, geo.json and a USGS snapshot.

Usage: python3 assemble.py [usgs.geojson] [template.html] [index.html]

The first argument may be a raw USGS summary feed or an already trimmed
snapshot. Only the fields the page reads are kept.
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROPS = ("mag", "place", "time", "url")


def trim(feed):
    return {
        "metadata": {"generated": feed["metadata"]["generated"]},
        "features": [
            {
                "properties": {k: f["properties"][k] for k in PROPS},
                "geometry": {"coordinates": f["geometry"]["coordinates"]},
            }
            for f in feed["features"]
        ],
    }


def inline(data):
    # "</" would end the surrounding <script> element early.
    return json.dumps(data, separators=(",", ":")).replace("</", "<\\/")


def fill(template, name, data):
    if template.count(name) != 1:
        sys.exit(f"template must contain {name} exactly once")
    return template.replace(name, inline(data))


def main(argv):
    paths = [HERE / "snapshot.geojson", HERE / "template.html", HERE / "index.html"]
    for i, arg in enumerate(argv[: len(paths)]):
        paths[i] = Path(arg)
    snapshot, template, out = paths

    page = template.read_text(encoding="utf-8")
    page = fill(page, "__GEO__", json.loads((HERE / "geo.json").read_text(encoding="utf-8")))
    page = fill(page, "__SNAP__", trim(json.loads(snapshot.read_text(encoding="utf-8"))))
    out.write_text(page, encoding="utf-8", newline="\n")
    print(f"{out}: {out.stat().st_size:,} bytes")


if __name__ == "__main__":
    main(sys.argv[1:])
