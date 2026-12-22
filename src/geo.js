// Pure maths: no page, no three.js. Tested in tests/geo.test.js, and the outlines of countries in tests/results.test.js.
export const D = Math.PI / 180;
export const RE = 6371; // km

/** Unit vector for a place. Longitude 0 on the equator points at +z, north at +y. */
export function dir(lat, lon, r = 1) {
  const c = Math.cos(lat * D);
  return [r * c * Math.sin(lon * D), r * Math.sin(lat * D), r * c * Math.cos(lon * D)];
}

export function toLatLon([x, y, z]) {
  return [Math.atan2(y, Math.hypot(x, z)) / D, Math.atan2(x, z) / D];
}

export const wrap = lon => ((((lon + 180) % 360) + 360) % 360) - 180;

/** Great-circle distance in km. */
export function distance(lat1, lon1, lat2, lon2) {
  const s =
    Math.sin(((lat2 - lat1) * D) / 2) ** 2 +
    Math.cos(lat1 * D) * Math.cos(lat2 * D) * Math.sin(((lon2 - lon1) * D) / 2) ** 2;
  return 2 * RE * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Distance in km from a place to one straight piece of a line. Good for pieces under ~1000 km. */
export function segmentDistance(lat, lon, lat1, lon1, lat2, lon2) {
  const k = Math.cos(lat * D);
  const ax = wrap(lon1 - lon) * k, ay = lat1 - lat;
  const bx = ax + wrap(lon2 - lon1) * k, by = lat2 - lat;
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
  const f = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return distance(lat, lon, lat1 + (lat2 - lat1) * f, lon1 + wrap(lon2 - lon1) * f);
}

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Between two unit vectors, in radians. */
export const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

/**
 * Makes a country's rings ready for `outlineDistance`. Each ring is [lon, lat, ...], every number the step from the one before in
 * hundredths of a degree, as in data/outlines.json. Sides are cut into pieces of a degree at most, so that straight lines between
 * the cuts stay as good as straight on the map, also along a parallel and near the poles.
 */
export function readOutline(rings) {
  return rings.map(steps => {
    const flat = [], cuts = [];
    for (let i = 0, lon = 0, lat = 0; i < steps.length; i += 2) flat.push([(lon += steps[i]) / 100, (lat += steps[i + 1]) / 100]);
    flat.forEach(([lon, lat], i) => {
      const [lon2, lat2] = flat[(i + 1) % flat.length], n = Math.max(1, Math.ceil(Math.max(Math.abs(lon2 - lon), Math.abs(lat2 - lat))));
      for (let k = 0; k < n; k++) cuts.push(dir(lat + ((lat2 - lat) * k) / n, lon + ((lon2 - lon) * k) / n));
    });
    const sum = cuts.reduce((a, b) => a.map((v, k) => v + b[k])), len = Math.hypot(...sum), mid = sum.map(v => v / len);
    return { flat, cuts, mid, reach: cuts.reduce((far, c) => Math.max(far, angle(mid, c)), 0) };
  });
}

/** Whether a place is inside a ring, on the flat map. No ring crosses the date line there: Natural Earth cuts countries in two at it. */
function inRing(flat, lat, lon) {
  let inside = false;
  for (let i = 0, j = flat.length - 1; i < flat.length; j = i++) {
    const [x1, y1] = flat[i], [x2, y2] = flat[j];
    if (y1 > lat !== y2 > lat && lon < x1 + ((x2 - x1) * (lat - y1)) / (y2 - y1)) inside = !inside;
  }
  return inside;
}

/** Distance in km from a place to a country, from `readOutline`: 0 inside it, and Infinity when it is more than `most`. */
export function outlineDistance(outline, lat, lon, most = Infinity) {
  const p = dir(lat, lon);
  let best = most / RE, found = false, inside = false;
  for (const { flat, cuts, mid, reach } of outline) {
    const off = angle(mid, p) - reach;
    if (off > best) continue;
    if (off <= 0 && inRing(flat, lat, lon)) inside = !inside; // a hole is a ring too
    let near = Infinity, at = null;
    for (let i = 0; i < cuts.length; i++) {
      const a = cuts[i], b = cuts[(i + 1) % cuts.length];
      const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], len = x * x + y * y + z * z;
      const f = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y + (p[2] - a[2]) * z) / len)) : 0;
      const dx = a[0] + x * f - p[0], dy = a[1] + y * f - p[1], dz = a[2] + z * f - p[2], gap = dx * dx + dy * dy + dz * dz;
      if (gap < near) { near = gap; at = [p[0] + dx, p[1] + dy, p[2] + dz]; }
    }
    const len = Math.hypot(...at), turn = angle(at.map(v => v / len), p);
    if (turn <= best) { best = turn; found = true; }
  }
  return inside ? 0 : found ? best * RE : Infinity;
}

/** Nearest plate edge. `edges` rows are [isSubduction, "AF-AN", [lon, lat, lon, lat, ...]], and only the last two are read. */
export function nearestEdge(edges, lat, lon) {
  let best = { km: Infinity, pair: [] };
  for (const [, name, c] of edges) {
    for (let i = 0; i + 3 < c.length; i += 2) {
      const gap = Math.min(Math.abs(c[i + 1] - lat), Math.abs(c[i + 3] - lat));
      if (gap * 111 > best.km + 400) continue;
      const km = segmentDistance(lat, lon, c[i + 1], c[i], c[i + 3], c[i + 2]);
      if (km < best.km) best = { km, pair: name.match(/[A-Z]{2}/g) || [] };
    }
  }
  return best;
}

/** The two plates of the nearest line, or null when it is more than `slop` pixels away. `pxPerKm` is the zoom. */
export function lineAt(edges, lat, lon, pxPerKm, slop) {
  const { km, pair } = nearestEdge(edges, lat, lon);
  return km * pxPerKm <= slop ? pair : null;
}

/** Quakes are called shallow down to here, in km. */
export const SHALLOW = 70;
/** And deep from here, in km. */
export const DEEP = 300;

/**
 * How the card places a quake `km` from the nearest plate line. Up to 25 km it is on the edge of both plates, because the
 * outlines have small gaps between them. A deep one is under a plate: it may have broken inside another, sinking below it.
 */
export const placing = (km, depth) => ({ edge: km < 25, under: depth >= SHALLOW });

/** Energy of a quake in tons of TNT (Gutenberg and Richter). */
export const energyTons = M => 10 ** (1.5 * M + 4.8) / 4.184e9;
export const HIROSHIMA_TONS = 15000;

/** USGS magnitude classes. */
export function sizeWord(M) {
  return M >= 8 ? 'Great' : M >= 7 ? 'Major' : M >= 6 ? 'Strong' : M >= 5 ? 'Moderate' : M >= 4 ? 'Light' : 'Minor';
}

/** The colour step of a quake's dot, from 'm3' (under 4) to 'm7' (7 and up), going by the magnitude as the page prints it. */
export const magStep = M => 'm' + Math.max(3, Math.min(7, Math.floor(+M.toFixed(1))));

export function big(n) {
  const two = x => String(+x.toPrecision(2));
  if (n >= 1e9) return two(n / 1e9) + ' billion';
  if (n >= 1e6) return two(n / 1e6) + ' million';
  if (n >= 100) return (+n.toPrecision(2)).toLocaleString('en-US');
  return n >= 1 ? two(n) : n.toFixed(2);
}

export function ago(t, now) {
  const h = (now - t) / 36e5;
  const say = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (h < 1) return say(Math.max(1, Math.round(h * 60)), 'minute');
  return h < 36 ? say(Math.round(h), 'hour') : say(Math.round(h / 24), 'day');
}

/** "650 km (400 miles)", rounded to what the number can support. */
export function span(km) {
  const r = n => (n >= 100 ? Math.round(n / 10) * 10 : n >= 10 ? Math.round(n) : Math.max(1, Math.round(n)));
  return `${r(km).toLocaleString('en-US')} km (${r(km * 0.6214).toLocaleString('en-US')} miles)`;
}

/** Half the width of a quake's dot, in pixels before zooming: from 3 at M2.5 up to 12 at M9.5, and held there outside that. */
export const dotSize = M => 3 + (9 * (Math.max(2.5, Math.min(9.5, M)) - 2.5)) / 7;

/**
 * The dots a press lands on, the easiest one to hit first. `dots` are [{x, y, r}] in screen pixels. A press up to `slop` pixels
 * outside a dot still counts, and is then taken as a press on its middle. The others have to be right under it, seen or not.
 */
export function touched(dots, x, y, slop) {
  const gap = (d, at) => Math.hypot(d.x - at.x, d.y - at.y);
  const press = { x, y };
  // Inside a dot beats near a dot; a small dot on top of a big one wins.
  const score = d => { const g = gap(d, press); return g <= d.r ? d.r * 0.5 + g * 0.2 : 40 + g - d.r; };
  const [first] = dots.filter(d => gap(d, press) <= d.r + slop).sort((a, b) => score(a) - score(b));
  if (!first) return [];
  const at = gap(first, press) <= first.r ? press : first;
  return [first, ...dots.filter(d => d !== first && gap(d, at) <= d.r)];
}

/** How tall a quake's mark is in the time bar, up to 1. Steeper than the dots, so the strongest quakes stand out, and full height from about M8. */
const markHeight = M => Math.min(1, (2.7 * 1.58 ** (M - 2.5)) / 34);

/**
 * The time bar's marks, one per quake in that stretch. `at` is when it struck, from 0 at the start
 * to 1 at the end; `tall` is its height, up to 1.
 */
export const weekMarks = (quakes, start, end) => quakes
  .filter(q => q.time >= start && q.time <= end)
  .map(q => ({ at: (q.time - start) / (end - start), tall: markHeight(q.mag) }));
