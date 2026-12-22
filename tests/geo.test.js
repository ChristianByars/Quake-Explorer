import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as g from '../src/geo.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test('dir and toLatLon undo each other, including past the date line', () => {
  for (const [lat, lon] of [[0, 0], [38.3, 142.4], [-20.5, -175.4], [89, 12], [-60, 179.9]]) {
    const [a, o] = g.toLatLon(g.dir(lat, lon));
    near(a, lat, 1e-9);
    near(o, lon, 1e-9);
  }
});

test('distance: a quarter of the way round, and across the date line', () => {
  near(g.distance(0, 0, 0, 90), (Math.PI / 2) * 6371, 0.01);
  near(g.distance(0, 179, 0, -179), 2 * 111.195, 0.01);
});

test('segmentDistance measures to the line, not only its ends', () => {
  near(g.segmentDistance(1, 0, 0, -3, 0, 3), 111.2, 0.2);
  near(g.segmentDistance(0, 5, 0, -3, 0, 3), 222.4, 0.2);
  near(g.segmentDistance(1, 180, 0, 178, 0, -178), 111.2, 0.2);
});

test('traceDistance takes the closest piece of a bent fault', () => {
  near(g.traceDistance(0.5, 4, [[0, 0], [0, 2], [0, 6]]), 55.6, 0.2);
});

test('nearestEdge finds the Japan Trench from Tohoku and names both plates', () => {
  const edges = JSON.parse(readFileSync(new URL('../data/boundaries.json', import.meta.url)));
  const e = g.nearestEdge(edges, 38.3, 142.37);
  assert.equal(e.subduction, true);
  assert.deepEqual([...e.pair].sort(), ['OK', 'PA']);
  assert.ok(e.km > 50 && e.km < 200, `${e.km} km`);
  // Skipping far rows must not change the answer.
  let slow = Infinity;
  for (const [, , c] of edges)
    for (let i = 0; i + 3 < c.length; i += 2)
      slow = Math.min(slow, g.segmentDistance(38.3, 142.37, c[i + 1], c[i], c[i + 3], c[i + 2]));
  assert.equal(e.km, slow);
});

test('energy grows about 32 times per magnitude', () => {
  near(g.energyTons(7) / g.energyTons(6), 31.62, 0.01);
  near(g.energyTons(6), 15080, 10);
});

test('feltRadius is where intensity falls to 3, and 0 when too deep', () => {
  near(g.intensity(6, g.feltRadius(6, 20), 20), 3, 1e-9);
  assert.equal(g.feltRadius(2.5, 600), 0);
});

test('size words change exactly on the USGS class edges', () => {
  assert.deepEqual([3.9, 4, 5, 6, 7, 7.9, 8].map(g.sizeWord), ['Minor', 'Light', 'Moderate', 'Strong', 'Major', 'Major', 'Great']);
  assert.deepEqual([69, 70, 299, 300].map(g.depthBand), ['shallow', 'middle', 'middle', 'deep']);
});

test('wording: ago, big and span', () => {
  const now = 1e12;
  assert.equal(g.ago(now - 10e3, now), '1 minute ago');
  assert.equal(g.ago(now - 36e5, now), '1 hour ago');
  assert.equal(g.ago(now - 3 * 864e5, now), '3 days ago');
  assert.equal(g.big(673610), '670,000');
  assert.equal(g.big(4.5e7), '45 million');
  assert.equal(g.big(45.2), '45');
  assert.equal(g.span(647), '650 km (400 miles)');
});

test('ahead lands exactly as far away as asked, on the right heading', () => {
  const [lat, lon] = g.ahead(0, 10, 0, (Math.PI / 2) * 6371);
  near(lat, 90, 1e-6);
  assert.deepEqual(g.ahead(0, 0, 90, 111.195).map(x => +x.toFixed(3)), [0, 1]);
  for (const [a, o, b, km] of [[46.2, -122.2, 75, 3000], [-20.5, -175.4, 270, 2400], [63.6, -19.6, 125, 4300], [10, 179.5, 90, 500]]) {
    const [y, x] = g.ahead(a, o, b, km);
    near(g.distance(a, o, y, x), km, 0.01);
    assert.ok(x >= -180 && x < 180, `longitude ${x} is off the map`);
  }
});
