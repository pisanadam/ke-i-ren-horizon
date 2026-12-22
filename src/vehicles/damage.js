import * as THREE from 'three';

/**
 * Bodywork giving way.
 *
 * Nothing ever comes off a car. What a crash does is push the sheet metal in:
 * whatever was hit leaves a flat (or, for a pole, a narrow) print as deep as
 * it went into the car, everything behind it is squeezed up like a concertina,
 * and the squeezed panels buckle into folds — the bonnet up in a tent, the
 * wings outwards, the doors into creases.
 *
 * The one rule the deformation must never break is that the body stays
 * watertight. That is why a vertex's displacement is a pure function of where
 * it is: two vertices sitting on top of each other at a panel seam are given
 * exactly the same push, so no gap can ever open between them. Weighting the
 * push by each vertex's own normal would look slightly better on a single
 * panel and would tear the car open along every hard edge it has.
 */

/** No vertex ends up further than this from where it was pressed. */
const MOST = 0.8;
/** Position quantisation used to weld coincident vertices, per metre. */
const WELD = 1000;
/** How big a fold in the metal is. */
const FOLD = 0.34;

/**
 * A front end, as the crash labs measure one: it takes F0 newtons before
 * anything bends and K more for every metre it has been crushed.
 */
const F0 = 70e3;
const K = 620e3;
/** How deep a car of this mass is crushed by stopping dead from `v` m/s. */
export function crushDepth(mass, v, soft = 1) {
  const e = 0.5 * mass * v * v;
  const k = K / soft;
  const f = F0 / soft;
  return (Math.sqrt(f * f + 2 * k * e) - f) / k;
}
/** The force, in newtons, something already crushed this far pushes back with. */
export function crushForce(depth, soft = 1) { return (F0 + K * depth) / soft; }

/** One lattice value, the same every time it is asked for. */
function lattice(ix, iy, iz, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2147483029) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 16)) / 2147483648;
}

/**
 * Smooth value noise, sampled from where the vertex started.
 *
 * Crumpled metal folds; it does not shatter. Hashing each vertex on its own
 * gives every one an independent kick and turns a bonnet into a heap of
 * splinters, so the noise is taken off a lattice a third of a metre across and
 * interpolated — neighbours share their folds and the panel creases instead.
 * It stays a pure function of the starting position, which is what keeps the
 * two halves of a seam moving as one.
 */
function fold(x, y, z, seed) {
  const fx = x / FOLD;
  const fy = y / FOLD;
  const fz = z / FOLD;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const iz = Math.floor(fz);
  let tx = fx - ix;
  let ty = fy - iy;
  let tz = fz - iz;
  tx = tx * tx * (3 - 2 * tx);
  ty = ty * ty * (3 - 2 * ty);
  tz = tz * tz * (3 - 2 * tz);

  const c000 = lattice(ix, iy, iz, seed);
  const c100 = lattice(ix + 1, iy, iz, seed);
  const c010 = lattice(ix, iy + 1, iz, seed);
  const c110 = lattice(ix + 1, iy + 1, iz, seed);
  const c001 = lattice(ix, iy, iz + 1, seed);
  const c101 = lattice(ix + 1, iy, iz + 1, seed);
  const c011 = lattice(ix, iy + 1, iz + 1, seed);
  const c111 = lattice(ix + 1, iy + 1, iz + 1, seed);

  const x00 = c000 + (c100 - c000) * tx;
  const x10 = c010 + (c110 - c010) * tx;
  const x01 = c001 + (c101 - c001) * tx;
  const x11 = c011 + (c111 - c011) * tx;
  const y0 = x00 + (x10 - x00) * ty;
  const y1 = x01 + (x11 - x01) * ty;
  return y0 + (y1 - y0) * tz;
}

/**
 * Groups vertices that sit in the same place *and* face roughly the same way.
 *
 * Position alone would weld the two sides of every hard edge together and
 * shade the whole car like a balloon; splitting on the normal as well keeps a
 * grille slat sharp while a door skin stays smooth.
 */
function weldGroups(base, baseN, count) {
  // group -> first vertex, vertex -> next in its group, group -> next at its spot
  const head = new Int32Array(count).fill(-1);
  const next = new Int32Array(count).fill(-1);
  const beside = new Int32Array(count).fill(-1);
  const of = new Int32Array(count);
  const byPos = new Map();
  let n = 0;
  for (let i = 0; i < count; i++) {
    // one number for the place: cars fit well inside +-16 m
    const key = ((Math.round(base[i * 3] * WELD) + 16384) * 32768 + Math.round(base[i * 3 + 1] * WELD) + 16384) * 32768 +
      Math.round(base[i * 3 + 2] * WELD) + 16384;
    const first = byPos.get(key);
    let g = -1;
    for (let c = first ?? -1; c >= 0; c = beside[c]) {
      const r = head[c];
      if (!baseN || baseN[r * 3] * baseN[i * 3] + baseN[r * 3 + 1] * baseN[i * 3 + 1] + baseN[r * 3 + 2] * baseN[i * 3 + 2] > 0.55) { g = c; break; }
    }
    if (g < 0) {
      g = n++;
      head[g] = i;
      beside[g] = first ?? -1;
      byPos.set(key, g);
    } else {
      next[i] = next[head[g]];
      next[head[g]] = i;
    }
    of[i] = g;
  }
  return { of, head, next, count: n };
}

/** A wave with corners, 0 to 1 a period. */
const zigzag = (t) => { const f = t - Math.floor(t); return f < 0.5 ? 4 * f - 1 : 3 - 4 * f; };
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * The car as it left the factory: its undamaged vertices and which of them
 * belong together. Kept with the geometry, so ten of the same car share it.
 */
function moldOf(geo) {
  if (geo.userData.mold) return geo.userData.mold;
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const col = geo.attributes.color;
  return (geo.userData.mold = {
    base: Float32Array.from(pos.array),
    baseN: nrm ? Float32Array.from(nrm.array) : null,
    baseC: col ? col.array.slice() : null,
    groups: null
  });
}
const weldMold = (m) => (m.groups ??= weldGroups(m.base, m.baseN, m.base.length / 3));

/** Gets the slow part done ahead of time. */
export function prepareMold(geo) { const m = moldOf(geo); if (m.baseN) weldMold(m); return m; }

/** Cars with panels that have moved and are not shaded for it yet. */
const pending = new Set();
/**
 * Metal goes in at once; how it catches the light is worked out a panel at a
 * time, over the next frame or two, and once for any number of blows.
 * @param {number} ms how long this frame can spare
 */
export function settleDamage(ms = 3) {
  const until = performance.now() + ms;
  for (const d of pending) {
    if (d.gone || d.settle(until)) pending.delete(d);
    if (performance.now() >= until) return;
  }
}

/** Panels that can be pushed in, on one built car. */
export class BodyDamage {
  /**
   * @param {{bodyRoot: THREE.Object3D, wheelMeshes?: THREE.Object3D[], dims?: object}} car
   *   the result of `createPlayerCar`, or anything with panels under `bodyRoot`
   */
  constructor(car) {
    this.car = car;
    this.panels = [];
    this.bounds = new THREE.Box3();

    car.bodyRoot.traverse((o) => {
      const geo = o.isMesh ? o.geometry : null;
      const pos = geo?.attributes?.position;
      if (!pos || !pos.array?.length || this.panels.some((p) => p.geo === geo)) return;
      this.panels.push({
        geo, pos,
        nrm: geo.attributes.normal ?? null,
        col: geo.attributes.color ?? null,
        mold: moldOf(geo),
        // lamps go dark where they are hit, paint is scraped down to the metal
        lamp: !!o.material?.isMeshBasicMaterial && o.material.colorWrite !== false,
        paint: o.material === car.paintMat,
        touched: null, acc: null, done: null
      });
      geo.computeBoundingBox();
      if (geo.boundingBox) this.bounds.union(geo.boundingBox);
    });

    // welding is the slow part; get it done before anything is hit
    const later = globalThis.requestIdleCallback ?? ((f) => setTimeout(f, 60));
    const weld = (i) => {
      const p = this.panels[i];
      if (!p || this.gone) return;
      if (p.nrm) weldMold(p.mold);
      later(() => weld(i + 1));
    };
    later(() => weld(0));

    const b = this.bounds;
    if (b.isEmpty()) b.set(new THREE.Vector3(-0.9, 0.2, -2.1), new THREE.Vector3(0.9, 1.4, 2.1));
    this.dents = 0;
  }

  /**
   * Presses something into the shell.
   *
   * @param {object} d in the car's own frame:
   *   `x,z` the middle of the contact, `dx,dz` which way it pushes,
   *   `depth` how much further in it goes, metres,
   *   `total` how deep it is by now, counting earlier presses of the same crash,
   *   `w` half the width of what is pressing (a pole 0.15, a bumper 0.8),
   *   `lo,hi` the heights it touches between
   */
  press(d) {
    const nl = Math.hypot(d.dx, d.dz);
    if (!(d.depth > 0.004) || nl < 1e-4) return false;
    const nx = d.dx / nl;
    const nz = d.dz / nl;
    const { x: cx, z: cz } = d;
    const w = d.w ?? 0.5;
    const lo = d.lo ?? 0.1;
    const hi = d.hi ?? 0.95;
    const depth = Math.min(0.7, d.depth);
    const total = Math.max(depth, d.total ?? 0);
    const b = this.bounds;
    const halfW = Math.max(0.4, b.max.x);
    const midY = b.min.y + (b.max.y - b.min.y) * 0.4;
    const tall = Math.max(0.3, (b.max.y - b.min.y) * 0.5);

    // ---- where the metal is now, along the push
    let s0 = Infinity;
    for (const p of this.panels) {
      const a = p.pos.array;
      for (let i = 0; i < a.length; i += 3) {
        const y = a[i + 1];
        if (y < lo || y > hi) continue;
        const rx = a[i] - cx;
        const rz = a[i + 2] - cz;
        if (Math.abs(rz * nx - rx * nz) > w + 0.08) continue;
        const s = rx * nx + rz * nz;
        if (s < s0) s0 = s;
      }
    }
    if (!Number.isFinite(s0)) return false;

    // How much of the car behind it is squeezed: a nose folds up over a metre
    // or more, a door only has a seat behind it.
    const endOn = Math.abs(nz) > 0.7;
    const len = Math.min(endOn ? 1.35 : 0.8, Math.max(endOn ? 0.55 : 0.42, total * (endOn ? 3 : 2.4)));
    const edge = 0.22 + total * (w < 0.3 ? 1.1 : 0.7);
    const strain = depth / len;
    const reach = w + edge;
    let any = false;
    // From the side a wheel is the hardest thing there is: the arch over it
    // goes in with the axle and no further.
    const hubs = endOn ? [] : (this.car.wheelMeshes ?? []).filter((h) => h.userData.baseX * nx < 0).map((h) => h.userData);

    const push = (x, y, z, out) => {
      const rx = x - cx;
      const rz = z - cz;
      const s = rx * nx + rz * nz - s0;
      if (s >= len) return 0;
      const l = Math.abs(rz * nx - rx * nz);
      if (l >= reach) return 0;
      const t = s > 0 ? s / len : 0;
      const side = l <= w ? 1 : smooth(1 - (l - w) / edge);
      const above = y > hi ? smooth(1 - (y - hi) / 0.5) : 1;
      const below = y < lo ? smooth(1 - (lo - y) / 0.35) : 1;
      const g = side * above * below;
      if (g <= 0.004) return 0;
      const fall = Math.pow(1 - t, 1.35);
      let k = depth * fall * g;
      for (const u of hubs) {
        const r = Math.hypot(z - u.baseZ, (y - u.baseY) * 0.8);
        if (r < 0.75) k *= 1 - 0.5 * smooth(1 - r / 0.75);
      }

      // ---- the folds
      const f1 = fold(x, y, z, 1);
      const f2 = fold(x * 1.7, y * 1.7, z * 1.7, 2);
      // a panel gives along one line across the push and stands up in a ridge
      const crown = 0.42 + 0.1 * f1;
      const bell = t < crown ? t / crown : (1 - t) / (1 - crown);
      // across the push, away from the middle of the car
      let ox = endOn ? Math.pow(x / halfW, 3) : 0;
      let oy = (y - midY) / tall;
      let oz = endOn ? 0 : 0.35 * f2;
      const ol = Math.hypot(ox, oy, oz) || 1;
      ox /= ol; oy /= ol; oz /= ol;
      const wave = zigzag((s + f1 * 0.1) * 4.2);
      const crease = Math.min(0.06, strain * 0.22) * g * (0.3 + 0.7 * bell);
      const mid = 1 - 0.55 * Math.min(1, Math.abs(x) / halfW);
      const tent = endOn && oy > 0 ? depth * 0.55 * bell * g * oy * mid : 0;
      const bulge = endOn ? depth * 0.1 * bell * g * Math.abs(ox) : 0;
      k *= 1 + 0.18 * f1;
      const ripple = (wave * 0.55 + f2 * 0.8) * crease;
      out[0] = nx * k + ox * (ripple + bulge);
      out[1] = oy * ripple + tent - (endOn ? 0.05 : 0.1) * k;
      out[2] = nz * k + oz * ripple;
      // pressed flat, it still is not flat
      const face = Math.min(0.05, depth * 0.2) * (f2 + 0.8 * f1) * g * (1 - t);
      out[0] += nx * face;
      out[2] += nz * face;
      return k;
    };

    const o = [0, 0, 0];
    for (const p of this.panels) {
      const arr = p.pos.array;
      const base = p.mold.base;
      const count = p.pos.count;
      const touched = p.touched || (p.touched = new Uint8Array(count));
      let hit = false;

      for (let i = 0, j = 0; i < count; i++, j += 3) {
        // most of the car is nowhere near it
        const rx = arr[j] - cx;
        const rz = arr[j + 2] - cz;
        if (rx * nx + rz * nz - s0 >= len || Math.abs(rz * nx - rx * nz) >= reach) continue;
        const k = push(arr[j], arr[j + 1], arr[j + 2], o);
        if (k <= 0.0006) continue;
        const X = arr[j] + o[0];
        const Y = Math.max(0.06, arr[j + 1] + o[1]);
        const Z = arr[j + 2] + o[2];
        const mx = X - base[j];
        const my = Y - base[j + 1];
        const mz = Z - base[j + 2];
        const far = Math.hypot(mx, my, mz);
        const q = far > MOST ? MOST / far : 1;
        arr[j] = base[j] + mx * q;
        arr[j + 1] = base[j + 1] + my * q;
        arr[j + 2] = base[j + 2] + mz * q;
        touched[i] = 1;
        hit = true;
      }

      if (!hit) continue;
      p.pos.needsUpdate = true;
      p.dirty = true;
      any = true;
    }

    // the axle that was in the way goes back with it
    this.car.wheelMeshes?.forEach((h) => {
      const u = h.userData;
      const k = push(u.baseX, u.baseY, u.baseZ, o);
      if (k <= 0.01) return;
      const q = (u.push ??= { x: 0, z: 0, tilt: 0 });
      q.x = Math.max(-0.3, Math.min(0.3, q.x + nx * k * (endOn ? 0.7 : 1.1)));
      q.z = Math.max(-0.22, Math.min(0.22, q.z + nz * k * 0.7));
      q.tilt = Math.max(-0.3, Math.min(0.3, q.tilt + Math.sign(u.baseX) * k * 0.9));
    });

    if (any) { this.dents++; pending.add(this); }
    return any;
  }

  /** @returns {boolean} whether every panel is done */
  settle(until) {
    for (const p of this.panels) {
      if (!p.dirty) continue;
      if (p.nrm) this._renormal(p, p.touched);
      if (p.col && (p.lamp || p.paint)) this._scuff(p, p.touched);
      p.touched.fill(0);
      p.dirty = false;
      if (performance.now() >= until) return !this.panels.some((q) => q.dirty);
    }
    return true;
  }

  /** Creased and scraped where the metal has moved a long way, lamps out. */
  _scuff(p, touched) {
    if (p.paint && !p.bent) p.geo.setAttribute('aBent', (p.bent = new THREE.BufferAttribute(new Float32Array(p.pos.count), 1)));
    const { base, baseC } = p.mold;
    const arr = p.pos.array;
    const col = p.col.array;
    const n = p.col.itemSize;
    for (let i = 0; i < touched.length; i++) {
      if (!touched[i]) continue;
      const j = i * 3;
      const far = Math.hypot(arr[j] - base[j], arr[j + 1] - base[j + 1], arr[j + 2] - base[j + 2]);
      const k = p.lamp
        ? (far > 0.09 ? 0.05 : 1)
        : 1 - 0.42 * smooth((far - 0.1) / 0.4) * (0.55 + 0.45 * fold(base[j] * 3, base[j + 1] * 3, base[j + 2] * 3, 5));
      for (let c = 0; c < 3; c++) col[i * n + c] = baseC[i * n + c] * k;
      if (p.bent) p.bent.array[i] = 0.9 * smooth((far - 0.02) / 0.16);
    }
    p.col.needsUpdate = true;
    if (p.bent) p.bent.needsUpdate = true;
  }

  /**
   * Rebuilds the normals around a fresh dent.
   *
   * Only triangles with a moved corner are looked at, and the result is
   * averaged over each weld group, so the crease is shaded as one surface
   * rather than as a field of flat facets — and the panels nobody touched keep
   * the normals they were built with.
   */
  _renormal(p, touched) {
    const idx = p.geo.index ? p.geo.index.array : null;
    const arr = p.pos.array;
    const count = p.pos.count;
    const acc = p.acc || (p.acc = new Float32Array(count * 3));
    acc.fill(0);

    const tris = idx ? idx.length / 3 : count / 3;
    for (let t = 0; t < tris; t++) {
      const a = idx ? idx[t * 3] : t * 3;
      const b = idx ? idx[t * 3 + 1] : t * 3 + 1;
      const c = idx ? idx[t * 3 + 2] : t * 3 + 2;
      if (!touched[a] && !touched[b] && !touched[c]) continue;

      const ax = arr[a * 3];
      const ay = arr[a * 3 + 1];
      const az = arr[a * 3 + 2];
      const e1x = arr[b * 3] - ax;
      const e1y = arr[b * 3 + 1] - ay;
      const e1z = arr[b * 3 + 2] - az;
      const e2x = arr[c * 3] - ax;
      const e2y = arr[c * 3 + 1] - ay;
      const e2z = arr[c * 3 + 2] - az;
      // left un-normalised on purpose: bigger triangles should weigh more
      const fx = e1y * e2z - e1z * e2y;
      const fy = e1z * e2x - e1x * e2z;
      const fz = e1x * e2y - e1y * e2x;

      acc[a * 3] += fx; acc[a * 3 + 1] += fy; acc[a * 3 + 2] += fz;
      acc[b * 3] += fx; acc[b * 3 + 1] += fy; acc[b * 3 + 2] += fz;
      acc[c * 3] += fx; acc[c * 3 + 1] += fy; acc[c * 3 + 2] += fz;
    }

    const groups = weldMold(p.mold);
    const done = p.done || (p.done = new Uint8Array(groups.count));
    done.fill(0);
    const nrm = p.nrm.array;

    for (let i = 0; i < count; i++) {
      if (!touched[i]) continue;
      const g = groups.of[i];
      if (done[g]) continue;
      done[g] = 1;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let v = groups.head[g]; v >= 0; v = groups.next[v]) {
        sx += acc[v * 3];
        sy += acc[v * 3 + 1];
        sz += acc[v * 3 + 2];
      }
      const len = Math.hypot(sx, sy, sz);
      if (len < 1e-9) continue;
      sx /= len; sy /= len; sz /= len;
      for (let v = groups.head[g]; v >= 0; v = groups.next[v]) {
        nrm[v * 3] = sx;
        nrm[v * 3 + 1] = sy;
        nrm[v * 3 + 2] = sz;
      }
    }
    p.nrm.needsUpdate = true;
  }

  /** Straightens everything out again. */
  repair() {
    for (const p of this.panels) {
      if (p.dirty) { p.touched.fill(0); p.dirty = false; }
      const m = p.mold;
      p.pos.array.set(m.base);
      p.pos.needsUpdate = true;
      if (p.nrm && m.baseN) {
        p.nrm.array.set(m.baseN);
        p.nrm.needsUpdate = true;
      }
      if (p.col && m.baseC) {
        p.col.array.set(m.baseC);
        p.col.needsUpdate = true;
      }
      if (p.bent) { p.bent.array.fill(0); p.bent.needsUpdate = true; }
      p.geo.computeBoundingSphere();
    }
    for (const h of this.car.wheelMeshes ?? []) h.userData.push = null;
    this.dents = 0;
  }
}
