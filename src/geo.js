// Pure maths: no page, no three.js. Tested in tests/geo.test.js.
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

/** Distance in km to a fault trace given as [[lat, lon], ...]. */
export function traceDistance(lat, lon, trace) {
  let best = Infinity;
  for (let i = 0; i + 1 < trace.length; i++)
    best = Math.min(best, segmentDistance(lat, lon, ...trace[i], ...trace[i + 1]));
  return best;
}

/** Nearest plate edge. `edges` rows are [isSubduction, "AF-AN", [lon, lat, lon, lat, ...]]. */
export function nearestEdge(edges, lat, lon) {
  let best = { km: Infinity, subduction: false, pair: [] };
  for (const [subduction, name, c] of edges) {
    for (let i = 0; i + 3 < c.length; i += 2) {
      const gap = Math.min(Math.abs(c[i + 1] - lat), Math.abs(c[i + 3] - lat));
      if (gap * 111 > best.km + 400) continue;
      const km = segmentDistance(lat, lon, c[i + 1], c[i], c[i + 3], c[i + 2]);
      if (km < best.km) best = { km, subduction: !!subduction, pair: name.match(/[A-Z]{2}/g) || [] };
    }
  }
  return best;
}

/** Energy of a quake in tons of TNT (Gutenberg and Richter). */
export const energyTons = M => 10 ** (1.5 * M + 4.8) / 4.184e9;
export const HIROSHIMA_TONS = 15000;

/** Mercalli intensity from magnitude, distance and depth (Bakun and Wentworth 1997). */
export function intensity(M, km, depth) {
  return Math.min(10, 3.67 + 1.17 * M - 3.19 * Math.log10(Math.max(1, Math.hypot(km, depth))));
}

/** How far away people would just notice it (intensity 3), in km. */
export function feltRadius(M, depth) {
  const r = 10 ** ((3.67 + 1.17 * M - 3) / 3.19);
  return r > depth ? Math.sqrt(r * r - depth * depth) : 0;
}

/** USGS magnitude classes. */
export function sizeWord(M) {
  return M >= 8 ? 'Great' : M >= 7 ? 'Major' : M >= 6 ? 'Strong' : M >= 5 ? 'Moderate' : M >= 4 ? 'Light' : 'Minor';
}

export const depthBand = km => (km < 70 ? 'shallow' : km < 300 ? 'middle' : 'deep');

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

/** Where you end up going `km` from a place on a starting bearing, keeping straight ahead (a great circle). */
export function ahead(lat, lon, bearing, km) {
  const a = lat * D, b = bearing * D, d = km / RE;
  const to = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(b));
  return [to / D, wrap(lon + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(a), Math.cos(d) - Math.sin(a) * Math.sin(to)) / D)];
}
