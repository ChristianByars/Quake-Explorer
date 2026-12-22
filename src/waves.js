// Seismic waves through a simple layered Earth. Pure maths, tested in tests/waves.test.js.
// Rays are traced in a flat slice: the quake sits at (0, RE - depth), up is +y.
import { D, RE } from './geo.js';

export const RADII = [6371, 6336, 5961, 5711, 4871, 3480, 1221, 0]; // km, top of each layer
export const OUTER_CORE = 3480;
export const INNER_CORE = 1221;
const VP = [6.0, 8.2, 9.3, 11.0, 13.0, 9.0, 11.1]; // km/s
const VS = [3.5, 4.5, 5.0, 6.2, 7.1, 0, 3.6]; // 0: S waves cannot cross liquid

function layerAt(r) {
  for (let i = 0; i < 7; i++) if (r >= RADII[i + 1]) return i;
  return 6;
}

function hit(px, py, dx, dy, R) {
  const b = px * dx + py * dy;
  const q = b * b - (px * px + py * py - R * R);
  if (q < 0) return -1;
  const s = Math.sqrt(q);
  return -b - s > 1e-6 ? -b - s : -b + s > 1e-6 ? -b + s : -1;
}

/** One ray. Returns its corner points [x, y, seconds] and where it surfaces, in degrees (or null). */
export function trace(depth, angle, V) {
  let px = 0, py = RE - depth, dx = Math.sin(angle), dy = -Math.cos(angle), t = 0;
  let i = layerAt(py - 1e-3);
  const pts = [[px, py, 0]];
  for (let k = 0; k < 40; k++) {
    const out = hit(px, py, dx, dy, RADII[i]);
    const inn = RADII[i + 1] > 0 ? hit(px, py, dx, dy, RADII[i + 1]) : -1;
    const down = inn > 0 && (inn < out || out < 0);
    const s = down ? inn : out;
    const to = down ? i + 1 : i - 1;
    px += dx * s; py += dy * s; t += s / V[i];
    pts.push([px, py, t]);
    if (to < 0) return { pts, arrives: Math.abs(Math.atan2(px, py)) / D, t };
    if (!V[to]) return { pts, arrives: null, t };
    const r = Math.hypot(px, py), nx = px / r, ny = py / r, dn = dx * nx + dy * ny;
    const st = (Math.sqrt(Math.max(0, 1 - dn * dn)) * V[to]) / V[i];
    if (st >= 1) { dx -= 2 * dn * nx; dy -= 2 * dn * ny; continue; }
    let tx = dx - dn * nx, ty = dy - dn * ny;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    const cn = Math.sign(dn) * Math.sqrt(1 - st * st);
    dx = tx * st + nx * cn; dy = ty * st + ny * cn;
    i = to;
  }
  return { pts, arrives: null, t };
}

/** Fans of P and S rays, `step` degrees apart. */
export function traceAll(depth, step = 0.5) {
  const P = [], S = [];
  for (let a = -100; a <= 100 + 1e-9; a += step) {
    P.push(trace(depth, a * D, VP));
    S.push(trace(depth, a * D, VS));
  }
  return { P, S };
}

/** Where a ray's front has got to at time T, or null once it has finished. */
export function head({ pts }, T) {
  for (let j = 1; j < pts.length; j++) {
    if (pts[j][2] < T) continue;
    const [ax, ay, at] = pts[j - 1], [bx, by, bt] = pts[j];
    const f = bt > at ? (T - at) / (bt - at) : 1;
    return [ax + (bx - ax) * f, ay + (by - ay) * f];
  }
  return null;
}

/** Surface arrivals as [seconds, degrees], in time order. */
export const arrivals = rays =>
  rays.filter(r => r.arrives != null).map(r => [r.t, r.arrives]).sort((a, b) => a[0] - b[0]);

/** How far round the globe the wave has reached at time T, in degrees. */
export function reach(list, T) {
  let far = 0;
  for (const [t, a] of list) {
    if (t > T) break;
    if (a > far) far = a;
  }
  return far;
}

function firstAt(rays, R) {
  let best = Infinity;
  for (const { pts } of rays)
    for (const [x, y, t] of pts) if (Math.abs(Math.hypot(x, y) - R) < 0.5 && t < best) best = t;
  return best;
}

/** The moments worth telling, in seconds. */
export function moments({ P, S }) {
  const aP = arrivals(P), aS = arrivals(S);
  const farS = aS.reduce((m, r) => (r[1] > m[1] ? r : m), [0, 0]);
  return {
    coreP: firstAt(P, OUTER_CORE),
    coreS: firstAt(S, OUTER_CORE),
    innerP: firstAt(P, INNER_CORE),
    farP: (aP.find(r => r[1] > 170) || [NaN])[0],
    shadowS: farS[0],
    shadowDeg: farS[1],
    end: Math.max(aP.at(-1)[0], aS.at(-1)[0]),
  };
}
