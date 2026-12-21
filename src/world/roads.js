import * as THREE from 'three';
import { asphaltTexture, sidewalkTexture } from '../textures.js';
import { POINTS } from './cityData.js';
import { baseHeight } from './heightfield.js';
import { KERB } from './ground.js';
import { Mesher } from './mesher.js';

/**
 * Lays the streets of one square of the city.
 *
 * Nothing here is a special case for a junction. Tarmac simply runs all the
 * way to the junction from every side and overlaps there; pavements, kerbs
 * and paint are drawn along each street and stop wherever they would land on
 * somebody else's carriageway. On a real street plan — five-way corners,
 * slip roads, dual carriageways with crossings between them — that is the
 * only rule that always gives the right answer.
 */

const SHOULDER = 1.0;          // tarmac past the edge line where there is no kerb
const RANK = { highway: 5, avenue: 4, main: 3, link: 2, street: 1, lane: 0 };

const tar = new Mesher();
const stone = new Mesher();
const paint = new Mesher();

export class RoadBuilder {
  constructor(network) {
    this.net = network;
    this.materials = this._materials();
    this._ends = new Map();
    this._zebras = this._fileCrossings();
  }

  _materials() {
    const asphalt = new THREE.MeshStandardMaterial({
      map: asphaltTexture(), roughness: 0.88, metalness: 0, vertexColors: true
    });
    asphalt.onBeforeCompile = (sh) => {
      // the same tile at a second scale, so the repeat never shows
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
vec4 tarA = texture2D(map, vMapUv);
vec4 tarB = texture2D(map, vMapUv.yx * 0.137);
diffuseColor.rgb *= tarA.rgb * (0.75 + tarB.g * 2.1);`);
    };
    asphalt.customProgramCacheKey = () => 'tarmac';
    return {
      asphalt,
      stone: new THREE.MeshStandardMaterial({ map: sidewalkTexture(), roughness: 0.93, vertexColors: true }),
      paint: new THREE.MeshStandardMaterial({
        roughness: 0.6, vertexColors: true,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
      })
    };
  }

  /** Every mapped pedestrian crossing, as a place along an edge. */
  _fileCrossings() {
    const by = new Map();
    const put = (id, s) => {
      let a = by.get(id);
      if (!a) by.set(id, (a = []));
      if (a.every((q) => Math.abs(q - s) > 9)) a.push(s);
    };
    for (const p of POINTS.crossings) {
      const r = this.net.nearestRoad(p.x, p.z);
      if (r && r.dist < r.halfWidth + 1) put(r.edge, r.s);
    }
    // and one on every arm of a signalled junction that has none
    for (const l of this.net.lights) {
      const node = this.net.nodes[l.node];
      for (const id of node.edges) {
        const e = this.net.edges[id];
        const d = this._mouth(node, e) + 3.2;
        if (e.length < d + 6) continue;
        const s = e.a === node.id ? d : e.length - d;
        if (!(by.get(id) || []).some((q) => Math.abs(q - s) < 24)) put(id, s);
      }
    }
    return by;
  }

  /** How far from a junction's middle an arm's own tarmac begins. */
  _mouth(node, edge) {
    let r = 0;
    for (const id of node.edges) if (id !== edge.id) r = Math.max(r, this.net.edges[id].width * 0.5);
    return r;
  }

  /**
   * Which way an edge runs where it reaches a node. Two arms that carry on
   * into each other agree on a shared direction, so their kerbs meet.
   */
  _endDir(edge, atA) {
    const key = edge.id * 2 + (atA ? 0 : 1);
    let d = this._ends.get(key);
    if (d) return d;
    const net = this.net;
    const out = (e, nodeIsA) => {
      const p = e.path;
      const a = nodeIsA ? p[0] : p[p.length - 1];
      const b = nodeIsA ? p[1] : p[p.length - 2];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return [(b.x - a.x) / l, (b.z - a.z) / l];
    };
    const node = net.nodes[atA ? edge.a : edge.b];
    const me = out(edge, atA);
    const arms = [];
    for (const id of node.edges) {
      const e = net.edges[id];
      if (e.a === node.id) arms.push([id, out(e, true), true]);
      if (e.b === node.id && e.a !== e.b) arms.push([id, out(e, false), false]);
    }
    const mate = (dir, id) => {
      let best = null;
      let bestDot = -0.62;
      for (const a of arms) {
        if (a[0] === id) continue;
        const dot = a[1][0] * dir[0] + a[1][1] * dir[1];
        if (dot < bestDot) { bestDot = dot; best = a; }
      }
      return best;
    };
    let [x, z] = me;
    const m = mate(me, edge.id);
    if (m && mate(m[1], m[0])?.[0] === edge.id) {
      x -= m[1][0]; z -= m[1][1];
      const l = Math.hypot(x, z) || 1;
      x /= l; z /= l;
    }
    // directions are given along the edge, from a to b
    d = atA ? [x, z] : [-x, -z];
    this._ends.set(key, d);
    return d;
  }

  /** Direction of travel at every vertex of an edge's path. */
  _dirs(e) {
    const n = e.path.length;
    const out = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      let d;
      if (i === 0) d = this._endDir(e, true);
      else if (i === n - 1) d = this._endDir(e, false);
      else {
        const a = e.path[i - 1];
        const b = e.path[i + 1];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        d = [(b.x - a.x) / l, (b.z - a.z) / l];
      }
      out[i * 2] = d[0]; out[i * 2 + 1] = d[1];
    }
    return out;
  }

  /**
   * Everything in one square.
   * @returns {THREE.Group} with `userData.dispose`
   */
  *build(x0, z0, size) {
    const net = this.net;
    const x1 = x0 + size;
    const z1 = z0 + size;
    tar.reset(); stone.reset(); paint.reset();
    const inside = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1;
    const S = net.seg;

    let tick = 0;
    for (const id of net.edgesIn(x0, z0, x1, z1)) {
      const e = net.edges[id];
      const hw = e.width * 0.5;
      const rank = RANK[e.type];
      const dirs = this._dirs(e);
      const P = e.path;
      const n = P.length;

      // how much further out an offset line has to run at a vertex for the
      // strip between two vertices to keep its width through the bend
      const miter = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const p = P[i === n - 1 ? i - 1 : i];
        const q = P[i === n - 1 ? i : i + 1];
        const l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
        miter[i] = 1 / Math.max(0.6, (dirs[i * 2] * (q.x - p.x) + dirs[i * 2 + 1] * (q.z - p.z)) / l);
      }

      /** Point `off` metres to the right of the centre line, `s` along it. */
      const at = { x: 0, y: 0, z: 0, dx: 0, dz: 0, deck: 0 };
      let hint = 0;
      const place = (s, off) => {
        while (hint < n - 2 && e.cum[hint + 1] < s) hint++;
        while (hint > 0 && e.cum[hint] > s) hint--;
        const i = hint;
        const a = P[i];
        const b = P[i + 1];
        const t = Math.min(1, Math.max(0, (s - e.cum[i]) / Math.max(1e-4, e.cum[i + 1] - e.cum[i])));
        const u = 1 - t;
        const oa = off * miter[i];
        const ob = off * miter[i + 1];
        // straight between vertices, exactly as the tarmac's own edge is
        at.x = (a.x - dirs[i * 2 + 1] * oa) * u + (b.x - dirs[i * 2 + 3] * ob) * t;
        at.z = (a.z + dirs[i * 2] * oa) * u + (b.z + dirs[i * 2 + 2] * ob) * t;
        at.y = a.y * u + b.y * t;
        const dx = dirs[i * 2] * u + dirs[i * 2 + 2] * t;
        const dz = dirs[i * 2 + 1] * u + dirs[i * 2 + 3] * t;
        const l = Math.hypot(dx, dz) || 1;
        at.dx = dx / l; at.dz = dz / l;
        at.deck = e.deck ? e.deck[i] : 0;
        return at;
      };

      /** Is a spot on somebody else's tarmac, at this level? */
      let hit = false;
      let hx = 0; let hy = 0; let hdeck = 0; let slack = 0; let floor = -1;
      const probe = (i, d) => {
        if (hit || S.edge[i] === id || d > S.hw[i] - slack) return;
        if (S.deck[i] !== hdeck && Math.abs(S.ay[i] - hy) > 2.5) return;
        if (floor >= 0 && RANK[net.edges[S.edge[i]].type] < floor) return;
        hit = true;
      };
      const taken = (s, off, give, minRank) => {
        const p = place(s, off);
        hit = false; hx = p.x; hy = p.y; hdeck = p.deck; slack = give; floor = minRank;
        net.eachNear(hx, p.z, 0, probe);
        return hit;
      };

      /** Stretches of a line along the street that are free of other tarmac. */
      const runs = (off, give, minRank, from = 0, to = e.length) => {
        const out = [];
        const step = 2.5;
        const m = Math.max(1, Math.ceil((to - from) / step));
        let start = taken(from, off, give, minRank) ? -1 : from;
        let prev = from;
        // only the ends of a street, and the bits near other streets, matter:
        // in between, walk in longer strides
        for (let i = 1; i <= m; i++) {
          const s = from + ((to - from) * i) / m;
          const t = taken(s, off, give, minRank);
          if (t !== (start < 0)) {
            let a = prev;
            let b = s;
            for (let k = 0; k < 6; k++) {
              const c = (a + b) / 2;
              if (taken(c, off, give, minRank) === t) b = c; else a = c;
            }
            if (t) { if (a - start > 0.3) out.push([start, a]); start = -1; } else start = b;
          }
          prev = s;
        }
        if (start >= 0 && to - start > 0.3) out.push([start, to]);
        return out;
      };

      /**
       * A strip between two offsets, following the street. Each side has its
       * own idea of where it has to stop, so a corner is cut at its true angle.
       */
      const strip = (M, ra, rb, offA, offB, rise, riseB, uvk, flipDown) => {
        const pairs = ra.length === rb.length ? ra.map((r, i) => [r, rb[i]]) : (ra.length < rb.length ? ra : rb).map((r) => [r, r]);
        for (const [A, B] of pairs) {
          const lo = Math.max(A[0], B[0]) + 0.05;
          const hi = Math.min(A[1], B[1]) - 0.05;
          let pa = -1;
          let v = 0;
          while (v < n && e.cum[v] <= lo) v++;
          for (let k = 0; k < 2 || v < n; k++) {
            const mid = k > 0 && v < n && e.cum[v] < hi;
            const sa = k === 0 ? A[0] : mid ? e.cum[v] : A[1];
            const sb = k === 0 ? B[0] : mid ? e.cum[v] : B[1];
            if (k > 0) v = mid ? v + 1 : n;
            const p = place(sa, offA);
            const ax = p.x; const ay = p.y + rise; const az = p.z;
            const q = place(sb, offB);
            const own = inside(p.x, p.z);
            // a kerb faces the street, the lip behind the pavement away from it
            const face = Math.sign(offB || 1) * (riseB > rise ? -1 : 1);
            const nx = flipDown ? -q.dz * face : 0;
            const nz = flipDown ? q.dx * face : 0;
            const ny = flipDown ? 0.05 : 1;
            const va = M.vert(ax, ay, az, nx, ny, nz, uvk ? ax * uvk : 0, uvk ? az * uvk : 0);
            M.vert(q.x, q.y + riseB, q.z, nx, ny, nz, uvk ? q.x * uvk : 0, uvk ? q.z * uvk + (flipDown ? rise - riseB : 0) * uvk : 0);
            if (pa >= 0 && (own || prevOwn)) {
              // offsets grow to the right, so this is anticlockwise from above
              if (offB > offA || (offA === offB && offA > 0)) M.face(pa, pa + 1, va + 1, va);
              else M.face(pa + 1, pa, va, va + 1);
            }
            pa = va;
            prevOwn = own;
          }
        }
      };
      let prevOwn = false;

      // ---- tarmac --------------------------------------------------------
      const edgeOut = e.walk ? hw : hw + SHOULDER;
      const tone = e.type === 'highway' ? 0.92 : e.major ? 1 : 1.12 + ((id * 37) % 10) * 0.016;
      tar.colour(0xffffff, tone);
      let pa = -1;
      for (let i = 0; i < n; i++) {
        const p = P[i];
        const dx = dirs[i * 2];
        const dz = dirs[i * 2 + 1];
        const o = P[Math.max(0, i - 1)];
        const w = edgeOut * miter[i];
        const va = tar.vert(p.x + dz * w, p.y, p.z - dx * w, 0, 1, 0, (p.x + dz * w) / 7, (p.z - dx * w) / 7);
        tar.vert(p.x - dz * w, p.y, p.z + dx * w, 0, 1, 0, (p.x - dz * w) / 7, (p.z + dx * w) / 7);
        if (pa >= 0) {
          const mx = (p.x + o.x) / 2;
          const mz = (p.z + o.z) / 2;
          if (inside(mx, mz)) tar.face(pa, pa + 1, va + 1, va);
        }
        pa = va;
      }

      // ---- kerbs and pavements ------------------------------------------
      if (e.walk) {
        for (const sd of [-1, 1]) {
          const o0 = hw * sd;
          const o1 = (hw + 0.28) * sd;
          const o2 = (hw + 0.3 + e.walk) * sd;
          const r0 = runs(o0 + 0.02 * sd, 0, -1);
          if (!r0.length) continue;
          const r1 = runs(o1, 0, -1);
          const r2 = runs(o2, 0, -1);
          const whole = r1.length === r2.length && r1.every((r, i) => Math.abs(r[0] - r2[i][0]) < 9 && Math.abs(r[1] - r2[i][1]) < 9);
          stone.colour(0xd9d6cc);
          strip(stone, r0, r0, o0, o0 + 0.03 * sd, 0, KERB, 0.4, true);
          strip(stone, r0, r1, o0 + 0.03 * sd, o1, KERB, KERB, 0.05, false);
          stone.colour(e.major ? 0xffffff : 0xefece4);
          if (whole) {
            strip(stone, r1, r2, o1, o2, KERB, KERB, 0.25, false);
            // a lip on the outside, down to wherever the yards begin
            stone.colour(0xa9a498);
            strip(stone, r2, r2, o2, o2, KERB, -0.9, 0.25, true);
            continue;
          }
          // Another street runs close by, as on a dual carriageway: fill what
          // there is between them, however wide it happens to be here.
          for (const [a, b] of r1) {
            const m = Math.max(1, Math.ceil((b - a) / 2.5));
            let pv = -1;
            for (let i = 0; i <= m; i++) {
              const at0 = a + ((b - a) * i) / m;
              let lo = 0;
              let hi = e.walk;
              if (!taken(at0, o2, 0, -1)) lo = hi;
              else for (let k = 0; k < 6; k++) { const c = (lo + hi) / 2; if (taken(at0, o1 + c * sd, 0, -1)) hi = c; else lo = c; }
              const p = place(at0, o1);
              const own = inside(p.x, p.z);
              const v = stone.vert(p.x, p.y + KERB, p.z, 0, 1, 0, p.x * 0.25, p.z * 0.25);
              place(at0, o1 + lo * sd);
              stone.vert(at.x, at.y + KERB, at.z, 0, 1, 0, at.x * 0.25, at.z * 0.25);
              stone.vert(at.x, at.y - 0.9, at.z, -at.dz * sd, 0.05, at.dx * sd, at.x * 0.25, at.z * 0.25 + 0.26);
              if (pv >= 0 && (own || prevOwn)) {
                for (const q of [0, 1]) {
                  if (sd > 0) stone.face(pv + q, pv + q + 1, v + q + 1, v + q);
                  else stone.face(pv + q + 1, pv + q, v + q, v + q + 1);
                }
              }
              pv = v;
              prevOwn = own;
            }
          }
        }
      } else {
        for (const sd of [-1, 1]) {
          const o = (hw + SHOULDER) * sd;
          const r = runs(o, 0.4, -1);
          stone.colour(0x8d8676);
          strip(stone, r, r, o, o, 0, -1.1, 0.25, true);
        }
      }
      if (e.deck) this._deck(e, place, inside);

      // ---- paint ---------------------------------------------------------
      if (e.marks !== 'none') this._lines(e, rank, runs, strip, hw);
      const zebras = this._zebras.get(id);
      if (zebras) {
        paint.colour(0xf4f3ec);
        for (const s of zebras) {
          const m = place(s, 0);
          if (!inside(m.x, m.z)) continue;
          const bars = Math.max(3, Math.round((hw * 2 - 0.6) / 1.05));
          for (let b = 0; b < bars; b++) {
            const o = -hw + 0.3 + ((b + 0.5) * (hw * 2 - 0.6)) / bars;
            this._bar(place, s - 1.6, s + 1.6, o, 0.27);
          }
        }
      }
      if ((++tick & 3) === 0) yield;
    }

    // ---- corners and dead ends ------------------------------------------
    // Where a street carries straight on, its own ribbon fills the junction.
    // Where nothing does — a sharp corner, a dead end — a disc rounds it off.
    for (const id of net.edgesIn(x0, z0, x1, z1)) {
      const e = net.edges[id];
      for (const nid of e.a === e.b ? [e.a] : [e.a, e.b]) {
        const node = net.nodes[nid];
        if (node.edges[0] !== id || !inside(node.x, node.z) || this._through(node)) continue;
        let walk = 0;
        for (const q of node.edges) walk = Math.max(walk, net.edges[q].walk);
        const pl = this._plane(node);
        if (node.degree > 1) { tar.colour(0xffffff, 1.08); this._disc(tar, node, node.r, -0.012, 14, pl, 7); }
        stone.colour(0xe4e0d6);
        this._disc(stone, node, node.r + (walk ? walk + 0.32 : SHOULDER), -0.05, 14, pl, 4);
      }
    }
    yield;

    const group = new THREE.Group();
    group.name = 'yollar';
    group.matrixAutoUpdate = false;
    const add = (M, mat, name, cast) => {
      const geo = M.build();
      if (!geo) return;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      mesh.receiveShadow = true;
      mesh.castShadow = cast;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    };
    add(tar, this.materials.asphalt, 'asfalt', false);
    add(stone, this.materials.stone, 'kaldirim', this._cast === true);
    add(paint, this.materials.paint, 'cizgi', false);
    this._cast = false;
    return group;
  }

  /** Does the widest street at a junction carry straight on through it? */
  _through(node) {
    const net = this.net;
    for (const id of node.edges) {
      const e = net.edges[id];
      if (e.width * 0.5 < node.r - 0.05) continue;
      const mine = e.a === node.id ? this._endDir(e, true) : this._endDir(e, false).map((v) => -v);
      for (const id2 of node.edges) {
        const f = net.edges[id2];
        if (id2 === id || f.width * 0.5 < node.r - 0.6) continue;
        const o = f.a === node.id ? this._endDir(f, true) : this._endDir(f, false).map((v) => -v);
        if (mine[0] * o[0] + mine[1] * o[1] < -0.995) return true;
      }
    }
    return false;
  }

  /** The slope of the ground at a junction, from the streets that leave it. */
  _plane(node) {
    let a = 0.05; let b = 0; let c = 0.05; let p = 0; let q = 0;
    for (const id of node.edges) {
      const e = this.net.edges[id];
      for (const end of [0, 1]) {
        if ((end ? e.b : e.a) !== node.id) continue;
        const P = e.path;
        const far = P[end ? Math.max(0, P.length - 3) : Math.min(P.length - 1, 2)];
        const dx = far.x - node.x;
        const dz = far.z - node.z;
        const l = Math.hypot(dx, dz) || 1;
        const g = (far.y - node.y) / l;
        a += (dx * dx) / (l * l); b += (dx * dz) / (l * l); c += (dz * dz) / (l * l);
        p += (dx / l) * g; q += (dz / l) * g;
      }
    }
    const det = a * c - b * b;
    return [(p * c - q * b) / det, (q * a - p * b) / det];
  }

  _disc(M, node, r, dy, seg, [gx, gz], tile) {
    const { x, y, z } = node;
    const m = M.vert(x, y + dy, z, 0, 1, 0, x / tile, z / tile);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const dx = Math.cos(a) * r;
      const dz = Math.sin(a) * r;
      M.vert(x + dx, y + dy + dx * gx + dz * gz, z + dz, 0, 1, 0, (x + dx) / tile, (z + dz) / tile);
    }
    for (let i = 0; i < seg; i++) M.tri(m, m + i + 2, m + i + 1);
  }

  /** One painted bar lying along the street. */
  _bar(place, s0, s1, off, half) {
    const Y = 0.012;
    const p = place(s0, off - half); const ax = p.x; const ay = p.y; const az = p.z;
    const q = place(s0, off + half); const bx = q.x; const by = q.y; const bz = q.z;
    const r = place(s1, off + half); const cx = r.x; const cy = r.y; const cz = r.z;
    const d = place(s1, off - half);
    const a = paint.vert(ax, ay + Y, az, 0, 1, 0, 0, 0);
    paint.vert(bx, by + Y, bz, 0, 1, 0, 0, 0);
    paint.vert(cx, cy + Y, cz, 0, 1, 0, 0, 0);
    paint.vert(d.x, d.y + Y, d.z, 0, 1, 0, 0, 0);
    paint.face(a, a + 1, a + 2, a + 3);
  }

  _lines(e, rank, runs, strip, hw) {
    const Y = 0.012;
    const solid = (off, w = 0.07) => {
      const r = runs(off, 0.3, rank);
      strip(paint, r, r, off - w, off + w, Y, Y, 0, false);
    };
    const dashed = (off, len, gap) => {
      for (const [a, b] of runs(off, 0.3, rank)) {
        const n = Math.floor((b - a + gap) / (len + gap));
        const pad = (b - a - n * (len + gap) + gap) / 2;
        for (let i = 0; i < n; i++) {
          const s = a + pad + i * (len + gap);
          const r = [[s, s + len]];
          strip(paint, r, r, off - 0.065, off + 0.065, Y, Y, 0, false);
        }
      }
    };
    paint.colour(0xf0efe8);
    const fast = e.type === 'highway';
    if (e.oneway) {
      const lanes = Math.max(1, Math.min(5, Math.round((hw * 2) / (fast ? 3.6 : 3.3))));
      for (let i = 1; i < lanes; i++) dashed(-hw + (hw * 2 * i) / lanes, fast ? 6 : 3, fast ? 9 : 5);
    } else {
      const lanes = Math.floor(hw / 3.1);
      if (lanes >= 2) {
        solid(-0.11, 0.055);
        solid(0.11, 0.055);
        for (let i = 1; i < lanes; i++) { dashed((hw * i) / lanes, 3, 5); dashed((-hw * i) / lanes, 3, 5); }
      } else if (hw > 2.9) dashed(0, 3, 5);
    }
    if (fast || e.type === 'link') { solid(-hw + 0.25); solid(hw - 0.25); }
    else if (e.type === 'avenue' && hw > 4.5) { solid(-hw + 0.32, 0.05); solid(hw - 0.32, 0.05); }
  }

  /** Slab, underside, parapets and piers where a street is in the air. */
  _deck(e, place, inside) {
    const outer = e.width * 0.5 + (e.walk ? 0.3 + e.walk : SHOULDER);
    const M = stone;
    const P = e.path;
    this._cast = true;
    for (let i = 0; i < P.length - 1; i++) {
      if (!e.deck[i]) continue;
      if (!inside((P[i].x + P[i + 1].x) / 2, (P[i].z + P[i + 1].z) / 2)) continue;
      const s0 = e.cum[i] + 1e-3;
      const s1 = e.cum[i + 1] - 1e-3;
      const c = [];
      for (const s of [s0, s1]) for (const o of [-outer, outer]) { const p = place(s, o); c.push([p.x, p.y, p.z, p.dx, p.dz]); }
      const T = 1.15;                               // slab depth
      const H = 1.0;                                // parapet
      const [a, b, d, g] = c;                       // left0 right0 left1 right1
      M.colour(0xb6b2a8);
      M.quad(a[0], a[1] - T, a[2], b[0], b[1] - T, b[2], g[0], g[1] - T, g[2], d[0], d[1] - T, d[2], 0, 0, 2, 2);
      for (const [p, q, sd] of [[a, d, -1], [b, g, 1]]) {
        const ix = p[4] * 0.24 * sd; const iz = -p[3] * 0.24 * sd;   // inwards
        M.colour(0xc4c0b5);
        const out = sd < 0 ? [p, q] : [q, p];
        M.quad(out[0][0], out[0][1] - T, out[0][2], out[1][0], out[1][1] - T, out[1][2],
          out[1][0], out[1][1] + H, out[1][2], out[0][0], out[0][1] + H, out[0][2], 0, 0, 3, 0.6);
        const inn = sd < 0 ? [q, p] : [p, q];
        M.quad(inn[0][0] + ix, inn[0][1], inn[0][2] + iz, inn[1][0] + ix, inn[1][1], inn[1][2] + iz,
          inn[1][0] + ix, inn[1][1] + H, inn[1][2] + iz, inn[0][0] + ix, inn[0][1] + H, inn[0][2] + iz, 0, 0, 3, 0.3);
        M.colour(0xd2cec3);
        M.quad(out[0][0], out[0][1] + H, out[0][2], out[1][0], out[1][1] + H, out[1][2],
          out[1][0] + ix, out[1][1] + H, out[1][2] + iz, out[0][0] + ix, out[0][1] + H, out[0][2] + iz, 0, 0, 3, 0.1);
      }
    }
    // piers, wherever they would not stand on the road below
    M.colour(0xaaa69b);
    for (let s = 11; s < e.length - 6; s += 23) {
      const p = place(s, 0);
      if (!p.deck || !inside(p.x, p.z)) continue;
      const { x, y, z, dx, dz } = p;
      const g = baseHeight(x, z);
      if (y - g < 4.2) continue;
      if (this.net._find(x, z, undefined, true) && this.net._hit.d < this.net.seg.hw[this.net._hit.i] + 1.6) continue;
      M.box(x, z, Math.atan2(dx, dz), -outer * 0.5, outer * 0.5, g - 1.5, y - 1.1, -0.6, 0.6, 'fblr');
    }
  }

  dispose(group) {
    group.removeFromParent();
    for (const m of group.children) m.geometry.dispose();
  }
}
