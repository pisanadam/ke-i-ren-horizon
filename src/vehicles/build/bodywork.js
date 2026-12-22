import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../util/math.js';
import { Patch, Sheet, STRIDE, wall, sdPoly, smin } from './patch.js';
import { BAND, DECK, SIDE, RAIL, TOP } from './shell.js';

const BLACK = 0x0c0d0f; const PLASTIC = 0x1d1f22; const PIANO = 0x08090a;

/** The empty trays every part of the car is sorted into. */
export function sheets() {
  const s = {};
  for (const k of ['paint', 'detail', 'gloss', 'chrome', 'glass', 'lens', 'redlens', 'head', 'tail', 'sign', 'grille']) s[k] = new Sheet();
  return s;
}

/** Where on a patch the address (iu, iv) reads (u, v): position and facing. */
export function locate(patch, u, v, iu, iv, test = null) {
  const { d } = patch.pool; const { t } = patch;
  let best = null; let miss = Infinity;
  for (let q = 0; q < t.length; q += 4) {
    const a = t[q] * STRIDE; const b = t[q + 1] * STRIDE; const c = t[q + 2] * STRIDE;
    if (test && !test(d, a)) continue;
    const ax = d[a + iu]; const ay = d[a + iv];
    const bx = d[b + iu] - ax; const by = d[b + iv] - ay; const cx = d[c + iu] - ax; const cy = d[c + iv] - ay;
    const det = bx * cy - by * cx;
    if (Math.abs(det) < 1e-12) continue;
    const px = u - ax; const py = v - ay;
    const s = (px * cy - py * cx) / det; const r = (bx * py - by * px) / det;
    const m = Math.max(-s, -r, s + r - 1, 0);
    if (m < miss) {
      miss = m;
      const S = clamp(s, 0, 1); const R = clamp(r, 0, 1); const k = 1 - S - R;
      const g = (o) => d[a + o] * k + d[b + o] * S + d[c + o] * R;
      const l = Math.hypot(g(3), g(4), g(5)) || 1;
      best = { x: g(0), y: g(1), z: g(2), nx: g(3) / l, ny: g(4) / l, nz: g(5) / l };
      if (m === 0) return best;
    }
  }
  return best;
}

/** Turns a geometry made facing +Z to sit on a spot and face the way it does. */
export function seat(geo, p, lift = 0, up = null) {
  const n = new THREE.Vector3(p.nx, p.ny, p.nz);
  const u = up || new THREE.Vector3(0, 1, 0);
  const x = new THREE.Vector3().crossVectors(u, n).normalize();
  const y = new THREE.Vector3().crossVectors(n, x);
  const m = new THREE.Matrix4().makeBasis(x, y, n);
  m.setPosition(p.x + n.x * lift, p.y + n.y * lift, p.z + n.z * lift);
  return geo.applyMatrix4(m);
}

/**
 * Cuts a pressed shell into a car: arches, windows, lamps, grilles, shut
 * lines and trim, each piece sorted into the tray of its material.
 */
export function dress(shell, S, Q, out) {
  const { pool, cab, deck, half, noseZ, tailZ, zAt, total } = shell;
  let P = shell.body;
  const fine = Q.fine;
  const { axF, axR, wr, arch } = S;
  const whole = new Patch(pool, [...P.t]);

  // addresses: across the nose or the tail in half-widths, up it in shares of
  // the height between the sill and the bonnet's edge
  const nose = { y0: shell.sill(noseZ), y1: deck(half * 0.5, noseZ - 0.12) };
  const tail = { y0: shell.sill(tailZ), y1: deck(half * 0.5, tailZ + 0.05) };
  const poly = (e, pts) => pts.map(([a, t]) => [a * half, lerp(e.y0, e.y1, t)]);
  const yOf = (e, t) => lerp(e.y0, e.y1, t);
  const fA = (d, o) => d[o + 6];
  const rA = (d, o) => total - d[o + 6];

  const take = (f, kinds, h) => { if (fine && h) P.refine(f, h, kinds); const r = P.split(f, kinds); P = r[1]; return r; };
  /** A line scored round the shape: `sd` negative inside. */
  const score = (sd, g, kinds, tray = out.detail, colour = BLACK) => {
    if (!Q.gaps) return;
    const [big, rest] = P.split((d, o) => g / 2 - sd(d, o), kinds);
    const [core, ring] = big.split((d, o) => -g / 2 - sd(d, o), kinds);
    P = rest.add(core);
    tray.add(ring, colour);
  };

  // ------------------------------------------------------------ wheel arches
  const pn = arch.square;
  const ring = (ax) => (d, o) => {
    const dz = Math.abs(d[o + 2] - ax); const dy = Math.abs(d[o + 1] - wr) * (d[o + 1] < wr ? 0.6 : 1);
    return pn === 2 ? Math.hypot(dz, dy) : (dz ** pn + dy ** pn) ** (1 / pn);
  };
  const wellIn = Math.max(0.2, half - S.ww - 0.16);
  for (const ax of [axF, axR]) {
    const r = ring(ax);
    const [, , edge] = take((d, o) => (d[o + 3] > 0.25 || d[o] > half * 0.8 ? arch.r - r(d, o) : -1), BAND, 0.04);
    if (S.clad) {
      const [lip, rest] = P.split((d, o) => (d[o + 3] > 0.2 ? arch.r + S.clad.arch - r(d, o) : -1), BAND);
      P = rest;
      out.detail.add(lip, PLASTIC);
    }
    const lipIn = wall(pool, edge, 0.035, [-1, 0, 0]);
    (S.clad ? out.detail : out.paint).add(lipIn, S.clad ? PLASTIC : 0xffffff);
    // the well behind it
    const n = fine ? 18 : 8;
    // it stops at the sill, on both sides
    const phi = Math.acos(clamp((S.sill + 0.02 - wr) / (arch.r + 0.012), -0.95, 0.6));
    const g = new THREE.CylinderGeometry(arch.r + 0.012, arch.r + 0.012, half - 0.05 - wellIn, n, 1, true, -phi, phi * 2);
    g.rotateX(-Math.PI / 2); g.rotateY(Math.PI / 2);
    g.translate((half - 0.05 + wellIn) / 2, wr, ax);
    const back = new THREE.CircleGeometry(arch.r + 0.012, n, Math.PI / 2 - phi, phi * 2);
    back.rotateY(Math.PI / 2);
    back.translate(wellIn, wr, ax);
    out.detail.geo(inside(g), 0x101113, true);
    out.detail.geo(back, 0x101113, true);
  }

  // ------------------------------------------------------------- underneath
  if (Q.floor) {
    const y = S.sill + 0.03;
    const t = [];
    const ol = shell.outline.filter((_, i) => i % 3 === 0 || i === shell.outline.length - 1);
    const ids = ol.map((p) => { const e = pool.add() * STRIDE; const { d } = pool; d[e] = Math.max(0, p.x - p.nx * 0.05); d[e + 1] = shell.sill(p.z) + 0.03; d[e + 2] = p.z - p.nz * 0.05; d[e + 3] = 0; d[e + 4] = -1; d[e + 5] = 0; const k = pool.copy(e / STRIDE); pool.d[k * STRIDE] = 0; return [e / STRIDE, k]; });
    for (let i = 0; i < ids.length - 1; i++) t.push(ids[i][0], ids[i][1], ids[i + 1][1], 1, ids[i][0], ids[i + 1][1], ids[i + 1][0], 1);
    let floor = new Patch(pool, t);
    for (const ax of [axF, axR]) floor = floor.split((d, o) => Math.min(d[o] - wellIn, arch.r + 0.012 - Math.abs(d[o + 2] - ax)))[1];
    out.detail.add(floor, 0x0d0e10);
    void y;
  }

  // ------------------------------------------- the glasshouse stands on it
  const open = S.open;
  const zOpen = open ? zAt(open.back) : 0;
  if (cab) {
    const under = (d, o) => cab.cabY(d[o], d[o + 2]) - d[o + 1];
    // with no roof the hole is a cockpit, drawn as one smooth line in plan
    const pit = (g) => (d, o) => smin(cab.xb(clamp(d[o + 2], cab.z3, cab.z0)) - 0.035 - g - d[o], smin(d[o + 2] - zOpen - g, cab.z0 - 0.26 - g - d[o + 2], 0.05), 0.1);
    const f = open ? pit(0) : under;
    if (fine) P.refine(f, open ? 0.05 : 0.07, DECK);
    let edge;
    [, P, edge] = P.split(f, DECK);
    if (open) {
      out.detail.add(wall(pool, edge, 0.14, [0, -1, 0]), 0x141517);
      if (Q.gaps) { const [trim, rest] = P.split(pit(-0.022), DECK); P = rest; out.detail.add(trim, 0x1a1b1e); }
    }
    let G = cab.patch;
    const on = (d, o) => d[o + 1] - deck(d[o], d[o + 2]);
    if (fine) G.refine(on, 0.07);
    [G] = G.split(on);
    const C = S.cab;
    const w = C.dlo;

    // ---- windscreen and back window
    const front = (g) => (d, o) => smin(d[o + 10] - w.post - g, smin(cab.z0 - w.sill - g - d[o + 11], d[o + 11] - cab.z1 - w.head - g, 0.05), 0.07);
    const raked = (g) => (d, o) => smin(d[o + 10] - w.postR - g, smin(cab.z2 - w.headR - g - d[o + 11], d[o + 11] - cab.z3 - w.sillR - g, 0.05), 0.07);
    // a van's back is a wall: along the car there is nothing to measure the
    // window by, so it goes by height
    const foot = deck(0, cab.z3);
    const upright = (g) => (d, o) => smin(d[o + 10] - w.postR - g, smin(smin(C.yt - w.headR - g - d[o + 1], d[o + 1] - foot - w.sillR - 0.05 - g, 0.05), (cab.z2 + 0.01 - d[o + 11]) * 6, 0.02), 0.07);
    const rear = cab.z2 - cab.z3 < w.headR + w.sillR + 0.1 && C.yt - foot > 0.7 ? upright : raked;
    const pane = (f, frit) => {
      if (fine) G.refine(f(0), 0.05, TOP | RAIL);
      let gl;
      if (Q.gaps && frit) {
        let rim;
        [gl, G] = G.split(f(0), TOP | RAIL);
        [gl, rim] = gl.split(f(frit), TOP | RAIL);
        out.gloss.add(rim, PIANO);
      } else [gl, G] = G.split(f(0), TOP | RAIL);
      return gl;
    };
    const ws = pane(front, 0.03);
    const TINT = 0x1c262b;
    out.glass.add(ws, 0x26343a);
    if (!open && w.rear !== false) {
      const back = pane(rear, 0.025);
      if (S.louvre && Q.gaps) {
        out.gloss.add(back, PIANO);
        louvres(cab, S, out);
      } else out.glass.add(back, TINT);
    }
    if (S.sunroof && Q.gaps) {
      const [pan, rest2] = G.split((d, o) => smin(d[o + 10] - 0.06, smin(cab.z1 - S.sunroof[0] - d[o + 11], d[o + 11] - cab.z2 - S.sunroof[1], 0.04), 0.05), TOP | RAIL);
      out.gloss.add(pan, PIANO); G = rest2;
    }

    // ---- the side windows, one opening with a dark post across it
    const zB = w.b === undefined ? null : zAt(w.b);
    if (!open) {
      const zr = zAt(w.back); const zf = zAt(w.front);
      const dlo = (g) => (d, o) => {
        const { sideTop } = w;
        const up = d[o + 8]; const z = d[o + 2];
        const kick = w.kick ? w.kick * smoothstep(zr + 0.35, zr, z) : 0;
        let f = smin(up - w.low - kick - g, d[o + 9] - sideTop - g, 0.05);
        f = smin(f, (z - zr - w.rake * up) * w.rk - g, w.round);
        f = smin(f, (zf - w.rakeF * up - z) * w.rkF - g, 0.05);
        return f;
      };
      if (fine) G.refine(dlo(0), 0.045, SIDE | RAIL);
      let gl;
      [gl, G] = G.split(dlo(0), SIDE | RAIL);
      if (Q.gaps) {
        let rim;
        [gl, rim] = gl.split(dlo(w.trim), SIDE | RAIL);
        (S.brightTrim ? out.chrome : out.gloss).add(rim, S.brightTrim ? 0xc9ced4 : PIANO);
      }
      for (const [f, k] of [[w.b, w.bw], [w.c, w.cw]]) {
        if (f === undefined) continue;
        const z = zAt(f);
        let post;
        [post, gl] = gl.split((d, o) => k / 2 - Math.abs(d[o + 2] - z - w.lean * d[o + 8]));
        out.gloss.add(post, PIANO);
      }
      out.glass.add(gl, TINT);
      void zB;
    } else {
      // only the frame of the windscreen stays up
      [G] = G.split((d, o) => d[o + 11] - cab.z1 + 0.03);
    }

    // ---- what is left is roof and pillars
    if (S.roof === 'siyah') out.gloss.add(G, PIANO);
    else if (S.posts === 'siyah') {
      const [top, posts] = G.split((d, o) => Math.min(cab.z1 + 0.03 - d[o + 11], d[o + 11] - cab.z2 + 0.03, d[o + 10] + 0.05));
      out.paint.add(top); out.gloss.add(posts, PIANO);
    } else out.paint.add(G);
    if (Q.floor) out.detail.add(G.offset(-0.014, true), 0x5d5f63);
  }

  // --------------------------------------------------------------- the face
  const slot = (e, addr, g) => {
    const p = poly(e, g.p);
    const r = (g.r ?? 0.05) * half;
    const f = (d, o) => r - sdPoly(p, addr(d, o), d[o + 7]);
    const [H, , edge] = take(f, BAND | DECK, g.h ?? 0.03);
    return { H, edge, p, r, f };
  };
  const mesh = (d, o) => [d[o + 6] * 1, d[o + 7]];

  const mouth = (e, addr) => (g) => {
    const { H, edge, f } = slot(e, addr, g);
    if (!H.t.length) return;
    if (Q.low) { out.detail.add(H, g.colour ?? BLACK); return; }
    if (g.rim) {
      const [core, rim] = H.split((d, o) => f(d, o) - g.rim);
      (g.rimTray ? out[g.rimTray] : out.chrome).add(rim.offset(0.004), g.rimColour ?? 0xc6cad0);
      core.t.length = core.t.length;
      H.t = core.t;
    }
    out.detail.add(wall(pool, edge, g.depth ?? 0.05), g.wall ?? PLASTIC);
    const back = H.offset(-(g.depth ?? 0.05));
    if (g.flush) { out[g.flush].add(H, g.colour ?? PIANO); return; }
    out.grille.add(back, g.colour ?? 0xffffff, mesh);
    if (g.bars) {
      const y0 = Math.min(...g.p.map((q) => q[1])) - 0.05; const y1 = Math.max(...g.p.map((q) => q[1])) + 0.05;
      const lay = H.offset(-(g.depth ?? 0.05) * 0.4);
      for (let i = 0; i < g.bars; i++) {
        const y = yOf(e, lerp(y0, y1, (i + 0.5) / g.bars));
        const b = (g.barH ?? 0.012) / 2;
        lay.refine((d, o) => b - Math.abs(d[o + 7] - y), 0.05);
        const [hi] = lay.split((d, o) => b - d[o + 7] + y);
        const [bar] = hi.split((d, o) => b + d[o + 7] - y);
        out[g.barTray ?? 'chrome'].add(bar, g.barColour ?? 0xb9bec5);
      }
    }
    if (g.posts) {
      const lay = H.offset(-(g.depth ?? 0.05) * 0.4);
      for (let i = 0; i < g.posts; i++) {
        const a = lerp(0, half * Math.max(...g.p.map((q) => q[0])), (i + (g.p.some((q) => q[0] <= 0) ? 0 : 0.5)) / g.posts);
        const [l] = lay.split((d, o) => (g.barH ?? 0.014) / 2 - d[o + 6] + a);
        const [bar] = l.split((d, o) => (g.barH ?? 0.014) / 2 + d[o + 6] - a);
        out[g.barTray ?? 'chrome'].add(bar, g.barColour ?? 0xb9bec5);
      }
    }
  };
  (S.face.mouths || []).forEach(mouth(nose, fA));
  (S.back.mouths || []).forEach(mouth(tail, rA));

  // ---- headlamps
  for (const g of S.face.lamps) {
    const { H, edge, p, r } = slot(nose, fA, { h: 0.022, ...g });
    if (!H.t.length) continue;
    if (Q.low) { out.head.add(H, 0xfff3d6); continue; }
    const depth = g.depth ?? 0.045;
    out.lens.add(H.offset(0.001), 0xffffff);
    out.detail.add(wall(pool, edge, depth), 0x232629);
    const back = H.offset(-depth);
    out.detail.add(back, g.bowl ?? 0x111214);
    drl(H, g, p, r, nose, out);
    for (const [a, t, rad] of g.eyes || []) eye(H.offset(-depth * 0.55), a * half, yOf(nose, t), rad, out, Q, g.eyeRing);
  }

  // ---- tail lamps
  for (const g of S.back.lamps) {
    const { H, edge, p, r } = slot(tail, rA, { h: 0.022, ...g });
    if (!H.t.length) continue;
    if (Q.low) { out.tail.add(H, 0xd8241f); continue; }
    const depth = g.depth ?? 0.03;
    out.redlens.add(H.offset(0.001), g.smoke ? 0x2a1112 : 0x8a1013);
    out.detail.add(wall(pool, edge, depth), 0x1a0b0c);
    const back = H.offset(-depth);
    out.detail.add(back, 0x24090a);
    const lay = H.offset(-depth * 0.5);
    const addr = (d, o) => sdPoly(p, rA(d, o), d[o + 7]) - r;
    const cutTail = (fn) => { lay.refine(fn, 0.016); const [x] = lay.split(fn); out.tail.add(x, 0xd8241f); };
    if (g.light === 'halka') { cutTail((d, o) => 0.012 - Math.abs(addr(d, o) + 0.024)); }
    else if (g.light === 'serit') { const y = yOf(tail, g.ly); cutTail((d, o) => Math.min((g.lh ?? 0.022) / 2 - Math.abs(d[o + 7] - y), -addr(d, o) - 0.008)); }
    else if (g.light === 'bloklar') { const n = g.n ?? 3; const a0 = Math.min(...g.p.map((q) => q[0])) * half - r; const a1 = Math.max(...g.p.map((q) => q[0])) * half + r; const w = (a1 - a0) / n; for (let i = 0; i < n; i++) { const m = a0 + w * (i + 0.5); cutTail((d, o) => Math.min(w * 0.34 - Math.abs(rA(d, o) - m), -addr(d, o) - 0.012)); } }
    else cutTail((d, o) => -addr(d, o) - 0.012);
    for (const [a, t, rad] of g.eyes || []) {
      const at = locate(lay, total - a * half, yOf(tail, t), 6, 7);
      if (at) { out.tail.geo(seat(new THREE.TorusGeometry(rad, rad * 0.24, 6, 22), at, 0.004), 0xd8241f, true); out.tail.geo(seat(new THREE.CircleGeometry(rad * 0.4, 12), at, 0.004), 0xd8241f, true); }
    }
  }

  // --------------------------------------------------------- lower trim
  if (S.clad && S.clad.low) {
    const [x, rest] = P.split((d, o) => shell.sill(d[o + 2]) + S.clad.low - d[o + 1], BAND);
    P = rest; out.detail.add(x, PLASTIC);
  }
  if (S.under) {
    // a black valance at each end
    for (const [e, addr, t] of [[nose, fA, S.under[0]], [tail, rA, S.under[1]]]) {
      if (!t) continue;
      const y = yOf(e, t);
      const reach = half * 1.32;
      const [x, rest] = P.split((d, o) => smin(y - d[o + 1], reach - addr(d, o), 0.1), BAND);
      P = rest; out.detail.add(x, 0x141517);
    }
  }
  if (S.skirt) {
    const [x, rest] = P.split((d, o) => Math.min(shell.sill(d[o + 2]) + S.skirt - d[o + 1], d[o + 3] - 0.5), BAND);
    P = rest; out.gloss.add(x, PIANO);
  }

  // ------------------------------------------------------------- side inlets
  for (const g of S.vents || []) {
    const p = g.p.map(([f, t]) => { const z = zAt(f); return [z, lerp(shell.sill(z), deck(half * 0.95, z), t)]; });
    const f = (d, o) => (d[o + 3] > 0.3 ? g.r - sdPoly(p, d[o + 2], d[o + 1]) : -1);
    const [H, , edge] = take(f, BAND, 0.03);
    if (Q.low) { out.detail.add(H, BLACK); continue; }
    out.detail.add(wall(pool, edge, g.depth ?? 0.09, [-0.75, 0, g.back ? 0.66 : -0.66]), g.paint ? 0x1d1f22 : 0x101113);
    out.detail.add(H.shift(-(g.depth ?? 0.09) * 0.75, 0, (g.back ? 0.66 : -0.66) * (g.depth ?? 0.09)), 0x050606);
  }
  // ---- and vents in the bonnet
  for (const g of S.hoodVents || []) {
    const p = g.p.map(([x, f]) => [x * half, zAt(f)]);
    const f = (d, o) => g.r - sdPoly(p, d[o], d[o + 2]);
    const [H, , edge] = take(f, DECK, 0.025);
    if (Q.low) { out.detail.add(H, BLACK); continue; }
    out.detail.add(wall(pool, edge, 0.04, [0, -1, 0]), 0x1b1d20);
    out.grille.add(H.shift(0, -0.035, 0), 0xffffff, (d, o) => [d[o], d[o + 2]]);
  }

  // ------------------------------------------------------------- the load bed
  if (S.bed) {
    const zb0 = zAt(S.bed.f0); const zb1 = zAt(S.bed.f1); const wx = half - S.bed.rim;
    const [, , edge] = take((d, o) => smin(wx - d[o], Math.min(zb0 - d[o + 2], d[o + 2] - zb1), 0.04), DECK, 0.05);
    out.paint.add(wall(pool, edge, S.bed.deep, [0, -1, 0]));
    const y = deck(half * 0.5, (zb0 + zb1) / 2) - S.bed.deep + 0.02;
    const g = new THREE.BoxGeometry(wx * 2, 0.03, zb0 - zb1); g.translate(0, y, (zb0 + zb1) / 2);
    out.detail.geo(g, 0x26282b);
    if (fine) for (let i = -4; i <= 4; i++) { const r = new THREE.BoxGeometry(0.05, 0.02, zb0 - zb1 - 0.05); r.translate((i / 4.6) * wx, y + 0.02, (zb0 + zb1) / 2); out.detail.geo(r, 0x1c1e20); }
  }

  // -------------------------------------------------------------- shut lines
  if (Q.gaps) {
    const G = Q.gap;
    for (const [f0, f1] of S.doors) {
      const z0 = zAt(f0); const z1 = zAt(f1);
      const r = 0.05;
      const low = S.doorLow;
      const sd = (d, o) => {
        if (d[o + 3] < 0.1) return 1;
        const z = d[o + 2]; const y = d[o + 1];
        const lowY = shell.sill(z) + low;
        let s = -smin(smin(z0 + S.doorRake * (y - S.sill) * 0.0 - z, z - z1, r), y - lowY, r * 1.6);
        for (const ax of [axF, axR]) s = Math.max(s, arch.r + 0.05 - Math.hypot(z - ax, y - wr));
        return s;
      };
      score(sd, G, BAND | DECK);
    }
    const H = S.hood;
    if (H) {
      const zc = zAt(H.f1); const zn = noseZ - H.lead;
      const wAt = (z) => half * lerp(H.w1, H.w0, clamp((z - zc) / (zn - zc), 0, 1));
      score((d, o) => (d[o + 5] < -0.5 || d[o + 2] < zc - 0.3 ? 1 : -smin(smin(wAt(d[o + 2]) - d[o], d[o + 2] - zc, 0.08), zn - (H.bow ?? 0.12) * (d[o] / half) ** 2 - d[o + 2], 0.05)), G, DECK);
    }
    const T = S.boot;
    if (T) {
      const zc = zAt(T.f0); const yl = yOf(tail, T.low);
      score((d, o) => {
        if (d[o + 2] > axR + 0.2) return 1;
        const on = Math.abs(d[o + 7] - d[o + 1]) > 1e-4;       // on the lid, not the panel below it
        return -smin(smin(T.w * half - (on ? d[o] : rA(d, o)), on ? zc - d[o + 2] : 1, 0.05), d[o + 1] - yl, 0.06);
      }, G, BAND | DECK);
    }
    if (S.fuel) {
      const z = zAt(S.fuel[0]); const y = lerp(shell.sill(z), deck(half, z), S.fuel[1]);
      const f = (d, o) => (d[o + 3] < 0.3 ? 1 : (Math.abs(d[o + 2] - z) ** 3 + Math.abs(d[o + 1] - y) ** 3) ** (1 / 3) - 0.075);
      if (fine) P.refine((d, o) => -f(d, o), 0.018, BAND);
      score(f, G * 0.7, BAND);
    }
    // the line where the bumpers meet the wings
    for (const [e, addr, cutT, aIn] of [[nose, fA, S.bumper[0], 0.9], [tail, rA, S.bumper[1], 0.9]]) {
      if (!cutT) continue;
      const y = yOf(e, cutT);
      const z = e === nose ? axF : axR;
      score((d, o) => { if (addr(d, o) < aIn * half) return 1; const q = Math.abs(d[o + 2] - z); return q > arch.r + 0.6 || (e === nose ? d[o + 2] < z : d[o + 2] > z) ? 1 : d[o + 1] - y; }, G, BAND);
    }
  }

  // ---------------------------------------------------------------- liveries
  let skin = [P];
  for (const L of S.livery || []) {
    const kinds = L.kinds ?? 255;
    const f = L.f(shell, S);
    if (fine) skin[0].refine(f, 0.06, kinds);
    // On the traffic's big panels a narrow stripe falls between the corners,
    // so there each edge of it is cut on its own.
    const cuts = !fine && L.edges ? L.edges : [f];
    const next = [];
    for (let x of skin) {
      for (const c of cuts) { const [on, off] = x.split(c, kinds); next.push(off); x = on; }
      out.gloss.add(x, L.colour);
    }
    skin = next;
  }

  for (const p of skin) out.paint.add(p);
  return { whole, nose, tail, yOf, wellIn };
}

/** Wells and the like are looked at from inside. */
function inside(g) {
  const i = g.index.array;
  for (let k = 0; k < i.length; k += 3) { const t = i[k + 1]; i[k + 1] = i[k + 2]; i[k + 2] = t; }
  const n = g.attributes.normal;
  for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
  return g;
}

/** The signature: a line of light along one edge of the lamp. */
function drl(H, g, p, r, nose, out) {
  if (g.drl === false) return;
  const lay = H.offset(-(g.depth ?? 0.045) * 0.3);
  const w = g.dw ?? 0.013;
  const edge = (d, o) => sdPoly(p, d[o + 6], d[o + 7]) - r;   // negative inside
  const xs = p.map((q) => q[0]); const ys = p.map((q) => q[1]);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2; const my = (Math.min(...ys) + Math.max(...ys)) / 2;
  const [cx, cy] = { alt: [0, -1], ust: [0, 1], dis: [1, 0], ic: [-1, 0], halka: [0, 0], L: [0.7, -0.7], kanca: [-0.7, -0.7], kas: [0.5, 0.86] }[g.drl ?? 'alt'];
  const span = Math.max(...xs) - Math.min(...xs) + r * 2; const tall = Math.max(...ys) - Math.min(...ys) + r * 2;
  const f = (d, o) => {
    const e = edge(d, o) + (g.dIn ?? 0.012);
    let v = w - Math.abs(e + w);
    if (cx || cy) v = Math.min(v, (((d[o + 6] - mx) / span) * cx + ((d[o + 7] - my) / tall) * cy + (g.dk ?? -0.04)) * 0.3);
    return v;
  };
  lay.refine(f, 0.014);
  const [x] = lay.split(f);
  out.sign.add(x, 0xf2f6ff);
}

/** A projector: bright pupil, dark barrel, thin bright ring. */
function eye(layer, a, y, r, out, Q, ringColour = 0x9aa1a9) {
  const at = locate(layer, a, y, 6, 7);
  if (!at) return;
  // projectors look down the road, not along the wing
  const l = Math.hypot(at.nx * 0.35, at.nz + 0.6) || 1;
  const p = { ...at, nx: (at.nx * 0.35) / l, ny: 0, nz: (at.nz + 0.6) / l };
  out.chrome.geo(seat(new THREE.TorusGeometry(r, r * 0.13, 6, 24), p, 0.004), ringColour, true);
  out.detail.geo(seat(new THREE.CylinderGeometry(r * 0.96, r * 0.8, r, 20, 1, true).rotateX(Math.PI / 2), p, -r * 0.4), 0x090a0b, true);
  const dome = new THREE.SphereGeometry(r * 0.74, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42);
  dome.rotateX(Math.PI / 2); dome.translate(0, 0, -r * 0.55);
  out.head.geo(seat(dome, p, 0), 0xfff3d6, true);
}

/** Slats over a mid-mounted engine. */
function louvres(cab, S, out) {
  const n = 6;
  for (let i = 0; i < n; i++) {
    const z = lerp(cab.z2 - 0.05, cab.z3 + 0.1, (i + 0.5) / n);
    const w = cab.xb(z);
    const y = cab.roofY(0, z, w);
    const wide = (w - cab.inAt(y - 0.75 > 0 ? 0.1 : 0) - 0.16) * 2;
    const slope = (cab.roofY(0, z + 0.05, w) - cab.roofY(0, z - 0.05, w)) / 0.1;
    const g = new THREE.BoxGeometry(Math.max(0.3, wide), 0.018, 0.13);
    g.rotateX(-Math.atan(slope) * 0.45);
    g.translate(0, y + 0.02, z);
    out.gloss.geo(g, PIANO);
  }
}
