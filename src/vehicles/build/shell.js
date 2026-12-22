import { clamp, lerp, smoothstep } from '../../util/math.js';
import { Pool, Patch, STRIDE, curve, softened } from './patch.js';

/** What a triangle belongs to. */
export const BAND = 1; export const DECK = 2; export const SIDE = 4; export const RAIL = 8; export const TOP = 16;

/**
 * The bare skin of a car, from a style sheet.
 *
 * Two surfaces. The lower one starts at the middle of the nose, wraps round
 * the corner, runs down the flank and closes at the middle of the tail; every
 * station of it climbs from the sill to the shoulder and then in across the
 * bonnet or the boot to the centre line. The upper one is the glasshouse:
 * side glass, roof rail, roof. Where the two meet they are cut against each
 * other, so the foot of the windscreen is a clean line.
 *
 * Only the left half is made (+X is the car's left); the other is its mirror.
 * Heights are above the road, lengths in metres, and places along the car are
 * a share of its length from the nose.
 */
export function pressShell(S, Q) {
  const { len, wid } = S;
  const noseZ = S.noseZ;
  const zAt = (f) => noseZ - f * len;
  const tailZ = noseZ - len;
  const { axF, axR, wr, arch } = S;
  const half = wid / 2;
  const pool = new Pool(Q.u * (Q.a + Q.d) * 2);

  // ------------------------------------------------------------------- plan
  const pw = curve([[tailZ, S.rearW], [axR, S.hipW], [(axF * 0.45 + axR * 0.55), 1 - S.waist], [axF, S.foreW], [noseZ, S.noseW]]);
  const dense = [];
  const quad = (n, R, z0, dir, from, to, m) => {
    for (let i = from; i <= to; i++) {
      const a = (i / m) * Math.PI / 2;
      const c = Math.cos(a); const s = Math.sin(a);
      const r = (c ** n + s ** n) ** (-1 / n);
      const z = z0 + dir * R * r * c;
      dense.push([half * pw(z) * r * s, z]);
    }
  };
  quad(S.nF, S.RF, noseZ - S.RF, 1, 0, 90, 90);
  const zf = noseZ - S.RF; const zr = tailZ + S.RR;
  for (let i = 1; i < 120; i++) { const z = lerp(zf, zr, i / 120); dense.push([half * pw(z), z]); }
  const at = dense.length;
  quad(S.nR, S.RR, zr, -1, 0, 90, 90);
  const tailPart = dense.splice(at).reverse();
  for (const p of tailPart) dense.push(p);

  const D = dense.length;
  const cum = [0];
  for (let i = 1; i < D; i++) cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  const total = cum[D - 1];
  const nrmAt = (i) => {
    const a = dense[Math.max(0, i - 2)]; const b = dense[Math.min(D - 1, i + 2)];
    let dx = b[0] - a[0]; let dz = b[1] - a[1];
    if (i < 2) { dx = 1; dz = 0; }
    if (i > D - 3) { dx = -1; dz = 0; }
    const l = Math.hypot(dx, dz) || 1;
    return [-dz / l, dx / l];
  };
  // more stations where the plan turns
  const wt = [0];
  for (let i = 1; i < D; i++) {
    const p = nrmAt(i - 1); const q = nrmAt(i);
    const turn = Math.abs(p[0] * q[1] - p[1] * q[0]);
    wt.push(wt[i - 1] + (cum[i] - cum[i - 1]) + turn * 0.62);
  }
  const outline = [];
  for (let k = 0, i = 0; k <= Q.u; k++) {
    const w = (wt[D - 1] * k) / Q.u;
    while (i < D - 2 && wt[i + 1] < w) i++;
    const t = clamp((w - wt[i]) / (wt[i + 1] - wt[i] || 1), 0, 1);
    const n0 = nrmAt(i); const n1 = nrmAt(i + 1);
    const nx = lerp(n0[0], n1[0], t); const nz = lerp(n0[1], n1[1], t);
    const l = Math.hypot(nx, nz) || 1;
    outline.push({ x: lerp(dense[i][0], dense[i + 1][0], t), z: lerp(dense[i][1], dense[i + 1][1], t), nx: nx / l, nz: nz / l, a: lerp(cum[i], cum[i + 1], t) });
  }
  outline[0].x = 0; outline[Q.u].x = 0;

  // ------------------------------------------------- the line along the side
  const deckT = softened(curve(S.deck.map(([f, y]) => [zAt(f), y]).sort((a, b) => a[0] - b[0])), tailZ - 0.1, noseZ + 0.1, S.deckSoft);
  const crown = curve(S.crown.map(([f, y]) => [zAt(f), y]).sort((a, b) => a[0] - b[0]));
  const bumps = S.bumps || [];
  /** Height of the bonnet, the shelf under the windows and the boot. */
  const deck = (x, z) => {
    const q = x / half;
    let y = deckT(z) + crown(z) * (1 - q * q);
    for (const b of bumps) y += b.h * Math.exp(-(((x - b.x * half) / b.wx) ** 2) - (((z - zAt(b.f)) / b.wz) ** 2));
    if (S.dome) y += S.dome.h * (1 - smoothstep(S.dome.x * half - S.dome.e, S.dome.x * half + S.dome.e, x)) * smoothstep(zAt(S.dome.f1), zAt(S.dome.f1) + 0.35, z) * (1 - smoothstep(zAt(S.dome.f0) - 0.35, zAt(S.dome.f0), z));
    if (S.duck) y += S.duck * smoothstep(tailZ + 0.36, tailZ + 0.05, z);
    return y;
  };
  const sill = (z) => S.sill + S.noseUp * smoothstep(axF + 0.3, noseZ, z) + S.tailUp * smoothstep(axR - 0.25, tailZ, z);

  // ------------------------------------------------ how the faces stand
  const face = (T) => curve(T);
  const iF = face(S.nose); const iR = face(S.tail);
  const tc = S.line.t;
  const iS = (t, z) => {
    let v = 0;
    if (t > tc) v += S.line.over * ((t - tc) / (1 - tc)) ** S.line.pow;
    else v += S.line.under * ((tc - t) / tc) ** 2;
    v += S.line.crease * Math.exp(-Math.abs(t - tc) / 0.055) * -1 + S.line.crease;
    // the flank is hollowed between the wheels
    const m = smoothstep(axR + arch.r * 0.9, axR + arch.r * 1.9, z) * (1 - smoothstep(axF - arch.r * 1.9, axF - arch.r * 0.9, z));
    v += S.line.scoop * m * Math.exp(-(((t - S.line.at) / 0.17) ** 2));
    return v;
  };
  const flare = (z, y) => {
    let v = 0;
    for (const [ax, k] of [[axF, S.flare[0]], [axR, S.flare[1]]]) {
      if (!k) continue;
      const d = Math.hypot(z - ax, (y - wr) * 0.96) - arch.r;
      v += k * (1 - smoothstep(0, S.flareW, d));
    }
    return v;
  };

  // ---------------------------------------------------------- the lower skin
  const rows = spread(Q.a, (t) => 1 + 3.2 * Math.exp(-(((t - tc) / 0.045) ** 2)) + 2.6 * smoothstep(0.86, 0.97, t) + 0.8 * Math.exp(-((t / 0.1) ** 2)));
  const cols = spread(Q.d, (t) => 1 + 1.1 * Math.exp(-((t / 0.12) ** 2)));
  const V = Q.a + Q.d + 1;
  const base = pool.n;
  const shoulder = [];
  for (let i = 0; i <= Q.u; i++) {
    const o = outline[i];
    const wF = smoothstep(0.3, 0.93, o.nz);
    const wR = smoothstep(0.3, 0.93, -o.nz);
    const wS = 1 - wF - wR;
    const y0 = sill(o.z);
    let y1 = deck(o.x, o.z);
    const rr = wF * S.edge[0] + wS * S.edge[1] + wR * S.edge[2];
    const inset = (t, z) => wF * iF(t) + wR * iR(t) + wS * iS(t, z);
    const top = inset(1, o.z) + rr;
    for (let k = 0; k < 4; k++) y1 = deck(Math.max(0, o.x - o.nx * top), o.z - o.nz * top);
    const h = y1 - y0;
    let sx = 0; let sz = 0;
    for (let j = 0; j <= Q.a; j++) {
      const t = rows[j];
      const y = y0 + h * t;
      let d = inset(t, o.z);
      const e = (1 - t) * h;
      if (e < rr) d += rr - Math.sqrt(Math.max(0, rr * rr - (rr - e) ** 2));
      d -= flare(o.z, y) * wS * (1 - smoothstep(0.86, 1, t));
      const x = Math.max(0, o.x - o.nx * d);
      const z = o.z - o.nz * d;
      vert(pool, i === 0 || i === Q.u ? 0 : x, y, z, o.a, y, -1, -1, -1, z);
      sx = x; sz = z;
    }
    if (i === 0 || i === Q.u) sx = 0;
    shoulder.push([sx, sz, y1]);
    for (let j = 1; j <= Q.d; j++) {
      const x = sx * (1 - cols[j]);
      vert(pool, x, deck(x, sz), sz, o.a, y1 + (sx - x), -1, -1, -1, sz);
    }
  }
  const low = grid(base, Q.u, V, (j) => (j < Q.a ? BAND : DECK));
  normals(pool, low, base, pool.n);
  for (const i of [0, Q.u]) for (let j = 0; j < V; j++) flat(pool, base + i * V + j);
  for (let i = 0; i <= Q.u; i++) flat(pool, base + i * V + V - 1);

  // shoulder width by z, for the glasshouse to stand on
  const byZ = shoulder.slice(1, -1).map(([x, z]) => [z, x]).sort((a, b) => a[0] - b[0]);
  const shoulderX = (z) => {
    if (z <= byZ[0][0]) return byZ[0][1];
    const last = byZ.length - 1;
    if (z >= byZ[last][0]) return byZ[last][1];
    let lo = 0; let hi = last;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (byZ[m][0] > z) hi = m; else lo = m; }
    return lerp(byZ[lo][1], byZ[hi][1], (z - byZ[lo][0]) / (byZ[hi][0] - byZ[lo][0] || 1));
  };

  // --------------------------------------------------------- the glasshouse
  let cab = null;
  const C = S.cab;
  if (C) {
    const z0 = zAt(C.cowl); const z1 = zAt(C.head); const zp = zAt(C.peak); const z2 = zAt(C.tail); const z3 = zAt(C.foot);
    const y0 = deck(0, z0); const y3 = deck(0, z3);
    const s0 = (C.yh - y0) / (z0 - z1); const s3 = (C.yt - y3) / (z2 - z3 || 1);
    const raw = (z) => {
      if (z >= z1) { const t = (z0 - z) / (z0 - z1); return y0 + (C.yh - y0) * t + C.bowed * 4 * t * (1 - t) * (t > 0 ? 1 : 0) + (t < 0 ? 0 : 0); }
      if (z > zp) { const t = (zp - z) / (zp - z1); return C.H - (C.H - C.yh) * Math.abs(t) ** 2; }
      if (z > z2) { const t = (zp - z) / (zp - z2); return C.H - (C.H - C.yt) * Math.abs(t) ** C.fall; }
      const t = (z - z3) / (z2 - z3);
      return y3 + (C.yt - y3) * t + C.bowedR * 4 * t * (1 - t) * (t > 0 ? 1 : 0);
    };
    const a = z3 - 0.3; const b = z0 + 0.3;
    const prof = softened(raw, a, b, C.soft, 420);
    const lean = (z) => C.bow * smoothstep(zp, z1, z) - C.bowR * smoothstep(zp, z2, z);
    const xb = (z) => (shoulderX(z) - C.shelf) * (1 - C.narrow * smoothstep(zp, z3, z) ** 1.6 - C.narrowF * smoothstep(zp, z0, z) ** 1.6);
    const roofY = (x, z, w) => {
      const q = Math.min(1.2, x / w) ** 2;
      const y = prof(z + lean(z) * q);
      return y - C.crown * q * clamp((y - deckT(z)) / 0.3, 0, 1);
    };
    const inAt = (h) => C.tum * h + C.curve * h * h;
    const upAt = (dx) => (C.curve > 1e-4 ? (Math.sqrt(C.tum * C.tum + 4 * C.curve * Math.max(0, dx)) - C.tum) / (2 * C.curve) : dx / Math.max(0.01, C.tum));
    /** The outside of the glasshouse as a height over the plan. */
    const cabY = (x, z) => {
      if (z > z0 + 0.22 || z < z3 - 0.22) return -1;
      const w = xb(z);
      if (x >= w) return -1;
      return Math.min(roofY(x, z, w), deck(w, z) + upAt(w - x));
    };

    // stations spaced along the profile, so a steep tailgate gets its share
    const st = [];
    const m = 240; let len2 = 0; const acc = [0]; const zs = [z0 + 0.12];
    for (let i = 1; i <= m; i++) {
      const z = lerp(z0 + 0.12, z3 - 0.12, i / m); const p = zs[i - 1];
      len2 += Math.hypot(z - p, prof(z) - prof(p)) * (1 + 0.4 * Math.exp(-(((z - z1) / 0.12) ** 2)) + 0.4 * Math.exp(-(((z - z2) / 0.12) ** 2)));
      acc.push(len2); zs.push(z);
    }
    for (let k = 0, i = 0; k <= Q.c; k++) { const w = (len2 * k) / Q.c; while (i < m - 1 && acc[i + 1] < w) i++; st.push(lerp(zs[i], zs[i + 1], clamp((w - acc[i]) / (acc[i + 1] - acc[i] || 1), 0, 1))); }

    const nS = Q.s; const nR = Q.r; const nT = Q.t;
    const V2 = nS + nR + nT + 1;
    const base2 = pool.n;
    for (const z of st) {
      const w = xb(z);
      const yb = deck(w, z);
      let h = Math.max(0.0, roofY(w, z, w) - yb);
      for (let k = 0; k < 6; k++) h = Math.max(0, roofY(w - inAt(h), z, w) - yb);
      const xR = w - inAt(h); const yR = yb + h;
      const rr = Math.min(C.rail, h * 0.45);
      const under = 0.03;
      // along the side to where the rail starts turning
      const hs = h - rr;
      for (let j = 0; j <= nS; j++) { const y = lerp(-under, hs, j / nS); const x = w - (y > 0 ? inAt(y) : C.tum * y); vert(pool, x, yb + y, z, 0, yb + y, y, h - y, xR - x, z); }
      const P0 = [w - inAt(hs), yb + hs];
      const x2 = Math.max(0, xR - rr); const P2 = [x2, roofY(x2, z, w)];
      for (let j = 1; j < nR; j++) {
        const t = j / nR;
        const x = (1 - t) ** 2 * P0[0] + 2 * t * (1 - t) * xR + t * t * P2[0];
        const y = (1 - t) ** 2 * P0[1] + 2 * t * (1 - t) * yR + t * t * P2[1];
        vert(pool, x, y, z, 0, y, y - yb, yR - y, xR - x, z + lean(z) * Math.min(1.2, x / w) ** 2);
      }
      for (let j = 0; j <= nT; j++) {
        const x = x2 * (1 - j / nT);
        vert(pool, x, roofY(x, z, w), z, 0, 0, roofY(x, z, w) - yb, yR - roofY(x, z, w), xR - x, z + lean(z) * Math.min(1.2, x / w) ** 2);
      }
    }
    const t = grid(base2, Q.c, V2, (j) => (j < nS ? SIDE : j < nS + nR ? RAIL : TOP));
    normals(pool, t, base2, pool.n);
    for (let i = 0; i <= Q.c; i++) flat(pool, base2 + i * V2 + V2 - 1);
    cab = { patch: new Patch(pool, t), z0, z1, zp, z2, z3, prof, xb, cabY, roofY, inAt, s0, s3 };
  }

  return { S, pool, body: new Patch(pool, low), cab, deck, sill, outline, total, shoulderX, zAt, noseZ, tailZ, half };
}

/** n+1 values from 0 to 1, closer together where `g` is large. */
function spread(n, g) {
  const m = 400; const acc = [0];
  for (let i = 1; i <= m; i++) acc.push(acc[i - 1] + g((i - 0.5) / m));
  const out = [];
  for (let k = 0, i = 0; k <= n; k++) {
    const w = (acc[m] * k) / n;
    while (i < m - 1 && acc[i + 1] < w) i++;
    out.push((i + (w - acc[i]) / (acc[i + 1] - acc[i])) / m);
  }
  out[0] = 0; out[n] = 1;
  return out;
}

function vert(pool, x, y, z, a, b, up, dn, inn, pz) {
  const o = pool.add() * STRIDE;
  const { d } = pool;
  d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = 0; d[o + 4] = 0; d[o + 5] = 0;
  d[o + 6] = a; d[o + 7] = b; d[o + 8] = up; d[o + 9] = dn; d[o + 10] = inn; d[o + 11] = pz;
}

function grid(base, U, V, kind) {
  const t = [];
  for (let i = 0; i < U; i++) {
    for (let j = 0; j < V - 1; j++) {
      const a = base + i * V + j; const b = a + V; const c = b + 1; const d = a + 1;
      const k = kind(j);
      // split along the shorter diagonal the same way everywhere
      t.push(a, b, c, k, a, c, d, k);
    }
  }
  return t;
}

function normals(pool, t, from, to) {
  const { d } = pool;
  for (let q = 0; q < t.length; q += 4) {
    const a = t[q] * STRIDE; const b = t[q + 1] * STRIDE; const c = t[q + 2] * STRIDE;
    const ex = d[b] - d[a]; const ey = d[b + 1] - d[a + 1]; const ez = d[b + 2] - d[a + 2];
    const fx = d[c] - d[a]; const fy = d[c + 1] - d[a + 1]; const fz = d[c + 2] - d[a + 2];
    const nx = ey * fz - ez * fy; const ny = ez * fx - ex * fz; const nz = ex * fy - ey * fx;
    for (const o of [a, b, c]) { d[o + 3] += nx; d[o + 4] += ny; d[o + 5] += nz; }
  }
  for (let i = from; i < to; i++) {
    const o = i * STRIDE + 3;
    const l = Math.hypot(d[o], d[o + 1], d[o + 2]);
    if (l > 1e-12) { d[o] /= l; d[o + 1] /= l; d[o + 2] /= l; } else d[o + 1] = 1;
  }
}

/** On the centre line a surface faces straight ahead, up or back. */
function flat(pool, i) {
  const o = i * STRIDE + 3;
  const { d } = pool;
  d[o] = 0;
  const l = Math.hypot(d[o + 1], d[o + 2]) || 1;
  d[o + 1] /= l; d[o + 2] /= l;
}
