// "Find a place": type a city or country, or use your own location.
import { $, el } from './dom.js';

const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Ranks places: whole-name starts first, then word starts, bigger places first. */
export function match(places, text, limit = 7) {
  const q = plain(text.trim());
  if (!q) return [];
  const first = [], later = [];
  for (const p of places) {
    const k = (p.key ??= plain(p.name));
    if (k.startsWith(q)) first.push(p);
    else if (first.length < limit && k.includes(' ' + q)) later.push(p);
    if (first.length >= limit * 3) break;
  }
  first.sort((a, b) => (b.key === q) - (a.key === q));
  return [...first, ...later].slice(0, limit);
}

export function createSearch({ countries, loadCities, onPlace, onError }) {
  const form = $('find'), box = $('find-text'), list = $('find-list'), near = $('near');
  let places = countries.map(([name, lat, lon]) => ({ name, lat, lon, country: true }));
  let found = [], active = 0, loaded = null;

  const load = () => (loaded ??= loadCities().then(rows => {
    places = [...places, ...rows.map(([name, where, lat, lon]) => ({ name, where, lat, lon }))];
    draw();
  }).catch(() => { loaded = null; }));

  function draw() {
    found = match(places, box.value);
    active = Math.min(active, Math.max(0, found.length - 1));
    const typed = box.value.trim().length > 0;
    list.textContent = '';
    found.forEach((p, i) => list.append(el('li', { role: 'option', id: 'find-' + i, 'aria-selected': String(i === active), onpointerdown: e => { e.preventDefault(); choose(p); } }, p.name, el('small', null, p.country ? 'Country' : p.where))));
    if (typed && !found.length) list.append(el('li', null, 'No match. Try a nearby city.'));
    list.hidden = !typed || document.activeElement !== box;
    box.setAttribute('aria-expanded', String(!list.hidden));
    if (found.length) box.setAttribute('aria-activedescendant', 'find-' + active);
    else box.removeAttribute('aria-activedescendant');
  }
  function choose(p) {
    if (!p) return;
    box.value = '';
    box.blur();
    draw();
    onPlace(p);
  }
  box.addEventListener('focus', () => { load(); draw(); });
  box.addEventListener('blur', () => { list.hidden = true; box.setAttribute('aria-expanded', 'false'); });
  box.addEventListener('input', () => { active = 0; draw(); });
  box.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (found.length) { active = (active + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length; draw(); } }
    else if (e.key === 'Escape') { box.value = ''; draw(); box.blur(); }
  });
  form.addEventListener('submit', e => { e.preventDefault(); choose(found[active]); });
  near.addEventListener('click', () => {
    if (!navigator.geolocation) return onError();
    near.textContent = 'Finding you';
    const done = f => x => { near.textContent = 'Near me'; f(x); };
    navigator.geolocation.getCurrentPosition(done(p => onPlace({ name: 'Your location', lat: p.coords.latitude, lon: p.coords.longitude })), done(onError), { timeout: 10000, maximumAge: 6e5 });
  });
  return { load };
}
