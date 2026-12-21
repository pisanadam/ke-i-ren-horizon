import { ROAD_TYPES } from './mapData.js';
import { ROAD_DATA, POINTS, HALF } from './cityData.js';
import { baseHeight } from './heightfield.js';
import { clamp, lerp, wrapAngle } from '../util/math.js';

const CELL = 40;                                   // spatial hash cell
const GRID = Math.ceil((HALF * 2 + 800) / CELL);   // cells along one side
const ORIGIN = -(GRID * CELL) / 2;
/** A deck is only for whoever is up on it: this far below it, it is a roof. */
const STEP_UP = 1.7;

/**
 * The real street network as a graph a car can use.
 *
 * Junctions are the ones on the map — two streets meet only where they share
 * a point in the data — so a flyover passes over the road below it without
 * inventing a crossroads in mid-air. Heights were solved by the converter;
 * what is left to do here is smooth the centrelines, cut them into edges at
 * the junctions and index the pieces so "which road is this?" is instant.
 */
export class RoadNetwork {
  constructor() {
    this.roads = [];
    this.nodes = [];
    this.edges = [];
    this.lights = [];
  }

  build() {
    this._buildGraph();
    this._indexSegments();
    this._placeTrafficLights();
    // where each arm's own tarmac begins, out from the middle of the junction
    for (const e of this.edges) {
      e.mouthA = this._mouth(this.nodes[e.a], e);
      e.mouthB = this._mouth(this.nodes[e.b], e);
    }
    return this;
  }

  _mouth(node, edge) {
    let r = 0;
    for (const id of node.edges) if (id !== edge.id) r = Math.max(r, this.edges[id].width * 0.5);
    return r;
  }

  // ------------------------------------------------------------------ graph

  _buildGraph() {
    const uses = new Map();
    for (const w of ROAD_DATA) {
      const n = w.pts.length;
      for (let i = 0; i < n; i++) {
        const k = w.pts[i].key;
        uses.set(k, (uses.get(k) || 0) + (i === 0 || i === n - 1 ? 2 : 1));
      }
    }

    const nodeOf = new Map();
    const nodeAt = (p, y) => {
      let id = nodeOf.get(p.key);
      if (id === undefined) {
        id = this.nodes.length;
        this.nodes.push({ id, x: p.x, z: p.z, y, edges: [], light: null, degree: 0, r: 0 });
        nodeOf.set(p.key, id);
      }
      return id;
    };

    ROAD_DATA.forEach((w, ri) => {
      const spec = ROAD_TYPES[w.type];
      const n = w.pts.length;
      const P = w.pts;
      for (const p of P) p.h = baseHeight(p.x, p.z) + p.y;

      // the direction the centreline runs in at every vertex
      const tx = new Float32Array(n);
      const tz = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const a = P[Math.max(0, i - 1)];
        const b = P[Math.min(n - 1, i + 1)];
        const p = P[i];
        let ux = p.x - a.x; let uz = p.z - a.z;
        let vx = b.x - p.x; let vz = b.z - p.z;
        const ul = Math.hypot(ux, uz) || 1;
        const vl = Math.hypot(vx, vz) || 1;
        ux /= ul; uz /= ul; vx /= vl; vz /= vl;
        if (i === 0) { ux = vx; uz = vz; }
        if (i === n - 1) { vx = ux; vz = uz; }
        const dot = ux * vx + uz * vz;
        // a real corner stays a corner; a bend becomes a curve
        const soft = clamp((dot - 0.25) / 0.5, 0, 1);
        let mx = ux + vx; let mz = uz + vz;
        const ml = Math.hypot(mx, mz) || 1;
        tx[i] = (mx / ml) * soft; tz[i] = (mz / ml) * soft;
      }

      const road = {
        name: w.name, cls: w.type, type: spec.type, major: spec.major, minor: spec.minor,
        oneway: w.oneway, layer: w.layer, edges: []
      };
      this.roads.push(road);

      let path = [];
      let deck = [];
      let from = -1;
      const close = (p, y) => {
        const to = nodeAt(p, y);
        if (path.length > 1) {
          const cum = [0];
          for (let i = 1; i < path.length; i++) {
            cum.push(cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z));
          }
          const length = cum[cum.length - 1];
          if (length > 0.4) {
            const e = {
              id: this.edges.length, road: ri, name: w.name, cls: w.type,
              type: spec.type, major: spec.major, minor: spec.minor,
              width: w.hw * 2, speed: spec.speed, marks: spec.marks, walk: spec.walk,
              oneway: w.oneway, bridge: w.bridge, tunnel: w.tunnel, layer: w.layer,
              deck: deck.some((d) => d) ? deck : null,
              a: from, b: to, path, cum, length
            };
            this.edges.push(e);
            road.edges.push(e.id);
            this.nodes[from].edges.push(e.id);
            this.nodes[to].edges.push(e.id);
          }
        }
        path = [{ x: p.x, y, z: p.z }];
        deck = [];
        from = to;
      };

      close(P[0], P[0].h);
      for (let i = 0; i < n - 1; i++) {
        const a = P[i];
        const b = P[i + 1];
        const L = Math.hypot(b.x - a.x, b.z - a.z);
        const onDeck = w.deck ? w.deck[i] : 0;
        const bend = L > 0.01
          ? 2 - (tx[i] * (b.x - a.x) + tz[i] * (b.z - a.z)) / L - (tx[i + 1] * (b.x - a.x) + tz[i + 1] * (b.z - a.z)) / L
          : 0;
        const steps = Math.max(1, Math.ceil(L / (bend > 0.02 ? 5 : bend > 0.002 ? 9 : 16)));
        const h0 = i ? (b.h - P[i - 1].h) * 0.5 : b.h - a.h;
        const h1 = i < n - 2 ? (P[i + 2].h - a.h) * 0.5 : b.h - a.h;
        for (let k = 1; k < steps; k++) {
          const t = k / steps;
          const t2 = t * t;
          const t3 = t2 * t;
          const q0 = 2 * t3 - 3 * t2 + 1;
          const q1 = t3 - 2 * t2 + t;
          const q2 = -2 * t3 + 3 * t2;
          const q3 = t3 - t2;
          path.push({
            x: q0 * a.x + q1 * tx[i] * L + q2 * b.x + q3 * tx[i + 1] * L,
            y: q0 * a.h + q1 * h0 + q2 * b.h + q3 * h1,
            z: q0 * a.z + q1 * tz[i] * L + q2 * b.z + q3 * tz[i + 1] * L
          });
          deck.push(onDeck);
        }
        path.push({ x: b.x, y: b.h, z: b.z });
        deck.push(onDeck);
        if (i === n - 2 || uses.get(b.key) > 1) close(b, b.h);
      }
    });

    for (const n of this.nodes) {
      n.degree = n.edges.length;
      for (const id of n.edges) n.r = Math.max(n.r, this.edges[id].width * 0.5);
    }
  }

  // ------------------------------------------------------ spatial index

  /**
   * Every straight piece of every edge, in flat arrays, filed under the
   * forty-metre squares it crosses. A lookup reads the nine squares round a
   * point, so it always finds a road that is within forty metres.
   */
  _indexSegments() {
    let n = 0;
    for (const e of this.edges) n += e.path.length - 1;
    this.segN = n;
    const S = (this.seg = {
      ax: new Float32Array(n), az: new Float32Array(n), ay: new Float32Array(n),
      dx: new Float32Array(n), dz: new Float32Array(n), by: new Float32Array(n),
      len: new Float32Array(n), hw: new Float32Array(n), walk: new Float32Array(n),
      s0: new Float32Array(n), edge: new Int32Array(n), deck: new Uint8Array(n)
    });
    let k = 0;
    for (const e of this.edges) {
      e.seg0 = k;
      const hw = e.width * 0.5;
      const outer = e.walk ? hw + 0.3 + e.walk : 0;
      for (let i = 0; i < e.path.length - 1; i++, k++) {
        const a = e.path[i];
        const b = e.path[i + 1];
        const L = Math.max(1e-4, e.cum[i + 1] - e.cum[i]);
        S.ax[k] = a.x; S.az[k] = a.z; S.ay[k] = a.y; S.by[k] = b.y;
        S.dx[k] = (b.x - a.x) / L; S.dz[k] = (b.z - a.z) / L;
        S.len[k] = L; S.hw[k] = hw; S.walk[k] = outer; S.s0[k] = e.cum[i];
        S.edge[k] = e.id; S.deck[k] = e.deck ? e.deck[i] : 0;
      }
    }

    const count = new Uint32Array(GRID * GRID + 1);
    const visit = (fn) => {
      for (let i = 0; i < n; i++) {
        const bx = S.ax[i] + S.dx[i] * S.len[i];
        const bz = S.az[i] + S.dz[i] * S.len[i];
        const x0 = this._cell(Math.min(S.ax[i], bx));
        const x1 = this._cell(Math.max(S.ax[i], bx));
        const z0 = this._cell(Math.min(S.az[i], bz));
        const z1 = this._cell(Math.max(S.az[i], bz));
        for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) fn(cz * GRID + cx, i);
      }
    };
    visit((c) => { count[c + 1]++; });
    for (let c = 0; c < GRID * GRID; c++) count[c + 1] += count[c];
    const items = new Uint32Array(count[GRID * GRID]);
    const at = count.slice();
    visit((c, i) => { items[at[c]++] = i; });
    this._start = count;
    this._items = items;
    this._hit = { i: -1, t: 0, d: 0 };
  }

  _cell(v) {
    const c = Math.floor((v - ORIGIN) / CELL);
    return c < 0 ? 0 : c >= GRID ? GRID - 1 : c;
  }

  /**
   * The piece of road a point belongs to, left in `_hit`.
   *
   * Nearest means nearest *tarmac*, not nearest centreline: beside a wide
   * avenue the middle of a back lane can be closer than the middle of the
   * avenue you are standing on.
   *
   * @param {number} [y] how high up the asker is. Given, a flyover overhead
   *   is ignored and a flyover underfoot wins over the road beneath it.
   * @param {boolean} [groundOnly] leave decks out altogether
   */
  _find(x, z, y, groundOnly) {
    const S = this.seg;
    const start = this._start;
    const items = this._items;
    const cx = Math.floor((x - ORIGIN) / CELL);
    const cz = Math.floor((z - ORIGIN) / CELL);
    let best = -1;
    let bestM = Infinity;
    let bestT = 0;
    let bestD = 0;
    let topI = -1;
    let topY = -Infinity;
    let topT = 0;
    let topD = 0;
    const layered = y !== undefined;
    for (let iz = cz - 1; iz <= cz + 1; iz++) {
      if (iz < 0 || iz >= GRID) continue;
      for (let ix = cx - 1; ix <= cx + 1; ix++) {
        if (ix < 0 || ix >= GRID) continue;
        const c = iz * GRID + ix;
        for (let k = start[c], e = start[c + 1]; k < e; k++) {
          const i = items[k];
          const deck = S.deck[i];
          if (deck && groundOnly) continue;
          const px = x - S.ax[i];
          const pz = z - S.az[i];
          let t = px * S.dx[i] + pz * S.dz[i];
          const L = S.len[i];
          t = t < 0 ? 0 : t > L ? L : t;
          const ex = px - S.dx[i] * t;
          const ez = pz - S.dz[i] * t;
          const d = Math.sqrt(ex * ex + ez * ez);
          const m = d - S.hw[i];
          if (deck && layered) {
            const h = S.ay[i] + ((S.by[i] - S.ay[i]) * t) / L;
            if (h > y + STEP_UP) continue;             // it is a roof from here
            if (m < 0.7 && h > topY) { topY = h; topI = i; topT = t; topD = d; }
            continue;
          }
          if (m < bestM) { bestM = m; best = i; bestT = t; bestD = d; }
        }
      }
    }
    const hit = this._hit;
    if (topI >= 0) {
      const g = best >= 0 && bestM < 0.7
        ? S.ay[best] + ((S.by[best] - S.ay[best]) * bestT) / S.len[best] : -Infinity;
      if (g < topY - 0.4 || best < 0 || bestM > 0.7) { best = topI; bestT = topT; bestD = topD; }
    }
    hit.i = best; hit.t = bestT; hit.d = bestD;
    return best >= 0;
  }

  /**
   * Nearest point on any carriageway within forty metres.
   * @param {number} [y] the asker's height, to tell a flyover from the road
   *   under it
   * @returns {{dist:number, y:number, halfWidth:number, walkOuter:number,
   *   edge:number, s:number, dx:number, dz:number, deck:boolean}|null}
   */
  nearestRoad(x, z, y) {
    if (!this._find(x, z, y, false)) return null;
    return this._read({});
  }

  _read(out) {
    const S = this.seg;
    const { i, t, d } = this._hit;
    out.dist = d;
    out.y = S.ay[i] + ((S.by[i] - S.ay[i]) * t) / S.len[i];
    out.halfWidth = S.hw[i];
    out.walkOuter = S.walk[i];
    out.edge = S.edge[i];
    out.s = S.s0[i] + t;
    out.dx = S.dx[i];
    out.dz = S.dz[i];
    out.deck = S.deck[i] === 1;
    return out;
  }

  /** True when the point sits on tarmac (used for surface grip and effects). */
  isOnRoad(x, z, y) {
    return this._find(x, z, y, false) && this._hit.d < this.seg.hw[this._hit.i];
  }

  /**
   * Calls `fn(segment index, distance, arc length along it)` for every piece
   * of road whose tarmac is within `reach` metres of a point.
   */
  eachNear(x, z, reach, fn) {
    const S = this.seg;
    const x0 = this._cell(x - reach - 11);
    const x1 = this._cell(x + reach + 11);
    const z0 = this._cell(z - reach - 11);
    const z1 = this._cell(z + reach + 11);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const c = cz * GRID + cx;
        for (let k = this._start[c], e = this._start[c + 1]; k < e; k++) {
          const i = this._items[k];
          const px = x - S.ax[i];
          const pz = z - S.az[i];
          let t = px * S.dx[i] + pz * S.dz[i];
          t = t < 0 ? 0 : t > S.len[i] ? S.len[i] : t;
          const ex = px - S.dx[i] * t;
          const ez = pz - S.dz[i] * t;
          const d2 = ex * ex + ez * ez;
          const r = reach + S.hw[i];
          if (d2 < r * r) fn(i, Math.sqrt(d2), t);
        }
      }
    }
  }

  /** Ids of every edge that comes within a box, each once. */
  edgesIn(x0, z0, x1, z1, out = []) {
    const mark = (this._mark ||= new Uint32Array(this.edges.length));
    const stamp = (this._stamp = (this._stamp || 0) + 1);
    for (let cz = this._cell(z0); cz <= this._cell(z1); cz++) {
      for (let cx = this._cell(x0); cx <= this._cell(x1); cx++) {
        const c = cz * GRID + cx;
        for (let k = this._start[c], e = this._start[c + 1]; k < e; k++) {
          const id = this.seg.edge[this._items[k]];
          if (mark[id] === stamp) continue;
          mark[id] = stamp;
          out.push(id);
        }
      }
    }
    return out;
  }

  // ---------------------------------------------------- traffic lights

  _placeTrafficLights() {
    const dirOf = (edge, node) => {
      const p = edge.path;
      if (edge.a === node) return Math.atan2(p[1].x - p[0].x, p[1].z - p[0].z);
      const n = p.length - 1;
      return Math.atan2(p[n - 1].x - p[n].x, p[n - 1].z - p[n].z);
    };

    // The map has a point for each signal, on the approach or on the junction.
    // Every proper junction near one is signalled; the ones that belong to
    // the same crossroads share a clock.
    const grid = new Map();
    for (const n of this.nodes) {
      if (n.degree < 3) continue;
      const k = Math.floor(n.x / 60) * 4096 + Math.floor(n.z / 60);
      let a = grid.get(k);
      if (!a) grid.set(k, (a = []));
      a.push(n);
    }
    for (const s of POINTS.signals) {
      let best = null;
      let bestD = 34;
      for (let ix = -1; ix <= 1; ix++) {
        for (let iz = -1; iz <= 1; iz++) {
          const a = grid.get((Math.floor(s.x / 60) + ix) * 4096 + Math.floor(s.z / 60) + iz);
          if (!a) continue;
          for (const n of a) {
            const d = Math.hypot(n.x - s.x, n.z - s.z);
            if (d < bestD && n.edges.some((id) => this.edges[id].major)) { bestD = d; best = n; }
          }
        }
      }
      if (!best || best.light) continue;
      const conn = best.edges.map((id) => this.edges[id]);
      const mate = this.lights.find((l) => Math.hypot(l.x - best.x, l.z - best.z) < 55);
      const base = mate ? mate.baseAngle : dirOf(conn[0], best.id);
      const groups = [[], []];
      for (const e of conn) {
        const a = Math.abs(wrapAngle(dirOf(e, best.id) - base));
        groups[Math.abs(a - Math.PI / 2) < Math.PI / 4 ? 1 : 0].push(e.id);
      }
      if (!mate && (!groups[0].length || !groups[1].length)) continue;
      best.light = {
        node: best.id, x: best.x, z: best.z, y: best.y, groups,
        baseAngle: base,
        offset: mate ? mate.offset : (((best.x * 0.013 + best.z * 0.019) % 1) + 1) % 1,
        state: GO_A
      };
      this.lights.push(best.light);
    }
  }

  /** Advance every signal. Cycle: 14 s green, 2.6 s yellow, then swap. */
  updateLights(clockSeconds) {
    const GREEN = 14;
    const HALFWAY = GREEN + 2.6;
    const FULL = HALFWAY * 2;
    for (const l of this.lights) {
      const t = (clockSeconds + l.offset * FULL) % FULL;
      l.state = t < GREEN ? GO_A : t < HALFWAY ? END_A : t < HALFWAY + GREEN ? GO_B : END_B;
    }
  }

  /** Signal colour an approaching vehicle on `edgeId` sees at `nodeId`. */
  lightFor(nodeId, edgeId) {
    const l = this.nodes[nodeId]?.light;
    if (!l) return 'green';
    if (l.groups[0].includes(edgeId)) return l.state[0];
    if (l.groups[1].includes(edgeId)) return l.state[1];
    return 'green';
  }

  // ------------------------------------------------------------ helpers

  /** Interpolated world position `s` metres along an edge, in the given direction. */
  pointAlong(edge, s, forward = true, out = { x: 0, y: 0, z: 0, dx: 0, dz: 0 }) {
    const dist = forward ? s : edge.length - s;
    const cum = edge.cum;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= dist) lo = mid; else hi = mid;
    }
    const span = Math.max(1e-4, cum[hi] - cum[lo]);
    const t = (dist - cum[lo]) / span;
    const a = edge.path[lo];
    const b = edge.path[hi];
    out.x = lerp(a.x, b.x, t);
    out.y = lerp(a.y, b.y, t);
    out.z = lerp(a.z, b.z, t);
    const dx = (b.x - a.x) / span;
    const dz = (b.z - a.z) / span;
    out.dx = forward ? dx : -dx;
    out.dz = forward ? dz : -dz;
    return out;
  }

  drivableEdges() {
    if (!this._drivable) this._drivable = this.edges.filter((e) => e.length > 26);
    return this._drivable;
  }

  /**
   * Which edges belong to the road network proper.
   *
   * A few streets on the map join nothing — a stub inside a barracks, a road
   * cut off by the edge of the data. Being put down on one strands you, so
   * anything that *chooses* a piece of road for the player asks this first.
   *
   * @returns {Uint8Array} 1 for every edge on the big piece
   */
  mainEdges() {
    if (this._mainEdges) return this._mainEdges;
    const n = this.nodes.length;
    const comp = new Int32Array(n).fill(-1);
    let winner = -1;
    let winnerSize = 0;
    for (let i = 0; i < n; i++) {
      if (comp[i] !== -1) continue;
      let size = 0;
      const stack = [i];
      comp[i] = i;
      while (stack.length) {
        const c = stack.pop();
        size++;
        for (const eid of this.nodes[c].edges) {
          const e = this.edges[eid];
          const other = e.a === c ? e.b : e.a;
          if (comp[other] === -1) { comp[other] = i; stack.push(other); }
        }
      }
      if (size > winnerSize) { winnerSize = size; winner = i; }
    }
    const ok = new Uint8Array(this.edges.length);
    for (let i = 0; i < this.edges.length; i++) ok[i] = comp[this.edges[i].a] === winner ? 1 : 0;
    this._mainEdges = ok;
    return ok;
  }

  /** True when this edge is part of the connected road network. */
  isMainEdge(edgeId) {
    return this.mainEdges()[edgeId] === 1;
  }

  /**
   * Nearest point on the connected road network, however far away it is.
   *
   * `nearestRoad` answers "nothing here" in the middle of a park, and will
   * happily return a stub that goes nowhere. This widens its search until it
   * finds a real street. For placing things, never in a frame.
   *
   * @param {function(number,number):boolean} [blocked] veto a candidate spot,
   *   e.g. because a building stands on it; the search then walks along the
   *   same road looking for a way past before trying the next road.
   * @param {function(object):boolean} [accept] which edges are welcome
   */
  snapToDrivable(x, z, blocked = null, accept = null) {
    const ok = this.mainEdges();
    for (const reach of [90, 260, 800, 2600, 12000]) {
      const cand = [];
      for (const id of this.edgesIn(x - reach, z - reach, x + reach, z + reach)) {
        if (!ok[id]) continue;
        const e = this.edges[id];
        if (accept && !accept(e)) continue;
        let bestS = 0;
        let bestD2 = Infinity;
        for (let i = e.seg0, n = e.seg0 + e.path.length - 1; i < n; i++) {
          const S = this.seg;
          const px = x - S.ax[i];
          const pz = z - S.az[i];
          let t = px * S.dx[i] + pz * S.dz[i];
          t = t < 0 ? 0 : t > S.len[i] ? S.len[i] : t;
          const d2 = (px - S.dx[i] * t) ** 2 + (pz - S.dz[i] * t) ** 2;
          if (d2 < bestD2) { bestD2 = d2; bestS = S.s0[i] + t; }
        }
        if (bestD2 < reach * reach) cand.push({ edge: id, s: bestS, d2: bestD2 });
      }
      if (!cand.length) continue;
      cand.sort((a, b) => a.d2 - b.d2);

      const OFFSETS = blocked ? [0, 12, -12, 24, -24, 40, -40, 60, -60] : [0];
      for (const c of cand.slice(0, blocked ? 14 : 1)) {
        const e = this.edges[c.edge];
        const inset = Math.min(5, e.length * 0.4);
        for (const off of OFFSETS) {
          const s = clamp(c.s + off, inset, e.length - inset);
          const at = this.pointAlong(e, s, true);
          if (blocked && blocked(at.x, at.z)) continue;
          return {
            edge: c.edge, s,
            x: at.x, y: at.y, z: at.z, dx: at.dx, dz: at.dz,
            width: e.width, name: e.name || '', oneway: e.oneway,
            moved: Math.hypot(at.x - x, at.z - z)
          };
        }
      }
    }
    return null;
  }
}

const GO_A = ['green', 'red'];
const END_A = ['yellow', 'red'];
const GO_B = ['red', 'green'];
const END_B = ['red', 'yellow'];
