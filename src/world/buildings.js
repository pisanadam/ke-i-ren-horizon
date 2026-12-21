import * as THREE from 'three';
import { BLD, KIND } from './cityData.js';
import { buildingsIn } from './ground.js';
import { Mesher, linear } from './mesher.js';
import { TileLayer } from './stream.js';
import { SKIN, SKINS, TINTS, ROOFS, BAY, FLOOR, SHOP_H, cityMaterial, skinTexture } from './facades.js';
import { QUALITY } from '../quality.js';

/** Far squares hold plain blocks, near ones the same blocks up close. */
export const FAR = 400;
export const NEAR = 200;

/** How tall the knockable band at the foot of a wall is, and how wide a cell. */
const BAND_H = 4.4;
const CELL_W = 2.2;
const BALC_D = 1.2;

const M = new Mesher(true);

/** Small repeatable random numbers from a building's own index. */
const hash = (i, k) => {
  let h = Math.imul(i + 1, 374761393) ^ Math.imul(k + 11, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const pick = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))];

/** Each face of a footprint: where it starts, and which way it runs and looks. */
const FACES = [
  (w, d) => [-w, d, 1, 0, 0, 1, w * 2],
  (w, d) => [w, -d, -1, 0, 0, -1, w * 2],
  (w, d) => [w, d, 0, -1, 1, 0, d * 2],
  (w, d) => [-w, -d, 0, 1, -1, 0, d * 2]
];

/**
 * Every building in the district, on its real footprint.
 *
 * The map says where a building stands, how it is turned, what it is and —
 * for some — how many floors it has. The rest is made up here, always the
 * same way for the same building: which skin it wears, its colour, its roof,
 * its balconies. Two layers draw them: 400 m squares of plain blocks out to
 * the view distance, and 200 m squares round the car where walls are cut into
 * cells that can be knocked out, balconies hang and roofs have their clutter.
 */
export class Buildings {
  constructor(network, ground, colliders, breakables, streamer) {
    this.net = network;
    this.ground = ground;
    this.colliders = colliders;
    this.breakables = breakables;
    this.masonry = null;
    this.group = new THREE.Group();
    this.group.name = 'buildings';
    this.group.matrixAutoUpdate = false;
    this.material = cityMaterial();
    /** For squares with a building that has been driven into: walls have backs. */
    this.opened = cityMaterial();
    this.opened.side = THREE.DoubleSide;
    this.count = BLD.n;

    this.far = streamer.add(new TileLayer({
      name: 'uzak-bina', size: FAR, radius: QUALITY.buildFar, weight: 0.55,
      build: (x, z, s) => this._farTile(x, z, s),
      dispose: (t) => this._drop(t)
    }));
    this.near = streamer.add(new TileLayer({
      name: 'yakin-bina', size: NEAR, radius: QUALITY.buildNear, weight: 0.5,
      build: (x, z, s) => this._nearTile(x, z, s),
      dispose: (t) => this._drop(t)
    }));

    /** For the brick layer: each skin alone, made the first time it is hit. */
    this.bricks = {};
    SKINS.forEach((s, i) => {
      Object.defineProperty(this.bricks, s.key, {
        get: () => {
          const map = skinTexture(i);
          const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
          Object.defineProperty(this.bricks, s.key, { value: mat });
          return mat;
        },
        configurable: true,
        enumerable: true
      });
    });
  }

  // ----------------------------------------------------------------- rules

  /** Is a point under some other building? Returns its index, or −1. */
  _under(x, z, not) {
    let hit = -1;
    buildingsIn(x - 45, z - 45, x + 45, z + 45, (j) => {
      if (hit >= 0 || j === not) return;
      const dx = x - BLD.x[j];
      const dz = z - BLD.z[j];
      const c = Math.cos(BLD.rot[j]);
      const s = Math.sin(BLD.rot[j]);
      if (Math.abs(dx * c - dz * s) < BLD.hw[j] && Math.abs(dx * s + dz * c) < BLD.hd[j]) hit = j;
    });
    return hit;
  }

  /** Everything the map does not say about building `i`. */
  spec(i) {
    const kind = BLD.kind[i];
    // the pieces of an L-shaped block follow its first piece in every choice
    let id = i;
    while (id > 0 && !BLD.first[id]) id--;
    const r = (k) => hash(id, k);
    const hw = BLD.hw[i];
    const hd = BLD.hd[i];
    const c = Math.cos(BLD.rot[i]);
    const s = Math.sin(BLD.rot[i]);
    const x = BLD.x[i];
    const z = BLD.z[i];
    const wx = (lx, lz) => x + lx * c + lz * s;
    const wz = (lx, lz) => z - lx * s + lz * c;
    const g = this.ground;

    let floors = Math.max(1, BLD.floors[i]);
    const face = BLD.face[i];
    const shops = !!BLD.shops[i] && (kind === KIND.apartman || kind === KIND.ticari);

    let skin = SKIN.pvc;
    if (kind === KIND.apartman || kind === KIND.ticari) {
      const t = r(1);
      if (floors <= 2) skin = t < 0.45 ? SKIN.eski : SKIN.pvc;
      else if (floors < 7) skin = t < 0.32 ? SKIN.pvc : t < 0.6 ? SKIN.camli : t < 0.78 ? SKIN.bantli : t < 0.9 ? SKIN.fransiz : SKIN.eski;
      else skin = t < 0.34 ? SKIN.modern : t < 0.56 ? SKIN.camli : t < 0.8 ? SKIN.bantli : SKIN.pvc;
      if (kind === KIND.ticari && (floors <= 3 || hw * hd > 500)) skin = r(2) < 0.6 ? SKIN.ofis : SKIN.bantli;
    } else if (kind === KIND.ev) skin = r(1) < 0.6 ? SKIN.eski : SKIN.pvc;
    else if (kind === KIND.okul || kind === KIND.kamu) skin = SKIN.kamu;
    else if (kind === KIND.hastane) skin = r(1) < 0.5 ? SKIN.kamu : SKIN.bantli;
    else if (kind === KIND.cami) skin = SKIN.tas;
    else if (kind === KIND.sanayi) skin = SKIN.sanayi;
    else if (kind === KIND.kulube) skin = SKIN.sagir;

    // ground along the four corners, in the order the faces run
    const cg = [
      g.landHeight(wx(-hw, hd), wz(-hw, hd)), g.landHeight(wx(hw, hd), wz(hw, hd)),
      g.landHeight(wx(hw, -hd), wz(hw, -hd)), g.landHeight(wx(-hw, -hd), wz(-hw, -hd))
    ];
    const ends = [[cg[0], cg[1]], [cg[2], cg[3]], [cg[1], cg[2]], [cg[3], cg[0]]];
    const lo = Math.min(...cg);
    const hi = Math.max(...cg);
    // the way in is on the street, and that is where the floors count from
    const front = Math.max(ends[face][0], ends[face][1]);
    const floorY = Math.min(shops ? front : hi, lo + 4.6) + (shops ? 0.02 : 0.15);

    let body = floors - (shops ? 1 : 0);
    if (kind === KIND.cami) body = Math.max(2, floors);
    if (kind === KIND.sanayi) body = Math.max(2, floors);
    if (shops) body = Math.max(1, body);
    const bodyY = floorY + (shops ? SHOP_H : 0);
    const top = bodyY + body * FLOOR + (kind === KIND.kulube ? 0 : 0.15);

    const white = kind === KIND.okul || kind === KIND.kamu || kind === KIND.hastane || kind === KIND.cami;
    const tint = white ? pick([0xf0ede4, 0xe9e2d0, 0xdfe3e2, 0xe6d6bd], r(3))
      : kind === KIND.sanayi ? pick([0xb9c2c6, 0xa9b3a0, 0xc9c3b2, 0x9fb0bd], r(3))
        : pick(TINTS, r(3));

    const small = Math.min(hw, hd);
    const pitched = kind === KIND.cami ? false
      : kind === KIND.sanayi || kind === KIND.ticari || kind === KIND.hastane ? false
        : kind === KIND.okul || kind === KIND.kamu ? r(4) < 0.6
          : small < 13 && (floors >= 9 ? r(4) < 0.35 : r(4) < 0.86);

    return {
      i, id, kind, x, z, c, s, rot: BLD.rot[i], hw, hd, wx, wz, floors, body, shops, face, skin,
      lo, hi, ends, floorY, bodyY, top, tint, pitched, roof: pick(ROOFS, r(5)), seed: (r(6) * 255) | 0,
      u0: (r(7) * 4) | 0, v0: (r(8) * 4) | 0, shopRow: (r(9) * 4) | 0, shopSkin: r(10) < 0.5 ? SKIN.dukkan1 : SKIN.dukkan2, r
    };
  }

  // ---------------------------------------------------------------- pieces

  /** What stands on the other side of a wall: open air, a neighbour, itself. */
  _backing(b, f, near) {
    const [bx, bz, ax, az, ox, oz, span] = FACES[f](b.hw, b.hd);
    const at = (t, o) => this._under(b.wx(bx + ax * span * t + ox * o, bz + az * span * t + oz * o),
      b.wz(bx + ax * span * t + ox * o, bz + az * span * t + oz * o), b.i);
    const mid = at(0.5, 0.35);
    if (mid >= 0 && BLD.floors[mid] >= BLD.floors[b.i] && at(0.08, 0.35) === mid && at(0.92, 0.35) === mid) return 'hidden';
    if (near === undefined && mid < 0 && at(0.5, 2.4) < 0) return 'open';
    return at(0.5, 2.4) >= 0 ? 'blind' : 'open';
  }

  /** An upright quad on a wall, `u` along it and `o` out from it. */
  _wall(b, F, u0, u1, y0, y1, o, ua, ub, va, vb, aoA = 255, aoB = 255) {
    const [bx, bz, ax, az, ox, oz] = F;
    const lx0 = bx + ax * u0 + ox * o; const lz0 = bz + az * u0 + oz * o;
    const lx1 = bx + ax * u1 + ox * o; const lz1 = bz + az * u1 + oz * o;
    const x0 = b.wx(lx0, lz0); const z0 = b.wz(lx0, lz0);
    const x1 = b.wx(lx1, lz1); const z1 = b.wz(lx1, lz1);
    const nx = ox * b.c + oz * b.s; const nz = -ox * b.s + oz * b.c;
    M.fac2 = aoA;
    const a = M.vert(x0, y0, z0, nx, 0, nz, ua, va);
    M.vert(x1, y0, z1, nx, 0, nz, ub, va);
    M.fac2 = aoB;
    M.vert(x1, y1, z1, nx, 0, nz, ub, vb);
    M.vert(x0, y1, z0, nx, 0, nz, ua, vb);
    M.face(a, a + 1, a + 2, a + 3);
    return a;
  }

  /** A closed bay hanging over the pavement, storey over storey. */
  _oriel(b, F, u0, u1, y0, y1, d, ua, ub, va, vb) {
    this._wall(b, F, u0, u1, y0, y1, d, ua, ub, va, vb, 190, 255);
    const [bx, bz, ax, az, ox, oz] = F;
    const P = (u, o) => [b.wx(bx + ax * u + ox * o, bz + az * u + oz * o), b.wz(bx + ax * u + ox * o, bz + az * u + oz * o)];
    const k = M.fac0;
    M.fac0 = SKIN.sagir;
    const [a0x, a0z] = P(u0, 0); const [a1x, a1z] = P(u0, d);
    const [b0x, b0z] = P(u1, 0); const [b1x, b1z] = P(u1, d);
    M.fac2 = 200;
    M.quad(a0x, y0, a0z, a1x, y0, a1z, a1x, y1, a1z, a0x, y1, a0z, 0, va, 0.35, vb);
    M.quad(b1x, y0, b1z, b0x, y0, b0z, b0x, y1, b0z, b1x, y1, b1z, 0, va, 0.35, vb);
    M.fac2 = 90;
    M.quad(a0x, y0, a0z, b0x, y0, b0z, b1x, y0, b1z, a1x, y0, a1z, 0, 0, 1, 0.3);
    M.fac0 = k;
  }

  /** The roof. `near` adds what is only worth drawing from the street. */
  _roof(b, near) {
    const { hw, hd, top } = b;
    const quadL = (p, u0, v0, u1, v1) => M.quad(
      b.wx(p[0], p[2]), p[1], b.wz(p[0], p[2]), b.wx(p[3], p[5]), p[4], b.wz(p[3], p[5]),
      b.wx(p[6], p[8]), p[7], b.wz(p[6], p[8]), b.wx(p[9], p[11]), p[10], b.wz(p[9], p[11]), u0, v0, u1, v1);
    M.fac2 = 255; M.fac3 = 0;
    if (b.pitched) {
      const o = 0.5;
      const W = hw + o;
      const D = hd + o;
      const m = Math.min(W, D);
      const h = Math.min(3.4, m * (0.42 + b.r(11) * 0.12));
      const y = top - 0.02;
      const yr = y + h;
      const T = 0.8;                             // skin units to a metre of tile
      M.fac0 = SKIN.kiremit;
      M.colour(b.roof);
      const len = Math.hypot(m, h) * T;
      const rx = W - m;
      const rz = D - m;
      const slope = (ax, az, bx, bz, cx, cz, dx, dz) => {
        const l = Math.hypot(bx - ax, bz - az) * T;
        const i0 = M.v;
        quadL([ax, y, az, bx, y, bz, cx, yr, cz, dx, yr, dz], 0, 0, l, len);
        // the ridge is shorter than the eaves: keep the tiles square
        const u = ((dx - ax) * (bx - ax) + (dz - az) * (bz - az)) / Math.max(1e-3, Math.hypot(bx - ax, bz - az)) * T;
        const w = Math.hypot(cx - dx, cz - dz) * T;
        M.uv[(i0 + 2) * 2] = u + w;
        M.uv[(i0 + 3) * 2] = u;
      };
      slope(-W, D, W, D, rx, rz, -rx, rz);
      slope(W, -D, -W, -D, -rx, -rz, rx, -rz);
      slope(W, D, W, -D, rx, -rz, rx, rz);
      slope(-W, -D, -W, D, -rx, rz, -rx, -rz);
      M.fac0 = SKIN.dam;
      M.colour(0xe8e2d4);
      M.fac2 = 60;
      quadL([-W, y, -D, W, y, -D, W, y, D, -W, y, D], 0, 0, W, D);
      M.fac2 = 255;
      if (near) {
        const n = 1 + Math.floor(b.r(12) * 2.2);
        for (let k = 0; k < n; k++) {
          const px = (b.r(20 + k) - 0.5) * Math.max(1, rx * 2 + m * 0.7);
          const pz = (b.r(30 + k) - 0.5) * Math.max(1, rz * 2 + m * 0.7);
          const d = Math.min(1, Math.max(Math.abs(px) - rx, Math.abs(pz) - rz, 0) / m);
          const yb = y + h * (1 - d) - 0.4;
          M.colour(pick([0xc9b9a2, 0xb0593f, 0xd8d3c6], b.r(40 + k)));
          M.fac0 = SKIN.sagir;
          this._boxL(b, px - 0.35, px + 0.35, yb, yb + 1.5, pz - 0.3, pz + 0.3, 'fblrt');
          M.colour(0x5a5650);
          this._boxL(b, px - 0.42, px + 0.42, yb + 1.5, yb + 1.6, pz - 0.37, pz + 0.37, 'fblrt');
        }
        if (b.r(13) < 0.6) this._dish(b, (b.r(14) - 0.5) * hw, y + h * 0.75, (b.r(15) - 0.5) * hd);
      }
      return;
    }
    // flat, behind a parapet
    M.fac0 = SKIN.dam;
    M.colour(b.kind === KIND.sanayi ? 0xb7bcbd : 0xb1aa9c);
    const ph = b.kind === KIND.kulube ? 0.1 : 0.85;
    const y = near ? top - ph : top;
    quadL([-hw, y, hd, hw, y, hd, hw, y, -hd, -hw, y, -hd], 0, 0, hw * 0.6, hd * 0.6);
    if (!near) return;
    M.colour(b.tint, 0.85);
    const t = 0.22;
    for (let f = 0; f < 4; f++) {
      // inside of the parapet, and its coping
      const F = FACES[f](hw, hd);
      const [bx, bz, ax, az, ox, oz, sp] = F;
      const p = (u, o) => [bx + ax * u + ox * o, bz + az * u + oz * o];
      const [x0, z0] = p(t, -t); const [x1, z1] = p(sp - t, -t);
      const [x2, z2] = p(0, 0); const [x3, z3] = p(sp, 0);
      quadL([x1, y, z1, x0, y, z0, x0, top, z0, x1, top, z1], 0, 0, sp / 3, 0.3);
      quadL([x2, top, z2, x3, top, z3, x1, top, z1, x0, top, z0], 0, 0, sp / 3, 0.1);
    }
    if (hw < 3 || hd < 3 || b.kind === KIND.kulube) return;
    // stair head, water tanks, a solar heater
    M.fac0 = SKIN.sagir;
    const sx = (b.r(16) - 0.5) * (hw - 1.8);
    const sz = (b.r(17) - 0.5) * (hd - 1.8);
    M.colour(b.tint, 0.95);
    this._boxL(b, sx - 1.5, sx + 1.5, y, y + 2.5, sz - 1.4, sz + 1.4, 'fblrt');
    for (let k = 0; k < 1 + b.r(18) * 3; k++) {
      const tx = (b.r(50 + k) - 0.5) * (hw * 2 - 3);
      const tz = (b.r(60 + k) - 0.5) * (hd * 2 - 3);
      M.colour(b.r(70 + k) > 0.45 ? 0xe4e2da : 0x33373d);
      M.fac0 = SKIN.dam;
      M.column(b.wx(tx, tz), y, b.wz(tx, tz), 0.62, 0.6, 1.3, 7, true);
    }
    if (b.r(19) < 0.45) {
      const tx = (b.r(80) - 0.5) * hw; const tz = (b.r(81) - 0.5) * hd;
      M.colour(0x1a2740);
      quadL([tx - 1.3, y + 0.25, tz + 0.7, tx + 1.3, y + 0.25, tz + 0.7, tx + 1.3, y + 1.15, tz - 0.5, tx - 1.3, y + 1.15, tz - 0.5], 0, 0, 0.5, 0.5);
      M.colour(0xd6d8d8);
      this._boxL(b, tx - 1.2, tx + 1.2, y + 1.1, y + 1.55, tz - 0.9, tz - 0.45, 'fblrt');
    }
    if (b.r(21) < 0.5) this._dish(b, (b.r(22) - 0.5) * hw, y + 0.9, (b.r(23) - 0.5) * hd);
  }

  _boxL(b, x0, x1, y0, y1, z0, z1, sides) { M.box(b.x, b.z, b.rot, x0, x1, y0, y1, z0, z1, sides, 0.3); }

  /** A satellite dish, all of them looking the same way: south-south-east. */
  _dish(b, lx, y, lz) {
    const x = b.wx(lx, lz);
    const z = b.wz(lx, lz);
    const keep = M.fac0;
    M.fac0 = SKIN.dam;
    M.colour(0x8b8d8f);
    M.column(x, y - 0.9, z, 0.04, 0.04, 1.2, 4);
    M.colour(0xe6e5df);
    const d = [0.35, 0.55, 0.76];                 // towards the satellite
    const r = [0.91, 0, -0.42];
    const up = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
    for (const sd of [1, -1]) {
      const m = M.vert(x - d[0] * 0.14, y + 0.35 - d[1] * 0.14, z - d[2] * 0.14, d[0] * sd, d[1] * sd, d[2] * sd, 0.1, 0.1);
      const n = 9;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const c = Math.cos(a) * 0.45; const s = -Math.sin(a) * 0.45;
        M.vert(x + r[0] * c + up[0] * s, y + 0.35 + up[1] * s, z + r[2] * c + up[2] * s, d[0] * sd, d[1] * sd, d[2] * sd, 0.2, 0.2);
      }
      for (let i = 0; i < n; i++) if (sd > 0) M.tri(m, m + i + 1, m + i + 2); else M.tri(m, m + i + 2, m + i + 1);
    }
    M.fac0 = keep;
  }

  /** Dome, drum and minaret, on the biggest piece of a mosque. */
  _mosque(b) {
    const m = Math.min(b.hw, b.hd);
    if (!BLD.first[b.i] || m < 4.5) return;
    const R = Math.min(m * 0.86, 13);
    const y = b.top;
    M.fac0 = SKIN.dam; M.fac2 = 255; M.fac3 = 0;
    M.colour(b.tint);
    M.column(b.x, y - 0.4, b.z, R * 1.03, R * 1.03, R * 0.24 + 0.4, 20);
    M.colour(0x8f9ba0);
    this._dome(b.x, y + R * 0.22, b.z, R, 18, 7);
    M.colour(0xd8b04a);
    M.column(b.x, y + R * 0.98, b.z, 0.16, 0.05, 1.6, 5);
    if (m < 6 && b.r(24) < 0.4) return;
    const two = m > 15 || (m > 11 && b.r(25) < 0.4);
    const H = Math.min(46, 22 + m * 1.5 + b.r(26) * 5);
    for (const sd of two ? [-1, 1] : [b.r(27) < 0.5 ? -1 : 1]) {
      const lx = sd * (b.hw + 0.4); const lz = b.hd * 0.86;
      const x = b.wx(lx, lz); const z = b.wz(lx, lz);
      const g = b.lo - 0.5;
      M.fac0 = SKIN.dam;
      M.colour(0xe9e3d3);
      M.column(x, g, z, 1.75, 1.75, 7.5, 8);
      M.column(x, g + 7.5, z, 1.75, 1.15, 1.6, 8);
      M.column(x, g + 9.1, z, 1.15, 1.02, H - 9.1, 12);
      for (const k of H > 34 ? [0.66, 0.84] : [0.8]) {
        M.column(x, g + H * k - 0.9, z, 1.05, 1.95, 0.9, 12);
        M.column(x, g + H * k, z, 1.95, 1.95, 0.95, 12, true);
      }
      M.colour(0x76858c);
      M.column(x, g + H, z, 1.3, 0.06, 5.4, 12);
      M.colour(0xd8b04a);
      M.column(x, g + H + 5.2, z, 0.1, 0.03, 1.3, 4);
    }
  }

  _dome(x, y, z, r, seg, rings) {
    const base = M.v;
    for (let j = 0; j <= rings; j++) {
      const p = (j / rings) * Math.PI / 2;
      const cy = Math.sin(p); const cr = Math.cos(p);
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        M.vert(x + Math.cos(a) * cr * r, y + cy * r, z + Math.sin(a) * cr * r, Math.cos(a) * cr, cy, Math.sin(a) * cr, i / seg * 6, j / rings * 2);
      }
    }
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < seg; i++) {
        const a = base + j * (seg + 1) + i;
        M.face(a + 1, a, a + seg + 1, a + seg + 2);
      }
    }
  }

  /**
   * One building's walls. With `item`, the foot of each wall is laid out in
   * cells that can be knocked out later, and what is where is noted down.
   */
  _walls(b, item) {
    M.fac1 = b.seed;
    for (let f = 0; f < 4; f++) {
      const how = this._backing(b, f);
      if (how === 'hidden') continue;
      const F = FACES[f](b.hw, b.hd);
      const span = F[6];
      const bays = Math.max(1, Math.round(span / BAY));
      const bw = span / bays;
      const front = f === b.face;
      const skin = how === 'blind' ? SKIN.sagir : b.skin;
      const [gA, gB] = b.ends[f];
      const foot = Math.min(gA, gB) - 0.35;
      const shop = b.shops && front;
      const vAt = (y) => b.v0 + (y - b.bodyY) / FLOOR;
      const u0 = skin === SKIN.camli ? b.u0 & 2 : b.u0;
      M.colour(b.tint);
      M.fac3 = 0;

      let from = foot;
      if (shop) {
        const y0 = b.floorY - 0.02;
        if (y0 - foot > 0.05) {
          M.fac0 = SKIN.sagir;
          this._wall(b, F, 0, span, foot, y0, 0, 0, bays, 0, (y0 - foot) / FLOOR, 120, 140);
        }
        M.fac0 = b.shopSkin; M.fac3 = 1;
        if (item) this._band(b, item, F, f, y0, b.bodyY, SKINS[b.shopSkin].key, bays, bw, b.u0, b.shopRow, SHOP_H, gA, gB);
        else this._wall(b, F, 0, span, y0, b.bodyY, 0, b.u0, b.u0 + bays, b.shopRow, b.shopRow + 1, 190, 225);
        M.fac3 = 0;
        from = b.bodyY;
        if (item) {
          // the ledge over the shops
          M.fac0 = SKIN.dam; M.colour(0xa9a59b);
          const o = 0.75;
          const p = (u, k) => [b.wx(F[0] + F[2] * u + F[4] * k, F[1] + F[3] * u + F[5] * k), b.wz(F[0] + F[2] * u + F[4] * k, F[1] + F[3] * u + F[5] * k)];
          const [ax, az] = p(-0.1, 0); const [bx, bz] = p(span + 0.1, 0); const [cx, cz] = p(span + 0.1, o); const [dx, dz] = p(-0.1, o);
          const y1 = b.bodyY + 0.02; const y2 = y1 - 0.24;
          M.fac2 = 255; M.quad(dx, y1, dz, cx, y1, cz, bx, y1, bz, ax, y1, az, 0, 0, bays, 0.2);
          M.fac2 = 200; M.quad(dx, y2, dz, cx, y2, cz, cx, y1, cz, dx, y1, dz, 0, 0, bays, 0.1);
          M.fac2 = 60; M.quad(ax, y2, az, bx, y2, bz, cx, y2, cz, dx, y2, dz, 0, 0, bays, 0.2);
          M.colour(b.tint);
        }
      } else if (item) {
        const bandTop = Math.min(b.top, foot + BAND_H + Math.min(3, Math.abs(gA - gB)));
        M.fac0 = skin;
        this._band(b, item, F, f, foot, bandTop, SKINS[skin].key, bays, bw, u0, vAt(foot), FLOOR, gA, gB);
        from = bandTop;
      }
      M.fac0 = skin;
      const ao0 = item ? 168 : 110;
      if (b.top - from > 0.05) this._wall(b, F, 0, span, from, b.top, 0, u0, u0 + bays, vAt(from), vAt(b.top), ao0, 255);

      // glazed bays hang over the street from the first floor up
      if (skin === SKIN.camli && (front || (f ^ 1) === b.face) && b.body > 1) {
        const y0 = b.shops ? b.bodyY : b.bodyY + FLOOR;
        const reach = front ? 1.1 : 0.7;
        for (let k = 0; k < bays; k++) {
          if (((u0 + k) & 1) === 0 || y0 > b.top - 2) continue;
          this._oriel(b, F, k * bw + 0.1, (k + 1) * bw - 0.1, y0, b.top - 0.05, reach, u0 + k, u0 + k + 1, vAt(y0), vAt(b.top - 0.05));
        }
      } else if (item && QUALITY.balconies && b.body > 1 && how === 'open' && (front || (f ^ 1) === b.face) &&
        (b.kind === KIND.apartman || (b.kind === KIND.ev && b.body > 1)) && b.r(28) < 0.9) {
        this._balconies(b, F, bays, bw, front);
      }
    }
  }

  _balconies(b, F, bays, bw, front) {
    const cols = bays < 3 ? [bays >> 1] : bays < 6 || QUALITY.tier === 'mobile' ? [b.r(29) < 0.5 ? 0 : bays - 1] : [1, bays - 2];
    if (!front && cols.length > 1) cols.length = 1;
    const [bx, bz, ax, az, ox, oz] = F;
    const d = front ? BALC_D : 1.0;
    const glass = b.r(31) < 0.3;
    const tone = pick([0xf1ede2, 0xe3ddd0, b.tint, b.tint, 0xcfcabd], b.r(32));
    M.fac3 = 0;
    for (let k = b.shops ? 0 : 1; k < b.body; k++) {
      const y = b.bodyY + k * FLOOR;
      for (const c of cols) {
        const u0 = c * bw + 0.12;
        const u1 = (c + 1) * bw - 0.12;
        const P = (u, o, yy) => [b.wx(bx + ax * u + ox * o, bz + az * u + oz * o), yy, b.wz(bx + ax * u + ox * o, bz + az * u + oz * o)];
        const q = (p0, p1, p2, p3, w, h) => M.quad(...p0, ...p1, ...p2, ...p3, 0, 0, w, h);
        M.fac0 = SKIN.dam;
        M.colour(0xc9c4b8);
        M.fac2 = 230;
        q(P(u0, d, y + 0.02), P(u1, d, y + 0.02), P(u1, 0, y + 0.02), P(u0, 0, y + 0.02), 1, 0.4);
        M.fac2 = 70;
        q(P(u0, 0, y - 0.16), P(u1, 0, y - 0.16), P(u1, d, y - 0.16), P(u0, d, y - 0.16), 1, 0.4);
        if (glass) M.colour(0x9fb4bb); else M.colour(tone);
        M.fac2 = 240;
        const t = y + 0.98;
        q(P(u0, d, y - 0.16), P(u1, d, y - 0.16), P(u1, d, t), P(u0, d, t), 1, 0.35);
        q(P(u0, 0, y - 0.16), P(u0, d, y - 0.16), P(u0, d, t), P(u0, 0, t), 0.4, 0.35);
        q(P(u1, d, y - 0.16), P(u1, 0, y - 0.16), P(u1, 0, t), P(u1, d, t), 0.4, 0.35);
        M.fac2 = 150;
        q(P(u1, d - 0.1, y), P(u0, d - 0.1, y), P(u0, d - 0.1, t), P(u1, d - 0.1, t), 1, 0.35);
        M.colour(0x6d7073);
        M.fac2 = 255;
        q(P(u0, d + 0.02, t), P(u1, d + 0.02, t), P(u1, d - 0.12, t), P(u0, d - 0.12, t), 1, 0.05);
      }
    }
  }

  /** The stretch of wall a car can reach, two rows of cells. */
  _band(b, item, F, f, y0, y1, bucket, bays, bw, u0, v0, unit, gA, gB) {
    const span = F[6];
    const cols = Math.max(1, Math.round(span / CELL_W));
    const h = y1 - y0;
    const rows = h > 1.2 ? 2 : 1;
    const rec = {
      face: f, cols, rows, bandH: h, cells: [], hw: b.hw, hd: b.hd,
      // skin coordinates of the wall's bottom left corner and what it repeats over
      texW: bw * 4, texH: unit * 4, u0: u0 / 4, v0: v0 / 4,
      baseY: y0 - item.y, g0: gA - y0, g1: gB - y0, bucket, tint: b.tint, seed: b.seed, shop: M.fac3
    };
    for (let r = 0; r < rows; r++) {
      const ya = y0 + (h * r) / rows;
      const yb = y0 + (h * (r + 1)) / rows;
      for (let c = 0; c < cols; c++) {
        const a = (span * c) / cols;
        const z = (span * (c + 1)) / cols;
        rec.cells.push(this._wall(b, F, a, z, ya, yb, 0, u0 + a / bw, u0 + z / bw,
          v0 + (ya - y0) / unit, v0 + (yb - y0) / unit, r ? 140 : 105, r || rows === 1 ? 168 : 140));
      }
    }
    item.walls.push(rec);
  }

  // --------------------------------------------------------------- squares

  _mesh(name, shadow) {
    const geo = M.build();
    if (!geo) return null;
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.castShadow = shadow;
    this.group.add(mesh);
    return mesh;
  }

  *_farTile(x0, z0, size) {
    M.reset();
    const parts = [];
    const h = size / 2;
    let n = 0;
    for (let q = 0; q < 4; q++) {
      const from = M.n;
      const list = [];
      buildingsIn(x0 + (q & 1) * h, z0 + (q >> 1) * h, x0 + (q & 1) * h + h, z0 + (q >> 1) * h + h, (i) => list.push(i));
      for (const i of list) {
        const b = this.spec(i);
        this._walls(b, null);
        this._roof(b, false);
        if (b.kind === KIND.cami) this._mosque(b);
        if (++n % 6 === 0) { yield; }
      }
      parts.push([from, M.n - from]);
    }
    const mesh = this._mesh('binalar', false);
    if (!mesh) return null;
    mesh.userData.parts = parts;
    this._dirty = true;
    return mesh;
  }

  *_nearTile(x0, z0, size) {
    M.reset();
    const list = [];
    buildingsIn(x0, z0, x0 + size, z0 + size, (i) => list.push(i));
    const items = [];
    let n = 0;
    for (const i of list) {
      const b = this.spec(i);
      const y = Math.min(...b.ends.flat()) - 0.35;
      const tall = SKINS[b.skin].win && b.kind !== KIND.cami;
      const item = {
        kind: 'bina', index: i, x: b.x, y, z: b.z, rot: b.rot,
        height: b.top - y, hw: b.hw, hd: b.hd, wallW: b.hw * 2, wallZ: 0, colour: b.tint, walls: [],
        detail: tall ? {
          skin: b.skin, tint: b.tint, house: b.pitched, baseY: b.bodyY - y, top: b.top - y, floors: b.body,
          hw: b.hw, hd: b.hd, street: b.face, shops: b.shops, blind: [0, 1, 2, 3].map((f) => this._backing(b, f) !== 'open')
        } : null
      };
      this._walls(b, item);
      this._roof(b, true);
      if (b.kind === KIND.cami) this._mosque(b);
      items.push(item);
      if (++n % 3 === 0) yield;
    }
    const mesh = this._mesh('binalar-yakin', true);
    if (!mesh) return null;
    for (const item of items) {
      if (!item.walls.length) continue;
      item.mesh = mesh;
      for (const w of item.walls) w.mesh = mesh;
      item.box = this.colliders.add(item.x, item.z, item.hw, item.hd, item.rot);
      this.breakables.add(item);
    }
    mesh.userData.items = items;
    this._dirty = true;
    return mesh;
  }

  _drop(mesh) {
    for (const item of mesh.userData.items || []) {
      if (item.box) this.colliders.remove(item.box);
      this.breakables.remove(item);
    }
    mesh.removeFromParent();
    mesh.geometry.dispose();
    this._dirty = true;
  }

  /** Stops far squares drawing what the near ones have taken over. */
  refresh() {
    if (!this._dirty) return;
    this._dirty = false;
    for (const { ix, iz, tile } of this.far.tiles.values()) {
      if (!tile) continue;
      const geo = tile.geometry;
      const open = tile.userData.parts.filter((p, q) => p[1] && !this.near.get(ix * 2 + (q & 1), iz * 2 + (q >> 1)));
      tile.visible = open.length > 0;
      geo.clearGroups();
      if (open.length === tile.userData.parts.filter((p) => p[1]).length) {
        tile.material = this.material;
        continue;
      }
      // neighbouring quarters go in one draw
      let last = null;
      for (const [s, c] of open) {
        if (last && last[0] + last[1] === s) last[1] += c;
        else { if (last) geo.addGroup(last[0], last[1], 0); last = [s, c]; }
      }
      if (last) geo.addGroup(last[0], last[1], 0);
      tile.material = this._list ||= [this.material];
    }
  }
}

export { linear };
