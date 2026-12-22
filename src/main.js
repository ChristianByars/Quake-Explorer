import * as G from './geo.js';
import { $, el, css, mag, row } from './dom.js';
import { createGlobe } from './globe.js';
import { createLabels } from './labels.js';
import { createOpening } from './opening.js';
import { createTimeline } from './timeline.js';
import { createSearch } from './search.js';
import { PLATE, HIST } from './events.js';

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
const opening = createOpening({ phone: () => phone.matches, still: () => calm.matches });
globe.dress({ photo: `data/earth${small}.jpg`, slopes: `data/slopes${small}.jpg` }).then(() => opening.tell('images'));
const labels = createLabels($('labels'), globe, { countries });
const time = createTimeline($('time'));
document.fonts.addEventListener('loadingdone', () => { labels.retype(); time.lay(); });

const S = {
  mode: 'week', quakes: [], start: 0, end: 0, live: false, min: 0,
  sel: null, week: 1, playing: false,
};
const M = (x, d = 1) => 'M' + x.toFixed(d);
const plateName = code => (PLATE[code] || plates.find(p => p.id === code)?.name || code) + ' plate';
const when = t => new Date(t).toLocaleString([], { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/* ================= cards ================= */
let closeCard = null, opener = null;
/** Undo whatever the open card put on the globe. Every card starts with this. */
function clearCard() {
  const undo = closeCard;
  closeCard = null;
  undo?.();
}
function openCard(kids, { onclose } = {}) {
  const active = document.activeElement, inside = cardBox.contains(active);
  if (!inside) opener = active;
  cardBox.replaceChildren(el('button.icon.close', { type: 'button', 'aria-label': 'Close', onclick: () => dismiss() }, svg('M6 6l12 12M18 6L6 18')), ...kids.flat().filter(Boolean));
  cardBox.hidden = false;
  cardBox.scrollTop = 0;
  app.dataset.card = true;
  closeCard = onclose || null;
  layout();
  // On a phone the card replaces the list, so keyboard focus has to come along.
  if (inside || (phone.matches && browse.contains(active))) cardBox.focus({ preventScroll: true });
}
function dismiss() {
  if (cardBox.hidden) return;
  const inside = cardBox.contains(document.activeElement);
  cardBox.hidden = true;
  delete app.dataset.card;
  const undo = closeCard;
  closeCard = null;
  undo?.();
  layout();
  if (inside && opener?.isConnected) opener.focus({ preventScroll: true });
}
function svg(d) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  n.setAttribute('viewBox', '0 0 24 24');
  p.setAttribute('d', d);
  n.append(p);
  return n;
}
function layout() {
  const right = !phone.matches && !cardBox.hidden ? cardBox.offsetWidth : 0;
  globe.setInset(phone.matches ? { left: 0, right: 0, top: 44, bottom: 0 } : { left: 0, right, top: 20, bottom: 0 });
}

function ruler(km) {
  const y = Math.min(97, (km / 700) * 100);
  return el('div.ruler', { role: 'img', 'aria-label': `${Math.round(km)} km down, on a scale from the surface to 700 km` },
    km < 150 || km > 260 ? el('em', { style: 'top:44px' }, 'Hot, solid rock') : null, el('em', { style: 'top:104px' }, '410 km'), el('em', { style: 'bottom:14px' }, '660 km'),
    el('div.at' + (y > 70 ? '.low' : ''), { style: `top:${y}%` }, el('i'), el('b', null, `${Math.round(km)} km down`)));
}
function depthText(km) {
  if (km < G.SHALLOW) return `Shallow. Quakes this close to the surface shake it hardest. The deepest hole ever drilled is 12 km.`;
  if (km < 300) return 'At this depth the shaking spreads out before it reaches the surface.';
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

function select(item, at) {
  S.sel = item && { item, ...at };
  $('ping').hidden = !item;
  globe.redraw();
}
const clearSelection = () => { select(null); refreshCurrent(); };
function refreshCurrent() { for (const b of browse.querySelectorAll('.rows button')) b.setAttribute('aria-current', String(!!S.sel && b.item === S.sel.item)); }

function quakeRow(q) {
  const li = row(q.mag, q.place, `${q.famous ? q.date : G.ago(q.time, S.end)}, ${Math.round(q.depth)} km deep`, () => showQuake(q));
  li.firstChild.item = q;
  return li;
}
function showQuake(q, { fly = true } = {}) {
  clearCard();
  hold(null);
  // The bigger the quake, the wider the view.
  if (fly) globe.flyTo(q.lat, q.lon, Math.max(3200, Math.min(9000, 3200 + (q.mag - 7) * 4000)));
  openCard([
    mag(q.mag), el('p.title', null, q.place),
    el('p.quiet', null, q.famous ? q.date : `${when(q.time)}, your time`),
    el('p.quiet', null, whereText(q)),
    q.text && el('p', { style: 'margin-top:12px' }, q.text),
    el('h2', null, 'How deep'), ruler(q.depth), el('p', null, depthText(q.depth)),
    el('h2', null, `How strong: ${G.sizeWord(q.mag).toLowerCase()}`), el('p', null, energyText(q.mag)),
    /^https:\/\//.test(q.url || '') && el('p', { style: 'margin-top:20px' }, el('a', { href: q.url, target: '_blank', rel: 'noopener' }, 'Read the USGS report')),
  ], { onclose: clearSelection });
  select(q, { lat: q.lat, lon: q.lon, r: G.dotSize(q.mag) });
  refreshCurrent();
}
/** Dots that overlap where someone pressed. Some may be covered, so each one gets a row. */
function showCrowd(quakes) {
  clearCard();
  openCard([
    el('p.title', { style: 'margin-top:4px' }, `${quakes.length} earthquakes here`),
    el('p', null, 'Their dots overlap. Pick one, or zoom in to spread them out.'),
    el('ul.rows', { style: 'margin-top:12px' }, [...quakes].sort((a, b) => b.mag - a.mag).map(quakeRow)),
  ]);
  clearSelection();
}
function showPlace(p) {
  clearCard();
  if (S.mode !== 'week') setMode('week', { quiet: true });
  globe.flyTo(p.lat, p.lon, p.country ? 4200 : 2200);
  const near = S.quakes.map(q => ({ q, km: G.distance(p.lat, p.lon, q.lat, q.lon) })).filter(x => x.km <= 500).sort((a, b) => a.km - b.km);
  const edge = G.nearestEdge(edges, p.lat, p.lon);
  openCard([
    el('p.title', { style: 'margin-top:4px' }, p.name), p.where && el('p.quiet', null, p.where),
    el('h2', null, 'Earthquakes nearby this week'),
    el('p', null, near.length ? `${near.length} within ${G.span(500)}.` : `None of 2.5 or more within ${G.span(500)}.`),
    near.length > 0 && el('ul.rows', { style: 'margin-top:8px' }, near.slice(0, 6).map(({ q, km }) => row(q.mag, q.place, `${G.span(km)} away, ${G.ago(q.time, S.end)}`, () => showQuake(q)))),
    el('h2', null, 'Nearest plate edge'), el('p', null, `${G.span(edge.km)} away, between the ${edge.pair.map(plateName).join(' and the ')}.`),
  ], { onclose: () => { labels.pin([]); clearSelection(); } });
  labels.pin([{ text: p.name, lat: p.lat, lon: p.lon, under: 14 }]);
  select(p, { lat: p.lat, lon: p.lon, r: 9 });
}

/* ================= dots and their key, the same in both modes ================= */
/** Strongest first, so small dots land on top of big ones. */
const setDots = quakes => globe.quakes.set([...quakes].sort((a, b) => b.mag - a.mag).map(q => ({ lat: q.lat, lon: q.lon, r: G.dotSize(q.mag), tint: G.magStep(q.mag), item: q })));
/** Each colour step: the middle of its magnitudes, and its name. The dots run from 2.5 to 9.5. */
const STEPS = [[3.25, 'Under 4'], [4.5, '4 to 4.9'], [5.5, '5 to 5.9'], [6.5, '6 to 6.9'], [8.25, '7 and up']];
const key = () => el('div.key', { role: 'group', 'aria-label': 'Magnitude' }, STEPS.map(([mid, text]) => el('span', null, el('i', { style: `--dot:${(2 * G.dotSize(mid)).toFixed(1)}px;background:var(--${G.magStep(mid)})` }), text)));

/* ================= this week ================= */
const cursor = () => S.start + (S.end - S.start) * S.week;
const shown = () => S.quakes.filter(q => q.mag >= S.min);
function sizeQuakes() {
  const now = cursor(), full = S.week >= 1;
  globe.quakes.size(q => {
    if (q.mag < S.min || q.time > now) return 0;
    const fresh = full ? 0 : Math.max(0, 1 - (now - q.time) / (5 * 36e5));
    return G.dotSize(q.mag) * (1 + 0.4 * fresh * fresh);
  });
}
function plotQuakes() {
  setDots(S.quakes);
  sizeQuakes();
}
function weekPanel() {
  const n = shown().length, top = S.quakes[0];
  if (!top) { browse.replaceChildren(el('p.lead', null, 'Loading this week\u2019s earthquakes.')); return; }
  const pick = (min, text) => el('button.choice', { type: 'button', 'aria-pressed': String(S.min === min), onclick: () => { S.min = min; weekPanel(); sizeQuakes(); drawMarks(); } }, text);
  const at = browse.scrollTop, sourcesOpen = !!browse.querySelector('details')?.open; // a refresh keeps both
  browse.replaceChildren(
    el('p.lead', null, `${S.quakes.length} earthquakes of 2.5 or more in the past seven days. Drag the globe, then press any dot.`),
    el('div.choices', { role: 'group', 'aria-label': 'Which quakes to show' }, pick(0, 'All'), pick(4.5, '4.5 and up'), pick(6, '6 and up')),
    key(),
    el('h2', null, S.min ? `Strongest of ${n}` : 'Strongest'),
    el('ul.rows', null, shown().slice(0, 12).map(quakeRow)),
    el('p.fine', null, S.live ? `Live from USGS, updated ${new Date(S.end).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : `USGS can't be reached right now. This is a saved week ending ${new Date(S.end).toLocaleDateString([], { month: 'short', day: 'numeric' })}. Trying again every few minutes.`),
    credits(sourcesOpen),
  );
  browse.scrollTop = at;
  refreshCurrent();
}
const source = (url, text) => el('a', { href: url, target: '_blank', rel: 'noopener' }, text);
// The NASA and NOAA credits are in the words those sources ask for, the same as in the README.
const credits = open => el('details.fine', { open }, el('summary', null, 'Sources'), el('p', null,
  'Earthquakes: ', source('https://earthquake.usgs.gov/earthquakes/feed/', 'USGS'),
  '. Plates: Peter Bird (2003), mapped by Hugo Ahlenius, Nordpil (', source('https://opendatacommons.org/licenses/by/1-0/', 'ODC-By 1.0'), '), simplified here. Borders and places: ', source('https://www.naturalearthdata.com/', 'Natural Earth'),
  '. Photo of the Earth: Blue Marble: Next Generation, ', source('https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/', 'NASA Earth Observatory'),
  '. Mountains and trenches: NOAA National Centers for Environmental Information. 2022: ETOPO 2022 15 Arc-Second Global Relief Model. NOAA National Centers for Environmental Information. ', source('https://doi.org/10.25921/fd45-gt74', 'DOI: 10.25921/fd45-gt74'),
  '. Accessed December 21, 2026. We acknowledge the use of imagery provided by services from NASA\'s ', source('https://nasa-gibs.github.io/gibs-api-docs/', 'Global Imagery Browse Services (GIBS)'),
  ', part of NASA\'s Earth Science Data and Information System (ESDIS).'));

const drawMarks = () => time.marks(G.weekMarks(S.quakes, S.start, S.end, S.min));
function weekTime() {
  if (!S.end) return;
  const days = [], d = new Date(S.start);
  d.setHours(24, 0, 0, 0);
  for (; d.getTime() < S.end; d.setDate(d.getDate() + 1)) days.push({ at: (d.getTime() - S.start) / (S.end - S.start), text: d.toLocaleDateString([], phone.matches ? { weekday: 'short' } : { weekday: 'short', day: 'numeric' }) });
  time.show({
    name: 'Time in the past week', days,
    scrub: v => { S.playing = false; setWeek(v); },
    play: () => { S.playing = !S.playing; if (S.playing && S.week >= 1) S.week = 0; time.playing(S.playing); if (S.playing && !cardBox.hidden) dismiss(); },
  });
  setWeek(S.week);
  drawMarks();
}
function setWeek(v) {
  S.week = v;
  time.set(v, v >= 1 ? 'Now' : new Date(cursor()).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' }));
  time.playing(S.playing);
  sizeQuakes();
}

/* ================= famous quakes ================= */
const famous = HIST.map(h => ({ famous: true, place: h.n, date: h.y, mag: h.M, lat: h.lat, lon: h.lon, depth: h.d, text: h.f }));
function famousPanel() {
  browse.replaceChildren(
    el('p.lead', null, 'Ten quakes that changed what we know. Pick one to see what happened.'),
    key(),
    el('ul.rows', null, famous.map(quakeRow)),
  );
  refreshCurrent();
}

/* ================= modes ================= */
const FIRST_VIEW = { famous: [12, -120] };
const PANEL = { week: weekPanel, famous: famousPanel };
function modeLabels() {
  if (S.mode === 'famous') labels.pin(famous.map(q => ({ text: q.place.split(',')[0], lat: q.lat, lon: q.lon, under: G.dotSize(q.mag), click: () => showQuake(q) })));
  else labels.pin([]);
}
/** The time bar is only there when there is time to move through. */
function modeTime() {
  const on = S.mode === 'week';
  $('time').hidden = !on;
  app.dataset.time = on;
  if (on) weekTime();
}
/** The stylesheet fades the mode's colours. The time bar and the sky are drawn, and the browser's own bar is a tag, so they have to be told. */
function fade(until) {
  time.paint();
  globe.recolour();
  if (performance.now() < until) requestAnimationFrame(() => fade(until));
  else document.querySelector('meta[name=theme-color]').content = css('backdrop');
}
function setMode(m, { quiet } = {}) {
  clearCard();
  dismiss();
  hold(null);
  S.playing = false;
  S.mode = app.dataset.mode = document.documentElement.dataset.mode = m;
  fade(performance.now() + 400);
  for (const b of $('modes').children) { const on = b.dataset.mode === m; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
  if (m === 'famous') setDots(famous);
  else if (m === 'week') plotQuakes();
  PANEL[m]();
  browse.scrollTop = 0;
  modeTime();
  modeLabels();
  if (!quiet) FIRST_VIEW[m] ? globe.flyTo(...FIRST_VIEW[m], 1e9) : globe.home();
}
for (const b of $('modes').children) b.addEventListener('click', () => S.mode !== b.dataset.mode ? setMode(b.dataset.mode) : dismiss());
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
addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && e.target !== $('find-text')) { hold(null); dismiss(); } });

/* ================= the globe's own controls ================= */
for (const [id, act] of [['zoom-in', () => globe.zoomBy(0.5)], ['zoom-out', () => globe.zoomBy(2)], ['zoom-home', () => globe.home()]]) $(id).addEventListener('click', act);
const tip = $('tip'), lineTip = $('line-tip');
/** Puts a label beside a point on the globe, left of `right`. */
function putTip(n, x, y, right = globe.size().W) {
  n.hidden = false;
  n.style.transform = `translate(${Math.min(right - n.offsetWidth - 8, x + 16)}px,${y > 90 ? y - n.offsetHeight - 12 : y + 20}px)`;
}
/** Where the open card starts, or the right edge of the stage. */
const cardEdge = () => { const { W, inset } = globe.size(); return W - inset.right; };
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
    if (p?.type === 'line') putTip(lineTip, x, y, cardEdge());
  }
  if (p?.type !== 'quake') { tip.hidden = true; return; }
  const [q] = p.items, more = p.items.length - 1;
  tip.replaceChildren(el('b', null, M(q.mag)), ' ' + q.place, el('small', null, q.famous ? q.date : G.ago(q.time, S.end)), more ? el('small', null, `and ${more} more here`) : '');
  putTip(tip, x, y);
};
globe.on.drawn = now => {
  labels.drawn(now);
  if (held) {
    // The label goes when its place is round the back, off the stage or behind the card.
    const p = globe.project(held.lat, held.lon), { H } = globe.size();
    if (p && p.x > 0 && p.x < cardEdge() && p.y > 0 && p.y < H) putTip(lineTip, p.x, p.y, cardEdge());
    else lineTip.hidden = true;
  }
  if (S.sel?.lat != null) {
    const p = globe.shown === 1 && globe.project(S.sel.lat, S.sel.lon);
    $('ping').hidden = !p;
    if (p) { $('ping').style.transform = `translate(${p.x}px,${p.y}px)`; $('ping').style.setProperty('--r', `${(S.sel.r * globe.dotZoom() + 6).toFixed(1)}px`); }
  }
};
globe.on.frame = (dt, now) => {
  for (const step of opening.next(now, globe.busy)) OPENING[step]();
  if (!S.playing || S.mode !== 'week') return;
  const v = Math.min(1, S.week + dt / 16000);
  if (v >= 1) S.playing = false;
  setWeek(v);
};

/* ================= the opening ================= */
/** The strongest quake of the week, if there was one, and the end view: a little nearer the equator where there is room for the card. */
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
  card() { if (strongest()) showQuake(strongest(), { fly: false }); },
};
/** The visitor takes over: from here on the opening only finishes what is on its way in. */
function act() {
  opening.tell('acted');
  globe.halt();
}
globe.on.act = act;
// These run ahead of whatever the press itself does. Mode buttons count only when they switch.
app.addEventListener('click', e => { if (e.target.closest('#zoom button, #near, #modes [aria-selected=false], #play, .rows button, .label')) act(); }, true);
$('time').addEventListener('input', act, true);

let cityRows = null;
const loadCities = () => (cityRows ??= get('cities.json').catch(e => { cityRows = null; throw e; }));
createSearch({ countries, loadCities, onPlace: p => { act(); showPlace(p); }, onError: () => openCard([el('p.title', { style: 'margin-top:4px' }, 'Your browser did not share a location'), el('p', null, 'Type your city in "Find a place" instead.')]) });
phone.addEventListener('change', () => { layout(); if (S.mode === 'week') weekTime(); });
new ResizeObserver(layout).observe(cardBox);

/* ================= data in ================= */
function load(feed, live) {
  const same = S.sel?.item?.id;
  S.quakes = feed.features.filter(f => f.properties.mag != null).map(f => ({ id: f.properties.url, mag: f.properties.mag, place: f.properties.place || 'Unknown place', time: f.properties.time, url: f.properties.url, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depth: Math.max(0, f.geometry.coordinates[2]) })).sort((a, b) => b.mag - a.mag);
  S.end = feed.metadata?.generated || Date.now();
  S.start = S.end - 7 * DAY;
  S.live = live;
  opening.tell('data');
  // A refresh must not disturb what someone is looking at.
  if (same) { const q = S.quakes.find(x => x.id === same); if (q) S.sel.item = q; }
  if (S.mode === 'week') { plotQuakes(); weekPanel(); weekTime(); }
}
async function refresh() {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 8000);
  try {
    const r = await fetch(FEED, { signal: stop.signal });
    if (!r.ok) throw new Error(r.status);
    load(await r.json(), true);
  } catch {
    if (!S.quakes.length) load(await get('snapshot.geojson'), false);
    else if (S.live) { S.live = false; if (S.mode === 'week') weekPanel(); }
  } finally { clearTimeout(timer); }
}

setMode('week', { quiet: true });
layout();
window.quakeExplorer = { globe, S }; // handy in the console, and for browser checks
await refresh();
setInterval(refresh, 5 * 60e3);
(window.requestIdleCallback || setTimeout)(() => loadCities().then(labels.setCities).catch(() => {}));
