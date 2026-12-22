// The 3D globe: drawing, moving around and picking.
import * as THREE from 'three';
import { D, RE, dir, lineAt, toLatLon, touched, wrap } from './geo.js';
import { preparePlate, plateGeometry, stripGeometry, seamGeometry, seamMaterial, PLATE_BASE } from './plates.js';
import { groundMaterial, emberMaterial, createGlow, loadMap } from './surface.js';
import { createDetail } from './detail.js';
import { createSky } from './sky.js';
import { tilesFor } from './tiles.js';

const FOV = 28;
const MIN_HEIGHT = 0.07; // closest the camera gets, in Earth radii
const SEAM = 1.4, LIT = 3; // width of a plate seam, and of one that is lit, in screen pixels
const MOUSE = 8, TOUCH = 18; // how far beside a dot or a line a pointer still counts, in screen pixels
const STILL = 200; // ms the view has to rest before sharper tiles are asked for
/** How far from the middle of the Earth borders are drawn: as low as they can sit without sinking, or they slide off their place near the edge of a close view. The ground, dots and names are at 1. */
const BORDER = 1.0004;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const ease = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const V = a => new THREE.Vector3(...a);

export function colour(name) {
  return new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--' + name).trim());
}

export function createGlobe(host, { plates: rawPlates, borders, edges, phone }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  const dpr = Math.min(2, devicePixelRatio || 1);
  renderer.setPixelRatio(dpr);
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', 'Globe. Drag or use the arrow keys to turn it, plus and minus to zoom, 0 to see the whole Earth.');
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 30);
  const world = new THREE.Group();
  scene.add(world);

  /* ---------- plates ---------- */
  const detail = createDetail(renderer, calm);
  const sky = createSky(renderer, dpr, phone || renderer.capabilities.maxTextureSize < 4096, colour);
  scene.add(sky.group);
  canvas.addEventListener('webglcontextrestored', () => { detail.clear(true); sky.paint(); });
  const rock = { plain: colour('sea'), rock: colour('rock'), ember: colour('ember') };
  const embers = new THREE.Mesh(new THREE.SphereGeometry(PLATE_BASE + 0.004, 96, 64), emberMaterial(rock));
  world.add(embers);
  const ground3d = groundMaterial(detail.uniforms, rock);
  const pieces = rawPlates.map(raw => {
    const plate = preparePlate(raw), mesh = new THREE.Mesh(plateGeometry(plate), ground3d), strip = new THREE.Mesh(stripGeometry(plate), ground3d);
    world.add(mesh, strip);
    return { ...plate, mesh, strip };
  });
  const { geometry: ribbon, lines } = seamGeometry(pieces, edges);
  const seams = new THREE.Mesh(ribbon, seamMaterial(colour('seam'), 0.72)), lit = new THREE.Mesh(ribbon, seamMaterial(colour('accent'), 1));
  seams.renderOrder = 1;
  lit.renderOrder = 2;
  world.add(seams, lit);
  let litPair = '';
  /** Lights the whole line between two plates, given as in `lines`, or puts it out. */
  function light(pair) {
    const name = pair ? pair.join('-') : '';
    if (name === litPair) return;
    litPair = name;
    if (pair) lit.material.uniforms.only.value.set(...pair.map(id => pieces.findIndex(p => p.id === id)));
    dirty = true;
  }
  const glow = createGlow(colour('air'));
  scene.add(glow.mesh);
  /** Hangs the bundled images on the globe as they arrive. Without them it stays a plain sea colour, and everything else works. */
  function dress({ photo, slopes }) {
    for (const [name, url] of [['photo', photo], ['slopes', slopes]])
      loadMap(url, { colour: name === 'photo', anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) }).then(map => {
        ground3d.uniforms[name].value = map;
        ground3d.uniforms[name + 'On'].value = 1;
        dirty = true;
      }).catch(() => {});
  }
  const borderLines = new THREE.LineSegments(undefined, new THREE.LineBasicMaterial({ color: colour('border'), transparent: true, opacity: 0.4 }));
  {
    const pts = [];
    for (const row of borders) {
      let lon = 0, lat = 0;
      for (let i = 0; i < row.length; i += 2) {
        const dLon = row[i] / 100, dLat = row[i + 1] / 100;
        // A long straight border is drawn in short steps, or it would cut under the curve of the ground.
        const n = i ? Math.ceil(Math.hypot(dLon, dLat)) : 0;
        for (let k = 0; k < n; k++) for (const f of [k / n, (k + 1) / n]) pts.push(...dir(lat + dLat * f, lon + dLon * f, BORDER));
        lon += dLon;
        lat += dLat;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    borderLines.geometry = g;
    world.add(borderLines);
  }

  /** Lines keep the same width on screen, so they are updated whenever the view changes. */
  function drawLines() {
    const landed = landing === null;
    borderLines.visible = seams.visible = landed;
    lit.visible = landed && !!litPair;
    seams.material.uniforms.reach.value = SEAM / 2 / pxPerRad();
    lit.material.uniforms.reach.value = LIT / 2 / pxPerRad();
    for (const p of pieces) p.strip.visible = landed;
  }

  /* ---------- markers: always face you, sized in screen pixels ---------- */
  function markers(order) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false, // the shader hides what is round the back, so no dot is ever cut in half
      uniforms: { ink: { value: colour('outline') }, dpr: { value: dpr }, zoom: { value: 1 } },
      vertexShader: `attribute float size; attribute vec3 tint; varying vec3 vTint; varying float vR; uniform float dpr, zoom;
        void main(){ vTint=tint; float up=(modelMatrix*vec4(position,1.)).z*cameraPosition.z-1.; float edge=smoothstep(0.,.12,up); vR=size*zoom*dpr*(.45+.55*edge); gl_PointSize=2.*vR+4.*dpr; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); if(size<=0.||up<=0.) gl_Position=vec4(2.,2.,2.,1.); }`,
      fragmentShader: `uniform vec3 ink; uniform float dpr; varying vec3 vTint; varying float vR;
        void main(){ vec2 p=(gl_PointCoord-.5)*(2.*vR+4.*dpr);
          float d=length(p)-vR;
          float a=1.-smoothstep(.0,1.,d-1.5*dpr); if(a<.01) discard;
          gl_FragColor=vec4(mix(vTint,ink,smoothstep(-.6,.6,d)),a);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Points(new THREE.BufferGeometry(), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    world.add(mesh);
    let items = [];
    return {
      mesh,
      get items() { return items; },
      set(list) {
        items = list.map(it => ({ ...it, v: V(dir(it.lat, it.lon)) }));
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(items.flatMap(i => i.v.toArray()), 3));
        g.setAttribute('tint', new THREE.Float32BufferAttribute(items.flatMap(i => { const c = colour(i.tint); return [c.r, c.g, c.b]; }), 3));
        g.setAttribute('size', new THREE.Float32BufferAttribute(items.map(i => i.r), 1));
        mesh.geometry.dispose();
        mesh.geometry = g;
        dirty = true;
      },
      size(fn) {
        const a = mesh.geometry.attributes.size;
        items.forEach((it, i) => { it.now = fn(it.item); a.setX(i, it.now); });
        a.needsUpdate = true;
        dirty = true;
      },
    };
  }
  const quakes = markers(30);

  /* ---------- camera ---------- */
  let W = 1, H = 1, dirty = true, landing = calm.matches ? null : 0;
  const LAND_MS = 1900;
  const inset = { left: 0, right: 0, top: 0, bottom: 0 }, insetTo = { ...inset };
  const view = { lat: 18, lon: 150, h: 4 };
  let fly = null, spin = null;
  const lens = () => H / 2 / Math.tan((FOV / 2) * D);
  const free = (i = insetTo) => Math.min(W - i.left - i.right, H - i.top - i.bottom);
  /** Where the globe's middle belongs on screen, clear of the card and the search box. */
  const middle = () => [(inset.left + W - inset.right) / 2, (inset.top + H - inset.bottom) / 2];
  const homeHeight = () => Math.sqrt(1 + (lens() / (free() * 0.46)) ** 2) - 1;
  const pxPerRad = () => lens() / view.h;
  const clampLat = lat => Math.max(-85, Math.min(85, lat));
  const clampH = h => Math.max(MIN_HEIGHT, Math.min(homeHeight() * 1.25, h));

  const tmpQ = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), tmp = new THREE.Vector3();
  function place() {
    world.quaternion.setFromAxisAngle(X, view.lat * D).multiply(tmpQ.setFromAxisAngle(Y, -view.lon * D));
    world.updateMatrixWorld(true);
    quakes.mesh.visible = landing === null;
    const h = view.h;
    camera.position.set(0, 0, 1 + h);
    camera.near = Math.max(0.01, h * 0.55);
    camera.far = h + 3.2;
    camera.aspect = W / H;
    const [cx, cy] = middle();
    camera.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H);
    camera.updateMatrixWorld();
    sky.set((2 * cx) / W - 1, 1 - (2 * cy) / H, W / H, world.quaternion, calm.matches);
    glow.set(1 + h, landing === null);
    const z = markerZoom();
    quakes.mesh.material.uniforms.zoom.value = z;
  }
  /** Dots grow by at most a third on the way in, from a size that is a little smaller on small screens. */
  const markerZoom = () => Math.max(0.8, Math.min(4 / 3, (homeHeight() / view.h) ** 0.28) * Math.min(1, free() / 620 + 0.25));

  function screen(worldPoint) {
    const z = worldPoint.z;
    const p = worldPoint.clone().project(camera);
    return { x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H, z };
  }
  /** Where a place is on screen, or null when it is round the back. */
  function project(lat, lon, edge = 0) {
    tmp.set(...dir(lat, lon)).applyQuaternion(world.quaternion);
    if (tmp.z * (1 + view.h) < 1 + edge) return null;
    return screen(tmp);
  }
  const caster = new THREE.Raycaster(), unit = new THREE.Sphere(new THREE.Vector3(), 1);
  function ground(x, y) {
    caster.setFromCamera(new THREE.Vector2((x / W) * 2 - 1, 1 - (y / H) * 2), camera);
    const hit = caster.ray.intersectSphere(unit, new THREE.Vector3());
    return hit && hit.applyQuaternion(world.quaternion.clone().invert()).normalize().toArray();
  }

  /** Move to a place. `km` is how much ground to show across the free part of the screen. */
  function flyTo(lat, lon, km) {
    const h = Math.min(homeHeight(), km ? clampH((lens() * km) / RE / free()) : view.h);
    spin = null;
    const a = V(dir(view.lat, view.lon)), b = V(dir(lat, lon)), angle = a.angleTo(b);
    if (calm.matches) { Object.assign(view, { lat: clampLat(lat), lon, h }); dirty = true; return; }
    const arc = Math.min(homeHeight() * 1.05, Math.max(view.h, h, angle * 2.2));
    fly = { whole: h >= homeHeight() * 0.98, from: { ...view }, lat: clampLat(lat), dLon: wrap(lon - view.lon), h, arc, t: 0, ms: 900 + Math.min(900, angle * 700 + Math.abs(Math.log(h / view.h)) * 220) };
  }
  function zoom(factor, x, y) {
    fly = null;
    const before = x != null && ground(x, y);
    view.h = clampH(view.h * factor);
    if (before) {
      place();
      const after = ground(x, y);
      if (after) {
        const [a1, o1] = toLatLon(before), [a2, o2] = toLatLon(after);
        view.lat = clampLat(view.lat + (a1 - a2));
        view.lon = wrap(view.lon + wrap(o1 - o2));
      }
    }
    dirty = true;
  }
  let glide = null;
  function zoomBy(factor) {
    if (calm.matches) return zoom(factor);
    glide = { to: clampH((glide ? glide.to : view.h) * factor) };
    fly = null;
  }

  /* ---------- hands on the globe ---------- */
  const on = { pick: () => {}, hover: () => {}, frame: () => {} };
  const touches = new Map();
  let drag = null;
  const local = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  /** What is at a point on screen: every quake whose dot is there, the easiest one to hit first, or else a plate line, or null. */
  function pick(x, y, slop) {
    const z = markerZoom(), dots = [];
    if (quakes.mesh.visible) for (const it of quakes.items) {
      const r = (it.now ?? it.r) * z, p = r > 0 && project(it.lat, it.lon);
      if (p) dots.push({ x: p.x, y: p.y, r, item: it.item });
    }
    const hit = touched(dots, x, y, slop);
    if (hit.length) return { type: 'quake', items: hit.map(d => d.item) };
    const g = landing === null && ground(x, y);
    if (!g) return null;
    const [lat, lon] = toLatLon(g), pair = lineAt(lines, lat, lon, pxPerRad() / RE, slop);
    return pair && { type: 'line', pair, lat, lon };
  }
  /** The wheel moves the globe under a mouse that stays put, so what is there is looked up again once it has. */
  let wheeled = null;
  /** The globe is moving by itself, so nothing stays under the mouse. */
  const adrift = () => !!(fly || spin || glide);
  function hover(e) {
    const [x, y] = local(e), p = adrift() ? null : pick(x, y, MOUSE);
    canvas.style.cursor = p ? 'pointer' : 'grab';
    on.hover(p, x, y);
  }

  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = local(e);
    touches.set(e.pointerId, [x, y]);
    fly = spin = glide = null;
    drag = { x, y, x0: x, y0: y, moved: false, t: performance.now(), vx: 0, vy: 0, pinch: null };
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) { if (e.pointerType === 'mouse') hover(e); return; }
    const [x, y] = local(e);
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, [x, y]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()], gap = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      if (drag.pinch) zoom(drag.pinch / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      drag.pinch = gap;
      drag.moved = true;
      return;
    }
    if (drag.pinch) { drag.pinch = null; drag.x = x; drag.y = y; return; }
    if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) < (e.pointerType === 'mouse' ? 4 : 9)) return;
    if (!drag.moved) on.hover(null);
    drag.moved = true;
    canvas.style.cursor = 'grabbing';
    const now = performance.now(), dt = Math.max(1, now - drag.t);
    turn(x - drag.x, y - drag.y);
    drag.vx = mix(drag.vx, (x - drag.x) / dt, 0.5);
    drag.vy = mix(drag.vy, (y - drag.y) / dt, 0.5);
    Object.assign(drag, { x, y, t: now });
  });
  function turn(dx, dy) {
    const k = 1 / pxPerRad() / D;
    view.lat = clampLat(view.lat + dy * k);
    view.lon = wrap(view.lon - (dx * k) / Math.max(0.3, Math.cos(view.lat * D)));
    dirty = true;
  }
  function release(e) {
    touches.delete(e.pointerId);
    if (!drag || touches.size) return;
    const d = drag;
    drag = null;
    canvas.style.cursor = 'grab';
    on.hover(null);
    if (!d.moved && e.type === 'pointerup') { const [x, y] = local(e); on.pick(pick(x, y, e.pointerType === 'mouse' ? MOUSE : TOUCH), x, y); return; }
    if (performance.now() - d.t < 60 && Math.hypot(d.vx, d.vy) > 0.05 && !calm.matches) spin = { vx: d.vx, vy: d.vy };
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => { if (!drag) on.hover(null); });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    spin = glide = null;
    const step = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY;
    zoom(Math.exp(Math.max(-120, Math.min(120, step)) * (e.ctrlKey ? 0.01 : 0.0022)), ...local(e));
    wheeled = e;
  }, { passive: false });
  canvas.addEventListener('dblclick', e => { const g = ground(...local(e)); if (g) { const [lat, lon] = toLatLon(g); flyTo(lat, lon, ((view.h * 0.5) / lens()) * RE * free()); } });
  canvas.addEventListener('keydown', e => {
    const step = 46, k = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (k) turn(...k);
    else if (e.key === '+' || e.key === '=') zoomBy(0.6);
    else if (e.key === '-' || e.key === '_') zoomBy(1 / 0.6);
    else if (e.key === '0') home();
    else return;
    on.hover(null);
    e.preventDefault();
  });
  function home() { flyTo(view.lat, view.lon, 1e9); }

  /* ---------- sharper pieces of the photo ---------- */
  let rested = null, asked = true;
  /** Asks for tiles once the view has been still, or nearly so, for a moment. */
  function sharpen(now) {
    const px = pxPerRad(), v = rested;
    const still = v && v.W === W && v.H === H && v.right === inset.right && Math.abs(Math.log(view.h / v.h)) < 0.03
      && Math.hypot(view.lat - v.lat, wrap(view.lon - v.lon) * Math.cos(view.lat * D)) * D * px < 12;
    if (!still) { rested = { lat: view.lat, lon: view.lon, h: view.h, W, H, right: inset.right, t: now }; asked = false; return; }
    if (asked || now - v.t < STILL || landing !== null) return;
    asked = true;
    const [cx, cy] = middle();
    detail.want(tilesFor({ lat: view.lat, lon: view.lon, h: view.h, lens: lens(), dpr, box: [inset.left - cx, -cy, W - inset.right - cx, H - cy] }).tiles);
  }

  /* ---------- loop ---------- */
  function resize() {
    W = Math.max(1, host.clientWidth);
    H = Math.max(1, host.clientHeight);
    const wasHome = view.h > homeHeight() * 0.98;
    renderer.setSize(W, H);
    view.h = wasHome ? homeHeight() : clampH(view.h);
    if (fly?.whole) fly.h = homeHeight(); // the stage changed size on the way
    dirty = true;
  }
  new ResizeObserver(resize).observe(host);
  resize();
  view.h = homeHeight();

  let last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(50, now - last);
    last = now;
    if (fly) {
      fly.t = Math.min(1, fly.t + dt / fly.ms);
      const t = ease(fly.t), hump = Math.sin(Math.PI * fly.t) ** 2;
      view.lat = mix(fly.from.lat, fly.lat, t);
      view.lon = wrap(fly.from.lon + fly.dLon * t);
      const h = Math.exp(mix(Math.log(fly.from.h), Math.log(fly.h), t));
      view.h = Math.exp(mix(Math.log(h), Math.log(Math.max(h, fly.arc)), hump));
      if (fly.t >= 1) fly = null;
      dirty = true;
    }
    if (glide) {
      view.h *= (glide.to / view.h) ** (1 - Math.exp(-dt / 90));
      if (Math.abs(Math.log(glide.to / view.h)) < 0.002) glide = null;
      dirty = true;
    }
    if (spin) {
      turn(spin.vx * dt, spin.vy * dt);
      const f = Math.exp(-dt / 260);
      spin.vx *= f; spin.vy *= f;
      if (Math.hypot(spin.vx, spin.vy) < 0.01) spin = null;
    }
    for (const k in inset) if (inset[k] !== insetTo[k]) {
      inset[k] = calm.matches || Math.abs(inset[k] - insetTo[k]) < 0.5 ? insetTo[k] : mix(inset[k], insetTo[k], 1 - Math.exp(-dt / 110));
      dirty = true;
    }
    if (landing !== null) {
      landing += dt;
      // Big plates first, small ones click into the gaps.
      pieces.forEach((p, i) => {
        const wait = 60 + 1000 * (1 - Math.min(1, p.share * 6)) * (0.55 + 0.45 * ((i * 0.618) % 1));
        const left = 1 - Math.min(1, Math.max(0, (landing - wait) / 780));
        p.mesh.position.set(...p.centre).multiplyScalar(0.95 * left ** 3);
      });
      if (landing > LAND_MS) landing = null;
      dirty = true;
    }
    on.frame(dt, now);
    sharpen(now);
    if (detail.tick(now, dt)) dirty = true;
    if (!dirty) return;
    dirty = false;
    place();
    if (adrift()) on.hover(null);
    else if (wheeled && !drag) hover(wheeled);
    wheeled = null;
    drawLines();
    renderer.render(scene, camera);
    on.drawn?.(now);
  }
  requestAnimationFrame(loop);

  return {
    canvas, on, pieces, quakes, view,
    dress, flyTo, zoomBy, home, project, pick, ground, light,
    /** The plate a place is on, or none when it falls in the gap between two. */
    plateAt: (lat, lon) => pieces.find(p => p.contains(dir(lat, lon))),
    pxPerDegree: () => pxPerRad() * D,
    dotZoom: () => markerZoom(),
    maxTexture: renderer.capabilities.maxTextureSize,
    get landing() { return landing !== null; },
    size: () => ({ W, H, inset: insetTo }),
    setInset(i) {
      const wasHome = view.h > homeHeight() * 0.98;
      Object.assign(insetTo, i);
      if (fly?.whole) fly.h = homeHeight();
      else if (wasHome && !fly) glide = { to: homeHeight() };
      dirty = true;
    },
    redraw() { dirty = true; },
    /** Picks up the mode's colours from the stylesheet. */
    recolour() { sky.recolour(); dirty = true; },
    world, scene, detail,
  };
}
