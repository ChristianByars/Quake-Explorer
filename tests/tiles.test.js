import test from 'node:test';
import assert from 'node:assert/strict';
import { grid, tileAt, tilesFor } from '../src/tiles.js';

const D = Math.PI / 180;
const name = t => `${t.level}/${t.row}/${t.col}`;

test('the grid has as many tiles as NASA lists for each level', () => {
  assert.deepEqual([4, 5, 6, 7].map(grid), [[20, 10], [40, 20], [80, 40], [160, 80]]);
});

/** The view on a 1440 by 900 window with no card open: the globe's area is 1104 by 796, seen through a 28 degree lens. */
const LENS = 796 / 2 / Math.tan(14 * D);
const view = (lat, lon, h, more) => ({ lat, lon, h, lens: LENS, dpr: 2, box: [-552, -408, 552, 388], ...more });

/** Where a place lands on the screen, worked out forwards from the camera; the module works backwards. */
function seen({ lat, lon, h, lens, box }, a, o, margin = 0) {
  const x = Math.cos(a * D) * Math.sin((o - lon) * D), y0 = Math.sin(a * D), z0 = Math.cos(a * D) * Math.cos((o - lon) * D);
  const y = y0 * Math.cos(lat * D) - z0 * Math.sin(lat * D), z = y0 * Math.sin(lat * D) + z0 * Math.cos(lat * D);
  if (z * (1 + h) < 1.01) return false;
  const k = lens / (1 + h - z), X = x * k, Y = -y * k;
  return X > box[0] + margin && X < box[2] - margin && Y > box[1] + margin && Y < box[3] - margin;
}
/** Every place on screen, a hundredth of the view's height apart, must be on a tile. */
function gaps(v) {
  const { level, tiles } = tilesFor(v), have = new Set(tiles.map(name)), missing = new Set();
  const step = Math.min(2, v.h / 200 / D);
  const reach = 2 + 35 * v.h; // degrees, comfortably past the edge of the screen
  for (let a = Math.max(-90, v.lat - reach); a <= Math.min(90, v.lat + reach); a += step)
    for (let o = -180; o < 180; o += step / Math.max(0.05, Math.cos(a * D)))
      if (seen(v, a, o, 14)) { const n = name(tileAt(a, o, level)); if (!have.has(n)) missing.add(n); }
  return [...missing];
}

test('Tokyo is on the tiles NASA serves for it', () => {
  assert.deepEqual(tileAt(35.7, 139.7, 4), { level: 4, row: 3, col: 17 });
  assert.deepEqual(tileAt(35.7, 139.7, 7), { level: 7, row: 24, col: 142 });
});

test('the date line and the poles belong to one real tile each', () => {
  for (const lon of [180, -180, 190, 540]) assert.deepEqual(tileAt(-17, lon, 4), { level: 4, row: 5, col: 0 });
  assert.equal(tileAt(90, 0, 4).row, 0);
  assert.equal(tileAt(-90, 0, 4).row, 9);
});

test('a view across the date line gets tiles from both sides, with no gaps or repeats', () => {
  for (const lon of [179.9, -179.9]) {
    const v = view(-17, lon, 0.25), { level, tiles } = tilesFor(v), last = (20 * 2 ** level) / 16 - 1;
    const cols = new Set(tiles.map(t => t.col));
    assert.ok(cols.has(0) && cols.has(last), `columns ${[...cols]} of 0 to ${last}`);
    assert.equal(new Set(tiles.map(name)).size, tiles.length);
    assert.deepEqual(gaps(v), []);
  }
});

test('views near the poles only ask for rows that exist, and still cover everything', () => {
  for (const lat of [85, -85])
    for (const h of [0.07, 0.15, 0.4]) {
      const v = view(lat, 100, h), { level, tiles } = tilesFor(v), rows = (10 * 2 ** level) / 16;
      assert.ok(tiles.length > 0 && tiles.every(t => t.row >= 0 && t.row < rows), `${lat}: rows ${tiles.map(t => t.row)}`);
      assert.deepEqual(gaps(v), []);
    }
});

test('the level is the first one sharp enough, from 4 to 7', () => {
  // A tile pixel is 28.4, 56.9, 113.8 or 227.6 to a degree at levels 4 to 7. A small window, so the tile limit stays out of it.
  const at = (pxPerDegree, dpr = 1) => tilesFor(view(35, 139, LENS * D / pxPerDegree, { dpr, box: [-150, -150, 150, 150] })).level;
  assert.deepEqual([28, 29, 56, 57, 113, 114, 227, 228, 398].map(n => at(n)), [4, 5, 5, 6, 6, 7, 7, 7, 7]);
  assert.equal(at(50, 2), 6);
  assert.equal(at(50, 3), 6); // the globe is drawn at twice the size at most
});

test('a view never takes more than 24 tiles: it drops to a coarser level, then to none', () => {
  const close = tilesFor(view(35, 139, 0.07));
  assert.equal(close.level, 7);
  for (let h = 0.07; h < 5; h *= 1.05)
    for (const lat of [0, 35, -60, 85]) {
      const { level, tiles } = tilesFor(view(lat, 139, h));
      assert.ok(tiles.length <= 24, `${tiles.length} tiles at height ${h}`);
      assert.ok(tiles.length ? level >= 4 && level <= 7 : level === null, `level ${level}`);
    }
  const { level, tiles } = tilesFor(view(35, 139, 0.6));
  assert.ok(level < 6 && tiles.length > 0, 'level 6 would need more than 24 here');
});

test('the whole Earth needs no tiles', () => {
  assert.deepEqual(tilesFor(view(18, 150, 3.9)), { level: null, tiles: [] });
});

test('the middle of the view comes first', () => {
  for (const [lat, lon] of [[35.7, 139.7], [-17, 179.95]]) {
    const { level, tiles } = tilesFor(view(lat, lon, 0.1));
    assert.deepEqual(tiles[0], tileAt(lat, lon, level));
  }
  // Just past the date line is near, not a whole world away.
  assert.deepEqual(tilesFor(view(-17, 179.95, 0.1)).tiles[1], tileAt(-17, -179.9, 7));
});

test('sky beside the globe is not a place', () => {
  const { tiles } = tilesFor(view(0, 0, 0.15, { lens: 802, box: [-2400, -100, 2400, 100], dpr: 1 }));
  assert.ok(tiles.length > 0 && tiles.every(t => Number.isInteger(t.row) && Number.isInteger(t.col)), tiles.map(name).join());
});
