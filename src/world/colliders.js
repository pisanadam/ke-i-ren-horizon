/**
 * Static world collision: a uniform hash of oriented boxes (walls, buildings,
 * landmark volumes, street furniture) with a cheap push-out query.
 *
 * Boxes come and go with the squares of the city they belong to, so the hash
 * holds the boxes themselves and each box can be taken out again.
 */
const CELL = 28;
const key = (ix, iz) => (ix + 1024) * 2048 + iz + 1024;

const _near = { d: 0, x: 0, z: 0, ox: 0, oz: 0, inside: false };
/** The nearest spot on an outline, which way that wall looks, and whether we are inside. */
function nearWall(R, x, z) {
  let best = Infinity;
  let odd = false;
  const n = R.length;
  for (let q = 0, p = n - 2; q < n; p = q, q += 2) {
    const ax = R[p]; const az = R[p + 1];
    const ex = R[q] - ax; const ez = R[q + 1] - az;
    if ((az > z) !== (R[q + 1] > z) && x < (ex * (z - az)) / ez + ax) odd = !odd;
    const l2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
    const wx = ax + ex * t; const wz = az + ez * t;
    const d = Math.hypot(x - wx, z - wz);
    if (d < best) {
      best = d;
      const l = Math.sqrt(l2);
      _near.x = wx; _near.z = wz; _near.ox = -ez / l; _near.oz = ex / l;
    }
  }
  _near.d = best;
  _near.inside = odd;
  return _near;
}

/** Does an outline touch a turned box? */
function ringMeetsBox(R, cx, cz, hx, hz, c, s) {
  if (nearWall(R, cx, cz).inside) return true;
  for (let q = 0, p = R.length - 2; q < R.length; p = q, q += 2) {
    // each wall, cut down to what is inside the box
    let t0 = 0; let t1 = 1;
    const x0 = (R[p] - cx) * c - (R[p + 1] - cz) * s; const z0 = (R[p] - cx) * s + (R[p + 1] - cz) * c;
    const dx = (R[q] - R[p]) * c - (R[q + 1] - R[p + 1]) * s; const dz = (R[q] - R[p]) * s + (R[q + 1] - R[p + 1]) * c;
    for (const [o, d, h] of [[x0, dx, hx], [z0, dz, hz]]) {
      if (Math.abs(d) < 1e-9) { if (Math.abs(o) > h) t1 = -1; continue; }
      const a = (-h - o) / d; const b = (h - o) / d;
      t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 <= t1) return true;
  }
  return false;
}

export class ColliderGrid {
  constructor() {
    this.cells = new Map();
    this.size = 0;
  }

  _cells(box, fn) {
    const { cx, cz, ex, ez } = box;
    for (let ix = Math.floor((cx - ex) / CELL); ix <= Math.floor((cx + ex) / CELL); ix++) {
      for (let iz = Math.floor((cz - ez) / CELL); iz <= Math.floor((cz + ez) / CELL); iz++) fn(key(ix, iz));
    }
  }

  /**
   * @param {number} cx @param {number} cz @param {number} hx half-size along local X
   * @param {number} hz half-size along local Z
   * @param {number} rot yaw in radians, turning the way `rotation.y` does
   * @param {number[]|null} ring its real outline, `x z x z …` in the world with
   *   the outside on the left, when the box is only what goes round it
   */
  add(cx, cz, hx, hz, rot = 0, solid = true, ring = null) {
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const box = {
      cx, cz, hx, hz, cos, sin,
      ex: Math.abs(hx * cos) + Math.abs(hz * sin),
      ez: Math.abs(hx * sin) + Math.abs(hz * cos),
      solid, ring
    };
    this._cells(box, (k) => {
      const arr = this.cells.get(k);
      if (arr) arr.push(box); else this.cells.set(k, [box]);
    });
    this.size++;
    return box;
  }

  remove(box) {
    this._cells(box, (k) => {
      const arr = this.cells.get(k);
      const i = arr ? arr.indexOf(box) : -1;
      if (i < 0) return;
      arr[i] = arr[arr.length - 1];
      arr.pop();
      if (!arr.length) this.cells.delete(k);
    });
    this.size--;
  }

  /**
   * Resolves a circle of `radius` at (x,z) against nearby boxes.
   *
   * `onFrail` is called for anything marked breakable before it is treated as
   * a wall. Returning true means it gave way, and the circle passes straight
   * through — which is the difference between shearing a lamp post off at the
   * base and bouncing off it.
   *
   * @returns {{x:number,z:number,nx:number,nz:number,depth:number,box:object}|null}
   */
  resolveCircle(x, z, radius, onFrail = null) {
    let px = x;
    let pz = z;
    let hitNx = 0;
    let hitNz = 0;
    let maxDepth = 0;
    let hitBox = null;

    const x1 = Math.floor((x + radius) / CELL);
    const z1 = Math.floor((z + radius) / CELL);
    for (let ix = Math.floor((x - radius) / CELL); ix <= x1; ix++) {
      for (let iz = Math.floor((z - radius) / CELL); iz <= z1; iz++) {
        const arr = this.cells.get(key(ix, iz));
        if (!arr) continue;
        for (let n = 0; n < arr.length; n++) {
          const b = arr[n];
          if (!b.solid) continue;
          // to box space
          const dx = px - b.cx;
          const dz = pz - b.cz;
          const lx = dx * b.cos - dz * b.sin;
          const lz = dx * b.sin + dz * b.cos;

          const ex = Math.abs(lx) - b.hx;
          const ez = Math.abs(lz) - b.hz;
          if (ex > radius || ez > radius) continue;

          let nlx = 0;
          let nlz = 0;
          let depth = 0;

          if (b.ring) {
            const w = nearWall(b.ring, px, pz);
            const keep = b.shell + radius;
            let ox = w.ox;
            let oz = w.oz;
            if (w.inside && b.shell !== undefined) {
              if (w.d > keep) continue;
              ox = -ox; oz = -oz;
              depth = keep - w.d;
            } else if (w.inside) depth = w.d + radius;
            else {
              if (w.d >= radius || w.d < 1e-6) continue;
              ox = (px - w.x) / w.d; oz = (pz - w.z) / w.d;
              depth = radius - w.d;
            }
            // the rest of the way is worked out in the box's own axes
            nlx = ox * b.cos - oz * b.sin;
            nlz = ox * b.sin + oz * b.cos;
          } else if (ex < 0 && ez < 0 && b.shell !== undefined) {
            /**
             * A building with a hole in it is a shell, not a block.
             *
             * The footprint is one box, so before this the inside of a
             * breached building was as solid as the outside: you punched a
             * hole, drove into it, and stopped two metres later against
             * nothing. Past the thickness of the walls there is now a room,
             * and only the band around the edge still pushes back — inwards,
             * because from in here the way out is the middle.
             */
            const keep = b.shell + radius;
            if (-ex > keep && -ez > keep) continue;
            if (ex > ez) { nlx = -(Math.sign(lx) || 1); depth = keep + ex; }
            else { nlz = -(Math.sign(lz) || 1); depth = keep + ez; }
            if (depth <= 0) continue;
          } else if (ex < 0 && ez < 0) {
            // centre is inside: exit through the nearest face
            if (ex > ez) { nlx = Math.sign(lx) || 1; depth = -ex + radius; }
            else { nlz = Math.sign(lz) || 1; depth = -ez + radius; }
          } else {
            const qx = Math.max(ex, 0) * Math.sign(lx || 1);
            const qz = Math.max(ez, 0) * Math.sign(lz || 1);
            const d = Math.hypot(qx, qz);
            if (d >= radius || d < 1e-6) continue;
            nlx = qx / d;
            nlz = qz / d;
            depth = radius - d;
          }
          if (depth <= 0) continue;

          // A wall that has been driven through has a hole in it. Anything
          // inside that hole passes, so the rest of the building still stops
          // you but the gap you made is a way in.
          if (b.holes) {
            let through = false;
            for (const h of b.holes) {
              const hx = px - h.x;
              const hz = pz - h.z;
              if (hx * hx + hz * hz < h.r * h.r) { through = true; break; }
            }
            if (through) continue;
          }

          // Only now, with a real overlap in hand, is this thing actually
          // being hit. Asking sooner would break everything the broad phase
          // returned — which is a whole cell of the city, not the lamp post
          // in front of the bumper.
          if (b.frail && onFrail && onFrail(b, px, pz)) continue;

          // back to world space
          const nx = nlx * b.cos + nlz * b.sin;
          const nz = -nlx * b.sin + nlz * b.cos;
          px += nx * depth;
          pz += nz * depth;
          if (depth > maxDepth) {
            maxDepth = depth;
            hitNx = nx;
            hitNz = nz;
            hitBox = b;
          }
        }
      }
    }

    if (maxDepth <= 0) return null;
    return { x: px, z: pz, nx: hitNx, nz: hitNz, depth: maxDepth, box: hitBox };
  }

  /** True when a footprint of the given half-extents would overlap something. */
  overlaps(cx, cz, hx, hz, rot = 0, margin = 0) {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    hx += margin;
    hz += margin;
    const ex = Math.abs(hx * c) + Math.abs(hz * s);
    const ez = Math.abs(hx * s) + Math.abs(hz * c);
    for (let ix = Math.floor((cx - ex) / CELL); ix <= Math.floor((cx + ex) / CELL); ix++) {
      for (let iz = Math.floor((cz - ez) / CELL); iz <= Math.floor((cz + ez) / CELL); iz++) {
        for (const b of this.cells.get(key(ix, iz)) || []) {
          const dx = b.cx - cx;
          const dz = b.cz - cz;
          if (Math.abs(dx) > ex + b.ex || Math.abs(dz) > ez + b.ez) continue;
          // separating axes: the two of each box
          const cc = Math.abs(c * b.cos + s * b.sin);
          const cs = Math.abs(c * b.sin - s * b.cos);
          if (Math.abs(dx * c - dz * s) > hx + b.hx * cc + b.hz * cs) continue;
          if (Math.abs(dx * s + dz * c) > hz + b.hx * cs + b.hz * cc) continue;
          if (Math.abs(dx * b.cos - dz * b.sin) > b.hx + hx * cc + hz * cs) continue;
          if (Math.abs(dx * b.sin + dz * b.cos) > b.hz + hx * cs + hz * cc) continue;
          if (b.ring && !ringMeetsBox(b.ring, cx, cz, hx, hz, c, s)) continue;
          return true;
        }
      }
    }
    return false;
  }
}
