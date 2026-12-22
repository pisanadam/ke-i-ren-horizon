import * as THREE from 'three';
import { Sheet } from './patch.js';

const V2 = (x, y) => new THREE.Vector2(x, y);

/**
 * One wheel, axle along X, face towards +X.
 *
 * Returned in two pieces: rubber and iron behind it (`tyre`), and the bright
 * metal (`rim`). `size` 0 is a disc for a car across the square; 2 is the one
 * you walk round in the garage.
 */
export function buildWheel(R, W, size, rim = {}) {
  const tyre = new Sheet();
  const metal = new Sheet();
  const colour = rim.colour ?? 0xb9bec6;
  const hw = W / 2;
  const big = rim.big ?? 0.7;                    // how much of the wheel is rim
  const rr = R * big;
  const seg = [9, 20, 34][size];

  if (size === 0) {
    const t = new THREE.CylinderGeometry(R, R, W, seg); t.rotateZ(Math.PI / 2);
    tyre.geo(t, 0x131416);
    const f = new THREE.CylinderGeometry(rr, rr, 0.01, seg); f.rotateZ(Math.PI / 2); f.translate(hw, 0, 0);
    const c = new THREE.Color(colour).multiplyScalar(0.62);
    metal.geo(f, c.getHex());
    const h = new THREE.CylinderGeometry(rr * 0.42, rr * 0.42, 0.012, 6); h.rotateZ(Math.PI / 2); h.translate(hw + 0.004, 0, 0);
    metal.geo(h, 0x1a1c1f);
    return { tyre, rim: metal };
  }

  // ---- the tyre: a bulged wall, a square shoulder and grooves
  const sh = Math.min(0.03, W * 0.14);
  const p = [V2(rr * 0.99, -hw * 0.86), V2(rr + (R - rr) * 0.3, -hw * 1.0), V2(rr + (R - rr) * 0.62, -hw * 1.015), V2(R - sh * 0.75, -hw * 0.94), V2(R - sh * 0.2, -hw * 0.86), V2(R, -hw + sh * 1.35)];
  if (size === 2) for (const g of [-0.42, 0, 0.42]) { const x = g * hw; p.push(V2(R, x - 0.007), V2(R - 0.008, x - 0.005), V2(R - 0.008, x + 0.005), V2(R, x + 0.007)); }
  const mirror = p.slice(0, 6).reverse().map((q) => V2(q.x, -q.y));
  const lathe = new THREE.LatheGeometry([...p, ...mirror], seg + 4);
  lathe.rotateZ(-Math.PI / 2);
  tyre.geo(lathe, 0x141517);
  if (rim.stripe && size === 2) {
    const b = new THREE.RingGeometry(rr + (R - rr) * 0.42, rr + (R - rr) * 0.56, 48, 1); b.rotateY(Math.PI / 2); b.translate(hw * 1.02, 0, 0);
    tyre.geo(b, rim.stripe);
  }

  // ---- the barrel, open at the front, and its lip
  const depth = rim.style === 'dish' ? 0.62 : rim.style === 'steel' ? 0.3 : 0.2;     // how far in the face sits
  const inner = rr * 0.9;
  const barrel = new THREE.LatheGeometry([V2(rr * 1.0, -hw * 0.9), V2(inner, -hw * 0.75), V2(inner * 0.985, hw * 0.55), V2(rr * 0.965, hw * 0.86), V2(rr * 0.985, hw * 0.955), V2(rr * 1.015, hw * 0.94), V2(rr * 1.01, hw * 0.86)], seg);
  barrel.rotateZ(-Math.PI / 2);
  // seen from inside as well
  metal.geo(barrel, colour);
  const inn = new THREE.LatheGeometry([V2(rr * 0.965, hw * 0.86), V2(inner * 0.985, hw * 0.55), V2(inner, -hw * 0.75)], seg);
  inn.rotateZ(-Math.PI / 2);
  metal.geo(inn, new THREE.Color(colour).multiplyScalar(0.62).getHex());

  // ---- brake disc
  if (size === 2 || !rim.closed) {
    const disc = new THREE.CylinderGeometry(rr * 0.8, rr * 0.8, 0.026, seg); disc.rotateZ(Math.PI / 2); disc.translate(-hw * 0.05, 0, 0);
    metal.geo(disc, rim.ceramic ? 0x55575a : 0xb4b9be);
    const bell = new THREE.CylinderGeometry(rr * 0.4, rr * 0.46, 0.06, 16); bell.rotateZ(-Math.PI / 2); bell.translate(hw * 0.1, 0, 0);
    tyre.geo(bell, 0x2a2c2f);
    const back = new THREE.CircleGeometry(inner, 20); back.rotateY(Math.PI / 2); back.translate(-hw * 0.6, 0, 0);
    tyre.geo(back, 0x0a0b0c);
  }

  // ---- the face
  const xf = hw * (1 - depth);                   // where spokes meet the lip
  const xh = xf - (rim.concave ?? 0.25) * hw;    // and where they meet the hub
  if (rim.style === 'steel') {
    const cap = new THREE.LatheGeometry([V2(inner * 0.995, xf), V2(inner * 0.8, xf + 0.012), V2(inner * 0.5, xf - 0.004), V2(inner * 0.24, xf + 0.02), V2(0.001, xf + 0.026)].reverse(), seg);
    cap.rotateZ(-Math.PI / 2);
    metal.geo(flipIf(cap), colour);
    const n = rim.spokes ?? 9;
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; const s = new THREE.CylinderGeometry(rr * 0.075, rr * 0.075, 0.008, 8); s.rotateZ(Math.PI / 2); s.translate(xf + 0.012, Math.cos(a) * rr * 0.66, Math.sin(a) * rr * 0.66); tyre.geo(s, 0x0c0d0e); }
    return { tyre, rim: metal };
  }
  const n = rim.spokes ?? 5;
  const fork = rim.fork ?? 0;                    // twin or Y spokes: half-gap at the lip, radians
  const wide = (rim.wide ?? (0.62 / Math.sqrt(n))) * rr;
  const twist = rim.twist ?? 0;
  const steps = size === 2 ? 5 : 2;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2 + 0.2;
    for (const f of fork ? [-1, 1] : [0]) {
      const line = [];
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const r = rr * 0.16 + (inner * 1.0 - rr * 0.16) * t;
        const split = Math.max(0, (t - (rim.forkAt ?? 0)) / (1 - (rim.forkAt ?? 0)));
        const a = a0 + f * fork * split + twist * t;
        const w = wide * (fork ? 0.46 : 0.62) * (1 - (rim.taper ?? 0.25) * Math.sin(Math.min(1, t * 1.1) * Math.PI * 0.85));
        line.push({ r, a, w: w / 2, x: xh + (xf - xh) * t ** 1.6, h: hw * 0.13 });
      }
      metal.geo(spoke(line), colour);
    }
  }
  const hub = new THREE.LatheGeometry([V2(0.001, xh + 0.012), V2(rr * 0.12, xh + 0.01), V2(rr * 0.2, xh - 0.002), V2(rr * 0.23, xh - 0.03), V2(rr * 0.23, xh - 0.08)], Math.max(12, seg / 2));
  hub.rotateZ(-Math.PI / 2);
  metal.geo(flipIf(hub), colour);
  if (size === 2) {
    const cap = new THREE.CylinderGeometry(rr * 0.085, rr * 0.085, 0.01, 16); cap.rotateZ(Math.PI / 2); cap.translate(xh + 0.014, 0, 0);
    tyre.geo(cap, 0xf5a81c);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; const nut = new THREE.CylinderGeometry(rr * 0.022, rr * 0.022, 0.018, 6); nut.rotateZ(Math.PI / 2); nut.translate(xh + 0.006, Math.cos(a) * rr * 0.155, Math.sin(a) * rr * 0.155); tyre.geo(nut, 0x4a4d51); }
  }
  return { tyre, rim: metal };
}

/** A lathe turned the wrong way round faces inwards; put it right. */
function flipIf(g) {
  const n = g.attributes.normal;
  let s = 0;
  for (let i = 0; i < n.count; i++) s += n.getX(i);
  if (s < 0) {
    const a = g.index.array;
    for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
    for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  }
  return g;
}

/** A bar with a crowned face, bent along `line` of {r, a, w, x, h}. */
function spoke(line) {
  const sec = [[-1, 0], [-0.62, 1], [0.62, 1], [1, 0], [0.8, -1.4], [-0.8, -1.4]];
  const pos = []; const idx = [];
  for (const p of line) {
    const c = Math.cos(p.a); const s = Math.sin(p.a);
    for (const [u, v] of sec) { const t = u * p.w; pos.push(p.x + v * p.h, c * p.r - s * t, s * p.r + c * t); }
  }
  const m = sec.length;
  for (let i = 0; i < line.length - 1; i++) for (let j = 0; j < m; j++) { const a = i * m + j; const b = i * m + ((j + 1) % m); idx.push(a, b, b + m, a, b + m, a + m); }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g = g.toNonIndexed();
  g.computeVertexNormals();
  // make sure it faces out
  const q = g.attributes.position; const nn = g.attributes.normal; let e = 0;
  for (let i = 0; i < 18; i++) e += nn.getX(i) * (q.getX(i) - line[0].x);
  void e;
  return g;
}

/** The caliper hangs on the upright and does not turn with the wheel. */
export function buildCaliper(R, W, colour, big = 0.7) {
  const s = new Sheet();
  const rr = R * big;
  const r0 = rr * 0.52; const r1 = rr * 0.88; const a0 = 0.62; const a1 = 1.62;
  const shape = new THREE.Shape();
  shape.absarc(0, 0, r1, a0, a1, false);
  shape.absarc(0, 0, r0, a1, a0, true);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -0.035);
  g.rotateY(Math.PI / 2);
  g.translate(-W * 0.02, 0, 0);
  s.geo(g, colour);
  return s;
}
