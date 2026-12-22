import * as G from './geo.js';
import { $, el, css, mag, row } from './dom.js';
import { createGlobe, colour } from './globe.js';
import { createLabels } from './labels.js';
import { createTimeline } from './timeline.js';
import { createSearch } from './search.js';
import { moments } from './waves.js';
import * as Er from './eruption.js';
import { VOLC, PLATE, HIST, CITIES, WHAT, MMI, MMIC, ERUPT } from './events.js';

const FEED = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson';
const DAY = 864e5;
const TINT = { shallow: 'shallow', middle: 'middle', deep: 'deep' };
const app = $('app'), cardBox = $('card'), browse = $('browse');
const phone = matchMedia('(max-width: 860px), (max-height: 480px)');

$('mark').append(...[...'Quake Explorer'].map((c, i) => el('span', { style: `--i:${i}`, 'aria-hidden': 'true' }, c === ' ' ? '\u00a0' : c)));

const get = f => fetch('data/' + f).then(r => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); });
const [plates, borders, edges, countries] = await Promise.all(['plates.json', 'borders.json', 'boundaries.json', 'countries.json'].map(get)).catch(e => {
  $('fail').hidden = false;
  $('fail').textContent = 'The map files did not load. Check your connection, then reload the page.';
  throw e;
});

let globe;
try { globe = createGlobe($('globe'), { plates, borders }); } catch (e) {
  $('fail').hidden = false;
  $('fail').textContent = 'This browser could not start 3D graphics. Turn on hardware acceleration or try another browser.';
  throw e;
}
const labels = createLabels($('labels'), globe, { countries });
const time = createTimeline($('time'));

const S = {
  mode: 'week', quakes: [], start: 0, end: 0, live: false, min: 0, volcanoes: true,
  sel: null, week: 1, playing: false,
  waves: null, speed: 60, erupt: null, hours: 0, scenario: null,
};
const M = (x, d = 1) => 'M' + x.toFixed(d);
const plateName = code => (PLATE[code] || plates.find(p => p.id === code)?.name || code) + ' plate';
const when = t => new Date(t).toLocaleString([], { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dotSize = m => Math.min(34, 2.7 * 1.58 ** (m - 2.5));
const fameSize = m => 6 + (m - 7) * 5; // the week's scale would bury the map under ten giants

/* ================= cards ================= */
let closeCard = null, opener = null;
/** Undo whatever the open card put on the globe. Every card starts with this. */
function clearCard() {
  if (S.waves) { closeCard = null; stopWaves(); }
  const undo = closeCard;
  closeCard = null;
  undo?.();
}
function openCard(kids, { onclose } = {}) {
  const active = document.activeElement, inside = cardBox.contains(active);
  if (!inside) opener = active;
  cardBox.replaceChildren(el('button.round.close', { type: 'button', 'aria-label': 'Close', onclick: () => dismiss() }, svg('M6 6l12 12M18 6L6 18')), ...kids.flat().filter(Boolean));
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

function ruler(km, tint) {
  const y = Math.min(97, (km / 700) * 100);
  return el('div.ruler', { role: 'img', 'aria-label': `${Math.round(km)} km down, on a scale from the surface to 700 km` },
    km < 150 || km > 260 ? el('em', { style: 'top:44px' }, 'Hot, solid rock') : null, el('em', { style: 'top:104px' }, '410 km'), el('em', { style: 'bottom:14px' }, '660 km'),
    el('div.at' + (y > 70 ? '.low' : ''), { style: `top:${y}%` }, el('i', { style: `background:${css(tint)}` }), el('b', null, `${Math.round(km)} km down`)));
}
function depthText(km) {
  if (km < 70) return `Shallow. Quakes this close to the surface shake it hardest. The deepest hole ever drilled is 12 km.`;
  if (km < 300) return 'At this depth the shaking spreads out before it reaches the surface.';
  return 'Very deep: it broke inside a plate that is sinking into the mantle, so the surface shook gently for a quake this size.';
}
function whyHere(lat, lon) {
  const e = G.nearestEdge(edges, lat, lon);
  if (e.km > 250) return [el('p', null, 'Far from any plate edge. Rarer quakes like this happen where old faults inside a plate give way.')];
  const [a, b] = e.pair;
  const lift = id => el('button.pill', { type: 'button', 'aria-pressed': 'false', onclick: ev => {
    const on = ev.currentTarget.getAttribute('aria-pressed') !== 'true';
    for (const x of ev.currentTarget.parentNode.children) x.setAttribute('aria-pressed', 'false');
    ev.currentTarget.setAttribute('aria-pressed', on);
    globe.lift(on ? id : null);
    if (on) globe.flyTo(lat, lon, 7000);
  } }, plateName(id));
  const where = e.km < 15 ? 'Right on' : `${G.span(e.km)} from`;
  return [
    el('p', null, e.subduction ? `${where} the edge where these two plates meet and one dives under the other. The biggest quakes on Earth happen at edges like this.` : `${where} the edge where these two plates push together, pull apart or slide past each other.`),
    el('p.pills', { style: 'margin-top:10px' }, lift(a), b && b !== a && lift(b)),
    el('p.fine', { style: 'margin-top:8px' }, 'Press a plate to lift it.'),
  ];
}
const wavesButton = ev => el('button.solid', { type: 'button', onclick: () => watchWaves(ev) }, 'Watch its waves');

function energyText(m) {
  const t = G.energyTons(m), bombs = t / G.HIROSHIMA_TONS;
  return `It let go as much energy as ${G.big(t)} tons of TNT${bombs >= 2 ? `, or ${G.big(bombs)} Hiroshima bombs` : ''}.`;
}
function feltText(m, d) {
  const km = G.feltRadius(m, d);
  return km > 5 ? `People could have noticed it up to about ${G.span(km)} away. That is the yellow circle on the globe.` : 'Too small or too deep for most people to notice.';
}

function select(item, at) {
  S.sel = item && { item, ...at };
  globe.setFelt(at && at.felt ? [at.lat, at.lon] : null, at?.felt || 0);
  globe.feltRing(!!at?.felt);
  $('ping').hidden = !item;
  globe.lift(null);
  globe.redraw();
}
const clearSelection = () => { select(null); refreshCurrent(); };
function refreshCurrent() { for (const b of browse.querySelectorAll('.rows button')) b.setAttribute('aria-current', String(!!S.sel && b.item === S.sel.item)); }

function showQuake(q, { fly = true } = {}) {
  clearCard();
  const felt = G.feltRadius(q.mag, q.depth), tint = TINT[G.depthBand(q.depth)];
  if (fly) globe.flyTo(q.lat, q.lon, Math.max(3200, Math.min(9000, felt * 5)));
  openCard([
    mag(q.mag), el('p.title', null, q.place),
    el('p.quiet', null, q.famous ? q.date : `${when(q.time)}, your time`),
    q.text && el('p', { style: 'margin-top:12px' }, q.text),
    wavesButton({ name: q.place, mag: q.mag, lat: q.lat, lon: q.lon, depth: Math.max(1, q.depth), back: () => showQuake(q) }),
    el('h2', null, 'How deep'), ruler(q.depth, tint), el('p', null, depthText(q.depth)),
    el('h2', null, `How strong: ${G.sizeWord(q.mag).toLowerCase()}`), el('p', null, energyText(q.mag)), el('p', { style: 'margin-top:8px' }, feltText(q.mag, q.depth)),
    el('h2', null, 'Why here'), ...whyHere(q.lat, q.lon),
    /^https:\/\//.test(q.url || '') && el('p', { style: 'margin-top:20px' }, el('a', { href: q.url, target: '_blank', rel: 'noopener' }, 'Read the USGS report')),
  ], { onclose: clearSelection });
  select(q, { lat: q.lat, lon: q.lon, felt, r: q.famous ? fameSize(q.mag) : dotSize(q.mag) });
  refreshCurrent();
}
function showVolcano(v) {
  clearCard();
  const [name, where, lat, lon] = v;
  openCard([el('p.title', { style: 'margin-top:4px' }, name), el('p.quiet', null, `Volcano, ${where}`), el('h2', null, 'Why here'), ...whyHere(lat, lon)], { onclose: clearSelection });
  select(v, { lat, lon, r: 10 });
}
function showPlate(p) {
  clearCard();
  const near = S.quakes.filter(q => { const e = G.nearestEdge(edges, q.lat, q.lon); return e.km < 250 && e.pair.includes(p.id); });
  const next = [...new Set(edges.flatMap(e => { const x = e[1].match(/[A-Z]{2}/g); return x.includes(p.id) ? x.filter(c => c !== p.id) : []; }))];
  const share = p.share * 100;
  openCard([
    el('p.title', { style: 'margin-top:4px' }, plateName(p.id)),
    el('p', null, `One of ${plates.length} pieces of the Earth's outer shell on this map. It covers ${share >= 1 ? Math.round(share) + '%' : 'less than 1%'} of the planet.`),
    el('h2', null, 'Its edges this week'), el('p', null, near.length ? `${near.length} earthquake${near.length === 1 ? '' : 's'}, the strongest ${M(Math.max(...near.map(q => q.mag)))}.` : 'No earthquakes of 2.5 or more.'),
    el('h2', null, 'It touches'), el('p.pills', null, next.map(id => el('button.pill', { type: 'button', onclick: () => { const q = globe.pieces.find(x => x.id === id); globe.flyTo(q.lat, q.lon, Math.max(4500, Math.sqrt(q.share) * 26000)); showPlate(q); } }, plateName(id)))),
  ], { onclose: () => globe.lift(null) });
  clearSelection();
  globe.lift(p.id);
}
function showPlace(p) {
  clearCard();
  if (S.mode !== 'week') setMode('week', { quiet: true });
  globe.flyTo(p.lat, p.lon, p.country ? 4200 : 2200);
  const near = S.quakes.map(q => ({ q, km: G.distance(p.lat, p.lon, q.lat, q.lon) })).filter(x => x.km <= 500).sort((a, b) => a.km - b.km);
  const edge = G.nearestEdge(edges, p.lat, p.lon);
  const vol = VOLC.map(v => ({ v, km: G.distance(p.lat, p.lon, v[2], v[3]) })).sort((a, b) => a.km - b.km)[0];
  openCard([
    el('p.title', { style: 'margin-top:4px' }, p.name), p.where && el('p.quiet', null, p.where),
    el('h2', null, 'Earthquakes nearby this week'),
    el('p', null, near.length ? `${near.length} within ${G.span(500)}.` : `None of 2.5 or more within ${G.span(500)}.`),
    near.length > 0 && el('ul.rows', { style: 'margin-top:8px' }, near.slice(0, 6).map(({ q, km }) => row(q.mag, q.place, `${G.span(km)} away, ${G.ago(q.time, S.end)}`, () => showQuake(q)))),
    el('h2', null, 'Nearest plate edge'), el('p', null, `${G.span(edge.km)} away, between the ${edge.pair.map(plateName).join(' and the ')}.`),
    vol.km < 1500 && [el('h2', null, 'Nearest well-known volcano'), el('p', null, `${vol.v[0]}, ${G.span(vol.km)} away.`)],
  ], { onclose: () => { labels.pin([]); clearSelection(); } });
  labels.pin([{ text: p.name, lat: p.lat, lon: p.lon, under: 14 }]);
  select(p, { lat: p.lat, lon: p.lon, r: 9 });
}

/* ================= waves inside the Earth ================= */
function watchWaves(ev) {
  clearCard();
  const rays = globe.openAt(ev.lat, ev.lon, ev.depth), m = moments(rays);
  $('ping').hidden = true;
  globe.setFelt(null);
  globe.feltRing(false);
  labels.pin([]);
  const steps = [
    [0, 'The fault breaks', 'Two kinds of wave leave together. P waves push and pull the rock. S waves shake it from side to side.'],
    [m.coreP, 'P waves reach the core', 'P waves travel faster, so they get there first. The liquid iron slows and bends them.'],
    [m.coreS, 'S waves reach the core and stop', 'Liquid cannot be shaken from side to side, so S waves cannot enter. That is how we know the outer core is liquid.'],
    [m.innerP, 'P waves cross the solid middle', 'The inner core is solid iron, about 1,220 km from its centre to its edge.'],
    [m.farP, 'P waves reach the far side', 'They crossed the whole planet.'],
    [m.shadowS, 'The far side stays quiet', `Beyond about ${Math.round(m.shadowDeg)}° from the quake, no direct S waves arrive.`],
  ].map(([t, title, text]) => ({ t, title, text }));
  const end = m.end + 120;
  S.waves = { ev, end, T: 0, steps, at: -1, hold: globe.slice.k < 1 };
  S.playing = true;
  app.dataset.waves = true;
  $('find').hidden = $('zoom').hidden = true;
  $('back').hidden = false;
  labels.face([
    { text: 'Mantle\nhot, solid rock', at: () => faceAt(0, -0.72) },
    { text: 'Outer core\nliquid iron', at: () => faceAt(0, -0.37) },
    { text: 'Inner core\nsolid iron', cls: 'dark', at: () => faceAt(0, 0) },
    { text: '', cls: 'source', at: () => faceAt(0, 1 - ev.depth / G.RE) },
    { text: 'S waves', cls: 's', tag: true, at: () => globe.wavePoint('S') },
    { text: 'P waves', cls: 'p', tag: true, at: () => globe.wavePoint('P') }, // after S: P runs deeper, so its tag gives way downwards
  ]);
  openCard([
    el('p.title', { style: 'margin-top:4px' }, `Inside the Earth: ${M(ev.mag)}, ${ev.name}`),
    el('p.quiet', null, 'The Earth is cut in half through the quake. Drag to tilt it.'),
    el('ol.steps', null, steps.map(s => el('li', null, el('button', { type: 'button', onclick: () => { S.playing = false; scrubWaves((s.t + 1) / end); } }, el('b', null, s.title), el('p', null, s.text))))),
    el('h2', null, 'Speed'),
    el('div.pills', null, [[1, 'Real time'], [10, '10 times'], [60, '60 times']].map(([v, text]) => el('button.pill', { type: 'button', 'aria-pressed': String(S.speed === v), onclick: e => { S.speed = v; for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, text))),
    el('p.fine', null, 'Wave speeds are simplified from a standard model of the Earth. Rock colours follow the minerals down there: the upper mantle really is mostly green olivine.'),
  ], { onclose: leaveWaves });
  time.show({
    name: 'Time since the quake', marks: steps.map((s, i) => ({ at: s.t / end, text: ['Quake', 'P at core', 'S stops', 'Inner core', 'Far side', 'S shadow'][i] })),
    scrub: v => { S.playing = false; scrubWaves(v); }, play: () => { if (S.waves.T >= end) S.waves.T = 0; S.playing = !S.playing; time.playing(S.playing); },
  });
  modeTime();
  scrubWaves(0);
}
const faceAt = (x, y) => (globe.slice.k > 0.85 ? globe.onFace(x, y) : null);
function scrubWaves(v) {
  const w = S.waves;
  w.T = v * w.end;
  globe.setWaveTime(w.T);
  const m = Math.floor(w.T / 60), s = Math.floor(w.T % 60);
  time.set(v, `${m} min ${String(s).padStart(2, '0')} s after`);
  time.playing(S.playing);
  const at = w.steps.reduce((k, x, i) => (x.t <= w.T ? i : k), 0);
  if (at !== w.at) { w.at = at; markStep(at); }
}
function markStep(at) {
  cardBox.querySelectorAll('.steps button').forEach((b, i) => {
    if (i === at) {
      b.setAttribute('aria-current', 'step');
      const side = cardBox.querySelector('.side'), stuck = side && getComputedStyle(side).position === 'sticky' ? side.offsetHeight + 10 : 60;
      if (b.offsetTop + b.offsetHeight > cardBox.scrollTop + cardBox.clientHeight || b.offsetTop < cardBox.scrollTop + stuck) cardBox.scrollTo({ top: b.offsetTop - stuck - 10, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    else b.removeAttribute('aria-current');
  });
}
/** Close the Earth and go back to the card the waves were opened from. */
function leaveWaves() {
  const back = S.waves?.ev.back, pressed = document.activeElement === $('back');
  stopWaves();
  back?.();
  if (pressed) cardBox.focus({ preventScroll: true });
}
function stopWaves() {
  if (!S.waves) return;
  S.waves = null;
  S.playing = false;
  globe.close();
  labels.face([]);
  delete app.dataset.waves;
  $('find').hidden = $('zoom').hidden = false;
  $('back').hidden = true;
  modeTime();
  modeLabels();
}
$('back').addEventListener('click', leaveWaves);

/* ================= this week ================= */
const cursor = () => S.start + (S.end - S.start) * S.week;
const shown = () => S.quakes.filter(q => q.mag >= S.min);
function sizeQuakes() {
  const now = cursor(), full = S.week >= 1;
  globe.quakes.size(q => {
    if (q.mag < S.min || q.time > now) return 0;
    const fresh = full ? 0 : Math.max(0, 1 - (now - q.time) / (5 * 36e5));
    return dotSize(q.mag) * (1 + 1.1 * fresh * fresh);
  });
}
function plotQuakes() {
  globe.quakes.set([...S.quakes].sort((a, b) => b.mag - a.mag).map(q => ({ lat: q.lat, lon: q.lon, r: dotSize(q.mag), tint: TINT[G.depthBand(q.depth)], item: q })));
  sizeQuakes();
}
function weekPanel() {
  const n = shown().length, top = S.quakes[0];
  if (!top) { browse.replaceChildren(el('p.lead', null, 'Loading this week\u2019s earthquakes.')); return; }
  const pick = (min, text) => el('button.pill', { type: 'button', 'aria-pressed': String(S.min === min), onclick: () => { S.min = min; weekPanel(); sizeQuakes(); weekTrace(); } }, text);
  const at = browse.scrollTop;
  browse.replaceChildren(
    el('p.lead', null, `${S.quakes.length} earthquakes of 2.5 or more in the past seven days. Drag the globe, then press any dot.`),
    el('div.pills', { role: 'group', 'aria-label': 'Which quakes to show' }, pick(0, 'All'), pick(4.5, '4.5 and up'), pick(6, '6 and up')),
    el('div.key', null, ...[['shallow', 'Shallow, under 70 km'], ['middle', '70 to 300 km down'], ['deep', 'Deeper than 300 km']].map(([k, t]) => el('span', null, el('i', { style: `background:${css(TINT[k])}` }), t))),
    el('h2', null, S.min ? `Strongest of ${n}` : 'Strongest'),
    el('ul.rows', null, shown().slice(0, 12).map(q => { const r = row(q.mag, q.place, `${G.ago(q.time, S.end)}, ${Math.round(q.depth)} km deep`, () => showQuake(q)); r.firstChild.item = q; return r; })),
    el('div.pills', { style: 'margin-top:16px' }, el('button.pill', { type: 'button', 'aria-pressed': String(S.volcanoes), onclick: e => { S.volcanoes = !S.volcanoes; e.currentTarget.setAttribute('aria-pressed', S.volcanoes); globe.show(globe.volcanoes, S.volcanoes); } }, 'Show volcanoes')),
    el('p.fine', null, S.live ? `Live from USGS, updated ${new Date(S.end).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : `USGS can't be reached right now. This is a saved week ending ${new Date(S.end).toLocaleDateString([], { month: 'short', day: 'numeric' })}. Trying again every few minutes.`),
    credits(),
  );
  browse.scrollTop = at;
  refreshCurrent();
}
const credits = () => el('p.fine', null, 'Earthquakes: ', el('a', { href: 'https://earthquake.usgs.gov/earthquakes/feed/', target: '_blank', rel: 'noopener' }, 'USGS'), '. Plates: Peter Bird (2003), mapped by Hugo Ahlenius, Nordpil. Land, borders and places: ', el('a', { href: 'https://www.naturalearthdata.com/', target: '_blank', rel: 'noopener' }, 'Natural Earth'), '.');

// One pen line for the whole week: background hum, plus a burst for each quake sized by magnitude.
let wiggle = null;
function weekTrace() { wiggle = null; time.paint(); }
function drawWiggle(n) {
  if (wiggle?.length === n + 1) return wiggle;
  const hash = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  wiggle = Float32Array.from({ length: n + 1 }, (_, i) => (hash(i) - 0.5) * 0.05);
  for (const q of S.quakes) {
    if (q.mag < S.min) continue;
    const x0 = Math.floor(((q.time - S.start) / (S.end - S.start)) * n), amp = Math.min(1, 0.05 * 1.9 ** (q.mag - 2.5)), len = 3 + 2.2 * (q.mag - 2.5) ** 2;
    for (let d = 0; d < len && x0 + d <= n; d++) if (x0 + d >= 0) wiggle[x0 + d] += amp * Math.exp((-3 * d) / len) * (d % 2 ? -1 : 1) * (0.7 + 0.3 * hash(d + x0));
  }
  return wiggle.forEach((v, i) => { wiggle[i] = Math.max(-1, Math.min(1, v)); }), wiggle;
}
function weekTime() {
  if (!S.end) return;
  const marks = [], d = new Date(S.start);
  d.setHours(24, 0, 0, 0);
  for (; d.getTime() < S.end; d.setDate(d.getDate() + 1)) marks.push({ at: (d.getTime() - S.start) / (S.end - S.start), text: d.toLocaleDateString([], phone.matches ? { weekday: 'short' } : { weekday: 'short', day: 'numeric' }), start: true });
  time.show({
    name: 'Time in the past week', marks, trace: drawWiggle,
    scrub: v => { S.playing = false; setWeek(v); },
    play: () => { S.playing = !S.playing; if (S.playing && S.week >= 1) S.week = 0; time.playing(S.playing); if (S.playing && !cardBox.hidden) dismiss(); },
  });
  setWeek(S.week);
  weekTrace();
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
    el('p.lead', null, 'Ten quakes that changed what we know. Pick one, then watch its waves cross the Earth.'),
    el('ul.rows', null, famous.map(q => { const r = row(q.mag, q.place, `${q.date}, ${q.depth} km deep`, () => showQuake(q)); r.firstChild.item = q; return r; })),
  );
  refreshCurrent();
}

/* ================= what if ================= */
const shakeAt = (w, lat, lon) => { const km = G.traceDistance(lat, lon, w.tr); return { km, mi: G.intensity(w.M, km, w.d) }; };
function shakeColour(mi) {
  const a = Math.min(9, Math.floor(mi)), f = Math.min(1, mi - a), hex = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
  const p = hex(MMIC[a]), q = hex(MMIC[a + 1]);
  return `rgb(${p.map((v, i) => Math.round(v + (q[i] - v) * f)).join(',')})`;
}
function whatPanel() {
  browse.replaceChildren(
    el('p.lead', null, 'What if a big fault broke today? These faults are real, and each size is one scientists think is possible there.'),
    el('ul.rows', null, WHAT.map(w => { const r = row(w.M, w.n, w.s, () => showScenario(w)); r.firstChild.item = w; return r; })),
  );
  refreshCurrent();
}
function showScenario(w) {
  clearCard();
  S.scenario = w;
  const mid = w.tr[Math.floor(w.tr.length / 2)];
  const long = G.distance(...w.tr[0], ...w.tr.at(-1)) / 2, reach = (long + 10 ** ((3.67 + 1.17 * w.M - 3.5) / 3.19)) / 111;
  const hits = CITIES.map(([name, lat, lon]) => ({ name, lat, lon, ...shakeAt(w, lat, lon) })).filter(c => c.mi >= 4 && c.km < 600).sort((a, b) => b.mi - a.mi).map(c => ({ ...c, level: Math.round(c.mi) }));
  globe.flyTo(mid[0], mid[1], w.M >= 8.5 ? 2600 : w.M >= 7.8 ? 1500 : 1100);
  globe.setFault(w.tr, (lat, lon) => { const { mi } = shakeAt(w, lat, lon); return mi < 3.5 ? null : [shakeColour(mi), Math.min(0.72, (mi - 3.5) * 0.5)]; }, reach);
  openCard([
    mag(w.M), el('p.title', null, w.n), el('p', null, w.f),
    wavesButton({ name: w.n + ' (what if)', mag: w.M, lat: w.tr[0][0], lon: w.tr[0][1], depth: w.d, back: () => showScenario(w) }),
    el('h2', null, 'Who would feel it'),
    el('ul.shake', null, hits.map(c => el('li', null, el('b', { style: `background:${MMIC[c.level]}` }, MMI[c.level][0]), el('span', null, c.name, el('small', null, `${MMI[c.level][1]}. ${c.km < 10 ? 'Next to the fault' : G.span(c.km) + ' from the fault'}.`))))),
    el('p.fine', null, 'I to X is the Mercalli scale, in the USGS ShakeMap colours. These are rough estimates from magnitude and distance (Bakun and Wentworth, 1997). The formula was fitted to California and leaves out local soil, so do not plan by it.'),
  ], { onclose: () => { S.scenario = null; globe.setFault(null); clearSelection(); modeLabels(); } });
  select(w, null);
  $('ping').hidden = true;
  globe.quakes.set(hits.map(c => ({ lat: c.lat, lon: c.lon, r: 5.5, tint: MMIC[c.level], item: { city: c.name, level: c.level } })));
  globe.show(globe.quakes, true);
  // Best-known cities first, so they keep their names when space is short.
  const known = new Map(CITIES.map((c, i) => [c[0], i]));
  labels.pin([...hits].sort((a, b) => known.get(a.name) - known.get(b.name)).map(c => ({ text: `${c.name} ${MMI[c.level][0]}`, lat: c.lat, lon: c.lon, under: 5.5, swatch: MMIC[c.level] })));
  refreshCurrent();
}

/* ================= eruptions ================= */
function eruptPanel() {
  browse.replaceChildren(
    el('p.lead', null, 'Replay an eruption and see how high the ash went and where the wind took it.'),
    el('ul.rows', null, ERUPT.map(e => {
      const li = el('li', null, el('button', { type: 'button', onclick: () => showEruption(e) }, el('span.mag', { style: `--m:${(e.plume / 60).toFixed(2)}` }, String(e.plume)), el('span', null, e.n, el('small', null, `${e.y}. Ash ${e.plume} km high.`))));
      li.firstChild.item = e;
      return li;
    })),
  );
  refreshCurrent();
}
let sideCanvas = null;
function showEruption(e) {
  clearCard();
  S.erupt = e;
  S.hours = 0;
  S.playing = true;
  const near = e.id === 'to' || e.id === 'pi' ? 8500 : 4200;
  S.look = near;
  globe.flyTo(e.lat, e.lon, near);
  sideCanvas = el('canvas', { role: 'img', 'aria-label': `Side view of ${e.n} and its ash column` });
  openCard([
    el('div.side', null, el('p.title', { style: 'margin-top:0' }, e.n), el('p.quiet', null, e.y), sideCanvas),
    el('ol.steps', null, e.steps.map(s => el('li', null, el('button', { type: 'button', onclick: () => { S.playing = false; setErupt(Er.toValue(e, s.t + 1e-4)); } }, el('b', null, s.h), el('p', null, s.x))))),
    el('h2', null, 'In the end'), el('dl.facts', null, e.tot.flatMap(([a, b]) => [el('dt', null, a), el('dd', null, b)])),
    el('p.fine', null, 'On the globe the ash is drawn 15 times taller than life so it shows from space. In the side view heights are to scale and the mountain is not. The wind is a straight line, not real weather.'),
  ], { onclose: endEruption });
  modeTime();
  time.show({ name: 'Time since the eruption began', marks: e.steps.map(s => ({ at: Er.toValue(e, s.t), text: Er.whenText(s.t) })), scrub: v => { S.playing = false; setErupt(v); }, play: () => { S.playing = !S.playing; if (S.playing && S.hours >= e.dur - 1e-6) S.hours = 0; time.playing(S.playing); } });
  select(e, null);
  $('ping').hidden = true;
  modeLabels();
  refreshCurrent();
  e.at = -1;
  setErupt(0);
}
const cloudTint = { ash: 'ash', amber: 'middle', blue: 'ice' };
function setErupt(v) {
  const e = S.erupt, h = (S.hours = Er.toHours(e, v));
  const t = new Date(e.start + (h + e.tz) * 36e5);
  time.set(v, `${t.toLocaleString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, ${e.tzn}`);
  time.playing(S.playing);
  globe.setAsh(Er.fillAsh(e, h, colour(cloudTint[e.ash.ck]).toArray(), colour('seam').toArray()), Er.swell(e, h));
  if (e.wave) {
    const a = ((e.wave * h) / G.RE / G.D) % 360;
    globe.ring('air', 'ice', [e.lat, e.lon], a > 180 ? 360 - a : a, 0.95, 1.4);
    const b = (e.tsunami * h) / G.RE / G.D;
    globe.ring('sea', 'water', b < 110 ? [e.lat, e.lon] : null, b, 1, 2);
  }
  if (S.look) globe.follow(Er.lookAt(e, h, S.look));
  Er.drawSide(sideCanvas, e, h, css);
  const k = Er.stepAt(e, h);
  if (k !== e.at) { e.at = k; markStep(k); }
}
function endEruption() {
  S.erupt = null;
  S.look = 0;
  globe.follow(null);
  S.playing = false;
  globe.setAsh(null);
  globe.ring('air', 'ice', null);
  globe.ring('sea', 'water', null);
  clearSelection();
  modeTime();
  modeLabels();
}

/* ================= modes ================= */
const FIRST_VIEW = { famous: [12, -120], whatif: [38, -112], erupt: [18, -165] };
const PANEL = { week: weekPanel, famous: famousPanel, whatif: whatPanel, erupt: eruptPanel };
function modeLabels() {
  const quakeDots = S.mode === 'week' || S.mode === 'famous' || !!S.scenario;
  globe.show(globe.quakes, quakeDots);
  globe.show(globe.volcanoes, S.mode === 'week' && S.volcanoes);
  if (S.waves) return;
  if (S.mode === 'famous') labels.pin(famous.map(q => ({ text: q.place.split(',')[0], lat: q.lat, lon: q.lon, under: fameSize(q.mag), click: () => showQuake(q) })));
  else if (S.mode === 'whatif' && !S.scenario) labels.pin(WHAT.map(w => ({ text: w.n.split(',')[0], lat: w.tr[0][0], lon: w.tr[0][1], swatch: css('seam'), click: () => showScenario(w) })));
  else if (S.mode === 'erupt') labels.pin(ERUPT.map(e => ({ text: e.n.split(',')[0], lat: e.lat, lon: e.lon, swatch: css('seam'), cls: e === S.erupt ? 'on' : '', click: () => showEruption(e) })));
  else if (S.mode === 'week') labels.pin([]);
}
/** The time bar is only there when there is time to move through. */
function modeTime() {
  const on = S.mode === 'week' || !!S.waves || !!S.erupt;
  $('time').hidden = !on;
  app.dataset.time = on;
  if (S.mode === 'week' && !S.waves) weekTime();
}
/** The stylesheet fades the mode's colours. The time bar is a canvas and the browser's own bar is a tag, so they have to be told. */
function fade(until) {
  time.paint();
  if (performance.now() < until) requestAnimationFrame(() => fade(until));
  else document.querySelector('meta[name=theme-color]').content = css('backdrop');
}
function setMode(m, { quiet } = {}) {
  clearCard();
  dismiss();
  S.playing = false;
  S.mode = app.dataset.mode = document.documentElement.dataset.mode = m;
  fade(performance.now() + 400);
  for (const b of $('modes').children) { const on = b.dataset.mode === m; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
  if (m === 'famous') globe.quakes.set([...famous].sort((a, b) => b.mag - a.mag).map(q => ({ lat: q.lat, lon: q.lon, r: fameSize(q.mag), tint: TINT[G.depthBand(q.depth)], item: q })));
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
addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && document.activeElement !== $('find-text')) S.waves ? leaveWaves() : dismiss(); });

/* ================= the globe's own controls ================= */
for (const [id, act] of [['zoom-in', () => globe.zoomBy(0.5)], ['zoom-out', () => globe.zoomBy(2)], ['zoom-home', () => globe.home()]]) $(id).addEventListener('click', () => { S.look = 0; act(); });
globe.on.pick = p => {
  if (!p) return;
  if (p.type === 'quake') { if (!p.item.city) showQuake(p.item); }
  else if (p.type === 'volcano') showVolcano(p.item);
  else if (p.plate && !S.scenario && !S.erupt) showPlate(p.plate);
};
const tip = $('tip');
globe.on.touch = () => { S.look = 0; }; // they have taken hold of the globe, so stop steering it
globe.on.hover = (p, x, y) => {
  if (!p || p.type === 'ground') { tip.hidden = true; return; }
  const q = p.item;
  tip.replaceChildren(...(q.city ? [el('b', null, q.city), el('small', null, `${MMI[q.level][0]}. ${MMI[q.level][1]}`)] : p.type === 'quake' ? [el('b', null, M(q.mag)), ' ' + q.place, el('small', null, q.famous ? q.date : G.ago(q.time, S.end))] : [el('b', null, q[0]), el('small', null, 'Volcano, ' + q[1])]));
  tip.hidden = false;
  const { W } = globe.size();
  tip.style.transform = `translate(${Math.min(W - tip.offsetWidth - 8, x + 16)}px,${y > 90 ? y - tip.offsetHeight - 12 : y + 20}px)`;
};
globe.on.drawn = now => {
  labels.drawn(now);
  if (S.sel?.lat != null && !S.waves) {
    const p = !globe.landing && globe.project(S.sel.lat, S.sel.lon, 1.015);
    $('ping').hidden = !p;
    if (p) { $('ping').style.transform = `translate(${p.x}px,${p.y}px)`; $('ping').style.setProperty('--r', `${(S.sel.r * globe.dotZoom() + 6).toFixed(1)}px`); }
  }
};
globe.on.frame = dt => {
  if (!S.playing) return;
  if (S.waves) {
    if (globe.slice.k < 1) return;
    const v = Math.min(1, (S.waves.T + (dt / 1000) * S.speed) / S.waves.end);
    if (v >= 1) S.playing = false;
    scrubWaves(v);
  } else if (S.erupt) {
    const v = Math.min(1, Er.toValue(S.erupt, S.hours) + dt / 28000);
    if (v >= 1) S.playing = false;
    setErupt(v);
  } else if (S.mode === 'week') {
    const v = Math.min(1, S.week + dt / 16000);
    if (v >= 1) S.playing = false;
    setWeek(v);
  }
};
let cityRows = null;
const loadCities = () => (cityRows ??= get('cities.json').catch(e => { cityRows = null; throw e; }));
createSearch({ countries, loadCities, onPlace: showPlace, onError: () => openCard([el('p.title', { style: 'margin-top:4px' }, 'Your browser did not share a location'), el('p', null, 'Type your city in "Find a place" instead.')]) });
phone.addEventListener('change', () => { layout(); if (S.mode === 'week' && !S.waves) weekTime(); });
new ResizeObserver(layout).observe(cardBox);

/* ================= data in ================= */
function load(feed, live) {
  const same = S.sel?.item?.id;
  S.quakes = feed.features.filter(f => f.properties.mag != null).map(f => ({ id: f.properties.url, mag: f.properties.mag, place: f.properties.place || 'Unknown place', time: f.properties.time, url: f.properties.url, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depth: Math.max(0, f.geometry.coordinates[2]) })).sort((a, b) => b.mag - a.mag);
  S.end = feed.metadata?.generated || Date.now();
  S.start = S.end - 7 * DAY;
  S.live = live;
  // A refresh must not disturb what someone is looking at.
  if (same) { const q = S.quakes.find(x => x.id === same); if (q) S.sel.item = q; }
  if (S.mode === 'week') { plotQuakes(); weekPanel(); if (!S.waves && !S.playing) weekTime(); }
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

globe.volcanoes.set(VOLC.map(v => ({ lat: v[2], lon: v[3], r: 8.5, tint: 'volcano', item: v })));
setMode('week', { quiet: true });
layout();
await refresh();
setInterval(refresh, 5 * 60e3);
if (S.quakes[0] && !S.sel && S.mode === 'week') {
  if (phone.matches) globe.flyTo(S.quakes[0].lat, S.quakes[0].lon);
  else { globe.view.lat = S.quakes[0].lat * 0.4; globe.view.lon = G.wrap(S.quakes[0].lon - 60); showQuake(S.quakes[0], { fly: false }); globe.flyTo(S.quakes[0].lat * 0.75, S.quakes[0].lon, 1e9); }
}
(window.requestIdleCallback || setTimeout)(() => loadCities().then(labels.setCities).catch(() => {}));
window.quakeExplorer = { globe, S }; // handy in the console, and for browser checks
