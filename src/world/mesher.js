import * as THREE from 'three';

/**
 * Writes geometry straight into typed arrays that grow as needed and are
 * reused from one square to the next, so building the city leaves nothing
 * for the garbage collector.
 *
 * Normals and colours are bytes, texture coordinates half as many bytes as
 * usual: a vertex is 28 bytes, which matters when there are millions.
 */
export class Mesher {
  /** @param {boolean} fac also carry four free bytes per vertex (`aFac`) */
  constructor(fac = false) {
    this.hasFac = fac;
    this.cap = 0;
    this.icap = 0;
    this.v = 0;
    this.n = 0;
    this.fac0 = 0; this.fac1 = 0; this.fac2 = 0; this.fac3 = 0;
    this.r = 255; this.g = 255; this.b = 255;
    this._grow(4096);
    this._growI(8192);
  }

  _grow(n) {
    const cap = Math.max(n, this.cap * 2);
    const up = (a, T, k) => { const b = new T(cap * k); if (a) b.set(a); return b; };
    this.pos = up(this.pos, Float32Array, 3);
    this.nor = up(this.nor, Int8Array, 4);
    this.uv = up(this.uv, Float32Array, 2);
    this.col = up(this.col, Uint8Array, 4);
    if (this.hasFac) this.fac = up(this.fac, Uint8Array, 4);
    this.cap = cap;
  }

  _growI(n) {
    const cap = Math.max(n, this.icap * 2);
    const b = new Uint32Array(cap);
    if (this.idx) b.set(this.idx);
    this.idx = b;
    this.icap = cap;
  }

  reset() { this.v = 0; this.n = 0; return this; }

  /** Linear colour from an sRGB hex, for the vertices that follow. */
  colour(hex, k = 1) {
    const c = linear(hex);
    this.r = Math.min(255, c[0] * k); this.g = Math.min(255, c[1] * k); this.b = Math.min(255, c[2] * k);
    return this;
  }

  /** The four free bytes for the vertices that follow. */
  style(a, b = 0, c = 0, d = 0) { this.fac0 = a; this.fac1 = b; this.fac2 = c; this.fac3 = d; return this; }

  vert(x, y, z, nx, ny, nz, u, v) {
    const i = this.v++;
    if (i >= this.cap) this._grow(i + 1);
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.nor[i * 4] = nx * 127; this.nor[i * 4 + 1] = ny * 127; this.nor[i * 4 + 2] = nz * 127;
    this.uv[i * 2] = u; this.uv[i * 2 + 1] = v;
    this.col[i * 4] = this.r; this.col[i * 4 + 1] = this.g; this.col[i * 4 + 2] = this.b; this.col[i * 4 + 3] = 255;
    if (this.hasFac) {
      this.fac[i * 4] = this.fac0; this.fac[i * 4 + 1] = this.fac1;
      this.fac[i * 4 + 2] = this.fac2; this.fac[i * 4 + 3] = this.fac3;
    }
    return i;
  }

  tri(a, b, c) {
    if (this.n + 3 > this.icap) this._growI(this.n + 3);
    this.idx[this.n++] = a; this.idx[this.n++] = b; this.idx[this.n++] = c;
  }

  /** Two triangles from four corners given anticlockwise as you look at them. */
  face(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }

  /** A flat quad from four corners, anticlockwise seen from outside. */
  quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    const e1x = bx - ax; const e1y = by - ay; const e1z = bz - az;
    const e2x = dx - ax; const e2y = dy - ay; const e2z = dz - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const a = this.vert(ax, ay, az, nx, ny, nz, u0, v0);
    this.vert(bx, by, bz, nx, ny, nz, u1, v0);
    this.vert(cx, cy, cz, nx, ny, nz, u1, v1);
    this.vert(dx, dy, dz, nx, ny, nz, u0, v1);
    this.face(a, a + 1, a + 2, a + 3);
    return a;
  }

  /**
   * A box standing in a turned frame.
   * @param {number} cx,cz where the frame's origin is, `yaw` how it is turned
   * @param sides which faces to draw, any of `f b l r t u` (+Z −Z −X +X top under)
   */
  box(cx, cz, yaw, x0, x1, y0, y1, z0, z1, sides = 'fblrtu', k = 0.25) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const X = (x, z) => cx + x * c + z * s;
    const Z = (x, z) => cz - x * s + z * c;
    const w = (x1 - x0) * k; const h = (y1 - y0) * k; const d = (z1 - z0) * k;
    const q = (xa, ya, za, xb, yb, zb, xc, yc, zc, xd, yd, zd, u, v) =>
      this.quad(X(xa, za), ya, Z(xa, za), X(xb, zb), yb, Z(xb, zb), X(xc, zc), yc, Z(xc, zc), X(xd, zd), yd, Z(xd, zd), 0, 0, u, v);
    if (sides.includes('f')) q(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, w, h);
    if (sides.includes('b')) q(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, w, h);
    if (sides.includes('r')) q(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, d, h);
    if (sides.includes('l')) q(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, d, h);
    if (sides.includes('t')) q(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, w, d);
    if (sides.includes('u')) q(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, w, d);
  }

  /** An upright tapering column. */
  column(x, y, z, r0, r1, h, seg = 6, cap = false) {
    const base = this.v;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      this.vert(x + c * r0, y, z + s * r0, c, 0, s, i / seg, 0);
      this.vert(x + c * r1, y + h, z + s * r1, c, 0, s, i / seg, h * 0.25);
    }
    for (let i = 0; i < seg; i++) {
      const a = base + i * 2;
      this.face(a + 2, a, a + 1, a + 3);
    }
    if (cap) {
      const m = this.vert(x, y + h, z, 0, 1, 0, 0.5, 0.5);
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        this.vert(x + Math.cos(a) * r1, y + h, z + Math.sin(a) * r1, 0, 1, 0, 0.5, 0.5);
      }
      for (let i = 0; i < seg; i++) this.tri(m, m + i + 2, m + i + 1);
    }
  }

  /** Copies what has been written so far into a geometry of its own. */
  build() {
    if (!this.n) return null;
    const g = new THREE.BufferGeometry();
    const v = this.v;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, v * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, v * 4), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, v * 2), 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, v * 4), 4, true));
    if (this.hasFac) g.setAttribute('aFac', new THREE.BufferAttribute(this.fac.slice(0, v * 4), 4, false));
    g.setIndex(new THREE.BufferAttribute(v > 65535 ? this.idx.slice(0, this.n) : new Uint16Array(this.idx.subarray(0, this.n)), 1));
    g.computeBoundingSphere();
    return g;
  }
}

const _lin = new Map();
const _c = new THREE.Color();
/** Linear 0–255 components of an sRGB hex. */
export function linear(hex) {
  let c = _lin.get(hex);
  if (!c) {
    _c.set(hex);
    _lin.set(hex, (c = [_c.r * 255, _c.g * 255, _c.b * 255]));
  }
  return c;
}
