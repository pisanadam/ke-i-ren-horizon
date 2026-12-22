/**
 * Showing off, and being paid for it.
 *
 * Anything worth watching — a long slide, a car missed by a hand's breadth,
 * a wall gone through — adds to a pot, and every different thing raises what
 * the pot is multiplied by. Drive clean for a couple of seconds and it is
 * yours. Hit something that does not give and it is gone.
 */

const HOLD = 2.6;
const TOP = 6;

/** What breaking a thing is called, and worth. */
const BREAK = {
  lamba: ['DİREK DEVİREN', 90], agac: ['ODUNCU', 140], park: ['PARK SORUNU', 180], bina: ['KENTSEL DÖNÜŞÜM', 420],
  durak: ['DURAK DIŞI', 260], cop: ['ÇÖPÇÜ', 60]
};

export class Skills {
  constructor() {
    this.reset();
    /** Called with (label, points) for every new trick, (total) at the bank. */
    this.onTrick = null;
    this.onBank = null;
    this.onLost = null;
    this.driftTotal = 0;             // for whoever is measuring a drift zone
  }

  reset() {
    this.pot = 0;
    this.mult = 1;
    this.quiet = 0;
    this.live = null;                // the slide, sprint or flight in progress
    this.kinds = new Set();
    this.seen = new Map();
    this._air = 0;
    this._drift = 0;
    this._fast = 0;
    this._spin = 0;
  }

  get active() { return this.pot > 0 || !!this.live; }

  _add(label, points, fresh = label) {
    this.pot += points;
    this.quiet = 0;
    if (!this.kinds.has(fresh)) { this.kinds.add(fresh); this.mult = Math.min(TOP, 1 + (this.kinds.size - 1) * 0.5 + Math.floor(this.pot / 4000) * 0.5); }
    this.onTrick?.(label, Math.round(points));
  }

  broke(kind) {
    const b = BREAK[kind];
    if (b) this._add(b[0], b[1]);
  }

  lose() {
    if (this.pot > 250) this.onLost?.(Math.round(this.pot * this.mult));
    this.pot = 0;
    this.mult = 1;
    this.live = null;
    this.kinds.clear();
    this._drift = this._air = this._fast = 0;
  }

  /**
   * @param {import('../vehicles/vehicle.js').Vehicle} v
   * @param {function} eachCar visits every other car on the road nearby
   */
  update(dt, v, eachCar) {
    const speed = v.speed;
    this.live = null;

    // ---- sideways
    let slip = 0;
    if (speed > 8 && !v.airborne) {
      const travel = Math.atan2(v.velocity.x, v.velocity.z);
      slip = Math.abs(Math.atan2(Math.sin(travel - v.yaw), Math.cos(travel - v.yaw)));
      if (slip > 1.9) slip = 0;                         // that is reversing
    }
    if (slip > 0.2) {
      const gain = Math.min(slip, 1) * speed * dt * 26;
      this._drift += gain;
      this._driftRest = 0;
      this.driftTotal += gain;
      if (this._drift > 60) this.live = ['YANLAMA', this._drift];
    } else if (this._drift) {
      this._driftRest = (this._driftRest || 0) + dt;
      if (this._drift > 60) this.live = ['YANLAMA', this._drift];
      if (this._driftRest > 0.55) {
        if (this._drift > 120) this._add(this._drift > 1800 ? 'USTA YANLAMA' : this._drift > 700 ? 'BÜYÜK YANLAMA' : 'YANLAMA', this._drift, 'drift');
        this._drift = 0;
      }
    }

    // ---- off the ground
    if (v.airborne) {
      this._air += dt;
      if (this._air > 0.35) this.live = ['UÇUŞ', this._air * 320];
    } else if (this._air) {
      if (this._air > 0.45) this._add(this._air > 1.5 ? 'KANATLANDIN' : 'UÇUŞ', this._air * 320, 'air');
      this._air = 0;
    }

    // ---- flat out
    if (v.speedKmh > 150) {
      this._fast += dt;
      if (this._fast > 2.2) {
        this._fast = 0;
        this._add(v.speedKmh > 260 ? 'ROKET' : v.speedKmh > 200 ? 'UÇUYORSUN' : 'TAM GAZ', 60 + (v.speedKmh - 150) * 1.4, 'speed');
      }
    } else this._fast = Math.max(0, this._fast - dt);

    // ---- by a whisker
    if (speed > 13) {
      const fx = Math.sin(v.yaw);
      const fz = Math.cos(v.yaw);
      eachCar((c) => {
        const dx = c.x - v.position.x;
        const dz = c.z - v.position.z;
        const along = dx * fx + dz * fz;
        if (along > 16 || along < -9) return;
        const aside = Math.abs(dx * fz - dz * fx);
        if (aside > 5) return;
        const s = this.seen.get(c);
        if (along > 0) {
          if (!s) this.seen.set(c, { near: aside, t: 0 }); else s.near = Math.min(s.near, aside);
        } else if (s && !s.done) {
          s.near = Math.min(s.near, aside);
          if (along < -3.5) {
            s.done = true;
            if (s.near < 2.65 && v.impact < 0.05) this._add(s.near < 2.1 ? 'KILI KILINA' : 'KIL PAYI', s.near < 2.1 ? 210 : 120, 'near');
          }
        }
      });
      if (this.seen.size > 24) for (const [k, s] of this.seen) if (s.done || (s.t += 1) > 3) this.seen.delete(k);
    }
    for (const [k, s] of this.seen) if ((s.t += dt) > 4) this.seen.delete(k);

    // ---- bank it or lose it
    if (v.impact > 0.34 && v.impact > (this._hit || 0) + 0.05) this.lose();
    this._hit = v.impact;
    if (this.live) this.quiet = 0;
    else if (this.pot) {
      this.quiet += dt;
      if (this.quiet > HOLD) {
        const total = Math.round(this.pot * this.mult);
        this.pot = 0;
        this.mult = 1;
        this.kinds.clear();
        this.onBank?.(total);
      }
    }
  }

  /** How much longer before the pot is yours, 1 to 0. */
  get fuse() { return this.pot ? 1 - this.quiet / HOLD : 0; }
}
