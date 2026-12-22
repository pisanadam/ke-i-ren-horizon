import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANDMARKS, METRO_LINES, TELEFERIK } from './mapData.js';
import { buildingAt } from './cityData.js';
import { reserve } from './reserve.js';
import { flagTexture } from '../textures.js';
import { lerp } from '../util/math.js';

/**
 * The things in the district that are not buildings on a footprint: Estergon
 * Kalesi on its hill, the cable car over the valley and the stairs down to
 * the metro.
 */

const COL = {
  stone: 0xb9ad96,
  stoneDark: 0x9c9280,
  roofRed: 0x8f3b2c,
  white: 0xe9e7e0,
  concrete: 0xc6c2b8,
  blue: 0x2f5f96,
  glassTint: 0x3d5f7a,
  metal: 0x8d939b,
  green: 0x3f7a3a,
  pitch: 0x2f7a3c,
  sand: 0xd3c39a,
  dark: 0x2b3037,
  gold: 0xc9a227
};

function tint(geo, colour) {
  const c = new THREE.Color(colour);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Small builder that accumulates tinted geometry in world space. */
export class Kit {
  constructor(origin, rot, size = 1) {
    this.solid = [];
    this.glass = [];
    this.glow = [];
    this.m = new THREE.Matrix4()
      .makeTranslation(origin.x, origin.y, origin.z)
      .multiply(new THREE.Matrix4().makeRotationY(rot))
      .multiply(new THREE.Matrix4().makeScale(size, size, size));
  }

  _place(geo, x, y, z, rotY = 0, bucket = 'solid', colour = COL.stone) {
    if (rotY) geo.rotateY(rotY);
    geo.translate(x, y, z);
    geo.applyMatrix4(this.m);
    this[bucket].push(tint(geo, colour));
    return geo;
  }

  box(w, h, d, x, y, z, colour = COL.stone, rotY = 0, bucket = 'solid') {
    return this._place(new THREE.BoxGeometry(w, h, d), x, y, z, rotY, bucket, colour);
  }

  cyl(rt, rb, h, seg, x, y, z, colour = COL.stone, rotY = 0, bucket = 'solid') {
    return this._place(new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z, rotY, bucket, colour);
  }

  cone(r, h, seg, x, y, z, colour = COL.roofRed, rotY = 0, bucket = 'solid') {
    return this._place(new THREE.ConeGeometry(r, h, seg), x, y, z, rotY, bucket, colour);
  }

  dome(r, seg, x, y, z, colour = COL.white, bucket = 'solid') {
    const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg / 2), 0, Math.PI * 2, 0, Math.PI / 2);
    return this._place(g, x, y, z, 0, bucket, colour);
  }

  /** World position of a local point (used for cable-car anchors etc.). */
  toWorld(x, y, z) {
    return new THREE.Vector3(x, y, z).applyMatrix4(this.m);
  }
}

function crenellate(kit, cx, cz, length, height, thickness, rotY, colour) {
  const merlons = Math.max(2, Math.floor(length / 2.2));
  for (let i = 0; i < merlons; i++) {
    if (i % 2) continue;
    const t = (i / (merlons - 1) - 0.5) * length;
    const ox = Math.cos(rotY) * t;
    const oz = -Math.sin(rotY) * t;
    kit.box(1.1, 0.9, thickness, cx + ox, height + 0.45, cz + oz, colour, rotY);
  }
}

// ---------------------------------------------------------------- ESTERGON
function estergon(kit, deep = 3) {
  const R = 34;
  // rock plinth
  kit.cyl(R + 5, R + 9, 4 + deep, 12, 0, 1.5 - (4 + deep) / 2, 0, COL.stoneDark);
  kit.cyl(R + 2, R + 4, 2.2, 12, 0, 2.2, 0, COL.stone);

  // curtain wall — a square with round corner towers
  const wallH = 9.5;
  const half = 26;
  const sides = [
    { x: 0, z: half, rot: 0, len: half * 2 },
    { x: 0, z: -half, rot: 0, len: half * 2 },
    { x: half, z: 0, rot: Math.PI / 2, len: half * 2 },
    { x: -half, z: 0, rot: Math.PI / 2, len: half * 2 }
  ];
  for (const s of sides) {
    kit.box(s.len, wallH, 2.4, s.x, 3.2 + wallH / 2, s.z, COL.stone, s.rot);
    crenellate(kit, s.x, s.z, s.len - 3, 3.2 + wallH, 2.4, s.rot, COL.stoneDark);
  }

  // corner towers with conical roofs
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const tx = sx * half;
    const tz = sz * half;
    kit.cyl(4.2, 4.8, 15, 12, tx, 3.2 + 7.5, tz, COL.stone);
    kit.cyl(4.7, 4.7, 1.1, 12, tx, 3.2 + 15.2, tz, COL.stoneDark);
    kit.cone(5.4, 7.5, 12, tx, 3.2 + 19.4, tz, COL.roofRed);
    kit.box(0.14, 2.4, 0.14, tx, 3.2 + 24.2, tz, COL.metal);
  }

  // gatehouse
  kit.box(11, 12.5, 5, 0, 3.2 + 6.25, half, COL.stone);
  kit.box(4.6, 6.6, 6.2, 0, 3.2 + 3.3, half, COL.dark);
  kit.cyl(2.3, 2.3, 6.2, 12, 0, 3.2 + 6.6, half, COL.dark, Math.PI / 2);
  crenellate(kit, 0, half, 10, 3.2 + 12.5, 5, 0, COL.stoneDark);

  // keep
  kit.box(20, 20, 16, 0, 3.2 + 10, -4, COL.stone);
  kit.box(21, 1.2, 17, 0, 3.2 + 20.4, -4, COL.stoneDark);
  const roof = new THREE.ConeGeometry(15, 11, 4);
  roof.rotateY(Math.PI / 4);
  roof.translate(0, 3.2 + 26.5, -4);
  roof.applyMatrix4(kit.m);
  kit.solid.push(tint(roof, COL.roofRed));

  // stair tower
  kit.cyl(3.2, 3.6, 26, 10, 9, 3.2 + 13, 3, COL.stone);
  kit.cone(4.2, 6, 10, 9, 3.2 + 29, 3, COL.roofRed);

  // windows facing the valley
  for (let i = -1; i <= 1; i++) {
    kit.box(1.6, 2.6, 0.3, i * 6, 3.2 + 13, -12.2, COL.dark, 0, 'glow');
  }

  // flag
  kit.cyl(0.1, 0.1, 9, 6, -9, 3.2 + 24, 3, COL.metal);
  return {
    flag: kit.toWorld(-9, 3.2 + 27.2, 3),
    top: kit.toWorld(0, 3.2 + 22, -4)
  };
}

// ------------------------------------------------------------------- METRO
/** The way down to the platforms: a stair under a glass lid, and the sign. */
function metroStairs(kit) {
  const W = 2.1;
  const L = 4.2;
  // parapet round the stair, open at the pavement end
  kit.box(0.22, 1.05, L * 2, -W, 0.5, 0, COL.concrete);
  kit.box(0.22, 1.05, L * 2, W, 0.5, 0, COL.concrete);
  kit.box(W * 2, 1.05, 0.22, 0, 0.5, -L, COL.concrete);
  kit.box(W * 2 - 0.2, 0.06, L * 2, 0, 0.12, 0, 0x15181b);
  for (let i = 0; i < 5; i++) kit.box(W * 2 - 0.3, 0.1, 0.5, 0, 0.3 - i * 0.035, L - 0.4 - i * 0.62, i % 2 ? 0x8d8a83 : 0x77746d);
  // lid
  for (const x of [-W, W]) for (const z of [-L + 0.2, 0, L - 0.2]) kit.box(0.12, 2.7, 0.12, x, 1.35, z, COL.dark);
  kit.box(W * 2 + 0.5, 0.14, L * 2 + 0.6, 0, 2.76, 0, 0xc6282d);
  kit.box(W * 2, 1.5, 0.05, 0, 1.8, -L, COL.glassTint, 0, 'glass');
  for (const x of [-W, W]) kit.box(0.05, 1.5, L * 2 - 0.4, x, 1.8, 0, COL.glassTint, 0, 'glass');
  kit.box(W * 1.6, 0.06, 0.5, 0, 2.66, L - 0.6, 0xfff1d6, 0, 'glow');
  // the red M
  kit.cyl(0.09, 0.09, 4.6, 8, W + 1, 2.3, L, COL.metal);
  kit.box(1.1, 1.1, 0.16, W + 1, 4.6, L, 0xd0342c, 0, 'glow');
  for (const s of [1, -1]) {
    const z = L + s * 0.1;
    kit.box(0.14, 0.66, 0.05, W + 0.68, 4.6, z, 0xffffff, 0, 'glow');
    kit.box(0.14, 0.66, 0.05, W + 1.32, 4.6, z, 0xffffff, 0, 'glow');
    kit.box(0.14, 0.34, 0.05, W + 0.88, 4.76, z, 0xffffff, 0, 'glow');
    kit.box(0.14, 0.34, 0.05, W + 1.12, 4.76, z, 0xffffff, 0, 'glow');
    kit.box(0.14, 0.2, 0.05, W + 1, 4.6, z, 0xffffff, 0, 'glow');
  }
}

/** Where a station's stairs fit: on a pavement, clear of tarmac and houses. */
function stairSpot(network, st) {
  const S = network.seg;
  let best = null;
  for (let ring = 4; ring < 46; ring += 2) {
    for (let a = 0; a < 16; a++) {
      const x = st.x + Math.cos(a * 0.3927) * ring;
      const z = st.z + Math.sin(a * 0.3927) * ring;
      let room = Infinity;
      let near = null;
      network.eachNear(x, z, 14, (i, d) => { if (d - S.hw[i] < room) { room = d - S.hw[i]; near = i; } });
      if (near === null || room < 3.1) continue;
      if (buildingAt(x, z, 3.4) >= 0) continue;
      const score = ring + Math.abs(room - 3.6) * 3;
      if (!best || score < best.score) best = { x, z, yaw: Math.atan2(S.dx[near], S.dz[near]), score };
    }
    if (best && ring > best.score) break;
  }
  return best ?? { x: st.x, z: st.z, yaw: 0 };
}

// ------------------------------------------------------------------- KULE
/**
 * Atatürk Cumhuriyet Kulesi: 197 metres of tower, a viewing terrace near the
 * top and a Seljuk star over it. The foot is as wide as the map has it; how
 * the head is divided up is drawn from descriptions, not from its plans.
 */
const KULE = { x: 1102.4, z: 2054.3, r: 11.9, tall: 197 };

function tower(kit) {
  const pale = 0xdcd8ce;
  const deep = 0x9a978f;
  kit.cyl(KULE.r, KULE.r, 14, 28, 0, 3, 0, 0x6f8796);                // the round hall at the foot
  for (const y of [0.4, 5.2, 10]) kit.cyl(KULE.r + 0.5, KULE.r + 0.5, 0.7, 28, 0, y, 0, pale);
  kit.cyl(4.6, 6.2, 142, 20, 0, 81, 0, pale);
  for (let k = 0; k < 4; k++) {                                       // ribs, and lift windows between
    const a = (k / 4) * Math.PI * 2;
    kit.box(1.1, 140, 2.2, Math.sin(a) * 5.7, 80, Math.cos(a) * 5.7, deep, a);
    const w = a + Math.PI / 4;
    for (let y = 22; y < 148; y += 9) kit.box(1.5, 3.4, 0.5, Math.sin(w) * (6.05 - (y - 10) * 0.0113), y, Math.cos(w) * (6.05 - (y - 10) * 0.0113), 0xffd9a0, w, 'glow');
  }
  // the head: flares out, three floors of glass, the open terrace
  kit.cyl(13, 4.8, 9, 32, 0, 154.5, 0, pale);
  for (let k = 0; k < 3; k++) {
    kit.cyl(12.6, 12.6, 3, 32, 0, 160.7 + k * 3.8, 0, 0x38536b);
    kit.cyl(12.66, 12.66, 0.5, 32, 0, 159.9 + k * 3.8, 0, 0xffd9a0, 0, 'glow');
    kit.cyl(13.4, 13.4, 0.8, 32, 0, 162.6 + k * 3.8, 0, pale);
  }
  kit.cyl(13.4, 13.4, 1.3, 32, 0, 171.4, 0, deep);
  kit.cyl(6.5, 9.5, 6, 24, 0, 174, 0, 0x38536b);
  // two squares laid across one another make the eight-pointed star
  for (const a of [0, Math.PI / 4]) {
    kit.box(15.5, 1.8, 15.5, 0, 178, 0, 0xd8b04a, a);
    kit.box(10, 1.4, 10, 0, 179.6, 0, pale, a);
  }
  kit.cyl(0.25, 1.1, KULE.tall - 180, 8, 0, (KULE.tall + 180) / 2, 0, 0xc9ccd0);
}

// ------------------------------------------------------------------- BUILD
/**
 * What the map cannot give a shape to. Nearly every place in Keçiören is a
 * real footprint that `buildings.js` puts up; these few are not boxes.
 */
export function buildLandmarks(network, ground, colliders) {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const buckets = { solid: [], glass: [], glow: [] };
  const flags = [];

  // ---- the castle, on the highest clear spot of its hill
  const def = LANDMARKS.find((l) => l.id === 'estergon');
  let spot = { x: def.x, z: def.z, room: 0 };
  for (let dx = -30; dx <= 44; dx += 3) {
    for (let dz = -44; dz <= 30; dz += 3) {
      const r = network.nearestRoad(def.x + dx, def.z + dz);
      const room = (r ? r.dist - r.halfWidth : 40) - Math.hypot(dx - 20, dz + 20) * 0.25;
      if (room > spot.room) spot = { x: def.x + dx, z: def.z + dz, room };
    }
  }
  const size = 0.62;
  let floor = Infinity;
  let high = -Infinity;
  for (const [a, b] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const h = ground.heightAt(spot.x + a * 17, spot.z + b * 17);
    floor = Math.min(floor, h); high = Math.max(high, h);
  }
  const y = high - 1.4;
  const castle = new Kit({ x: spot.x, y, z: spot.z }, def.rot, size);
  const extra = estergon(castle, (y - floor) / size + 3);
  flags.push(extra.flag);
  for (const k in buckets) buckets[k].push(...castle[k]);
  colliders.add(spot.x, spot.z, 31 * size, 31 * size, def.rot);
  reserve(spot.x, spot.z, 48 * size);

  // ---- the tower
  const round = [];
  for (let k = 0; k < 14; k++) {
    const a = (-k / 14) * Math.PI * 2;
    round.push(KULE.x + Math.cos(a) * KULE.r, KULE.z + Math.sin(a) * KULE.r);
  }
  const kule = new Kit({ x: KULE.x, y: ground.heightAt(KULE.x, KULE.z), z: KULE.z }, 0);
  kule.cyl(KULE.r, KULE.r, 14, 28, 0, -5, 0, COL.concrete);
  tower(kule);
  for (const k in buckets) buckets[k].push(...kule[k]);
  colliders.add(KULE.x, KULE.z, KULE.r, KULE.r, 0, true, round);
  reserve(KULE.x, KULE.z, KULE.r + 6);

  // ---- the M4
  const stations = METRO_LINES[0].stations.map((st) => {
    const s = stairSpot(network, st);
    const sy = ground.heightAt(s.x, s.z);
    const kit = new Kit({ x: s.x, y: sy, z: s.z }, s.yaw);
    metroStairs(kit);
    for (const k in buckets) buckets[k].push(...kit[k]);
    colliders.add(s.x, s.z, 2.2, 4.2, s.yaw);
    reserve(s.x, s.z, 7);
    return { name: st.name, x: s.x, y: sy, z: s.z, yaw: s.yaw };
  });

  const mats = {
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.02 }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.45, side: THREE.DoubleSide
    }),
    glow: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })
  };
  const night = { value: 0 };
  mats.glow.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = night;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * (0.12 + uNight * 1.6);');
  };
  for (const k in buckets) {
    if (!buckets[k].length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(buckets[k], false), mats[k]);
    buckets[k].forEach((g) => g.dispose());
    mesh.name = `landmark-${k}`;
    mesh.castShadow = k === 'solid';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }

  const flagMat = new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.9 });
  const flagMeshes = flags.map((pos) => {
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.8, 12, 4), flagMat);
    cloth.position.set(pos.x + 2.15, pos.y, pos.z);
    cloth.castShadow = true;
    group.add(cloth);
    return cloth;
  });

  return { group, flagMeshes, stations, castle: spot, setNight: (v) => { night.value = v; } };
}

// ---------------------------------------------------------------- TELEFERİK
/** The Keçiören cable car: towers, cables and cabins that keep circulating. */
export function buildTeleferik(ground, colliders) {
  const group = new THREE.Group();
  group.name = 'teleferik';

  const a = new THREE.Vector3(TELEFERIK.from.x, 0, TELEFERIK.from.z);
  const b = new THREE.Vector3(TELEFERIK.to.x, 0, TELEFERIK.to.z);
  a.y = ground.heightAt(a.x, a.z);
  b.y = ground.heightAt(b.x, b.z);

  const towers = [];
  const solids = [];
  const N = TELEFERIK.towerCount;

  const stationGeo = (p, isTop) => {
    const h = 12;
    const base = new THREE.BoxGeometry(16, h, 11);
    base.translate(p.x, p.y + h / 2, p.z);
    solids.push(tint(base, COL.concrete));
    const roof = new THREE.BoxGeometry(19, 0.7, 14);
    roof.translate(p.x, p.y + h + 0.35, p.z);
    solids.push(tint(roof, isTop ? COL.roofRed : COL.blue));
    const wheel = new THREE.CylinderGeometry(3.4, 3.4, 0.7, 16);
    wheel.rotateZ(Math.PI / 2);
    wheel.translate(p.x, p.y + h - 2.2, p.z);
    solids.push(tint(wheel, COL.metal));
  };

  stationGeo(a, true);
  stationGeo(b, false);
  for (const p of [a, b]) { colliders.add(p.x, p.z, 8, 5.5); reserve(p.x, p.z, 14); }

  for (let i = 0; i <= N + 1; i++) {
    const t = i / (N + 1);
    const x = lerp(a.x, b.x, t);
    const z = lerp(a.z, b.z, t);
    const gy = ground.heightAt(x, z);
    const lineY = lerp(a.y + 10, b.y + 10, t) + Math.sin(t * Math.PI) * 12 + TELEFERIK.cableHeight * 0.4;
    const h = Math.max(9, lineY - gy);
    towers.push({ x, z, y: gy, h, top: gy + h });

    if (i > 0 && i <= N) {
      const mast = new THREE.CylinderGeometry(0.5, 0.9, h, 8);
      mast.translate(x, gy + h / 2, z);
      solids.push(tint(mast, COL.metal));
      // cross arm
      const dir = new THREE.Vector2(b.x - a.x, b.z - a.z).normalize();
      const arm = new THREE.BoxGeometry(5.4, 0.5, 0.5);
      arm.rotateY(Math.atan2(-dir.y, dir.x));
      arm.translate(x, gy + h, z);
      solids.push(tint(arm, COL.metal));
      // lattice bracing
      for (let k = 1; k < 4; k++) {
        const ring = new THREE.TorusGeometry(0.75, 0.09, 4, 8);
        ring.rotateX(Math.PI / 2);
        ring.translate(x, gy + (h * k) / 4, z);
        solids.push(tint(ring, COL.metal));
      }
    }
  }

  const solidMesh = new THREE.Mesh(
    mergeGeometries(solids, false),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.35 })
  );
  solidMesh.castShadow = true;
  solidMesh.receiveShadow = true;
  group.add(solidMesh);
  solids.forEach((g) => g.dispose());

  // cables: one loop out, one back
  const cablePts = [[], []];
  const laneOffset = 1.9;
  const dir = new THREE.Vector2(b.x - a.x, b.z - a.z).normalize();
  const nx = dir.y;
  const nz = -dir.x;
  for (const tw of towers) {
    cablePts[0].push(new THREE.Vector3(tw.x + nx * laneOffset, tw.top - 0.35, tw.z + nz * laneOffset));
    cablePts[1].push(new THREE.Vector3(tw.x - nx * laneOffset, tw.top - 0.35, tw.z - nz * laneOffset));
  }
  const curves = cablePts.map((pts) => new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.25));

  const cableMat = new THREE.LineBasicMaterial({ color: 0x20232a });
  for (const curve of curves) {
    const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(120));
    group.add(new THREE.Line(geo, cableMat));
  }

  // cabins
  const cabinGeos = [];
  const shell = new THREE.BoxGeometry(2.3, 2.5, 3.2);
  shell.translate(0, -2.6, 0);
  cabinGeos.push(tint(shell, 0xd8443c));
  const glassBand = new THREE.BoxGeometry(2.4, 1.2, 3.3);
  glassBand.translate(0, -2.4, 0);
  cabinGeos.push(tint(glassBand, 0x2b3f52));
  const roofG = new THREE.BoxGeometry(2.5, 0.22, 3.4);
  roofG.translate(0, -1.3, 0);
  cabinGeos.push(tint(roofG, 0xe6e6e2));
  const hanger = new THREE.CylinderGeometry(0.09, 0.09, 1.6, 6);
  hanger.translate(0, -0.6, 0);
  cabinGeos.push(tint(hanger, COL.metal));
  const grip = new THREE.BoxGeometry(0.5, 0.35, 0.7);
  cabinGeos.push(tint(grip, COL.dark));
  const cabinGeo = mergeGeometries(cabinGeos, false);
  cabinGeos.forEach((g) => g.dispose());

  const cabinMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
  const cabins = [];
  const total = TELEFERIK.cabinCount;
  for (let i = 0; i < total; i++) {
    const mesh = new THREE.Mesh(cabinGeo, cabinMat);
    mesh.castShadow = true;
    group.add(mesh);
    cabins.push({ mesh, lane: i % 2, t: (i / total) });
  }

  const lengths = curves.map((c) => c.getLength());
  const tmp = new THREE.Vector3();

  function update(dt) {
    for (const cab of cabins) {
      const len = lengths[cab.lane] || 1;
      cab.t += (TELEFERIK.speed / len) * dt * (cab.lane === 0 ? 1 : -1);
      cab.t = (cab.t + 1) % 1;
      curves[cab.lane].getPointAt(Math.min(0.999, Math.max(0.001, cab.t)), tmp);
      cab.mesh.position.copy(tmp);
      cab.mesh.rotation.y = Math.atan2(dir.x, dir.y);
    }
  }

  return { group, update, stations: [a, b] };
}
