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

test('size words change exactly on the USGS class edges', () => {
  assert.deepEqual([3.9, 4, 5, 6, 7, 7.9, 8].map(g.sizeWord), ['Minor', 'Light', 'Moderate', 'Strong', 'Major', 'Major', 'Great']);
});

test('a colour step changes at 4, 5, 6 and 7, going by the magnitude as printed', () => {
  const steps = mags => mags.map(g.magStep);
  assert.deepEqual(steps([-0.5, 2.5, 3.9, 4, 4.9, 5, 5.9, 6, 6.9, 7, 9.5]), ['m3', 'm3', 'm3', 'm4', 'm4', 'm5', 'm5', 'm6', 'm6', 'm7', 'm7']);
  // 3.94 is printed as 3.9, and 3.96 as 4.0.
  assert.deepEqual(steps([3.94, 3.96, 4.96, 5.96, 6.94, 6.96]), ['m3', 'm4', 'm5', 'm6', 'm6', 'm7']);
});

test('dots are modest: 6 px wide at 2.5, 24 px at 9.5, and never outside that', () => {
  const width = M => 2 * g.dotSize(M);
  for (const [mag, px] of [[2.5, 6], [5, 12.4], [7.1, 17.8], [9.5, 24]]) near(width(mag), px, 0.05);
  for (const mag of [-1, 0, 2.4]) assert.equal(width(mag), 6);
  for (const mag of [9.6, 12]) assert.equal(width(mag), 24);
  for (let mag = 0; mag < 10; mag += 0.1) assert.ok(width(mag + 0.1) >= width(mag), `the dot shrinks after ${mag}`);
});

test('a press finds every dot it lands on, the easiest one to hit first', () => {
  const names = (dots, x, y, slop = 8) => g.touched(dots, x, y, slop).map(d => d.name);
  const big = { name: 'big', x: 0, y: 0, r: 9 }, small = { name: 'small', x: 1, y: 0, r: 4 }, under = { name: 'under', x: 1, y: 1, r: 3 };
  assert.deepEqual(names([big], 2, 0), ['big']);
  assert.deepEqual(names([big, small], 1, 0), ['small', 'big']);
  // One that is completely covered is still found.
  assert.deepEqual(names([big, under, small], 1, 0).sort(), ['big', 'small', 'under']);
  // Pressing the bare part of a big dot is not pressing the small one on it.
  assert.deepEqual(names([big, { ...small, x: 5, r: 3 }], 1, 0), ['big']);
});

test('a press just beside a dot finds it, and what overlaps it there', () => {
  const at = (name, x) => ({ name, x, y: 0, r: 3 }), names = (dots, x, slop = 8) => g.touched(dots, x, 0, slop).map(d => d.name);
  assert.deepEqual(names([at('a', 0)], 10), ['a']);
  assert.deepEqual(names([at('a', 0)], 12), []);
  assert.deepEqual(names([at('a', 0), at('twin', -1)], 10), ['a', 'twin']);
  assert.deepEqual(names([at('a', 0), at('far', 20)], 9), ['a']);
  assert.deepEqual(names([], 0), []);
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

// The saved USGS week, read straight from the file.
const saved = JSON.parse(readFileSync(new URL('../data/snapshot.geojson', import.meta.url)));
const week = saved.features.map(f => ({ mag: f.properties.mag, time: f.properties.time }));
const end = saved.metadata.generated, start = end - 7 * 864e5;
const byTime = list => [...list].sort((a, b) => a - b);

test('the time bar has exactly one mark per quake, at the moment it struck', () => {
  const marks = g.weekMarks(week, start, end);
  assert.equal(marks.length, week.length);
  const times = byTime(week.map(q => q.time));
  byTime(marks.map(m => start + m.at * (end - start))).forEach((t, i) => near(t, times[i], 1));
});

test('stronger quakes have taller marks in the time bar', () => {
  const at = Object.fromEntries(week.map(q => [q.time, q.mag])); // no two quakes in this week share a moment
  const marks = g.weekMarks(week, start, end).map(m => ({ ...m, mag: at[Math.round(start + m.at * (end - start))] })).sort((a, b) => a.mag - b.mag);
  assert.equal(marks.at(-1).mag, 7.1);
  assert.ok(marks.at(-1).tall > marks.at(-2).tall, 'the 7.1 has the tallest mark');
  marks.forEach((m, i) => i && assert.ok(m.tall >= marks[i - 1].tall, `${m.mag} is shorter than ${marks[i - 1].mag}`));
  // Heights in the 38 px bar, from the design.
  for (const [mag, px] of [[2.5, 3], [4.5, 7], [7.1, 25], [8.1, 38], [9.5, 38]])
    near(g.weekMarks([{ mag, time: start }], start, end)[0].tall * 38, px, 0.7);
});

test('the 4.5 and 6 filters leave exactly the marks of those quakes', () => {
  for (const min of [0, 4.5, 6]) {
    const marks = g.weekMarks(week, start, end, min), kept = byTime(week.filter(q => q.mag >= min).map(q => q.time));
    assert.deepEqual(byTime(marks.map(m => Math.round(start + m.at * (end - start)))), kept);
  }
  assert.equal(g.weekMarks([{ mag: 4.5, time: start }, { mag: 4.4, time: start }], start, end, 4.5).length, 1);
});

test('marks stay inside the week', () => {
  const at = times => g.weekMarks(times.map(time => ({ mag: 5, time })), start, end).map(m => m.at);
  assert.deepEqual(at([start, end]), [0, 1]);
  assert.deepEqual(at([start - 1, end + 1]), []);
  assert.deepEqual(at([]), []);
});

test('the same quakes always give the same marks', () => {
  assert.deepEqual(g.weekMarks(week, start, end), g.weekMarks(week, start, end));
});
