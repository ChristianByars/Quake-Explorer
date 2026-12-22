import test from 'node:test';
import assert from 'node:assert/strict';
import { traceAll, arrivals, reach, head, moments, OUTER_CORE } from '../src/waves.js';

const rays = traceAll(20);
const m = moments(rays);
const between = (v, lo, hi, what) => assert.ok(v >= lo && v <= hi, `${what}: ${v}`);

test('P waves reach 90 degrees in about 13 minutes', () => {
  const at90 = arrivals(rays.P).find(r => Math.abs(r[1] - 90) < 1);
  between(at90[0] / 60, 12, 14, 'minutes');
});

test('P waves cross the whole Earth in about 20 minutes', () => between(m.farP / 60, 18.5, 21.5, 'minutes'));

test('S waves never go below the top of the liquid core', () => {
  const lowest = Math.min(...rays.S.flatMap(r => r.pts.map(p => Math.hypot(p[0], p[1]))));
  between(lowest, OUTER_CORE - 0.01, OUTER_CORE + 0.01, 'lowest S point, km');
  between(m.shadowDeg, 98, 108, 'S shadow starts at');
});

test('the moments come in the order the story tells them', () => {
  assert.ok(m.coreP < m.coreS && m.coreP < m.innerP && m.innerP < m.farP && m.coreS < m.shadowS, JSON.stringify(m));
});

test('reach never shrinks, and starts at zero', () => {
  const list = arrivals(rays.P);
  assert.equal(reach(list, 0), 0);
  let last = 0;
  for (let T = 0; T <= m.end; T += 20) {
    const r = reach(list, T);
    assert.ok(r >= last);
    last = r;
  }
  between(last, 175, 180, 'final reach');
});

test('head runs from the quake to the ray end, then stops', () => {
  const r = rays.P[200];
  assert.deepEqual(head(r, 0), [0, 6351]);
  assert.equal(head(r, r.t + 1), null);
  const mid = head(r, r.t / 2);
  between(Math.hypot(...mid), 0, 6371, 'radius');
});
