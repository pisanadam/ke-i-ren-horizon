import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lerp, clamp, smoothstep } from '../util/math.js';
import { QUALITY as TIER } from '../quality.js';
import { addPaintFlakes, tyreMaterial, contactShadow, lampHalo } from './carLook.js';

/** Clear-coated paint on the player's car, where the device can carry it. */
const RICH_PAINT = TIER.tier !== 'mobile';

/**
 * Procedural car bodies.
 *
 * Rather than bolting boxes together, each body is a *lofted surface*: a
 * rounded cross-section is swept from the tail to the nose while its width,
 * sill and belt line vary along the way. That gives curved flanks, a domed
 * roof and — because the sill follows a circle over each axle — proper round
 * wheel arches. Neighbouring rings share vertices, so the shell shades
 * smoothly instead of faceting.
 *
 * The glasshouse is a second loft; the roof skin and the A/B/C pillars are
 * sub-patches of that same surface pushed out by a millimetre, which is why
 * they hug the glass exactly instead of floating above it.
 *
 * Local space: +Z is forward, +X is the car's LEFT (right = forward × up = -X),
 * Y = 0 is the road surface.
 */

/** Detail levels: the player's car gets the dense mesh, traffic a lighter one. */
const QUALITY = {
  high: { rings: 64, pts: 40, cabRings: 30, cabPts: 32, wheelSeg: 44, blockSeg: 6, trim: true },
  low: { rings: 16, pts: 12, cabRings: 8, cabPts: 10, wheelSeg: 9, blockSeg: 2, trim: false },
  // kerbside: thousands of them, never closer than the pavement
  parked: { rings: 11, pts: 10, cabRings: 5, cabPts: 8, wheelSeg: 8, blockSeg: 2, trim: false }
};

/**
 * Every part has to expose the same attribute set — and all be indexed — or
 * mergeGeometries refuses to combine them.
 */
function tint(geo, colour) {
  const n = geo.attributes.position.count;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) {
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  if (!geo.index) {
    const idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  const c = new THREE.Color(colour);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/**
 * Closed cross-section: a superellipse whose "squareness" differs above and
 * below the waist, so a body can be square at the sill and domed at the roof.
 * Index 0 is the right flank, N/4 the top, N/2 the left flank, 3N/4 the floor.
 */
function ringProfile(halfWidth, yBottom, yTop, nTop, nBottom, N) {
  const cy = (yBottom + yTop) / 2;
  const b = (yTop - yBottom) / 2;
  const pts = new Array(N);
  for (let i = 0; i < N; i++) {
    const th = (i / N) * Math.PI * 2;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const e = 2 / (s >= 0 ? nTop : nBottom);
    pts[i] = [
      halfWidth * Math.sign(c) * Math.pow(Math.abs(c), e),
      cy + b * Math.sign(s) * Math.pow(Math.abs(s), e)
    ];
  }
  return pts;
}

/**
 * Skins a list of rings into one smooth-shaded surface.
 * @param {Array<{z:number, cy:number, pts:Array<[number,number]>}>} rings
 */
function loftGeometry(rings, { capStart = true, capEnd = true } = {}) {
  const R = rings.length;
  const N = rings[0].pts.length;
  const vertCount = R * N + (capStart ? 1 : 0) + (capEnd ? 1 : 0);
  const pos = new Float32Array(vertCount * 3);

  for (let r = 0; r < R; r++) {
    const ring = rings[r];
    for (let i = 0; i < N; i++) {
      const o = (r * N + i) * 3;
      pos[o] = ring.pts[i][0];
      pos[o + 1] = ring.pts[i][1];
      pos[o + 2] = ring.z;
    }
  }

  const idx = [];
  for (let r = 0; r < R - 1; r++) {
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const a = r * N + i;
      const b = r * N + j;
      const c = (r + 1) * N + j;
      const d = (r + 1) * N + i;
      idx.push(a, b, c, a, c, d);
    }
  }

  let cursor = R * N;
  if (capStart) {
    const centre = cursor++;
    pos[centre * 3] = 0;
    pos[centre * 3 + 1] = rings[0].cy;
    pos[centre * 3 + 2] = rings[0].z;
    for (let i = 0; i < N; i++) idx.push(centre, (i + 1) % N, i);
  }
  if (capEnd) {
    const centre = cursor++;
    const last = R - 1;
    pos[centre * 3] = 0;
    pos[centre * 3 + 1] = rings[last].cy;
    pos[centre * 3 + 2] = rings[last].z;
    for (let i = 0; i < N; i++) idx.push(centre, last * N + i, last * N + ((i + 1) % N));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * A patch lifted off an existing loft: rings `r0..r1`, profile points
 * `i0..i1`, pushed out by `swell` so it sits just proud of the surface. This
 * is how the roof skin and the window pillars are cut from the glasshouse.
 */
function subPatch(rings, r0, r1, i0, i1, swell) {
  const N = rings[0].pts.length;
  const rCount = r1 - r0 + 1;
  const iCount = i1 - i0 + 1;
  if (rCount < 2 || iCount < 2) return null;
  const pos = new Float32Array(rCount * iCount * 3);

  for (let r = 0; r < rCount; r++) {
    const ring = rings[r0 + r];
    for (let i = 0; i < iCount; i++) {
      const p = ring.pts[((i0 + i) % N + N) % N];
      const o = (r * iCount + i) * 3;
      pos[o] = p[0] * swell;
      pos[o + 1] = ring.cy + (p[1] - ring.cy) * swell;
      pos[o + 2] = ring.z;
    }
  }

  const idx = [];
  for (let r = 0; r < rCount - 1; r++) {
    for (let i = 0; i < iCount - 1; i++) {
      const a = r * iCount + i;
      const b = r * iCount + i + 1;
      const c = (r + 1) * iCount + i + 1;
      const d = (r + 1) * iCount + i;
      idx.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Smoothly rounded block — lamps, mirrors, handles, roof boxes. */
function roundedBlock(w, h, d, x, y, z, colour, segs = 5) {
  const rings = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const k = Math.sqrt(Math.max(0, 1 - Math.pow(t * 2 - 1, 4)));
    const s = 0.6 + 0.4 * k;
    rings.push({
      z: -d / 2 + d * t,
      cy: 0,
      pts: ringProfile((w / 2) * s, (-h / 2) * s, (h / 2) * s, 3, 3, 10)
    });
  }
  const geo = loftGeometry(rings);
  geo.translate(x, y, z);
  return tint(geo, colour);
}

function box(w, h, d, x, y, z, colour) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return tint(g, colour);
}

/**
 * Mirrors a geometry across the car's centre line.
 *
 * The wheels are dished — the rim face sits outboard — so the same geometry
 * used on both sides shows one wheel from the back. Negating X alone reverses
 * every triangle's winding, so the index order and the normals have to be
 * flipped with it.
 */
function mirrorX(geo) {
  const out = geo.clone();
  const p = out.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i));
  const n = out.attributes.normal;
  if (n) for (let i = 0; i < n.count; i++) n.setX(i, -n.getX(i));
  const idx = out.index;
  if (idx) {
    const a = idx.array;
    for (let i = 0; i < a.length; i += 3) {
      const t = a[i + 1];
      a[i + 1] = a[i + 2];
      a[i + 2] = t;
    }
    idx.needsUpdate = true;
  }
  // Seen from the other side the tyre runs the opposite way round, so the
  // sidewall lettering would read backwards unless the strip is flipped too.
  const uv = out.attributes.uv;
  if (uv) {
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    uv.needsUpdate = true;
  }
  p.needsUpdate = true;
  if (n) n.needsUpdate = true;
  return out;
}

/**
 * A slice of tube bent around the X axis — wheel arch lips, roll hoops.
 * The arc is centred on straight up.
 */
function archTube(radius, tube, arc, x, y, z, colour, seg = 16) {
  const g = new THREE.TorusGeometry(radius, tube, 5, seg, arc);
  g.rotateZ(Math.PI / 2 - arc / 2);   // centre the opening on +Y
  g.rotateY(Math.PI / 2);             // lay it in the plane of the wheel
  g.translate(x, y, z);
  return tint(g, colour);
}

/**
 * Tyre with rounded shoulders, a dished rim and spokes.
 * `rim` comes from the tuning options: spoke count, face style and colour.
 */
function wheelGeometry(radius, width, seg, rim, split = false) {
  const parts = [];
  const hw = width / 2;
  const rimR = radius * 0.62;
  const sh = radius * 0.16;

  /**
   * Background traffic gets a wheel, not a wheel model.
   *
   * The rounded tyre profile, the barrel, the hub, six spokes and a lip came
   * to 432 triangles, and four of them ride on every car in the city: nearly
   * half of a traffic car's 3,688 triangles were wheels you cannot resolve
   * from the next lane. A tyre and a face is what actually reads at that
   * distance, and it costs 56.
   */
  if (seg <= 10) {
    const tyre = new THREE.CylinderGeometry(radius, radius, width, seg);
    tyre.rotateZ(Math.PI / 2);
    parts.push(tint(tyre, 0x15171b));
    const face = new THREE.CylinderGeometry(rimR, rimR, width * 1.04, seg);
    face.rotateZ(Math.PI / 2);
    parts.push(tint(face, rim?.colour ?? 0xc2c7cf));
    const merged = mergeGeometries(parts, false);
    parts.forEach((p) => p.dispose());
    return merged;
  }

  const profile = [new THREE.Vector2(rimR, -hw), new THREE.Vector2(radius - sh, -hw)];
  for (let i = 1; i <= 3; i++) {
    const a = (i / 4) * (Math.PI / 2);
    profile.push(new THREE.Vector2(radius - sh + Math.sin(a) * sh, -hw + (1 - Math.cos(a)) * sh));
  }
  profile.push(new THREE.Vector2(radius, -hw + sh), new THREE.Vector2(radius, hw - sh));
  for (let i = 3; i >= 1; i--) {
    const a = (i / 4) * (Math.PI / 2);
    profile.push(new THREE.Vector2(radius - sh + Math.sin(a) * sh, hw - (1 - Math.cos(a)) * sh));
  }
  profile.push(new THREE.Vector2(radius - sh, hw), new THREE.Vector2(rimR, hw));

  const tyre = new THREE.LatheGeometry(profile, seg);
  tyre.rotateZ(Math.PI / 2);
  // The detailed tyre is its own mesh: rubber wants a material of its own,
  // with a tread and lettering on it, not the rim's polished metal.
  const tyreGeo = tint(tyre, 0xffffff);
  if (!split) parts.push(tyreGeo);

  const face = rim?.colour ?? 0xc2c7cf;
  const dish = rim?.style === 'dish';
  // a deep-dish rim sits its face further in, a flat one nearly flush
  const faceX = dish ? hw * 0.30 : hw * 0.86;
  const barrel = new THREE.LatheGeometry([
    new THREE.Vector2(radius * 0.10, -hw * 0.5),
    new THREE.Vector2(rimR * 0.92, -hw * 0.1),
    new THREE.Vector2(rimR, hw * 0.4),
    new THREE.Vector2(rimR, hw * 0.92),
    new THREE.Vector2(radius * 0.12, hw * 0.92)
  ], seg);
  barrel.rotateZ(Math.PI / 2);
  parts.push(tint(barrel, face));

  const hub = new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, width * 0.5, Math.max(6, Math.round(seg / 2)));
  hub.rotateZ(Math.PI / 2);
  parts.push(tint(hub, 0x70767e));

  // Brake disc, seen through the spokes. Nothing sells a wheel like the
  // hardware behind it; a bare rim with daylight through it reads as a toy.
  if (seg >= 16) {
    const disc = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width * 0.09, Math.max(10, Math.round(seg * 0.6)));
    disc.rotateZ(Math.PI / 2);
    disc.translate(-width * 0.08, 0, 0);
    parts.push(tint(disc, 0x7a7d82));
    const bell = new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, width * 0.34, 10);
    bell.rotateZ(Math.PI / 2);
    bell.translate(-width * 0.02, 0, 0);
    parts.push(tint(bell, 0x36393e));
    // five lug nuts on the face
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      const nut = new THREE.CylinderGeometry(radius * 0.035, radius * 0.035, width * 0.08, 6);
      nut.rotateZ(Math.PI / 2);
      nut.translate(faceX * 0.62, Math.cos(a) * radius * 0.15, Math.sin(a) * radius * 0.15);
      parts.push(tint(nut, 0x8b9098));
    }
  }

  // spokes: thinner and more of them on the busier patterns
  const spokes = seg >= 20 ? (rim?.spokes ?? 5) : Math.min(6, rim?.spokes ?? 4);
  const thick = clamp(0.34 / Math.sqrt(spokes / 5), 0.09, 0.34);
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    if (seg >= 20) {
      // A real spoke is wide at the hub, narrows outward and is set back at
      // the rim — concave. Two tapered halves get that silhouette.
      const tw = radius * 0.24 * Math.sqrt(5 / spokes);
      const inner = new THREE.CylinderGeometry(tw * 0.62, tw, rimR * 0.62, 4, 1);
      inner.rotateY(Math.PI / 4);
      inner.scale(width * thick / tw, 1, 1);
      inner.translate(faceX * 0.55, radius * 0.16 + rimR * 0.31, 0);
      inner.rotateX(a);
      parts.push(tint(inner, face));
      const outer = new THREE.CylinderGeometry(tw * 0.5, tw * 0.62, rimR * 0.34, 4, 1);
      outer.rotateY(Math.PI / 4);
      outer.scale(width * thick / tw, 1, 1);
      outer.rotateZ(0.35);          // dish: the outer half leans back in toward the barrel
      outer.translate(faceX * 0.42, radius * 0.16 + rimR * 0.62 + rimR * 0.13, 0);
      outer.rotateX(a);
      parts.push(tint(outer, face));
      continue;
    }
    const spoke = new THREE.BoxGeometry(width * thick, radius * 0.92, radius * 0.16);
    spoke.rotateX(a);
    spoke.translate(-hw * 0.12 + (faceX - hw * 0.86) * 0.5, 0, 0);
    parts.push(tint(spoke, face));
  }
  // centre cap with a badge ring
  if (seg >= 20) {
    const cap = new THREE.CylinderGeometry(radius * 0.13, radius * 0.15, width * 0.1, 18);
    cap.rotateZ(Math.PI / 2);
    cap.translate(faceX * 0.66, 0, 0);
    parts.push(tint(cap, 0x3c4046));
    const ring = new THREE.TorusGeometry(radius * 0.135, radius * 0.012, 4, 18);
    ring.rotateY(Math.PI / 2);
    ring.translate(faceX * 0.66 + width * 0.05, 0, 0);
    parts.push(tint(ring, 0xd5d9df));
  }
  // outer lip, brighter, so the rim reads as a rim and not a disc
  const lip = new THREE.TorusGeometry(rimR * 0.99, radius * 0.035, 5, seg);
  lip.rotateY(Math.PI / 2);
  lip.translate(faceX * 0.55, 0, 0);
  parts.push(tint(lip, face));

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return split ? { tyre: tyreGeo, rim: merged } : merged;
}

/**
 * The caliper. It hangs off the upright, so it belongs to the hub rather than
 * to the wheel — bolted to the rim it would spin with it, which looks wrong
 * the moment the car rolls to a stop.
 */
function caliperGeometry(radius, width, colour = 0xb03028) {
  const parts = [];
  const body = roundedBlock(width * 0.34, radius * 0.42, radius * 0.30,
    -width * 0.06, radius * 0.55, -radius * 0.14, colour, 3);
  parts.push(body);
  parts.push(box(width * 0.1, radius * 0.34, radius * 0.06,
    -width * 0.06, radius * 0.55, radius * 0.02, 0x2a2c30));
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Height of the body sill — the cockpit cameras need to agree with this. */
export function sillHeight(spec) {
  return Math.max(spec.rideHeight, spec.wheelRadius + 0.05);
}

/**
 * The pram. Nothing here is shared with the car loft — it is a bassinet on a
 * folding frame, four castor wheels, a push handle, and the pair of rocket
 * motors that make it a genuinely alarming thing to meet on Atatürk Bulvarı.
 */
function pramParts(spec, Q) {
  const paint = [];
  const detail = [];
  const glass = [];
  const headGeos = [];
  const tailGeos = [];
  const signGeos = [];

  const seg = Math.max(8, Q.wheelSeg);
  const tubY = 0.50;                    // height of the bassinet floor
  const tubL = 0.38;                    // half-length of the tub
  const tubW = 0.26;                    // half-width
  const tubD = 0.26;                    // depth of the tub
  const lipY = tubY + tubD;             // height of the rim

  // ---------------------------------------------------------- the bassinet
  const tub = new THREE.SphereGeometry(1, seg, Math.max(6, seg >> 1), 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
  tub.scale(tubW, tubD, tubL);
  tub.translate(0, lipY, 0.02);
  paint.push(tint(tub, 0xffffff));

  // Rolled rim around the top. A torus rotated flat lies in XZ, so the scale
  // has to go on X and Z — putting it on Y instead stretched the ring into a
  // two-metre pink hoop and blew up the shadow bounds with it.
  const rim = new THREE.TorusGeometry(1, 0.05, 6, seg);
  rim.rotateX(Math.PI / 2);
  rim.scale(tubW, 1, tubL);
  rim.translate(0, lipY, 0.02);
  paint.push(tint(rim, 0xffffff));

  // ------------------------------------------------------------- the hood
  const hoodR = tubL * 0.78;
  const hood = new THREE.CylinderGeometry(hoodR, hoodR, tubW * 2, seg, 1, true, 0, Math.PI);
  hood.rotateZ(Math.PI / 2);            // axis now runs along X, arch over +Z
  hood.translate(0, lipY, -0.12);
  paint.push(tint(hood, 0xffffff));
  // ribs across the hood, so it reads as folding fabric
  for (let i = 0; i < 3; i++) {
    const r = new THREE.TorusGeometry(hoodR + 0.006, 0.014, 5, seg, Math.PI);
    r.rotateY(Math.PI / 2);
    r.translate(0, lipY, -0.12 + (i - 1) * 0.09);
    detail.push(tint(r, 0x2a2f36));
  }

  // ------------------------------------------------------------ the baby
  const head = new THREE.SphereGeometry(0.085, seg, Math.max(4, seg >> 1));
  head.translate(0, lipY + 0.03, -0.10);
  detail.push(tint(head, 0xf0c9a6));
  const blanket = new THREE.SphereGeometry(1, seg, Math.max(4, seg >> 1), 0, Math.PI * 2, 0, Math.PI * 0.5);
  blanket.scale(tubW * 0.88, 0.08, tubL * 0.6);
  blanket.translate(0, lipY - 0.02, 0.13);
  detail.push(tint(blanket, 0xdb6f8e));

  // ---------------------------------------------------------- the frame
  const tube = (x1, y1, z1, x2, y2, z2, r, colour) => {
    const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
    const len = Math.hypot(dx, dy, dz) || 0.001;
    const g = new THREE.CylinderGeometry(r, r, len, 7);
    g.translate(0, len / 2, 0);
    const m = new THREE.Matrix4();
    const up = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3(dx, dy, dz).normalize();
    m.makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    m.setPosition(x1, y1, z1);
    g.applyMatrix4(m);
    return tint(g, colour);
  };

  const CHROME = 0x9aa3ad;
  const axleF = spec.wheelBase / 2;
  const axleR = -spec.wheelBase / 2;
  const track = spec.width / 2 - 0.06;

  const handleY = lipY + 0.34;
  for (const s of [-1, 1]) {
    // front and rear legs up to the tub
    detail.push(tube(s * track, 0.20, axleF, s * tubW * 0.9, tubY + 0.02, 0.18, 0.024, CHROME));
    detail.push(tube(s * track, 0.24, axleR, s * tubW * 0.9, tubY + 0.02, -0.22, 0.024, CHROME));
    // side rail under the tub
    detail.push(tube(s * tubW * 0.9, tubY + 0.02, 0.22, s * tubW * 0.9, tubY + 0.02, -0.26, 0.022, CHROME));
    // the push handle, swept up and back
    detail.push(tube(s * tubW * 0.88, lipY - 0.06, -0.24, s * 0.20, handleY, -0.40, 0.023, CHROME));
  }
  // handle crossbar
  detail.push(tube(-0.20, handleY, -0.40, 0.20, handleY, -0.40, 0.026, 0x2b3138));
  // axles
  detail.push(tube(-track, 0.20, axleF, track, 0.20, axleF, 0.019, CHROME));
  detail.push(tube(-track, 0.24, axleR, track, 0.24, axleR, 0.021, CHROME));

  // shopping basket slung underneath
  const basket = new THREE.BoxGeometry(spec.width * 0.66, 0.12, 0.44);
  basket.translate(0, 0.27, -0.02);
  detail.push(tint(basket, 0x3d444d));

  // ------------------------------------------------------ rocket motors
  for (const s of [-1, 1]) {
    const nozzle = new THREE.CylinderGeometry(0.062, 0.095, 0.22, seg);
    nozzle.rotateX(Math.PI / 2);
    nozzle.translate(s * 0.15, tubY - 0.02, -0.40);
    detail.push(tint(nozzle, 0x4a4f56));
    const collar = new THREE.TorusGeometry(0.07, 0.018, 5, seg);
    collar.translate(s * 0.15, tubY - 0.02, -0.30);
    detail.push(tint(collar, 0x8d939b));
    // the flame doubles as the brake light, so it flares when you slow down
    const flame = new THREE.ConeGeometry(0.07, 0.28, seg);
    flame.rotateX(-Math.PI / 2);
    flame.translate(s * 0.15, tubY - 0.02, -0.62);
    tailGeos.push(tint(flame, 0xff7a2a));
  }

  // a lamp on the front rail, because it is still a pram
  const lamp = new THREE.SphereGeometry(0.045, seg, Math.max(4, seg >> 1));
  lamp.translate(0, lipY - 0.06, tubL + 0.03);
  headGeos.push(tint(lamp, 0xfff2cf));

  const wheels = [
    { x: -track, y: 0.20, z: axleF, front: true, r: 0.20, s: 0.66 },
    { x: track, y: 0.20, z: axleF, front: true, r: 0.20, s: 0.66 },
    { x: -track, y: 0.24, z: axleR, front: false, r: 0.24, s: 0.80 },
    { x: track, y: 0.24, z: axleR, front: false, r: 0.24, s: 0.80 }
  ];

  return { paint, detail, glass, headGeos, tailGeos, signGeos, wheels };
}

/**
 * Builds all geometry for one vehicle spec.
 * @param {object} spec entry from the catalogue
 * @param {'high'|'low'} quality mesh density
 */
export function buildCarParts(spec, quality = 'high') {
  const Q = QUALITY[quality] ?? QUALITY.high;

  // the pram is not a car in any useful sense, so it skips the whole loft
  if (spec.body === 'pram') return assemble(spec, Q, pramParts(spec, Q));

  const L = spec.length;
  const W = spec.width;
  const wheelR = spec.wheelRadius;
  const wheelW = spec.wheelWidth ?? 0.24;
  const axleF = spec.wheelBase / 2;
  const axleR = -spec.wheelBase / 2;
  const track = W / 2 - wheelW * 0.5;

  const paint = [];
  const detail = [];
  const chrome = [];
  const glass = [];
  const signGeos = [];
  const headGeos = [];
  const tailGeos = [];

  const sillY = sillHeight(spec);
  const beltY = sillY + spec.bodyHeight;
  const roofY = beltY + spec.cabinHeight;

  const halfL = L / 2;
  const noseZ = halfL;
  const tailZ = -halfL;
  const tOf = (z) => clamp((z - tailZ) / (noseZ - tailZ), 0, 1);

  const cabBack = spec.cabinBack * halfL;
  const cabFront = spec.cabinFront * halfL;
  const cabMid = (cabBack + cabFront) / 2;
  const cabLen = cabFront - cabBack;
  const cabH = spec.cabinHeight;

  // ------------------------------------------------------- body silhouette
  const rearW = spec.rearWidth ?? 1;
  const frontW = spec.frontWidth ?? 0.96;
  const noseDrop = spec.noseDrop ?? 0.12;
  const tailDrop = spec.tailDrop ?? 0.05;

  /** Half-width: tapers into both ends, with a slight haunch over the rear axle. */
  const halfWidthAt = (z) => {
    const t = tOf(z);
    let f = lerp(rearW, frontW, t);
    f *= 1 - 0.18 * smoothstep(0.90, 1, t);
    f *= 1 - 0.14 * (1 - smoothstep(0, 0.10, t));
    f *= 1 + 0.022 * Math.exp(-Math.pow((z - axleR) / (wheelR * 2.6), 2));
    return (W / 2) * f;
  };

  /** Belt line: flat over the cabin, falling away over the bonnet and boot. */
  const beltAt = (z) => {
    let y = beltY;
    if (z > cabFront) y -= noseDrop * smoothstep(cabFront, noseZ, z);
    if (z < cabBack) y -= tailDrop * smoothstep(cabBack, tailZ, z);
    return y;
  };

  /** Sill line, lifted into a circular arch over each axle. */
  const archR = wheelR * 1.26;
  const archApex = wheelR * 2 + 0.05;
  const sillAt = (z) => {
    let y = sillY;
    for (const a of [axleF, axleR]) {
      const d = Math.abs(z - a);
      if (d < archR) y = Math.max(y, archApex - archR + Math.sqrt(archR * archR - d * d));
    }
    return y;
  };

  // ------------------------------------------------------------- body loft
  const makeRing = (z, shrink = 1) => {
    const w = halfWidthAt(z) * shrink;
    const yb = sillAt(z);
    const yt = beltAt(z);
    const mid = (yb + yt) / 2;
    const half = ((yt - yb) / 2) * shrink;
    return { z, cy: mid, pts: ringProfile(w, mid - half, mid + half, 3.5, 5.0, Q.pts) };
  };

  const bodyRings = [makeRing(tailZ, 0.74)];
  bodyRings[0].z = tailZ - 0.02;
  for (let i = 0; i <= Q.rings; i++) {
    bodyRings.push(makeRing(lerp(tailZ, noseZ, i / Q.rings)));
  }
  const noseCap = makeRing(noseZ, 0.74);
  noseCap.z = noseZ + 0.02;
  bodyRings.push(noseCap);

  paint.push(tint(loftGeometry(bodyRings), 0xffffff));

  // floor pan so the arches do not look hollow from below
  detail.push(box(W * 0.86, 0.06, spec.wheelBase + wheelR * 0.5, 0, sillY - 0.01, 0, 0x24272b));

  // ------------------------------------------------------ panel gaps & trim
  /**
   * A point on the body shell, addressed the way the loft builds it: `u`
   * runs once around the cross-section (0 = left flank, 0.25 = belt line,
   * 0.5 = right flank, 0.75 = sill) and `swell` lifts it off the surface.
   *
   * Having this as a continuous function — rather than the discrete ring
   * points — is what lets a shut line be two centimetres wide instead of
   * one whole loft quad.
   */
  const surfacePoint = (z, u, swell = 1) => {
    const w = halfWidthAt(z);
    const yb = sillAt(z);
    const yt = beltAt(z);
    const mid = (yb + yt) / 2;
    const half = (yt - yb) / 2;
    const th = u * Math.PI * 2;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const e = 2 / (s >= 0 ? 3.5 : 5.0);
    return [
      w * Math.sign(c) * Math.pow(Math.abs(c), e) * swell,
      mid + half * Math.sign(s) * Math.pow(Math.abs(s), e) * swell,
      z
    ];
  };

  /** Quad strip between two parallel polylines. */
  const stripGeo = (a, b) => {
    const n = a.length;
    if (n < 2) return null;
    const pos = new Float32Array(n * 2 * 3);
    for (let i = 0; i < n; i++) {
      pos.set(a[i], i * 6);
      pos.set(b[i], i * 6 + 3);
    }
    const idx = [];
    for (let i = 0; i < n - 1; i++) {
      const p = i * 2;
      idx.push(p, p + 1, p + 3, p, p + 3, p + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const GAP = 0.026;                 // how wide a shut line reads at this scale
  const LIFT = 1.006;                // just proud of the paint, so it never z-fights
  const gapU = GAP / (Math.PI * W);  // the same width expressed as a slice of the ring

  /** Shut line running around the body at `z`, from `u0` to `u1`. */
  const ringSeam = (z, u0, u1, steps = 14) => {
    if (z <= tailZ + 0.05 || z >= noseZ - 0.05) return;
    const a = [];
    const b = [];
    for (let i = 0; i <= steps; i++) {
      const u = lerp(u0, u1, i / steps);
      a.push(surfacePoint(z - GAP / 2, u, LIFT));
      b.push(surfacePoint(z + GAP / 2, u, LIFT));
    }
    const g = stripGeo(a, b);
    if (g) detail.push(tint(g, 0x0d0f12));
  };

  /** Shut line running fore and aft at ring position `u`. */
  const lengthSeam = (zA, zB, u, steps = 16) => {
    const a = [];
    const b = [];
    for (let i = 0; i <= steps; i++) {
      const z = lerp(zA, zB, i / steps);
      a.push(surfacePoint(z, u - gapU / 2, LIFT));
      b.push(surfacePoint(z, u + gapU / 2, LIFT));
    }
    const g = stripGeo(a, b);
    if (g) detail.push(tint(g, 0x0d0f12));
  };

  if (Q.trim) {
    const doors = spec.tall || cabLen > L * 0.42 ? 2 : 1;   // two rows of doors, or one
    const front = cabFront - cabLen * 0.06;
    const back = cabBack + cabLen * 0.05;
    const seams = doors === 2 ? [front, cabMid, back] : [front, back];
    // flanks only: a shut line across the roof or under the floor is nonsense
    for (const z of seams) {
      ringSeam(z, -0.20, 0.20);       // left
      ringSeam(z, 0.30, 0.70);        // right
    }
    // bonnet and boot lids: across the panel, then down both sides of it
    const bonnetZ = Math.min(noseZ - 0.22, cabFront + 0.02);
    const bootZ = Math.max(tailZ + 0.20, cabBack - 0.02);
    ringSeam(bonnetZ, 0.18, 0.32);
    lengthSeam(bonnetZ, noseZ - 0.10, 0.185);
    lengthSeam(bonnetZ, noseZ - 0.10, 0.315);
    if (!spec.bed) {
      ringSeam(bootZ, 0.18, 0.32);
      lengthSeam(tailZ + 0.10, bootZ, 0.185);
      lengthSeam(tailZ + 0.10, bootZ, 0.315);
    }
    // Fuel filler: the outline of the flap, traced on the surface itself. A
    // flat disc laid against the flank cuts through it — the panel is curved
    // in both directions and the disc is not.
    const cz = cabBack - 0.18;
    const cu = 0.0;
    const steps = 20;
    const outer = [];
    const inner = [];
    for (let i = 0; i <= steps; i++) {
      const th = (i / steps) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      outer.push(surfacePoint(cz + c * 0.085, cu + s * 0.030, LIFT));
      inner.push(surfacePoint(cz + c * 0.070, cu + s * 0.025, LIFT));
    }
    const flap = stripGeo(outer, inner);
    if (flap) detail.push(tint(flap, 0x2b2f35));
  }

  // ------------------------------------------------------- wheel arch trim
  // A lip of dark plastic around each arch. It reads as the gap between the
  // bodywork and the tyre, which is what stops the wheels looking painted on.
  if (Q.trim) {
    for (const az of [axleF, axleR]) {
      // Inboard of the flank and thin: a fat bead sitting proud of the panel
      // reads as a second tyre hanging off the side of the car.
      const lipX = halfWidthAt(az) - 0.05;
      for (const sx of [-1, 1]) {
        detail.push(archTube(archR - 0.035, 0.013, 2.3, sx * lipX,
          archApex - archR, az, 0x24272c, 18));
      }
    }
  }

  // ------------------------------------------------------------ glasshouse
  if (spec.tall) {
    // van / minibus: a tall glasshouse with a wrap-around window band
    const vanRings = [];
    for (let i = 0; i <= Q.cabRings; i++) {
      const t = i / Q.cabRings;
      const z = lerp(cabBack, cabFront, t);
      const shrink = 1 - 0.10 * smoothstep(0.88, 1, t) - 0.07 * (1 - smoothstep(0, 0.12, t));
      const top = roofY - 0.03 * (1 - Math.cos(t * Math.PI * 2)) * 0.5;
      const mid = (beltY - 0.02 + top) / 2;
      vanRings.push({
        z, cy: mid,
        pts: ringProfile((W / 2) * 0.99 * shrink, beltY - 0.02, top, 3.4, 6, Q.cabPts)
      });
    }
    paint.push(tint(loftGeometry(vanRings), 0xffffff));

    const bandH = cabH * 0.44;
    const bandY = beltY + cabH * 0.62;
    glass.push(box(W * 1.002, bandH, cabLen * 0.9, 0, bandY, cabMid, 0x27384a));
    glass.push(box(W * 0.86, bandH * 1.05, 0.08, 0, bandY, cabFront + 0.01, 0x27384a));
    glass.push(box(W * 0.86, bandH * 0.9, 0.08, 0, bandY, cabBack - 0.01, 0x27384a));
    detail.push(box(W * 0.88, bandH * 0.95, cabLen * 0.88, 0, bandY - 0.02, cabMid, 0x1a1d21));
  } else {
    const roofBack = cabBack + cabLen * (spec.roofBack ?? 0.18);
    const roofFront = cabFront - cabLen * (spec.roofFront ?? 0.3);

    // roofline: rises off the belt at both screens, gently domed between them
    const roofAt = (z) => {
      const up = smoothstep(cabBack, roofBack, z);
      const down = 1 - smoothstep(roofFront, cabFront, z);
      const span = Math.max(0.001, roofFront - roofBack);
      const crown = 1 - 0.04 * Math.pow((2 * (z - roofBack)) / span - 1, 2);
      return beltY + (roofY - beltY) * Math.min(up, down) * crown;
    };

    const cabRings = [];
    for (let i = 0; i <= Q.cabRings; i++) {
      const t = i / Q.cabRings;
      const z = lerp(cabBack, cabFront, t);
      const top = Math.max(beltY + 0.04, roofAt(z));
      const pinch = 1 - 0.11 * (1 - smoothstep(0, 0.16, t)) - 0.13 * smoothstep(0.84, 1, t);
      const mid = (beltY - 0.02 + top) / 2;
      cabRings.push({
        z, cy: mid,
        pts: ringProfile(W * 0.468 * pinch, beltY - 0.02, top, 2.7, 7, Q.cabPts)
      });
    }
    glass.push(tint(loftGeometry(cabRings), 0x24323f));

    // The cabin interior has to stay under the roofline: a box spanning the
    // whole glasshouse pokes straight through the raked screens and reads as
    // a flat black plate lying on the bonnet.
    const inBack = roofBack + (roofFront - roofBack) * 0.04;
    const inFront = roofFront - (roofFront - roofBack) * 0.04;
    const inMid = (inBack + inFront) / 2;
    const inLen = Math.max(0.25, inFront - inBack);
    detail.push(box(W * 0.7, cabH * 0.46, inLen, 0, beltY + cabH * 0.23, inMid, 0x16191d));
    for (const sx of [-1, 1]) {
      detail.push(roundedBlock(W * 0.17, 0.16, 0.12, sx * W * 0.18,
        beltY + cabH * 0.5, inMid - inLen * 0.12, 0x24272c, 3));
    }
    // dashboard, tucked just under the base of the windscreen
    detail.push(box(W * 0.64, 0.06, 0.2, 0, beltY + cabH * 0.14, inFront + 0.06, 0x2a2e33));

    // ---- roof skin and pillars, cut from the glasshouse surface -----------
    const N = Q.cabPts;
    const ringAtZ = (z) => clamp(
      Math.round(((z - cabBack) / Math.max(0.001, cabLen)) * Q.cabRings), 0, Q.cabRings
    );
    const topBand = Math.max(2, Math.round(N * 0.15));
    const sideBand = Math.max(1, Math.round(N * 0.06));
    const quarter = Math.round(N / 4);
    const half = Math.round(N / 2);

    const rb = ringAtZ(roofBack);
    const rf = ringAtZ(roofFront);
    if (rf > rb) {
      paint.push(tint(subPatch(cabRings, rb, rf, quarter - topBand, quarter + topBand, 1.012), 0xffffff));
    }

    const pillar = (za, zb) => {
      const a = ringAtZ(Math.min(za, zb));
      const b = ringAtZ(Math.max(za, zb));
      if (b <= a) return;
      for (const centre of [0, half]) {
        const patch = subPatch(cabRings, a, b, centre - sideBand, centre + sideBand, 1.014);
        if (patch) paint.push(tint(patch, 0xffffff));
      }
    };
    pillar(cabBack, roofBack);                                // C-pillar
    pillar(cabMid - cabLen * 0.05, cabMid + cabLen * 0.05);   // B-pillar
    pillar(roofFront, cabFront);                              // A-pillar

    // A thin strip around the foot of the glasshouse. It has to be cut from
    // the glass surface itself — a full-width box laid flat at the belt line
    // shows up from above as a black plate covering the bonnet.
    const skirt = subPatch(cabRings, 0, Q.cabRings, 0, N - 1, 1.008);
    if (skirt) {
      const pos = skirt.attributes.position;
      // flatten the strip onto the belt line so only its edge is visible
      for (let i = 0; i < pos.count; i++) {
        pos.setY(i, Math.min(pos.getY(i), beltY + 0.035));
      }
      skirt.computeVertexNormals();
      detail.push(tint(skirt, 0x2a2e33));
    }

    // Window surround. Cut the same way, but held to a four-centimetre band
    // above the skirt so it shows as a line of trim rather than a panel.
    if (Q.trim) {
      const band = subPatch(cabRings, 0, Q.cabRings, 0, N - 1, 1.018);
      if (band) {
        const pos = band.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          pos.setY(i, clamp(pos.getY(i), beltY + 0.036, beltY + 0.072));
        }
        band.computeVertexNormals();
        // sports cars wear black trim, everything else brightwork
        chrome.push(tint(band, spec.spoiler ? 0x24272c : 0xc4c9d1));
      }

      // steering wheel, visible through the screen and from the cockpit camera
      const wheelRim = new THREE.TorusGeometry(W * 0.10, 0.017, 5, 16);
      wheelRim.rotateX(-1.15);
      wheelRim.translate(-W * 0.19, beltY + cabH * 0.30, inFront - 0.06);
      detail.push(tint(wheelRim, 0x1a1c20));
      detail.push(box(W * 0.055, 0.016, 0.05, -W * 0.19,
        beltY + cabH * 0.30, inFront - 0.06, 0x26292e));
    }
  }

  // ---------------------------------------------------------------- extras
  // Anything bolted to the roof or the boot stands on the actual surface:
  // these give the height of the skin at (x, z), from the same formulas the
  // body and glasshouse lofts use. Fixed heights left signs and rails
  // hovering over a domed roof and wing legs standing in the air.
  const capTop = (w, yb, yt, n, x) => {
    const mid = (yb + yt) / 2;
    const half = (yt - yb) / 2;
    const r = Math.min(1, Math.abs(x) / Math.max(1e-4, w));
    return mid + half * Math.pow(Math.max(0, 1 - Math.pow(r, n)), 1 / n);
  };
  /** Height of the body shell's upper surface (bonnet, boot, wings). */
  const bodyTopAt = (z, x = 0) => capTop(halfWidthAt(z), sillAt(z), beltAt(z), 3.5, x);
  /** Height of the roof (glasshouse top) at (x, z). */
  const roofTopAt = (z, x = 0) => {
    const t = clamp((z - cabBack) / Math.max(0.001, cabLen), 0, 1);
    if (spec.tall) {
      const shrink = 1 - 0.10 * smoothstep(0.88, 1, t) - 0.07 * (1 - smoothstep(0, 0.12, t));
      const top = roofY - 0.03 * (1 - Math.cos(t * Math.PI * 2)) * 0.5;
      return capTop((W / 2) * 0.99 * shrink, beltY - 0.02, top, 3.4, x);
    }
    const rB = cabBack + cabLen * (spec.roofBack ?? 0.18);
    const rF = cabFront - cabLen * (spec.roofFront ?? 0.3);
    const up = smoothstep(cabBack, rB, z);
    const down = 1 - smoothstep(rF, cabFront, z);
    const span = Math.max(0.001, rF - rB);
    const crown = 1 - 0.04 * Math.pow((2 * (z - rB)) / span - 1, 2);
    const top = Math.max(beltY + 0.04, beltY + (roofY - beltY) * Math.min(up, down) * crown);
    const pinch = 1 - 0.11 * (1 - smoothstep(0, 0.16, t)) - 0.13 * smoothstep(0.84, 1, t);
    // the roof skin is pushed out by 1.2 % over the glass
    return capTop(W * 0.468 * pinch, beltY - 0.02, top, 2.7, x) + 0.006;
  };
  /** Lowest roof point under a rectangle of half-size (hx, hz) centred on (0, z). */
  const roofUnder = (z, hx, hz) => Math.min(
    roofTopAt(z - hz, hx), roofTopAt(z + hz, hx), roofTopAt(z, hx), roofTopAt(z, 0));

  if (spec.bed) {
    const bedBack = tailZ + 0.06;
    const bedFront = cabBack - 0.04;
    // the walls reach down into the body wherever the boot line has dropped,
    // instead of leaving daylight under the tailgate
    const top = beltY + 0.49;
    const floor = Math.min(bodyTopAt(bedBack + 0.05, W * 0.47), bodyTopAt(bedFront, W * 0.47)) - 0.04;
    const wallH = top - floor;
    const bedY = (top + floor) / 2;
    paint.push(box(W * 0.98, wallH, 0.09, 0, bedY, bedBack, 0xffffff));
    for (const sx of [-1, 1]) {
      paint.push(box(0.09, wallH, bedFront - bedBack, sx * W * 0.485, bedY, (bedBack + bedFront) / 2, 0xffffff));
    }
    detail.push(box(W * 0.92, 0.05, bedFront - bedBack, 0, beltY + 0.01, (bedBack + bedFront) / 2, 0x3a3d42));
  }

  if (spec.spoiler) {
    // The wing rides a fixed height above the boot lid, on two swan-neck
    // stands that start on the lid itself.
    const wz = tailZ + 0.3;
    const legX = W * 0.34;
    const wingY = bodyTopAt(wz, 0) + 0.27;
    detail.push(roundedBlock(W * 0.84, 0.06, 0.3, 0, wingY, wz, 0x1c1e22, 3));
    for (const sx of [-1, 1]) {
      const foot = bodyTopAt(wz + 0.02, legX) - 0.02;
      const h = wingY - 0.02 - foot;
      detail.push(box(0.04, h, 0.14, sx * legX, foot + h / 2, wz + 0.02, 0x1c1e22));
      // end plates
      detail.push(box(0.018, 0.14, 0.34, sx * W * 0.42, wingY + 0.02, wz - 0.01, 0x1c1e22));
    }
  }

  if (spec.roofRack) {
    const railLen = cabLen * 0.76;
    const railX = Math.min(W * 0.27, W * 0.468 * 0.8);
    const railY = roofUnder(cabMid, railX, railLen / 2) + 0.07;
    for (const sx of [-1, 1]) {
      detail.push(roundedBlock(0.07, 0.07, railLen, sx * railX, railY, cabMid, 0x2c3036, 3));
      // feet down to the roof at each end and in the middle
      for (const fz of [-0.45, 0, 0.45]) {
        const z = cabMid + railLen * fz;
        const base = roofTopAt(z, railX) - 0.01;
        const h = Math.max(0.02, railY - base);
        detail.push(box(0.05, h, 0.08, sx * railX, base + h / 2, z, 0x2c3036));
      }
    }
    for (const dz of [-0.28, 0.28]) {
      detail.push(box(railX * 2 + 0.04, 0.04, 0.05, 0, railY + 0.03, cabMid + cabLen * dz, 0x2c3036));
    }
  }

  if (spec.taxiSign) {
    const z = cabMid + 0.1;
    const base = roofUnder(z, 0.3, 0.12);
    detail.push(roundedBlock(0.74, 0.07, 0.3, 0, base + 0.03, z, 0x111111, 3));
    signGeos.push(roundedBlock(0.66, 0.15, 0.24, 0, base + 0.12, z, 0xffd23f, 3));
  }

  if (spec.lightBar) {
    const z = cabMid + 0.12;
    const base = roofUnder(z, 0.5, 0.1);
    detail.push(roundedBlock(1.16, 0.07, 0.26, 0, base + 0.03, z, 0x16181c, 3));
    signGeos.push(roundedBlock(0.5, 0.13, 0.21, -0.3, base + 0.11, z, 0x2a5cff, 3));
    signGeos.push(roundedBlock(0.5, 0.13, 0.21, 0.3, base + 0.11, z, 0xff2a2a, 3));
  }

  if (spec.acUnit) {
    const z = cabBack + cabLen * 0.18;
    const base = roofUnder(z, W * 0.22, 0.5);
    detail.push(roundedBlock(W * 0.5, 0.2, 1.1, 0, base + 0.09, z, 0xd8d8d4, 3));
  }

  // the bull bar is added after the bumper, once the nose shape is known
  // ------------------------------------------------- bumpers, trim, lights
  // Bumpers are lofted from the body silhouette, so they wrap the corners
  // instead of sitting on the nose like a bolted-on brick.
  const bumperLoft = (zInner, zOuter, yLo, yHi) => {
    const rings = [];
    const steps = Math.max(3, Math.round(Q.rings * 0.14));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const z = lerp(zInner, zOuter, t);
      const w = halfWidthAt(z) * (1.005 - 0.30 * Math.pow(t, 3));
      const top = lerp(yHi, (yLo + yHi) / 2 + 0.02, Math.pow(t, 2.4));
      const mid = (yLo + top) / 2;
      rings.push({ z, cy: mid, pts: ringProfile(w, yLo, top, 3, 4, Q.pts) });
    }
    return tint(loftGeometry(rings), 0x34383e);
  };
  const bumpLo = sillY + spec.bodyHeight * 0.02;
  const bumpHi = sillY + spec.bodyHeight * 0.36;
  detail.push(bumperLoft(noseZ - 0.12, noseZ + 0.08, bumpLo, bumpHi));
  detail.push(bumperLoft(tailZ + 0.12, tailZ - 0.08, bumpLo, bumpHi));

  // ---- where the shell actually is ----------------------------------------
  // Lamps, mirrors and handles used to be placed at fixed fractions of the
  // width, but every body tapers differently: on one car a lamp sat inside the
  // wing, on the next its corner hung in the air. These answer "how wide is
  // the car at this height, here" and "how far forward is the skin at this
  // point", straight from the same formulas the loft is built from.

  /** Half-width of a superellipse ring at height `y` (0 above or below it). */
  const halfAtY = (w, yb, yt, nTop, nBot, y) => {
    const mid = (yb + yt) / 2;
    const half = Math.max(1e-4, (yt - yb) / 2);
    const d = Math.abs(y - mid) / half;
    if (d >= 1) return 0;
    const n = y >= mid ? nTop : nBot;
    const sv = Math.pow(d, n / 2);
    return w * Math.pow(Math.sqrt(1 - sv * sv), 2 / n);
  };
  // The loft closes with a ring 2 cm beyond each end, shrunk to 74 %, so the
  // skin really reaches past noseZ/tailZ — the lamps have to clear that too.
  const bodyHalf = (z, y) => {
    if (z < tailZ - 0.02 || z > noseZ + 0.02) return 0;
    const zz = clamp(z, tailZ, noseZ);
    const f = 1 - 0.26 * (Math.abs(z - zz) / 0.02);
    const yb = sillAt(zz);
    const yt = beltAt(zz);
    const mid = (yb + yt) / 2;
    const half = ((yt - yb) / 2) * f;
    return halfAtY(halfWidthAt(zz) * f, mid - half, mid + half, 3.5, 5, y);
  };
  const bumperHalf = (zIn, zOut, z, y) => {
    const t = (z - zIn) / (zOut - zIn);
    if (t < 0 || t > 1) return 0;
    const w = halfWidthAt(z) * (1.005 - 0.30 * Math.pow(t, 3));
    const top = lerp(bumpHi, (bumpLo + bumpHi) / 2 + 0.02, Math.pow(t, 2.4));
    return halfAtY(w, bumpLo, top, 3, 4, y);
  };
  const widthAt = (z, y) => Math.max(bodyHalf(z, y),
    bumperHalf(noseZ - 0.12, noseZ + 0.08, z, y),
    bumperHalf(tailZ + 0.12, tailZ - 0.08, z, y));
  /** Foremost z at which the skin reaches out to |x| at height y. */
  const frontZ = (x, y) => {
    const ax = Math.abs(x);
    for (let z = noseZ + 0.08; z > noseZ - 1.4; z -= 0.004) if (widthAt(z, y) >= ax) return z;
    return noseZ - 1.4;
  };
  /** The same from the back. */
  const backZ = (x, y) => {
    const ax = Math.abs(x);
    for (let z = tailZ - 0.08; z < tailZ + 1.4; z += 0.004) if (widthAt(z, y) >= ax) return z;
    return tailZ + 1.4;
  };

  /**
   * Fits a lamp of half-width `hw` and height `h` into the nose (or tail) at
   * height `y`, as close to `cx` as the shape allows. It is pulled inboard
   * until its outer edge is still on the face of the car rather than round
   * the corner, then yawed and pitched to lie along the skin, and sunk so
   * that it stands just proud of it.
   */
  const fitLamp = (front, cx, hw, y, h, depth) => {
    const zAt = (x, yy) => (front ? frontZ(x, yy) : backZ(x, yy));
    for (let k = 0; k < 60; k++) {
      if (Math.abs(zAt(cx, y) - zAt(cx + hw, y)) <= 0.08) break;
      if (cx - hw > 0.05) cx -= 0.01;
      else hw *= 0.94;
    }
    // the foremost skin anywhere across the lamp's height, so no part of the
    // lens ends up behind the paint where the nose bulges below or above it
    const zs = [zAt(cx, y), zAt(cx, y - h * 0.45), zAt(cx, y + h * 0.45)];
    const zc = front ? Math.max(...zs) : Math.min(...zs);
    const yaw = Math.atan2(zAt(cx - hw, y) - zAt(cx + hw, y), 2 * hw);
    const sgn = front ? 1 : -1;
    const pitch = clamp(Math.atan2(zAt(cx, y + h * 0.3) - zAt(cx, y - h * 0.3), h * 0.6), -0.22, 0.22);
    return { cx, hw, zc, cz: zc - sgn * (depth / 2 - 0.022), y, yaw, pitch, front };
  };
  /** Moves geometry built around the origin onto a fitted lamp, on side sx. */
  const onLamp = (geo, f, sx) => {
    geo.rotateX(f.pitch);
    geo.rotateY(f.yaw * sx);
    geo.translate(sx * f.cx, f.y, f.cz);
    return geo;
  };

  // ---- grille ------------------------------------------------------------
  const sporty = !!spec.spoiler;
  const electric = !!spec.voice?.electric;
  const grilleY = sillY + spec.bodyHeight * 0.62;
  const grilleH = spec.bodyHeight * (electric ? 0.16 : 0.24);
  detail.push(roundedBlock(W * 0.5, grilleH, 0.1, 0, grilleY, noseZ - 0.03, 0x16181c, 3));
  if (Q.trim && !electric) {
    // slats across the opening, and a surround around it
    const bars = sporty ? 5 : 4;
    // only as wide as the nose stays flat — further out it curves away
    const z0 = frontZ(0, grilleY);
    let span = W * 0.235;
    while (span > W * 0.1 && frontZ(span, grilleY) < z0 - 0.012) span -= 0.01;
    for (let i = 0; i < bars; i++) {
      const y = grilleY - grilleH * 0.34 + (grilleH * 0.68 * i) / (bars - 1);
      const g = box(span * 2, grilleH * 0.09, 0.035, 0, y, z0 - 0.004,
        sporty ? 0x2b2e33 : 0xb5bac2);
      (sporty ? detail : chrome).push(g);
    }
    chrome.push(roundedBlock(span * 2.2, grilleH * 1.16, 0.05, 0, grilleY, z0 - 0.03,
      sporty ? 0x2b2e33 : 0xbfc4cc, 3));
  }
  // lower air intake under the bumper
  if (Q.trim) {
    detail.push(roundedBlock(W * 0.56, spec.bodyHeight * 0.16, 0.07, 0,
      bumpLo + spec.bodyHeight * 0.08, noseZ + 0.015, 0x14161a, 3));
  }

  // number plates: painted steel, not brightwork — a mirrored plate goes black
  detail.push(box(W * 0.25, 0.11, 0.03, 0, bumpLo + 0.16, noseZ + 0.04, 0xdfe3e9));
  detail.push(box(W * 0.25, 0.11, 0.03, 0, bumpLo + 0.16, tailZ - 0.04, 0xdfe3e9));

  // ---- mirrors, handles, sills -------------------------------------------
  // The mirror is mounted on the top of the door, where the glass meets the
  // belt line, and its arm reaches out past the widest point of the door.
  const mz = cabFront - 0.1;
  const mt = clamp((mz - cabBack) / Math.max(0.001, cabLen), 0, 1);
  const glassHalf = spec.tall
    ? (W / 2) * 0.99 * (1 - 0.10 * smoothstep(0.88, 1, mt) - 0.07 * (1 - smoothstep(0, 0.12, mt)))
    : W * 0.468 * (1 - 0.11 * (1 - smoothstep(0, 0.16, mt)) - 0.13 * smoothstep(0.84, 1, mt));
  const doorTop = Math.max(bodyHalf(mz, beltY - 0.03), glassHalf);
  const doorWide = Math.max(bodyHalf(mz, beltY - 0.1), doorTop);
  const mBase = Math.min(doorTop, glassHalf) - 0.01;
  const mHead = doorWide + 0.1;
  const armLen = Math.max(0.04, mHead - 0.07 - mBase);
  for (const sx of [-1, 1]) {
    // a foot on the door, and the arm out to the housing
    detail.push(roundedBlock(0.06, 0.05, 0.13, sx * (mBase + 0.02), beltY + 0.02, mz, 0x2a2d32, 3));
    detail.push(box(armLen, 0.035, 0.06, sx * (mBase + armLen / 2), beltY + 0.06, mz, 0x2a2d32));
    detail.push(roundedBlock(0.16, 0.11, 0.07, sx * mHead, beltY + 0.08, mz, 0x2a2d32, 3));
    // the glass in the mirror: a real reflective face, not a black blob
    chrome.push(box(0.115, 0.075, 0.012, sx * mHead, beltY + 0.085, mz - 0.042, 0xdde3ea));
    // side repeater, laid on the wing itself
    if (Q.trim) {
      const rz = Math.min(cabFront + 0.06, noseZ - 0.3);
      const ry = Math.min(beltY - 0.04, beltAt(rz) - 0.07);
      const rx = bodyHalf(rz, ry);
      if (rx > 0.1) signGeos.push(box(0.016, 0.028, 0.09, sx * (rx + 0.002), ry, rz, 0xff9a1f));
    }
    for (const hz of [cabMid - cabLen * 0.1, cabMid + cabLen * 0.2]) {
      const hx = bodyHalf(hz, beltY - 0.17);
      if (hx > 0.1) {
        chrome.push(roundedBlock(0.035, 0.05, 0.17, sx * (hx + 0.006), beltY - 0.17, hz, 0xb9bec6, 3));
      }
    }
  }

  // ---- exhaust -----------------------------------------------------------
  // Tucked under the valance, not bolted to the back panel: the tip should be
  // something you notice from behind, not a barrel hanging off the bumper.
  if (!electric) {
    const tipY = bumpLo - 0.055;
    for (const sx of (sporty ? [-1, 1] : [1])) {
      chrome.push(tint(
        new THREE.CylinderGeometry(0.036, 0.042, 0.13, 10)
          .rotateX(Math.PI / 2)
          .translate(sx * W * 0.26, tipY, tailZ + 0.015),
        0xa8aeb6
      ));
      // the pipe is hollow: a dark bore stops it reading as a peg
      detail.push(tint(
        new THREE.CylinderGeometry(0.026, 0.026, 0.04, 10)
          .rotateX(Math.PI / 2)
          .translate(sx * W * 0.26, tipY, tailZ - 0.028),
        0x141619
      ));
    }
  }

  // ---- skirts, splitter, diffuser -------------------------------------------
  if (Q.trim && !spec.tall) {
    const skirtLen = spec.wheelBase - archR * 2 + 0.04;
    for (const sx of [-1, 1]) {
      detail.push(roundedBlock(0.05, 0.07, skirtLen, sx * (bodyHalf(0, sillY + 0.04) - 0.012),
        sillY + 0.01, 0, 0x16181b, 3));
    }
    if (sporty) {
      // carbon splitter lip under the nose, and fins in a rear diffuser
      detail.push(roundedBlock(W * 0.82, 0.022, 0.16, 0, bumpLo - 0.015, noseZ - 0.02, 0x111214, 3));
      detail.push(box(W * 0.62, 0.02, 0.36, 0, bumpLo - 0.02, tailZ + 0.2, 0x111214));
      for (let i = -2; i <= 2; i++) {
        detail.push(box(0.012, 0.09, 0.34, i * W * 0.11, bumpLo + 0.02, tailZ + 0.19, 0x15161a));
      }
    }
  }

  // ---- lamps -------------------------------------------------------------
  // Each lamp is a dark recess with the lens set into it, so it catches a
  // shadow line instead of sitting on the paint like a sticker.
  // The lamps sit where the nose is still full width: high up, a low bonnet
  // has already curved away and would bury them.
  const hy = Math.max(bumpHi + 0.06,
    Math.min(sillY + spec.bodyHeight * 0.58, beltAt(noseZ - 0.12) - 0.13));
  // Every lamp is fitted to the skin (see fitLamp): pulled in from the corner
  // until it lies on the face of the nose, turned to follow its curve, and
  // stood just proud of it — never hanging off the wing, never swallowed.
  const headFit = fitLamp(true, W * 0.27, W * 0.115, hy + 0.012, 0.14, 0.10);
  const drlFit = fitLamp(true, headFit.cx, Math.min(W * 0.10, headFit.hw * 0.9), hy - 0.075, 0.034, 0.06);
  const indFit = fitLamp(true, W * 0.34, W * 0.0375, bumpLo + 0.13, 0.085, 0.07);
  const tailFit = fitLamp(false, W * 0.29, W * 0.115, Math.max(bumpHi + 0.08,
    Math.min(sillY + spec.bodyHeight * 0.6, beltAt(tailZ + 0.12) - 0.13)), 0.17, 0.10);
  const revFit = fitLamp(false, W * 0.20, W * 0.035, tailFit.y - 0.075, 0.05, 0.03);
  const lampW = headFit.hw * 2;
  for (const sx of [-1, 1]) {
    if (Q.trim) {
      // Modern lamp: a polished reflector bowl behind a clear lens, with two
      // projector units in it. Only the projectors light up, the bowl just
      // reflects — which is what makes a lamp look like glass and metal
      // instead of a painted beige block.
      chrome.push(onLamp(roundedBlock(lampW, 0.14, 0.10, 0, 0, 0, 0xdfe4ea, Q.blockSeg), headFit, sx));
      for (const k of [-1, 1]) {
        const px = k * lampW * 0.2;
        const proj = new THREE.CylinderGeometry(0.03, 0.034, 0.03, 16);
        proj.rotateX(Math.PI / 2);
        proj.translate(px, 0.004, 0.039);
        headGeos.push(tint(onLamp(proj, headFit, sx), 0xfff6e4));
        const bezel = new THREE.TorusGeometry(0.036, 0.006, 4, 16);
        bezel.translate(px, 0.004, 0.045);
        detail.push(tint(onLamp(bezel, headFit, sx), 0x1a1c20));
      }
      // daytime running light, on whenever the car is
      signGeos.push(onLamp(roundedBlock(drlFit.hw * 2, 0.034, 0.06, 0, 0, 0, 0xe8f2ff, 3), drlFit, sx));
    } else {
      headGeos.push(onLamp(roundedBlock(lampW, 0.14, 0.10, 0, 0, 0, 0xfff3d6, Q.blockSeg), headFit, sx));
    }
    // Indicator down in the bumper corner rather than beside the lamp: up at
    // lamp height there is no room left between the lens and the wing.
    signGeos.push(onLamp(roundedBlock(indFit.hw * 2, 0.085, 0.07, 0, 0, 0, 0xff9a1f, 3), indFit, sx));
    tailGeos.push(onLamp(roundedBlock(tailFit.hw * 2, 0.17, 0.10, 0, 0, 0, 0xd8241f, Q.blockSeg), tailFit, sx));
  }
  const ty = tailFit.y;
  const tailBack = backZ(0, ty);
  // a light bar joining them, which is how anything modern signs its own name
  if (Q.trim && (electric || sporty)) {
    const span = Math.max(0.1, tailFit.cx - tailFit.hw * 0.5);
    tailGeos.push(box(span * 2, 0.045, 0.04, 0, ty, tailBack + 0.012, 0xd8241f));
  }
  // reversing lamps and a high-level brake light
  if (Q.trim) {
    for (const sx of [-1, 1]) {
      signGeos.push(onLamp(box(revFit.hw * 2, 0.05, 0.03, 0, 0, 0, 0xf2f6ff), revFit, sx));
    }
    // high-level brake light on the boot lid, just under its top edge
    const by = spec.tall ? beltY + 0.02 : bodyTopAt(tailZ + 0.06, W * 0.15) - 0.03;
    tailGeos.push(box(W * 0.30, 0.035, 0.03, 0, by, backZ(W * 0.15, by) + 0.008, 0xd8241f));
  }

  if (spec.bullBar) {
    // Bolted to the bumper: the bar sits a hand's width ahead of its face,
    // with brackets back into it.
    const y = sillY + 0.3;
    const bx = W * 0.29;
    const face = Math.max(frontZ(bx, y), frontZ(bx, bumpLo + 0.12));
    const bz = face + 0.09;
    detail.push(roundedBlock(W * 0.84, 0.09, 0.09, 0, y, bz, 0x9aa0a8, 3));
    for (const sx of [-1, 1]) {
      detail.push(box(0.07, 0.46, 0.08, sx * bx, y + 0.2, bz, 0x9aa0a8));
      const back = frontZ(bx, y) - 0.03;
      detail.push(box(0.05, 0.06, bz - back, sx * bx, y, (bz + back) / 2, 0x6d727a));
    }
  }

  const lamps = {
    head: [-1, 1].map((sx) => [sx * headFit.cx, headFit.y, headFit.zc + 0.08]),
    tail: [-1, 1].map((sx) => [sx * tailFit.cx, ty, tailFit.zc - 0.06])
  };

  // ------------------------------------------------------------- wheels
  const wsplit = wheelGeometry(wheelR, wheelW, Q.wheelSeg, spec.rim, Q.trim);
  const wheel = Q.trim ? wsplit.rim : wsplit;
  const tyre = Q.trim ? wsplit.tyre : null;
  const wheelL = Q.trim ? mirrorX(wheel) : null;
  const tyreL = tyre ? mirrorX(tyre) : null;
  const caliper = Q.trim ? caliperGeometry(wheelR, wheelW, sporty ? 0xc22a24 : 0x6b7078) : null;
  const wheels = [
    { x: -track, y: wheelR, z: axleF, front: true },
    { x: track, y: wheelR, z: axleF, front: true },
    { x: -track, y: wheelR, z: axleR, front: false },
    { x: track, y: wheelR, z: axleR, front: false }
  ];

  const merge = (arr) => {
    const valid = arr.filter(Boolean);
    if (!valid.length) return null;
    const m = mergeGeometries(valid, false);
    if (!m) {
      console.warn(`[${spec.id}] geometry merge failed`);
      return valid[0];
    }
    valid.forEach((g) => g.dispose());
    return m;
  };
  const copies = (arr) => arr.map((g) => g.clone());

  return {
    paint: merge(paint),
    detail: merge(detail),
    // brightwork gets its own mesh: chrome only looks like chrome when it is
    // nearly a mirror, and that is a different material from matte trim
    chrome: merge(chrome),
    glass: merge(glass),
    // everything that glows, merged for the instanced traffic cars
    glow: merge([...copies(signGeos), ...copies(headGeos), ...copies(tailGeos)]),
    // …and split apart, so the player's lights can be driven independently
    signGlow: merge(signGeos),
    headLight: merge(headGeos),
    tailLight: merge(tailGeos),
    wheel,
    wheelL,
    tyre,
    tyreL,
    caliper,
    wheels,
    lamps,
    track,
    spec,
    dims: { sillY, beltY, roofY }
  };
}

/**
 * Turns loose geometry lists into the part set every caller expects. The car
 * loft builds its own; the pram hands its pieces here instead.
 */
function assemble(spec, Q, p) {
  const merge = (arr) => {
    const valid = arr.filter(Boolean);
    if (!valid.length) return null;
    const m = mergeGeometries(valid, false);
    if (!m) {
      console.warn(`[${spec.id}] geometry merge failed`);
      return valid[0];
    }
    valid.forEach((g) => g.dispose());
    return m;
  };
  const copies = (arr) => arr.map((g) => g.clone());
  const wheelR = spec.wheelRadius;

  const wsplit = wheelGeometry(wheelR, spec.wheelWidth ?? 0.1, Q.wheelSeg, spec.rim, Q.trim);
  const wheel = Q.trim ? wsplit.rim : wsplit;
  const tyre = Q.trim ? wsplit.tyre : null;
  return {
    paint: merge(p.paint),
    detail: merge(p.detail),
    chrome: merge(p.chrome ?? []),
    glass: merge(p.glass),
    glow: merge([...copies(p.signGeos), ...copies(p.headGeos), ...copies(p.tailGeos)]),
    signGlow: merge(p.signGeos),
    headLight: merge(p.headGeos),
    tailLight: merge(p.tailGeos),
    wheel,
    wheelL: Q.trim ? mirrorX(wheel) : null,
    tyre,
    tyreL: tyre ? mirrorX(tyre) : null,
    caliper: null,                 // a pram does not have brakes worth modelling
    wheels: p.wheels,
    spec,
    dims: { sillY: wheelR, beltY: wheelR + 0.4, roofY: wheelR + 0.9 }
  };
}

/**
 * Materials.
 *
 * Car paint is not one layer but two: coloured basecoat under a clear
 * lacquer. `MeshPhysicalMaterial` models exactly that with `clearcoat`, and
 * it is the difference between a car that looks moulded from plastic and one
 * that looks painted — the highlight from the sky rides on top of the colour
 * instead of being tinted by it.
 *
 * That second specular lobe costs shader time, so only the player's car gets
 * it, and only where the device can afford it; the traffic keeps the plain
 * standard material.
 */
/**
 * The scene's environment map is the procedural sky with the sun still in it,
 * so its radiance runs well above 1 and the world only takes a tenth of it as
 * diffuse light (see `world/reflections.js`). A mirror wants the other nine
 * tenths back, which is what this multiplier is: `ENV * 1` means "reflects
 * the sky as brightly as the sky actually is".
 */
const ENV = 10;

const MATS = {
  paint: (rich = false) => (rich
    ? new THREE.MeshPhysicalMaterial({
      color: 0xffffff, roughness: 0.28, metalness: 0.55,
      clearcoat: 1, clearcoatRoughness: 0.055, envMapIntensity: ENV * 0.85
    })
    : new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.26, metalness: 0.6, envMapIntensity: ENV * 0.8
    })),
  detail: () => new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.62, metalness: 0.3, envMapIntensity: ENV * 0.35
  }),
  chrome: () => new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.16, metalness: 1, envMapIntensity: ENV * 1.2
  }),
  glass: () => new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.05, metalness: 0.35,
    transparent: true, opacity: 0.66, envMapIntensity: ENV * 1.1
  }),
  // forged alloy: metal through and through, lightly brushed
  rim: () => new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.24, metalness: 0.92, envMapIntensity: ENV * 0.95
  }),
  // brake calipers are painted and lacquered, so they shine but are not metal
  caliper: () => new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.4, metalness: 0.1,
    clearcoat: 0.8, clearcoatRoughness: 0.08, envMapIntensity: ENV * 0.5
  }),
  glow: () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: 0x555555 })
};

/**
 * Full-detail car for the player: separate steerable front wheels and
 * light groups that can flare under braking or reversing.
 */
export function createPlayerCar(spec, colourHex) {
  const parts = buildCarParts(spec, 'high');
  const group = new THREE.Group();
  group.name = `car-${spec.id}`;
  // yaw about the world axis first, then lean with the ground underneath
  group.rotation.order = 'YXZ';

  const paintMat = MATS.paint(RICH_PAINT);
  paintMat.color.setHex(colourHex);
  const style = spec.paintStyle?.id ?? 'metalik';
  if (spec.paintStyle) {
    paintMat.roughness = spec.paintStyle.roughness;
    paintMat.metalness = spec.paintStyle.metalness;
  }
  if (paintMat.isMeshPhysicalMaterial) {
    // matte paint has no lacquer over it; pearl has a very deep one
    paintMat.clearcoat = style === 'mat' ? 0.1 : 1;
    paintMat.clearcoatRoughness = style === 'sedef' ? 0.02 : style === 'mat' ? 0.6 : 0.035;
    // Under the lacquer the basecoat is rougher than it looks: the gloss is
    // all in the clear layer. That is what keeps the colour rich at grazing
    // angles while the reflection on top stays sharp.
    if (style !== 'mat') paintMat.roughness = Math.max(paintMat.roughness, 0.32);
    if (style === 'sedef') {
      // pearl: a thin interference film that shifts the hue with the angle
      paintMat.iridescence = 0.4;
      paintMat.iridescenceIOR = 1.6;
      paintMat.iridescenceThicknessRange = [260, 420];
    }
    paintMat.specularIntensity = 1;
  }
  // flakes only belong in metallic and pearl paint
  if (style === 'metalik' || style === 'sedef') {
    addPaintFlakes(paintMat, style === 'sedef' ? 0.18 : 0.28);
  } else if (!spec.paintStyle && RICH_PAINT) {
    addPaintFlakes(paintMat, 0.22);
  }
  const detailMat = MATS.detail();
  const chromeMat = MATS.chrome();
  const glassMat = MATS.glass();
  if (spec.glassOpacity !== undefined) glassMat.opacity = spec.glassOpacity;

  const bodyRoot = new THREE.Group();
  group.add(bodyRoot);

  const paintMesh = new THREE.Mesh(parts.paint, paintMat);
  paintMesh.castShadow = true;
  bodyRoot.add(paintMesh);

  const detailMesh = new THREE.Mesh(parts.detail, detailMat);
  detailMesh.castShadow = true;
  bodyRoot.add(detailMesh);

  if (parts.chrome) {
    const chromeMesh = new THREE.Mesh(parts.chrome, chromeMat);
    chromeMesh.castShadow = true;
    bodyRoot.add(chromeMesh);
  }

  if (parts.glass) bodyRoot.add(new THREE.Mesh(parts.glass, glassMat));

  const headMat = new THREE.MeshBasicMaterial({ color: 0x554b38, toneMapped: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0x521411, toneMapped: false });
  const signMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: 0xffffff });

  if (parts.headLight) bodyRoot.add(new THREE.Mesh(parts.headLight, headMat));
  if (parts.tailLight) bodyRoot.add(new THREE.Mesh(parts.tailLight, tailMat));
  if (parts.signGlow) bodyRoot.add(new THREE.Mesh(parts.signGlow, signMat));
  parts.glow?.dispose();

  // Rims are metal: polished alloy, or painted and lacquered for the dark
  // and gold options. The tyre is rubber and has a material of its own.
  const wheelMat = parts.tyre ? MATS.rim() : MATS.detail();
  const tyreMat = parts.tyre ? tyreMaterial() : null;
  const caliperMat = parts.tyre ? MATS.caliper() : detailMat;
  const wheelMeshes = parts.wheels.map((w) => {
    const holder = new THREE.Group();
    holder.position.set(w.x, w.y, w.z);
    // The rim is dished, so the two sides of the car need mirrored copies —
    // one geometry on both sides shows the back of the left-hand wheels.
    const left = !(w.x > 0 || !parts.wheelL);
    const geo = left ? parts.wheelL : parts.wheel;
    let mesh = new THREE.Mesh(geo, wheelMat);
    mesh.castShadow = true;
    if (parts.tyre) {
      // rim and tyre turn together, so they share a parent that spins
      const spinner = new THREE.Group();
      spinner.add(mesh);
      const tyreMesh = new THREE.Mesh(left && parts.tyreL ? parts.tyreL : parts.tyre, tyreMat);
      tyreMesh.castShadow = true;
      spinner.add(tyreMesh);
      mesh = spinner;
    }
    if (w.s) mesh.scale.setScalar(w.s);
    holder.add(mesh);
    // the caliper hangs off the upright, so it stays put while the wheel turns
    if (parts.caliper) {
      const cal = new THREE.Mesh(parts.caliper, caliperMat);
      if (w.x < 0) cal.scale.x = -1;
      if (w.s) cal.scale.multiplyScalar(w.s);
      holder.add(cal);
    }
    holder.userData.front = w.front;
    holder.userData.spin = mesh;
    // rest position, so the suspension has something to travel around
    holder.userData.baseX = w.x;
    holder.userData.baseY = w.y;
    holder.userData.baseZ = w.z;
    // a pram runs small castors up front and larger wheels behind
    holder.userData.radius = w.r ?? spec.wheelRadius;
    group.add(holder);
    return holder;
  });

  // ---- grounding and lamp halos --------------------------------------------
  // Outside bodyRoot on purpose: the damage system deforms every mesh in
  // there, and the shadow belongs to the road, not to the body on its springs.
  if (parts.track !== undefined || spec.body === 'pram') {
    const axles = parts.wheels.map((w) => w.z);
    const shadow = contactShadow(spec, parts.track ?? spec.width / 2 - 0.06,
      Math.max(...axles), Math.min(...axles));
    group.add(shadow);
  }
  const halos = { head: [], tail: [] };
  if (parts.lamps) {
    for (const p of parts.lamps.head) {
      const h = lampHalo(0xfff1d8, spec.width * 0.55);
      h.position.set(p[0], p[1], p[2]);
      bodyRoot.add(h);
      halos.head.push(h);
    }
    for (const p of parts.lamps.tail) {
      const h = lampHalo(0xff2a1c, spec.width * 0.4);
      h.position.set(p[0], p[1], p[2]);
      bodyRoot.add(h);
      halos.tail.push(h);
    }
  }

  return {
    group,
    bodyRoot,
    halos,
    /**
     * Drives the lamp halos: `head` and `tail` run 0–1 with the lamp output,
     * `night` from day to full dark. In daylight a halo is nearly invisible,
     * as it would be through a real lens.
     */
    setLampGlow(head, tail, night) {
      const k = 0.18 + 0.82 * night;
      for (const h of halos.head) {
        h.material.opacity = head * k * 0.9;
        h.visible = h.material.opacity > 0.01;
        h.scale.setScalar(h.userData.size * (0.7 + 0.5 * head));
      }
      for (const h of halos.tail) {
        h.material.opacity = tail * (0.35 + 0.65 * night) * 0.85;
        h.visible = h.material.opacity > 0.01;
        h.scale.setScalar(h.userData.size * (0.6 + 0.6 * tail));
      }
    },
    paintMat,
    detailMat,
    chromeMat,
    glassMat,
    headMat,
    tailMat,
    signMat,
    wheelMat,
    tyreMat,
    wheelMeshes,
    spec,
    setColour(hex) { paintMat.color.setHex(hex); }
  };
}

export { MATS as CAR_MATERIALS };

/**
 * One parked car, for drawing instanced: the body on its own (white, tinted
 * per instance) and everything else — glass, bumpers, lamps, plates, wheels —
 * in a second vertex-coloured geometry.
 */
export function parkedCarTemplate(spec) {
  const parts = buildCarParts(spec, 'parked');
  const { sillY } = parts.dims;
  const L = spec.length;
  const W = spec.width;
  const noseZ = L / 2;
  const tailZ = -L / 2;
  // There are thousands of these, so the trim, chrome and lamp lenses of a
  // full car — three quarters of its triangles — are replaced by a few boxes:
  // dark bumpers and the four lamps, which is all that reads from the road.
  const hy = sillY + spec.bodyHeight * 0.58;
  const ty = sillY + spec.bodyHeight * 0.6;
  const bump = sillY + spec.bodyHeight * 0.18;
  const list = [
    parts.glass,
    box(W * 0.92, spec.bodyHeight * 0.34, 0.16, 0, bump, noseZ - 0.02, 0x2a2d31),
    box(W * 0.92, spec.bodyHeight * 0.34, 0.16, 0, bump, tailZ + 0.02, 0x2a2d31),
    box(W * 0.2, 0.11, 0.06, -W * 0.3, hy, noseZ - 0.06, 0xdfe3e6),
    box(W * 0.2, 0.11, 0.06, W * 0.3, hy, noseZ - 0.06, 0xdfe3e6),
    box(W * 0.2, 0.12, 0.06, -W * 0.3, ty, tailZ + 0.06, 0x9a1b17),
    box(W * 0.2, 0.12, 0.06, W * 0.3, ty, tailZ + 0.06, 0x9a1b17),
    box(W * 0.24, 0.1, 0.03, 0, bump + 0.12, noseZ + 0.07, 0xdfe3e9),
    box(W * 0.24, 0.1, 0.03, 0, bump + 0.12, tailZ - 0.07, 0xdfe3e9)
  ].filter(Boolean);
  for (const w of parts.wheels) {
    const g = parts.wheel.clone();
    g.translate(w.x, w.y, w.z);
    list.push(g);
  }
  const merged = mergeGeometries(list, false);
  list.forEach((g) => g.dispose());
  for (const k of ['detail', 'chrome', 'glow', 'signGlow', 'headLight', 'tailLight', 'wheel', 'wheelL', 'tyre', 'tyreL', 'caliper']) {
    parts[k]?.dispose?.();
  }
  // Two meshes: the body takes a colour per car, the rest stays as it is.
  return { paint: parts.paint, rest: merged };
}
