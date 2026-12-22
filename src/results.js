// Which quakes are shown, in what order, and where the globe should face. No page code, no three.js. Tested in tests/results.test.js.
// The list, the dots and the time bar's marks are all drawn from one answer of `results`, so they always agree.
import { D, DEEP, RE, SHALLOW, dir, distance, toLatLon } from './geo.js';

const DAY = 864e5;
export const NEAR = 500; // km: how far from a place its quakes are looked for
export const CITY = 2200; // km of ground across the view, when it shows a city
const WIDEST = 60; // degrees from the middle of the view to the furthest quake. Beyond that, dots are squashed against the rim.

/** Every filter off. */
export const ALL = { mag: 0, depth: 'all', days: 7, felt: false };
/** How many filters are on. */
export const filtersOn = filters => Object.keys(ALL).filter(k => filters[k] !== ALL[k]).length;

/** Each depth goes from its first number up to its second, in km. */
const DEPTHS = { all: [0, Infinity], shallow: [0, SHALLOW], middle: [SHALLOW, DEEP], deep: [DEEP, Infinity] };
const newest = (a, b) => b.time - a.time;
const ORDER = { newest, strongest: (a, b) => b.mag - a.mag || newest(a, b), deepest: (a, b) => b.depth - a.depth || newest(a, b) };

/** Lower case, no accents, and one space between words whatever stood there. */
const plain = s => s.normalize('NFD').replace(/[\p{M}.'\u2018\u2019\u02bb]/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Whether a word in `key` starts with `text`. */
const says = (key, text) => key.startsWith(text) || key.includes(' ' + text);

/** USGS shortens these at the end of a name. */
const SHORT = [[/, CA$/, ', California'], [/, MX$/, ', Mexico']];
/** A quake's name as it is searched. A shortened one is there twice, both ways. */
const keys = q => (q.keys ??= [q.place, ...SHORT.filter(([end]) => end.test(q.place)).map(([end, full]) => q.place.replace(end, full))].map(plain));

/** The place someone most likely means. `places` has the bigger ones first. */
function bestPlace(places, text) {
  let start = null, later = null;
  for (const p of places) {
    const key = (p.key ??= plain(p.name));
    if (key === text) return p;
    if (key.startsWith(text)) start ??= p;
    else if (!start && says(key, text)) later ??= p;
  }
  return start || later;
}

/** The view that holds all these places: its middle, and the km of ground across it. Null when they don't fit in one. */
function around(spots) {
  if (!spots.length) return null;
  const all = spots.map(s => dir(s.lat, s.lon)), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const furthest = from => all.reduce((a, b) => (dot(from, b) < dot(from, a) ? b : a));
  // Steps towards whichever place is furthest, each shorter than the last, end up in the middle of them all.
  let mid = all[0];
  for (let i = 1; i <= 200; i++) {
    const far = furthest(mid), next = mid.map((v, k) => v + (far[k] - v) / (i + 1)), len = Math.hypot(...next);
    if (len < 1e-6) return null; // opposite sides of the Earth
    mid = next.map(v => v / len);
  }
  const reach = Math.acos(Math.min(1, dot(mid, furthest(mid))));
  if (reach > WIDEST * D) return null;
  const [lat, lon] = toLatLon(mid);
  return { lat, lon, km: Math.max(CITY, 2.5 * RE * Math.sin(reach)) }; // a quarter more than they span
}

/**
 * `places` are cities and countries, the bigger ones first. `end` is the end of the time bar, in ms, and `at` its handle,
 * from 0 to 1. Leave `end` out when there is no time bar.
 *
 * Gives:
 * - `list`: the quakes to show, in order
 * - `marks`: those, and the ones that come after the handle
 * - `total`: how many there are to choose from
 * - `near`: when no quake has the text in its name, the place it was taken for and the `count` of quakes near it, before any filter
 * - `face`: where the globe should turn for this text, as {lat, lon, km}, or null to stay put
 */
export function results({ quakes, places = [], text = '', filters = ALL, sort = 'newest', end = null, at = 1 }) {
  const said = plain(text);
  let named = quakes, near = null;
  if (said) {
    named = quakes.filter(q => keys(q).some(key => says(key, said)));
    const place = named.length || !quakes.length ? null : bestPlace(places, said);
    if (place) {
      named = quakes.filter(q => distance(place.lat, place.lon, q.lat, q.lon) <= NEAR);
      near = { place, count: named.length };
    }
  }
  const [from, to] = DEPTHS[filters.depth], stretch = filters.days * DAY;
  /** Where a quake is on the time bar. */
  const when = q => (end == null ? 1 : 1 - (end - q.time) / stretch);
  const marks = named.filter(q => q.mag >= filters.mag && q.depth >= from && q.depth < to && (!filters.felt || q.felt > 0) && when(q) >= 0).sort(ORDER[sort]);
  const list = marks.filter(q => end == null || when(q) <= at);
  return { list, marks, total: quakes.length, near, face: said ? around(near ? [near.place, ...list] : list) : null };
}
