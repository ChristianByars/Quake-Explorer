// The search box and the "Near me" button beside it. What a search finds is up to src/results.js.
import { $ } from './dom.js';

const PAUSE = 500; // ms without typing before the globe turns

/**
 * - `onText(text)`: the text changed
 * - `onPause()`: and then rested for a moment
 * - `onNear(place)` and `onRefused()`: what came of "Near me"
 */
export function createSearch({ onText, onPause, onNear, onRefused }) {
  const box = $('find-text'), wipe = $('find-clear'), near = $('near');
  let text = '', timer = 0;

  const settle = () => { clearTimeout(timer); timer = 0; };
  function changed() {
    wipe.hidden = !box.value;
    if (box.value.trim() === text) return;
    text = box.value.trim();
    settle();
    onText(text);
    if (text) timer = setTimeout(() => { settle(); onPause(); }, PAUSE);
  }
  function clear() {
    box.value = '';
    changed();
  }
  box.addEventListener('input', changed);
  box.addEventListener('keydown', e => { if (e.key === 'Escape' && box.value) { e.preventDefault(); clear(); } });
  wipe.addEventListener('click', () => { clear(); box.focus(); });
  $('find').addEventListener('submit', e => {
    e.preventDefault();
    if (timer) { settle(); onPause(); }
    if (matchMedia('(pointer: coarse)').matches) box.blur(); // puts the keyboard on the screen away
  });
  near.addEventListener('click', () => {
    if (!navigator.geolocation) return onRefused();
    near.textContent = 'Finding you';
    const done = f => x => { near.textContent = 'Near me'; f(x); };
    navigator.geolocation.getCurrentPosition(done(p => onNear({ name: 'Your location', lat: p.coords.latitude, lon: p.coords.longitude })), done(onRefused), { timeout: 10000, maximumAge: 6e5 });
  });
  return {
    clear,
    /** Leaves the globe where it is after all. */
    settle,
  };
}
