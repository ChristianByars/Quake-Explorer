// The time bar: plays and scrubs through the past week, or the part of it that was chosen.

const THICK = 2; // pixels: the line, and each mark on it. styles.css makes the canvas this much wider than the line.

export function createTimeline(root) {
  const canvas = root.querySelector('canvas'), range = root.querySelector('input'), play = root.querySelector('button');
  const now = root.querySelector('output'), days = root.querySelector('.days');
  const css = getComputedStyle(document.documentElement);
  const ink = n => css.getPropertyValue('--' + n).trim();
  let view = null, marks = [], chosen = 1;

  function paint() {
    // The canvas hangs over each end of the line by half a mark, so the first and last are not cut in half.
    const dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth - THICK, h = canvas.clientHeight;
    if (w <= 0) return;
    const wide = Math.round((w + THICK) * dpr), high = Math.round(h * dpr);
    if (canvas.width !== wide || canvas.height !== high) { canvas.width = wide; canvas.height = high; }
    const g = canvas.getContext('2d'), snap = n => Math.round(n * dpr) / dpr, floor = h - THICK;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w + THICK, h);
    const x = at => snap(at * w);
    const draw = (from, to, list, colour) => {
      g.fillStyle = colour;
      g.fillRect(x(from), floor, x(to) - x(from) + THICK, THICK);
      for (const m of list) { const tall = snap(m.tall * floor); g.fillRect(x(m.at), floor - tall, THICK, tall); }
    };
    draw(chosen, 1, marks.filter(m => m.at > chosen), ink('panel-line'));
    draw(0, chosen, marks.filter(m => m.at <= chosen), ink('ink'));
  }
  function layDays() {
    days.textContent = '';
    let edge = -1e9;
    const w = days.clientWidth;
    for (const day of view.days) {
      const s = document.createElement('span');
      s.textContent = day.text;
      days.append(s);
      const x = day.at * w + 4;
      if (x < edge + 10) { s.remove(); continue; }
      s.style.left = x + 'px';
      edge = x + s.offsetWidth;
    }
  }
  new ResizeObserver(() => { if (view) { layDays(); paint(); } }).observe(canvas);
  range.addEventListener('input', () => view?.scrub(range.value / 1000));
  play.addEventListener('click', () => view?.play());

  return {
    /** view: { name, days: [{at, text}], scrub(v), play() } */
    show(next) { view = next; range.setAttribute('aria-label', next.name); layDays(); },
    /** One mark per quake: [{at, tall}], both from 0 to 1. */
    marks(list) { marks = list; paint(); },
    set(v, text) { chosen = v; range.value = Math.round(v * 1000); range.setAttribute('aria-valuetext', text); if (now.textContent !== text) now.textContent = text; paint(); },
    playing(on, label = on ? 'Pause' : 'Play') { play.dataset.on = on; play.querySelector('span').textContent = label; },
    paint,
    /** Places the words under the bar again, for when the font has changed. */
    lay() { if (view) layDays(); },
  };
}
