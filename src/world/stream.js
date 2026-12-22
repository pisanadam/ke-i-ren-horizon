/**
 * Builds the city around the car and lets go of it behind.
 *
 * A one-to-one Keçiören is a hundred square kilometres, 48 000 buildings and
 * sixteen hundred kilometres of street: far more than can be meshed up front
 * or held in memory. So everything but the hills on the horizon is made in
 * squares, on demand. Each kind of thing — ground, tarmac, house fronts, lamp
 * posts — is a `TileLayer` with its own square size and reach.
 *
 * Squares are built by generators that pause every fraction of a millisecond
 * or so, and the streamer runs them only for as long as the frame can spare.
 * That is what keeps a two-hundred-kilometre-an-hour run through streets
 * nobody has built yet from ever showing up as a stutter.
 */

export class TileLayer {
  /**
   * @param {object} o
   * @param {string} o.name
   * @param {number} o.size side of a square, in metres
   * @param {number} o.radius how far from the car squares are kept
   * @param {number} [o.weight] below 1 builds sooner than its distance says
   * @param {function(number,number,number):Generator} o.build given the
   *   square's corner and size; yields as it works, returns the tile or null
   * @param {function(object)} o.dispose
   */
  constructor({ name, size, radius, weight = 1, build, dispose }) {
    this.name = name;
    this.size = size;
    this.radius = radius;
    this.weight = weight;
    this.build = build;
    this.dispose = dispose;
    this.tiles = new Map();
  }

  key(ix, iz) { return (ix + 4096) * 8192 + (iz + 4096); }

  /** Distance from a point to the nearest edge of a square. */
  gap(ix, iz, x, z) {
    const s = this.size;
    const dx = Math.max(ix * s - x, 0, x - (ix + 1) * s);
    const dz = Math.max(iz * s - z, 0, z - (iz + 1) * s);
    return Math.hypot(dx, dz);
  }

  get(ix, iz) { return this.tiles.get(this.key(ix, iz)); }

  /** True once the square a point is in has been built. */
  has(x, z) {
    return this.tiles.has(this.key(Math.floor(x / this.size), Math.floor(z / this.size)));
  }
}

export class Streamer {
  constructor() {
    this.layers = [];
    this.queue = [];
    this.job = null;
    this._x = Infinity;
    this._z = Infinity;
    this.stats = { built: 0, dropped: 0, worst: 0 };
    /** Called with every tile as it arrives, whatever the layer. */
    this.onTile = null;
  }

  add(layer) {
    this.layers.push(layer);
    return layer;
  }

  /** Forgets where the car was, so the next update looks at everything afresh. */
  invalidate() { this._x = Infinity; }

  /** What is missing near a point, most urgent first. */
  _plan(x, z, vx, vz) {
    const q = [];
    // look a second and a half down the road, where the car is going to be
    const px = x + vx * 1.5;
    const pz = z + vz * 1.5;
    for (const L of this.layers) {
      const r = L.radius;
      const s = L.size;
      if (r > 0) {
        for (let ix = Math.floor((x - r) / s); ix <= Math.floor((x + r) / s); ix++) {
          for (let iz = Math.floor((z - r) / s); iz <= Math.floor((z + r) / s); iz++) {
            if (L.tiles.has(L.key(ix, iz))) continue;
            const g = L.gap(ix, iz, x, z);
            if (g > r) continue;
            q.push({ L, ix, iz, p: Math.min(g, L.gap(ix, iz, px, pz)) * L.weight });
          }
        }
      }
      // let go of whatever has fallen well behind
      const far = r * 1.18 + 30;
      for (const [k, t] of L.tiles) {
        if (L.gap(t.ix, t.iz, x, z) > far) {
          L.tiles.delete(k);
          if (t.tile) L.dispose(t.tile);
          this.stats.dropped++;
        }
      }
    }
    q.sort((a, b) => b.p - a.p);      // taken from the end
    this.queue = q;
  }

  _next() {
    while (this.queue.length) {
      const j = this.queue.pop();
      if (j.L.tiles.has(j.L.key(j.ix, j.iz))) continue;
      j.gen = j.L.build(j.ix * j.L.size, j.iz * j.L.size, j.L.size, j.ix, j.iz);
      return j;
    }
    return null;
  }

  _finish(j, tile) {
    j.L.tiles.set(j.L.key(j.ix, j.iz), { ix: j.ix, iz: j.iz, tile });
    this.stats.built++;
    if (tile) this.onTile?.(tile, j.L);
  }

  /**
   * One frame's worth of building.
   * @param {number} budget milliseconds it may take
   */
  update(x, z, vx = 0, vz = 0, budget = 3) {
    if (Math.hypot(x - this._x, z - this._z) > 24) {
      this._x = x;
      this._z = z;
      this._plan(x, z, vx, vz);
    }
    const t0 = performance.now();
    while (performance.now() - t0 < budget) {
      if (!this.job && !(this.job = this._next())) break;
      const r = this.job.gen.next();
      if (r.done) {
        this._finish(this.job, r.value);
        this.job = null;
      }
    }
    this.stats.worst = Math.max(this.stats.worst, performance.now() - t0);
  }

  /** Throws away the square a point is in, so that it is made afresh. */
  redo(L, x, z) {
    const ix = Math.floor(x / L.size);
    const iz = Math.floor(z / L.size);
    const k = L.key(ix, iz);
    const t = L.tiles.get(k);
    if (t?.tile) L.dispose(t.tile);
    L.tiles.delete(k);
    // half made of the old: start that one over as well
    if (this.job && this.job.L === L && this.job.ix === ix && this.job.iz === iz) this.job = null;
    this.invalidate();
  }

  get idle() { return !this.job && !this.queue.length; }

  /**
   * Builds everything within reach now, for the loading screen.
   * @param {function(number):Promise} [breathe] awaited every so often with
   *   the fraction done
   */
  async preload(x, z, breathe = null) {
    this._x = x;
    this._z = z;
    this._plan(x, z, 0, 0);
    const total = Math.max(1, this.queue.length + (this.job ? 1 : 0));
    let t = performance.now();
    for (;;) {
      if (!this.job && !(this.job = this._next())) break;
      let r;
      do r = this.job.gen.next(); while (!r.done);
      this._finish(this.job, r.value);
      this.job = null;
      if (breathe && performance.now() - t > 60) {
        await breathe(1 - this.queue.length / total);
        t = performance.now();
      }
    }
  }
}
