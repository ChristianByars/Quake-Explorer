// Names on the globe. Pinned labels win; the rest fill whatever room is left.
import { css } from './dom.js';

const SEAS = [
  ['Pacific Ocean', 5, -150], ['Pacific Ocean', 22, 165], ['Atlantic Ocean', 30, -42], ['Atlantic Ocean', -22, -18],
  ['Indian Ocean', -22, 80], ['Southern Ocean', -61, 110], ['Southern Ocean', -60, -120], ['Arctic Ocean', 84, 0],
].map(([text, lat, lon]) => ({ text, lat, lon, cls: 'sea', from: 0 }));

/** Weight and size of each kind of name, as in styles.css. */
const TYPE = { land: '700 13px ', city: '500 13px ', sea: '500 14.5px ', pin: '600 15px ' };

export function createLabels(host, globe, { countries }) {
  const base = [
    ...SEAS,
    ...countries.map(([text, lat, lon, z]) => ({ text, lat, lon, cls: 'land', from: z - 0.35 })),
  ];
  let cities = [], pinned = [], onFace = [], last = 0, queued = 0;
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
    if (l.swatch) { const i = document.createElement('i'); i.style.background = l.swatch; n.append(i); }
    n.append(l.text);
    if (l.click) { n.type = 'button'; n.tabIndex = -1; n.addEventListener('click', l.click); }
    host.append(n);
    live.set(l, n);
    return n;
  }
  /** Pins hang below their dot, however big it is. */
  const drop = l => (l.under ? l.under * globe.dotZoom() + 5 : 10);
  const move = (n, p, l) => { n.style.transform = `translate(${p.x.toFixed(1)}px,${(p.y + (l.cls.startsWith('pin') ? drop(l) : 0)).toFixed(1)}px)`; };

  /** Few country names when the whole Earth is in view, more on the way in, and no limit once 4,000 km or less is showing. */
  const most = km => (km >= 9000 ? 12 : km <= 4000 ? Infinity : Math.round(12 + ((9000 - km) / 5000) * 48));

  function choose() {
    if (globe.landing) return;
    const { W, H, inset } = globe.size();
    const box = [inset.left + 6, inset.top + 6, W - inset.right - 6, H - inset.bottom - 6];
    const zoom = Math.log2((globe.pxPerDegree() * 360) / 256);
    // Nothing hides under a button.
    const from = host.getBoundingClientRect();
    const taken = [...host.parentElement.querySelectorAll('#zoom, #find, #back')].filter(n => n.offsetParent).map(n => { const r = n.getBoundingClientRect(); return [r.left - from.left, r.top - from.top, r.right - from.left, r.bottom - from.top]; });
    const keep = new Set(), said = new Set();
    const tryOne = l => {
      const pin = l.cls.startsWith('pin'), p = globe.project(l.lat, l.lon, pin ? 0.02 : 0.22);
      if (!p || (l.cls === 'sea' && said.has(l.text))) return;
      const w = width(l.text, l.cls.split(' ')[0]) + (pin ? (l.swatch ? 45 : 25) : 6), h = pin ? 30 : 17;
      const top = p.y + (pin ? drop(l) : -h / 2), left = p.x - w / 2;
      const r = [left, top, left + w, top + h];
      // A sea's name must not hang over the edge of the globe.
      if (l.cls === 'sea' && !(globe.ground(left - 6, p.y) && globe.ground(left + w + 6, p.y))) return;
      if (r[0] < box[0] || r[1] < box[1] || r[2] > box[2] || r[3] > box[3]) return;
      if (taken.some(t => r[0] < t[2] + 4 && r[2] + 4 > t[0] && r[1] < t[3] + 2 && r[3] + 2 > t[1])) return;
      taken.push(r);
      if (l.under) { const d = l.under * globe.dotZoom(); taken.push([p.x - d, p.y - d, p.x + d, p.y + d]); }
      said.add(l.text);
      keep.add(l);
      move(node(l), p, l);
    };
    pinned.forEach(tryOne);
    if (!globe.slice.to) {
      let room = most((Math.min(W - inset.left - inset.right, H - inset.top - inset.bottom) / globe.pxPerDegree()) * 111.2);
      for (const l of base) {
        if (zoom < l.from || (l.cls === 'land' && !room)) continue;
        const k = keep.size;
        tryOne(l);
        if (l.cls === 'land') room -= keep.size - k;
      }
      let n = 0;
      if (zoom > 4.2) for (const c of cities) { if (n > 60) break; if (zoom - 0.9 >= c.from && !pinned.some(p => p.text.startsWith(c.text))) { const k = keep.size; tryOne(c); n += keep.size - k; } }
    }
    for (const [l, n] of live) if (!keep.has(l) && !l.at) { n.remove(); live.delete(l); }
  }
  function follow() {
    const { W, inset } = globe.size();
    let tagged = null;
    for (const [l, n] of live) {
      const p = l.at ? l.at() : globe.project(l.lat, l.lon);
      n.style.visibility = p ? '' : 'hidden';
      if (!p) continue;
      if (l.tag) {
        p.x = Math.min(p.x, W - inset.right - n.offsetWidth - 22);
        if (tagged && Math.abs(tagged.x - p.x) < 90 && Math.abs(tagged.y - p.y) < 30) p.y = tagged.y + 30;
        tagged = p;
      }
      move(n, p, l);
    }
  }
  function drawn(now) {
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
    /** Labels that sit on the cut face. `at` gives their screen position, or null to hide. */
    face(list) {
      for (const l of onFace) { live.get(l)?.remove(); live.delete(l); }
      onFace = list.map(l => ({ ...l, cls: 'face ' + (l.cls || '') }));
      onFace.forEach(node);
      follow();
    },
  };
}
