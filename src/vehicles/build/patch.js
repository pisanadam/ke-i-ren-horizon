import * as THREE from 'three';

/**
 * Sheet metal.
 *
 * A body is pressed as one smooth skin and then cut: the windows, the lamps,
 * the wheel arches and the shut lines are all taken out of the same surface
 * with a line drawn on it. That is why a headlamp here follows the wing to
 * the millimetre — it *is* the wing, in another material.
 *
 * A vertex carries where it is, which way it faces, and six numbers saying
 * where on the car it is; a cut is any function of those that is positive on
 * the piece to be taken out. The crossing is found along each triangle's
 * edges, so the edge of a cut is exact however coarse the mesh.
 */
export const STRIDE = 12;
/** Offsets of the six address numbers. */
export const A = 6; export const B = 7; export const UP = 8; export const DN = 9; export const INN = 10; export const PZ = 11;

export class Pool {
  constructor(cap = 6000) { this.d = new Float32Array(cap * STRIDE); this.n = 0; }

  add() {
    if ((this.n + 1) * STRIDE > this.d.length) {
      const d = new Float32Array(this.d.length * 2);
      d.set(this.d);
      this.d = d;
    }
    return this.n++;
  }

  lerp(i, j, t) {
    const k = this.add();
    const { d } = this;
    for (let o = 0; o < STRIDE; o++) d[k * STRIDE + o] = d[i * STRIDE + o] + (d[j * STRIDE + o] - d[i * STRIDE + o]) * t;
    const o = k * STRIDE + 3;
    const l = Math.hypot(d[o], d[o + 1], d[o + 2]) || 1;
    d[o] /= l; d[o + 1] /= l; d[o + 2] /= l;
    return k;
  }

  copy(i, dx = 0, dy = 0, dz = 0) {
    const k = this.add();
    const { d } = this;
    for (let o = 0; o < STRIDE; o++) d[k * STRIDE + o] = d[i * STRIDE + o];
    d[k * STRIDE] += dx; d[k * STRIDE + 1] += dy; d[k * STRIDE + 2] += dz;
    return k;
  }
}

export class Patch {
  /** @param {Pool} pool @param {number[]} t flat list: i, j, k, kind */
  constructor(pool, t = []) { this.pool = pool; this.t = t; }

  get size() { return this.t.length / 4; }

  add(other) { for (const v of other.t) this.t.push(v); return this; }

  /**
   * Cuts along f = 0. Returns `[inside, outside, segments]`; the segments run
   * round the inside piece with it on their left.
   * @param {(d:Float32Array, o:number)=>number} f
   */
  split(f, kinds = 255) {
    const { pool, t } = this;
    const val = new Float32Array(pool.n).fill(NaN);
    const at = (i) => {
      let v = val[i];
      if (v !== v) { v = f(pool.d, i * STRIDE); if (Math.abs(v) < 2e-5) v = 2e-5; val[i] = v; }
      return v;
    };
    const cut = new Map();
    const cross = (i, j) => {
      const lo = Math.min(i, j);
      const hi = Math.max(i, j);
      const key = lo * 4194304 + hi;
      let k = cut.get(key);
      if (k === undefined) { k = pool.lerp(lo, hi, val[lo] / (val[lo] - val[hi])); cut.set(key, k); }
      return k;
    };
    const inn = [];
    const out = [];
    const segs = [];
    for (let q = 0; q < t.length; q += 4) {
      let a = t[q]; let b = t[q + 1]; let c = t[q + 2];
      const kind = t[q + 3];
      if (!(kind & kinds)) { out.push(a, b, c, kind); continue; }
      const sa = at(a) > 0; const sb = at(b) > 0; const sc = at(c) > 0;
      const n = sa + sb + sc;
      if (n === 3) { inn.push(a, b, c, kind); continue; }
      if (n === 0) { out.push(a, b, c, kind); continue; }
      // turn the odd one out to the front
      const odd = n === 1;
      if (sb === odd && sa !== odd && sc !== odd) { const x = a; a = b; b = c; c = x; } else if (sc === odd && sa !== odd && sb !== odd) { const x = c; c = b; b = a; a = x; }
      const p = cross(a, b);
      const r = cross(a, c);
      const one = odd ? inn : out;
      const two = odd ? out : inn;
      one.push(a, p, r, kind);
      two.push(p, b, c, kind, p, c, r, kind);
      if (odd) segs.push(p, r); else segs.push(r, p);
    }
    return [new Patch(pool, inn), new Patch(pool, out), segs];
  }

  /** Splits long triangles near f = 0, so a small shape cuts cleanly. */
  refine(f, h, kinds = 255) {
    const { pool } = this;
    const L = (i, j) => { const { d } = pool; i *= STRIDE; j *= STRIDE; return Math.hypot(d[i] - d[j], d[i + 1] - d[j + 1], d[i + 2] - d[j + 2]); };
    const done = [];
    const todo = [...this.t];
    const mid = new Map();
    while (todo.length) {
      const kind = todo.pop(); const c = todo.pop(); const b = todo.pop(); const a = todo.pop();
      const ab = L(a, b); const bc = L(b, c); const ca = L(c, a);
      const m = Math.max(ab, bc, ca);
      if (!(kind & kinds) || m < h) { done.push(a, b, c, kind); continue; }
      const { d } = pool;
      const near = Math.min(Math.abs(f(d, a * STRIDE)), Math.abs(f(d, b * STRIDE)), Math.abs(f(d, c * STRIDE)));
      if (near > m) { done.push(a, b, c, kind); continue; }
      const half = (i, j) => { const k = Math.min(i, j) * 4194304 + Math.max(i, j); let v = mid.get(k); if (v === undefined) { v = pool.lerp(i, j, 0.5); mid.set(k, v); } return v; };
      if (m === ab) { const e = half(a, b); todo.push(a, e, c, kind, e, b, c, kind); } else if (m === bc) { const e = half(b, c); todo.push(a, b, e, kind, a, e, c, kind); } else { const e = half(c, a); todo.push(a, b, e, kind, e, b, c, kind); }
    }
    this.t = done;
    return this;
  }

  /** The same piece moved along its own normals; `flip` faces it the other way. */
  offset(dist, flip = false) {
    const { pool, t } = this;
    const map = new Map();
    const move = (i) => {
      let k = map.get(i);
      if (k === undefined) {
        const o = i * STRIDE;
        const { d } = pool;
        k = pool.copy(i, d[o + 3] * dist, d[o + 4] * dist, d[o + 5] * dist);
        if (flip) { const q = k * STRIDE; pool.d[q + 3] *= -1; pool.d[q + 4] *= -1; pool.d[q + 5] *= -1; }
        map.set(i, k);
      }
      return k;
    };
    const out = [];
    for (let q = 0; q < t.length; q += 4) {
      const a = move(t[q]); const b = move(t[q + 1]); const c = move(t[q + 2]);
      if (flip) out.push(a, c, b, t[q + 3]); else out.push(a, b, c, t[q + 3]);
    }
    return new Patch(pool, out);
  }

  /** Straight shift. */
  shift(dx, dy, dz) {
    const map = new Map();
    const move = (i) => { let k = map.get(i); if (k === undefined) { k = this.pool.copy(i, dx, dy, dz); map.set(i, k); } return k; };
    return new Patch(this.pool, this.t.map((v, i) => (i % 4 === 3 ? v : move(v))));
  }
}

/**
 * The thickness of a cut edge: a wall running in from the segments, `depth`
 * along the surface's own normal, or along `dir` when one is given.
 */
export function wall(pool, segs, depth, dir = null) {
  const t = [];
  for (let s = 0; s < segs.length; s += 2) {
    const quad = [segs[s], segs[s + 1]].map((i) => {
      const { d } = pool;
      const o = i * STRIDE;
      const v = dir || [-d[o + 3], -d[o + 4], -d[o + 5]];
      return [pool.copy(i), pool.copy(i, v[0] * depth, v[1] * depth, v[2] * depth)];
    });
    const [p, p2] = quad[0];
    const [q, q2] = quad[1];
    const { d } = pool;
    const P = p * STRIDE; const Q = q * STRIDE; const R = p2 * STRIDE;
    const ex = d[Q] - d[P]; const ey = d[Q + 1] - d[P + 1]; const ez = d[Q + 2] - d[P + 2];
    const fx = d[R] - d[P]; const fy = d[R + 1] - d[P + 1]; const fz = d[R + 2] - d[P + 2];
    let nx = ey * fz - ez * fy; let ny = ez * fx - ex * fz; let nz = ex * fy - ey * fx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (const i of [p, p2, q, q2]) { const o = i * STRIDE; d[o + 3] = nx; d[o + 4] = ny; d[o + 5] = nz; }
    t.push(p, q, q2, 1, p, q2, p2, 1);
  }
  return new Patch(pool, t);
}

/**
 * Collects pieces of one material and hands back one geometry, both halves of
 * the car. `shade(x, y, z)` darkens a vertex where light has trouble getting.
 */
export class Sheet {
  constructor() { this.parts = []; this.whole = []; }

  /** A patch from the right-hand... either half; it is mirrored on the way out. */
  add(patch, colour = 0xffffff, uv = null) { if (patch.t.length) this.parts.push({ patch, colour, uv }); return this; }

  /** An ordinary geometry, used as it is; `mirror` puts a second one opposite. */
  geo(g, colour = 0xffffff, mirror = false) { this.whole.push({ g, colour, mirror }); return this; }

  get empty() { return !this.parts.length && !this.whole.length; }

  /** @param {{shade?:Function, uv?:boolean, index?:boolean}} [o] */
  build(o = {}) {
    if (this.empty) return null;
    const pos = []; const nrm = []; const col = []; const uvs = []; const idx = [];
    const c = new THREE.Color();
    const put = (x, y, z, nx, ny, nz, u = 0, v = 0) => {
      const s = o.shade ? o.shade(x, y, z, nx, ny, nz) : 1;
      pos.push(x, y, z); nrm.push(nx, ny, nz); col.push(c.r * s, c.g * s, c.b * s);
      if (o.uv) uvs.push(u, v);
      return pos.length / 3 - 1;
    };
    for (const { patch, colour, uv } of this.parts) {
      const { d } = patch.pool;
      const { t } = patch;
      c.set(colour);
      for (const side of [1, -1]) {
        const map = new Map();
        const get = (i) => {
          let k = map.get(i);
          if (k === undefined) {
            const q = i * STRIDE;
            const w = uv ? uv(d, q) : null;
            k = put(d[q] * side, d[q + 1], d[q + 2], d[q + 3] * side, d[q + 4], d[q + 5], w ? w[0] * side : 0, w ? w[1] : 0);
            map.set(i, k);
          }
          return k;
        };
        for (let q = 0; q < t.length; q += 4) {
          const a = get(t[q]); const b = get(t[q + 1]); const e = get(t[q + 2]);
          if (side > 0) idx.push(a, b, e); else idx.push(a, e, b);
        }
      }
    }
    for (const { g, colour, mirror } of this.whole) {
      const p = g.attributes.position;
      if (!g.attributes.normal) g.computeVertexNormals();
      const n = g.attributes.normal;
      const vc = g.attributes.color;
      for (const side of mirror ? [1, -1] : [1]) {
        const base = pos.length / 3;
        for (let i = 0; i < p.count; i++) {
          if (vc) c.setRGB(vc.getX(i), vc.getY(i), vc.getZ(i)); else if (i === 0) c.set(colour);
          put(p.getX(i) * side, p.getY(i), p.getZ(i), n.getX(i) * side, n.getY(i), n.getZ(i));
        }
        const m = g.index ? g.index.count : p.count;
        for (let i = 0; i < m; i += 3) {
          const a = base + (g.index ? g.index.getX(i) : i);
          const b = base + (g.index ? g.index.getX(i + 1) : i + 1);
          const e = base + (g.index ? g.index.getX(i + 2) : i + 2);
          if (side > 0) idx.push(a, b, e); else idx.push(a, e, b);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
    if (o.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    geo.setIndex(new THREE.BufferAttribute(pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
    return geo;
  }
}

// -------------------------------------------------------------- drawing lines
/** Signed distance to a closed polygon `[[x,y],…]`; negative inside. */
export function sdPoly(P, x, y) {
  let d = Infinity;
  let s = 1;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const ex = P[j][0] - P[i][0]; const ey = P[j][1] - P[i][1];
    const wx = x - P[i][0]; const wy = y - P[i][1];
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)));
    const bx = wx - ex * t; const by = wy - ey * t;
    d = Math.min(d, bx * bx + by * by);
    const c1 = y >= P[i][1]; const c2 = y < P[j][1]; const c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}

/** Smooth minimum: two edges meeting in a rounded corner. */
export function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Monotone cubic through `[[x,y],…]` (x ascending): no overshoot, ever. */
export function curve(pts) {
  const n = pts.length;
  const x = pts.map((p) => p[0]);
  const y = pts.map((p) => p[1]);
  const m = new Array(n).fill(0);
  const s = [];
  for (let i = 0; i < n - 1; i++) s.push((y[i + 1] - y[i]) / (x[i + 1] - x[i] || 1e-6));
  m[0] = s[0]; m[n - 1] = s[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (s[i - 1] * s[i] <= 0) m[i] = 0;
    else { const a = x[i] - x[i - 1]; const b = x[i + 1] - x[i]; m[i] = (3 * (a + b)) / ((2 * b + a) / s[i - 1] + (b + 2 * a) / s[i]); }
  }
  return (v) => {
    if (v <= x[0]) return y[0] + (v - x[0]) * m[0] * 0;
    if (v >= x[n - 1]) return y[n - 1];
    let i = 0;
    while (v > x[i + 1]) i++;
    const h = x[i + 1] - x[i];
    const t = (v - x[i]) / h;
    const t2 = t * t; const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * y[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/** Samples f over [a,b] and softens every corner with a bell `r` wide. */
export function softened(f, a, b, r, n = 260) {
  const h = (b - a) / n;
  const raw = [];
  for (let i = 0; i <= n; i++) raw.push(f(a + h * i));
  const w = Math.max(1, Math.round((r * 2.2) / h));
  const out = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) {
    let s = 0; let k = 0;
    for (let j = -w; j <= w; j++) {
      // reflected through the ends, so a straight run stays straight
      let q = i + j; let v;
      if (q < 0) v = 2 * raw[0] - raw[Math.min(n, -q)]; else if (q > n) v = 2 * raw[n] - raw[Math.max(0, 2 * n - q)]; else v = raw[q];
      const g = Math.exp(-1.4 * ((j * h) / r) ** 2);
      s += v * g; k += g;
    }
    out[i] = s / k;
  }
  return (x) => {
    const p = Math.max(0, Math.min(n - 1e-6, (x - a) / h));
    const i = Math.floor(p);
    return out[i] + (out[i + 1] - out[i]) * (p - i);
  };
}
