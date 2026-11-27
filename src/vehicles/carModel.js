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
  low: { rings: 16, pts: 12, cabRings: 8, cabPts: 10, wheelSeg: 9, blockSeg: 2, trim: false }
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
  if (spec.bed) {
    const bedBack = tailZ + 0.06;
    const bedFront = cabBack - 0.04;
    const bedY = beltY + 0.24;
    paint.push(box(W * 0.98, 0.5, 0.09, 0, bedY, bedBack, 0xffffff));
    for (const sx of [-1, 1]) {
      paint.push(box(0.09, 0.5, bedFront - bedBack, sx * W * 0.485, bedY, (bedBack + bedFront) / 2, 0xffffff));
    }
    detail.push(box(W * 0.92, 0.05, bedFront - bedBack, 0, beltY + 0.01, (bedBack + bedFront) / 2, 0x3a3d42));
  }

  if (spec.spoiler) {
    detail.push(roundedBlock(W * 0.84, 0.06, 0.3, 0, beltY + 0.3, tailZ + 0.3, 0x1c1e22, 3));
    for (const sx of [-1, 1]) {
      detail.push(box(0.06, 0.28, 0.2, sx * W * 0.34, beltY + 0.16, tailZ + 0.32, 0x1c1e22));
    }
  }

  if (spec.roofRack) {
    for (const sx of [-1, 1]) {
      detail.push(roundedBlock(0.07, 0.07, cabLen * 0.76, sx * W * 0.27, roofY + 0.07, cabMid, 0x2c3036, 3));
    }
    for (const dz of [-0.28, 0.28]) {
      detail.push(box(W * 0.58, 0.05, 0.05, 0, roofY + 0.07, cabMid + cabLen * dz, 0x2c3036));
    }
  }

  if (spec.taxiSign) {
    detail.push(roundedBlock(0.74, 0.07, 0.3, 0, roofY + 0.05, cabMid + 0.1, 0x111111, 3));
    signGeos.push(roundedBlock(0.66, 0.15, 0.24, 0, roofY + 0.14, cabMid + 0.1, 0xffd23f, 3));
  }

  if (spec.lightBar) {
    const z = cabMid + 0.12;
    detail.push(roundedBlock(1.16, 0.07, 0.26, 0, roofY + 0.05, z, 0x16181c, 3));
    signGeos.push(roundedBlock(0.5, 0.13, 0.21, -0.3, roofY + 0.13, z, 0x2a5cff, 3));
    signGeos.push(roundedBlock(0.5, 0.13, 0.21, 0.3, roofY + 0.13, z, 0xff2a2a, 3));
  }

  if (spec.acUnit) {
    detail.push(roundedBlock(W * 0.5, 0.2, 1.1, 0, roofY + 0.1, cabBack + cabLen * 0.18, 0xd8d8d4, 3));
  }

  if (spec.bullBar) {
    const y = sillY + 0.3;
    detail.push(roundedBlock(W * 0.84, 0.09, 0.09, 0, y, noseZ + 0.16, 0x9aa0a8, 3));
    for (const sx of [-1, 1]) {
      detail.push(box(0.07, 0.46, 0.08, sx * W * 0.29, y + 0.2, noseZ + 0.16, 0x9aa0a8));
    }
  }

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

  // ---- grille ------------------------------------------------------------
  const sporty = !!spec.spoiler;
  const electric = !!spec.voice?.electric;
  const grilleY = sillY + spec.bodyHeight * 0.62;
  const grilleH = spec.bodyHeight * (electric ? 0.16 : 0.24);
  detail.push(roundedBlock(W * 0.5, grilleH, 0.1, 0, grilleY, noseZ - 0.03, 0x16181c, 3));
  if (Q.trim && !electric) {
    // slats across the opening, and a surround around it
    const bars = sporty ? 5 : 4;
    for (let i = 0; i < bars; i++) {
      const y = grilleY - grilleH * 0.34 + (grilleH * 0.68 * i) / (bars - 1);
      const g = box(W * 0.47, grilleH * 0.09, 0.035, 0, y, noseZ + 0.005,
        sporty ? 0x2b2e33 : 0xb5bac2);
      (sporty ? detail : chrome).push(g);
    }
    chrome.push(roundedBlock(W * 0.53, grilleH * 1.16, 0.05, 0, grilleY, noseZ - 0.045,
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
  for (const sx of [-1, 1]) {
    detail.push(box(0.07, 0.045, 0.11, sx * W * 0.49, beltY + 0.07, cabFront - 0.1, 0x2a2d32));
    detail.push(roundedBlock(0.16, 0.11, 0.07, sx * W * 0.56, beltY + 0.08, cabFront - 0.1, 0x2a2d32, 3));
    // the glass in the mirror: a real reflective face, not a black blob
    chrome.push(box(0.115, 0.075, 0.012, sx * W * 0.56, beltY + 0.085, cabFront - 0.142, 0xdde3ea));
    // side repeater
    if (Q.trim) {
      signGeos.push(box(0.035, 0.03, 0.10, sx * (W / 2 + 0.005), beltY - 0.04,
        cabFront + 0.06, 0xff9a1f));
    }
    chrome.push(roundedBlock(0.04, 0.05, 0.17, sx * (W / 2 - 0.01), beltY - 0.17,
      cabMid - cabLen * 0.1, 0xb9bec6, 3));
    chrome.push(roundedBlock(0.04, 0.05, 0.17, sx * (W / 2 - 0.01), beltY - 0.17,
      cabMid + cabLen * 0.2, 0xb9bec6, 3));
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
      detail.push(roundedBlock(0.05, 0.07, skirtLen, sx * (halfWidthAt(0) - 0.03),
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
  const hy = sillY + spec.bodyHeight * 0.58;
  for (const sx of [-1, 1]) {
    // No separate housing behind the lens. The nose narrows so sharply that
    // anything sunk in behind the lamp either pokes out through the wing or
    // fights the lens for the same surface; the recess has to come from the
    // lens sitting proud of a darker line, not from a box behind it.
    // Narrow enough to stay inside the wing. Wider than the body is at this
    // point and the paint cuts straight through the lens, leaving a torn edge
    // where the two surfaces cross.
    // Far enough forward that the lens face clears the nose cap: sunk level
    // with it, a curved nose swallows all but a sliver of the lamp.
    if (Q.trim) {
      // Modern lamp: a polished reflector bowl behind a clear lens, with two
      // projector units in it. Only the projectors light up, the bowl just
      // reflects — which is what makes a lamp look like glass and metal
      // instead of a painted beige block.
      chrome.push(roundedBlock(W * 0.23, 0.14, 0.10, sx * W * 0.27, hy + 0.012, noseZ + 0.005, 0xdfe4ea, Q.blockSeg));
      for (const k of [-1, 1]) {
        const px = sx * W * 0.27 + k * W * 0.045;
        const proj = new THREE.CylinderGeometry(0.03, 0.034, 0.03, 16);
        proj.rotateX(Math.PI / 2);
        proj.translate(px, hy + 0.016, noseZ + 0.044);
        headGeos.push(tint(proj, 0xfff6e4));
        const bezel = new THREE.TorusGeometry(0.036, 0.006, 4, 16);
        bezel.translate(px, hy + 0.016, noseZ + 0.05);
        detail.push(tint(bezel, 0x1a1c20));
      }
    } else {
      headGeos.push(roundedBlock(W * 0.23, 0.14, 0.10, sx * W * 0.27, hy + 0.012, noseZ + 0.005, 0xfff3d6, Q.blockSeg));
    }
    if (Q.trim) {
      // daytime running light, on whenever the car is
      signGeos.push(roundedBlock(W * 0.20, 0.034, 0.06, sx * W * 0.27, hy - 0.075, noseZ + 0.005, 0xe8f2ff, 3));
    }
    // Indicator down in the bumper corner rather than beside the lamp: up at
    // lamp height there is no room left between the lens and the wing.
    signGeos.push(roundedBlock(W * 0.075, 0.085, 0.07, sx * W * 0.34, bumpLo + 0.13, noseZ - 0.01, 0xff9a1f, 3));
  }

  const ty = sillY + spec.bodyHeight * 0.6;
  for (const sx of [-1, 1]) {
    tailGeos.push(roundedBlock(W * 0.23, 0.17, 0.10, sx * W * 0.29, ty, tailZ - 0.005, 0xd8241f, Q.blockSeg));
  }
  // a light bar joining them, which is how anything modern signs its own name
  if (Q.trim && (electric || sporty)) {
    tailGeos.push(box(W * 0.42, 0.045, 0.04, 0, ty, tailZ + 0.025, 0xd8241f));
  }
  // reversing lamps and a high-level brake light
  if (Q.trim) {
    for (const sx of [-1, 1]) {
      signGeos.push(box(W * 0.07, 0.05, 0.03, sx * W * 0.20, ty - 0.075, tailZ + 0.02, 0xf2f6ff));
    }
    tailGeos.push(box(W * 0.30, 0.035, 0.03, 0, beltY + (spec.tall ? 0.02 : -0.02), tailZ + 0.05, 0xd8241f));
  }

  const lamps = {
    head: [-1, 1].map((sx) => [sx * W * 0.27, hy + 0.012, noseZ + 0.09]),
    tail: [-1, 1].map((sx) => [sx * W * 0.29, ty, tailZ - 0.07])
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
