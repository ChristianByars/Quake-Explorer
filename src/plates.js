// Turns the flat plate outlines in data/plates.json into 3D puzzle pieces.
import * as THREE from 'three';
import { D, dir } from './geo.js';

export const PLATE_BASE = 0.972;
export const LAND_TOP = 1.008;
const MAX_EDGE = 3; // degrees; longer edges would cut visibly under the curve

// Neighbouring plates get different shades of land, so the pieces show before you lift one.
const SHADES = { land: 'EU SO PA CA AN TI ON BH', 'land-ochre': 'NA AF AM SU ND AP MS', 'land-clay': 'SA AU IN OK YA AT', 'land-pale': 'AR BU PM NZ AS PS BS MO' };
const SHADE = new Map(Object.entries(SHADES).flatMap(([name, ids]) => ids.split(' ').map(id => [id, name])));
/** The colour name for a plate's land. Tiny plates that aren't listed take turns. */
export const landShade = (id, i) => SHADE.get(id) || Object.keys(SHADES)[i % 4];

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

function densify(ring) {
  const out = [];
  ring.forEach(([x, y], i) => {
    const [a, b] = ring[(i + 1) % ring.length];
    const n = Math.ceil(Math.hypot(a - x, b - y) / MAX_EDGE);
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

/** Even, print-like light: full colour facing you, cooler and darker away from the top left. Seams glow. */
export function plateMaterial(clippingPlanes, shade) {
  return new THREE.ShaderMaterial({
    clipping: true,
    clippingPlanes,
    uniforms: { shade: { value: shade } },
    vertexShader: `#include <clipping_planes_pars_vertex>
      attribute vec3 tint; attribute float glow; varying vec3 vTint, vN; varying float vGlow;
      void main(){
        vTint=tint; vGlow=glow; vN=normalize(normalMatrix*normal);
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform vec3 shade; varying vec3 vTint, vN; varying float vGlow;
      void main(){
        #include <clipping_planes_fragment>
        float l=dot(normalize(vN),normalize(vec3(-.45,.55,.7)));
        vec3 lit=mix(vTint*shade,vTint*1.06,smoothstep(-.35,.72,l));
        gl_FragColor=vec4(mix(lit,vTint,vGlow),1.);
        #include <colorspace_fragment>
      }`,
  });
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
  const body = raw.body.map(rings), land = raw.land.map(rings);
  const inside = (ring, x, y) => {
    let odd = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
    }
    return odd;
  };
  return {
    id: raw.id, name: raw.name, lat, lon, centre: c, body, land, lift,
    share: raw.share,
    contains(p) {
      const [x, y] = flatten(p);
      return body.some(poly => inside(poly[0], x, y) && !poly.slice(1).some(h => inside(h, x, y)));
    },
  };
}

/** One mesh per plate: sea floor, side walls and raised land, coloured by vertex. */
export function plateGeometry(plate, colours) {
  const pos = [], nor = [], col = [], hot = [], idx = [];
  const put = (p, r, normal, c, glow = 0) => {
    pos.push(p[0] * r, p[1] * r, p[2] * r);
    nor.push(...normal);
    col.push(c.r, c.g, c.b);
    hot.push(glow);
    return pos.length / 3 - 1;
  };
  const slab = (polys, bottom, top, topColour, wall) => {
    for (const poly of polys) {
      const loops = poly.map((r, i) => (area(r) > 0 === (i === 0) ? r : [...r].reverse())).map(densify);
      const flat = loops.flat();
      const v2 = loops.map(l => l.map(p => new THREE.Vector2(...p)));
      const faces = THREE.ShapeUtils.triangulateShape(v2[0], v2.slice(1)).filter(f => new Set(f).size === 3);
      const pts = [...flat];
      const tris = refine(pts, faces);
      const ids = pts.map(p => { const v = plate.lift(p); return put(v, top, v, topColour(v)); });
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
          const q = [put(a, bottom, w, wall[0], wall[2]), put(b, bottom, w, wall[0], wall[2]), put(b, top, w, wall[1], wall[2]), put(a, top, w, wall[1], wall[2])];
          idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
        });
      }
    }
  };
  slab(plate.body, PLATE_BASE, 1, () => colours.sea, colours.seaWall);
  slab(plate.land, 1, LAND_TOP, v => {
    const cold = Math.min(1, Math.max(0, (Math.abs(v[1]) - 0.9) / 0.06));
    return colours.land.clone().lerp(colours.ice, cold);
  }, colours.landWall);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('glow', new THREE.Float32BufferAttribute(hot, 1));
  g.setIndex(idx);
  return g;
}
