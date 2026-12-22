// Turns the flat plate outlines in data/plates.json into 3D puzzle pieces.
import * as THREE from 'three';
import { D, dir, nearestEdge, toLatLon } from './geo.js';

export const PLATE_BASE = 0.972;
const MAX_EDGE = 3; // degrees; longer edges would cut visibly under the curve
const GAP = 0.17; // degrees trimmed off every plate; see tools/build_data.py

function rings(poly) {
  return poly.map(flat => {
    const out = [];
    let x = 0, y = 0;
    for (let i = 0; i < flat.length; i += 2) {
      x += flat[i] / 100;
      y += flat[i + 1] / 100;
      out.push([x, y]);
    }
    return out;
  });
}

const area = r => r.reduce((s, [x, y], i) => { const [a, b] = r[(i + 1) % r.length]; return s + x * b - a * y; }, 0) / 2;

function densify(ring, step = MAX_EDGE) {
  const out = [];
  ring.forEach(([x, y], i) => {
    const [a, b] = ring[(i + 1) % ring.length];
    const n = Math.ceil(Math.hypot(a - x, b - y) / step);
    for (let k = 0; k < Math.max(1, n); k++) out.push([x + ((a - x) * k) / n, y + ((b - y) * k) / n]);
  });
  return out;
}

/** Splits long edges. Each edge decides by its own length, so neighbours always agree. */
function refine(pts, faces) {
  const cache = new Map(), out = [], stack = [...faces];
  const long = (a, b) => Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]) > MAX_EDGE;
  const mid = (a, b) => {
    const key = a < b ? a * 1e7 + b : b * 1e7 + a;
    if (!cache.has(key)) {
      pts.push([(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2]);
      cache.set(key, pts.length - 1);
    }
    return cache.get(key);
  };
  while (stack.length) {
    let [a, b, c] = stack.pop();
    // Turn the triangle until its first edge is a long one.
    for (let k = 0; k < 2 && !long(a, b); k++) [a, b, c] = [b, c, a];
    if (!long(a, b)) { out.push([a, b, c]); continue; }
    const ab = mid(a, b), bc = long(b, c) && mid(b, c), ca = long(c, a) && mid(c, a);
    if (bc && ca) stack.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
    else if (bc) stack.push([ab, b, bc], [a, ab, bc], [a, bc, c]);
    else if (ca) stack.push([a, ab, ca], [ab, b, ca], [b, c, ca]);
    else stack.push([a, ab, c], [ab, b, c]);
  }
  return out;
}

export function preparePlate(raw) {
  const [lon, lat] = raw.at;
  const c = dir(lat, lon);
  const e = [Math.cos(lon * D), 0, -Math.sin(lon * D)];
  const n = [-Math.sin(lat * D) * Math.sin(lon * D), Math.cos(lat * D), -Math.sin(lat * D) * Math.cos(lon * D)];
  const lift = ([x, y]) => {
    const r = Math.hypot(x, y), a = r * D, s = r ? Math.sin(a) / r : D, k = Math.cos(a);
    return [0, 1, 2].map(i => c[i] * k + e[i] * x * s + n[i] * y * s);
  };
  const flatten = p => {
    const dot = v => v[0] * p[0] + v[1] * p[1] + v[2] * p[2];
    const x = dot(e), y = dot(n), r = Math.hypot(x, y), a = Math.atan2(r, dot(c)) / D;
    return r ? [(x / r) * a, (y / r) * a] : [0, 0];
  };
  const body = raw.body.map(rings);
  const inside = (ring, x, y) => {
    let odd = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
    }
    return odd;
  };
  return {
    id: raw.id, name: raw.name, centre: c, body, lift,
    share: raw.share,
    contains(p) {
      const [x, y] = flatten(p);
      return body.some(poly => inside(poly[0], x, y) && !poly.slice(1).some(h => inside(h, x, y)));
    },
  };
}

/** Every outline of a plate, outer edges one way round and holes the other. */
const outlines = plate => plate.body.map(poly => poly.map((r, i) => (area(r) > 0 === (i === 0) ? r : [...r].reverse())));

/** Moves an outline outwards by `by` degrees, keeping its corners sharp up to a point. */
function grow(ring, by) {
  return ring.map(([x, y], i) => {
    const [px, py] = ring[(i + ring.length - 1) % ring.length], [qx, qy] = ring[(i + 1) % ring.length];
    const a = Math.hypot(x - px, y - py) || 1, b = Math.hypot(qx - x, qy - y) || 1;
    const n1 = [(y - py) / a, (px - x) / a], n2 = [(qy - y) / b, (x - qx) / b];
    const nx = n1[0] + n2[0], ny = n1[1] + n2[1], k = Math.max(0.12, (nx * nx + ny * ny) / 2);
    return [x + (nx * by) / k, y + (ny * by) / k];
  });
}

function geometry(pos, nor, side, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('side', new THREE.Float32BufferAttribute(side, 1));
  g.setIndex(idx);
  return g;
}

/** The plate itself: a smooth top and thick sides. `side` is -1 on top, and runs from 0 at the bottom of a side to 1. */
export function plateGeometry(plate) {
  const pos = [], nor = [], side = [], idx = [];
  const put = (p, r, normal, s) => {
    pos.push(p[0] * r, p[1] * r, p[2] * r);
    nor.push(...normal);
    side.push(s);
    return side.length - 1;
  };
  for (const poly of outlines(plate)) {
    const loops = poly.map(loop => densify(loop));
    const v2 = loops.map(l => l.map(p => new THREE.Vector2(...p)));
    const faces = THREE.ShapeUtils.triangulateShape(v2[0], v2.slice(1)).filter(f => new Set(f).size === 3);
    const pts = loops.flat();
    const tris = refine(pts, faces);
    const ids = pts.map(p => { const v = plate.lift(p); return put(v, 1, v, -1); });
    for (const [a, b, c] of tris) {
      const [A, B, C] = [pts[a], pts[b], pts[c]];
      const up = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) > 0;
      idx.push(ids[a], ids[up ? b : c], ids[up ? c : b]);
    }
    for (const loop of loops) {
      const V = loop.map(plate.lift);
      V.forEach((a, i) => {
        const b = V[(i + 1) % V.length];
        const t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let w = [t[1] * a[2] - t[2] * a[1], t[2] * a[0] - t[0] * a[2], t[0] * a[1] - t[1] * a[0]];
        const l = Math.hypot(...w) || 1;
        w = w.map(x => x / l);
        const q = [put(a, PLATE_BASE, w, 0), put(b, PLATE_BASE, w, 0), put(b, 1, w, 1), put(a, 1, w, 1)];
        idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
      });
    }
  }
  return geometry(pos, nor, side, idx);
}

/** A strip that carries the photo from a plate's trimmed edge past the middle of the gap, dipping a little so the two sides cross. */
export function stripGeometry(plate) {
  const pos = [], nor = [], side = [], idx = [];
  for (const loop of outlines(plate).flat()) {
    const inner = densify(loop), outer = grow(inner, GAP + 0.08), first = side.length;
    inner.forEach((p, i) => {
      for (const [q, r] of [[p, 1], [outer[i], 0.9999]]) {
        const v = plate.lift(q);
        pos.push(...v.map(x => x * r));
        nor.push(...v);
        side.push(-1);
      }
      const a = first + i * 2, b = first + ((i + 1) % inner.length) * 2;
      idx.push(a, a + 1, b + 1, a, b + 1, b);
    });
  }
  return geometry(pos, nor, side, idx);
}

/**
 * The line down the middle of every gap, once, as a flat ribbon the shader widens to a set number of pixels.
 * `pair` holds the numbers of the two plates it runs between. `lines` is where the ribbon runs, in rows like those of
 * data/boundaries.json: a press has to find the line as it is drawn, and the outlines and the edges were simplified apart.
 */
export function seamGeometry(plates, edges) {
  const pos = [], across = [], pair = [], idx = [], lines = [], drawn = new Map();
  const number = new Map(plates.map((p, i) => [p.id, i]));
  const own = plates.map(p => edges.filter(([, name]) => name.includes(p.id)));
  /** The two plates that meet at a point on the edge of plate `me`, always in the same order. */
  const between = (p, me) => nearestEdge(own[me], ...toLatLon(p)).pair.sort().join('-');
  // Both plates know the way down the middle of their gap, a hair apart. Whichever comes second leaves it to the first.
  const near = 0.1 * D, cell = x => Math.floor(x * 100) + 128, key = (x, y, z) => (x * 256 + y) * 256 + z;
  const remember = (who, a, b) => {
    const [x, y, z] = a.map((v, n) => [cell(Math.min(v, b[n]) - near), cell(Math.max(v, b[n]) + near)]);
    for (let i = x[0]; i <= x[1]; i++) for (let j = y[0]; j <= y[1]; j++) for (let k = z[0]; k <= z[1]; k++) {
      const c = key(i, j, k);
      if (!drawn.has(c)) drawn.set(c, []);
      drawn.get(c).push([who, a, b]);
    }
  };
  /** The nearest point another plate has drawn, if there is one close by. */
  const there = (p, me) => {
    let best = near, found = null;
    for (const [who, a, b] of drawn.get(key(...p.map(cell))) || []) {
      if (who === me) continue;
      const w = b.map((x, n) => x - a[n]), l = w[0] * w[0] + w[1] * w[1] + w[2] * w[2] || 1;
      const f = Math.max(0, Math.min(1, ((p[0] - a[0]) * w[0] + (p[1] - a[1]) * w[1] + (p[2] - a[2]) * w[2]) / l));
      const q = a.map((x, n) => x + w[n] * f), d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (d < best) [best, found] = [d, q];
    }
    return found;
  };
  /** Where the way from `from`, on a drawn line, to `to`, off it, leaves that line. */
  const leaves = (from, to, me) => {
    let at = there(from, me), lo = 0, hi = 1;
    for (let n = 0; n < 6; n++) {
      const f = (lo + hi) / 2, q = there(from.map((x, k) => x + (to[k] - x) * f), me);
      if (q) [lo, at] = [f, q]; else hi = f;
    }
    return at;
  };
  plates.forEach((plate, me) => {
    /** Adds a point to the ribbon, on a line heading along `t`. A point that does not follow on from the last one starts a new row. */
    const put = (at, t, name, follows) => {
      const w = [t[1] * at[2] - t[2] * at[1], t[2] * at[0] - t[0] * at[2], t[0] * at[1] - t[1] * at[0]], l = Math.hypot(...w) || 1, next = pair.length / 2;
      for (const s of [1, -1]) { pos.push(...at); across.push(...w.map(x => (s * x) / l)); pair.push(...name.split('-').map(id => number.get(id))); }
      if (follows) idx.push(next - 2, next - 1, next, next, next - 1, next + 1);
      else lines.push([0, name, []]);
      const [lat, lon] = toLatLon(at);
      lines.at(-1)[2].push(lon, lat);
    };
    const draw = line => {
      let last;
      line.forEach((at, i) => {
        const from = line[Math.max(0, i - 1)], to = line[Math.min(line.length - 1, i + 1)], name = between(at, me);
        if (i && name !== last) {
          // Another neighbour takes over on the way here. The line is cut there, so each piece has one pair.
          let a = from, b = at;
          for (let n = 0; n < 8; n++) { const m = a.map((x, k) => (x + b[k]) / 2); if (between(m, me) === last) a = m; else b = m; }
          const t = at.map((x, n) => x - from[n]);
          put(b, t, last, true);
          put(b, t, name, false);
        }
        put(at, to.map((x, n) => x - from[n]), name, i > 0);
        if (i) remember(me, from, at);
        last = name;
      });
    };
    for (const loop of outlines(plate).flat()) {
      const fine = densify(loop, 0.5), line = grow(fine, GAP).map(plate.lift);
      const n = line.length, known = line.map(p => !!there(p, me)), start = known.indexOf(true);
      if (start < 0) { draw([...line, line[0]]); continue; }
      for (let i = 0; i < n;) {
        const from = (start + i) % n;
        let k = 1;
        while (!known[(from + k) % n]) k++;
        i += k;
        if (k === 1) continue;
        const to = (from + k) % n, ids = Array.from({ length: k - 1 }, (_, m) => (from + 1 + m) % n);
        const run = [leaves(line[from], line[ids[0]], me), ...ids.map(m => line[m]), leaves(line[to], line[ids.at(-1)], me)];
        const long = run.reduce((sum, p, m) => (m ? sum + Math.hypot(...p.map((x, q) => x - run[m - 1][q])) : 0), 0);
        // The two sides of a sharp corner never quite agree. That is not another edge.
        if (long > 0.4 * D) draw(run);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('across', new THREE.Float32BufferAttribute(across, 3));
  g.setAttribute('pair', new THREE.Float32BufferAttribute(pair, 2));
  g.setIndex(idx);
  return { geometry: g, lines };
}

/** Draws the seams, or just those between the pair of plates in `only`. */
export function seamMaterial(tint, strength) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { tint: { value: tint }, reach: { value: 0 }, strength: { value: strength }, only: { value: new THREE.Vector2(-1, -1) } },
    vertexShader: `attribute vec3 across; attribute vec2 pair; uniform float reach; uniform vec2 only;
      void main(){
        gl_Position=projectionMatrix*(modelViewMatrix*vec4(position*1.0003+across*reach,1.));
        if(only.x>=0.&&pair!=only) gl_Position=vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `uniform vec3 tint; uniform float strength;
      void main(){
        gl_FragColor=vec4(tint,strength);
        #include <colorspace_fragment>
      }`,
  });
}
