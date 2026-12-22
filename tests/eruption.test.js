import test from 'node:test';
import assert from 'node:assert/strict';
import { ERUPT } from '../src/events.js';
import { distance, toLatLon } from '../src/geo.js';
import { fillAsh, lookAt, stepAt, swell, toHours, toValue, whenText } from '../src/eruption.js';

const N = 400;
const by = id => ERUPT.find(e => e.id === id);
/** Where every visible grain of ash is at hour h. Grains not yet thrown out sit at the centre of the Earth. */
function ash(e, h) {
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  fillAsh(e, h, [1, 1, 1], [1, 0, 0])(pos, col, N);
  return Array.from({ length: N }, (_, i) => pos.slice(i * 3, i * 3 + 3)).filter(p => Math.hypot(...p) > 0).map(p => toLatLon(p));
}

test('the time bar covers each eruption from start to end', () => {
  assert.equal(ERUPT.length, 4);
  for (const e of ERUPT) {
    assert.equal(toHours(e, 0), 0);
    assert.equal(toHours(e, 1), e.dur);
    for (const { t } of e.steps) assert.ok(Math.abs(toHours(e, toValue(e, t)) - t) < 1e-9, `${e.id} at ${t} h`);
    assert.equal(toValue(e, -1), 0);
  }
});

test('each stage starts on its own hour, not before', () => {
  for (const e of ERUPT) e.steps.forEach(({ t }, i) => {
    assert.equal(stepAt(e, t), i, `${e.id} stage ${i}`);
    if (i) assert.equal(stepAt(e, t - 1e-6), i - 1, `${e.id} just before stage ${i}`);
    assert.ok(t < e.dur, `${e.id} stage ${i} is never shown`);
  });
});

test('no ash before the plume starts, all of it once the eruption is over', () => {
  for (const e of ERUPT) {
    if (e.ash.t0 > 0) assert.equal(ash(e, e.ash.t0 - 0.01).length, 0, e.id);
    assert.equal(ash(e, e.ash.t0 + e.ash.dt).length, N, e.id);
  }
});

test('Mount St. Helens ash crosses the United States in about 3 days, as its caption says', () => {
  const east = h => ash(by('sh'), h).filter(([, lon]) => lon > -75 && lon < 0).length / N;
  assert.equal(east(24), 0);
  assert.ok(east(72) > 0.25, `only ${east(72)} of it is past the east coast`);
  // The wind curves with the globe. On a fixed compass bearing the cloud would end up over northern Quebec.
  const lats = ash(by('sh'), 72).map(([lat]) => lat), middle = lats.reduce((a, b) => a + b) / N;
  assert.ok(middle > 40 && middle < 49, `the cloud is centred on latitude ${middle}`);
});

test('Eyjafjallajökull ash reaches Europe before its skies close', () => {
  const e = by('ey');
  assert.ok(ash(e, 48).some(([lat, lon]) => distance(lat, lon, 51.5, -0.1) < 700), 'no ash near London after 2 days');
});

test('the camera starts at the volcano and leaves with the cloud', () => {
  for (const e of ERUPT) {
    const start = lookAt(e, 0, 900), end = lookAt(e, e.dur, 900);
    assert.ok(distance(start.lat, start.lon, e.lat, e.lon) < 1, e.id);
    assert.equal(start.km, 900);
    assert.ok(end.km > 900 && Math.abs(end.lat) <= 70 && end.lon >= -180 && end.lon < 180, e.id);
    assert.equal(swell(e, 0), 1);
    assert.ok(swell(e, e.dur) > 1 && swell(e, e.dur) <= 3.2, e.id);
  }
});

test('the camera never climbs over a pole', () => {
  const north = { lat: 63, lon: 0, dur: 72, ash: { b: 0, v: 60, t0: 0, dt: 1 } }, south = { ...north, lat: -63, ash: { ...north.ash, b: 180 } };
  assert.equal(lookAt(north, 72, 900).lat, 70);
  assert.equal(lookAt(south, 72, 900).lat, -70);
});

test('times read as start, minutes, hours, then days', () => {
  assert.deepEqual([0, 0.25, 1, 47, 48, 72].map(whenText), ['Start', '15 min', '1 h', '47 h', '2 days', '3 days']);
});
