// The time bar. One control for the week and for waves.
import { el } from './dom.js';

/** Puts running seconds in a box of fixed width, so the words after them stay still in a font whose digits differ in width. */
const boxSeconds = text => text.split(/(\d\d)(?= s )/).map((t, i) => (i % 2 ? el('span', null, t) : t));

export function createTimeline(root) {
  const canvas = root.querySelector('canvas'), range = root.querySelector('input'), play = root.querySelector('button');
  const now = root.querySelector('output'), marks = root.querySelector('.marks');
  const css = getComputedStyle(document.documentElement);
  const ink = n => css.getPropertyValue('--' + n).trim();
  let view = null;

  function paint() {
    if (!view) return;
    const dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = w * dpr; canvas.height = h * dpr; }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const x = v => v * w, at = range.value / 1000;
    if (view.trace) {
      const trace = view.trace(Math.ceil(w));
      const line = (from, to, colour, width) => {
        if (to <= from) return;
        g.beginPath();
        for (let i = Math.floor(from * w); i <= Math.ceil(to * w); i++) { const y = h / 2 + (trace[i] || 0) * h * 0.47; i === Math.floor(from * w) ? g.moveTo(i, y) : g.lineTo(i, y); }
        g.strokeStyle = colour; g.lineWidth = width; g.lineJoin = 'round'; g.stroke();
      };
      line(at, 1, ink('panel-line'), 1.4);
      line(0, at, ink('ink'), 1.6);
    } else {
      g.lineCap = 'round';
      for (const [to, colour, width] of [[1, ink('panel-line'), 6], [at, ink('ink'), 6]]) {
        g.beginPath(); g.moveTo(3, h / 2); g.lineTo(Math.max(3, x(to) - 3), h / 2); g.strokeStyle = colour; g.lineWidth = width; g.stroke();
      }
      for (const m of view.marks) { g.beginPath(); g.arc(Math.min(w - 6, Math.max(6, x(m.at))), h / 2, 6, 0, 7); g.fillStyle = m.at <= at + 1e-3 ? ink('go') : ink('panel'); g.fill(); g.lineWidth = 2; g.strokeStyle = ink('ink'); g.stroke(); }
    }
  }
  function layMarks() {
    marks.textContent = '';
    let edge = -1e9;
    const w = marks.clientWidth;
    for (const m of view.marks) {
      const s = document.createElement('span');
      s.textContent = m.text;
      marks.append(s);
      const half = s.offsetWidth / 2, x = m.start ? m.at * w + 4 : Math.min(w - half * 2, Math.max(0, m.at * w - half));
      if (x < edge + 10) { s.remove(); continue; }
      s.style.left = x + 'px';
      edge = x + half * 2;
    }
  }
  new ResizeObserver(() => { if (view) { layMarks(); paint(); } }).observe(canvas);
  range.addEventListener('input', () => { view?.scrub(range.value / 1000); paint(); });
  play.addEventListener('click', () => view?.play());

  return {
    /** view: { name, marks: [{at, text}], trace?(width), scrub(v), play() } */
    show(next) { view = next; range.setAttribute('aria-label', next.name); layMarks(); paint(); },
    set(v, text) { range.value = Math.round(v * 1000); range.setAttribute('aria-valuetext', text); if (now.textContent !== text) now.replaceChildren(...boxSeconds(text)); paint(); },
    playing(on, label = on ? 'Pause' : 'Play') { play.dataset.on = on; play.querySelector('span').textContent = label; },
    paint,
    /** Places the words under the bar again, for when the font has changed. */
    lay() { if (view) layMarks(); },
  };
}
