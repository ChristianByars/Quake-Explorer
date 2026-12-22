// Loads NASA's sharper map tiles and keeps the ones in use on the graphics card.
import * as THREE from 'three';
import { FIRST, LAST, PIXELS, grid } from './tiles.js';

const address = t => `https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/BlueMarble_ShadedRelief_Bathymetry/default/500m/${t.level}/${t.row}/${t.col}.jpeg`;
const SLOTS = 48; // tiles kept: one full view, and as many again from the views before it
const FADE = 200; // ms
const REST = 15e3; // ms without a use before the graphics memory is given back
const RETRY = 30e3; // ms before a failed tile is asked for again
const GIVE_UP = 3; // this many different tiles failing, and none arriving, means NASA can't be reached. Then nothing is asked for a while, twice as long each time.
const [COLS, ROWS] = grid(LAST);
const name = t => `${t.level}/${t.row}/${t.col}`;

export function createDetail(renderer, calm) {
  // For every sharpest-level cell of the map, which tiles to draw there. surface.js reads it.
  const cells = new Uint8Array(COLS * ROWS * 4);
  const pages = new THREE.DataTexture(cells, COLS, ROWS);
  pages.needsUpdate = true;
  const uniforms = { tiles: { value: null }, pages: { value: pages }, detail: { value: 0 } };
  const have = new Map(), asked = new Map(), failed = new Map(), misses = new Set(), arrived = [];
  let wanted = [], used = 0, stale = false, retryAt = 0, wait = RETRY;

  function open() {
    const t = new THREE.DataArrayTexture(null, PIXELS, PIXELS, SLOTS);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    t.generateMipmaps = true;
    t.source.dataReady = false; // room for the tiles, which come one at a time
    t.needsUpdate = true;
    renderer.initTexture(t);
    t.generateMipmaps = false; // done by hand, once for each batch
    uniforms.tiles.value = t;
  }
  /** Forgets every tile. `lost`: the graphics card already has, so there is nothing to hand back. */
  function clear(lost) {
    for (const stop of asked.values()) stop.abort();
    for (const a of arrived.splice(0)) a.image.close();
    asked.clear();
    have.clear();
    if (!lost) uniforms.tiles.value?.dispose();
    uniforms.tiles.value = null;
    uniforms.detail.value = 0;
    stale = true;
  }

  async function ask(t) {
    const key = name(t), stop = new AbortController();
    asked.set(key, stop);
    try {
      const answer = await fetch(address(t), { signal: stop.signal });
      if (!answer.ok) throw new Error(answer.status);
      const image = await createImageBitmap(await answer.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      if (stop.signal.aborted) return image.close();
      arrived.push({ t, key, image });
      misses.clear(); // NASA is there after all
      retryAt = 0;
      wait = RETRY;
    } catch {
      if (stop.signal.aborted) return;
      asked.delete(key); // the bundled photo stays; try again later
      failed.set(key, performance.now() + RETRY);
      misses.add(key);
      if (misses.size >= GIVE_UP && performance.now() >= retryAt) { retryAt = performance.now() + wait; wait = Math.min(wait * 2, 6e5); }
    }
  }
  /** A free place, or the one unused for longest. */
  function slot() {
    const taken = new Set([...have.values()].map(h => h.slot));
    for (let i = 0; i < SLOTS; i++) if (!taken.has(i)) return i;
    const [key, old] = [...have].reduce((a, b) => (b[1].used < a[1].used ? b : a));
    have.delete(key);
    return old.slot;
  }
  function receive(now) {
    if (!arrived.length) return;
    if (!uniforms.tiles.value) open();
    const array = uniforms.tiles.value;
    for (const { t, key, image } of arrived.splice(0, 2)) { // two a frame, so turning stays smooth
      const source = new THREE.Texture(image), at = slot();
      renderer.copyTextureToTexture(source, array, null, new THREE.Vector3(0, 0, at));
      image.close();
      source.dispose();
      asked.delete(key);
      have.set(key, { ...t, slot: at, used, born: calm.matches ? -FADE : now });
    }
    const gl = renderer.getContext();
    renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(array).__webglTexture);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    stale = true;
  }
  function chart(now) {
    let fading = false;
    cells.fill(0);
    for (const h of [...have.values()].sort((a, b) => a.level - b.level)) {
      const shown = Math.min(1, (now - h.born) / FADE), n = 2 ** (LAST - h.level);
      if (shown < 1) fading = true;
      for (let r = h.row * n; r < (h.row + 1) * n; r++)
        for (let c = h.col * n; c < (h.col + 1) * n; c++) {
          const i = (r * COLS + c) * 4;
          if (cells[i]) { cells[i + 2] = cells[i]; cells[i + 1] = (cells[i + 1] % 4) * 4; }
          cells[i] = h.slot + 1;
          cells[i + 1] += h.level - FIRST;
          cells[i + 3] = Math.round(shown * 255);
        }
    }
    pages.needsUpdate = true;
    stale = fading;
  }

  return {
    uniforms, clear,
    // These two are for browser checks.
    get busy() { return asked.size > 0 || stale; },
    shown: () => [...have.keys()],
    /** Asks for the tiles a view needs, and drops requests that no longer matter. */
    want(tiles) {
      wanted = tiles;
      used = performance.now();
      const keep = new Set(tiles.map(name));
      for (const [key, stop] of asked) if (!keep.has(key)) { stop.abort(); asked.delete(key); }
      for (let i = arrived.length; i--;) if (!keep.has(arrived[i].key)) arrived.splice(i, 1)[0].image.close();
      for (const key of keep) if (have.has(key)) have.get(key).used = used;
    },
    /** Once a frame. Returns true while something on the globe is still changing. */
    tick(now, dt) {
      if (now >= retryAt) for (const t of wanted) if (!have.has(name(t)) && !asked.has(name(t)) && !(now < failed.get(name(t)))) ask(t);
      receive(now);
      const to = wanted.length && have.size ? 1 : 0, from = uniforms.detail.value;
      uniforms.detail.value = calm.matches ? to : to > from ? Math.min(1, from + dt / FADE) : Math.max(to, from - dt / FADE);
      if (!wanted.length && have.size && now - used > REST) clear();
      const moved = stale || uniforms.detail.value !== from;
      if (stale) chart(now);
      return moved;
    },
  };
}
