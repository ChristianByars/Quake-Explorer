// TEMPORARY. A panel for comparing three fonts and two globe colours on the real page.
// Once they are picked, this file goes, with its two lines in main.js and the spare fonts in index.html.
import { el } from './dom.js';

const FONTS = {
  'national-park': ['National Park', { font: '"National Park"', sign: '"National Park"', nudge: '0em' }],
  overpass: ['Overpass', { font: 'Overpass', sign: 'Overpass', nudge: '.2em' }],
  barlow: ['Barlow', { font: 'Barlow', sign: '"Barlow Semi Condensed"', nudge: '0em' }],
};
const COLOURS = { true: ['True', 0], rich: ['Rich', 1] };

export function createSwitcher(globe, retype) {
  const at = new URL(location.href), root = document.documentElement;
  const now = { font: at.searchParams.get('font'), colour: at.searchParams.get('colour') };
  if (!(now.font in FONTS)) now.font = 'national-park';
  if (!(now.colour in COLOURS)) now.colour = 'true';
  const group = (key, name, all) => el('div', { role: 'group', 'aria-label': name }, el('b', null, name), ...Object.entries(all).map(([id, [text]]) => el('button', { type: 'button', 'data-key': key, 'data-id': id, onclick: () => { now[key] = id; apply(); } }, text)));
  const box = el('div', { id: 'switcher' }, group('font', 'Font', FONTS), group('colour', 'Globe', COLOURS), el('button.hide', { type: 'button', 'aria-label': 'Hide the comparison panel until the page reloads', onclick: () => box.remove() }, 'Hide'));
  function apply() {
    const { font, sign, nudge } = FONTS[now.font][1];
    root.style.setProperty('--font', font + ', system-ui, sans-serif');
    root.style.setProperty('--sign', sign + ', system-ui, sans-serif');
    root.style.setProperty('--nudge', nudge);
    globe.ground3d.uniforms.rich.value = COLOURS[now.colour][1];
    globe.redraw();
    for (const b of box.querySelectorAll('[data-key]')) b.setAttribute('aria-pressed', String(now[b.dataset.key] === b.dataset.id));
    for (const [k, v] of Object.entries(now)) at.searchParams.set(k, v);
    history.replaceState(null, '', at);
    retype();
  }
  document.head.append(el('style', null, `
    #switcher { position: absolute; left: 96px; bottom: 22px; z-index: 4; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; max-width: calc(100% - 120px); padding: 6px 10px; border: 2px dashed #fbf6ea; border-radius: 4px; background: #14181cee; color: #fbf6ea; font: 600 14px/1 system-ui, sans-serif; }
    #app[data-card=true] #switcher { max-width: calc(100% - 120px - var(--card-w)); }
    #app[data-waves] #switcher { left: 22px; bottom: 82px; }
    #switcher div { display: flex; align-items: center; gap: 4px; }
    #switcher b { margin-right: 4px; font-weight: 700; }
    #switcher button { min-height: 44px; padding: 0 10px; border-radius: 4px; }
    #switcher [aria-pressed=true] { background: #ffc94d; color: #2a1a08; }
    #switcher .hide { text-decoration: underline; }
    @media (max-width: 860px), (max-height: 480px) { #switcher, #app[data-card=true] #switcher { left: 8px; bottom: 52px; max-width: calc(100% - 76px); gap: 0 8px; padding: 2px 6px; font-size: 13px; } #app[data-waves] #switcher { left: 8px; bottom: 72px; } #switcher button { padding: 0 7px; } }`));
  document.getElementById('stage').append(box);
  apply();
}
