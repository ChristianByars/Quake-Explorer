// Eruption replays: the drifting ash on the globe and the side view in the card.
import { D, RE, dir, wrap, ahead } from './geo.js';

const HEIGHT_STRETCH = 15; // ash columns are drawn this much taller so they show from space

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const GRAINS = Array.from({ length: 4000 }, () => [rnd(), rnd(), rnd(), rnd()]);

/** Early hours matter most, so the time bar runs on a cube-root scale. */
export const toHours = (e, v) => e.dur * v ** 3;
export const toValue = (e, h) => Math.cbrt(Math.max(0, h) / e.dur);
export const stepAt = (e, h) => e.steps.reduce((k, s, i) => (s.t <= h ? i : k), 0);

export function whenText(h) {
  if (h < 1 / 60) return 'Start';
  if (h < 1) return Math.round(h * 60) + ' min';
  return h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' days';
}

/** Where the wind has carried something. `arc` winds curve with the globe; the rest hold their compass bearing. */
function carried(e, along, side) {
  const { b, arc } = e.ash;
  if (arc) {
    const [lat, lon] = ahead(e.lat, e.lon, b, along);
    return side ? [lat - (side * Math.sin(b * D)) / RE / D, lon + (side * Math.cos(b * D)) / RE / D / Math.max(0.2, Math.cos(lat * D))] : [lat, lon];
  }
  const lat = Math.max(-85, Math.min(85, e.lat + (along * Math.cos(b * D) - side * Math.sin(b * D)) / RE / D));
  return [lat, e.lon + (along * Math.sin(b * D) + side * Math.cos(b * D)) / RE / D / Math.max(0.2, Math.cos(((e.lat + lat) / 2) * D))];
}
/** How far the middle of the cloud has gone, in km. */
const gone = (e, h) => { const out = Math.max(0, h - e.ash.t0); return Math.max(0, out - Math.min(out, e.ash.dt) / 2) * e.ash.v; };
/** Puffs swell as the cloud thins out, so it still reads as one cloud. */
export const swell = (e, h) => 1 + Math.min(2.2, (gone(e, h) / RE) * 0.8);

export function fillAsh(e, h, cloud, hot) {
  const a = e.ash, top = (e.plume * HEIGHT_STRETCH) / RE;
  return (pos, col, n) => {
    for (let i = 0; i < n; i++) {
      const [ra, rb, rc, rd] = GRAINS[i], age = h - (a.t0 + a.dt * (i / n)), o = i * 3;
      if (age < 0) { pos[o] = pos[o + 1] = pos[o + 2] = 0; continue; }
      const rise = 0.25, up = age < rise ? top * (age / rise) * (0.6 + 0.4 * ra) : top * (0.75 + 0.25 * ra);
      const drift = Math.max(0, age - rise), along = drift * a.v * (0.6 + 0.8 * rb), side = (rc + rd - 1) * a.sp * Math.sqrt(drift) * 130;
      const [lat, lon] = carried(e, along, side);
      const p = dir(lat, lon + (age < rise ? (rd - 0.5) * 0.15 : 0), 1.012 + up), heat = Math.max(0, 1 - age / 0.5), tone = 0.8 + 0.35 * rb;
      for (let j = 0; j < 3; j++) { pos[o + j] = p[j]; col[o + j] = cloud[j] * tone * (1 - heat) + hot[j] * heat; }
    }
  };
}

/** Where to look: beside the volcano at first, then with the cloud once it has gone too far to share a view. */
export function lookAt(e, h, near) {
  const km = gone(e, h), far = Math.min(1, Math.max(0, (km / RE - 0.35) / 0.8));
  const [lat, lon] = carried(e, km * (0.45 + 0.55 * far * far * (3 - 2 * far)), 0);
  return { lat: Math.max(-70, Math.min(70, lat)), lon: wrap(lon), km: Math.max(near, km * 1.5) };
}

export function drawSide(canvas, E, h, ink) {
  const k = stepAt(E, h), fx = E.steps[k].fx, since = h - E.steps[k].t;
  const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(canvas.clientWidth * dpr), H = Math.round(W / 1.12);
  if (!W) return;
  if (canvas.width !== W) { canvas.width = W; canvas.height = H; }
  const g = canvas.getContext('2d'), u = W / 600, fz = dpr, top = 24 * u, ground = H - 70 * u;
  const y = km => ground - ((ground - top) * km) / 62, axis = W;
  const path = (f, fill, stroke, a = 1) => {
    g.globalAlpha = a; g.beginPath(); f(); g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 2 * u; g.lineJoin = 'round'; g.stroke(); }
    g.globalAlpha = 1;
  };
  const say = (s, x, yy, col = '#fff', back = ink('outline')) => {
    g.font = `600 ${13 * fz}px "Atkinson Hyperlegible Next",sans-serif`; g.textAlign = 'left'; g.lineJoin = 'round';
    x = Math.min(x, W - g.measureText(s).width - 6 * fz);
    g.lineWidth = 5 * fz; g.strokeStyle = back; g.strokeText(s, x, yy); g.fillStyle = col; g.fillText(s, x, yy);
  };
  // Sky in three layers, each with its real height.
  g.fillStyle = ink('outline'); g.fillRect(0, 0, W, H);
  g.fillStyle = ink('strato'); g.fillRect(0, y(50), W, y(12) - y(50));
  g.fillStyle = ink('sky'); g.fillRect(0, y(12), W, ground - y(12));
  g.font = `${12 * fz}px "Atkinson Hyperlegible Next",sans-serif`; g.textAlign = 'right';
  for (const km of [10, 20, 30, 40, 50, 60]) {
    const c = km === 10 ? ink('outline') : '#fff';
    g.fillStyle = c; g.globalAlpha = 0.75; g.fillText(km + ' km', W - 8 * fz, y(km) + 4 * fz); g.globalAlpha = 0.22; g.fillRect(0, y(km), W - 50 * fz, Math.max(1, u)); g.globalAlpha = 1;
  }
  g.textAlign = 'left'; g.fillStyle = '#fff'; g.globalAlpha = 0.75; g.fillText('Stratosphere', 10 * fz, y(47)); g.globalAlpha = 1;
  g.strokeStyle = ink('accent'); g.setLineDash([7 * u, 6 * u]); g.lineWidth = 2 * u;
  g.beginPath(); g.moveTo(0, y(11)); g.lineTo(axis, y(11)); g.stroke(); g.setLineDash([]);

  const cx = W * 0.56, mh = 104 * u, base = 140 * u, rock = ink('rock'), edge = ink('outline');
  const sea = E.shape === 'sea';
  g.fillStyle = rock; g.fillRect(0, ground + (sea ? 20 * u : 0), W, H);
  if (sea) { g.fillStyle = ink('sea'); g.fillRect(0, ground - 8 * u, W, 30 * u); }
  const gone = (E.id === 'sh' && (k > 0 || h > 0.005)) || (E.id === 'pi' && k >= 2);
  const shape = sea ? [[-30, 12 * u], [30, 12 * u]]
    : E.id === 'sh' && gone ? [[-22, mh * 0.86], [-6, mh * 0.78], [50, mh * 0.42]]
    : E.id === 'pi' && gone ? [[-30, mh * 0.8], [-16, mh * 0.66], [16, mh * 0.66], [30, mh * 0.8]]
    : [[-14, mh], [14, mh]];
  const foot = ground + (sea ? 20 * u : 0), vent = ground - (sea ? 12 * u : gone ? mh * (E.id === 'sh' ? 0.78 : 0.66) : mh);
  const smoke = ink('ash');
  if (fx.includes('plume')) {
    const first = E.steps.findIndex(s => s.fx.includes('plume')) === k, tall = E.plume * (first ? Math.min(1, since / 0.25 + 0.12) : 1), yt = y(tall);
    path(() => {
      g.moveTo(cx - 10 * u, vent); g.bezierCurveTo(cx - 34 * u, (vent + yt) / 2, cx - 26 * u, yt + 30 * u, cx - 62 * u, yt + 10 * u);
      g.quadraticCurveTo(cx - 10 * u, yt - 26 * u, cx + 165 * u, yt + 4 * u); g.quadraticCurveTo(cx + 66 * u, yt + 34 * u, cx + 27 * u, yt + 38 * u);
      g.bezierCurveTo(cx + 25 * u, (vent + yt) / 2, cx + 18 * u, vent, cx + 10 * u, vent);
    }, smoke, edge);
    say(Math.round(tall) + ' km high', cx + 48 * u, Math.max(top + 16 * u, yt - 14 * u));
  }
  path(() => { g.moveTo(cx - base, foot); for (const [x, up] of shape) g.lineTo(cx + x * u, ground - up); g.lineTo(cx + base, foot); }, rock, edge);
  if (E.shape === 'ice') path(() => { g.moveTo(cx - 75 * u, ground - mh * 0.5); g.lineTo(cx - 14 * u, ground - mh); g.lineTo(cx + 14 * u, ground - mh); g.lineTo(cx + 75 * u, ground - mh * 0.5); g.quadraticCurveTo(cx, ground - mh * 0.6, cx - 75 * u, ground - mh * 0.5); }, ink('ice'), edge);
  if (!sea) { g.fillStyle = edge; g.fillRect(0, ground, W, 2 * u); }
  if (fx.includes('slide')) { const p = Math.min(1, (since / 0.02) * 0.7 + 0.3); path(() => g.ellipse(cx + (60 + 110 * p) * u, ground - 6 * u, (40 + 50 * p) * u, 12 * u, 0, 0, 7), ink('land'), edge); if (!fx.includes('blast')) say('Landslide', cx + (90 * p + 20) * u, ground - 26 * u, edge, ink('sky')); }
  if (fx.includes('blast')) { const p = Math.min(1, since / 0.1 + 0.25); path(() => { g.moveTo(cx, vent); g.quadraticCurveTo(cx + 140 * u * p, vent - 50 * u, cx + 270 * u * p, ground - 30 * u); g.lineTo(cx + 270 * u * p, ground); g.lineTo(cx + 30 * u, ground); }, smoke, edge, 0.9); say('Sideways blast', cx + 90 * u, vent - 44 * u); }
  say('Airliners, 11 km', 10 * fz, y(11) - 7 * fz, ink('accent'), ink('strato'));
  if (fx.includes('pyro')) { for (const s of [-1, 1]) path(() => { g.moveTo(cx + s * 8 * u, vent); g.quadraticCurveTo(cx + s * 70 * u, ground - 30 * u, cx + s * (base + 30 * u), ground - 3 * u); g.lineTo(cx + s * (base - 10 * u), ground); g.quadraticCurveTo(cx + s * 50 * u, ground - 16 * u, cx, vent + 6 * u); }, ink('seam'), null, 0.9); say('Hot ash flows', 10 * fz, ground - 34 * u, edge, ink('sky')); }
  const stream = (fill, s, text) => { path(() => { g.moveTo(cx + s * base * 0.5, ground); g.lineTo(s > 0 ? W : 0, ground); g.lineTo(s > 0 ? W : 0, ground + 14 * u); g.lineTo(cx + s * base * 0.5, ground + 9 * u); }, fill, null); say(text, s > 0 ? cx + base * 0.7 : 10 * fz, ground + 40 * u, '#fff', rock); };
  if (fx.includes('lahar')) stream(ink('mantle-low'), 1, 'Mudflows');
  if (fx.includes('flood')) stream(ink('water'), -1, 'Meltwater floods');
  if (fx.includes('rain')) { g.strokeStyle = ink('water'); g.lineWidth = 2 * u; g.globalAlpha = 0.8; const drop = ground - y(9); for (let i = 0; i < 70; i++) { const x = (i * 53) % W, yy = y(9) + ((i * 37 + h * 900) % drop); g.beginPath(); g.moveTo(x, yy); g.lineTo(x - 6 * u, yy + 14 * u); g.stroke(); } g.globalAlpha = 1; say('Typhoon rain', W * 0.62, y(17), ink('water')); }
  if (fx.includes('tsunami')) { g.strokeStyle = ink('water'); g.lineWidth = 3 * u; for (const s of [-1, 1]) for (let j = 0; j < 3; j++) { const x = cx + s * (50 + ((h * 2400 + j * 70) % 200)) * u; g.beginPath(); g.moveTo(x - 14 * u, ground - 8 * u); g.quadraticCurveTo(x, ground - 24 * u, x + 14 * u, ground - 8 * u); g.stroke(); } say('Tsunami', cx + 70 * u, ground + 46 * u, '#fff', rock); }
}
