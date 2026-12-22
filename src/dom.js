import { magStep } from './geo.js';

export const $ = id => document.getElementById(id);

/** el('p.quiet', {onclick}, 'text', child, ...) */
export function el(spec, props, ...kids) {
  const [tag, ...cls] = spec.split('.');
  const n = document.createElement(tag || 'div');
  if (cls.length) n.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') n.style.cssText = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter(x => x != null && x !== false));
  return n;
}

export const css = name => getComputedStyle(document.documentElement).getPropertyValue('--' + name).trim();

/** A magnitude in its dot's colour. Red needs large text to be readable: keep these at 24 px or more. */
export const mag = M => el('span.mag', { style: `color:var(--${magStep(M)})` }, M.toFixed(1));

export function row(M, title, detail, onclick, current) {
  return el('li', null, el('button', { type: 'button', onclick, 'aria-current': current ? 'true' : null }, mag(M), el('span', null, title, el('small', null, detail))));
}
