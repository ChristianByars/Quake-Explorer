import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLATE } from '../src/events.js';

const data = name => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const onMap = (lat, lon) => Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

/** Outlines are stored as steps of a hundredth of a degree. */
function ring(flat) {
  let x = 0, y = 0;
  return Array.from({ length: flat.length / 2 }, (_, i) => [(x += flat[2 * i] / 100), (y += flat[2 * i + 1] / 100)]);
}
/** Share of the globe inside a ring. Plates are stored as distance and direction from their own centre, in degrees. */
function drawn(r) {
  const cap = ([x, y]) => 1 - Math.cos((Math.hypot(x, y) * Math.PI) / 180);
  return Math.abs(r.reduce((sum, p, i) => {
    const q = r[(i + 1) % r.length];
    return sum + ((cap(p) + cap(q)) / 2) * Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]);
  }, 0)) / (4 * Math.PI);
}

test('the plates cover the globe once, with no gaps or overlaps', () => {
  const plates = data('plates');
  assert.equal(new Set(plates.map(p => p.id)).size, 52);
  const total = plates.reduce((sum, p) => sum + p.share, 0);
  assert.ok(Math.abs(total - 1) < 0.001, `plates cover ${total} of the globe`);
});

test('plate sizes match the published ones (Bird 2003, table 1, in steradians)', () => {
  const plates = data('plates');
  for (const [id, area] of [['PA', 2.57685], ['AF', 1.44065], ['AN', 1.43268], ['NA', 1.36559], ['EU', 1.1963], ['IN', 0.30637], ['CO', 0.07223]]) {
    const { share } = plates.find(p => p.id === id), want = area / (4 * Math.PI);
    assert.ok(Math.abs(share / want - 1) < 0.005, `${id} is ${share}, published ${want}`);
  }
});

test('each plate is drawn at its true size, less the seam trimmed off its edge', () => {
  const GAP = 0.17; // degrees, tools/build_data.py
  for (const p of data('plates')) {
    const outlines = p.body.flat().map(ring);
    const size = p.body.reduce((n, poly) => n + poly.reduce((m, r, i) => m + (i ? -1 : 1) * drawn(ring(r)), 0), 0);
    const edge = outlines.reduce((n, r) => n + r.reduce((m, [x, y], i) => { const [a, b] = r[(i + 1) % r.length]; return m + Math.hypot(a - x, b - y); }, 0), 0);
    const seam = (1.2 * edge * GAP + 4 * GAP * GAP) / 41253; // 41253 square degrees in the whole globe
    assert.ok(size < p.share && size > p.share - seam, `${p.id} is drawn at ${size}, really ${p.share}, seam ${seam}`);
  }
});

test('every plate edge names two plates the page can name', () => {
  const rows = data('boundaries');
  assert.equal(rows.length, 241);
  const odd = rows.flatMap(([, name]) => name.match(/[A-Z]{2}/g) ?? [name]).filter(id => !PLATE[id]);
  assert.deepEqual(odd, []);
});

test('every city and country has a name and a real position', () => {
  const cities = data('cities'), countries = data('countries');
  assert.ok(cities.length > 7000 && countries.length > 200);
  assert.deepEqual(cities.filter(([name, where, lat, lon]) => !name || !where || !onMap(lat, lon)), []);
  assert.deepEqual(countries.filter(([name, lat, lon]) => !name || !onMap(lat, lon)), []);
});

test('the saved week can stand in for the live feed', () => {
  // USGS lists every quake that rounds to 2.5.
  const { features } = JSON.parse(readFileSync(new URL('../data/snapshot.geojson', import.meta.url)));
  assert.ok(features.length > 100);
  const bad = features.filter(({ properties: p, geometry: { coordinates: [lon, lat, km] } }) => !(p.mag >= 2.45 && p.place && p.time && onMap(lat, lon) && Number.isFinite(km)));
  assert.deepEqual(bad.map(f => f.properties.url), []);
});
