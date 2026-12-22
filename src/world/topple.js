import * as THREE from 'three';
import { QUALITY } from '../quality.js';

/**
 * Street furniture going over in one piece.
 *
 * A lamp post hit by a car does not burst into sticks: it shears off at the
 * foot, which leaves with the bumper while the heavy top stays where it was, so
 * the whole post turns over the car and comes down on it or behind it. A tree
 * keeps its roots: it is pushed over, slowly at first and then all at once,
 * lands on its crown for a cushion, and leans on the block of flats if there
 * is one in the way. One that was not hit hard enough shivers, drops some leaves and
 * stays a little crooked. A bus shelter folds flat, and a skip or a bench is
 * simply sent down the road.
 *
 * What moves is the thing that was standing there, not a stand-in. Trees and
 * lamps are instances, so their matrix is turned; whatever is part of a big
 * merged mesh is lifted out of it into a small mesh of its own first.
 */

const G = 9.81;
/** Loose things from a merged mesh that may lie about before the first is cleared. */
const LOOSE = QUALITY.tier === 'mobile' ? 14 : 40;

const _m = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _v = new THREE.Vector3();

/** What each thing weighs, kilos, and the speed it takes to knock it over, m/s. */
export function toughness(item) {
  switch (item.kind) {
    case 'agac': { const s = item.scale ?? 1; return { mass: 330 * s * s * s, need: 4 + 8.5 * s }; }
    case 'lamba': return { mass: 95, need: 5 };
    case 'durak': return { mass: 160, need: 5 };
    case 'cop': return { mass: item.mass ?? 60, need: 2.2 };
    default: return { mass: 100, need: 5 };
  }
}

export class Topple {
  /**
   * @param {object} world `ground`, `colliders`
   * @param {object} rigid the solver loose things tumble in
   */
  constructor(scene, world, rigid) {
    this.scene = scene;
    this.world = world;
    this.rigid = rigid;
    this.moving = [];
    this.loose = [];
    this.leaves = QUALITY.tier === 'mobile' ? 8 : 20;
    /** @type {(k:number, x:number, y:number, z:number, item:object) => void} */
    this.onLand = () => {};
  }

  /** Knocks it off its feet. */
  fell(item, blow) {
    this._forget(item);
    const speed = Math.min(45, blow?.speed ?? 8);
    const vx = blow?.vx ?? 0;
    const vz = blow?.vz ?? 0;
    const l = Math.hypot(vx, vz) || 1;
    let dx = vx / l;
    let dz = vz / l;
    // struck off centre, it goes over to that side a little
    if (blow?.x !== undefined) {
      const side = Math.max(-0.5, Math.min(0.5, ((item.x - blow.x) * dz - (item.z - blow.z) * dx) * 0.5));
      const c = Math.cos(side); const s = Math.sin(side);
      [dx, dz] = [dx * c + dz * s, dz * c - dx * s];
    }
    if (item.kind === 'cop') { this._kick(item, dx, dz, speed); return; }

    const tree = item.kind === 'agac';
    const H = item.height * (tree ? 2 : 1);
    const s = this._hold(item);
    if (item.kind === 'lamba') { this._shear(s, dx, dz, H, speed); return; }
    s.mode = item.kind === 'durak' ? 'fold' : 'fall';
    s.dx = dx; s.dz = dz;
    s.H = H;
    s.rate = (1.5 * G) / H;
    s.th = 0.02;
    s.w = Math.min(tree ? 1.5 : 2.6, (speed * (tree ? 0.45 : 0.9)) / Math.max(3, H)) + 0.25;
    // the foot is dragged along before it lets go
    s.slide = Math.min(tree ? 1.1 : 0.7, speed * 0.03);
    s.end = this._rest(item, dx, dz, H, tree);
    s.bounce = 0;
    if (tree) this._shed(item, this.leaves, dx, dz, speed);
    this.moving.push(s);
  }

  /**
   * A post cut off at the foot. From here on it is a rod in the air: a middle,
   * a direction, and what the bumper did to the bottom end of it.
   */
  _shear(s, dx, dz, H, speed) {
    const { item } = s;
    s.mode = 'rod';
    s.H = H; s.r = 0.09; s.still = 0;
    s.p = new THREE.Vector3(item.x + dx * 0.05, item.y + H / 2 + 0.04, item.z + dz * 0.05);
    s.u = new THREE.Vector3(0, 1, 0);
    // a little off to one side, or it would come straight back over the roof
    const side = (Math.random() - 0.5) * 0.5;
    const arm = H / 2 - 0.55;
    const v = (Math.min(26, speed) * 1.12) / (1 + (12 * arm * arm) / (H * H));
    s.v = new THREE.Vector3(dx * v, 0.5 + speed * 0.05, dz * v);
    const w = (v * arm * 12) / (H * H);
    // turned about the level axis across the push, bottom end first
    s.w3 = new THREE.Vector3(-dz * w + dx * side * w, 0, dx * w + dz * side * w);
    this.moving.push(s);
  }

  /** One short step of it: gravity, the ground, the car under it, the walls. */
  _rod(s, h, car) {
    const { p, u, v, w3, H } = s;
    v.y -= G * h;
    p.addScaledVector(v, h);
    _v.crossVectors(w3, u);
    u.addScaledVector(_v, h).normalize();
    // it has no spin about its own length worth following
    w3.addScaledVector(u, -w3.dot(u)).multiplyScalar(1 - 0.35 * h);
    const inertia = (H * H) / 12;
    const n = Math.max(6, Math.round(H / 0.55));
    let touching = 0;
    for (let i = 0; i <= n; i++) {
      const a = (i / n - 0.5) * H;
      const x = p.x + u.x * a; const y = p.y + u.y * a; const z = p.z + u.z * a;
      let nx = 0; let ny = 0; let nz = 0; let deep = 0; let mu = 0.5; let bx = 0; let bz = 0; let give = 0.16;
      if (car && Math.abs(x - car.x) < 4 && Math.abs(z - car.z) < 4) {
        // the car is a low box with a shorter, narrower one on top of it
        const fx = Math.sin(car.yaw); const fz = Math.cos(car.yaw);
        const rx = x - car.x; const rz = z - car.z;
        const along = rx * fx + rz * fz; const left = rx * fz - rz * fx; const up = y - car.y;
        const roof = car.roof ?? 1.35;
        const box = (hl, hw, off, top, low) => {
          const dl = hl + s.r - Math.abs(along - off); const dw = hw + s.r - Math.abs(left); const dt = top + s.r - up;
          if (dl <= 0 || dw <= 0 || dt <= 0 || up < low) return;
          const sa = Math.sign(along - off) || 1; const sl = Math.sign(left) || 1;
          if (dt < Math.min(dl, dw)) { nx = 0; ny = 1; nz = 0; deep = dt; } else if (dl < dw) { nx = fx * sa; ny = 0.12; nz = fz * sa; deep = dl; } else { nx = fz * sl; ny = 0.12; nz = -fx * sl; deep = dw; }
        };
        box(car.hl, car.hw, 0, roof * 0.62, 0.12);
        if (!deep) box(car.hl * 0.48, car.hw * 0.8, -car.hl * 0.12, roof, 0.5);
        if (deep) { mu = 0.12; bx = car.vx; bz = car.vz; give = 0.1; }
      }
      if (!deep) {
        const g = this.world.ground.heightAt(x, z, y + 0.6) + s.r;
        if (y >= g) continue;
        ny = 1; deep = g - y;
      }
      touching++;
      // out of it, a part at a time, turning as it goes
      const arm2 = a * a * (1 - (u.x * nx + u.y * ny + u.z * nz) ** 2);
      const k = 1 / (1 + arm2 / inertia);
      const push = (Math.min(0.25, deep) * 0.35) * k;
      p.x += nx * push; p.y += ny * push; p.z += nz * push;
      _axis.set(u.y * nz - u.z * ny, u.z * nx - u.x * nz, u.x * ny - u.y * nx).multiplyScalar((a * push) / inertia);
      _v.crossVectors(_axis, u); u.add(_v).normalize();
      // and the speed taken out of it
      let px = v.x + (w3.y * u.z - w3.z * u.y) * a - bx;
      const py = v.y + (w3.z * u.x - w3.x * u.z) * a;
      let pz = v.z + (w3.x * u.y - w3.y * u.x) * a - bz;
      const vn = px * nx + py * ny + pz * nz;
      if (vn >= 0) continue;
      const j = -vn * (vn < -1 ? 1 + give : 1) * k;
      if (vn < -3 && !s.landed && ny === 1 && mu > 0.3) { s.landed = true; this.onLand(Math.min(1, -vn * 0.09), x, y, z, s.item); }
      let jx = nx * j; const jy = ny * j; let jz = nz * j;
      if (ny > 0.9) {
        const vt = Math.hypot(px, pz);
        if (vt > 1e-3) { const f = Math.min(mu * j, vt * k) / vt; jx -= px * f; jz -= pz * f; }
      }
      v.x += jx; v.y += jy; v.z += jz;
      _axis.set(u.y * jz - u.z * jy, u.z * jx - u.x * jz, u.x * jy - u.y * jx).multiplyScalar(a / inertia);
      w3.add(_axis);
    }
    return touching;
  }

  /** The blocks of flats, which a post does not go into. */
  _rodWalls(s) {
    const { p, u, v, w3, H } = s;
    for (const a of [-H / 2, 0, H / 2]) {
      const x = p.x + u.x * a; const z = p.z + u.z * a;
      const hit = this.world.colliders.resolveCircle(x, z, 0.12);
      if (!hit || hit.box.brk?.kind !== 'bina') continue;
      p.x += (hit.x - x) * 0.6; p.z += (hit.z - z) * 0.6;
      const vn = (v.x + (w3.y * u.z - w3.z * u.y) * a) * hit.nx + (v.z + (w3.x * u.y - w3.y * u.x) * a) * hit.nz;
      if (vn >= 0) continue;
      const inertia = (H * H) / 12;
      const j = (-vn * 1.15) / (1 + (a * a) / inertia);
      v.x += hit.nx * j; v.z += hit.nz * j;
      _axis.set(u.y * hit.nz * j, u.z * hit.nx * j - u.x * hit.nz * j, -u.y * hit.nx * j).multiplyScalar(a / inertia);
      w3.add(_axis);
    }
  }

  /** @returns {boolean} whether it has come to rest */
  _roll(s, dt, car) {
    const near = car && Math.hypot(s.p.x - car.x, s.p.z - car.z) < s.H / 2 + 5 ? car : null;
    const steps = Math.max(1, Math.min(6, Math.ceil(dt * 150)));
    let on = 0;
    for (let i = 0; i < steps; i++) on = this._rod(s, dt / steps, near);
    this._rodWalls(s);
    if (on > 1) {
      // lying on the ground it soon stops; so does anything as long as it is
      s.v.multiplyScalar(1 - Math.min(1, 1.2 * dt));
      s.w3.multiplyScalar(1 - Math.min(1, 1.8 * dt));
    }
    s.still = on > 1 && s.v.length() + s.w3.length() * s.H * 0.3 < 0.5 ? s.still + dt : 0;
    return s.still > 0.4 || s.t > 12;
  }

  /** Hit, but not hard enough: it shakes, and is not quite straight again. */
  shake(item, v, dx, dz) {
    if (item.gone || !item.instances && item.start === undefined) return;
    if (item.kind === 'cop' || item.kind === 'durak' || item.kind === 'bina') return;
    let s = item.topple;
    if (s && s.mode !== 'shake') return;
    if (!s) { s = this._hold(item); s.lean = 0; s.th = 0; s.w = 0; }
    s.mode = 'shake';
    s.dx = dx; s.dz = dz;
    s.w += Math.min(0.9, v * 0.05);
    s.lean = Math.min(0.09, s.lean + v * 0.003);
    s.t = 0;
    if (!this.moving.includes(s)) this.moving.push(s);
    if (item.kind === 'agac') this._shed(item, Math.round(this.leaves * 0.6), dx * 0.2, dz * 0.2, v * 0.5);
  }

  /** The square it stands in is going, and it goes with it. */
  forget(item) { this._forget(item); }

  _forget(item) {
    const s = item.topple;
    if (!s) return;
    item.topple = null;
    const i = this.moving.indexOf(s);
    if (i >= 0) this.moving.splice(i, 1);
    if (s.mesh) this._bin(s);
  }

  _bin(s) {
    const i = this.loose.indexOf(s);
    if (i >= 0) this.loose.splice(i, 1);
    if (s.body) { s.body.alive = false; s.body = null; }
    s.mesh.removeFromParent();
    s.mesh.geometry.dispose();
    s.mesh = null;
  }

  /** Takes hold of the thing itself, wherever it is drawn. */
  _hold(item) {
    const s = { item, mode: '', th: 0, w: 0, t: 0, dx: 0, dz: 1, slide: 0, refs: [], mesh: null, body: null };
    item.topple = s;
    for (const r of item.instances || []) {
      // the pool of light on the road is not part of the post
      if (r.pool) { r.mesh.setMatrixAt(r.index, _m.makeScale(0, 0, 0)); r.mesh.instanceMatrix.needsUpdate = true; continue; }
      const at = new THREE.Matrix4();
      r.mesh.getMatrixAt(r.index, at);
      s.refs.push({ ...r, at });
      // it may well end up outside the ball it is culled by
      if (r.mesh.boundingSphere && !r.mesh.userData.grown) { r.mesh.userData.grown = true; r.mesh.boundingSphere.radius += 12; }
    }
    if (item.count) this._lift(s);
    return s;
  }

  /** Cuts its run of vertices out of the merged mesh into one of its own. */
  _lift(s) {
    const { item } = s;
    const src = item.mesh.geometry;
    const from = item.start;
    const to = from + item.count;
    const idx = src.index.array;
    // squares are written in order, so its triangles are one run as well
    let a = 0;
    let b = idx.length;
    while (a < b) { const m = ((a + b) / 6 | 0) * 3; if (idx[m] < from) a = m + 3; else b = m; }
    const out = [];
    for (let i = a; i < idx.length && idx[i] < to; i++) out.push(idx[i] - from);
    const g = new THREE.BufferGeometry();
    for (const [n, at] of Object.entries(src.attributes)) {
      const arr = at.array.slice(from * at.itemSize, to * at.itemSize);
      if (n === 'position') for (let i = 0; i < arr.length; i += 3) { arr[i] -= item.x; arr[i + 1] -= item.y; arr[i + 2] -= item.z; }
      g.setAttribute(n, new THREE.BufferAttribute(arr, at.itemSize, at.normalized));
    }
    g.setIndex(out);
    g.computeBoundingSphere();
    s.mesh = new THREE.Mesh(g, item.mesh.material);
    s.mesh.matrixAutoUpdate = false;
    s.mesh.castShadow = true;
    s.mesh.receiveShadow = true;
    s.mesh.name = 'devrilen';
    s.mesh.matrix.makeTranslation(item.x, item.y, item.z);
    s.mesh.matrixWorldNeedsUpdate = true;
    this.scene.add(s.mesh);
    this.loose.push(s);
    item.hide?.();
    if (this.loose.length > LOOSE) {
      const old = this.loose[0];
      old.item.topple = null;
      const i = this.moving.indexOf(old);
      if (i >= 0) this.moving.splice(i, 1);
      this._bin(old);
    }
  }

  /** How far over it can go before something is in the way. */
  _rest(item, dx, dz, H, tree) {
    const { ground, colliders } = this.world;
    const g = ground.heightAt(item.x + dx * H * 0.9, item.z + dz * H * 0.9, item.y);
    const rise = Math.atan2(g - item.y, H * 0.9);
    // lying on its branches, a tree is not flat on the ground
    let end = Math.PI / 2 - rise - (tree ? 0.2 : 0.03);
    for (let d = 1.2; d < H; d += 0.6) {
      const hit = colliders.resolveCircle(item.x + dx * d, item.z + dz * d, 0.1);
      if (hit && hit.box.brk?.kind === 'bina') { end = Math.min(end, Math.asin(Math.max(0.12, Math.min(1, (d - (tree ? 0.9 : 0.1)) / H)))); break; }
    }
    return Math.max(0.12, Math.min(1.75, end));
  }

  /** Skips, bins and benches: off down the road, and still kickable. */
  _kick(item, dx, dz, speed) {
    const s = this._hold(item);
    s.mode = 'loose';
    s.mesh.geometry.computeBoundingBox();
    const b = s.mesh.geometry.boundingBox;
    // out of its own turned frame, so the solver has a box that fits
    const yaw = item.yaw ?? 0;
    s.half = [item.box?.hx ?? 0.3, (b.max.y - b.min.y) / 2, item.box?.hz ?? 0.3];
    s.at = new THREE.Matrix4().makeTranslation(0, -(b.max.y + b.min.y) / 2, 0);
    s.at.premultiply(_m.makeRotationY(-yaw));
    s.x = item.x; s.y = item.y + (b.max.y + b.min.y) / 2; s.z = item.z;
    s.quat = new THREE.Quaternion().setFromAxisAngle(_axis.set(0, 1, 0), yaw);
    this._launch(s, dx, dz, speed);
  }

  _launch(s, dx, dz, speed) {
    const { mass } = toughness(s.item);
    // light things leave faster than what hit them
    const v = Math.min(30, speed * (mass < 40 ? 1.2 : 1.05) + 0.8);
    s.body = this.rigid.spawn({
      x: s.x, y: s.y + 0.03, z: s.z, hx: s.half[0], hy: s.half[1], hz: s.half[2], quat: s.quat, mass, render: false,
      restitution: 0.22, friction: 0.6, vx: dx * v, vy: Math.min(3.4, 0.5 + speed * 0.09), vz: dz * v,
      // it is hit below the middle, so it goes over backwards
      sx: -dz * Math.min(5, speed * 0.24), sy: (Math.random() - 0.5) * 2.4, sz: dx * Math.min(5, speed * 0.24)
    });
    s.turn = s.body.id = (this._turn = (this._turn ?? 0) + 1);
    if (!this.moving.includes(s)) this.moving.push(s);
  }

  /** A handful of leaves, on their own way down. */
  _shed(item, n, dx, dz, speed) {
    const k = item.scale ?? 1;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 1.7 * k;
      this.rigid.spawn({
        x: item.x + Math.cos(a) * r, y: item.y + (3.2 + Math.random() * 2.4) * k, z: item.z + Math.sin(a) * r,
        hx: 0.05 + Math.random() * 0.03, hy: 0.004, hz: 0.04 + Math.random() * 0.03, mass: 0.02, drag: 2.6,
        vx: dx * speed * 0.25 + (Math.random() - 0.5) * 2.4, vy: 0.4 + Math.random() * 1.6, vz: dz * speed * 0.25 + (Math.random() - 0.5) * 2.4,
        sx: Math.random() * 8 - 4, sy: Math.random() * 8 - 4, sz: Math.random() * 8 - 4,
        colour: item.leaf ?? 0x5c7a3a, fadeAt: 5 + Math.random() * 4, fadeFor: 1.2
      });
    }
  }

  /** @param {{x:number,z:number,y:number,yaw:number,vx:number,vz:number,hw:number,hl:number}} [car] what may run into all of it */
  update(dt, car) {
    if (car) this._shove(car);
    for (let i = this.moving.length - 1; i >= 0; i--) {
      const s = this.moving[i];
      if (s.mode === 'loose') { if (this._follow(s)) this.moving.splice(i, 1); continue; }
      s.t += dt;
      if (s.mode === 'rod') {
        if (this._roll(s, dt, car)) this.moving.splice(i, 1);
        this._pose(s);
        continue;
      }
      if (s.mode === 'shake') {
        // a stiff spring towards where it was left leaning
        for (let k = 0; k < 2; k++) { s.w += (-(s.th - s.lean) * 95 - s.w * 3.4) * dt * 0.5; s.th += s.w * dt * 0.5; }
        if (s.t > 0.6 && Math.abs(s.w) < 0.01 && Math.abs(s.th - s.lean) < 0.002) { this.moving.splice(i, 1); }
      } else {
        const fold = s.mode === 'fold';
        s.w += Math.sin(Math.min(1.5, s.th + (fold ? 0.15 : 0.04))) * s.rate * (fold ? 0.8 : 1) * dt;
        s.w *= 1 - 0.12 * dt;
        s.th += s.w * dt;
        if (car && !s.landed) this._shoved(s, car, dt);
        if (s.th >= s.end) {
          s.th = s.end;
          const v = s.w;
          s.w = v > 0.25 ? -v * (s.item.kind === 'agac' ? 0.24 : 0.2) : 0;
          if (!s.landed) {
            s.landed = true;
            const d = s.H * Math.sin(s.end) * 0.6;
            this.onLand(Math.min(1, v * s.H * 0.05), s.item.x + s.dx * d, s.item.y + 0.3, s.item.z + s.dz * d, s.item);
          }
          if (s.w === 0) this.moving.splice(i, 1);
        }
      }
      this._pose(s);
    }
  }

  /**
   * The nose that is pushing it over never goes through it: what the trunk
   * does not give by leaning, the roots give by tearing out of the ground.
   */
  _shoved(s, car, dt) {
    const { item, dx, dz } = s;
    const fx = Math.sin(car.yaw); const fz = Math.cos(car.yaw);
    if (fx * dx + fz * dz < 0.5) return;
    const nx = car.x + fx * car.hl - item.x; const nz = car.z + fz * car.hl - item.z;
    if (Math.abs(nx * fz - nz * fx) > car.hw + 0.25) return;
    const at = nx * dx + nz * dz + 0.12;
    const h = 0.75;
    const foot = s.slide * (1 - Math.exp(-6 * s.t)) + (s.drag ?? 0);
    const c = Math.cos(Math.min(1.45, s.th));
    const over = at - foot - h * Math.tan(Math.min(1.45, s.th));
    // well past it, or not there yet
    if (over <= 0 || at > foot + 6) return;
    const turn = Math.min(3.4 * dt, (over * 0.7 * c * c) / h);
    s.th += turn;
    s.w = Math.max(s.w, Math.min(3, turn / Math.max(dt, 1e-3)));
    s.drag = (s.drag ?? 0) + Math.max(0, over - (turn * h) / (c * c));
  }

  _pose(s) {
    const { item, dx, dz, th } = s;
    if (s.mode === 'rod') {
      _m.makeRotationFromQuaternion(_q.setFromUnitVectors(_axis.set(0, 1, 0), s.u));
      const k = -s.H / 2;
      this._put(s, s.p.x + s.u.x * k, s.p.y + s.u.y * k, s.p.z + s.u.z * k);
      return;
    }
    const off = s.slide * (1 - Math.exp(-6 * s.t)) + (s.drag ?? 0);
    if (s.mode === 'fold') {
      // the posts lean over together and the roof comes down flat
      const c = Math.max(0.09, Math.cos(th));
      const k = Math.sin(th);
      _m.set(1, dx * k, 0, 0, 0, c, 0, 0, 0, dz * k, 1, 0, 0, 0, 0, 1);
    } else _m.makeRotationFromQuaternion(_q.setFromAxisAngle(_axis.set(dz, 0, -dx), th));
    let y = item.y;
    if (s.drag > 0.2) y = this.world.ground.heightAt(item.x + dx * off, item.z + dz * off, item.y + 0.6);
    this._put(s, item.x + dx * off, y, item.z + dz * off);
  }

  /** Draws it turned by `_m`, with its foot at a point. */
  _put(s, x, y, z) {
    const { item } = s;
    if (s.mesh) {
      s.mesh.matrix.copy(_m).setPosition(x, y, z);
      s.mesh.matrixWorldNeedsUpdate = true;
    }
    for (const r of s.refs) {
      _t.copy(r.at);
      const e = _t.elements;
      e[12] -= item.x; e[13] -= item.y; e[14] -= item.z;
      _t.premultiply(_m);
      e[12] += x; e[13] += y; e[14] += z;
      r.mesh.setMatrixAt(r.index, _t);
      r.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** @returns {boolean} whether it has come to rest */
  _follow(s) {
    const b = s.body;
    if (!b) return true;
    const mine = b.alive && b.id === s.turn;
    if (mine) {
      // off the walls: the solver itself only knows the ground
      const r = Math.min(s.half[0], s.half[2]) + 0.1;
      const hit = this.world.colliders.resolveCircle(b.pos.x, b.pos.z, r);
      if (hit) {
        b.pos.x = hit.x; b.pos.z = hit.z;
        const vn = b.vel.x * hit.nx + b.vel.z * hit.nz;
        if (vn < 0) {
          b.vel.x -= hit.nx * vn * 1.3; b.vel.z -= hit.nz * vn * 1.3;
          b.vel.x *= 0.8; b.vel.z *= 0.8;
        }
      }
      s.x = b.pos.x; s.y = b.pos.y; s.z = b.pos.z;
      s.quat.copy(b.quat);
      s.mesh.matrix.makeRotationFromQuaternion(b.quat).setPosition(b.pos).multiply(s.at);
      s.mesh.matrixWorldNeedsUpdate = true;
      // nothing on wheels or tin slides about for a minute
      if (!b.asleep && b.life < 14) return false;
      b.alive = false;
    }
    s.body = null;
    return true;
  }

  /** Bins in front of the bumper get kicked again. */
  _shove(car) {
    const fx = Math.sin(car.yaw); const fz = Math.cos(car.yaw);
    for (const s of this.loose) {
      if (s.mode !== 'loose') continue;
      const rx = s.x - car.x; const rz = s.z - car.z;
      if (Math.abs(rx) > 6 || Math.abs(rz) > 6 || Math.abs(s.y - car.y) > 1.8) continue;
      const r = Math.min(s.half[0], s.half[2]) + 0.05;
      const along = rx * fx + rz * fz;
      const left = rx * fz - rz * fx;
      const da = car.hl + r - Math.abs(along);
      const dl = car.hw + r - Math.abs(left);
      if (da <= 0 || dl <= 0) continue;
      const sa = Math.sign(along) || 1; const sl = Math.sign(left) || 1;
      const nx = da < dl * 1.6 ? fx * sa : fz * sl;
      const nz = da < dl * 1.6 ? fz * sa : -fx * sl;
      const push = da < dl * 1.6 ? da : dl;
      const vn = car.vx * nx + car.vz * nz;
      s.x += nx * push; s.z += nz * push;
      if (!s.body) { if (vn < 0.4) continue; this._launch(s, nx, nz, vn); continue; }
      const b = s.body;
      b.wake();
      b.pos.x = s.x; b.pos.z = s.z;
      const have = b.vel.x * nx + b.vel.z * nz;
      if (have < vn * 1.05) { b.vel.x += nx * (vn * 1.05 - have); b.vel.z += nz * (vn * 1.05 - have); }
    }
  }
}
