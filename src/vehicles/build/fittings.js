import * as THREE from 'three';
import { clamp, lerp } from '../../util/math.js';
import { Patch, STRIDE } from './patch.js';
import { locate, seat } from './bodywork.js';
import { BAND, DECK } from './shell.js';

const BLACK = 0x101113; const CARBON = 0x15171a; const LEATHER = 0x1c1d20;

/** A box with its edges taken off. */
export function block(w, h, d, r = 0.02, seg = 1) {
  const s = new THREE.Shape();
  const x = w / 2 - r; const y = h / 2 - r;
  s.absarc(x, y, r, 0, Math.PI / 2); s.absarc(-x, y, r, Math.PI / 2, Math.PI); s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5); s.absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2);
  const b = Math.min(r, d * 0.4);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - b * 2, bevelEnabled: true, bevelSize: 0, bevelOffset: 0, bevelThickness: b, bevelSegments: seg, curveSegments: 2 + seg });
  // pull the bevel in so the ends are rounded, not stretched
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const over = z < 0 ? -z / b : z > d - b * 2 ? (z - d + b * 2) / b : 0;
    if (over > 0.01) { p.setX(i, p.getX(i) * (1 - (over * r) / w)); p.setY(i, p.getY(i) * (1 - (over * r) / h)); }
  }
  g.translate(0, 0, -d / 2 + b);
  g.computeVertexNormals();
  return g;
}

/** A rod between two points. */
export function rod(a, b, r, seg = 8, r2 = r) {
  const A = new THREE.Vector3(...a); const B = new THREE.Vector3(...b);
  const d = B.clone().sub(A); const l = d.length() || 1e-3;
  const g = new THREE.CylinderGeometry(r2, r, l, seg);
  g.translate(0, l / 2, 0);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).setPosition(A));
  return g;
}

/** A soft lump. */
function pad(w, h, d, x, y, z, rx = 0, n = 10) {
  const g = new THREE.SphereGeometry(1, n, Math.max(6, n - 3));
  const p = g.attributes.position;
  // squared off a little, like something stuffed
  for (let i = 0; i < p.count; i++) { const f = (v) => Math.sign(v) * Math.abs(v) ** 0.62; p.setXYZ(i, f(p.getX(i)) * w / 2, f(p.getY(i)) * h / 2, f(p.getZ(i)) * d / 2); }
  g.computeVertexNormals();
  g.rotateX(rx); g.translate(x, y, z);
  return g;
}

/**
 * Everything behind the glass: tub, dash, seats, wheel — and somebody at it.
 * Returns the driver as their own tray so they can get out.
 */
export function furnish(shell, S, Q, out, driver, helm) {
  const { cab, half, zAt, deck } = shell;
  if (!cab) return null;
  const C = S.cab;
  const roof = C.H;
  const zSeat = S.seat?.z !== undefined ? zAt(S.seat.z) : cab.z1 - (S.low ? 0.52 : 0.42);
  const top = (S.open ? C.yh + 0.12 : roof) - 0.1;                  // crown of the helmet
  const x = S.seat?.x ?? Math.min(0.42, (half - 0.2) * 0.52);
  const belt = deck(half * 0.8, zSeat);
  const wall = Math.min(cab.xb(zSeat) - 0.03, half - 0.12);
  const floorY = S.sill + 0.1;
  const zF = cab.z0 + 0.1; const zB = Math.max(cab.z3 + 0.12, S.bed ? zAt(S.bed.f0) + 0.15 : -99, S.cabBack !== undefined ? zAt(S.cabBack) : -99);
  const zM = (zF + zB) / 2; const L = zF - zB;
  const T = out.detail;

  // the tub: floor, door cards, bulkheads
  const plate = (w, h, d, px, py, pz, c) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(px, py, pz); T.geo(g, c); };
  plate(wall * 2, 0.02, L - 0.2, 0, floorY, zM - 0.1, 0x0f1012);
  // the cards follow the belt, which may fall away towards the nose
  const zD = cab.z0 - 0.12; const m = 6;
  for (let i = 0; i < m; i++) {
    const a = lerp(zD, zB, i / m); const b = lerp(zD, zB, (i + 1) / m);
    const w = Math.min(cab.xb(a), cab.xb(b), shell.shoulderX(a), shell.shoulderX(b)) - (S.open ? 0.075 : 0.035);
    const y = Math.min(deck(w, a), deck(w, b)) - (S.open ? 0.05 : 0.02);
    for (const s of [-1, 1]) plate(0.03, y - floorY, a - b + 0.01, s * Math.min(w, wall + 0.05), (y + floorY) / 2, (a + b) / 2, 0x2a2c30);
  }
  { const y = deck(wall * 0.6, zB) - 0.03; plate(Math.min(wall, cab.xb(zB) - 0.04) * 2, y - floorY, 0.03, 0, (y + floorY) / 2, zB, 0x141517); }

  // dashboard: a deep roll under the windscreen
  const yD = deck(0, cab.z0) - 0.005;
  const dash = pad(Math.min(wall, cab.xb(cab.z0 - 0.2) - 0.05) * 1.98, 0.24, 0.62, 0, yD - 0.135, cab.z0 - 0.26, 0.1, Q.fine ? 14 : 8);
  T.geo(dash, S.trimIn ?? 0x26282b);
  if (!Q.low) {
    // binnacle and the screen in the middle
    T.geo(pad(0.36, 0.13, 0.2, x, yD - 0.03, cab.z0 - 0.38, 0, 10), 0x141518);
    const scr = block(0.27, 0.15, 0.012, 0.012); scr.rotateX(-0.2); scr.translate(0, yD - 0.02, cab.z0 - 0.5);
    T.geo(scr, 0x0a0f14);
    // the footwell ends at a bulkhead
    plate(wall * 2, yD - floorY - 0.1, 0.02, 0, (yD - 0.1 + floorY) / 2, cab.z0 - 0.12, 0x0f1012);
    if (helm) {
      // what is lit: two dials behind the wheel and a map in the middle
      const lit = (g, px, py, pz, c, rx = 0) => { g.rotateY(Math.PI); g.rotateX(rx); g.translate(px, py, pz); out.sign.geo(g, c); };
      const zi = cab.z0 - 0.487; const yi = yD - 0.028;
      for (const s of [-1, 1]) {
        lit(new THREE.RingGeometry(0.039, 0.042, 28), x + s * 0.075, yi, zi, 0xf7f1e5);
        lit(new THREE.RingGeometry(0.031, 0.036, 20, 1, 0, s > 0 ? 3.6 : 2.2), x + s * 0.075, yi, zi, s > 0 ? 0xf5a81c : 0x10b7ac);
        const needle = new THREE.PlaneGeometry(0.003, 0.03); needle.translate(0, 0.012, 0); needle.rotateZ(s * 0.9); lit(needle, x + s * 0.075, yi, zi - 0.001, 0xd9263e);
      }
      lit(new THREE.PlaneGeometry(0.245, 0.125), 0, yD - 0.02, cab.z0 - 0.509, 0x0c2a33, -0.2);
      for (const [a, b, w, h, c] of [[-0.03, 0, 0.006, 0.12, 0x5f8f96], [0.05, 0.01, 0.005, 0.1, 0x3c666d], [0, 0.02, 0.23, 0.005, 0x5f8f96], [0, -0.03, 0.23, 0.004, 0x3c666d], [-0.03, -0.02, 0.012, 0.012, 0xf5a81c]]) lit(new THREE.PlaneGeometry(w, h).translate(a, b, 0), 0, yD - 0.02, cab.z0 - 0.511, c, -0.2);
    }
    const con = block(0.2, 0.2, Math.max(0.4, cab.z0 - 0.5 - zSeat + 0.35), 0.03); con.translate(0, floorY + 0.22, (cab.z0 - 0.5 + zSeat - 0.3) / 2);
    T.geo(con, 0x17181b);
  }

  // seats
  const hip = top - (S.low ? 0.84 : 0.93);
  const lean = S.low ? 0.42 : 0.28;
  const seatC = S.seatC ?? LEATHER;
  const chair = (sx, sz) => {
    const n = Q.fine ? 12 : 8;
    T.geo(pad(0.5, 0.17, 0.54, sx, hip - 0.07, sz + 0.06, -0.12, n), seatC);
    T.geo(pad(0.5, 0.68, 0.17, sx, hip + 0.26, sz - 0.27, -lean, n), seatC);
    T.geo(pad(0.27, 0.2, 0.1, sx, hip + 0.66, sz - 0.41, -lean, 8), seatC);
    if (Q.fine) for (const s of [-1, 1]) { T.geo(pad(0.1, 0.52, 0.2, sx + s * 0.215, hip + 0.22, sz - 0.21, -lean, 8), S.seatSide ?? seatC); T.geo(pad(0.1, 0.14, 0.44, sx + s * 0.22, hip - 0.0, sz + 0.06, -0.12, 8), S.seatSide ?? seatC); }
  };
  for (const s of S.seat?.single ? [1] : [1, -1]) chair(s * x, zSeat);
  for (let k = 1; k <= (S.rows ?? 1) - 1; k++) {
    const z = zSeat - 0.86 * k;
    if (z - 0.35 < zB) break;
    T.geo(pad(wall * 1.86, 0.17, 0.5, 0, hip - 0.05, z + 0.04, -0.1, 8), seatC);
    T.geo(pad(wall * 1.86, 0.58, 0.17, 0, hip + 0.24, z - 0.25, -0.3, 8), seatC);
    for (const s of [-1, 1]) T.geo(pad(0.25, 0.15, 0.09, s * x, hip + 0.58, z - 0.37, -0.3, 8), seatC);
  }

  // steering wheel
  const wy = Math.min(yD + 0.0, hip + 0.44); const wz = zSeat + (S.low ? 0.5 : 0.44);
  const tilt = S.wheelFlat ? 1.0 : 0.38;
  // on the car you drive it turns, so it is left standing at the origin
  const put = (g) => { if (!helm) { g.rotateX(tilt); g.translate(x, wy, wz); } return g; };
  const H = helm ?? T;
  H.geo(put(new THREE.TorusGeometry(0.175, 0.015, 6, Q.fine ? 28 : 12)), 0x0d0e10);
  if (!Q.low) {
    for (const a of [0, Math.PI, Math.PI * 1.5]) { const g = new THREE.BoxGeometry(0.16, 0.03, 0.012); g.translate(0.09, 0, 0); g.rotateZ(a); H.geo(put(g), 0x2b2e32); }
    H.geo(put(new THREE.CylinderGeometry(0.05, 0.05, 0.025, 14).rotateX(Math.PI / 2)), 0x15171a);
    T.geo(rod([x, wy, wz], [x, wy - 0.12, wz + 0.3], 0.025, 8), 0x111214);
  }

  // ---- whoever is driving
  if (driver) {
    const suit = S.suit ?? 0x23262b; const alt = S.suitAlt ?? 0xf5a81c;
    const n = Q.fine ? 14 : 8;
    const hy = top - 0.135;
    const hz = zSeat - 0.13 - (S.low ? 0.03 : 0);
    driver.geo(pad(0.44, 0.56, 0.27, x, hip + 0.22, zSeat - 0.13, -lean * 0.8, n), suit);
    const skull = new THREE.SphereGeometry(0.135, n + 4, n); skull.scale(0.92, 1, 1.08); skull.translate(x, hy, hz);
    driver.geo(skull, S.helmet ?? 0xf7f1e5);
    const visor = new THREE.SphereGeometry(0.139, n + 4, 6, Math.PI * 1.06, Math.PI * 0.88, Math.PI * 0.36, Math.PI * 0.24); visor.scale(0.93, 1, 1.09); visor.rotateY(Math.PI); visor.translate(x, hy, hz);
    driver.geo(visor, 0x0b0d10);
    if (Q.fine) { const band = new THREE.TorusGeometry(0.128, 0.012, 5, 24, Math.PI); band.rotateY(Math.PI / 2); band.translate(x, hy + 0.012, hz); driver.geo(band, alt); }
    driver.geo(new THREE.CylinderGeometry(0.06, 0.08, 0.1, 8).translate(x, hy - 0.15, hz), suit);
    for (const s of [-1, 1]) {
      const sh = [x + s * 0.2, hip + 0.4, zSeat - 0.17]; const el = [x + s * 0.27, hip + 0.2, zSeat + 0.1]; const ha = [x + s * 0.165, wy + 0.05, wz - 0.03];
      driver.geo(rod(sh, el, 0.058, 8, 0.05), suit);
      driver.geo(rod(el, ha, 0.048, 8, 0.036), suit);
      const g = new THREE.SphereGeometry(0.046, 8, 6); g.translate(...ha); driver.geo(g, alt);
      driver.geo(rod([x + s * 0.1, hip + 0.02, zSeat - 0.04], [x + s * 0.13, hip + 0.06, zSeat + 0.42], 0.085, 8, 0.065), suit);
    }
  }
  return { eye: { x, y: top - 0.115, z: zSeat + 0.06 }, wheel: { x, y: wy, z: wz, tilt } };
}

/**
 * What is bolted on afterwards: mirrors, handles, splitters, wings, pipes,
 * plates, racks, bars and signs.
 */
export function fit(shell, S, Q, out, dressed) {
  const { pool, half, noseZ, tailZ, zAt, deck, sill, cab, outline } = shell;
  const { whole, tail, nose } = dressed;
  const T = out.detail;
  const flank = (z, y) => locate(whole, z, y, 2, 1, (d, o) => d[o + 3] > 0.35);

  // ---- mirrors
  if (cab && S.mirror !== false) {
    const z = zAt(S.mirror?.f ?? S.cab.cowl) - (S.mirror?.back ?? 0.22);
    const y = deck(half * 0.9, z) + (S.mirror?.up ?? 0.1);
    const w = S.mirror?.w ?? 0.2; const h = S.mirror?.h ?? 0.13;
    const xr = cab.xb(z) + 0.06;
    const m = pad(w, h, 0.13, xr + w / 2, y, z, 0, Q.fine ? 14 : 7);
    (S.mirror?.black ? out.gloss : out.paint).geo(m, S.mirror?.black ? 0x0b0c0e : 0xffffff, true);
    if (!Q.low) {
      T.geo(rod([xr - 0.08, y - h * 0.62, z + 0.02], [xr + w * 0.45, y - h * 0.38, z], 0.018, 6), 0x121315, true);
      const g = pad(w * 0.84, h * 0.76, 0.014, xr + w / 2, y, z - 0.062, 0, 12); out.chrome.geo(g, 0xdfe5ea, true);
      out.sign.geo(pad(w * 0.5, 0.012, 0.014, xr + w * 0.68, y - 0.005, z + 0.06, 0, 6), 0xff9a1f, true);
    }
    if (S.mirror?.tall) out.detail.geo(pad(0.16, 0.36, 0.09, half + 0.14, y + 0.35, z + 0.05, 0, 8), BLACK, true);
  }

  // ---- door handles
  if (Q.gaps) {
    for (const [f0, f1] of S.doors) {
      if (S.handles === false) break;
      const z = zAt(f1) + 0.17; const yb = sill(z); const y = lerp(yb, deck(half * 0.95, z), S.handleT ?? 0.8);
      const p = flank(z, y);
      if (!p) continue;
      void f0;
      if (S.handles === 'gizli') out.gloss.geo(seat(block(0.17, 0.022, 0.006, 0.01), p, 0.001), 0x0b0c0e, true);
      else {
        const g = pad(0.19, 0.028, 0.03, 0, 0, 0.026, 0, 10); (S.handles === 'krom' ? out.chrome : out.paint).geo(seat(g, p, 0), S.handles === 'krom' ? 0xc9ced4 : 0xffffff, true);
        T.geo(seat(pad(0.1, 0.045, 0.012, 0, 0, 0, 0, 8), p, 0), 0x0d0e10, true);
      }
    }
  }

  // ---- wipers and the black strip they park on
  if (Q.gaps && cab && !S.tallScreen) {
    for (const [x0, x1, dz] of [[-0.05, 0.56, 0], [-0.5, 0.02, 0.02]]) {
      const zc = cab.z0 - 0.07;
      const at = (x) => { const w = cab.xb(zc); const z = zc - S.cab.bow * Math.min(1, Math.abs(x) / w) ** 2 * 0.95 + dz; return [x, Math.max(cab.roofY(Math.abs(x), z, w), deck(Math.abs(x), z)) + 0.014, z]; };
      T.geo(rod(at(x0 * (half / 0.92)), at(x1 * (half / 0.92)), 0.008, 5), 0x090a0b);
    }
  }

  // ---- number plates
  const plateAt = (addr, t, isTail) => {
    const y = lerp(isTail ? tail.y0 : nose.y0, isTail ? tail.y1 : nose.y1, t);
    return locate(whole, addr, y, 6, 7);
  };
  const plates = [];
  // in strips, so that they bend with whatever they are screwed to
  const bends = !Q.low || Q.gaps;
  const lift = bends && Q.low ? 0.032 : 0.018;
  const sheet = () => new THREE.PlaneGeometry(0.46, 0.1, bends ? 10 : 1, bends ? 2 : 1);
  if (S.plate !== false) {
    const f = S.face.plate ?? 0.2; const b = S.back.plate ?? 0.45;
    if (f !== null) { const p = plateAt(0.0, f, false); if (p) plates.push(seat(sheet(), { ...p, x: 0, nx: 0, ny: p.ny * 0.4 }, lift)); }
    const p = plateAt(shell.total, b, true); if (p) plates.push(seat(sheet(), { ...p, x: 0, nx: 0, ny: p.ny * 0.4 }, lift));
    if (Q.low) plates.splice(0).forEach((g) => T.geo(g, 0xe9ebee));
    for (const g of plates) { const n = g.attributes.normal; T.geo(new THREE.BoxGeometry(0.48, 0.12, 0.01, Q.low ? 1 : 10, Q.low ? 1 : 2, 1).applyMatrix4(facing(g, n, -0.014)), 0x0b0c0d); }
  }

  // ---- the badge: horns on a disc
  if (Q.gaps && S.badge !== false) {
    for (const [t, isTail] of [[S.face.badge, false], [S.back.badge, true]]) {
      if (t === undefined) continue;
      const p = plateAt(isTail ? shell.total : 0, t, isTail);
      if (!p) continue;
      const q = { ...p, x: 0, nx: 0 };
      out.chrome.geo(seat(new THREE.TorusGeometry(0.034, 0.0045, 6, 26), q, 0.006), 0xd5dade);
      T.geo(seat(new THREE.CircleGeometry(0.033, 24), q, 0.004), 0x14110f);
      const horn = new THREE.TorusGeometry(0.011, 0.0032, 5, 12, Math.PI * 1.35);
      out.chrome.geo(seat(horn.clone().rotateZ(-0.4).translate(-0.012, 0.004, 0), q, 0.007), 0xf5a81c);
      out.chrome.geo(seat(horn.rotateZ(Math.PI - 0.9 + 0.4 - 0.35).translate(0.012, 0.004, 0), q, 0.007), 0xf5a81c);
      out.chrome.geo(seat(new THREE.BoxGeometry(0.004, 0.034, 0.004), q, 0.008), 0xf5a81c);
    }
  }

  // ---- blades round the foot of the car
  const blade = (keep, outBy, y, h, colour, lift = 0) => {
    const pts = outline.filter((p) => keep(p));
    if (pts.length < 2) return;
    const t = []; const ids = [];
    const { d } = pool; void d;
    const v = (x, yy, z, nx, ny, nz) => { const i = pool.add(); const o = i * STRIDE; pool.d.set([Math.max(0, x), yy, z, nx, ny, nz, 0, 0, 0, 0, 0, 0], o); return i; };
    pts.forEach((p, k) => {
      const e = Math.min(1, k / 3, (pts.length - 1 - k) / 3 + (Math.abs(p.nx) < 0.05 ? 1 : 0));
      const o1 = outBy * Math.max(0.0, Math.max(e, p.x < 0.01 ? 1 : e));
      const X = (q) => p.x + p.nx * q; const Z = (q) => p.z + p.nz * q;
      const yy = sill(p.z) + y + lift * p.nz;
      ids.push([
        v(X(-0.12), yy + h, Z(-0.12), 0, 1, 0), v(X(o1), yy + h, Z(o1), 0, 1, 0),
        v(X(o1), yy + h, Z(o1), p.nx, 0, p.nz), v(X(o1), yy, Z(o1), p.nx, 0, p.nz),
        v(X(o1), yy, Z(o1), 0, -1, 0), v(X(-0.12), yy, Z(-0.12), 0, -1, 0)
      ]);
    });
    for (let i = 0; i < ids.length - 1; i++) {
      const a = ids[i]; const b = ids[i + 1];
      for (const [p, q] of [[0, 1], [2, 3], [4, 5]]) t.push(a[p], a[q], b[q], 1, a[p], b[q], b[p], 1);
    }
    out.detail.add(new Patch(pool, t), colour);
  };
  const sp = S.splitter;
  if (sp) blade((p) => p.z > S.axF + S.arch.r + 0.02 && p.nz > -0.1, sp.out, sp.y ?? -0.015, sp.h ?? 0.018, CARBON);
  if (S.sideBlade) blade((p) => p.nx > 0.9 && p.z < S.axF - S.arch.r - 0.03 && p.z > S.axR + S.arch.r + 0.03, S.sideBlade, -0.01, 0.02, CARBON);
  if (S.canards && Q.gaps) {
    for (const [t, l] of S.canards) {
      const p = locate(whole, half * 1.12, lerp(nose.y0, nose.y1, t), 6, 7);
      if (!p) continue;
      const g = new THREE.BoxGeometry(0.2, 0.008, 0.1); g.rotateZ(-0.24); g.translate(0, 0, 0.03);
      out.gloss.geo(seat(g, p, 0), CARBON, true); void l;
    }
  }

  // ---- diffuser
  const df = S.back.diffuser;
  if (df) {
    const y0 = sill(tailZ) - (df.drop ?? 0.012); const y1 = lerp(tail.y0, tail.y1, df.t);
    // between the pipes, never through them
    const free = Math.min(9, ...(S.back.pipes || []).filter((p) => p.a > 0.3).map((p) => p.a - 0.09 - (p.oval ? 0.03 : 0)));
    const w = half * Math.min(df.w, free);
    const n = Q.low ? 0 : df.fins;
    for (let i = 0; i < n; i++) {
      const x = lerp(-w, w, n === 1 ? 0.5 : i / (n - 1));
      const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(0.3, 0); s.lineTo(0.02, y1 - y0); s.lineTo(-0.03, y1 - y0); s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false }); g.rotateY(-Math.PI / 2); g.translate(x + 0.006, y0, tailZ + 0.035);
      out.gloss.geo(g, CARBON);
    }
  }

  // ---- pipes
  for (const g of S.back.pipes || []) {
    const y = lerp(tail.y0, tail.y1, g.t);
    const p = plateAt(shell.total - g.a * half, g.t, true) || { x: g.a * half, y, z: tailZ + 0.05 };
    const zEnd = p.z - (g.out ?? 0.03);
    const r = g.r ?? 0.042;
    const tip = new THREE.LatheGeometry([new THREE.Vector2(r * 0.86, 0.16), new THREE.Vector2(r * 0.86, 0.004), new THREE.Vector2(r * 0.93, -0.002), new THREE.Vector2(r, 0.004), new THREE.Vector2(r, 0.16)], Q.fine ? 24 : 10);
    if (g.oval) tip.scale(g.oval, 1, 1);
    tip.rotateX(Math.PI / 2); tip.translate(p.x, y, zEnd);
    out.chrome.geo(tip, g.colour ?? 0xb4b9bf, g.a > 0.02);
    const hole = new THREE.CircleGeometry(r * 0.88, 16); if (g.oval) hole.scale(g.oval, 1, 1); hole.rotateY(Math.PI); hole.translate(p.x, y, zEnd + 0.05);
    T.geo(hole, 0x030303, g.a > 0.02);
  }

  // ---- wings
  const W = S.wing;
  if (W) {
    const z = tailZ + W.in; const base = deck(half * 0.55, z);
    const y = base + W.h; const span = half * W.w;
    const foil = (c, th, camber) => {
      const s = new THREE.Shape();
      const m = 9; const up = []; const lo = [];
      for (let i = 0; i <= m; i++) { const t = i / m; const k = th * 1.9 * (Math.sqrt(t) * (1 - t) ** 0.9); const b = camber * 4 * t * (1 - t); up.push([t * c, k * 0.45 - b]); lo.push([t * c, -k - b]); }
      s.moveTo(...up[0]); for (const q of up.slice(1)) s.lineTo(...q); for (const q of lo.reverse()) s.lineTo(...q);
      return s;
    };
    const ch = W.chord ?? 0.26;
    const g = new THREE.ExtrudeGeometry(foil(ch, W.thick ?? 0.03, W.camber ?? 0.018), { depth: span * 2, steps: Q.fine ? 14 : 4, bevelEnabled: false });
    // shape x is the chord: turn it to run back from the leading edge
    g.rotateY(Math.PI / 2); g.translate(-span, 0, 0);
    const a = W.angle ?? 0.14; g.rotateX(a);
    if (W.sweep) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const q = Math.abs(p.getX(i)) / span; p.setZ(i, p.getZ(i) + W.sweep * q * q); p.setY(i, p.getY(i) - (W.droop ?? 0) * q ** 3); } g.computeVertexNormals(); }
    g.translate(0, y, z + ch * 0.5);
    const tray = W.paint ? out.paint : out.gloss; const col = W.paint ? 0xffffff : CARBON;
    tray.geo(g, col);
    if (W.plates) { const e = block(0.012, W.plates, ch * 1.18, 0.005); e.translate(span, y - W.plates * 0.12, z); tray.geo(e, col, true); }
    if (W.legs) {
      const lx = half * W.legs;
      if (W.swan) {
        const s = new THREE.Shape(); s.moveTo(0.1, -W.h - 0.03); s.lineTo(0.2, -W.h - 0.03); s.quadraticCurveTo(0.24, 0.05, 0.02, 0.07); s.lineTo(-0.08, 0.035); s.lineTo(-0.06, 0.0); s.quadraticCurveTo(0.12, 0.02, 0.1, -W.h - 0.03);
        const e = new THREE.ExtrudeGeometry(s, { depth: 0.014, bevelEnabled: false, curveSegments: 8 }); e.rotateY(-Math.PI / 2); e.translate(lx + 0.007, y, z); out.gloss.geo(e, CARBON, true);
      } else { const e = block(0.018, W.h + 0.03, ch * 0.55, 0.006); e.translate(lx, y - W.h / 2 - 0.015, z); out.gloss.geo(e, CARBON, true); }
    }
    if (W.lamp && !Q.low) { const b = new THREE.BoxGeometry(0.34, 0.014, 0.01); b.translate(0, y - 0.004 - Math.sin(a) * ch * 0.5, z - ch * 0.5 - 0.004); out.tail.geo(b, 0xd8241f); }
  }
  // a lip over the back window of a hatch
  if (S.roofLip && cab) {
    const z = cab.z2 - S.roofLip.in; const w = cab.xb(z) - cab.inAt(cab.roofY(0, z, 1) - deck(half * 0.8, z)) + 0.0;
    const y = cab.roofY(0, cab.z2, 1);
    const g = pad(w * 1.86, S.roofLip.h ?? 0.045, S.roofLip.d, 0, y - 0.0, cab.z2 - S.roofLip.d * 0.32, 0.06, Q.fine ? 16 : 8);
    (S.roofLip.black ? out.gloss : out.paint).geo(g, S.roofLip.black ? 0x0b0c0e : 0xffffff);
    if (!Q.low) { const b = new THREE.BoxGeometry(0.3, 0.014, 0.012); b.translate(0, y - 0.012, cab.z2 - S.roofLip.d * 0.8); out.tail.geo(b, 0xd8241f); }
  } else if (cab && !S.open && !W?.lamp && !Q.low) {
    const z = cab.z2 - 0.06; const b = new THREE.BoxGeometry(0.26, 0.012, 0.02); b.translate(0, cab.roofY(0, z, 1) + 0.002 - 0.02, z - 0.03); out.tail.geo(b, 0x8f1a17);
  }

  // ---- roof furniture
  const roofAt = (x, z) => cab.roofY(x, z, cab.xb(z));
  if (S.rails && cab) {
    const x = cab.xb(cab.zp) - cab.inAt(0.45) - 0.06;
    const z0 = cab.z1 - 0.18; const z1 = cab.z2 + 0.1; const y = roofAt(x, cab.zp) + 0.05;
    T.geo(rod([x, y, z0], [x, y, z1], 0.016, 8), S.rails, true);
    for (const z of [z0, (z0 + z1) / 2, z1]) T.geo(rod([x, y, z], [x, y - 0.06, z], 0.018, 6), S.rails, true);
    if (S.rack) {
      for (let i = 0; i < 6; i++) { const z = lerp(z0 - 0.1, z1 + 0.1, i / 5); T.geo(rod([-x, y + 0.05, z], [x, y + 0.05, z], 0.013, 6), 0x17181a); }
      T.geo(rod([x, y + 0.13, z0], [x, y + 0.13, z1], 0.013, 6), 0x17181a, true);
      for (const z of [z0, z1]) T.geo(rod([-x, y + 0.13, z], [x, y + 0.13, z], 0.013, 6), 0x17181a);
      const jerry = block(0.36, 0.17, 0.48, 0.03); jerry.translate(0.28, y + 0.14, (z0 + z1) / 2 - 0.2); T.geo(jerry, 0x4b5a3a);
      const box = block(0.6, 0.2, 0.7, 0.03); box.translate(-0.25, y + 0.155, (z0 + z1) / 2 + 0.1); T.geo(box, 0x25272a);
    }
  }
  if (S.fin && cab && Q.gaps) { const z = cab.z2 + 0.14; const g = new THREE.ConeGeometry(0.035, 0.07, 10); g.scale(0.55, 1, 2.0); g.translate(0, roofAt(0, z) + 0.03, z); out.paint.geo(g, 0xffffff); }
  if (S.scoop && cab) { const z = cab.z1 - 0.35; const g = pad(0.36, 0.13, 0.7, 0, roofAt(0, z) + 0.02, z, 0.05, 12); out.gloss.geo(g, CARBON); const m = new THREE.CircleGeometry(0.1, 14); m.scale(1.4, 0.5, 1); m.translate(0, roofAt(0, z) + 0.045, z + 0.335); T.geo(m, 0x020202); }
  if (S.lampBar && cab) {
    const z = cab.z1 - 0.12; const y = roofAt(0, z) + 0.11;
    T.geo(rod([-0.55, y - 0.04, z], [0.55, y - 0.04, z], 0.018, 8), BLACK);
    for (let i = 0; i < 5; i++) { const x = lerp(-0.46, 0.46, i / 4); T.geo(new THREE.CylinderGeometry(0.085, 0.07, 0.07, 16).rotateX(Math.PI / 2).translate(x, y + 0.03, z), BLACK); out.head.geo(new THREE.CircleGeometry(0.075, 16).translate(x, y + 0.03, z + 0.037), 0xfff3d6); }
  }
  if (S.taxi && cab) {
    const z = cab.zp + 0.1; const y = roofAt(0, z);
    const b = block(0.66, 0.05, 0.24, 0.02); b.translate(0, y + 0.02, z); T.geo(b, BLACK);
    const g = block(0.58, 0.14, 0.17, 0.035, 2); g.translate(0, y + 0.115, z); out.sign.geo(g, 0xffcf33);
  }
  if (S.police && cab) {
    const z = cab.zp + 0.2; const y = roofAt(0, z);
    const b = block(1.14, 0.045, 0.25, 0.02); b.translate(0, y + 0.03, z); T.geo(b, BLACK);
    for (const s of [-1, 1]) { const g = block(0.5, 0.085, 0.21, 0.03, 2); g.translate(s * 0.3, y + 0.095, z); out.sign.geo(g, s > 0 ? 0x2a5cff : 0xff2a2a); }
  }
  if (S.ac && cab) { const z = zAt(S.ac); const g = block(Math.min(1.5, half * 1.1), 0.2, 1.2, 0.06, 2); g.translate(0, roofAt(0, z) + 0.09, z); T.geo(g, 0xdcdcd6); }
  if (S.destination && cab) {
    const z = cab.z1 + 0.03; const y = S.cab.yh - 0.16;
    const g = new THREE.BoxGeometry(S.destination, 0.24, 0.05); g.translate(0, y, z + 0.045); out.sign.geo(g, 0xffa31a);
    const f = new THREE.BoxGeometry(S.destination + 0.16, 0.34, 0.05); f.translate(0, y, z + 0.02); T.geo(f, 0x07080a);
  }

  // ---- bars
  if (S.bull) {
    const y0 = sill(noseZ) - 0.05; const y1 = nose.y1 + 0.02; const z = noseZ + 0.1; const c = S.bull;
    T.geo(rod([-half * 0.62, y0 + 0.1, z], [half * 0.62, y0 + 0.1, z], 0.035, 10), c);
    T.geo(rod([half * 0.62, y0 + 0.1, z], [half * 0.88, y0 + 0.16, z - 0.24], 0.035, 10), c, true);
    T.geo(rod([half * 0.42, y0 + 0.1, z], [half * 0.36, y1, z - 0.02], 0.03, 10), c, true);
    T.geo(rod([-half * 0.36, y1, z - 0.02], [half * 0.36, y1, z - 0.02], 0.03, 10), c);
    for (const s of [-1, 1]) { T.geo(new THREE.CylinderGeometry(0.09, 0.075, 0.07, 18).rotateX(Math.PI / 2).translate(s * half * 0.2, y1 - 0.1, z + 0.03), BLACK); out.head.geo(new THREE.CircleGeometry(0.08, 18).translate(s * half * 0.2, y1 - 0.1, z + 0.067), 0xfff3d6); }
  }
  if (S.rollBar) {
    const z = zAt(S.rollBar.f); const y = S.rollBar.y; const x = S.rollBar.x; const b = deck(x, z) - 0.1; const c = S.rollBar.c ?? BLACK; const r = 0.03;
    T.geo(rod([x, b, z], [x * 0.92, y - 0.06, z], r, 10), c, true); T.geo(rod([-x * 0.86, y, z], [x * 0.86, y, z], r, 10), c); T.geo(rod([x * 0.86, y, z], [x * 0.92, y - 0.06, z], r, 10), c, true);
    if (S.rollBar.stay) T.geo(rod([x * 0.9, y - 0.05, z], [x, b, z - S.rollBar.stay], r * 0.9, 10), c, true);
  }
  if (S.hoops) for (const s of [-1, 1]) { const z = zAt(S.hoops.f); const g = new THREE.TorusGeometry(0.15, 0.022, 8, 20, Math.PI); g.scale(1, S.hoops.h / 0.15, 1); g.translate(s * half * 0.42, deck(half * 0.4, z) - 0.02, z); out.chrome.geo(g, 0xaeb4ba); }
  if (S.spare) { const w = new THREE.TorusGeometry(S.wr * 0.72, S.wr * 0.27, 10, 26); w.translate(0, S.spare, tailZ - 0.13); T.geo(w, 0x141517); const c = new THREE.CylinderGeometry(S.wr * 0.62, S.wr * 0.62, 0.1, 22).rotateX(Math.PI / 2).translate(0, S.spare, tailZ - 0.13); T.geo(c, 0x2a2d30); }
  if (S.steps) { const g = rod([half - 0.04, S.sill - 0.03, S.axF - S.arch.r - 0.1], [half - 0.04, S.sill - 0.03, S.axR + S.arch.r + 0.1], 0.04, 8); T.geo(g, 0x1a1c1e, true); }
  void BAND; void DECK; void clamp;
  return { plates };
}

/** The matrix that puts a box behind an already-placed plane. */
function facing(g, n, lift) {
  const p = g.attributes.position;
  const c = new THREE.Vector3(); for (let i = 0; i < p.count; i++) c.add(new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i))); c.divideScalar(p.count);
  const N = new THREE.Vector3(n.getX(0), n.getY(0), n.getZ(0));
  const X = new THREE.Vector3(p.getX(1) - p.getX(0), p.getY(1) - p.getY(0), p.getZ(1) - p.getZ(0)).normalize();
  const Y = new THREE.Vector3().crossVectors(N, X);
  const m = new THREE.Matrix4().makeBasis(X, Y, N);
  m.setPosition(c.x + N.x * lift, c.y + N.y * lift, c.z + N.z * lift);
  return m;
}
