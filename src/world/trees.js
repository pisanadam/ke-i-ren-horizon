import * as THREE from 'three';
import { buildingsIn } from './ground.js';
import { BLD, POINTS, COVER, coverAt } from './cityData.js';
import { TileLayer } from './stream.js';
import { isReserved } from './reserve.js';
import { QUALITY } from '../quality.js';
import { makeRng } from '../util/math.js';

const SIZE = 200;
/** Leaf cards keep their detail this close to the car, and cast a shadow. */
const CLOSE = 70;

/**
 * The trees: real ones where the map has them, woods and cemeteries thick
 * with pine, planes along the avenues and whatever has seeded itself between
 * the apartment blocks.
 *
 * A crown is a couple of dozen leaf cards standing round a centre, lit as if
 * it were a ball — soft, ragged at the edge, and cheaper than a mesh that
 * would look half as good. A square of the city is one instanced mesh for the
 * leafy ones and one for the pines, and swaps its cards for a handful of big
 * ones once it is a street away.
 */
export class Trees {
  constructor(network, ground, colliders, breakables, streamer) {
    this.net = network;
    this.ground = ground;
    this.colliders = colliders;
    this.breakables = breakables;
    this.group = new THREE.Group();
    this.group.name = 'trees';
    this.group.matrixAutoUpdate = false;
    this.time = { value: 0 };
    this.material = leafMaterial(this.time);
    this.shapes = [
      { near: broadleaf(QUALITY.leafCards), far: broadleaf(5) },
      { near: pine(QUALITY.leafCards), far: pine(6) }
    ];
    this.count = 0;

    /** Mapped trees by square. */
    this._real = new Map();
    for (const p of POINTS.trees) {
      const k = Math.floor(p.x / SIZE) * 4096 + Math.floor(p.z / SIZE);
      let a = this._real.get(k);
      if (!a) this._real.set(k, (a = []));
      a.push(p);
    }

    this.layer = streamer.add(new TileLayer({
      name: 'agac', size: SIZE, radius: QUALITY.treeFar, weight: 0.8,
      build: (x, z, s, ix, iz) => this._tile(x, z, s, ix, iz),
      dispose: (t) => this._drop(t)
    }));
  }

  /** Tarmac, pavement in use, or somebody's living room. */
  _free(x, z, off, wide) {
    if (isReserved(x, z)) return false;
    const net = this.net;
    if (net._find(x, z, undefined, false)) {
      const { i, d } = net._hit;
      const S = net.seg;
      if (d < S.hw[i] + off) return false;
    }
    let hit = false;
    buildingsIn(x - 45, z - 45, x + 45, z + 45, (j) => {
      if (hit) return;
      const dx = x - BLD.x[j];
      const dz = z - BLD.z[j];
      const c = Math.cos(BLD.rot[j]);
      const s = Math.sin(BLD.rot[j]);
      if (Math.abs(dx * c - dz * s) < BLD.hw[j] + wide && Math.abs(dx * s + dz * c) < BLD.hd[j] + wide) hit = true;
    });
    return !hit;
  }

  * _tile(x0, z0, size, ix, iz) {
    const rng = makeRng(Math.imul(ix + 700, 7919) ^ Math.imul(iz + 300, 104729));
    const list = [[], []];
    const put = (kind, x, z, s, tall = 1) => list[kind].push({ x, z, s, tall });
    const D = QUALITY.treeDensity;

    for (const p of this._real.get(ix * 4096 + iz) || []) {
      if (this._free(p.x, p.z, 0.3, 0.4)) put(rng() < 0.3 ? 1 : 0, p.x, p.z, 0.9 + rng() * 0.6);
    }

    // ---- rows along the pavements of the bigger streets
    const edges = this.net.edgesIn(x0, z0, x0 + size, z0 + size);
    const q = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
    for (const id of edges) {
      const e = this.net.edges[id];
      if (e.walk < 2 || e.deck || e.tunnel) continue;
      const r = makeRng(id * 31 + 5);
      const kind = r() < 0.12 ? 1 : 0;
      const step = 9 + r() * 5;
      const full = 0.35 + r() * 0.5;
      for (let s = 11; s < e.length - 10; s += step) {
        for (const sd of e.oneway ? [1] : [1, -1]) {
          if (r() > full * D) continue;
          this.net.pointAlong(e, s, true, q);
          const off = e.width * 0.5 + 0.75;
          const x = q.x - q.dz * off * sd;
          const z = q.z + q.dx * off * sd;
          if (x < x0 || z < z0 || x >= x0 + size || z >= z0 + size) continue;
          if (this._free(x, z, 0.4, 1.4)) put(kind, x, z, 0.7 + r() * 0.35);
        }
      }
      yield;
    }

    // ---- everything that is not a street
    const tries = Math.round((size * size / 34) * Math.min(1, D));
    for (let n = 0; n < tries; n++) {
      if ((n & 31) === 31) yield;
      const x = x0 + rng() * size;
      const z = z0 + rng() * size;
      const c = coverAt(x, z);
      const die = rng();
      const a = rng();
      const chance = c === COVER.orman ? 0.62 : c === COVER.mezarlik ? 0.4 : c === COVER.park ? 0.3
        : c === COVER.cim ? 0.1 : c === COVER.cali ? 0.1 : c === COVER.askeri ? 0.09
          : c === COVER.su || c === COVER.saha ? 0 : 0.085;
      if (die > chance) continue;
      // away from the parks a tree grows in a garden, so by a building
      if (!this._free(x, z, 2.2, 1.6)) continue;
      const evergreen = c === COVER.orman ? 0.8 : c === COVER.mezarlik ? 0.7 : c === COVER.park ? 0.4 : 0.22;
      if (a < evergreen) put(1, x, z, 0.65 + rng() * 0.7);
      else if (rng() < 0.12) put(0, x, z, 0.8 + rng() * 0.3, 2.1);       // a poplar
      else put(0, x, z, 0.6 + rng() * 0.75);
    }

    const root = new THREE.Group();
    root.name = 'agac';
    root.matrixAutoUpdate = false;
    root.items = [];
    root.cx = x0 + size / 2;
    root.cz = z0 + size / 2;
    const m = new THREE.Matrix4();
    const e = new THREE.Euler();
    const Q = new THREE.Quaternion();
    const P = new THREE.Vector3();
    const Sc = new THREE.Vector3();
    const col = new THREE.Color();
    for (let k = 0; k < 2; k++) {
      const a = list[k];
      if (!a.length) continue;
      const mesh = new THREE.InstancedMesh(this.shapes[k].far, this.material, a.length);
      mesh.matrixAutoUpdate = false;
      mesh.name = k ? 'camlar' : 'agaclar';
      mesh.shapes = this.shapes[k];
      for (let n = 0; n < a.length; n++) {
        const t = a[n];
        const y = this.ground.heightAt(t.x, t.z);
        const wide = t.tall > 1 ? 0.5 : 0.88 + rng() * 0.24;
        e.set((rng() - 0.5) * 0.06, rng() * 6.283, (rng() - 0.5) * 0.06);
        m.compose(P.set(t.x, y - 0.05, t.z), Q.setFromEuler(e), Sc.set(t.s * wide, t.s * t.tall * (0.9 + rng() * 0.2), t.s * wide));
        mesh.setMatrixAt(n, m);
        // dry-summer greens, and here and there one that has turned
        const turn = k ? 0 : rng();
        if (turn > 0.86) col.setRGB(1.75 + rng() * 0.4, 1.12 + rng() * 0.2, 0.5);
        else col.setRGB(0.86 + rng() * 0.4, 0.9 + rng() * 0.25, 0.75 + rng() * 0.3);
        mesh.setColorAt(n, col);
        const r = Math.min(0.34, 0.26 * t.s) + 0.06;
        root.items.push(this.breakables.add({
          kind: 'agac', x: t.x, y, z: t.z, height: 3.2 * t.s, scale: t.s, leaf: k ? 0x3d5a35 : 0x5c7a3a,
          instances: [{ mesh, index: n }], box: this.colliders.add(t.x, t.z, r, r)
        }));
        if ((n & 31) === 31) yield;
      }
      mesh.computeBoundingSphere();
      root.add(mesh);
      this.count += a.length;
      yield;
    }
    if (!root.children.length) return null;
    this.group.add(root);
    return root;
  }

  _drop(root) {
    root.removeFromParent();
    for (const it of root.items) {
      this.breakables.remove(it);
      this.colliders.remove(it.box);
    }
    for (const m of root.children) { this.count -= m.count; m.dispose(); }
  }

  /** Each square's level of detail, and the wind. */
  refresh(x, z, time) {
    this.time.value = time;
    for (const root of this.group.children) {
      const d = Math.max(Math.abs(root.cx - x), Math.abs(root.cz - z)) - SIZE / 2;
      const near = d < CLOSE;
      if (root.near === near) continue;
      root.near = near;
      for (const m of root.children) {
        m.geometry = near ? m.shapes.near : m.shapes.far;
        m.castShadow = near;
      }
    }
  }
}

// ------------------------------------------------------------------ shapes

/** Collects cards and a trunk into one small geometry. */
class Shape {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }

  vert(x, y, z, nx, ny, nz, u, v, c) {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.p.push(x, y, z); this.n.push(nx / l, ny / l, nz / l); this.uv.push(u, v); this.c.push(c[0], c[1], c[2]);
    return this.p.length / 3 - 1;
  }

  /** A card of leaves, lit as part of the ball round (0,cy,0). */
  card(x, y, z, ax, ay, az, bx, by, bz, half, cy, shade) {
    const c = [0.92 * shade, shade, 0.9 * shade];
    const at = (s, t, u, v) => {
      const px = x + ax * s + bx * t; const py = y + ay * s + by * t; const pz = z + az * s + bz * t;
      return this.vert(px, py, pz, px, (py - cy) * 0.9 + 0.9, pz, u, v, c);
    };
    const a = at(-1, -1, half * 0.5 + 0.005, 0.005);
    at(1, -1, half * 0.5 + 0.495, 0.005);
    at(1, 1, half * 0.5 + 0.495, 0.93);
    at(-1, 1, half * 0.5 + 0.005, 0.93);
    this.i.push(a, a + 1, a + 2, a, a + 2, a + 3);
  }

  trunk(h, r0, r1, seg, c) {
    const base = this.p.length / 3;
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      this.vert(Math.cos(a) * r0, 0, Math.sin(a) * r0, Math.cos(a), 0, Math.sin(a), 0.02, 0.975, c);
      this.vert(Math.cos(a) * r1, h, Math.sin(a) * r1, Math.cos(a), 0, Math.sin(a), 0.02, 0.975, c);
    }
    for (let k = 0; k < seg; k++) {
      const a = base + k * 2;
      this.i.push(a + 2, a, a + 1, a + 2, a + 1, a + 3);
    }
  }

  done() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

const BARK = [0.13, 0.1, 0.075];

function broadleaf(cards) {
  const s = new Shape();
  const rng = makeRng(77);
  const cy = 4.5;
  const far = cards < 8;
  s.trunk(3.4, 0.2, 0.1, far ? 3 : 6, BARK);
  if (far) {
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI;
      s.card(0, cy, 0, Math.cos(a) * 2.5, 0, Math.sin(a) * 2.5, 0, 2.5, 0, 0, cy, 0.95);
    }
    s.card(0, cy + 0.5, 0, 2.2, 0, 0, 0, 0, 2.2, 0, cy, 1);
    s.card(0, cy - 0.8, 0, 2.1, 0, 0, 0, 0, 2.1, 0, cy, 0.6);
    return s.done();
  }
  for (let k = 0; k < cards; k++) {
    // even round the ball, then loosened
    const f = (k + 0.5) / cards;
    const up = 1 - 2 * f;
    const ring = Math.sqrt(1 - up * up);
    const a = k * 2.39996 + rng() * 0.4;
    const r = 1.25 + rng() * 0.45;
    const nx = Math.cos(a) * ring; const nz = Math.sin(a) * ring;
    const x = nx * r; const y = cy + up * r * 1.05; const z = nz * r;
    // a card faces roughly outwards, leaning at random
    let tx = -Math.sin(a); let tz = Math.cos(a);
    const roll = rng() * 6.283;
    let bx = -nx * up; let by = ring; let bz = -nz * up;
    const c = Math.cos(roll); const q = Math.sin(roll);
    const w = 1.15 + rng() * 0.45;
    const tilt = (rng() - 0.5) * 0.9;
    const ax = (tx * c + bx * q) * w; const ay = (by * q) * w; const az = (tz * c + bz * q) * w;
    const ux = (-tx * q + bx * c + nx * tilt) * w; const uy = (by * c + up * tilt) * w; const uz = (-tz * q + bz * c + nz * tilt) * w;
    s.card(x, y, z, ax, ay, az, ux, uy, uz, 0, cy, 0.5 + 0.52 * (up * 0.5 + 0.5) + rng() * 0.08);
  }
  return s.done();
}

function pine(cards) {
  const s = new Shape();
  const rng = makeRng(91);
  const far = cards < 8;
  s.trunk(3, 0.17, 0.09, far ? 3 : 5, BARK);
  if (far) {
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI;
      s.card(0, 4.3, 0, Math.cos(a) * 1.9, 0, Math.sin(a) * 1.9, 0, 3.5, 0, 1, 3.4, 0.85);
    }
    return s.done();
  }
  // whorls of boughs, shorter towards the top, the low ones hanging
  const tiers = Math.max(5, Math.round(cards / 3.6));
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1);
    const y = 1.7 + f * 4.9;
    const reach = 1.75 * Math.pow(1 - f, 0.8) + 0.42;
    const n = f > 0.75 ? 3 : 5;
    const droop = 0.42 - f * 0.55;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + t * 1.1 + rng() * 0.35;
      const cx = Math.cos(a); const cz = Math.sin(a);
      const h = reach * 0.5;
      const twist = (rng() - 0.5) * 0.5;
      s.card(cx * h, y - h * droop, cz * h,
        -cz * reach * 0.42, twist * reach * 0.4, cx * reach * 0.42,
        cx * h, -h * droop, cz * h, 1, y - 1.1, 0.55 + f * 0.35 + rng() * 0.1);
      // the same bough again, on edge, so it has some body
      if (n === 5) s.card(cx * h, y - h * droop, cz * h, 0, reach * 0.26, 0, cx * h, -h * droop, cz * h, 1, y - 1.1, 0.5 + f * 0.3);
    }
  }
  for (let k = 0; k < 2; k++) {
    const a = k * 1.571;
    s.card(0, 6.7, 0, Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6, 0, 1.0, 0, 1, 5.6, 0.95);
  }
  return s.done();
}

/** Two leaf clusters side by side: plane on the left, pine on the right. */
function leafTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S * 2;
  c.height = S;
  const g = c.getContext('2d');
  const rng = makeRng(404);
  const top = S * 0.07;             // the strip kept clear for the bark texel
  const mid = (S + top) / 2;
  const R = (S - top) / 2;

  for (let n = 0; n < 1500; n++) {
    const a = rng() * 6.283;
    // ragged: the edge of the cluster wanders in and out
    const edge = R * (0.72 + 0.2 * Math.sin(a * 5 + 1) + 0.1 * Math.sin(a * 11));
    const d = Math.sqrt(rng()) * edge;
    const x = S / 2 + Math.cos(a) * d;
    const y = mid + Math.sin(a) * d;
    const lit = n / 1500;
    g.fillStyle = `hsl(${72 + rng() * 24},${26 + rng() * 13}%,${10 + lit * 19 + rng() * 8}%)`;
    g.save();
    g.translate(x, y);
    g.rotate(rng() * 6.283);
    g.beginPath();
    const l = 5 + rng() * 6;
    g.ellipse(0, 0, l, l * 0.5, 0, 0, 6.283);
    g.fill();
    g.restore();
  }
  g.lineCap = 'round';
  // a bough: a stem with twigs, thick with needles, wide at the foot
  for (let n = 0; n < 2600; n++) {
    const t = rng();
    const w = R * (0.92 - t * 0.72) * (0.75 + 0.25 * Math.sin(t * 34));
    const x = S * 1.5 + (rng() * 2 - 1) * w;
    const y = S - 6 - t * (S - top - 14);
    const lit = n / 2600;
    g.strokeStyle = `hsl(${104 + rng() * 26},${24 + rng() * 14}%,${11 + lit * 19 + rng() * 7}%)`;
    g.lineWidth = 1.6 + rng();
    const a = (x - S * 1.5) / R * 1.1 + (rng() - 0.5) * 0.9;
    const l = 7 + rng() * 9;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.sin(a) * l, y - Math.cos(a) * l);
    g.stroke();
  }
  // straight alpha: fill the holes with leaf colour so the edges do not go dark
  const im = g.getImageData(0, 0, S * 2, S);
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const pineSide = (i / 4) % (S * 2) >= S;
    if (d[i + 3] < 250) {
      const k = d[i + 3] / 255;
      const b = pineSide ? [38, 54, 36] : [56, 66, 36];
      for (let j = 0; j < 3; j++) d[i + j] = d[i + j] * k + b[j] * (1 - k);
    }
  }
  // solid white for the bark, whose colour comes from the vertices
  const strip = Math.floor(top * 0.72);
  for (let y = 0; y < strip; y++) for (let x = 0; x < 40; x++) { const i = (y * S * 2 + x) * 4; d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 255; }
  const tex = new THREE.DataTexture(new Uint8Array(d.buffer), S * 2, S, THREE.RGBAFormat);
  tex.flipY = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

function leafMaterial(time) {
  const mat = new THREE.MeshStandardMaterial({
    map: leafTexture(), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide,
    roughness: 0.85, metalness: 0, envMapIntensity: 0.6
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  vec2 at = instanceMatrix[3].xz;
  float h = max(0.0, position.y - 1.6);
  float w = uTime * 1.3 + at.x * 0.05 + at.y * 0.07;
  transformed.x += (sin(w) * 0.03 + sin(uTime * 3.7 + position.y * 2.0 + at.x) * 0.012) * h;
  transformed.z += (cos(w * 0.8) * 0.025 + sin(uTime * 4.3 + position.x * 2.0 + at.y) * 0.012) * h;
}
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', `
vec4 leafTex = texture2D(map, vMapUv);
// a leaf thins out as its picture shrinks; hold the crown together
vec2 px = fwidth(vMapUv) * vec2(512.0, 256.0);
leafTex.a *= 1.0 + 0.35 * max(0.0, log2(max(px.x, px.y)));
diffuseColor *= leafTex;`)
      // cards are lit as a ball whichever way they face
      .replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;')
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin
        .replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
// sun coming through the leaves from behind
reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * 0.10
  * max(0.0, dot(-normalize(vNormal), directionalLights[0].direction));
#endif`);
  };
  mat.customProgramCacheKey = () => 'leaf';
  return mat;
}
