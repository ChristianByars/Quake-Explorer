// Which quakes are shown, in what order, which places a search offers, and where the globe should face. No page code, no three.js.
// Tested in tests/results.test.js. The list, the dots and the time bar's marks are all drawn from one answer of `results`, so they
// always agree, and a place's number in `options` is the length of the list it leads to.
import { D, DEEP, RE, SHALLOW, angle, dir, distance, dot, outlineDistance, readOutline, toLatLon } from './geo.js';

const DAY = 864e5;
export const NEAR = 500; // km: how far from a city its quakes are looked for
export const BORDER = 200; // km: how far from a country's outline its quakes are looked for
const FAR = 1000; // km: a quake this far from a country isn't in it, whatever its name says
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

/* ---------- names ---------- */
/** Lower case, no accents, and one space between words whatever stood there. */
const plain = s => s.normalize('NFD').replace(/[\p{M}.'\u2018\u2019\u02bb]/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** USGS shortens these at the end of a name. */
const SHORT = [[/, CA$/, ', California'], [/, MX$/, ', Mexico']];
/** A quake's name with its end spelled out. */
const full = q => SHORT.reduce((name, [end, long]) => name.replace(end, long), q.place);

/** Other ways a country is written, by USGS and elsewhere. */
const SPELT = {
  'Cabo Verde': ['Cape Verde'], Congo: ['Republic of the Congo'], Curaçao: ['Curacao'], Czechia: ['Czech Republic'],
  "Côte d'Ivoire": ['Ivory Coast'], 'DR Congo': ['Democratic Republic of the Congo'], eSwatini: ['Swaziland'], 'Faeroe Islands': ['Faroe Islands'],
  'Falkland Islands / Malvinas': ['Falkland Islands'], Fiji: ['Fiji Islands'], Macao: ['Macau'], Micronesia: ['Federated States of Micronesia'],
  Myanmar: ['Burma (Myanmar)', 'Burma'], 'North Macedonia': ['Macedonia'], Palestine: ['Palestinian Territory'], Philippines: ['Philippine Islands'], 'Timor-Leste': ['East Timor'],
  'Saint Helena': ['St. Helena'], 'Saint Kitts and Nevis': ['St. Kitts and Nevis'], 'Saint Lucia': ['St. Lucia'], 'Saint Pierre and Miquelon': ['St. Pierre and Miquelon'],
  'Saint Vincent and the Grenadines': ['St. Vincent and the Grenadines'], 'St-Barthélemy': ['Saint Barthélemy'], 'St-Martin': ['Saint Martin'],
  Turkey: ['Türkiye'], 'United States Virgin Islands': ['U.S. Virgin Islands'], 'Wallis and Futuna Islands': ['Wallis and Futuna'],
};
/** What people type for a country. No quake is named this way. */
const TYPED = { 'United States': ['USA', 'US', 'America', 'United States of America'], 'United Kingdom': ['UK', 'Britain', 'Great Britain'], 'United Arab Emirates': ['UAE'] };

const SIDE = '(?:north|south|east|west|northeast|northwest|southeast|southwest)';
/** Words around a region's name that are not part of it: "Japan region", "northern Peru", "off the east coast of Honshu", "offshore Guatemala". */
const AROUND = [/ region$/i, /^offshore /i, new RegExp(`^(?:(?:near|off) )?(?:the )?(?:${SIDE}(?:ern)? )?coast of (?:the )?`, 'i'), new RegExp(`^(?:${SIDE}ern|central) `, 'i')];
/** And words that place a quake beside a country, or on a part of it: "south of the Fiji Islands", "South Island of New Zealand". */
const BESIDE = new RegExp(`^(?:${SIDE}|off|(?:north|south) island) of (?:the )?`, 'i');

/** The region at the end of a quake's name, and the country it is named after, if `countries` has it: a map from plain names. */
function regionOf(q, countries) {
  let name = full(q).split(', ').at(-1).trim();
  for (;;) {
    const country = countries.get(plain(name)) || countries.get(plain(name.replace(BESIDE, '')));
    const less = AROUND.reduce((n, words) => n.replace(words, ''), name);
    if (country || less === name) return { country, name: name[0].toUpperCase() + name.slice(1) };
    name = less;
  }
}

/* ---------- which quakes belong to a place ---------- */
const shapes = new WeakMap(); // rings, as in data/outlines.json: the same, ready to measure to
function shapeOf(rings) {
  if (!shapes.has(rings)) shapes.set(rings, readOutline(rings));
  return shapes.get(rings);
}
/** Whether a quake is named after a city: "5 km N of San Pedro, Argentina" is after San Pedro, and "San Pedro de Atacama" is not. */
const calls = (q, city) => full(q).replace(/^\d+ km [NSEW]+ of /, '').split(', ').some(part => plain(part) === plain(city));
const add = (map, key, q) => (map.has(key) ? map.get(key).push(q) : map.set(key, [q]));

const kept = new WeakMap(); // quakes: how they are named, which country each is in by its name, and which belong to a country. Kept until the quakes change.
function sortOut(quakes, places, outlines) {
  const old = kept.get(quakes);
  if (old?.places === places && old.outlines === outlines) return old;
  const countries = new Map(), named = new Map(), areas = new Map(), home = new Map();
  for (const p of places) if (p.country) for (const name of [p.name, ...(SPELT[p.name] || [])]) countries.set(plain(name), p.name);
  for (const q of quakes) {
    const { country, name } = regionOf(q, countries), rings = outlines?.[country];
    if (country && !(rings && outlineDistance(shapeOf(rings), q.lat, q.lon, FAR) > FAR)) {
      add(named, country, q);
      if (rings) home.set(q, country);
    }
    else add(areas, plain(name), { name, q });
  }
  const now = { places, outlines, named, areas, home, whole: new Map() };
  kept.set(quakes, now);
  return now;
}

/** A place's quakes, before any filter, and what they were found `by`: 'outline', 'name' or 'distance'. */
function quakesOf(pick, quakes, places, outlines) {
  const { named, areas, home, whole } = sortOut(quakes, places, outlines);
  if (pick.kind === 'area') return { by: 'name', quakes: (areas.get(plain(pick.name)) || []).map(x => x.q) };
  if (pick.kind === 'city') {
    const near = quakes.filter(q => Math.abs(pick.lat - q.lat) * D * RE <= NEAR && distance(pick.lat, pick.lon, q.lat, q.lon) <= NEAR), called = near.filter(q => calls(q, pick.name) && (!pick.where || !home.has(q) || home.get(q) === pick.where));
    return called.length ? { by: 'name', quakes: called } : { by: 'distance', quakes: near };
  }
  const called = named.get(pick.name) || [], rings = outlines?.[pick.name];
  if (!rings) return { by: 'name', quakes: called };
  if (!whole.has(pick.name)) {
    const on = new Set(called), shape = shapeOf(rings);
    whole.set(pick.name, quakes.filter(q => on.has(q) || outlineDistance(shape, q.lat, q.lon, BORDER) <= BORDER));
  }
  return { by: 'outline', quakes: whole.get(pick.name) };
}

/* ---------- filters and the time bar ---------- */
function sieve({ filters = ALL, end = null, at = 1 }) {
  const [from, to] = DEPTHS[filters.depth], stretch = filters.days * DAY;
  /** Where a quake is on the time bar. */
  const when = q => (end == null ? 1 : 1 - (end - q.time) / stretch);
  return {
    passes: q => q.mag >= filters.mag && q.depth >= from && q.depth < to && (!filters.felt || q.felt > 0) && when(q) >= 0,
    struck: q => end == null || when(q) <= at,
  };
}

/** The view that holds all these places: its middle, and the km of ground across it. Null when they don't fit in one. */
function around(spots) {
  if (!spots.length) return null;
  const all = spots.map(s => dir(s.lat, s.lon));
  const furthest = from => all.reduce((a, b) => (dot(from, b) < dot(from, a) ? b : a));
  // Steps towards whichever place is furthest, each shorter than the last, end up in the middle of them all.
  let mid = all[0];
  for (let i = 1; i <= 200; i++) {
    const far = furthest(mid), next = mid.map((v, k) => v + (far[k] - v) / (i + 1)), len = Math.hypot(...next);
    if (len < 1e-6) return null; // opposite sides of the Earth
    mid = next.map(v => v / len);
  }
  const reach = angle(mid, furthest(mid));
  if (reach > WIDEST * D) return null;
  const [lat, lon] = toLatLon(mid);
  return { lat, lon, km: Math.max(CITY, 2.5 * RE * Math.sin(reach)) }; // a quarter more than they span
}

/**
 * `places` are countries and cities, the bigger ones first. `outlines` is data/outlines.json, or null until it is there.
 * `pick` is one of the `options`, or null. `end` is the end of the time bar, in ms, and `at` its handle, from 0 to 1. Leave
 * `end` out when there is no time bar.
 *
 * Gives:
 * - `list`: the quakes to show, in order
 * - `marks`: those, and the ones that come after the handle
 * - `total`: how many there are to choose from
 * - `picked`: the `count` of the picked place's quakes, before any filter, and what they were found `by`: 'outline', 'name' or 'distance'
 * - `face`: where the globe should turn for the picked place, as {lat, lon, km}, or null to stay put
 */
export function results({ quakes, places = [], outlines = null, pick = null, sort = 'newest', ...rest }) {
  const mine = pick && quakesOf(pick, quakes, places, outlines), { passes, struck } = sieve(rest);
  const marks = (mine ? mine.quakes : quakes).filter(passes).sort(ORDER[sort]), list = marks.filter(struck);
  return { list, marks, total: quakes.length, picked: mine && quakes.length ? { count: mine.quakes.length, by: mine.by } : null, face: pick ? around(list) : null };
}

/* ---------- places to pick ---------- */
const MOST = 8; // options, at most

/** How well a place fits the text: 0 for its whole name, 1 when it starts that way, 2 when a later word does, 3 not at all. */
const fit = (keys, text) => Math.min(...keys.map(key => (key === text ? 0 : key.startsWith(text) ? 1 : key.includes(' ' + text) ? 2 : 3)));
const keysOf = p => (p.keys ??= [p.name, ...((p.country && [...(TYPED[p.name] || []), ...(SPELT[p.name] || [])]) || [])].map(plain));

/**
 * The `places` someone may mean by `text`, the best match first, and the `total` of matches, as only the first few are given. Each is
 * {kind, name, where, lat, lon, count}: `kind` is 'country', 'city' or 'area', `where` is a city's country, and `count` is how many
 * quakes picking it shows, or null while that can't be known. The rest is as for `results`.
 */
export function options({ quakes, places = [], outlines = null, text, ...rest }) {
  const said = plain(text);
  if (!said) return { places: [], total: 0 };
  const { passes, struck } = sieve(rest), found = [];
  const offer = (place, keys) => {
    const fits = fit(keys, said);
    if (fits > 2) return;
    const known = quakes.length && (place.kind !== 'country' || outlines?.[place.name]);
    found.push({ fits, place: { ...place, count: known ? quakesOf(place, quakes, places, outlines).quakes.filter(q => passes(q) && struck(q)).length : null } });
  };
  // The bigger places come first, and sorting keeps that order among equals.
  for (const p of places) if (p.country) offer({ kind: 'country', name: p.name }, keysOf(p));
  for (const [key, [{ name }]] of sortOut(quakes, places, outlines).areas) offer({ kind: 'area', name }, [key]);
  for (const p of places) if (!p.country) offer({ kind: 'city', name: p.name, where: p.where, lat: p.lat, lon: p.lon }, keysOf(p));
  const size = ({ place }) => place.count ?? Infinity; // a country whose outline isn't there yet is likelier than a city
  const best = (a, b) => a.fits - b.fits || (size(a) === size(b) ? 0 : size(b) - size(a));
  // Many small cities have quakes near them, and would push China out of "chi". So among equal matches, countries and areas with quakes get a seat first.
  const waits = x => x.place.kind === 'city' || !size(x);
  const seated = [...found].sort((a, b) => a.fits - b.fits || waits(a) - waits(b) || best(a, b)).slice(0, MOST);
  return { places: found.sort(best).filter(x => seated.includes(x)).map(x => x.place), total: found.length };
}
