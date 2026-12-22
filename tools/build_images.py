#!/usr/bin/env python3
"""Make the globe's bundled images in data/ from the original files.

Usage: python3 tools/build_images.py RAW_DIR   (needs Pillow and NumPy)

RAW_DIR holds, unmodified:
  world.topo.bathy.200408.3x5400x2700.jpg            (2.3 MB)
    NASA Blue Marble with topography and bathymetry, August 2004, from
    https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/august/
  ETOPO_2022_v1_60s_N90W180_surface.tif              (466 MB)
    NOAA ETOPO 2022, 60 arc-second, ice surface, from
    https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/60s/60s_surface_elev_gtif/

Makes earth.jpg and slopes.jpg, and half-size copies of both for phones.

The slope map says how steep the ground is at each point: red is the rise
towards the east, green the rise towards the north. 128 is level, and
slope = STEEPEST * (value - 128) / 127, in metres up per metre along.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, JpegImagePlugin

OUT = Path(__file__).resolve().parent.parent / "data"
PHOTO = "world.topo.bathy.200408.3x5400x2700.jpg"
HEIGHTS = "ETOPO_2022_v1_60s_N90W180_surface.tif"
WIDE, SMALL = (4096, 2048), (2048, 1024)
STEEPEST = 0.16  # about one point in 1,000 is steeper, and is cut to this
RADIUS = 6371000  # metres

Image.MAX_IMAGE_PIXELS = None  # both files are far over Pillow's default limit


def report(name):
    print(f"{name}: {(OUT / name).stat().st_size:,} bytes, {Image.open(OUT / name).size}")


def photo(raw):
    # The last few columns are wrong near the north pole, which draws a line along 180 degrees. Blend across them.
    original = Image.open(raw / PHOTO)
    pixels = np.asarray(original).copy()
    rows, wide = pixels.shape[0] // 12, 8
    before, after = pixels[:rows, -wide - 1].astype(float), pixels[:rows, 0].astype(float)
    for i in range(wide):
        part = (i + 1) / (wide + 1)
        pixels[:rows, i - wide] = np.round(before * (1 - part) + after * part)
    mended = Image.fromarray(pixels)
    # NASA's own compression settings leave the rest of the photo as it was.
    mended.save(OUT / "earth.jpg", qtables=original.quantization, subsampling=JpegImagePlugin.get_sampling(original), optimize=True, progressive=True)
    mended.resize((2700, 1350), Image.LANCZOS).save(OUT / "earth-small.jpg", quality=82, optimize=True, progressive=True)


def slopes(heights, size):
    """Slope towards the east and the north at every point of a map of this size."""
    w, h = size
    z = np.asarray(Image.fromarray(heights).resize(size, Image.BOX), dtype=np.float32)
    lat = np.radians(90 - (np.arange(h) + 0.5) * 180 / h)
    north_step = np.pi * RADIUS / h
    # Near the poles a step east shrinks to nothing, so it is never taken as less than a tenth of a step north.
    east_step = np.maximum(2 * np.pi * RADIUS * np.cos(lat) / w, north_step / 10)
    east = (np.roll(z, -1, axis=1) - np.roll(z, 1, axis=1)) / (2 * east_step[:, None])
    # Over the pole the next row is the same one, half a turn round.
    top, bottom = np.roll(z[:1], w // 2, axis=1), np.roll(z[-1:], w // 2, axis=1)
    tall = np.concatenate([top, z, bottom])
    north = (tall[:-2] - tall[2:]) / (2 * north_step)
    return east, north


def pack(slope):
    return np.round(128 + 127 * np.clip(slope / STEEPEST, -1, 1)).astype(np.uint8)


def slope_map(heights, size, name):
    east, north = slopes(heights, size)
    image = np.dstack([pack(east), pack(north), np.full(east.shape, 128, np.uint8)])
    Image.fromarray(image).save(OUT / name, quality=92, subsampling=0, optimize=True, progressive=True)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = Path(sys.argv[1])
    photo(source)
    ground = np.asarray(Image.open(source / HEIGHTS), dtype=np.float32)
    assert ground.shape == (10800, 21600), ground.shape
    slope_map(ground, WIDE, "slopes.jpg")
    slope_map(ground, SMALL, "slopes-small.jpg")
    for made in ("earth.jpg", "slopes.jpg", "earth-small.jpg", "slopes-small.jpg"):
        report(made)
