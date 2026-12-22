import * as THREE from 'three';
import { BodyDamage, crushDepth, crushForce, prepareMold } from './damage.js';
import { buildCarParts, CAR_MATERIALS } from './carModel.js';
import { clamp } from '../util/math.js';
import { QUALITY } from '../quality.js';

/**
 * Cars that have been hit.
 *
 * Traffic rides on rails and parked cars are bolted down until the moment
 * something touches one. From then on it is a car: a mass on four springs and
 * four tyres that can be shoved, spun, pushed into the next car along, leant
 * over and, if it is tall enough and hit hard enough, put on its side.
 *
 * Two cars meeting are not billiard balls. The metal gives way with roughly
 * the force a real front end does, so for the few hundredths of a second it
 * takes to stop closing in they push into one another, and exactly as far as
 * they do is how deep each is pressed in. Whatever speed is left is shared
 * between them by weight, and where they touched decides who spins.
 *
 * The bodywork is a copy of the traffic model with panels fine enough to
 * bend, handed out from a small pool; the car furthest away gives its up.
 */

const G = 9.81;
const STEP = 1 / 120;
const MOBILE = QUALITY.tier === 'mobile';
const SLOTS = MOBILE ? 6 : 14;
/** Gone from the street once this far behind, metres. */
const FORGET = 200;
/** Blows below this, newton-seconds a substep, bend nothing. */
const YIELD = 1100;
const MU = 0.82;
const BUMPER = 0.52;

const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);
let serial = 1;

/** How easily each side folds: 1 is an ordinary nose, more is softer. */
function softness(spec) {
  const heavy = spec.mass > 6000 ? 0.45 : spec.mass > 2200 ? 0.7 : 1;
  return { f: heavy, b: heavy * 1.1, l: heavy * 1.5, r: heavy * 1.5 };
}
const DEEPEST = { f: 0.55, b: 0.5, l: 0.36, r: 0.36 };
/** Which face of a car a direction in its own frame comes in through. */
const faceOf = (lx, lz) => (Math.abs(lz) > Math.abs(lx) ? (lz > 0 ? 'f' : 'b') : lx > 0 ? 'l' : 'r');

/**
 * Anything that can be in a crash: its outline on the ground, how hard it is
 * to move from a point, and what a blow does to it.
 */
class Party {
  constructor() {
    this.id = serial++;
    this.x = 0; this.y = 0; this.z = 0; this.yaw = 0;
    this.vx = 0; this.vz = 0; this.wy = 0;
    this.fx = 0; this.fz = 1;
    this.mass = 1400; this.inertia = 2400;
    this.ext = { f: 2.2, b: 2.2, l: 0.9, r: 0.9 };
    /** What has been folded away on each side. */
    this.crush = { f: 0, b: 0, l: 0, r: 0 };
    this.soft = { f: 1, b: 1, l: 1.5, r: 1.5 };
    this.fixed = false;
  }

  aim(yaw) { this.yaw = yaw; this.fx = Math.sin(yaw); this.fz = Math.cos(yaw); }

  reach(k) { return Math.max(0.3, this.ext[k] - this.crush[k]); }

  /** Its four corners, anticlockwise from above. */
  corners(out) {
    const { fx, fz } = this;
    const lx = fz; const lz = -fx;
    const f = this.reach('f'); const b = this.reach('b'); const l = this.reach('l'); const r = this.reach('r');
    const put = (i, along, left) => { out[i * 2] = this.x + fx * along + lx * left; out[i * 2 + 1] = this.z + fz * along + lz * left; };
    put(0, f, l); put(1, f, -r); put(2, -b, -r); put(3, -b, l);
    return out;
  }

  /** How far it reaches in a direction. */
  support(nx, nz) {
    const a = nx * this.fx + nz * this.fz;
    const l = nx * this.fz - nz * this.fx;
    return (a > 0 ? this.reach('f') * a : -this.reach('b') * a) + (l > 0 ? this.reach('l') * l : -this.reach('r') * l);
  }

  velX(px, pz) { return this.vx + this.wy * (pz - this.z); }
  velZ(px, pz) { return this.vz - this.wy * (px - this.x); }

  /** Inverse of the mass felt at a point, pushed along (nx,nz). */
  give(px, pz, nx, nz) {
    if (this.fixed) return 0;
    const c = (pz - this.z) * nx - (px - this.x) * nz;
    return 1 / this.mass + (c * c) / this.inertia;
  }

  hit(jx, jy, jz, px, pz) {
    if (this.fixed) return;
    this.vx += jx / this.mass;
    this.vz += jz / this.mass;
    this.wy += ((pz - this.z) * jx - (px - this.x) * jz) / this.inertia;
  }

  shift(dx, dz) { this.x += dx; this.z += dz; }

  /** Room left to fold on a side. */
  spare(face) { return DEEPEST[face] - this.crush[face]; }

  /** @param {object} d a press, as `BodyDamage.press` takes it */
  press() {}
}

/** The car the player drives, for the length of one frame. */
class PlayerParty extends Party {
  take(v, dt) {
    this.v = v;
    this.mass = v.spec.mass;
    this.inertia = v.inertia;
    this.ext.f = this.ext.b = v.spec.length * 0.5;
    this.ext.l = this.ext.r = v.spec.width * 0.5;
    this.crush = v.crush;
    this.soft = v.soft ??= softness(v.spec);
    this.vx = v.velocity.x; this.vz = v.velocity.z; this.wy = v.yawRate;
    // back to where the frame started, so it can be driven through it again
    this.x = v.position.x - this.vx * dt;
    this.z = v.position.z - this.vz * dt;
    this.y = v.position.y;
    this.aim(v.yaw - this.wy * dt);
    this.was = this.vx * this.vx + this.vz * this.vz;
    this.touched = false;
  }

  advance(h) {
    this.x += this.vx * h;
    this.z += this.vz * h;
    this.aim(this.yaw + this.wy * h);
  }

  give_back() {
    if (!this.touched) return;
    const v = this.v;
    v.velocity.x = this.vx; v.velocity.z = this.vz;
    v.yawRate = this.wy; v.yaw = this.yaw;
    v.position.x = this.x; v.position.z = this.z;
  }

  press(d) {
    const v = this.v;
    v.dents.push(d);
    v.hurt((d.vn ?? 0) * 0.62);
  }
}

/** Somebody else's car on a line of its own: it can be hit, not steered. */
class RailParty extends Party {
  take(c) {
    this.c = c;
    this.mass = c.spec.mass;
    this.inertia = (c.spec.mass * (c.spec.length ** 2 + c.spec.width ** 2)) / 12;
    this.ext.f = this.ext.b = c.spec.length * 0.5;
    this.ext.l = this.ext.r = c.spec.width * 0.5;
    this.soft = softness(c.spec);
    this.x = c.x; this.y = c.y; this.z = c.z;
    this.aim(c.yaw);
    this.vx = this.fx * c.v; this.vz = this.fz * c.v; this.wy = 0;
  }

  hit(jx, jy, jz) {
    const c = this.c;
    c.v = Math.max(0, c.v + ((jx * this.fx + jz * this.fz) / this.mass) * 0.7);
    this.vx = this.fx * c.v; this.vz = this.fz * c.v;
  }

  shift(dx, dz) { this.c.px = (this.c.px || 0) + dx; this.c.pz = (this.c.pz || 0) + dz; this.x += dx; this.z += dz; }

  press(d) { this.c.dent?.(d); }
}

/** One struck car: the body, its springs and its panels. */
class Struck extends Party {
  constructor(type, colour) {
    super();
    const spec = type.spec;
    this.type = type;
    this.spec = spec;
    this.colour = new THREE.Color(colour);
    this.agent = null;
    this.item = null;
    this.mass = spec.mass;
    this.soft = softness(spec);
    const d = type.mold.dims;
    this.ext.f = d.noseZ; this.ext.b = -d.tailZ;
    this.ext.l = this.ext.r = spec.width * 0.5;
    this.tall = d.roofY;
    this.cg = d.roofY * 0.36;
    const L = d.noseZ - d.tailZ; const W = spec.width; const H = d.roofY;
    this.inertia = (spec.mass * (L * L + W * W)) / 12;
    this.invI = new THREE.Vector3(12 / (spec.mass * (L * L + H * H)), 1 / this.inertia, 12 / (spec.mass * (W * W + H * H) * 1.15));
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.spin = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
    this.matrix = new THREE.Matrix4();
    this.awake = false;
    this.riding = false;
    this.still = 0;
    this.idle = 0;
    this.age = 0;
    this.box = null;
    /** 0 coasting to 1 locked: a driver brakes, a parked car is in gear. */
    this.brake = [0, 0, 0, 0];
    this.wheels = type.parts.wheels.map((w) => ({ x: w.x, y: w.y, z: w.z, front: w.z > 0, c: 0, spin: 0, slide: 0, matrix: new THREE.Matrix4(), userData: { baseX: w.x, baseY: w.y, baseZ: w.z, push: null } }));

    // ---- its own copy of the metal
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    this.paintMat = CAR_MATERIALS.paint();
    this.paintMat.color.copy(this.colour);
    for (const [k, mat] of [['paint', this.paintMat], ['detail', type.detail?.material], ['glass', type.glass?.material], ['glow', type.glow?.material]]) {
      const src = type.mold[k];
      if (!src || !mat) continue;
      const g = new THREE.BufferGeometry();
      for (const [n, a] of Object.entries(src.attributes)) g.setAttribute(n, a.clone());
      g.setIndex(src.index.clone());
      g.userData.mold = prepareMold(src);
      const m = new THREE.Mesh(g, mat);
      m.matrixAutoUpdate = false;
      m.castShadow = k === 'paint' || k === 'detail';
      m.receiveShadow = true;
      this.group.add(m);
    }
    this.damage = new BodyDamage({ bodyRoot: this.group, wheelMeshes: this.wheels, paintMat: this.paintMat });
  }

  /** Puts it down where the car it stands in for was. */
  place(x, y, z, yaw, pitch, roll) {
    this.quat.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ'));
    this.up.set(0, 1, 0).applyQuaternion(this.quat);
    this.pos.set(x, y, z).addScaledVector(this.up, this.cg);
    this._flat();
    this._matrices();
  }

  /** The outline on the ground, from the full attitude. */
  _flat() {
    _v.set(0, 0, 1).applyQuaternion(this.quat);
    // on its side or its roof the nose may point anywhere; hold the last one
    if (Math.hypot(_v.x, _v.z) > 0.3) this.aim(Math.atan2(_v.x, _v.z));
    this.up.set(0, 1, 0).applyQuaternion(this.quat);
    this.x = this.pos.x; this.y = this.pos.y - this.cg; this.z = this.pos.z;
    this.vx = this.vel.x; this.vz = this.vel.z; this.wy = this.spin.y;
  }

  _matrices() {
    _v.copy(this.pos).addScaledVector(this.up, -this.cg);
    this.matrix.compose(_v, this.quat, _one);
    this.group.matrix.copy(this.matrix);
    this.group.matrixWorldNeedsUpdate = true;
    for (const w of this.wheels) {
      const p = w.userData.push;
      _e.set(w.spin, 0, p ? p.tilt : 0, 'ZYX');
      _q.setFromEuler(_e);
      _v.set(w.x + (p ? p.x : 0), w.y + clamp(w.c, -0.09, 0.1), w.z + (p ? p.z : 0));
      w.matrix.compose(_v, _q, _one).premultiply(this.matrix);
    }
  }

  // ---- blows, in three dimensions
  hit(jx, jy, jz, px, pz) { this._blow(jx, jy, jz, px - this.pos.x, this.y + BUMPER - this.pos.y, pz - this.pos.z); }

  shift(dx, dz) { this.pos.x += dx; this.pos.z += dz; this.x += dx; this.z += dz; }

  /** An impulse at an offset from the centre of mass. */
  _blow(jx, jy, jz, rx, ry, rz) {
    this.vel.x += jx / this.mass;
    this.vel.y += jy / this.mass;
    this.vel.z += jz / this.mass;
    _w.set(ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx);
    _q.copy(this.quat).conjugate();
    _w.applyQuaternion(_q).multiply(this.invI).applyQuaternion(this.quat);
    this.spin.add(_w);
    this.vx = this.vel.x; this.vz = this.vel.z; this.wy = this.spin.y;
  }

  press(d) { this.damage.press(d); }

  wake() { this.awake = true; this.still = 0; this.idle = 0; this.riding = false; }

  /** Springs, tyres and gravity for one short step. */
  step(h, ground) {
    const { pos, vel, spin, quat, mass, up } = this;
    vel.y -= G * h;
    const quarter = mass * 0.25;
    const k = (quarter * G) / 0.085;
    const damper = 2 * 0.34 * Math.sqrt(k * quarter);
    const upright = up.y > 0.35;
    _v.set(0, 0, 1).applyQuaternion(quat);
    const fl = Math.hypot(_v.x, _v.z) || 1;
    const fx = _v.x / fl; const fz = _v.z / fl;
    let down = 0;
    if (upright) {
      for (let i = 0; i < 4; i++) {
        const w = this.wheels[i];
        _v.set(w.x, w.y - this.cg, w.z).applyQuaternion(quat);
        const rx = _v.x; const ry = _v.y; const rz = _v.z;
        const gy = ground.heightAt(pos.x + rx, pos.z + rz, pos.y);
        const c = gy + w.y - (pos.y + ry);
        w.c = c < -0.11 ? -0.11 : c;
        if (c < -0.085) { w.slide = 0; continue; }
        down++;
        const vy = vel.y + spin.z * rx - spin.x * rz;
        let n = quarter * G + k * c - damper * vy;
        if (c > 0.09) n += k * 7 * (c - 0.09);
        n = clamp(n, 0, quarter * G * 9);
        // the tyre, at the road
        const ty = ry - w.y;
        const ux = vel.x + spin.y * rz - spin.z * ty;
        const uz = vel.z + spin.x * ty - spin.y * rx;
        const along = ux * fx + uz * fz;
        const aside = ux * fz - uz * fx;
        const most = MU * n * h;
        const lock = this.brake[i];
        const hold = most * lock + n * 0.018 * h;
        let ja = clamp(-along * quarter * 0.8, -hold, hold);
        let js = -aside * quarter * 0.8;
        const l = Math.hypot(ja, js);
        if (l > most) { ja *= most / l; js *= most / l; }
        w.slide = l > most * 0.98 ? Math.hypot(along * lock, aside) : 0;
        if (lock < 0.7) w.spin += (along / w.y) * h;
        this._blow(ja * fx + js * fz, n * h, ja * fz - js * fx, rx, ty, rz);
      }
    } else for (const w of this.wheels) { w.c = -0.09; w.slide = 0; }

    // past leaning, it is the bodywork that touches the road
    if (up.y < 0.86 || !down) {
      const W = this.ext.l * 0.95;
      for (let i = 0; i < 8; i++) {
        _v.set(i & 1 ? W : -W, (i & 4 ? this.tall * 0.97 : 0.2) - this.cg, i & 2 ? this.reach('f') * 0.95 : -this.reach('b') * 0.95).applyQuaternion(quat);
        const rx = _v.x; const ry = _v.y; const rz = _v.z;
        const deep = ground.heightAt(pos.x + rx, pos.z + rz, pos.y) - (pos.y + ry);
        if (deep <= 0) continue;
        const uy = vel.y + spin.z * rx - spin.x * rz;
        const want = Math.min(1.2, deep * 9) - uy;
        if (want > 0) {
          // the corner's own share of the weight, near enough
          const j = want * mass * 0.22;
          const ux = vel.x + spin.y * rz - spin.z * ry;
          const uz = vel.z + spin.x * ry - spin.y * rx;
          const s = Math.hypot(ux, uz);
          const jf = s > 1e-3 ? Math.min(0.5 * j, s * mass * 0.2) / s : 0;
          this._blow(-ux * jf, j, -uz * jf, rx, ry, rz);
        }
        down++;
      }
    }

    spin.multiplyScalar(1 - (down ? 0.5 : 0.12) * h);
    const sl = spin.length();
    if (sl > 9) spin.multiplyScalar(9 / sl);
    pos.addScaledVector(vel, h);
    _q.set(spin.x * h * 0.5, spin.y * h * 0.5, spin.z * h * 0.5, 0).multiply(quat);
    quat.set(quat.x + _q.x, quat.y + _q.y, quat.z + _q.z, quat.w + _q.w).normalize();
    this._flat();
    // through the floor is through the floor, whatever the springs say
    const floor = ground.heightAt(pos.x, pos.z, pos.y) + 0.12;
    if (pos.y < floor) { pos.y = floor; if (vel.y < 0) vel.y = 0; }

    const calm = down && vel.lengthSq() < 0.02 && spin.lengthSq() < 0.03;
    this.still = calm ? this.still + h : 0;
  }

  dispose() {
    this.group.removeFromParent();
    this.damage.gone = true;
    for (const m of this.group.children) m.geometry.dispose();
    this.paintMat.dispose();
  }
}

export class StruckCars {
  /**
   * @param {object} world `ground` and `colliders`
   * @param {object} traffic whose models these are copies of
   */
  constructor(scene, world, traffic) {
    this.scene = scene;
    this.world = world;
    this.traffic = traffic;
    this.cars = [];
    this.player = new PlayerParty();
    this.rails = [];
    this.meetings = new Map();
    this.breakables = null;
    this.effects = null;
    /** Speed each kind of street furniture gives way at. */
    this.needs = () => Infinity;
    /** @type {(vn:number, x:number, y:number, z:number, mine:boolean) => void} */
    this.onCrash = () => {};
    /** Cars that run on lines of their own: the field in a race. */
    this.others = () => null;
    this._pa = new Float64Array(8);
    this._pb = new Float64Array(8);
    this._clip = [new Float64Array(40), new Float64Array(40)];
    this._puff = 0;
    // pressed ahead of time, one model at a time, so the first crash is free
    const idle = globalThis.requestIdleCallback ?? ((f) => setTimeout(f, 80));
    const next = (i) => { if (i < traffic.types.length) { this._mold(traffic.types[i]); idle(() => next(i + 1)); } };
    idle(() => next(0));
  }

  /** The bendable version of a traffic model. */
  _mold(t) {
    if (t.mold) return t.mold;
    const p = buildCarParts(t.spec, 'crash');
    p.wheel?.dispose();
    t.mold = { paint: p.paint, detail: p.detail, glass: p.glass, glow: p.glow, dims: p.dims };
    for (const k of ['paint', 'detail', 'glass', 'glow']) if (t.mold[k]) prepareMold(t.mold[k]);
    return t.mold;
  }

  // --------------------------------------------------------- coming and going

  _new(type, colour) {
    if (this.cars.length >= SLOTS) {
      const p = this.player;
      let far = null; let fd = -1;
      for (const c of this.cars) {
        const d = Math.hypot(c.x - p.x, c.z - p.z) + (c.awake ? 0 : 1000);
        if (d > fd) { fd = d; far = c; }
      }
      this.release(far);
    }
    this._mold(type);
    const s = new Struck(type, colour);
    s.wake();
    this.cars.push(s);
    this.scene.add(s.group);
    return s;
  }

  /** A car out of the traffic stops being on rails. */
  fromAgent(a) {
    if (a.struck) { this._rouse(a.struck); return a.struck; }
    const s = this._new(this.traffic.types[a.type], a.colour);
    s.agent = a;
    a.struck = s;
    s.place(a.x, a.y, a.z, a.yaw, a.pitch ?? 0, a.roll ?? 0);
    s.vel.set(s.fx * a.speed, 0, s.fz * a.speed);
    s._flat();
    for (const w of s.wheels) w.spin = a.wheelSpin;
    s.brake.fill(0.15);
    return s;
  }

  /** A parked car leaves the kerb it was drawn at. */
  fromParked(item) {
    const type = this.traffic.byId[item.type];
    if (!type || item.gone) return null;
    const s = this._new(type, item.colour);
    item.gone = true;
    if (item.box) item.box.solid = false;
    this.breakables?._hideInstances(item);
    s.item = item;
    s.place(item.x, item.y, item.z, item.yaw, item.pitch ?? 0, item.lean ?? 0);
    // the handbrake, and first gear
    for (let i = 0; i < 4; i++) s.brake[i] = s.wheels[i].front ? 0.3 : 0.95;
    return s;
  }

  _rouse(s) {
    if (s.riding) {
      s.vel.set(s.fx * s.agent.speed, 0, s.fz * s.agent.speed);
      s.spin.set(0, 0, 0);
      s._flat();
      s.brake.fill(0.15);
    }
    if (s.box) { this.world.colliders.remove(s.box); s.box = null; }
    s.wake();
  }

  release(s) {
    const i = this.cars.indexOf(s);
    if (i < 0) return;
    this.cars.splice(i, 1);
    if (s.box) this.world.colliders.remove(s.box);
    if (s.agent) { s.agent.struck = null; s.agent.active = false; }
    s.dispose();
  }

  clear() { while (this.cars.length) this.release(this.cars[0]); }

  /**
   * Something solid was driven into. Says whether it is a car, and if so lets
   * go of it, so that the two can sort it out between them.
   */
  yields(box) {
    if (box.struck) { this._rouse(box.struck); return true; }
    if (box.brk?.kind === 'park' && !box.brk.gone) return !!this.fromParked(box.brk);
    return false;
  }

  /** Somebody else in the room drove into a parked car. */
  shunt(item, blow) {
    const s = this.fromParked(item);
    if (!s) return false;
    const v = Math.max(1, Math.hypot(blow.vx, blow.vz));
    const nx = blow.vx / v; const nz = blow.vz / v;
    const px = clamp(blow.x ?? s.x, s.x - 3, s.x + 3);
    const pz = clamp(blow.z ?? s.z, s.z - 3, s.z + 3);
    const j = Math.min(v, 45) * s.mass * 0.5;
    s.hit(nx * j, 0, nz * j, px, pz);
    this._dent(s, px, pz, nx, nz, crushDepth(s.mass * 0.5, Math.min(v, 45)) * 0.5, 0.7, v);
    return true;
  }

  // ----------------------------------------------------------------- frames

  update(dt, vehicle) {
    const me = this.player;
    me.take(vehicle, dt);
    const near = [];
    const L = vehicle.spec.length * 0.5;

    for (let i = this.cars.length - 1; i >= 0; i--) {
      const s = this.cars[i];
      s.age += dt;
      if (Math.hypot(s.x - me.x, s.z - me.z) > FORGET) { this.release(s); continue; }
      // one that has driven on is traffic again until it is touched
      if (s.riding) continue;
      if (s.awake || Math.hypot(s.x - me.x, s.z - me.z) < L + s.ext.f + 3 + vehicle.speed * dt) near.push(s);
    }

    // who is about to be driven into
    const agents = [];
    const close = (x, z, r, vel) => {
      for (const a of this.traffic.agents) {
        if (!a.active || (a.struck && !a.struck.riding)) continue;
        const len = this.traffic.types[a.type].spec.length * 0.5;
        if (Math.abs(a.x - x) < r + len + vel && Math.abs(a.z - z) < r + len + vel && !agents.includes(a)) agents.push(a);
      }
    };
    close(me.x, me.z, L + 1, vehicle.speed * dt + 0.5);
    for (const s of near) if (s.awake) close(s.x, s.z, s.ext.f + 1, s.vel.length() * dt + 0.5);

    const field = this.others();
    let rails = 0;
    if (field && near.length) {
      for (const c of field) {
        if (c.done || !near.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < 7)) continue;
        (this.rails[rails] ??= new RailParty()).take(c);
        rails++;
      }
    }

    const busy = near.some((s) => s.awake) || agents.length || near.length;
    if (busy) {
      const n = clamp(Math.ceil(dt / STEP), 1, 6);
      const h = dt / n;
      for (let k = 0; k < n; k++) {
        me.advance(h);
        for (const s of near) {
          if (!s.awake) continue;
          s.step(h, this.world.ground);
          this._walls(s);
        }
        // ---- a car still on its rails, until it is touched
        for (let i = agents.length - 1; i >= 0; i--) {
          const a = agents[i];
          const hitBy = this._touching(a, me) ? me : near.find((s) => s.awake && this._touching(a, s));
          if (!hitBy) continue;
          const s = this.fromAgent(a);
          if (!near.includes(s)) near.push(s);
          agents.splice(i, 1);
        }
        for (let i = 0; i < near.length; i++) {
          const s = near[i];
          this._meet(me, s, h);
          for (let j = i + 1; j < near.length; j++) if (s.awake || near[j].awake) this._meet(s, near[j], h);
          for (let j = 0; j < rails; j++) this._meet(this.rails[j], s, h);
        }
      }
      me.give_back();
    }

    this._close(dt);
    this._settle(dt, vehicle);
  }

  /** Whether a car on its rails overlaps something. */
  _touching(a, p) {
    const t = this.traffic.types[a.type].spec;
    const g = (this._ghost ??= new Party());
    if (Math.abs(a.y - p.y) > 1.7) return false;
    g.ext.f = g.ext.b = t.length * 0.5;
    g.ext.l = g.ext.r = t.width * 0.5;
    g.x = a.x; g.z = a.z;
    g.aim(a.yaw);
    const dx = a.x - p.x; const dz = a.z - p.z;
    for (const [nx, nz] of [[p.fx, p.fz], [p.fz, -p.fx], [g.fx, g.fz], [g.fz, -g.fx]]) {
      const d = dx * nx + dz * nz;
      const s = d < 0 ? -1 : 1;
      if (Math.abs(d) >= p.support(nx * s, nz * s) + g.support(-nx * s, -nz * s)) return false;
    }
    return true;
  }

  /** Two outlines and what happens where they overlap. */
  _meet(A, B, h) {
    const dx = B.x - A.x;
    const dz = B.z - A.z;
    const key = A.id * 65536 + B.id;
    let e = this.meetings.get(key);
    const reach = Math.max(A.ext.f, A.ext.b) + Math.max(B.ext.f, B.ext.b) + 1;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach || Math.abs(A.y - B.y) > 1.9) return;

    // ---- which face of which car: the one that has been overlapping for
    // the shortest time at the speed they are closing
    let best = Infinity; let bn = null; let least = Infinity;
    for (let i = 0; i < 4; i++) {
      const P = i < 2 ? A : B;
      let nx = i & 1 ? P.fz : P.fx;
      let nz = i & 1 ? -P.fx : P.fz;
      const d = dx * nx + dz * nz;
      if (d < 0) { nx = -nx; nz = -nz; }
      const over = A.support(nx, nz) + B.support(-nx, -nz) - Math.abs(d);
      if (over <= 0) return;
      least = Math.min(least, over);
      const vn = (A.vx - B.vx) * nx + (A.vz - B.vz) * nz;
      const t = over / Math.max(vn, 0.6);
      if (t < best) { best = t; bn = [P, i & 1, nx, nz, over]; }
    }
    // a new crash, or an old one that has slid round to another side
    if (!e || (e.t > 0.3 && !e.live && bn[4] < 0.5 * (e.pen + 0.05))) {
      if (e) this._finish(e);
      const P = bn[0];
      const s = Math.sign((bn[1] ? P.fz : P.fx) * bn[2] + (bn[1] ? -P.fx : P.fz) * bn[3]) || 1;
      e = { A, B, own: P, side: bn[1], sign: s, pen: 0, da: 0, db: 0, pa: 0, pb: 0, t: 0, gap: 0, wait: 0, live: false, vn: 0, w: 0.5, ax: 0, az: 0, bx: 0, bz: 0 };
      this.meetings.set(key, e);
    }
    e.gap = 0;
    e.t += h;
    const P = e.own;
    const nx = (e.side ? P.fz : P.fx) * e.sign;
    const nz = (e.side ? -P.fx : P.fz) * e.sign;

    // ---- the patch they share
    const poly = this._overlap(A, B);
    if (!poly.n) return;
    const tx = -nz; const tz = nx;
    let n0 = Infinity; let n1 = -Infinity; let t0 = Infinity; let t1 = -Infinity; let px = 0; let pz = 0;
    for (let i = 0; i < poly.n; i++) {
      const x = poly.p[i * 2]; const z = poly.p[i * 2 + 1];
      const a = x * nx + z * nz; const b = x * tx + z * tz;
      if (a < n0) n0 = a; if (a > n1) n1 = a;
      if (b < t0) t0 = b; if (b > t1) t1 = b;
      px += x; pz += z;
    }
    px /= poly.n; pz /= poly.n;
    // bring the point to the middle of the width they share
    const mid = (t0 + t1) / 2 - (px * tx + pz * tz);
    px += tx * mid; pz += tz * mid;
    const pen = n1 - n0 - e.pen;

    const rvx = A.velX(px, pz) - B.velX(px, pz);
    const rvz = A.velZ(px, pz) - B.velZ(px, pz);
    const vn = rvx * nx + rvz * nz;
    const kn = A.give(px, pz, nx, nz) + B.give(px, pz, nx, nz);
    const mine = A === this.player;

    if (vn > 0) {
      const stop = vn / kn;
      // each car's own face, in its own frame
      const fa = faceOf(nx * A.fz - nz * A.fx, nx * A.fx + nz * A.fz);
      const fb = faceOf(-(nx * B.fz - nz * B.fx), -(nx * B.fx + nz * B.fz));
      const ka = A.soft[fa]; const kb = B.soft[fb];
      const room = Math.min((A.spare(fa) - e.da) / ka, (B.spare(fb) - e.db) / kb);
      let j;
      if (stop > YIELD && room > 0.004) {
        j = Math.min(stop, crushForce(Math.max(A.crush[fa] + e.da, B.crush[fb] + e.db), Math.max(ka, kb)) * h * (0.75 + e.w * 0.35));
        const give = clamp(pen, 0, room * (ka + kb));
        const a = (give * ka) / (ka + kb);
        e.pen += give;
        e.da += a; e.db += give - a;
        e.pa += a; e.pb += give - a;
        e.fa = fa; e.fb = fb;
        e.w = Math.max(0.12, (t1 - t0) / 2);
        const la = px - A.x; const ma = pz - A.z; const lb = px - B.x; const mb = pz - B.z;
        e.ax = la * A.fz - ma * A.fx; e.az = la * A.fx + ma * A.fz;
        e.bx = lb * B.fz - mb * B.fx; e.bz = lb * B.fx + mb * B.fz;
        e.nx = nx; e.nz = nz;
      } else j = stop * (vn > 1.5 ? 1.12 : 1);
      if (!e.live && vn > 1.2) {
        e.live = true;
        e.vn = vn;
        this.onCrash(vn, px, A.y + BUMPER, pz, mine);
      }
      // rubbing along each other
      const vt = rvx * tx + rvz * tz;
      const jt = clamp(vt / (A.give(px, pz, tx, tz) + B.give(px, pz, tx, tz) || 1), -0.35 * j, 0.35 * j);
      const jx = nx * j + tx * jt;
      const jz = nz * j + tz * jt;
      // a low nose gets under whatever it runs into
      const lift = vn > 5 ? j * 0.1 : 0;
      A.hit(-jx, 0, -jz, px, pz);
      B.hit(jx, lift, jz, px, pz);
      if (mine) A.touched = true;
      if (B.awake === false && j > 40) this._rouse(B);
      if (A.awake === false && j > 40) this._rouse(A);
    } else if (e.live && vn < -0.3) e.live = false;

    // ---- whatever is left of the overlap is only bookkeeping
    if (pen > 0.006) {
      const wa = A.fixed ? 0 : 1 / A.mass;
      const wb = 1 / B.mass;
      const k = ((pen - 0.006) * (vn > 0 && room0(e) ? 0 : 0.28)) / (wa + wb);
      if (k > 0) {
        A.shift(-nx * k * wa, -nz * k * wa);
        B.shift(nx * k * wb, nz * k * wb);
        if (mine) A.touched = true;
      }
    }

    // ---- hand the bent metal over every few hundredths, not every step
    e.wait -= h;
    if ((e.pa > 0.05 || e.pb > 0.05) && e.wait <= 0) this._flush(e);
  }

  /** Convex overlap of two outlines, by clipping one with the other. */
  _overlap(A, B) {
    const pa = A.corners(this._pa);
    const pb = B.corners(this._pb);
    let [src, dst] = this._clip;
    let n = 4;
    for (let i = 0; i < 8; i++) src[i] = pa[i];
    for (let i = 0; i < 4 && n; i++) {
      const ax = pb[i * 2]; const az = pb[i * 2 + 1];
      const j = (i + 1) & 3;
      const ex = pb[j * 2] - ax; const ez = pb[j * 2 + 1] - az;
      // inside is the side the middle of B is on
      const s = Math.sign(ex * (B.z - az) - ez * (B.x - ax)) || 1;
      let m = 0;
      for (let k = 0; k < n; k++) {
        const x0 = src[k * 2]; const z0 = src[k * 2 + 1];
        const q = (k + 1) % n;
        const x1 = src[q * 2]; const z1 = src[q * 2 + 1];
        const d0 = (ex * (z0 - az) - ez * (x0 - ax)) * s;
        const d1 = (ex * (z1 - az) - ez * (x1 - ax)) * s;
        if (d0 >= 0) { dst[m * 2] = x0; dst[m * 2 + 1] = z0; m++; }
        if ((d0 >= 0) !== (d1 >= 0)) { const t = d0 / (d0 - d1); dst[m * 2] = x0 + (x1 - x0) * t; dst[m * 2 + 1] = z0 + (z1 - z0) * t; m++; }
      }
      n = m;
      [src, dst] = [dst, src];
    }
    this._poly ??= {};
    this._poly.p = src; this._poly.n = n;
    return this._poly;
  }

  /** Presses what has built up since the last time into both cars. */
  _flush(e) {
    const put = (P, x, z, wx, wz, depth, total) => {
      if (depth < 0.012) return;
      P.press({
        x, z, dx: wx * P.fz - wz * P.fx, dz: wx * P.fx + wz * P.fz,
        depth: depth * 1.1, total: total * 1.1, w: Math.max(0.12, e.w - 0.1), lo: 0.12, hi: 0.96, vn: e.vn
      });
    };
    put(e.A, e.ax, e.az, -e.nx, -e.nz, e.pa, e.da);
    put(e.B, e.bx, e.bz, e.nx, e.nz, e.pb, e.db);
    e.vn = 0;
    e.pa = e.pb = 0;
    e.wait = 0.07;
  }

  /** They have come apart: each is that much shorter from now on. */
  _finish(e) {
    if (e.pa > 0.012 || e.pb > 0.012) this._flush(e);
    if (e.pen <= 0) return;
    for (const [P, f, d] of [[e.A, e.fa, e.da], [e.B, e.fb, e.db]]) {
      const wide = f === 'f' || f === 'b' ? P.ext.l + P.ext.r : P.ext.f + P.ext.b;
      P.crush[f] = Math.min(DEEPEST[f], P.crush[f] + d * clamp((e.w * 2) / wide + 0.15, 0, 1));
    }
  }

  _close(dt) {
    for (const [k, e] of this.meetings) {
      e.gap += dt;
      if (e.gap > 0.12 && (e.pa || e.pb)) this._flush(e);
      if (e.gap > 0.3) { this._finish(e); this.meetings.delete(k); }
    }
  }

  /** One dent, one blow: something that does not give. */
  _dent(s, px, pz, nx, nz, depth, w, vn) {
    const rx = px - s.x; const rz = pz - s.z;
    const lx = nx * s.fz - nz * s.fx; const lz = nx * s.fx + nz * s.fz;
    const f = faceOf(-lx, -lz);
    const d = Math.min(depth, s.spare(f));
    if (d < 0.02) return 0;
    s.press({ x: rx * s.fz - rz * s.fx, z: rx * s.fx + rz * s.fz, dx: lx, dz: lz, depth: d, w, lo: 0.1, hi: w < 0.3 ? 3 : 1.6, vn });
    s.crush[f] += d * 0.8;
    return d;
  }

  /** Buildings, walls, trees, posts and the car parked next door. */
  _walls(s) {
    const r = s.ext.l * 0.95;
    const sp = s.vel.length();
    const frail = (b, px, pz) => {
      if (b.struck === s) return true;
      if (this.yields(b)) return true;
      const it = b.brk;
      if (!it || it.kind === 'bina' || sp < this.needs(it)) return false;
      if (!this.breakables?.smash(it, { speed: sp, vx: s.vel.x, vz: s.vel.z, x: px, z: pz })) return false;
      s.vel.multiplyScalar(0.8);
      return true;
    };
    for (let i = 0; i < 3; i++) {
      const along = i === 0 ? s.reach('f') - r : i === 1 ? -(s.reach('b') - r) : 0;
      const sx = s.x + s.fx * along;
      const sz = s.z + s.fz * along;
      const hit = this.world.colliders.resolveCircle(sx, sz, r, frail);
      if (!hit) continue;
      const px = hit.x - hit.nx * r;
      const pz = hit.z - hit.nz * r;
      const vn = -(s.velX(px, pz) * hit.nx + s.velZ(px, pz) * hit.nz);
      s.shift(hit.x - sx, hit.z - sz);
      if (vn <= 0) continue;
      const j = (vn * (vn > 3 ? 1.1 : 1)) / s.give(px, pz, hit.nx, hit.nz);
      const tx = -hit.nz; const tz = hit.nx;
      const vt = s.velX(px, pz) * tx + s.velZ(px, pz) * tz;
      const jt = clamp(-vt * s.mass * 0.5, -0.35 * j, 0.35 * j);
      s.hit(hit.nx * j + tx * jt, 0, hit.nz * j + tz * jt, px, pz);
      if (vn > 2.4) {
        const thin = Math.min(hit.box.hx, hit.box.hz);
        const d = this._dent(s, px, pz, hit.nx, hit.nz, crushDepth(s.mass, vn, 1.1), thin < 0.5 ? thin : 0.7, vn);
        s.shift(-hit.nx * d * 0.7, -hit.nz * d * 0.7);
        this.onCrash(vn, px, s.y + BUMPER, pz, false);
      }
    }
  }

  /** What each one does once the noise is over. */
  _settle(dt, vehicle) {
    this._puff += dt;
    const puff = this._puff > 0.12;
    if (puff) this._puff = 0;
    for (const s of this.cars) {
      const a = s.agent;
      if (s.awake) {
        s._matrices();
        // whoever is driving stands on the brakes as soon as they can
        if (a) for (let i = 0; i < 4; i++) s.brake[i] = Math.min(0.85, s.brake[i] + dt * 1.6);
        if (a) { a.x = s.x; a.y = s.y; a.z = s.z; a.yaw = s.yaw; a.speed = 0; }
        if (this.effects && s.up.y > 0.8) {
          s.wheels.forEach((w, i) => {
            if (w.slide < 1.6) return;
            const e = w.matrix.elements;
            const l = Math.hypot(s.vel.x, s.vel.z) || 1;
            this.effects.addSkid(`s${s.id}.${i}`, e[12], e[13] - w.y, e[14], s.vel.x / l, s.vel.z / l, 0.2, clamp(w.slide * 0.14, 0.2, 0.9));
          });
        }
        if (s.still > 0.5) {
          s.awake = false;
          s.vel.set(0, 0, 0); s.spin.set(0, 0, 0);
          s._flat();
          // solid again, for people on foot and whoever drives by
          s.box = this.world.colliders.add(s.x + s.fx * (s.reach('f') - s.reach('b')) / 2, s.z + s.fz * (s.reach('f') - s.reach('b')) / 2, s.ext.l, (s.reach('f') + s.reach('b')) / 2, s.yaw);
          s.box.frail = true;
          s.box.struck = s;
        }
      } else if (a && !s.riding) {
        // a knock is a knock: swear, and drive on
        s.idle += dt;
        const worst = Math.max(s.crush.f, s.crush.b, s.crush.l, s.crush.r);
        if (s.idle > 3 && worst < 0.2 && s.up.y > 0.94 && Math.hypot(s.x - vehicle.position.x, s.z - vehicle.position.z) > 4) {
          if (this.traffic.rejoin(a, s)) {
            if (s.box) { this.world.colliders.remove(s.box); s.box = null; }
            s.riding = true;
          } else s.idle = 1;               // cannot get back from here; look again in a bit
        }
      } else if (s.riding) {
        s.place(a.x, a.y, a.z, a.yaw, a.pitch, a.roll);
        for (const w of s.wheels) { w.spin = a.wheelSpin; w.c = 0; }
      }
      // a radiator that has met something
      if (puff && this.effects && s.crush.f > 0.24 && s.age < 24) {
        const g = 0.72 - s.crush.f * 0.5;
        this.effects.emitSmoke(s.x + s.fx * s.reach('f') * 0.7 + (Math.random() - 0.5) * 0.7, s.y + 0.9, s.z + s.fz * s.reach('f') * 0.7 + (Math.random() - 0.5) * 0.7,
          (Math.random() - 0.5) * 0.5, 0.9 + Math.random() * 0.8, (Math.random() - 0.5) * 0.5, 0.8, 1.5, [g, g, g]);
      }
    }
  }
}

/** Still folding: the overlap is being used up by the metal. */
const room0 = (e) => e.live && e.t < 0.2;
