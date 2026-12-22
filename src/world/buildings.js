import * as THREE from 'three';
import { BLD, KIND, ROOF_COLOURS, TILES, wallOf, buildingAt } from './cityData.js';
import { buildingsIn } from './ground.js';
import { Mesher, linear } from './mesher.js';
import { TileLayer } from './stream.js';
import { SKIN, SKINS, TINTS, BAY, FLOOR, SHOP_H, cityMaterial, skinTexture } from './facades.js';
import { homeOf } from './homes.js';
import { SEEN } from './facadeData.js';
import { PhotoWalls } from './photoWalls.js';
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
/** Lead weathers grey whatever it started as: half way to it. */
const dull = (hex) => new THREE.Color(hex).lerp(_lead, 0.55).getHex();
const _lead = new THREE.Color(0x8f9ba0);
const pick = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))];

/** A wall shorter than this has no room for a window. */
const BLANK = 2.1;

/**
 * A corner list moved outwards by `d`, corner by corner. Lists run with the
 * outside on their left, the way the map has them.
 */
function outset(X, Z, d) {
  const n = X.length;
  const ox = new Array(n);
  const oz = new Array(n);
  let px = 0; let pz = 0;
  {
    const l = Math.hypot(X[0] - X[n - 1], Z[0] - Z[n - 1]) || 1;
    px = -(Z[0] - Z[n - 1]) / l; pz = (X[0] - X[n - 1]) / l;
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const l = Math.hypot(X[j] - X[i], Z[j] - Z[i]) || 1;
    const nx = -(Z[j] - Z[i]) / l; const nz = (X[j] - X[i]) / l;
    // a sharp corner would shoot off to infinity: hold it back
    const k = d / Math.max(0.35, 1 + px * nx + pz * nz);
    ox[i] = X[i] + (px + nx) * k; oz[i] = Z[i] + (pz + nz) * k;
    px = nx; pz = nz;
  }
  return [ox, oz];
}

/**
 * The slopes of a hipped roof over a convex outline: each eave owns the part
 * of the plan that is nearer to it than to any other. Returns one polygon per
 * wall as flat `x z d` triples, `d` being the distance in from the eave.
 */
function hips(X, Z) {
  const n = X.length;
  const E = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const l = Math.hypot(X[j] - X[i], Z[j] - Z[i]) || 1;
    E.push([X[i], Z[i], (X[j] - X[i]) / l, (Z[j] - Z[i]) / l]);
  }
  const far = (e, x, z) => (x - e[0]) * e[3] - (z - e[1]) * e[2];
  const out = [];
  let top = 0;
  for (let i = 0; i < n; i++) {
    let P = [];
    for (let k = 0; k < n; k++) P.push(X[k], Z[k]);
    for (let j = 0; j < n && P.length; j++) {
      if (j === i) continue;
      const R = [];
      const m = P.length / 2;
      for (let k = 0; k < m; k++) {
        const q = (k + 1) % m;
        const x0 = P[k * 2]; const z0 = P[k * 2 + 1]; const x1 = P[q * 2]; const z1 = P[q * 2 + 1];
        const a = far(E[j], x0, z0) - far(E[i], x0, z0);
        const b = far(E[j], x1, z1) - far(E[i], x1, z1);
        if (a >= -1e-6) R.push(x0, z0);
        if ((a > 1e-6 && b < -1e-6) || (a < -1e-6 && b > 1e-6)) { const t = a / (a - b); R.push(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t); }
      }
      P = R;
    }
    const poly = [];
    for (let k = 0; k < P.length; k += 2) { const d = Math.max(0, far(E[i], P[k], P[k + 1])); top = Math.max(top, d); poly.push(P[k], P[k + 1], d); }
    out.push(poly);
  }
  return { slopes: out, edges: E, top, at: (x, z) => { let d = Infinity; for (const e of E) d = Math.min(d, far(e, x, z)); return d; } };
}

/** A building's corners as x z x z …, for bumping into. */
const ringOf = (i) => {
  const out = [];
  for (let q = BLD.at[i]; q < BLD.at[i + 1]; q++) out.push(BLD.RX[q], BLD.RZ[q]);
  return out;
};

/** Triangles of a corner list of any shape, wound to face the sky. */
const _shape = [];
function fillRing(X, Z, convex) {
  const n = X.length;
  const out = [];
  if (convex || n < 5) { for (let i = 2; i < n; i++) out.push(0, i - 1, i); return out; }
  _shape.length = 0;
  for (let i = 0; i < n; i++) _shape.push(new THREE.Vector2(X[i], -Z[i]));
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(_shape, [])) {
    const up = (X[b] - X[a]) * (Z[c] - Z[a]) - (Z[b] - Z[a]) * (X[c] - X[a]) < 0;
    if (up) out.push(a, b, c); else out.push(a, c, b);
  }
  return out;
}

/**
 * Every building in the district, on its real footprint.
 *
 * The map says where a building stands, corner by corner, what it is, how
 * many floors it has and what its roof is made of and looks like. What no map
 * knows is made up here, always the same way for the same building: which
 * skin it wears, its colour, its balconies — unless somebody who lives there
 * has said what it really looks like (`homes.js`). Two layers draw them: 400 m squares of plain blocks out to
 * the view distance, and 200 m squares round the car where walls are cut into
 * cells that can be knocked out, balconies hang and roofs have their clutter.
 */
/**
 * Paint as it was measured -> paint that looks like it here. Sun, shade and the
 * film curve darken the middle of the range: a wall at half the brightness of a
 * white one has to be painted a little lighter than that to come out so.
 */
const lit = (c) => c && [16, 8, 0].reduce((v, k) => v | Math.min(255, Math.round(248 * (((c >> k) & 255) / 238) ** 0.85)) << k, 0);
for (const s of SEEN) { s[2] = lit(s[2]); s[3] = lit(s[3]); }

/** The buildings that were photographed, and the paint they were found in. */
const seen = new Map();
for (const s of SEEN) {
  const i = buildingAt(s[0], s[1], 0.3);
  if (i < 0) continue;
  seen.set(i, { tint: s[2], trim: s[3], band: s[4], skin: s[5], balcony: !!s[6], shops: !!s[7] });
  if (s[8]) BLD.floors[i] = s[8];
}
/**
 * Paint for the ones nobody photographed: two colours off a real building,
 * never colours that were made up. Schools take after schools. One avenue of
 * red tiles was photographed from end to end, so its red counts for less.
 */
/** What share of the photographed homes have balconies on the street. */
const BALCONIES = 0.72;
const isRed = (c) => (c >> 16) > 1.45 * ((c >> 8) & 255);
const HOUSES = SEEN.filter((s) => !['kamu', 'ofis', 'sanayi', 'sagir'].includes(s[5]) && (!isRed(s[2]) || s[9] % 3 === 0));
const SCHOOLS = SEEN.filter((s) => s[5] === 'kamu');

/** Which bays of a wall have balconies, as seen from the street; `chance` settles it where nobody said. */
export function balconyBays(bays, where, chance = 0) {
  if (!where) return bays < 3 ? [bays >> 1] : bays < 6 || QUALITY.tier === 'mobile' ? [chance < 0.5 ? 0 : bays - 1] : [1, bays - 2];
  const l = bays > 5 ? 1 : 0;
  if (where === 'sol') return [l];
  if (where === 'sag') return [bays - 1 - l];
  if (where === 'orta') return bays > 3 && !(bays & 1) ? [bays / 2 - 1, bays / 2] : [bays >> 1];
  if (where === 'hepsi') return Array.from({ length: bays }, (_, k) => k);
  return bays < 3 ? [bays >> 1] : [l, bays - 1 - l];
}

export class Buildings {
  constructor(network, ground, colliders, breakables, streamer) {
    this.net = network;
    this.ground = ground;
    this.colliders = colliders;
    this.breakables = breakables;
    this.masonry = null;
    this.streamer = streamer;
    this.photos = new PhotoWalls(this);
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

  /** Everything there is to know about building `i`, and the rest made up. */
  spec(i) {
    const kind = BLD.kind[i];
    const mine = homeOf(BLD.x[i], BLD.z[i]);
    // chance goes by where a building stands, not by its place in a list
    const id = Math.imul(Math.round(BLD.x[i] * 2), 73856093) ^ Math.imul(Math.round(BLD.z[i] * 2), 19349663);
    const r = (k) => hash(id, k);
    const rot = BLD.rot[i];
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    // the turned box round it, and the biggest rectangle in it: what stands on the roof stands there
    let x = BLD.x[i];
    let z = BLD.z[i];
    let hw = BLD.hw[i];
    let hd = BLD.hd[i];
    const n = BLD.at[i + 1] - BLD.at[i];
    if (BLD.form[i] === 1) {
      let a2 = 0;
      for (let q = BLD.at[i], p = BLD.at[i + 1] - 1; q < BLD.at[i + 1]; p = q++) a2 += (BLD.RX[p] - x) * (BLD.RZ[q] - z) - (BLD.RX[q] - x) * (BLD.RZ[p] - z);
      const k = Math.sqrt(Math.abs(a2) / 2 / (4 * hw * hd));
      hw *= k * k; hd *= k * k;
    } else if (BLD.form[i] === 2 && BLD.bat[i + 1] > BLD.bat[i]) {
      let big = 0;
      let at = 0;
      for (let q = BLD.bat[i]; q < BLD.bat[i + 1]; q++) {
        const B = BLD.box.subarray(q * 4, q * 4 + 4);
        const a = (B[1] - B[0]) * (B[3] - B[2]);
        if (a > big) { big = a; at = q * 4; }
      }
      const [u0, u1, v0, v1] = BLD.box.subarray(at, at + 4);
      const u = (u0 + u1) / 2; const v = (v0 + v1) / 2;
      x += u * c + v * s; z += -u * s + v * c;
      hw = (u1 - u0) / 2; hd = (v1 - v0) / 2;
    }
    const wx = (lx, lz) => x + lx * c + lz * s;
    const wz = (lx, lz) => z - lx * s + lz * c;
    const g = this.ground;

    const photo = seen.get(i);
    const floors = Math.max(1, mine?.floors ?? BLD.floors[i]);
    const face = BLD.face[i];
    const shops = mine?.shops ?? photo?.shops ?? (!!BLD.shops[i] && (kind === KIND.apartman || kind === KIND.ticari));

    let skin = SKIN.pvc;
    if (kind === KIND.apartman || kind === KIND.ticari) {
      const t = r(1);
      if (floors <= 2) skin = t < 0.45 ? SKIN.eski : SKIN.pvc;
      // in the shares the photographs have them
      else if (floors < 7) skin = t < 0.68 ? SKIN.pvc : t < 0.8 ? SKIN.camli : t < 0.89 ? SKIN.bantli : t < 0.93 ? SKIN.fransiz : t < 0.97 ? SKIN.modern : SKIN.eski;
      else skin = t < 0.34 ? SKIN.modern : t < 0.56 ? SKIN.camli : t < 0.8 ? SKIN.bantli : SKIN.pvc;
      if (kind === KIND.ticari && (floors <= 3 || hw * hd > 500)) skin = r(2) < 0.6 ? SKIN.ofis : SKIN.bantli;
    } else if (kind === KIND.ev) skin = r(1) < 0.6 ? SKIN.eski : SKIN.pvc;
    else if (kind === KIND.okul || kind === KIND.kamu) skin = SKIN.kamu;
    else if (kind === KIND.hastane) skin = r(1) < 0.5 ? SKIN.kamu : SKIN.bantli;
    else if (kind === KIND.cami) skin = SKIN.tas;
    else if (kind === KIND.sanayi) skin = SKIN.sanayi;
    else if (kind === KIND.kulube) skin = SKIN.sagir;
    if (photo) skin = SKIN[photo.skin];
    if (mine?.skin !== undefined && SKIN[mine.skin] !== undefined) skin = SKIN[mine.skin];

    // the walls, with the ground at either end of each
    const faces = [];
    const cg = [];
    for (let f = 0; f < n; f++) {
      const w = wallOf(i, f);
      cg.push(g.landHeight(w.x, w.z));
      faces.push(w);
    }
    const look = faces[face % n];
    faces.forEach((w, f) => {
      w.f = f;
      w.gA = cg[f]; w.gB = cg[(f + 1) % n];
      const dot = w.ox * look.ox + w.oz * look.oz;
      w.side = dot > 0.9 ? 1 : dot < -0.9 ? -1 : 0;     // street, back, neither
    });
    const lo = Math.min(...cg);
    const hi = Math.max(...cg);
    // the way in is on the street, and that is where the floors count from
    const front = Math.max(look.gA, look.gB);
    const floorY = Math.min(shops ? front : hi, lo + 4.6) + (shops ? 0.02 : 0.15);

    let body = floors - (shops ? 1 : 0);
    if (kind === KIND.cami || kind === KIND.sanayi) body = Math.max(2, floors);
    if (shops) body = Math.max(1, body);
    const bodyY = floorY + (shops ? SHOP_H : 0);
    const top = bodyY + body * FLOOR + (kind === KIND.kulube ? 0 : 0.15);

    let [tint, trim, band] = [0, 0, 0];
    if (photo) ({ tint, trim, band } = photo);
    else if (kind === KIND.cami || kind === KIND.hastane) tint = pick([0xf0ede4, 0xe9e2d0, 0xdfe3e2, 0xe6d6bd], r(3));
    else if (kind === KIND.sanayi) tint = pick([0xb9c2c6, 0xa9b3a0, 0xc9c3b2, 0x9fb0bd], r(3));
    else [, , tint, trim, band] = pick(kind === KIND.okul || kind === KIND.kamu ? SCHOOLS : HOUSES, r(3));
    // whoever lives there knows better
    if (mine?.tint !== undefined) { tint = mine.tint; trim = 0; }
    if (mine?.trim !== undefined) { trim = mine.trim; band = mine.band ?? 'v'; }

    const tiled = mine?.roof ? mine.roof === 'kiremit' : BLD.roof[i] < TILES;
    return {
      i, kind, x, z, c, s, rot, hw, hd, wx, wz, floors, body, shops, face: face % n, faces, skin, mine,
      lo, hi, floorY, bodyY, top, tint, trim, band, seen: !!photo, tiled, pitched: mine?.roof ? tiled : !!BLD.pitch[i],
      balcony: body > 1 && (mine?.balcony ?? photo?.balcony ?? ((kind === KIND.apartman || kind === KIND.ev) && r(28) < BALCONIES)),
      roof: mine?.roofTint ?? (tiled === BLD.roof[i] < TILES ? ROOF_COLOURS[BLD.roof[i]] : tiled ? 0xb5573c : 0xb9b2a4), seed: (r(6) * 255) | 0,
      u0: (r(7) * 4) | 0, v0: (r(8) * 4) | 0, shopRow: (r(9) * 4) | 0, shopSkin: r(10) < 0.5 ? SKIN.dukkan1 : SKIN.dukkan2, r
    };
  }

  // ---------------------------------------------------------------- pieces

  /** What stands on the other side of a wall: open air, a neighbour, nothing to see. */
  _backing(b, F) {
    const at = (t, o) => buildingAt(F.x + F.ax * F.span * t + F.ox * o, F.z + F.az * F.span * t + F.oz * o, 0, b.i);
    const mid = at(0.5, 0.35);
    if (mid >= 0 && BLD.floors[mid] >= b.floors && at(0.08, 0.35) === mid && at(0.92, 0.35) === mid) return 'hidden';
    if (F.span < BLANK) return 'blind';
    return mid >= 0 || at(0.5, 2.2) >= 0 ? 'blind' : 'open';
  }

  /** An upright quad on a wall, `u` along it and `o` out from it. */
  _wall(b, F, u0, u1, y0, y1, o, ua, ub, va, vb, aoA = 255, aoB = 255) {
    const bx = F.x + F.ox * o; const bz = F.z + F.oz * o;
    const x0 = bx + F.ax * u0; const z0 = bz + F.az * u0;
    const x1 = bx + F.ax * u1; const z1 = bz + F.az * u1;
    const nx = F.ox; const nz = F.oz;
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
    const P = (u, o) => [F.x + F.ax * u + F.ox * o, F.z + F.az * u + F.oz * o];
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

  /** A level sheet over a corner list, facing the sky or the ground. */
  _sheet(X, Z, y, convex, up = true, k = 0.3) {
    const v = M.v;
    for (let i = 0; i < X.length; i++) M.vert(X[i], y, Z[i], 0, up ? 1 : -1, 0, X[i] * k, Z[i] * k);
    const T = fillRing(X, Z, convex);
    for (let i = 0; i < T.length; i += 3) if (up) M.tri(v + T[i], v + T[i + 1], v + T[i + 2]); else M.tri(v + T[i], v + T[i + 2], v + T[i + 1]);
  }

  /** The roof. `near` adds what is only worth drawing from the street. */
  _roof(b, near) {
    const { hw, hd, top } = b;
    const quadL = (p, u0, v0, u1, v1) => M.quad(
      b.wx(p[0], p[2]), p[1], b.wz(p[0], p[2]), b.wx(p[3], p[5]), p[4], b.wz(p[3], p[5]),
      b.wx(p[6], p[8]), p[7], b.wz(p[6], p[8]), b.wx(p[9], p[11]), p[10], b.wz(p[9], p[11]), u0, v0, u1, v1);
    M.fac2 = 255; M.fac3 = 0;
    const convex = BLD.form[b.i] < 2;
    const X = b.faces.map((w) => w.x);
    const Z = b.faces.map((w) => w.z);
    if (b.pitched) {
      // the outline itself, or every rectangle that a winding one is made of
      const eave = 0.5;
      const over = [];
      if (convex) over.push(hips(...outset(X, Z, eave)));
      else {
        const cx = BLD.x[b.i]; const cz = BLD.z[b.i];
        for (let q = BLD.bat[b.i]; q < BLD.bat[b.i + 1]; q++) {
          const [u0, u1, v0, v1] = BLD.box.subarray(q * 4, q * 4 + 4);
          const xs = []; const zs = [];
          for (const [u, v] of [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]) { xs.push(cx + u * b.c + v * b.s); zs.push(cz - u * b.s + v * b.c); }
          over.push(hips(...outset(xs, zs, eave)));
        }
      }
      const m = Math.max(...over.map((o) => o.top), 0.5);
      const slope = Math.min(0.36 + b.r(11) * 0.08, 4 / m);
      const y = top - 0.02;
      const T = 0.8;                             // skin units to a metre of tile
      const run = Math.hypot(1, slope);
      M.fac0 = b.tiled ? SKIN.kiremit : SKIN.dam;
      M.colour(b.roof);
      for (const { slopes, edges } of over) {
        slopes.forEach((P, k) => {
          const e = edges[k];
          const v = M.v;
          const q = P.length / 3;
          for (let a = 0; a < P.length; a += 3) {
            M.vert(P[a], y + P[a + 2] * slope, P[a + 1], -e[3] * slope / run, 1 / run, e[2] * slope / run,
              ((P[a] - e[0]) * e[2] + (P[a + 1] - e[1]) * e[3]) * T, P[a + 2] * run * T);
          }
          for (let a = 2; a < q; a++) M.tri(v, v + a - 1, v + a);
        });
      }
      if (!convex) this._sheet(X, Z, y + 0.03, false);
      if (!near) return;
      M.fac0 = SKIN.dam;
      M.colour(0xe8e2d4);
      M.fac2 = 60;
      const [ex, ez] = outset(X, Z, eave);
      this._sheet(ex, ez, y, convex, false);
      M.fac2 = 255;
      if (b.kind === KIND.kulube) return;
      const high = (px, pz) => {
        let d = 0;
        for (const o of over) d = Math.max(d, o.at(b.wx(px, pz), b.wz(px, pz)));
        return y + d * slope;
      };
      const n = 1 + Math.floor(b.r(12) * 2.2);
      for (let k = 0; k < n; k++) {
        const px = (b.r(20 + k) - 0.5) * hw * 1.1;
        const pz = (b.r(30 + k) - 0.5) * hd * 1.1;
        const yb = high(px, pz) - 0.35;
        M.colour(pick([0xc9b9a2, 0xb0593f, 0xd8d3c6], b.r(40 + k)));
        M.fac0 = SKIN.sagir;
        this._boxL(b, px - 0.35, px + 0.35, yb, yb + 1.4, pz - 0.3, pz + 0.3, 'fblrt');
        M.colour(0x5a5650);
        this._boxL(b, px - 0.42, px + 0.42, yb + 1.4, yb + 1.5, pz - 0.37, pz + 0.37, 'fblrt');
      }
      if (b.r(13) < 0.6) { const px = (b.r(14) - 0.5) * hw; const pz = (b.r(15) - 0.5) * hd; this._dish(b, px, high(px, pz) + 0.7, pz); }
      return;
    }
    // flat, behind a parapet
    M.fac0 = SKIN.dam;
    M.colour(b.roof);
    const ph = b.kind === KIND.kulube ? 0.1 : 0.85;
    const y = near ? top - ph : top;
    this._sheet(X, Z, y, convex);
    if (!near) return;
    M.colour(b.tint, 0.85);
    // inside of the parapet, and its coping
    const [ix, iz] = outset(X, Z, -0.22);
    for (let f = 0; f < X.length; f++) {
      const g = (f + 1) % X.length;
      const sp = b.faces[f].span / 3;
      M.quad(ix[g], y, iz[g], ix[f], y, iz[f], ix[f], top, iz[f], ix[g], top, iz[g], 0, 0, sp, 0.3);
      M.quad(X[f], top, Z[f], X[g], top, Z[g], ix[g], top, iz[g], ix[f], top, iz[f], 0, 0, sp, 0.1);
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
    if (m < 4.5) return;
    const R = Math.min(m * 0.86, 13);
    const y = b.top;
    M.fac0 = SKIN.dam; M.fac2 = 255; M.fac3 = 0;
    // a neighbourhood mosque under tiles has a minaret but no dome
    if (!b.pitched) {
      M.colour(b.tint);
      M.column(b.x, y - 0.4, b.z, R * 1.03, R * 1.03, R * 0.24 + 0.4, 20);
      M.colour(b.roof === undefined ? 0x8f9ba0 : dull(b.roof));
      this._dome(b.x, y + R * 0.22, b.z, R, 18, 7);
      M.colour(0xd8b04a);
      M.column(b.x, y + R * 0.98, b.z, 0.16, 0.05, 1.6, 5);
    }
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
    for (const F of b.faces) {
      let how = this._backing(b, F);
      if (b.mine?.foto?.includes(F.f)) how = 'foto';
      F.how = how;
      if (how === 'hidden') continue;
      const { span, gA, gB, f } = F;
      const bays = Math.max(1, Math.round(span / BAY));
      const bw = span / bays;
      const front = F.side > 0;
      const flat = how === 'foto';
      const skin = how === 'blind' && !(b.mine && front) ? SKIN.sagir : b.skin;
      const foot = Math.min(gA, gB) - 0.35;
      const shop = b.shops && front && span > BLANK;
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
        if (item && !flat) {
          // the ledge over the shops
          M.fac0 = SKIN.dam; M.colour(0xa9a59b);
          const o = 0.75;
          const p = (u, k) => [F.x + F.ax * u + F.ox * k, F.z + F.az * u + F.oz * k];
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
      if (b.top - from > 0.05) {
        const up = (a, z) => this._wall(b, F, a * bw, z * bw, from, b.top, 0, u0 + a, u0 + z, vAt(from), vAt(b.top), ao0, 255);
        if (b.trim && b.band === 'v' && bays > 2 && !flat) {
          // the second colour runs up the ends of the wall, or up its middle
          const [a, z] = b.seed & 1 ? [1, bays - 1] : [bays >> 1, (bays >> 1) + (bays > 5 ? 2 : 1)];
          const ends = !!(b.seed & 1);
          M.colour(ends ? b.trim : b.tint); up(0, a); up(z, bays);
          M.colour(ends ? b.tint : b.trim); up(a, z);
          M.colour(b.tint);
        } else up(0, bays);
      }

      // glazed bays hang over the street from the first floor up
      if (flat) continue;
      if (skin === SKIN.camli && F.side && span > 3 && b.body > 1) {
        const y0 = b.shops ? b.bodyY : b.bodyY + FLOOR;
        const reach = front ? 1.1 : 0.7;
        for (let k = 0; k < bays; k++) {
          if (((u0 + k) & 1) === 0 || y0 > b.top - 2) continue;
          this._oriel(b, F, k * bw + 0.1, (k + 1) * bw - 0.1, y0, b.top - 0.05, reach, u0 + k, u0 + k + 1, vAt(y0), vAt(b.top - 0.05));
        }
      } else if (item && QUALITY.balconies && b.body > 1 && F.side && span > 3 && (how === 'open' || (b.mine && front)) && b.balcony) {
        this._balconies(b, F, bays, bw, front);
      }
    }
  }

  _balconies(b, F, bays, bw, front) {
    const cols = balconyBays(bays, front && b.mine?.where, b.r(29));
    if (!front && cols.length > 1) cols.length = 1;
    const { x: bx, z: bz, ax, az, ox, oz } = F;
    const d = front ? BALC_D : 1.0;
    if (front && b.mine?.glazed) {
      // closed in with glass, the whole height of the building
      M.fac0 = SKIN.camli;
      M.colour(b.tint);
      const y0 = b.shops ? b.bodyY : b.bodyY + FLOOR;
      const v = (y) => b.v0 + (y - b.bodyY) / FLOOR;
      if (y0 < b.top - 2) for (const c of cols) this._oriel(b, F, c * bw + 0.1, (c + 1) * bw - 0.1, y0, b.top - 0.05, 1.1, 1, 2, v(y0), v(b.top - 0.05));
      return;
    }
    const glass = b.r(31) < 0.3;
    const tone = b.trim || pick([0xf1ede2, 0xe3ddd0, b.tint, b.tint, 0xcfcabd], b.r(32));
    M.fac3 = 0;
    for (let k = b.shops ? 0 : 1; k < b.body; k++) {
      const y = b.bodyY + k * FLOOR;
      for (const c of cols) {
        const u0 = c * bw + 0.12;
        const u1 = (c + 1) * bw - 0.12;
        const P = (u, o, yy) => [bx + ax * u + ox * o, yy, bz + az * u + oz * o];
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
    const span = F.span;
    const cols = Math.max(1, Math.round(span / CELL_W));
    const h = y1 - y0;
    const rows = h > 1.2 ? 2 : 1;
    const rec = {
      face: f, F, span, cols, rows, bandH: h, cells: [],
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
      const y = b.lo - 0.35;
      const tall = SKINS[b.skin].win && b.kind !== KIND.cami;
      const item = {
        kind: 'bina', index: i, x: BLD.x[i], y, z: BLD.z[i], rot: b.rot,
        height: b.top - y, hw: BLD.hw[i], hd: BLD.hd[i], colour: b.tint, walls: [],
        detail: tall ? {
          skin: b.skin, tint: b.tint, trim: b.trim, band: b.band, seed: b.seed, house: b.pitched, baseY: b.bodyY - y, top: b.top - y, floors: b.body,
          faces: b.faces, street: b.face, shops: b.shops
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
      item.box = this.colliders.add(item.x, item.z, item.hw, item.hd, item.rot, true, BLD.form[item.index] ? ringOf(item.index) : null);
      this.breakables.add(item);
    }
    mesh.userData.items = items;
    this._dirty = true;
    return mesh;
  }

  /** Builds one building again, its square of the city with it. */
  change(i) {
    this.photos.refit(i);
    for (const L of [this.near, this.far]) this.streamer.redo(L, BLD.x[i], BLD.z[i]);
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
