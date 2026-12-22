// The 3D globe: drawing, moving around, picking, and slicing the Earth open.
import * as THREE from 'three';
import { D, RE, dir, toLatLon, wrap } from './geo.js';
import { preparePlate, plateGeometry, plateMaterial, landShade, PLATE_BASE, LAND_TOP } from './plates.js';
import { traceAll, arrivals, reach, head } from './waves.js';

const FOV = 28;
const MIN_HEIGHT = 0.07; // closest the camera gets, in Earth radii
const TILT = 27 * D; // how far the sliced Earth leans towards you
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const ease = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const V = a => new THREE.Vector3(...a);

export function colour(name) {
  return new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--' + name).trim());
}

export function createGlobe(host, { plates: rawPlates, borders }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  const dpr = Math.min(2, devicePixelRatio || 1);
  renderer.setPixelRatio(dpr);
  renderer.localClippingEnabled = true;
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', 'Globe. Drag or use the arrow keys to turn it, plus and minus to zoom, 0 to see the whole Earth.');
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 30);
  const world = new THREE.Group();
  scene.add(world);

  const clip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 2);
  const clipped = { clippingPlanes: [clip] };

  /* ---------- soft shadow on the backdrop ---------- */
  const shade = document.createElement('canvas');
  shade.width = shade.height = 256;
  {
    const g = shade.getContext('2d'), r = g.createRadialGradient(128, 128, 60, 128, 128, 128);
    const s = getComputedStyle(document.documentElement).getPropertyValue('--shadow').trim();
    r.addColorStop(0, `rgb(${s} / .42)`);
    r.addColorStop(0.55, `rgb(${s} / .2)`);
    r.addColorStop(1, `rgb(${s} / 0)`);
    g.fillStyle = r;
    g.fillRect(0, 0, 256, 256);
  }
  const shadowTex = new THREE.CanvasTexture(shade);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.12, 3.12), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.position.set(0.1, -0.17, -1.15); // behind everything, even the cut Earth when it leans back
  shadow.renderOrder = -10;
  scene.add(shadow);

  /* ---------- plates ---------- */
  const melt = new THREE.Mesh(new THREE.SphereGeometry(PLATE_BASE + 0.004, 96, 64), new THREE.MeshBasicMaterial({ color: colour('seam'), ...clipped }));
  world.add(melt);
  const plateMat = plateMaterial([clip], new THREE.Color(0.55, 0.6, 0.64));
  const pieces = rawPlates.map((raw, i) => {
    const plate = preparePlate(raw);
    const sea = colour('sea'), hsl = {};
    sea.getHSL(hsl);
    const wobble = Math.sin(i * 12.9898) * 43758.5453;
    const f = wobble - Math.floor(wobble) - 0.5;
    sea.setHSL(hsl.h + f * 0.035, hsl.s, hsl.l * (1 + f * 0.42));
    const mesh = new THREE.Mesh(plateGeometry(plate, { sea, seaWall: [colour('seam'), colour('seam-dark'), 1], land: colour(landShade(raw.id, i)), landWall: [colour('coast'), colour('coast'), 0], ice: colour('ice') }), plateMat);
    world.add(mesh);
    return { ...plate, contains: plate.contains, mesh, up: 0, target: 0 };
  });
  const borderLines = new THREE.LineSegments(undefined, new THREE.LineBasicMaterial({ color: colour('coast'), transparent: true, opacity: 0.75, ...clipped }));
  {
    const pts = [];
    for (const row of borders) {
      let lon = 0, lat = 0, last = null;
      for (let i = 0; i < row.length; i += 2) {
        lon += row[i] / 100;
        lat += row[i + 1] / 100;
        const p = dir(lat, lon, LAND_TOP + 0.0007);
        if (last) pts.push(...last, ...p);
        last = p;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    borderLines.geometry = g;
    world.add(borderLines);
  }

  /* ---------- ribbons: lines with a real width, for rings and faults ---------- */
  function ribbon(count, fill, order, clipIt = true) {
    const make = (color, o) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 6), 3).setUsage(THREE.DynamicDrawUsage));
      const idx = [];
      for (let i = 0; i + 1 < count; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
      g.setIndex(idx);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, depthWrite: false, ...(clipIt ? clipped : {}) }));
      m.frustumCulled = false;
      m.renderOrder = o;
      m.visible = false;
      return m;
    };
    return [make(colour('outline'), order), make(colour(fill), order + 1)];
  }
  function writeRing(meshes, n, angle, half) {
    const u = new THREE.Vector3(0, 1, 0).cross(n);
    if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
    u.normalize();
    const w = n.clone().cross(u), p = new THREE.Vector3();
    meshes.forEach((m, which) => {
      const a = m.geometry.attributes.position, h = half * (which ? 1 : 1.9);
      for (let k = 0; k < 181; k++) {
        const th = (k / 180) * 2 * Math.PI;
        for (let s = 0; s < 2; s++) {
          const ang = Math.max(0, Math.min(Math.PI, angle + (s ? h : -h)));
          p.copy(n).multiplyScalar(Math.cos(ang)).addScaledVector(u, Math.cos(th) * Math.sin(ang)).addScaledVector(w, Math.sin(th) * Math.sin(ang)).multiplyScalar(1.0125 + which * 0.0006);
          a.setXYZ(k * 2 + s, p.x, p.y, p.z);
        }
      }
      a.needsUpdate = true;
    });
  }
  const rings = {};
  function ring(name, fill, at, degrees, opacity = 1, px = 1.7) {
    if (!rings[name]) {
      rings[name] = ribbon(181, fill, 20);
      world.add(...rings[name]);
    }
    const on = !!at && degrees > 0.02 && degrees < 179.9 && opacity > 0.01;
    for (const m of rings[name]) { m.on = on; m.material.opacity = opacity; }
    if (on) rings[name].spec = [V(dir(...at)), degrees * D, px];
    dirty = true;
  }
  /** Lines keep the same width on screen, so they are rewritten whenever the view changes. */
  function drawLines() {
    const landed = landing === null;
    borderLines.visible = landed;
    felt.visible = !!feltAt && landed;
    fault.redraw?.(3.2 / pxPerRad());
    for (const r of Object.values(rings)) for (const m of r) m.visible = m.on && landed;
    for (const r of Object.values(rings)) if (r[0].visible) writeRing(r, r.spec[0], r.spec[1], r.spec[2] / pxPerRad());
  }

  /* ---------- filled areas: where a quake was felt, how hard a city shakes ---------- */
  const felt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: colour('accent'), transparent: true, opacity: 0.26, depthWrite: false, ...clipped }));
  felt.renderOrder = 10;
  felt.visible = false;
  world.add(felt);
  let feltAt = null;
  function setFelt(at, km) {
    feltAt = at && km > 5 ? { at, deg: km / RE / D } : null;
    felt.visible = !!feltAt;
    if (feltAt) {
      const g = new THREE.SphereGeometry(1.0105, 72, 24, 0, Math.PI * 2, 0, km / RE);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(dir(...at))));
      felt.geometry.dispose();
      felt.geometry = g;
    }
    dirty = true;
  }

  const fault = new THREE.Group();
  world.add(fault);
  /** Draws a fault line and a patch coloured by `shade(lat, lon)`, which returns a hex colour or null. */
  function setFault(trace, shadeAt, reachDeg) {
    for (const c of [...fault.children]) { c.geometry.dispose(); fault.remove(c); }
    fault.redraw = null;
    dirty = true;
    if (!trace) return;
    const pts = [];
    for (let j = 0; j + 1 < trace.length; j++)
      for (let k = 0; k < 8; k++) pts.push([0, 1].map(i => mix(trace[j][i], trace[j + 1][i], k / 8)));
    pts.push(trace.at(-1));
    const curve = pts.map(p => V(dir(...p)));
    const sides = curve.map((p, i) => curve[Math.min(curve.length - 1, i + 1)].clone().sub(curve[Math.max(0, i - 1)]).cross(p).normalize());
    fault.lines = ribbon(curve.length, 'seam', 24);
    fault.lines.forEach(m => { m.visible = true; fault.add(m); });
    fault.redraw = px => fault.lines.forEach((m, which) => {
      const a = m.geometry.attributes.position, half = px * (which ? 1 : 1.8), r = 1.0135 + which * 0.0004;
      curve.forEach((p, i) => {
        a.setXYZ(i * 2, ...p.clone().addScaledVector(sides[i], half).multiplyScalar(r).toArray());
        a.setXYZ(i * 2 + 1, ...p.clone().addScaledVector(sides[i], -half).multiplyScalar(r).toArray());
      });
      a.needsUpdate = true;
    });
    const N = 150, mid = trace[Math.floor(trace.length / 2)], k = Math.max(0.25, Math.cos(mid[0] * D));
    const pos = [], col = [], idx = [];
    for (let i = 0; i <= N; i++)
      for (let j = 0; j <= N; j++) {
        const lat = Math.max(-88, Math.min(88, mid[0] + reachDeg * ((2 * i) / N - 1))), lon = mid[1] + (reachDeg / k) * ((2 * j) / N - 1);
        const s = shadeAt(lat, lon);
        pos.push(...dir(lat, lon, 1.0098));
        const c = new THREE.Color(s ? s[0] : '#fff');
        col.push(c.r, c.g, c.b, s ? s[1] : 0);
        if (i < N && j < N) { const q = i * (N + 1) + j; idx.push(q, q + 1, q + N + 1, q + 1, q + N + 2, q + N + 1); }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    const patch = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, ...clipped }));
    patch.renderOrder = 9;
    fault.add(patch);
  }

  /* ---------- markers: always face you, sized in screen pixels ---------- */
  function markers(shape, order) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false, // the shader hides what is round the back, so no dot is ever cut in half
      uniforms: { ink: { value: colour('outline') }, dpr: { value: dpr }, zoom: { value: 1 } },
      vertexShader: `attribute float size; attribute vec3 tint; varying vec3 vTint; varying float vR; uniform float dpr, zoom;
        void main(){ vTint=tint; float up=(modelMatrix*vec4(position,1.)).z*cameraPosition.z-1.; float edge=smoothstep(0.,.12,up); vR=size*zoom*dpr*(.45+.55*edge); gl_PointSize=2.*vR+4.*dpr; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); if(size<=0.||up<=0.) gl_Position=vec4(2.,2.,2.,1.); }`,
      fragmentShader: `uniform vec3 ink; uniform float dpr; varying vec3 vTint; varying float vR;
        void main(){ vec2 p=(gl_PointCoord-.5)*(2.*vR+4.*dpr);
          ${shape === 'cone'
            ? 'p.y+=vR*.15; float d=max(abs(p.x)*.86+p.y*-.5-vR*.5, p.y-vR*.62); d=max(d,-(length(p+vec2(0.,vR*1.02))-vR*.34));'
            : 'float d=length(p)-vR;'}
          float a=1.-smoothstep(.0,1.,d-1.2*dpr); if(a<.01) discard;
          gl_FragColor=vec4(mix(vTint,ink,smoothstep(-.6,.6,d)),a*${shape === 'cone' ? '1.' : '.94'});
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
        items = list.map(it => ({ ...it, v: V(dir(it.lat, it.lon, 1.015)) }));
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(items.flatMap(i => i.v.toArray()), 3));
        g.setAttribute('tint', new THREE.Float32BufferAttribute(items.flatMap(i => { const c = i.tint[0] === '#' ? new THREE.Color(i.tint) : colour(i.tint); return [c.r, c.g, c.b]; }), 3));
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
  const volcanoes = markers('cone', 28), quakes = markers('dot', 30);

  /* ---------- ash and gas from eruptions ---------- */
  const ASH = 1800;
  const ashGeo = new THREE.BufferGeometry();
  ashGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ASH * 3), 3));
  ashGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ASH * 3), 3));
  const puff = document.createElement('canvas');
  puff.width = puff.height = 64;
  {
    const g = puff.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, '#ffff'); r.addColorStop(0.6, '#fffc'); r.addColorStop(1, '#fff0');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  }
  const ash = new THREE.Points(ashGeo, new THREE.PointsMaterial({ size: 0.036, map: new THREE.CanvasTexture(puff), vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, ...clipped }));
  ash.frustumCulled = false;
  ash.visible = false;
  ash.renderOrder = 26;
  world.add(ash);
  function setAsh(fill, swell = 1) {
    ash.visible = !!fill;
    if (fill) {
      ash.material.size = 0.036 * swell;
      ash.material.opacity = 0.8 / swell ** 0.7;
      fill(ashGeo.attributes.position.array, ashGeo.attributes.color.array, ASH);
      ashGeo.attributes.position.needsUpdate = ashGeo.attributes.color.needsUpdate = true;
    }
    dirty = true;
  }

  /* ---------- the inside of the Earth ---------- */
  const slice = { k: 0, to: 0, n: null, m: null, yaw: 0, lean: 0, rays: null, T: 0 };
  const face = new THREE.Group();
  face.visible = false;
  world.add(face);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(1, 160),
    new THREE.ShaderMaterial({
      uniforms: Object.fromEntries([['off', 0], ['size', 1], ...[['crust', 'land'], ['upper', 'mantle-up'], ['trans', 'mantle-mid'], ['lower', 'mantle-low'], ['outer', 'core-out'], ['inner', 'core-in'], ['ink', 'outline']].map(([k, c]) => [k, colour(c)])].map(([k, v]) => [k, { value: v }])),
      vertexShader: 'varying vec2 vP; uniform float size; void main(){ vP=position.xy*size; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 vP; uniform float off; uniform vec3 crust,upper,trans,lower,outer,inner,ink;
        float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ return noise(p)*.55+noise(p*2.1+7.)*.3+noise(p*4.3+3.)*.15; }
        void main(){
          float r=sqrt(dot(vP,vP)+off*off), w=fwidth(r)*.75;
          vec2 polar=vec2(atan(vP.x,vP.y)*4.,r*9.);
          float n=fbm(vP*9.+fbm(vP*5.)*2.);
          vec3 c=mix(inner,inner*1.25,n);
          c=mix(c,mix(outer*.72,outer*1.3,smoothstep(.25,.75,n)),smoothstep(.1917-w,.1917+w,r));
          vec3 lo=mix(lower*.8,lower*1.22,fbm(polar*1.4)); c=mix(c,lo,smoothstep(.5462-w,.5462+w,r));
          c=mix(c,trans*mix(.85,1.15,n),smoothstep(.8964-w,.8964+w,r));
          c=mix(c,upper*mix(.82,1.2,fbm(polar*2.)),smoothstep(.9356-w,.9356+w,r));
          c=mix(c,crust,smoothstep(.9945-w,.9945+w,r));
          for(int i=0;i<2;i++){ float b=i==0?.1917:.5462; c=mix(ink,c,smoothstep(0.,w*1.6,abs(r-b)-w)); }
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  face.add(disc);

  const trailMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { T: { value: 0 }, tint: { value: new THREE.Color() } },
    vertexShader: 'attribute float when; varying float vW; void main(){ vW=when; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float T; uniform vec3 tint; varying float vW;
      void main(){ if(vW>T) discard; float a=mix(.1,.8,exp((vW-T)/60.)); gl_FragColor=vec4(tint,a);
        #include <colorspace_fragment>
      }`,
  });
  const wave = {};
  for (const [k, fill] of [['S', 's-wave'], ['P', 'p-wave']]) {
    const mat = trailMat.clone();
    mat.uniforms.tint.value = colour(fill);
    const trails = new THREE.LineSegments(new THREE.BufferGeometry(), mat);
    trails.frustumCulled = false;
    trails.renderOrder = 40;
    trails.position.z = 0.003;
    const front = ribbon(402, fill, 42, false);
    front.forEach((m, i) => { m.position.z = 0.004 + i * 0.001; m.visible = true; });
    face.add(trails, ...front);
    wave[k] = { trails, front, fill };
  }

  function setRays(depth) {
    slice.rays = traceAll(depth, 0.5);
    for (const k of 'PS') {
      const pos = [], when = [];
      for (const { pts } of slice.rays[k])
        for (let j = 1; j < pts.length; j++) {
          pos.push(pts[j - 1][0] / RE, pts[j - 1][1] / RE, 0, pts[j][0] / RE, pts[j][1] / RE, 0);
          when.push(pts[j - 1][2], pts[j][2]);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('when', new THREE.Float32BufferAttribute(when, 1));
      wave[k].trails.geometry.dispose();
      wave[k].trails.geometry = g;
      wave[k].arrivals = arrivals(slice.rays[k]);
    }
    return slice.rays;
  }

  function setWaveTime(T) {
    slice.T = T;
    const half = (1.9 * (1 + height())) / lens();
    for (const k of 'PS') {
      const heads = slice.rays[k].map(r => head(r, T)).map(p => p && [p[0] / RE, p[1] / RE]);
      wave[k].trails.material.uniforms.T.value = T;
      wave[k].front.forEach((m, which) => {
        const a = m.geometry.attributes.position, h = half * (which ? 1 : 2.1), idx = [];
        heads.forEach((p, i) => {
          if (!p) return;
          const q = heads[i + 1], o = heads[i - 1];
          const link = b => b && Math.hypot(b[0] - p[0], b[1] - p[1]) < 0.07;
          const A = link(o) ? o : p, B = link(q) ? q : p;
          let nx = -(B[1] - A[1]), ny = B[0] - A[0];
          const l = Math.hypot(nx, ny);
          if (!l) return;
          nx *= h / l; ny *= h / l;
          a.setXYZ(i * 2, p[0] + nx, p[1] + ny, 0);
          a.setXYZ(i * 2 + 1, p[0] - nx, p[1] - ny, 0);
          if (link(q)) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
        });
        a.needsUpdate = true;
        m.geometry.setIndex(idx);
      });
      const deg = reach(wave[k].arrivals, T);
      const last = wave[k].arrivals.at(-1)[0];
      ring('wave' + k, wave[k].fill, slice.at, deg, T > last ? 0 : 1, 2);
    }
    dirty = true;
  }
  /** A point on a wave front, for its label. Prefers the right-hand side, halfway down. */
  function wavePoint(k) {
    if (!slice.rays || slice.k < 0.98) return null;
    const list = slice.rays[k], from = Math.floor(list.length * 0.68);
    for (let s = 0; s < 60; s++)
      for (const i of [from + s, from - s]) {
        const p = list[i] && head(list[i], slice.T);
        if (p && p[0] > 0 && slice.T > 20) return onFace(p[0] / RE, p[1] / RE);
      }
    return null;
  }
  const onFace = (x, y) => screen(face.localToWorld(new THREE.Vector3(x, y, 0.004)));

  function openAt(lat, lon, depth) {
    slice.at = [lat, lon];
    slice.n = V(dir(lat, lon));
    slice.m = V([Math.sin(lat * D) * Math.sin(lon * D), -Math.cos(lat * D), Math.sin(lat * D) * Math.cos(lon * D)]);
    slice.yaw = slice.lean = 0;
    slice.to = 1;
    if (calm.matches) slice.k = 1;
    const basis = new THREE.Matrix4().makeBasis(slice.n.clone().cross(slice.m), slice.n, slice.m);
    slice.q = new THREE.Quaternion().setFromRotationMatrix(basis);
    face.quaternion.copy(slice.q);
    fly = null;
    dirty = true;
    return setRays(depth);
  }
  function close() {
    if (!slice.to) return;
    slice.to = 0;
    if (calm.matches) slice.k = 0;
    ring('waveP', 'p-wave', null);
    ring('waveS', 's-wave', null);
    view.lat = slice.at[0]; view.lon = slice.at[1];
    dirty = true;
  }

  /* ---------- camera ---------- */
  let W = 1, H = 1, dirty = true, landing = calm.matches ? null : 0;
  const LAND_MS = 1900;
  const inset = { left: 0, right: 0, top: 0, bottom: 0 }, insetTo = { ...inset };
  const view = { lat: 18, lon: 150, h: 4 };
  let fly = null, spin = null, chase = null;
  const lens = () => H / 2 / Math.tan((FOV / 2) * D);
  const free = (i = insetTo) => Math.min(W - i.left - i.right, H - i.top - i.bottom);
  const homeHeight = () => Math.sqrt(1 + (lens() / (free() * 0.46)) ** 2) - 1;
  const height = () => mix(view.h, homeHeight(), ease(slice.k * 1.6));
  const pxPerRad = (h = height()) => lens() / h;
  const clampLat = lat => Math.max(-85, Math.min(85, lat));
  const clampH = h => Math.max(MIN_HEIGHT, Math.min(homeHeight() * 1.25, h));

  const qMap = new THREE.Quaternion(), qOpen = new THREE.Quaternion(), tmpQ = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), tmp = new THREE.Vector3();
  function place() {
    qMap.setFromAxisAngle(X, view.lat * D).multiply(tmpQ.setFromAxisAngle(Y, -view.lon * D));
    const k = slice.k;
    if (k > 0) {
      qOpen.setFromAxisAngle(X, TILT + slice.lean).multiply(tmpQ.setFromAxisAngle(Y, slice.yaw)).multiply(tmpQ.copy(slice.q).invert());
      world.quaternion.slerpQuaternions(qMap, qOpen, ease(k * 1.6));
    } else world.quaternion.copy(qMap);
    world.updateMatrixWorld(true);
    const off = k > 0 ? mix(1.03, 0, ease((k - 0.4) / 0.6)) : 2;
    face.visible = k > 0.4;
    if (k > 0) {
      const m = slice.m.clone().applyQuaternion(world.quaternion);
      clip.normal.copy(m).negate();
      clip.constant = off;
      const r = Math.sqrt(Math.max(1e-6, 1 - off * off));
      face.position.copy(slice.m).multiplyScalar(off);
      disc.scale.setScalar(r);
      disc.material.uniforms.off.value = off;
      disc.material.uniforms.size.value = r;
      for (const w of [wave.P, wave.S]) for (const o of [w.trails, ...w.front]) o.visible = k > 0.98;
    } else clip.constant = 2;
    const ready = k < 0.02 && landing === null;
    quakes.mesh.visible = quakes.on !== false && ready;
    volcanoes.mesh.visible = volcanoes.on !== false && ready;
    const h = height();
    camera.position.set(0, 0, 1 + h);
    camera.near = Math.max(0.01, h * 0.55);
    camera.far = h + 3.2;
    camera.aspect = W / H;
    const cx = (inset.left + W - inset.right) / 2, cy = (inset.top + H - inset.bottom) / 2;
    camera.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H);
    camera.updateMatrixWorld();
    const z = markerZoom();
    quakes.mesh.material.uniforms.zoom.value = volcanoes.mesh.material.uniforms.zoom.value = z;
  }
  const markerZoom = () => Math.min(2.1, Math.max(0.8, (homeHeight() / view.h) ** 0.28 * Math.min(1, free() / 620 + 0.25)));

  function screen(worldPoint) {
    const z = worldPoint.z;
    const p = worldPoint.clone().project(camera);
    return { x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H, z };
  }
  /** Where a place is on screen, or null when it is round the back or cut away. */
  function project(lat, lon, r = 1.012, edge = 0) {
    tmp.set(...dir(lat, lon, r)).applyQuaternion(world.quaternion);
    if (tmp.z * (1 + height()) < 1 + edge) return null;
    if (slice.k > 0.02 && clip.distanceToPoint(tmp) < -0.002) return null;
    return screen(tmp);
  }
  const caster = new THREE.Raycaster(), unit = new THREE.Sphere(new THREE.Vector3(), LAND_TOP);
  function ground(x, y) {
    caster.setFromCamera(new THREE.Vector2((x / W) * 2 - 1, 1 - (y / H) * 2), camera);
    const hit = caster.ray.intersectSphere(unit, new THREE.Vector3());
    return hit && hit.applyQuaternion(world.quaternion.clone().invert()).normalize().toArray();
  }

  /** Keep a moving thing in view until someone takes hold of the globe. */
  function follow(to) { chase = to && { ...to, h: Math.min(homeHeight(), clampH((lens() * to.km) / RE / free())) }; }

  /** Move to a place. `km` is how much ground to show across the free part of the screen. */
  function flyTo(lat, lon, km) {
    const h = Math.min(homeHeight(), km ? clampH((lens() * km) / RE / free()) : view.h);
    spin = chase = null;
    if (slice.to) close();
    const a = V(dir(view.lat, view.lon)), b = V(dir(lat, lon)), angle = a.angleTo(b);
    if (calm.matches) { Object.assign(view, { lat: clampLat(lat), lon, h }); dirty = true; return; }
    const arc = Math.min(homeHeight() * 1.05, Math.max(view.h, h, angle * 2.2));
    fly = { whole: h >= homeHeight() * 0.98, from: { ...view }, lat: clampLat(lat), dLon: wrap(lon - view.lon), h, arc, t: 0, ms: 900 + Math.min(900, angle * 700 + Math.abs(Math.log(h / view.h)) * 220) };
  }
  function zoom(factor, x, y) {
    if (slice.to) return;
    fly = chase = null;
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
    if (slice.to) return;
    if (calm.matches) return zoom(factor);
    glide = { to: clampH((glide ? glide.to : view.h) * factor) };
    fly = chase = null;
  }

  /* ---------- hands on the globe ---------- */
  const on = { pick: () => {}, hover: () => {}, frame: () => {}, touch: () => {} };
  const touches = new Map();
  let drag = null;
  const local = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  /** The thing nearest a point on screen. Small targets get a generous margin. */
  function pick(x, y, slop) {
    if (slice.to) return null;
    let best = null, score = Infinity;
    const z = markerZoom();
    for (const [type, set, base] of [['quake', quakes, 0], ['volcano', volcanoes, 5]]) {
      if (!set.mesh.visible) continue;
      for (const it of set.items) {
        const r = (it.now ?? it.r) * z;
        if (r <= 0) continue;
        const p = project(it.lat, it.lon, 1.015);
        if (!p) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d > r + slop) continue;
        // Inside a dot beats near a dot; a small dot on top of a big one wins.
        const s = base + (d <= r ? r * 0.5 + d * 0.2 : 40 + d - r);
        if (s < score) { score = s; best = { type, item: it.item, x: p.x, y: p.y, r }; }
      }
    }
    if (best) return best;
    const g = ground(x, y);
    if (!g) return null;
    const [lat, lon] = toLatLon(g);
    return { type: 'ground', lat, lon, plate: pieces.find(p => p.contains(g)) || null };
  }

  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = local(e);
    touches.set(e.pointerId, [x, y]);
    fly = spin = glide = chase = null;
    drag = { x, y, x0: x, y0: y, moved: false, t: performance.now(), vx: 0, vy: 0, pinch: null };
    on.touch();
    on.hover(null);
  });
  canvas.addEventListener('pointermove', e => {
    const [x, y] = local(e);
    if (!drag) {
      if (e.pointerType === 'mouse') { const p = pick(x, y, 7); canvas.style.cursor = p && p.type !== 'ground' ? 'pointer' : 'grab'; on.hover(p, x, y); }
      return;
    }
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
    drag.moved = true;
    canvas.style.cursor = 'grabbing';
    const now = performance.now(), dt = Math.max(1, now - drag.t);
    turn(x - drag.x, y - drag.y);
    drag.vx = mix(drag.vx, (x - drag.x) / dt, 0.5);
    drag.vy = mix(drag.vy, (y - drag.y) / dt, 0.5);
    Object.assign(drag, { x, y, t: now });
  });
  function turn(dx, dy) {
    if (slice.to) {
      slice.yaw = Math.max(-1.1, Math.min(1.1, slice.yaw + dx * 0.005));
      slice.lean = Math.max(-0.45, Math.min(0.7, slice.lean + dy * 0.004));
    } else {
      const k = 1 / pxPerRad() / D;
      view.lat = clampLat(view.lat + dy * k);
      view.lon = wrap(view.lon - (dx * k) / Math.max(0.3, Math.cos(view.lat * D)));
    }
    dirty = true;
  }
  function release(e) {
    touches.delete(e.pointerId);
    if (!drag || touches.size) return;
    const d = drag;
    drag = null;
    canvas.style.cursor = 'grab';
    if (!d.moved && e.type === 'pointerup') { const [x, y] = local(e); on.pick(pick(x, y, e.pointerType === 'mouse' ? 8 : 18), x, y); return; }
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
    on.touch();
  }, { passive: false });
  canvas.addEventListener('dblclick', e => { const g = ground(...local(e)); if (g && !slice.to) { const [lat, lon] = toLatLon(g); flyTo(lat, lon, ((view.h * 0.5) / lens()) * RE * free()); } });
  canvas.addEventListener('keydown', e => {
    const step = 46, k = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (k) { chase = null; turn(...k); }
    else if (e.key === '+' || e.key === '=') zoomBy(0.6);
    else if (e.key === '-' || e.key === '_') zoomBy(1 / 0.6);
    else if (e.key === '0') home();
    else return;
    on.touch();
    e.preventDefault();
  });
  function home() { if (slice.to) return; flyTo(view.lat, view.lon, 1e9); }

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
    if (chase && !fly) {
      const t = calm.matches ? 1 : 1 - Math.exp(-dt / 420), dLon = wrap(chase.lon - view.lon), far = Math.abs(dLon) + Math.abs(chase.lat - view.lat) + Math.abs(Math.log(chase.h / view.h)) * 40;
      if (far > 0.05) {
        view.lat = mix(view.lat, chase.lat, t);
        view.lon = wrap(view.lon + dLon * t);
        view.h *= (chase.h / view.h) ** t;
        dirty = true;
      }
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
    if (slice.k !== slice.to) {
      const step = dt / 1700;
      slice.k = slice.to > slice.k ? Math.min(1, slice.k + step) : Math.max(0, slice.k - step * 1.5);
      dirty = true;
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
        p.up = 0.95 * left ** 3;
        p.mesh.position.set(...p.centre).multiplyScalar(p.up);
      });
      if (landing > LAND_MS) landing = null;
      dirty = true;
    } else for (const p of pieces) if (p.up !== p.target) {
      p.up = calm.matches || Math.abs(p.up - p.target) < 2e-4 ? p.target : mix(p.up, p.target, 1 - Math.exp(-dt / 120));
      p.mesh.position.set(...p.centre).multiplyScalar(p.up);
      dirty = true;
    }
    on.frame(dt, now);
    if (!dirty) return;
    dirty = false;
    place();
    drawLines();
    renderer.render(scene, camera);
    on.drawn?.(now);
  }
  requestAnimationFrame(loop);

  return {
    canvas, on, pieces, quakes, volcanoes, view, slice,
    flyTo, follow, zoomBy, home, project, pick, ground, ring, setFelt, setFault, setAsh, openAt, close, setWaveTime, wavePoint, onFace,
    pxPerDegree: () => pxPerRad() * D,
    dotZoom: () => markerZoom(),
    get landing() { return landing !== null; },
    size: () => ({ W, H, inset: insetTo }),
    feltRing(on = true) { ring('felt', 'accent', on && feltAt ? feltAt.at : null, feltAt?.deg); },
    setInset(i) {
      const wasHome = view.h > homeHeight() * 0.98;
      Object.assign(insetTo, i);
      if (fly?.whole) fly.h = homeHeight();
      else if (wasHome && !fly) glide = { to: homeHeight() };
      dirty = true;
    },
    lift(id) { for (const p of pieces) p.target = p.id === id ? Math.min(0.055, 0.03 + p.share * 0.1) : 0; },
    show(set, yes) { set.on = yes; dirty = true; },
    redraw() { dirty = true; },
    world, scene,
  };
}
