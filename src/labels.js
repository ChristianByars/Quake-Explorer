// Names on the globe. Pinned labels win; the rest fill whatever room is left.
import { css } from './dom.js';

const SEAS = [
  ['Pacific Ocean', 5, -150], ['Pacific Ocean', 22, 165], ['Atlantic Ocean', 30, -42], ['Atlantic Ocean', -22, -18],
  ['Indian Ocean', -22, 80], ['Southern Ocean', -61, 110], ['Southern Ocean', -60, -120], ['Arctic Ocean', 84, 0],
].map(([text, lat, lon]) => ({ text, lat, lon, cls: 'sea', from: 0 }));

/** Weight and size of each kind of name, as in styles.css. */
const TYPE = { land: '600 13px ', city: '500 13px ', sea: '500 14.5px ', pin: '500 15px ' };

const PIN = 30; // pixels: how tall a pin is, as in styles.css
const REACH = 8; // pixels: how far above and below itself a pin can be pressed, as in styles.css

export function createLabels(host, globe, { countries }) {
  const base = [
    ...SEAS,
    ...countries.map(([text, lat, lon, z]) => ({ text, lat, lon, cls: 'land', from: z - 0.35 })),
  ];
  let cities = [], pinned = [], last = 0, queued = 0;
  const live = new Map();
  const pen = document.createElement('canvas').getContext('2d');
  const widths = new Map();
  const width = (text, kind) => {
    const k = kind + text;
    if (!widths.has(k)) { pen.font = TYPE[kind] + css('font'); widths.set(k, pen.measureText(text).width); }
    return widths.get(k);
  };

  function node(l) {
    if (live.has(l)) return live.get(l);
    const n = document.createElement(l.click ? 'button' : 'div');
    n.className = 'label ' + l.cls;
    n.append(l.text);
    if (l.click) { n.type = 'button'; n.tabIndex = -1; n.addEventListener('click', l.click); }
    host.append(n);
    live.set(l, n);
    return n;
  }
  /** How far a pin's top edge is below its place. It clears the dot, however big it is, and goes above it when `l.above` is set. */
  const drop = l => { const gap = l.under ? l.under * globe.dotZoom() + 5 : 10; return l.above ? -gap - PIN : gap; };
  const move = (n, p, l) => { n.style.transform = `translate(${p.x.toFixed(1)}px,${(p.y + (l.cls.startsWith('pin') ? drop(l) : 0)).toFixed(1)}px)`; };

  /** Few country names when the whole Earth is in view, more on the way in, and no limit once 4,000 km or less is showing. */
  const most = km => (km >= 9000 ? 12 : km <= 4000 ? Infinity : Math.round(12 + ((9000 - km) / 5000) * 48));

  function choose() {
    if (globe.landing) return;
    const { W, H, inset } = globe.size();
    const box = [inset.left + 6, inset.top + 6, W - inset.right - 6, H - inset.bottom - 6];
    const zoom = Math.log2((globe.pxPerDegree() * 360) / 256);
    // Nothing hides under a button or the colour key.
    const from = host.getBoundingClientRect();
    const taken = [...document.querySelectorAll('#zoom, #find, #key')].filter(n => n.offsetParent).map(n => { const r = n.getBoundingClientRect(); return [r.left - from.left, r.top - from.top, r.right - from.left, r.bottom - from.top]; });
    const keep = new Set(), said = new Set();
    // Nor does a name cover another pin's dot.
    const dots = pinned.filter(l => l.under).flatMap(l => { const p = globe.project(l.lat, l.lon), d = l.under * globe.dotZoom(); return p ? [{ l, x: p.x, y: p.y, d }] : []; });
    const tryOne = l => {
      const pin = l.cls.startsWith('pin'), p = globe.project(l.lat, l.lon, pin ? 0.02 : 0.22);
      if (!p || (l.cls === 'sea' && said.has(l.text))) return;
      const w = width(l.text, l.cls.split(' ')[0]) + (pin ? 24 : 6), h = pin ? PIN : 17, left = p.x - w / 2;
      // A sea's name must not hang over the edge of the globe.
      if (l.cls === 'sea' && !(globe.ground(left - 6, p.y) && globe.ground(left + w + 6, p.y))) return;
      const reach = pin ? REACH : 2;
      const fits = r => r[0] >= box[0] && r[1] >= box[1] && r[2] <= box[2] && r[3] <= box[3]
        && !taken.some(t => r[0] < t[2] + 4 && r[2] + 4 > t[0] && r[1] < t[3] + 2 && r[3] + 2 > t[1])
        && !dots.some(o => o.l !== l && r[0] < o.x + o.d + 4 && r[2] + 4 > o.x - o.d && r[1] < o.y + o.d + reach && r[3] + reach > o.y - o.d);
      const at = top => [left, top, left + w, top + h];
      let r;
      if (pin) {
        l.above = false;
        r = at(p.y + drop(l));
        if (!fits(r)) { l.above = true; r = at(p.y + drop(l)); }
      } else r = at(p.y - h / 2);
      if (!fits(r)) return;
      taken.push(r);
      said.add(l.text);
      keep.add(l);
      move(node(l), p, l);
    };
    pinned.forEach(tryOne);
    let room = most((Math.min(W - inset.left - inset.right, H - inset.top - inset.bottom) / globe.pxPerDegree()) * 111.2);
    for (const l of base) {
      if (zoom < l.from || (l.cls === 'land' && !room)) continue;
      const k = keep.size;
      tryOne(l);
      if (l.cls === 'land') room -= keep.size - k;
    }
    let n = 0;
    if (zoom > 4.2) for (const c of cities) { if (n > 60) break; if (zoom - 0.9 >= c.from && !pinned.some(p => p.text.startsWith(c.text))) { const k = keep.size; tryOne(c); n += keep.size - k; } }
    for (const [l, n] of live) if (!keep.has(l)) { n.remove(); live.delete(l); }
  }
  function follow() {
    for (const [l, n] of live) {
      const p = globe.project(l.lat, l.lon);
      n.style.visibility = p ? '' : 'hidden';
      if (p) move(n, p, l);
    }
  }
  function drawn(now) {
    if (globe.landing) return;
    host.style.opacity = globe.shown; // names fade in with the lines and dots
    follow();
    clearTimeout(queued);
    if (now - last > 160) { last = now; choose(); }
    else queued = setTimeout(() => { last = performance.now(); choose(); }, 170);
  }
  return {
    drawn,
    /** Measures every name again. Until a font has loaded, the widths are another font's. */
    retype() { widths.clear(); choose(); },
    setCities(rows) { cities = rows.filter(r => r[5] <= 9).map(([text, , lat, lon, , z]) => ({ text, lat, lon, cls: 'city', from: z })).sort((a, b) => a.from - b.from); },
    pin(list) { pinned = list.map(l => ({ ...l, cls: 'pin ' + (l.cls || '') })); choose(); },
  };
}
