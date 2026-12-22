import * as THREE from 'three';
import { CARS } from '../vehicles/catalog.js';
import { createPlayerCar } from '../vehicles/carModel.js';
import { BodyDamage, crushDepth } from '../vehicles/damage.js';
import { power } from './profile.js';
import { clamp, damp, makeRng } from '../util/math.js';

/** Who turns up. The third number is how good they are. */
const FIELD = [
  ['Kalabalı Nur', 0xf5a81c, 1.0], ['Tiftik Cemal', 0xf2efe6, 0.975], ['Kuyubaşı Kartalı', 0x1553b6, 0.955],
  ['Etlikli Sinem', 0xd9263e, 0.94], ['Dolmuşçu Rıza', 0x2f7a4a, 0.92], ['Baklava Barış', 0x10b7ac, 0.905],
  ['Bağlumlu Zerda', 0x6a3fa0, 0.89], ['Dede Drift', 0x22262b, 0.87]
];

/**
 * The other cars in a race.
 *
 * They drive the course rather than the physics: each knows how fast every
 * metre of it can be taken, brakes for what is coming, keeps out of the
 * others' way and off the kerbs. What they are not is relentless — one who
 * gets far ahead eases off, one who falls behind finds a little more — so
 * the race stays a race.
 */
export class Rivals {
  constructor(scene, ground) {
    this.scene = scene;
    this.ground = ground;
    this.cars = [];
    this._p = {};
    this._q = {};
  }

  /** @param {number} level how strong the opposition should be, 0 to 1 */
  line(course, playerSpec, level, count = 5, seed = 1) {
    this.clear();
    this.course = course;
    const rng = makeRng(seed * 7919 + 13);
    const target = power(playerSpec);
    const pool = CARS.filter((c) => c.grip > 0 && c.length < 5.3)
      .map((c) => [Math.abs(power(c) - target) + rng() * 30, c]).sort((a, b) => a[0] - b[0]).slice(0, count + 1).map((x) => x[1]);
    const who = FIELD.slice().sort(() => rng() - 0.5).slice(0, count);
    who.sort((a, b) => b[2] - a[2]);
    for (let i = 0; i < count; i++) {
      const spec = pool[i % pool.length];
      const car = createPlayerCar(spec, who[i][1], 'mid');
      this.scene.add(car.group);
      // the grid: two by two, the best in front, the player at the back
      const row = Math.floor(i / 2);
      const p = course.at(4);
      const side = (i % 2 ? 1 : -1) * Math.min(1.9, p.hw * 0.42);
      this.cars.push({
        name: who[i][0], skill: who[i][2] * (0.86 + level * 0.16), spec, car, colour: who[i][1],
        s: 24 + (Math.ceil(count / 2) - row) * 8.5 - (i % 2) * 3.4, lane: side, want: side, v: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, spin: 0,
        top: spec.topSpeed, pull: Math.min(13, (spec.power / spec.mass) * 0.92), grip: spec.grip, time: 0, done: false, mood: rng() * 9,
        body: new BodyDamage(car), dent(d) { this.body.press(d); }
      });
    }
    for (const c of this.cars) { this._place(c, 0); c.y = this.ground.heightAt(c.x, c.z, this._p.y + 0.6); this._draw(c, 1); }
  }

  clear() {
    for (const c of this.cars) {
      c.body.gone = true;
      this.scene.remove(c.car.group);
      c.car.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    }
    this.cars = [];
  }

  /**
   * @param {boolean} go the lights are green
   * @param {{s:number, vehicle:object}} me
   */
  update(dt, go, me, time) {
    const L = this.course?.length;
    for (const c of this.cars) {
      const p = this.course.at(c.s, this._p);
      let want = 0;
      if (go && !c.done) {
        const gap = c.s - me.s;
        // the elastic: metres ahead cost pace, metres behind find some
        const pace = clamp(1 - gap / 900, 0.8, 1.1) * c.skill;
        want = Math.min(c.top, p.v * Math.sqrt(c.grip) * 1.02) * pace;
        // brake for whatever is slowest between here and where the car could stop
        const look = 12 + (c.v * c.v) / 22;
        for (let d = 8; d < look; d += 8) {
          const q = this.course.at(Math.min(L - 1, c.s + d), this._q);
          const vq = q.v * Math.sqrt(c.grip) * 1.02 * pace;
          want = Math.min(want, Math.sqrt(vq * vq + 2 * 9.5 * d));
        }
      } else if (c.done) want = 9;

      // ---- room for everybody
      c.mood += dt;
      const room = Math.max(0.4, p.hw - c.spec.width * 0.5 - 0.7);
      let lane = clamp(-p.bend * 160, -0.8, 0.8) * room + Math.sin(c.mood * 0.35) * room * 0.18;
      for (const o of this.cars) {
        if (o === c || o.done) continue;
        const d = o.s - c.s;
        const side = o.lane - c.lane;
        if (Math.abs(d) < 4.6) {
          // alongside: lean away from each other, nobody waits for anybody
          if (Math.abs(side) < 2.3) lane = c.lane + ((side || c.skill - o.skill) > 0 ? -1.4 : 1.4);
        } else if (d > 0 && d < 14 && Math.abs(side) < 2.1) {
          lane = o.lane > 0 ? o.lane - 2.6 : o.lane + 2.6;
          if (d < 7.5) want = Math.min(want, Math.max(3, o.v * 0.96));
        }
      }
      const v = me.vehicle;
      const dx = v.position.x - c.x;
      const dz = v.position.z - c.z;
      const ahead = dx * p.dx + dz * p.dz;
      const aside = -(dx * p.dz - dz * p.dx);
      if (ahead > 0 && ahead < 15 && Math.abs(aside) < 4) {
        lane = c.lane + (aside > 0 ? -2.8 : 2.8);
        if (ahead < 6.5 && Math.abs(aside) < 1.7) want = Math.min(want, Math.max(2.5, v.speed - 0.5));
      }
      c.want = clamp(lane, -room, room);
      c.lane = damp(c.lane, c.want, 1.7, dt);

      const pull = c.v < 9 ? 7.5 : c.pull * Math.max(0.12, 1 - c.v / (c.top * 1.02));
      if (go) c.v += clamp(want - c.v, -11 * dt, Math.min(pull, 9) * dt);
      c.v = Math.max(0, c.v);
      if (c.done) {
        // over the line and out of the way: straight on, then gone
        c.out += dt;
        if (c.out > 2.2) { c.car.group.visible = false; continue; }
        c.over = (c.over || 0) + c.v * dt;
      }
      c.s = Math.min(L - 0.5, c.s + c.v * dt);
      if (!c.done && c.s >= L - 3) { c.done = true; c.out = 0; c.time = time; }

      this._place(c, dt);
      if (!c.done) this._touch(c, v, dt);
      c.car.setFar(Math.hypot(c.x - v.position.x, c.z - v.position.z) > 38);
      this._draw(c, dt);
    }
  }

  _place(c, dt) {
    const p = this.course.at(c.s, this._p);
    // right of travel is (-dz, dx)
    const over = Math.max(0, (c.over || 0) - 3);
    const x = p.x - p.dz * c.lane + (c.px || 0) + p.dx * over;
    const z = p.z + p.dx * c.lane + (c.pz || 0) + p.dz * over;
    if (c.px) { c.px *= Math.exp(-2.4 * dt); c.pz *= Math.exp(-2.4 * dt); }
    const vx = x - c.x;
    const vz = z - c.z;
    c.x = x;
    c.z = z;
    const h = Math.hypot(vx, vz);
    const yaw = dt && h > 0.04 ? Math.atan2(vx, vz) : Math.atan2(p.dx, p.dz);
    const turn = Math.atan2(Math.sin(yaw - c.yaw), Math.cos(yaw - c.yaw));
    c.yaw = dt ? c.yaw + turn * Math.min(1, dt * 10) : yaw;
    c.lean = damp(c.lean || 0, clamp(turn * 1.4, -0.09, 0.09), 6, dt || 1);
    c.steer = clamp(turn * 2.5, -0.5, 0.5);
  }

  /** Two cars cannot be in one place; both of them give. */
  _touch(c, v, dt) {
    const dx = c.x - v.position.x;
    const dz = c.z - v.position.z;
    if (Math.abs(c.y - v.position.y) > 2.2) return;
    const d = Math.hypot(dx, dz);
    if (d > 6) return;
    const fx = Math.sin(v.yaw);
    const fz = Math.cos(v.yaw);
    const along = dx * fx + dz * fz;
    const aside = dx * fz - dz * fx;
    const la = (v.spec.length + c.spec.length) * 0.48;
    const wa = (v.spec.width + c.spec.width) * 0.5;
    if (Math.abs(along) > la || Math.abs(aside) > wa) return;
    const byAlong = la - Math.abs(along);
    const byAside = wa - Math.abs(aside);
    let nx;
    let nz;
    let deep;
    if (byAlong < byAside) { const s = Math.sign(along) || 1; nx = fx * s; nz = fz * s; deep = byAlong; } else { const s = Math.sign(aside) || 1; nx = fz * s; nz = -fx * s; deep = byAside; }
    v.position.x -= nx * deep * 0.5;
    v.position.z -= nz * deep * 0.5;
    c.px = (c.px || 0) + nx * deep * 0.6;
    c.pz = (c.pz || 0) + nz * deep * 0.6;
    const p = this._p;
    const rel = (v.velocity.x - p.dx * c.v) * nx + (v.velocity.z - p.dz * c.v) * nz;
    if (rel <= 0) return;
    v.velocity.x -= nx * rel * 0.55;
    v.velocity.z -= nz * rel * 0.55;
    c.px += nx * rel * 0.05;
    c.pz += nz * rel * 0.05;
    c.v = Math.max(0, c.v + (nx * p.dx + nz * p.dz) * rel * 0.5);
    if (rel <= 3 || !dt) return;
    this.onBump?.(Math.min(1, rel / 18));
    // and both of them carry the mark of it
    const cx = v.position.x + dx * 0.5;
    const cz = v.position.z + dz * 0.5;
    v.addDent(cx, cz, -nx, -nz, rel * 0.55, 0.45);
    const lx = Math.cos(c.yaw); const lz = -Math.sin(c.yaw);
    const gx = Math.sin(c.yaw); const gz = Math.cos(c.yaw);
    const px = cx - c.x; const pz = cz - c.z;
    c.dent({
      x: px * lx + pz * lz, z: px * gx + pz * gz, dx: nx * lx + nz * lz, dz: nx * gx + nz * gz,
      depth: Math.min(0.3, crushDepth(c.spec.mass, rel * 0.5)), w: 0.4, lo: 0.1, hi: 0.95
    });
  }

  _draw(c, dt) {
    const g = this.ground;
    const y = g.heightAt(c.x, c.z, c.y + 0.6);
    const fx = Math.sin(c.yaw) * c.spec.wheelBase * 0.5;
    const fz = Math.cos(c.yaw) * c.spec.wheelBase * 0.5;
    const a = g.heightAt(c.x + fx, c.z + fz, c.y + 0.6);
    const b = g.heightAt(c.x - fx, c.z - fz, c.y + 0.6);
    c.y = damp(c.y, Math.max(y, (a + b) / 2), 24, dt);
    c.pitch = damp(c.pitch, -Math.atan2(a - b, c.spec.wheelBase), 10, dt);
    c.spin += (c.v * dt) / c.spec.wheelRadius;
    c.car.group.position.set(c.x, c.y, c.z);
    c.car.group.rotation.set(c.pitch, c.yaw, 0);
    c.car.bodyRoot.rotation.set(0, 0, c.lean);
    for (const w of c.car.wheelMeshes) {
      if (w.userData.front) w.rotation.y = c.steer;
      w.userData.spin.rotation.x = c.spin;
    }
  }

  setNight(on) {
    for (const c of this.cars) {
      c.car.headMat.color.setScalar(on ? 3 : 0.5);
      c.car.tailMat.color.setRGB(on ? 1.6 : 0.4, 0.08, 0.06);
    }
  }
}
