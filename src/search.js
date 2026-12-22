// The search box with its list of places to pick, and the "Near me" button. Which places there are is up to src/results.js.
import { $, el } from './dom.js';

/**
 * - `find(text)`: the places for a text, as `options` in src/results.js gives them, and the `note` to show when there are none
 * - `onType()`: someone is typing. Nothing is picked yet
 * - `onPick(place)` and `onClear()`: a place was picked, or the picked one was cleared
 * - `onNear(place)` and `onRefused()`: what came of "Near me"
 * - `say(text)`: tells a screen reader
 */
export function createSearch({ find, onType, onPick, onClear, onNear, onRefused, say }) {
  const box = $('find-text'), wipe = $('find-clear'), near = $('near'), sheet = $('options'), list = $('places'), none = $('no-place');
  const touch = matchMedia('(pointer: coarse)');
  let picked = '', open = false, shown = [], lit = 0; // the picked place's name, the places in the list, and the highlighted one

  const quakes = n => (n === null ? '' : `, ${n || 'no'} quake${n === 1 ? '' : 's'}`);
  function option(p, i) {
    // An area can have the same name as a country, like the two Georgias.
    const detail = p.where || (p.kind === 'area' && shown.some(o => o.kind === 'country' && o.name === p.name) ? 'Area named by USGS' : '');
    return el('li', { id: 'place-' + i, role: 'option', 'aria-label': p.name + (detail && ', ' + detail) + quakes(p.count), onclick: () => pick(p) },
      el('span', null, p.name, detail && el('small', null, detail)), el('span.many', null, p.count === null ? '' : p.count || 'none'));
  }
  function light(i) {
    lit = i;
    [...list.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
    if (!shown.length) return box.removeAttribute('aria-activedescendant');
    box.setAttribute('aria-activedescendant', 'place-' + i);
    list.children[i].scrollIntoView({ block: 'nearest' });
  }
  /** Fills the list for the text in the box. `keep` leaves the highlight on the same place. */
  function draw(keep) {
    const was = keep && shown[lit], { places, note } = find(box.value);
    shown = places;
    open = true;
    sheet.hidden = false;
    list.replaceChildren(...shown.map(option));
    list.hidden = !shown.length;
    none.hidden = !!shown.length;
    none.textContent = note;
    box.setAttribute('aria-expanded', String(!!shown.length));
    if (!keep) sheet.scrollTop = 0;
    light(Math.max(0, was ? shown.findIndex(p => p.kind === was.kind && p.name === was.name && p.lat === was.lat && p.lon === was.lon) : 0));
    say(shown.length ? `${shown.length} place${shown.length === 1 ? '' : 's'} to pick from.` : note);
  }
  function shut() {
    open = false;
    shown = [];
    sheet.hidden = true;
    list.replaceChildren();
    box.setAttribute('aria-expanded', 'false');
    box.removeAttribute('aria-activedescendant');
  }
  function write(name) {
    box.value = name;
    wipe.hidden = !name;
  }
  /** Closes the list and puts back the name of the picked place. */
  function leave() {
    if (open) shut();
    if (box.value !== picked) write(picked);
  }
  function pick(p) {
    picked = p.name;
    leave();
    onPick(p);
    if (touch.matches) box.blur(); // puts the keyboard on the screen away
    else box.select(); // so that typing starts on another place
  }
  function clear() {
    const had = picked;
    picked = '';
    leave();
    if (had) onClear();
  }

  // Coming back to the box selects the picked name, so that typing starts on another place. A second press puts the caret in it.
  let back = false;
  box.addEventListener('focus', () => { back = !!picked; if (back) box.select(); });
  box.addEventListener('click', () => { if (back && box.value === picked) box.select(); back = false; });
  box.addEventListener('input', () => {
    onType();
    if (!box.value) return clear();
    wipe.hidden = false;
    if (box.value.trim()) draw(); else shut();
  });
  box.addEventListener('keydown', e => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && shown.length) light((lit + step + shown.length) % shown.length);
    else if (e.key === 'Escape' && box.value) open || box.value !== picked ? leave() : clear();
    else return;
    e.preventDefault();
  });
  $('find').addEventListener('submit', e => {
    e.preventDefault();
    if (shown.length) pick(shown[lit]);
    else if (!open && touch.matches) box.blur();
  });
  // A press on the X or on the list leaves the focus, and the keyboard on a phone, where it is.
  for (const n of [wipe, sheet]) n.addEventListener('mousedown', e => e.preventDefault());
  wipe.addEventListener('click', () => { clear(); box.focus(); });
  box.parentNode.addEventListener('focusout', e => {
    // Going to another window and back changes nothing.
    if (!box.parentNode.contains(e.relatedTarget) && document.activeElement !== box) leave();
  });
  // Not every press takes the focus away, least of all on a phone.
  document.addEventListener('pointerdown', e => {
    if (open && !box.parentNode.contains(e.target) && !sheet.contains(e.target)) { leave(); box.blur(); }
  }, true);
  // How much of the page the keyboard on a phone leaves in view.
  const seen = window.visualViewport, measure = () => sheet.style.setProperty('--seen', seen.height + 'px');
  if (seen) { measure(); seen.addEventListener('resize', measure); }

  near.addEventListener('click', () => {
    if (!navigator.geolocation) return onRefused();
    near.textContent = 'Finding you';
    const done = f => x => { near.textContent = 'Near me'; f(x); };
    navigator.geolocation.getCurrentPosition(done(p => onNear({ name: 'Your location', lat: p.coords.latitude, lon: p.coords.longitude })), done(onRefused), { timeout: 10000, maximumAge: 6e5 });
  });
  return {
    clear, leave,
    /** Looks the places up again, when what is known about them has changed. */
    refresh() { if (open) draw(true); },
    get open() { return open; },
  };
}
