import { clamp } from '../util/math.js';

/**
 * A race course: one unbroken line down real streets.
 *
 * Asking for the fastest way between a handful of places gives a line that
 * may arrive at one of them, turn round in the road and go back. A race may
 * not, so the search here walks from street to street rather than junction
 * to junction, remembers which way it came in, and treats a U-turn as
 * something that costs a kilometre. It also likes wide roads: six cars have
 * to fit.
 */

const LIKING = { highway: 1.25, link: 0.95, avenue: 1.15, main: 1, street: 0.62, lane: 0.3 };

/** Cheapest chain of streets from one directed street to any of a set. */
function search(net, startEdge, startFwd, goal, only) {
  const N = net.edges.length * 2;
  const dist = new Float64Array(N).fill(Infinity);
  const from = new Int32Array(N).fill(-1);
  const heap = [];
  const push = (d, k) => {
    heap.push([d, k]);
    let i = heap.length - 1;
    while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        let m = i;
        const l = i * 2 + 1;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (l + 1 < heap.length && heap[l + 1][0] < heap[m][0]) m = l + 1;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const s0 = startEdge * 2 + (startFwd ? 0 : 1);
  dist[s0] = 0;
  push(0, s0);
  while (heap.length) {
    const [d, k] = pop();
    if (d > dist[k]) continue;
    const e = net.edges[k >> 1];
    const fwd = !(k & 1);
    if (d > 0 && goal(e)) {
      const out = [];
      for (let at = k; at !== -1; at = from[at]) out.push({ e: net.edges[at >> 1], fwd: !(at & 1) });
      return out.reverse();
    }
    const node = fwd ? e.b : e.a;
    const p = e.path;
    const a = fwd ? p[p.length - 2] : p[1];
    const b = fwd ? p[p.length - 1] : p[0];
    const hx = b.x - a.x;
    const hz = b.z - a.z;
    const hl = Math.hypot(hx, hz) || 1;
    for (const id of net.nodes[node].edges) {
      const n = net.edges[id];
      const nf = n.a === node;
      if (n.oneway && !nf) continue;
      if (n.tunnel || (only && !only(n))) continue;
      const q = n.path;
      const c = nf ? q[0] : q[q.length - 1];
      const f = nf ? q[1] : q[q.length - 2];
      const nl = Math.hypot(f.x - c.x, f.z - c.z) || 1;
      const cosT = (hx * (f.x - c.x) + hz * (f.z - c.z)) / (hl * nl);
      const turn = cosT < -0.7 ? 1200 : (1 - cosT) * 28;
      const nk = id * 2 + (nf ? 0 : 1);
      const nd = d + n.length / ((n.speed || 10) / 10) / (LIKING[n.type] || 0.6) + turn + (id === e.id ? 5000 : 0);
      if (nd < dist[nk]) { dist[nk] = nd; from[nk] = k; push(nd, nk); }
    }
  }
  return null;
}

/**
 * @param {Array<{x,z}>} via places to pass, in order
 * @param {{heading?:number, trim?:number}} [o]
 * @returns {{line:Array, length:number, at:function}|null} `line` points
 *   carry x, y, z, how far along they are (s), half the road's width (hw),
 *   the street's name and how fast a good driver takes the spot (v)
 */
export function buildCourse(net, via, o = {}) {
  const wide = (e) => e.width > 5.6 && e.type !== 'lane';
  const spots = via.map((p) => net.snapToDrivable(p.x, p.z, null, wide));
  if (spots.some((s) => !s)) return null;
  // on a dual carriageway either side will do: the race takes the one that
  // runs its way
  const twins = spots.map((at) => {
    const name = net.edges[at.edge].name;
    const set = new Set([at.edge]);
    if (name) for (const id of net.edgesIn(at.x - 34, at.z - 34, at.x + 34, at.z + 34)) if (net.edges[id].name === name && wide(net.edges[id])) set.add(id);
    return set;
  });
  let best = null;
  const starts = [];
  for (const id of twins[0]) for (const fwd of net.edges[id].oneway ? [true] : [true, false]) starts.push([net.edges[id], fwd]);
  for (const [first, fwd] of starts.slice(0, 6)) {
    let chain = [{ e: first, fwd }];
    let ok = true;
    for (let i = 1; i < spots.length && ok; i++) {
      const last = chain[chain.length - 1];
      const leg = search(net, last.e.id, last.fwd, (e) => twins[i].has(e.id));
      if (!leg) ok = false; else chain = chain.concat(leg.slice(1));
    }
    if (!ok) continue;
    const cost = chain.reduce((s, c) => s + c.e.length, 0);
    if (!best || cost < best.cost) best = { cost, chain };
  }
  if (!best) return null;

  // ---- one polyline, cut to where the race really starts and ends
  const raw = [];
  for (const { e, fwd } of best.chain) {
    const p = fwd ? e.path : e.path.slice().reverse();
    for (let i = raw.length ? 1 : 0; i < p.length; i++) raw.push({ x: p[i].x, y: p[i].y, z: p[i].z, hw: e.width / 2, name: e.name, deck: e.bridge, oneway: e.oneway });
  }
  const f = best.chain[0];
  const l = best.chain[best.chain.length - 1];
  const down = (c, p) => {
    let bd = Infinity;
    let bs = 0;
    for (let q = 0; q <= 1; q += 0.05) {
      const a = net.pointAlong(c.e, q * c.e.length, c.fwd);
      const d = (a.x - p.x) ** 2 + (a.z - p.z) ** 2;
      if (d < bd) { bd = d; bs = q * c.e.length; }
    }
    return bs;
  };
  const skip = down(f, via[0]);
  const spare = l.e.length - down(l, via[via.length - 1]);
  return finish(raw, Math.min(skip, f.e.length - 4), Math.min(spare, l.e.length - 4));
}

/** Even steps, soft corners, and how fast each metre can be taken. */
function finish(raw, skip, spare) {
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].z - raw[i - 1].z));
  const total = cum[cum.length - 1];
  const STEP = 4;
  let line = [];
  for (let s = skip, i = 1; s <= total - spare; s += STEP) {
    while (i < raw.length - 1 && cum[i] < s) i++;
    const a = raw[i - 1];
    const b = raw[i];
    const t = clamp((s - cum[i - 1]) / Math.max(0.01, cum[i] - cum[i - 1]), 0, 1);
    line.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, hw: b.hw, name: b.name });
  }
  if (line.length < 20) return null;
  // junction to junction the raw line has corners no car could drive
  for (let pass = 0; pass < 3; pass++) {
    const old = line;
    line = old.map((p, i) => {
      const a = old[Math.max(0, i - 1)];
      const b = old[Math.min(old.length - 1, i + 1)];
      return { ...p, x: (a.x + p.x * 2 + b.x) / 4, z: (a.z + p.z * 2 + b.z) / 4, y: (a.y + p.y * 2 + b.y) / 4 };
    });
  }
  let s = 0;
  line.forEach((p, i) => { if (i) s += Math.hypot(p.x - line[i - 1].x, p.z - line[i - 1].z); p.s = s; });
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 3)];
    const b = line[i];
    const c = line[Math.min(line.length - 1, i + 3)];
    const u = Math.atan2(b.x - a.x, b.z - a.z);
    const v = Math.atan2(c.x - b.x, c.z - b.z);
    let d = v - u;
    if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
    const len = Math.max(1, (c.s - a.s) / 2);
    const curve = Math.abs(d) / len;
    b.bend = d / len;
    b.v = Math.min(95, Math.sqrt(9.81 / Math.max(curve, 0.0008)));     // at one g
    const h = Math.max(0.5, Math.hypot(c.x - a.x, c.z - a.z));
    b.dx = (c.x - a.x) / h;
    b.dz = (c.z - a.z) / h;
  }
  return {
    line,
    length: s,
    /** The point a distance along, and which way the road runs there. */
    at(d, out = {}) {
      const i = clamp(Math.floor((d / s) * (line.length - 1)), 0, line.length - 2);
      let k = i;
      while (k > 0 && line[k].s > d) k--;
      while (k < line.length - 2 && line[k + 1].s < d) k++;
      const a = line[k];
      const b = line[k + 1];
      const t = clamp((d - a.s) / Math.max(0.01, b.s - a.s), 0, 1);
      out.x = a.x + (b.x - a.x) * t; out.y = a.y + (b.y - a.y) * t; out.z = a.z + (b.z - a.z) * t;
      out.dx = a.dx; out.dz = a.dz; out.hw = a.hw; out.v = a.v; out.name = a.name; out.i = k; out.bend = a.bend;
      return out;
    },
    /** How far along the course a car is, looking only near where it was. */
    progress(x, z, was) {
      let bd = Infinity;
      let bs = was;
      const step = s / (line.length - 1);
      const c = Math.round(was / step);
      for (let i = Math.max(0, c - 14); i <= Math.min(line.length - 1, c + 34); i++) {
        const d = (line[i].x - x) ** 2 + (line[i].z - z) ** 2;
        if (d < bd) { bd = d; bs = line[i].s; }
      }
      return { s: bs, off: Math.sqrt(bd) };
    }
  };
}
