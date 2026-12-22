import * as THREE from 'three';
import { BLD, buildingAt } from './cityData.js';
import { eachHome, setHomeLook, homeOf } from './homes.js';

/**
 * Walls that are a photograph of themselves.
 *
 * Whoever stands in front of a building can photograph it and point out the
 * wall's four corners. The picture is then pulled square — the ground may
 * slope, so the wall is not a rectangle but whatever the map and the hill make
 * of it — and hung on that wall in the game. Pictures never leave the browser
 * they were added in: they are kept in its own database.
 */

const DB = 'kecioren-fotograflar';
const REACH = 750;
const PX = 1024;

let opening = null;
const base = () => (opening ||= new Promise((ok, no) => {
  const q = indexedDB.open(DB, 1);
  q.onupgradeneeded = () => q.result.createObjectStore('foto');
  q.onsuccess = () => ok(q.result);
  q.onerror = () => no(q.error);
}));
async function store(mode, fn) {
  const db = await base();
  return new Promise((ok, no) => {
    const t = db.transaction('foto', mode);
    const r = fn(t.objectStore('foto'));
    t.oncomplete = () => ok(r?.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
const keyOf = (i, f) => `${Math.round(BLD.x[i])},${Math.round(BLD.z[i])}/${f}`;

// --------------------------------------------------------- pulling it square
/** The eight numbers that take four points onto four others, `[x, y, u, v]` each. */
export function homography(pairs) {
  const A = [];
  for (const [x, y, u, v] of pairs) {
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-10) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = A[r][c] / A[c][c];
      if (k) for (let q = c; q < 9; q++) A[r][q] -= k * A[c][q];
    }
  }
  return A.map((r, i) => r[8] / r[i]);
}

/** Do four corners, given in order, go round without crossing or folding in? */
export function goodCorners(P) {
  let way = 0;
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [P[i], P[(i + 1) % 4], P[(i + 2) % 4]];
    const s = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(s) < 60 || (way && Math.sign(s) !== way)) return false;
    way = Math.sign(s);
  }
  return true;
}

/**
 * The wall as it is, out of a photograph of it.
 * @param {ImageData} img
 * @param {{x,y}[]} P its corners in the picture: ground left, ground right,
 *   eaves right, eaves left, as seen from the street
 * @param {object} F the wall
 * @param {number} top height of its eaves
 * @param {number} px how large to make it, along its longer side
 */
export function straighten(img, P, F, top, px = PX) {
  const low = Math.min(F.gA, F.gB);
  const tall = top - low;
  const k = px / Math.max(F.span, tall);
  const W = Math.max(8, Math.round(F.span * k));
  const H = Math.max(8, Math.round(tall * k));
  const at = (y) => ((top - y) / tall) * H;
  const h = homography([[0, at(F.gA), P[0].x, P[0].y], [W, at(F.gB), P[1].x, P[1].y], [W, 0, P[2].x, P[2].y], [0, 0, P[3].x, P[3].y]]);
  if (!h) return null;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const out = ctx.createImageData(W, H);
  const { data: s, width: sw, height: sh } = img;
  for (let y = 0, o = 0; y < H; y++) {
    for (let x = 0; x < W; x++, o += 4) {
      const w = h[6] * x + h[7] * y + 1;
      const u = Math.max(0, Math.min(sw - 1.001, (h[0] * x + h[1] * y + h[2]) / w));
      const v = Math.max(0, Math.min(sh - 1.001, (h[3] * x + h[4] * y + h[5]) / w));
      const iu = u | 0; const iv = v | 0;
      const fu = u - iu; const fv = v - iv;
      const a = (iv * sw + iu) * 4;
      const b = a + sw * 4;
      for (let c = 0; c < 3; c++) {
        out.data[o + c] = (s[a + c] * (1 - fu) + s[a + 4 + c] * fu) * (1 - fv) + (s[b + c] * (1 - fu) + s[b + 4 + c] * fu) * fv;
      }
      out.data[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return canvas;
}

/** What the plaster is painted: the commonest colour that is not a window. */
export function plasterOf(canvas) {
  const S = 96;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, S, S);
  const { data } = ctx.getImageData(0, 0, S, S);
  const bins = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (r * 0.3 + g * 0.59 + b * 0.11 < 72) continue;
    const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = bins.get(k) || [0, 0, 0, 0];
    e[0]++; e[1] += r; e[2] += g; e[3] += b;
    bins.set(k, e);
  }
  // neighbouring shades of the same paint count together
  let best = null;
  let most = 0;
  for (const k of bins.keys()) {
    const sum = [0, 0, 0, 0];
    for (let r = -1; r <= 1; r++) for (let g = -1; g <= 1; g++) for (let b = -1; b <= 1; b++) {
      const e = bins.get(k + r * 256 + g * 16 + b);
      if (e) for (let q = 0; q < 4; q++) sum[q] += e[q];
    }
    if (sum[0] > most) { most = sum[0]; best = sum; }
  }
  if (!best) return null;
  const [n, r, g, b] = best;
  return (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n);
}

// ------------------------------------------------------------- on the walls
export class PhotoWalls {
  constructor(buildings) {
    this.buildings = buildings;
    this.group = new THREE.Group();
    this.group.name = 'fotograf-cepheler';
    this.shown = new Map();
    this._x = Infinity;
    this._z = Infinity;
  }

  /** Hangs a straightened picture on wall `f` of building `i`, and keeps it. */
  async add(i, f, canvas, street) {
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.86));
    await store('readwrite', (s) => s.put(blob, keyOf(i, f)));
    const x = BLD.x[i];
    const z = BLD.z[i];
    const look = { foto: [...new Set([...(homeOf(x, z)?.foto || []), f])] };
    // the other walls are painted to match the one we have seen
    if (street) look.tint = plasterOf(canvas) ?? undefined;
    setHomeLook(x, z, look);
    this._drop(keyOf(i, f));
    this.again();
  }

  async remove(i, f = -1) {
    const x = BLD.x[i];
    const z = BLD.z[i];
    const all = homeOf(x, z)?.foto || [];
    const gone = f < 0 ? all : [f];
    if (homeOf(x, z)) setHomeLook(x, z, { foto: all.filter((q) => !gone.includes(q)) });
    for (const q of gone) this._drop(keyOf(i, q));
    await store('readwrite', (s) => { for (const q of gone) s.delete(keyOf(i, q)); }).catch(() => {});
  }

  /** The picture on a wall as something to draw, or null. */
  async picture(i, f) {
    const blob = await store('readonly', (s) => s.get(keyOf(i, f))).catch(() => null);
    return blob ? createImageBitmap(blob) : null;
  }

  again() { this._x = Infinity; }

  _drop(key) {
    const e = this.shown.get(key);
    if (!e) return;
    this.shown.delete(key);
    if (!e.mesh) return;
    e.mesh.removeFromParent();
    e.mesh.geometry.dispose();
    e.mesh.material.map.dispose();
    e.mesh.material.dispose();
  }

  update(x, z) {
    if (Math.hypot(x - this._x, z - this._z) < 40) return;
    this._x = x;
    this._z = z;
    const keep = new Set();
    eachHome((hx, hz, look) => {
      if (!look.foto?.length || Math.hypot(hx - x, hz - z) > REACH) return;
      let i = buildingAt(hx, hz, 0.8);
      // a courtyard's middle is not in the building: look for the one it is the middle of
      if (i < 0 || Math.hypot(BLD.x[i] - hx, BLD.z[i] - hz) > 1) i = nearest(hx, hz);
      if (i < 0) return;
      for (const f of look.foto) {
        const key = keyOf(i, f);
        keep.add(key);
        if (!this.shown.has(key)) this._show(i, f, key);
      }
    });
    for (const key of [...this.shown.keys()]) if (!keep.has(key)) this._drop(key);
  }

  async _show(i, f, key) {
    const e = { i, f, mesh: null, canvas: null, cut: 0 };
    this.shown.set(key, e);
    const img = await this.picture(i, f);
    if (!img || this.shown.get(key) !== e) return;
    e.canvas = document.createElement('canvas');
    e.canvas.width = img.width; e.canvas.height = img.height;
    e.canvas.getContext('2d').drawImage(img, 0, 0);
    img.close?.();
    const map = new THREE.CanvasTexture(e.canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.85, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    e.mesh = new THREE.Mesh(this._sheet(i, f, e), mat);
    e.mesh.receiveShadow = true;
    e.mesh.matrixAutoUpdate = false;
    this.group.add(e.mesh);
  }

  _sheet(i, f, e) {
    const b = this.buildings.spec(i);
    const F = b.faces[f % b.faces.length];
    const low = Math.min(F.gA, F.gB);
    e.F = F; e.low = low; e.top = b.top;
    const o = 0.05;
    const x0 = F.x + F.ox * o; const z0 = F.z + F.oz * o;
    const x1 = x0 + F.ax * F.span; const z1 = z0 + F.az * F.span;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x0, low, z0, x1, low, z1, x1, b.top, z1, x0, b.top, z0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 2, 3].flatMap(() => [F.ox, 0, F.oz]), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  }

  /** The building itself has changed height: the pictures stretch with it. */
  refit(i) {
    for (const e of this.shown.values()) {
      if (e.i !== i || !e.mesh) continue;
      e.mesh.geometry.dispose();
      e.mesh.geometry = this._sheet(i, e.f, e);
    }
  }

  /** A wall was driven through: the picture has the same hole in it. */
  pierce(item) {
    const holes = item.box?.holes;
    if (!holes) return;
    for (const e of this.shown.values()) {
      if (e.i !== item.index || !e.mesh) continue;
      const wall = item.walls.find((w) => w.face === e.f);
      if (!wall) continue;
      const W = e.canvas.width;
      const H = e.canvas.height;
      const ctx = e.canvas.getContext('2d');
      const up = (y) => H - ((y - e.low) / (e.top - e.low)) * H;
      const y0 = item.y + (wall.baseY ?? 0);
      let did = false;
      for (const h of holes.slice(e.cut)) {
        const dx = h.x - e.F.x; const dz = h.z - e.F.z;
        if (Math.abs(dx * e.F.ox + dz * e.F.oz) > 0.6) continue;
        const u = dx * e.F.ax + dz * e.F.az;
        const r = h.r - 0.5;
        ctx.save();
        ctx.beginPath();
        for (let k = 0; k <= 14; k++) {
          const a = (k / 14) * Math.PI;
          const j = 0.9 + ((k * 7919) % 13) / 60;
          ctx.lineTo(((u + Math.cos(a) * r * j) / e.F.span) * W, up(y0 + Math.sin(a) ** 0.4 * (wall.bandH ?? 3.4) * j));
        }
        ctx.lineTo(((u - r) / e.F.span) * W, H + 4);
        ctx.lineTo(((u + r) / e.F.span) * W, H + 4);
        ctx.clip();
        ctx.clearRect(0, 0, W, H);
        ctx.restore();
        did = true;
      }
      e.cut = holes.length;
      if (did) e.mesh.material.map.needsUpdate = true;
    }
  }
}

function nearest(x, z) {
  for (let i = 0; i < BLD.n; i++) if (Math.abs(BLD.x[i] - x) < 0.6 && Math.abs(BLD.z[i] - z) < 0.6) return i;
  return -1;
}
