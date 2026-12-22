import * as G from './geo.js';
import { $, el, mag, row } from './dom.js';
import { createGlobe } from './globe.js';
import { createLabels } from './labels.js';
import { createOpening } from './opening.js';
import { createTimeline } from './timeline.js';
import { createSearch } from './search.js';
import { ALL, BORDER, CITY, NEAR, filtersOn, options, results } from './results.js';
import { FAMOUS, PLATE } from './events.js';

const FEED = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson';
const DAY = 864e5;
const app = $('app'), cardBox = $('card'), browse = $('browse');
const phone = matchMedia('(max-width: 860px), (max-height: 480px)'), calm = matchMedia('(prefers-reduced-motion: reduce)');

const get = f => fetch('data/' + f).then(r => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); });
const [plates, borders, edges, countries] = await Promise.all(['plates.json', 'borders.json', 'boundaries.json', 'countries.json'].map(get)).catch(e => {
  $('fail').hidden = false;
  $('fail').textContent = 'The map files did not load. Check your connection, then reload the page.';
  throw e;
});

let globe;
try { globe = createGlobe($('globe'), { plates, borders, edges, phone: phone.matches }); } catch (e) {
  $('fail').hidden = false;
  $('fail').textContent = 'This browser could not start 3D graphics. Turn on hardware acceleration or try another browser.';
  throw e;
}
// Phones, and devices that can't take a picture that wide, get half-size copies.
const small = phone.matches || globe.maxTexture < 5400 ? '-small' : '';
const opening = createOpening({ still: () => calm.matches });
globe.dress({ photo: `data/earth${small}.jpg`, slopes: `data/slopes${small}.jpg` }).then(() => opening.tell('images'));
const labels = createLabels($('labels'), globe, { countries });
const time = createTimeline($('time'));
document.fonts.addEventListener('loadingdone', () => { labels.retype(); time.lay(); });

/**
 * `start` and `end` are the ends of the time bar, and `at` is its handle, from 0 to 1. `felt`: the quakes came with felt reports. `pick` is
 * the place picked in the search, and `early` means it was picked before all of its quakes could be found.
 */
const S = {
  mode: 'week', quakes: [], start: 0, end: 0, live: false, felt: false,
  pick: null, early: false, filters: { ...ALL }, sort: 'newest',
  sel: null, at: 1, playing: false, unfolded: false,
};
const M = (x, d = 1) => 'M' + x.toFixed(d);
const plateName = code => (PLATE[code] || plates.find(p => p.id === code)?.name || code) + ' plate';
const when = t => new Date(t).toLocaleString([], { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/* ================= details, which take the list's place in the panel ================= */
/** The details that are open, and before them the ones Back returns to. Empty while the list shows. */
const trail = [];
/** Where the list was when it made room: the rows in view, and what had the focus. */
let listWas = null;
const backBar = el('div.back', null, el('button', { type: 'button', onclick: () => back() }, svg('M20 12H5M11 5.5L4.5 12l6.5 6.5'), 'Back'));

/**
 * Opens details: {kids, item, at, pin}. `item` is ringed, `at` says where and how wide, and `pin` is a name to put on the globe.
 * `step` means they were opened from the details that show now, and Back returns there. Otherwise it goes to the list.
 */
function open(view, step) {
  search.leave();
  const active = document.activeElement, inside = cardBox.contains(active), now = trail.at(-1);
  if (!now) listWas = { spot: spot(), focus: active };
  else if (!inside) listWas.focus = active;
  if (now && step) Object.assign(now, { scroll: cardBox.scrollTop, focus: active });
  else trail.length = 0;
  trail.push(view);
  draw(view);
  // The focus comes along when what had it is gone.
  if (inside || (active !== document.body && !active.offsetParent)) cardBox.focus({ preventScroll: true });
}
function draw(view) {
  cardBox.replaceChildren(backBar, ...view.kids.flat().filter(Boolean));
  cardBox.hidden = false;
  app.dataset.card = true;
  cardBox.scrollTop = view.scroll || 0;
  select(view.item, view.at);
  pinNames();
}
/** One step back. The globe stays where it is. */
function back() {
  if (trail.length < 2) return toList();
  const inside = cardBox.contains(document.activeElement);
  trail.pop();
  const view = trail.at(-1);
  draw(view);
  if (inside) (view.focus?.isConnected ? view.focus : cardBox).focus({ preventScroll: true });
}
function toList() {
  if (!trail.length) return;
  const inside = cardBox.contains(document.activeElement), last = trail[0].item;
  trail.length = 0;
  cardBox.hidden = true;
  delete app.dataset.card;
  select(null);
  pinNames();
  putBack(listWas.spot);
  if (!inside) return;
  const row = rows.get(last?.id);
  ([listWas.focus, row?.firstChild].find(n => n?.offsetParent) || browse).focus({ preventScroll: true });
}
function svg(d) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  n.setAttribute('viewBox', '0 0 24 24');
  n.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', d);
  n.append(p);
  return n;
}
/** On phones the search box lies over the top of the globe. */
const layout = () => globe.setInset({ left: 0, right: 0, top: phone.matches ? 44 : 0, bottom: 0 });

function ruler(km) {
  const y = Math.min(97, (km / 700) * 100);
  return el('div.ruler', { role: 'img', 'aria-label': `${Math.round(km)} km down, on a scale from the surface to 700 km` },
    km < 150 || km > 260 ? el('em', { style: 'top:44px' }, 'Hot, solid rock') : null, el('em', { style: 'top:104px' }, '410 km'), el('em', { style: 'bottom:14px' }, '660 km'),
    el('div.at' + (y > 70 ? '.low' : ''), { style: `top:${y}%` }, el('i'), el('b', null, `${Math.round(km)} km down`)));
}
function depthText(km) {
  if (km < G.SHALLOW) return `Shallow. Quakes this close to the surface shake it hardest. The deepest hole ever drilled is 12 km.`;
  if (km < G.DEEP) return 'At this depth the shaking spreads out before it reaches the surface.';
  return 'Very deep: it broke inside a plate that is sinking into the mantle, so the surface shook gently for a quake this size.';
}
/** Which plate a quake is on. The map can't tell close to a line, so then it names both. */
function whereText(q) {
  const { km, pair } = G.nearestEdge(edges, q.lat, q.lon), { edge, under } = G.placing(km, q.depth);
  const plate = !edge && globe.plateAt(q.lat, q.lon);
  return `${under ? 'Under' : 'On'} the ${plate ? plateName(plate.id) : `edge of the ${pair.map(plateName).join(' and the ')}`}`;
}

function energyText(m) {
  const t = G.energyTons(m), bombs = t / G.HIROSHIMA_TONS;
  return `It let go as much energy as ${G.big(t)} tons of TNT${bombs >= 2 ? `, or ${G.big(bombs)} Hiroshima bombs` : ''}.`;
}

/** Rings a quake or a place on the globe, and marks a quake's row in the list. */
function select(item, at = item && { lat: item.lat, lon: item.lon, r: G.dotSize(item.mag) }) {
  S.sel = item ? { item, ...at } : null;
  $('ping').hidden = !item;
  markRow();
  globe.redraw();
}
const about = q => `${q.famous ? q.date : G.ago(q.time, S.end)}, ${Math.round(q.depth)} km deep`;

function showQuake(q, { step } = {}) {
  hold(null);
  // The bigger the quake, the wider the view.
  globe.flyTo(q.lat, q.lon, Math.max(3200, Math.min(9000, 3200 + (q.mag - 7) * 4000)));
  open({ item: q, kids: [
    mag(q.mag), el('p.title', null, q.place),
    el('p.quiet', null, q.famous ? q.date : `${when(q.time)}, your time`),
    el('p.quiet', null, whereText(q)),
    q.text && el('p', { style: 'margin-top:12px' }, q.text),
    el('h2', null, 'How deep'), ruler(q.depth), el('p', null, depthText(q.depth)),
    el('h2', null, `How strong: ${G.sizeWord(q.mag).toLowerCase()}`), el('p', null, energyText(q.mag)),
    /^https:\/\//.test(q.url || '') && el('p', { style: 'margin-top:20px' }, el('a', { href: q.url, target: '_blank', rel: 'noopener' }, 'Read the USGS report')),
  ] }, step);
}
/** Dots that overlap where someone pressed. Some may be covered, so each one gets a row. */
function showCrowd(quakes) {
  open({ kids: [
    el('p.title', null, `${quakes.length} earthquakes here`),
    el('p', null, 'Their dots overlap. Pick one, or zoom in to spread them out.'),
    el('ul.rows', { style: 'margin-top:12px' }, [...quakes].sort((a, b) => b.mag - a.mag).map(q => row(q.mag, q.place, about(q), () => showQuake(q, { step: true })))),
  ] });
}
/** Where someone is. It counts the whole week, whatever the search and filters say. */
function showPlace(p) {
  if (S.mode !== 'week') setMode('week', { quiet: true });
  hold(null);
  globe.flyTo(p.lat, p.lon, CITY);
  const near = S.quakes.map(q => ({ q, km: G.distance(p.lat, p.lon, q.lat, q.lon) })).filter(x => x.km <= NEAR).sort((a, b) => a.km - b.km);
  const edge = G.nearestEdge(edges, p.lat, p.lon);
  open({ item: p, at: { lat: p.lat, lon: p.lon, r: 9 }, pin: { text: p.name, lat: p.lat, lon: p.lon, under: 14 }, kids: [
    el('p.title', null, p.name),
    el('h2', null, 'Earthquakes nearby this week'),
    el('p', null, near.length ? `${near.length} within ${G.span(NEAR)}.` : `None of 2.5 or more within ${G.span(NEAR)}.`),
    near.length > 0 && el('ul.rows', { style: 'margin-top:8px' }, near.slice(0, 6).map(({ q, km }) => row(q.mag, q.place, `${G.span(km)} away, ${G.ago(q.time, S.end)}`, () => showQuake(q, { step: true })))),
    el('h2', null, 'Nearest plate edge'), el('p', null, `${G.span(edge.km)} away, between the ${edge.pair.map(plateName).join(' and the ')}.`),
  ] });
}

/* ================= dots and their key, the same in both modes ================= */
/** Strongest first, so small dots land on top of big ones. */
const setDots = quakes => globe.quakes.set([...quakes].sort((a, b) => b.mag - a.mag).map(q => ({ lat: q.lat, lon: q.lon, r: G.dotSize(q.mag), tint: G.magStep(q.mag), item: q })));
/** Each colour step: the middle of its magnitudes, and its name. The dots run from 2.5 to 9.5. */
const STEPS = [[3.25, 'Under 4'], [4.5, '4 to 4.9'], [5.5, '5 to 5.9'], [6.5, '6 to 6.9'], [8.25, '7 and up']];
const key = () => el('div.key', { role: 'group', 'aria-label': 'Magnitude' }, STEPS.map(([mid, text]) => el('span', null, el('i', { style: `--dot:${(2 * G.dotSize(mid)).toFixed(1)}px;background:var(--${G.magStep(mid)})` }), text)));

/* ================= what is shown: the list, the dots, the marks and the names all come from `found` ================= */
/** `outlines` stays null until the file is there. */
let places = countries.map(([name, lat, lon]) => ({ name, lat, lon, country: true })), outlines = null;
/** What the search and the list both choose from. */
const known = () => (S.mode === 'week' ? { quakes: S.quakes, places, outlines, filters: S.filters, end: S.end, at: S.at } : { quakes: FAMOUS, places, outlines });
let found = results({ quakes: [] });
/** Draws what the search, the filters, the sort and the time bar leave. `keep` holds the list still for whoever is reading it. */
function update(keep) {
  found = results({ ...known(), pick: S.pick, sort: S.sort });
  sizeQuakes();
  drawPanel(keep);
  pinNames();
  search.refresh();
}
/** The picked place or a filter changed. */
function chosen({ stretch } = {}) {
  if (stretch) { S.playing = false; S.at = 1; weekTime(); }
  update();
  drawMarks();
}
function filter(change) {
  const { days } = S.filters;
  Object.assign(S.filters, change);
  chosen({ stretch: S.filters.days !== days });
}

const cursor = () => S.start + (S.end - S.start) * S.at;
function sizeQuakes() {
  const on = new Set(found.list), now = cursor(), full = S.mode !== 'week' || S.at >= 1;
  globe.quakes.size(q => {
    if (!on.has(q)) return 0;
    const fresh = full ? 0 : Math.max(0, 1 - (now - q.time) / (5 * 36e5));
    return G.dotSize(q.mag) * (1 + 0.4 * fresh * fresh);
  });
}
/** Names pinned on the globe: the place whose details are open, a picked city that no quake is named after, and the famous quakes. */
let pinned = '';
function pinNames() {
  const near = found.picked?.by === 'distance' && S.pick, pins = [trail.at(-1)?.pin, near && { text: near.name, lat: near.lat, lon: near.lon }].filter(Boolean);
  if (S.mode === 'famous') for (const q of found.list) pins.push({ text: q.place.split(',')[0], lat: q.lat, lon: q.lon, under: G.dotSize(q.mag), click: () => showQuake(q) });
  const same = JSON.stringify(pins);
  if (same === pinned) return;
  pinned = same;
  labels.pin(pins);
}

/* ================= the list and its tools. Built once, so a refresh leaves the focus alone ================= */
const choices = [];
function choice(text, change, on) {
  const b = el('button.choice', { type: 'button', onclick: () => filter(change()) }, text);
  choices.push([b, on]);
  return b;
}
const titled = (name, title, ...buttons) => el('div', null, el('h2', { id: 'by-' + name }, title), el('div.choices', { role: 'group', 'aria-labelledby': 'by-' + name }, ...buttons));
const group = (name, title, options) => titled(name, title, ...options.map(([value, text]) => choice(text, () => ({ [name]: value }), () => S.filters[name] === value)));
const UI = {
  lead: el('p.lead', null, 'Ten quakes that changed what we know. Pick one to see what happened.'),
  open: el('button.choice', { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'filters', onclick: () => { S.unfolded = !S.unfolded; drawPanel(); } }),
  sort: el('select.choice', { 'aria-label': 'Sort by', onchange: () => { S.sort = UI.sort.value; update(); } }, [['newest', 'Newest'], ['strongest', 'Strongest'], ['deepest', 'Deepest']].map(([value, text]) => el('option', { value }, text))),
  felt: titled('felt', 'Felt', choice('Only quakes people felt', () => ({ felt: !S.filters.felt }), () => S.filters.felt)),
  count: el('p'),
  clear: el('button.choice', { type: 'button', onclick: clearAll }, 'Clear'),
  place: el('p.note'),
  saved: el('p.note'),
  list: el('ul.rows'),
  none: el('p.note'),
  live: el('p.fine'),
  credits: null,
};
UI.filters = el('div', { id: 'filters', hidden: true },
  group('mag', 'Magnitude', [[0, 'All'], [4.5, '4.5 and up'], [6, '6 and up']]),
  group('depth', 'Depth', [['all', 'All'], ['shallow', `Shallow, under ${G.SHALLOW} km`], ['middle', `Middle, ${G.SHALLOW} to ${G.DEEP} km`], ['deep', `Deep, ${G.DEEP} km and more`]]),
  group('days', 'When', [[7, 'Full week'], [3, 'Past 3 days'], [1, 'Past 24 hours']]),
  UI.felt);

function clearAll() {
  const { days } = S.filters;
  S.filters = { ...ALL };
  search.clear();
  chosen({ stretch: days !== ALL.days });
  (S.mode === 'week' ? UI.open : UI.sort).focus({ preventScroll: true }); // Clear itself is gone
}

/** One row per quake, by its id. A refresh fills them again, and the rows themselves stay. */
const rows = new Map();
function rowOf(q) {
  const old = rows.get(q.id);
  if (old?.item === q) return old;
  const li = row(q.mag, q.place, about(q), () => showQuake((old || li).item));
  if (old) old.firstChild.replaceChildren(...li.firstChild.childNodes);
  else rows.set(q.id, li);
  (old || li).item = q;
  return old || li;
}
function drawRows() {
  const next = found.list.map(rowOf), keep = new Set(next);
  for (const li of [...UI.list.children]) if (!keep.has(li)) li.remove();
  let at = UI.list.firstChild;
  for (const li of next) if (li === at) at = at.nextSibling; else UI.list.insertBefore(li, at);
}
let marked = null; // it may be out of the list for now
function markRow() {
  marked?.removeAttribute('aria-current');
  marked = S.sel && rows.get(S.sel.item.id)?.firstChild;
  marked?.setAttribute('aria-current', 'true');
}
/** The rows in view and how far down each one is, to find the same spot again. */
function spot() {
  const { top, bottom } = browse.getBoundingClientRect(), seen = [];
  if (browse.scrollTop > 0 || browse.matches(':hover') || browse.contains(document.activeElement)) for (const li of UI.list.children) {
    const r = li.getBoundingClientRect();
    if (r.top >= bottom) break;
    if (r.bottom > top) seen.push([li, r.top - top]);
  }
  return { seen, scroll: browse.scrollTop };
}
function putBack({ seen, scroll }) {
  const [li, was] = seen.find(([li]) => li.isConnected) || [];
  if (li) browse.scrollTop += li.getBoundingClientRect().top - browse.getBoundingClientRect().top - was;
  else browse.scrollTop = scroll;
}

let saying = 0;
/** Tells a screen reader, once things have settled. */
function say(text) {
  clearTimeout(saying);
  saying = setTimeout(() => { if ($('said').textContent !== text) $('said').textContent = text; }, 700);
}
/** "the United States", but plain "Canada". */
const the = name => (/^(United|British I|Central|Dominican R|DR|Indian|Bahamas|Comoros|Gambia|Maldives|Netherlands|Philippines|Seychelles)|Islands/.test(name) ? 'the ' : '') + name;
/** Where the quakes of the picked place are. The counts are from before the filters. */
function placeText() {
  if (!found.picked) return '';
  const { count, by } = found.picked, { name } = S.pick, week = S.mode === 'week' ? ' this week' : '';
  if (by === 'outline') return `${count || 'None'} in ${the(name)} or within ${BORDER} km of it${count ? '' : week}.`;
  if (by === 'distance') return `No quakes named ${name}. ${count || 'None'} within ${NEAR} km of it.`;
  return count ? '' : `No quakes named ${name}${week}.`;
}
const fill = (n, text) => { n.hidden = !text; if (n.textContent !== text) n.textContent = text; };
function drawPanel(keep) {
  const was = keep && !trail.length && spot();
  const week = S.mode === 'week', n = found.list.length, on = filtersOn(S.filters);
  UI.lead.hidden = week;
  UI.open.hidden = !week;
  UI.open.textContent = 'Filters' + (on ? ` \u00b7 ${on}` : '');
  UI.open.setAttribute('aria-expanded', String(S.unfolded));
  UI.open.classList.toggle('on', on > 0);
  UI.filters.hidden = !week || !S.unfolded;
  UI.felt.hidden = !S.felt;
  for (const [b, is] of choices) b.setAttribute('aria-pressed', String(is()));
  UI.clear.hidden = !(S.pick || (week && on));
  fill(UI.count, !found.total ? 'Loading this week\u2019s earthquakes.' : n === found.total ? `${n} earthquakes` : `${n} of ${found.total} earthquakes`);
  fill(UI.place, placeText());
  const ends = new Date(S.end);
  fill(UI.saved, week && found.total && !S.live ? `USGS can't be reached right now. This is a saved week ending ${ends.toLocaleDateString([], { month: 'short', day: 'numeric' })}. Trying again every few minutes.` : '');
  fill(UI.none, n || !found.total || found.picked?.count === 0 ? '' : found.marks.length ? 'None had struck yet. Move the time bar on to see more.' : 'No earthquakes match. Press Clear to see them all.');
  fill(UI.live, week && found.total ? `Earthquakes of 2.5 or more in ${S.live ? `the past seven days. Live from USGS, updated ${ends.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'that week'}.` : '');
  UI.credits.hidden = !week;
  drawRows();
  markRow();
  if (was) putBack(was);
  if (!S.playing && !search.open) say([UI.count, UI.place, UI.none].map(p => p.textContent).filter(Boolean).join(' '));
}
const source = (url, text) => el('a', { href: url, target: '_blank', rel: 'noopener' }, text);
// The NASA and NOAA credits are in the words those sources ask for, the same as in the README.
const credits = () => el('details.fine', null, el('summary', null, 'Sources'), el('p', null,
  'Earthquakes: ', source('https://earthquake.usgs.gov/earthquakes/feed/', 'USGS'),
  '. Plates: Peter Bird (2003), mapped by Hugo Ahlenius, Nordpil (', source('https://opendatacommons.org/licenses/by/1-0/', 'ODC-By 1.0'), '), simplified here. Borders and places: ', source('https://www.naturalearthdata.com/', 'Natural Earth'),
  '. Photo of the Earth: Blue Marble: Next Generation, ', source('https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/', 'NASA Earth Observatory'),
  '. Mountains and trenches: NOAA National Centers for Environmental Information. 2022: ETOPO 2022 15 Arc-Second Global Relief Model. NOAA National Centers for Environmental Information. ', source('https://doi.org/10.25921/fd45-gt74', 'DOI: 10.25921/fd45-gt74'),
  '. Accessed December 21, 2026. We acknowledge the use of imagery provided by services from NASA\'s ', source('https://nasa-gibs.github.io/gibs-api-docs/', 'Global Imagery Browse Services (GIBS)'),
  ', part of NASA\'s Earth Science Data and Information System (ESDIS).'));
UI.credits = credits();
$('key').append(key(), credits()); // on phones, both are in the sheet instead
browse.append(UI.lead, el('div.tools', null, UI.open, el('div', null, UI.sort)), UI.filters, key(), el('div.count', null, UI.count, UI.clear), UI.place, UI.none, UI.saved, UI.list, UI.live, UI.credits);

/* ================= the time bar ================= */
const drawMarks = () => { if (S.mode === 'week') time.marks(G.weekMarks(found.marks, S.start, S.end)); };
/** Names along the time bar: the days, or the hours when it covers a single day. */
function ticks() {
  const d = new Date(S.start), list = [], hours = S.filters.days === 1 ? (phone.matches ? 6 : 3) : 24;
  for (;;) {
    d.setHours(d.getHours() + 1, 0, 0, 0);
    if (d.getTime() >= S.end) return list;
    const h = d.getHours();
    if (h % hours) continue;
    list.push({ at: (d.getTime() - S.start) / (S.end - S.start), text: h ? d.toLocaleTimeString([], { hour: 'numeric' }) : d.toLocaleDateString([], phone.matches ? { weekday: 'short' } : { weekday: 'short', day: 'numeric' }) });
  }
}
function weekTime() {
  if (!S.end) return;
  const { days } = S.filters;
  S.start = S.end - days * DAY;
  time.show({
    name: `Time in the past ${days === 1 ? '24 hours' : days === 3 ? '3 days' : 'week'}`, days: ticks(),
    scrub: v => { S.playing = false; setWeek(v); },
    play: () => { S.playing = !S.playing; if (S.playing && S.at >= 1) S.at = 0; time.playing(S.playing); if (S.playing) toList(); },
  });
  setWeek(S.at);
  drawMarks();
}
function setWeek(v) {
  S.at = v;
  time.set(v, v >= 1 ? 'Now' : new Date(cursor()).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' }));
  time.playing(S.playing);
  update(true);
}

/* ================= modes ================= */
const FIRST_VIEW = { famous: [12, -120] };
/** The time bar is only there when there is time to move through. */
function modeTime() {
  const on = S.mode === 'week';
  $('time').hidden = !on;
  app.dataset.time = on;
  if (on) weekTime();
}
function setMode(m, { quiet } = {}) {
  toList();
  select(null);
  hold(null);
  search.leave();
  S.playing = false;
  S.mode = m;
  for (const b of $('modes').children) { const on = b.dataset.mode === m; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
  setDots(m === 'famous' ? FAMOUS : S.quakes);
  update();
  browse.scrollTop = 0;
  modeTime();
  if (!quiet && !S.pick) FIRST_VIEW[m] ? globe.flyTo(...FIRST_VIEW[m], 1e9) : globe.home();
}
for (const b of $('modes').children) b.addEventListener('click', () => { if (S.mode !== b.dataset.mode) setMode(b.dataset.mode); });
$('modes').addEventListener('keydown', e => {
  const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (!d) return;
  e.preventDefault();
  const all = [...$('modes').children], n = all[(all.indexOf(document.activeElement) + d + all.length) % all.length];
  n.focus();
  n.click();
});
$('grip').addEventListener('click', () => { const tall = app.dataset.tall !== 'true'; app.dataset.tall = tall; $('grip').setAttribute('aria-expanded', String(tall)); });
{
  let y0 = null;
  $('grip').addEventListener('pointerdown', e => { y0 = e.clientY; $('grip').setPointerCapture(e.pointerId); });
  $('grip').addEventListener('pointerup', e => { const d = e.clientY - y0; if (Math.abs(d) > 24) { app.dataset.tall = d < 0; $('grip').setAttribute('aria-expanded', String(d < 0)); $('grip').addEventListener('click', ev => ev.stopImmediatePropagation(), { once: true, capture: true }); } });
}
addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented) { hold(null); back(); } });

/* ================= the globe's own controls ================= */
for (const [id, act] of [['zoom-in', () => globe.zoomBy(0.5)], ['zoom-out', () => globe.zoomBy(2)], ['zoom-home', () => globe.home()]]) $(id).addEventListener('click', act);
const tip = $('tip'), lineTip = $('line-tip');
/** Puts a label beside a point on the globe. */
function putTip(n, x, y) {
  n.hidden = false;
  n.style.transform = `translate(${Math.min(globe.size().W - n.offsetWidth - 8, x + 16)}px,${y > 90 ? y - n.offsetHeight - 12 : y + 20}px)`;
}
/** The plate line someone pressed: its two plates, and where the press was. It stays lit until `hold` is called again. */
let held = null;
function light(line) {
  globe.light(line?.pair);
  lineTip.hidden = !line;
  if (line) lineTip.textContent = line.pair.map(plateName).join(' and ');
}
function hold(line) {
  held = line;
  light(line);
  globe.redraw(); // the label is put in place as the globe is drawn
}
globe.on.pick = p => {
  hold(p?.type === 'line' ? p : null);
  if (p?.type === 'quake') p.items.length > 1 ? showCrowd(p.items) : showQuake(p.items[0]);
};
globe.on.hover = (p, x, y) => {
  if (!held) {
    light(p?.type === 'line' ? p : null);
    if (p?.type === 'line') putTip(lineTip, x, y);
  }
  if (p?.type !== 'quake') { tip.hidden = true; return; }
  const [q] = p.items, more = p.items.length - 1;
  tip.replaceChildren(el('b', null, M(q.mag)), ' ' + q.place, el('small', null, q.famous ? q.date : G.ago(q.time, S.end)), more ? el('small', null, `and ${more} more here`) : '');
  putTip(tip, x, y);
};
globe.on.drawn = now => {
  labels.drawn(now);
  if (held) {
    // The label goes when its place is round the back or off the stage.
    const p = globe.project(held.lat, held.lon), { W, H } = globe.size();
    if (p && p.x > 0 && p.x < W && p.y > 0 && p.y < H) putTip(lineTip, p.x, p.y);
    else lineTip.hidden = true;
  }
  if (S.sel) {
    // Beside the list, a ring needs its dot: a filter or the time bar may have taken it away.
    const p = globe.shown === 1 && (trail.length || found.list.includes(S.sel.item)) && globe.project(S.sel.lat, S.sel.lon);
    $('ping').hidden = !p;
    if (p) { $('ping').style.transform = `translate(${p.x}px,${p.y}px)`; $('ping').style.setProperty('--r', `${(S.sel.r * globe.dotZoom() + 6).toFixed(1)}px`); }
  }
};
globe.on.frame = (dt, now) => {
  for (const step of opening.next(now, globe.busy)) OPENING[step]();
  if (!S.playing || S.mode !== 'week') return;
  const v = Math.min(1, S.at + dt / 16000);
  if (v >= 1) S.playing = false;
  setWeek(v);
};

/* ================= the opening ================= */
/** The strongest quake of the week, if there was one, and the end view: a little nearer the equator on wide screens. */
const strongest = () => S.quakes[0];
const facing = q => [phone.matches ? q.lat : q.lat * 0.75, q.lon];
/** How each step in src/opening.js is done. */
const OPENING = {
  turn() { const q = strongest(); if (q) { const [lat, lon] = facing(q); globe.turnTo({ lat: q.lat * 0.4, lon: G.wrap(q.lon - 60) }, { lat, lon }); } },
  start: globe.start,
  finish: globe.finish,
  show: globe.show,
  dots() { if (S.mode === 'week') globe.fadeDots(); },
  travel() { if (strongest()) globe.travel(...facing(strongest()), 1e9); },
  ring() { if (strongest()) select(strongest()); },
};
/** The visitor takes over: from here on the opening only finishes what is on its way in. */
function act() {
  opening.tell('acted');
  globe.halt();
  S.early = false;
}
globe.on.act = act;
// These run ahead of whatever the press itself does. Mode buttons count only when they switch.
app.addEventListener('click', e => { if (e.target.closest('#zoom button, #near, #modes [aria-selected=false], #play, .rows button, .label')) act(); }, true);
$('time').addEventListener('input', act, true);

/** Turns the globe to the quakes of the picked place, if there are any and they fit in one view. */
function turn() {
  const { face } = found;
  S.early = !found.total || (S.pick.kind === 'country' && !outlines);
  if (face && !trail.length) globe.flyTo(face.lat, face.lon, face.km);
}
function setPick(place) {
  S.pick = place;
  S.early = false;
  toList();
  chosen();
  browse.scrollTop = 0;
}
const search = createSearch({
  find: text => ({ ...options({ ...known(), text }), note: allPlaces ? 'No place with that name.' : 'Loading cities.' }),
  onType() {
    act();
    loadPlaces();
    toList(); // on a phone the box can be used while details are open
    if (S.playing) { S.playing = false; time.playing(false); } // the dots hold still while someone types
  },
  onPick(place) {
    setPick(place);
    turn();
  },
  onClear: () => setPick(null),
  onNear(p) { act(); showPlace(p); },
  onRefused: () => open({ kids: [el('p.title', null, 'Your browser did not share a location'), el('p', null, 'Go back and type your city in the search box instead.')] }),
  say,
});
let cityFile = null, outlineFile = null, allPlaces = false;
/** The cities, for the globe's labels and the search, and the outlines of countries. They come after everything else, or as soon as someone goes to the search box. */
function loadPlaces() {
  cityFile ??= get('cities.json').then(all => {
    labels.setCities(all);
    places = [...places, ...all.map(([name, where, lat, lon]) => ({ name, where, lat, lon }))];
    allPlaces = true;
    search.refresh();
  }).catch(() => { cityFile = null; });
  outlineFile ??= get('outlines.json').then(all => {
    outlines = all;
    if (!S.pick) return search.refresh();
    update(true);
    drawMarks();
    if (S.early) turn();
  }).catch(() => { outlineFile = null; });
}
$('find-text').addEventListener('focus', loadPlaces);
phone.addEventListener('change', () => { layout(); if (S.mode === 'week') weekTime(); });

/* ================= data in ================= */
function load(feed, live) {
  const same = S.sel?.item.id, first = !S.quakes.length;
  S.end = feed.metadata?.generated || Date.now();
  // The feed also lists explosions and the like. The saved week has no types, and is all earthquakes.
  S.quakes = feed.features.map(({ properties: p, geometry: { coordinates: [lon, lat, km] } }) => ({ type: p.type, id: p.url, mag: p.mag, place: p.place || 'Unknown place', time: p.time, url: p.url, felt: p.felt, lon, lat, depth: Math.max(0, km) }))
    .filter(q => q.mag != null && (q.type ?? 'earthquake') === 'earthquake' && q.time >= S.end - 7 * DAY && q.time <= S.end).sort((a, b) => b.mag - a.mag);
  S.felt = S.quakes.some(q => q.felt !== undefined);
  S.live = live;
  opening.tell('data');
  // A refresh must not disturb what someone is looking at.
  if (same) { const q = S.quakes.find(x => x.id === same); if (q) S.sel.item = q; }
  if (S.mode !== 'week') return;
  setDots(S.quakes);
  weekTime();
  if (first && S.early) turn(); // a place was picked before there was anything to find
}
async function refresh() {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 8000);
  try {
    const r = await fetch(FEED, { signal: stop.signal });
    if (!r.ok) throw new Error(r.status);
    load(await r.json(), true);
  } catch {
    if (!S.quakes.length) load(await get('snapshot.geojson'), false);
    else if (S.live) { S.live = false; update(true); }
  } finally { clearTimeout(timer); }
}

setMode('week', { quiet: true });
layout();
window.quakeExplorer = { globe, S }; // handy in the console, and for browser checks
await refresh();
setInterval(refresh, 5 * 60e3);
(window.requestIdleCallback || setTimeout)(loadPlaces);
