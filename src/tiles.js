// Which pieces of NASA's map cover the view. Pure maths: no page, no three.js. Tested in tests/tiles.test.js.
import { D, wrap } from './geo.js';

export const FIRST = 4; // coarser than this, the bundled photo is as sharp
export const LAST = 7; // the sharpest NASA has, about 0.49 km a pixel
export const PIXELS = 512; // along one side of a tile
const MOST = 24; // tiles for one view
const STEP = 12; // screen pixels between the points looked up

/** Degrees across one tile. Tiles are counted from 180° W, 90° N. */
export const span = level => 288 / 2 ** level;
/** How many columns and rows of tiles cover the whole Earth. */
export const grid = level => [360 / span(level), 180 / span(level)];

export function tileAt(lat, lon, level) {
  const s = span(level);
  return { level, row: Math.min(grid(level)[1] - 1, Math.floor((90 - lat) / s)), col: Math.floor((wrap(lon) + 180) / s) };
}

/** Looks from the camera through points all over the screen. Returns the places they hit, as [lat, lon]. */
function places({ lat, lon, h, lens, box: [left, top, right, bottom] }) {
  const out = [], far = 1 + h, s = Math.sin(lat * D), c = Math.cos(lat * D);
  const nx = Math.max(1, Math.ceil((right - left) / STEP)), ny = Math.max(1, Math.ceil((bottom - top) / STEP));
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const u = (left + ((right - left) * i) / nx) / lens, v = -(top + ((bottom - top) * j) / ny) / lens;
      const a = u * u + v * v + 1, q = far * far - a * (far * far - 1);
      if (q < 0) continue; // past the edge of the globe
      const t = (far - Math.sqrt(q)) / a, y = v * t, z = far - t;
      out.push([Math.asin(Math.max(-1, Math.min(1, y * c + z * s))) / D, lon + Math.atan2(u * t, z * c - y * s) / D]);
    }
  return out;
}

/**
 * The level to use and the tiles that cover the view, the middle one first. No tiles means the bundled photo will do.
 * view: { lat, lon: the place the camera is over; h: its height in Earth radii; lens: its focal length in screen pixels;
 *         dpr: device pixels to a screen pixel; box: [left, top, right, bottom] of the screen, measured from that place }
 */
export function tilesFor(view) {
  const { lat, lon, h, lens } = view;
  const need = (lens / h) * D * Math.min(2, view.dpr); // device pixels to a degree, at the middle of the view
  let level = FIRST;
  while (level < LAST && PIXELS / span(level) < need) level++;
  const spots = places(view);
  for (; level >= FIRST; level--) {
    const found = new Map(spots.map(([a, o]) => { const t = tileAt(a, o, level); return [t.row * 1e3 + t.col, t]; }));
    if (found.size > MOST) continue;
    const s = span(level), far = t => Math.hypot(90 - (t.row + 0.5) * s - lat, wrap((t.col + 0.5) * s - 180 - lon) * Math.cos(lat * D));
    return { level, tiles: [...found.values()].sort((a, b) => far(a) - far(b)) };
  }
  return { level: null, tiles: [] };
}
