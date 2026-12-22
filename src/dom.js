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

/** A magnitude whose letters widen and thicken as the quake gets bigger. */
export const mag = (M, tag = 'span') => el(tag + '.mag', { style: `--m:${Math.min(1, Math.max(0, (M - 2.5) / 7)).toFixed(3)}` }, M.toFixed(1));

export function row(M, title, detail, onclick, current) {
  return el('li', null, el('button', { type: 'button', onclick, 'aria-current': current ? 'true' : null }, mag(M), el('span', null, title, el('small', null, detail))));
}
