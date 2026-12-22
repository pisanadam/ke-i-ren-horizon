import * as THREE from 'three';
import { baseHeight } from './heightfield.js';
import { MAP, rampAt } from './mapData.js';
import { GREENS, STREAMS, COVER, coverAt, BLD, HALF } from './cityData.js';
import { clamp, smoothstep, makeRng } from '../util/math.js';
import { groundDetailTexture } from '../textures.js';
import { QUALITY } from '../quality.js';

const CORRIDOR = 13;   // metres over which the hillside eases into a street
/** Spacing of the lattice the ground near the car is drawn on, metres. */
const STEP = QUALITY.terrainStep;
const KERB = 0.14;     // kerb height, matching the pavement meshes in roads.js
/** Squares of coarse ground the backdrop can be cut away under. */
const MASK_R = 5;
const MASK_N = MASK_R * 2 + 1;

/** Ground cover, as painted: Ankara is dry grass and pavers, not lawn. */
const PAINT = {
  steppe: ['#76794a', '#80804f', '#6c7343', '#8b8556'],
  yard: ['#8e897e', '#9a9487', '#84807a', '#a29a8b', '#8b8069', '#938d82', '#7c7a6a'],
  garden: '#5f7740',
  green: {
    park: '#587a37', cim: '#67813f', orman: '#4e6034', mezarlik: '#5a7040',
    saha: '#4f7a4a', su: '#3a4f50', cali: '#7f8152', askeri: '#848356'
  },
  walk: '#99958b',
  tar: '#47494d',
  tarBig: '#505256'
};

/** Buildings by hundred-metre square, for painting the ground round them. */
const PLOT = 100;
const plots = new Map();
for (let i = 0; i < BLD.n; i++) {
  const k = Math.floor(BLD.x[i] / PLOT) * 8192 + Math.floor(BLD.z[i] / PLOT);
  let a = plots.get(k);
  if (!a) plots.set(k, (a = []));
  a.push(i);
}
/** Indices of the buildings whose centre is in or just outside a box. */
export function buildingsIn(x0, z0, x1, z1, fn) {
  for (let a = Math.floor(x0 / PLOT); a <= Math.floor(x1 / PLOT); a++) {
    for (let b = Math.floor(z0 / PLOT); b <= Math.floor(z1 / PLOT); b++) {
      const list = plots.get(a * 8192 + b);
      if (!list) continue;
      for (const i of list) {
        if (BLD.x[i] >= x0 && BLD.x[i] < x1 && BLD.z[i] >= z0 && BLD.z[i] < z1) fn(i);
      }
    }
  }
}

const greenBox = GREENS.map((g) => {
  let x0 = Infinity; let x1 = -Infinity; let z0 = Infinity; let z1 = -Infinity;
  for (let i = 0; i < g.ring.length; i += 2) {
    x0 = Math.min(x0, g.ring[i]); x1 = Math.max(x1, g.ring[i]);
    z0 = Math.min(z0, g.ring[i + 1]); z1 = Math.max(z1, g.ring[i + 1]);
  }
  return [x0, z0, x1, z1];
});

/**
 * The surface of the world: how high it is, and what it looks like.
 *
 * Heights are one function, `heightAt`, used by wheels, feet and meshes
 * alike: the tarmac on a street, a kerb's height more on its pavement, and
 * past that the hillside, drawn towards the streets round it and flat between
 * the corners of the lattice its mesh is made on.
 *
 * Looks are painted. Every square of ground carries a picture of itself —
 * parks, pitches, back yards, and far off the streets too — so a pitch ends
 * where it really ends rather than at the nearest triangle, and the picture
 * has holes where the real tarmac and pavements are laid, which is why grass
 * can never come up through a road.
 */
export class Ground {
  constructor(network) {
    this.net = network;
    this._sum = { w: 0, y: 0, infl: 0 };
    const s = this._sum;
    const S = network.seg;
    this._gather = (i, d, t) => {
      if (S.deck[i]) return;
      const outer = S.walk[i] || S.hw[i] + 1;
      const e = d - outer;
      if (e > CORRIDOR) return;
      const y = S.ay[i] + ((S.by[i] - S.ay[i]) * t) / S.len[i] + (S.walk[i] ? KERB : 0);
      const q = e < 0 ? 0 : e;
      const w = 1 / ((q + 0.4) * (q + 0.4) * (q + 0.4));
      s.w += w;
      s.y += w * y;
      const f = 1 - q / CORRIDOR;
      if (f > s.infl) s.infl = f;
    };
  }

  /** The hillside between the streets, off any tarmac. */
  landHeight(x, z) {
    const s = this._sum;
    s.w = 0; s.y = 0; s.infl = 0;
    this.net.eachNear(x, z, CORRIDOR + 5.5, this._gather);
    const base = baseHeight(x, z);
    if (!s.w) return base;
    const f = s.infl * s.infl * (3 - 2 * s.infl);
    return base + (s.y / s.w - base) * f;
  }

  /** The hillside at a corner of the lattice its mesh is drawn on. */
  _corner(i, j) {
    const C = (this._corners ??= { key: new Float64Array(1 << 16).fill(NaN), y: new Float32Array(1 << 16) });
    const key = i * 1048576 + j;
    const at = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) & 65535;
    if (C.key[at] !== key) {
      C.key[at] = key;
      C.y[at] = this.landHeight(i * STEP, j * STEP);
    }
    return C.y[at];
  }

  /**
   * The hillside as it is drawn: flat between the corners of its triangles.
   * What stands on it has to stand on that, or wheels sink into the grass
   * wherever the slope bends.
   */
  drawnHeight(x, z) {
    const u = x / STEP;
    const v = z / STEP;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = u - i;
    const b = v - j;
    const y10 = this._corner(i + 1, j);
    const y01 = this._corner(i, j + 1);
    if (a + b <= 1) {
      const y = this._corner(i, j);
      return y + (y10 - y) * a + (y01 - y) * b;
    }
    const y = this._corner(i + 1, j + 1);
    return y + (y01 - y) * (1 - a) + (y10 - y) * (1 - b);
  }

  /** Extra height from a jump ramp, if the point is on one. */
  rampRise(x, z) {
    const hit = rampAt(x, z);
    if (!hit) return 0;
    // eases in at the foot and tapers off at the sides so it is not a wall
    const up = hit.u * hit.u * (3 - 2 * hit.u);
    const side = 1 - Math.pow(Math.abs(hit.v), 6);
    return hit.ramp.rise * up * Math.max(0, side);
  }

  /**
   * Height a wheel rests at.
   * @param {number} [y] how high the asker is now. Needed wherever a flyover
   *   crosses another road, to say which of the two is underfoot.
   */
  heightAt(x, z, y) {
    const net = this.net;
    const rise = this.rampRise(x, z);
    if (net._find(x, z, y, y === undefined)) {
      const { i, t, d } = net._hit;
      const S = net.seg;
      const hw = S.hw[i];
      const outer = S.walk[i];
      if (d <= hw || (outer && d <= outer) || S.deck[i]) {
        const ry = S.ay[i] + ((S.by[i] - S.ay[i]) * t) / S.len[i];
        if (d <= hw) return ry + rise;
        // up over the kerb stone, then flat pavement
        if (outer || S.deck[i]) return ry + KERB * smoothstep(hw, hw + 0.3, d) + rise;
      }
    }
    return this.drawnHeight(x, z) + rise;
  }

  /** @param {THREE.Vector3} [out] filled in and returned, to spare an allocation per call */
  normalAt(x, z, eps = 1.6, out = new THREE.Vector3(), y = undefined) {
    const hL = this.heightAt(x - eps, z, y);
    const hR = this.heightAt(x + eps, z, y);
    const hD = this.heightAt(x, z - eps, y);
    const hU = this.heightAt(x, z + eps, y);
    return out.set(hL - hR, 2 * eps, hD - hU).normalize();
  }

  /** Slope in radians. */
  slopeAt(x, z, eps = 6) {
    const n = this.normalAt(x, z, eps);
    return Math.acos(clamp(n.y, -1, 1));
  }

  /** Real parkland, lawn, wood or cemetery. */
  isGreen(x, z) {
    const c = coverAt(x, z);
    return c >= COVER.park && c <= COVER.mezarlik;
  }

  // --------------------------------------------------------------- pictures

  /** Large-scale mottling, so a hillside is not one flat colour. */
  _mottle() {
    if (this._mot) return this._mot;
    const S = 256;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const rng = makeRng(778);
    g.fillStyle = PAINT.steppe[0];
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 260; i++) {
      const x = rng() * S;
      const y = rng() * S;
      const r = 6 + rng() * 34;
      g.globalAlpha = 0.10 + rng() * 0.18;
      g.fillStyle = PAINT.steppe[1 + Math.floor(rng() * 3)];
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          g.beginPath();
          g.ellipse(x + ox, y + oy, r, r * (0.4 + rng() * 0.6), rng() * 3, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    return (this._mot = c);
  }

  /**
   * Paints a square of the map, north up, onto a canvas.
   * @param {boolean} holes cut the streets out instead of painting them
   */
  paint(g, x0, z0, size, px, holes) {
    const k = px / size;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    // the mottling repeats every 640 m, lined up from square to square
    const M = 640 * k;
    const mot = this._mottle();
    const ox = -(((x0 % 640) + 640) % 640) * k;
    const oz = -(((z0 % 640) + 640) % 640) * k;
    for (let a = ox; a < px; a += M) for (let b = oz; b < px; b += M) g.drawImage(mot, a, b, M, M);

    g.setTransform(k, 0, 0, k, -x0 * k, -z0 * k);
    const x1 = x0 + size;
    const z1 = z0 + size;

    // back yards: whatever is round a building is mostly paved or trodden
    const pad = 16;
    const detail = k > 0.5;
    buildingsIn(x0 - pad - 40, z0 - pad - 40, x1 + pad + 40, z1 + pad + 40, (i) => {
      const h = (i * 2654435761) >>> 0;
      const kind = BLD.kind[i];
      const m = kind === 1 ? 3.5 : 5 + (h & 3);
      g.fillStyle = kind === 1 && h & 8 ? PAINT.garden : PAINT.yard[(h >> 5) % PAINT.yard.length];
      const c = Math.cos(BLD.rot[i]);
      const s = Math.sin(BLD.rot[i]);
      if (BLD.form[i]) {
        // round the walls as they really run
        g.strokeStyle = g.fillStyle;
        g.lineWidth = m * 2;
        g.lineJoin = 'miter';
        g.beginPath();
        for (let q = BLD.at[i]; q < BLD.at[i + 1]; q++) {
          if (q > BLD.at[i]) g.lineTo(BLD.RX[q], BLD.RZ[q]); else g.moveTo(BLD.RX[q], BLD.RZ[q]);
        }
        g.closePath();
        g.fill();
        g.stroke();
        return;
      }
      g.save();
      g.transform(c, -s, s, c, BLD.x[i], BLD.z[i]);
      const w = BLD.hw[i] + m;
      const d = BLD.hd[i] + m;
      g.fillRect(-w, -d, w * 2, d * 2);
      if (detail && (h >> 9) & 1) {
        // a strip of planting along one side
        g.fillStyle = PAINT.garden;
        const q = (h >> 11) & 3;
        if (q === 0) g.fillRect(-w, -d, w * 2, 2.4);
        else if (q === 1) g.fillRect(-w, d - 2.4, w * 2, 2.4);
        else if (q === 2) g.fillRect(-w, -d, 2.4, d * 2);
        else g.fillRect(w - 2.4, -d, 2.4, d * 2);
      }
      g.restore();
    });

    for (let n = 0; n < GREENS.length; n++) {
      const b = greenBox[n];
      if (b[2] < x0 || b[0] > x1 || b[3] < z0 || b[1] > z1) continue;
      const { kind, ring } = GREENS[n];
      g.fillStyle = PAINT.green[kind];
      g.beginPath();
      for (let i = 0; i < ring.length; i += 2) {
        if (i) g.lineTo(ring[i], ring[i + 1]); else g.moveTo(ring[i], ring[i + 1]);
      }
      g.closePath();
      g.fill();
      if (kind === 'saha' && detail) {
        g.strokeStyle = 'rgba(240,240,232,0.8)';
        g.lineWidth = 0.6;
        g.stroke();
      }
    }
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = '#5a7468';
    g.lineWidth = 4;
    for (const s of STREAMS) {
      g.beginPath();
      for (let i = 0; i < s.length; i += 2) {
        if (i) g.lineTo(s[i], s[i + 1]); else g.moveTo(s[i], s[i + 1]);
      }
      g.stroke();
    }

    const edges = this.net.edgesIn(x0 - 12, z0 - 12, x1 + 12, z1 + 12);
    const trace = (e) => {
      const p = e.path;
      if (holes && e.deck) {
        // a flyover leaves the ground under it alone; a little bridge that lies
        // on its banks does not
        for (let i = 0; i < p.length - 1; i++) {
          if (e.deck[i] && p[i].y + p[i + 1].y - baseHeight(p[i].x, p[i].z) - baseHeight(p[i + 1].x, p[i + 1].z) > 3) continue;
          g.moveTo(p[i].x, p[i].z);
          g.lineTo(p[i + 1].x, p[i + 1].z);
        }
        return;
      }
      g.moveTo(p[0].x, p[0].z);
      for (let i = 1; i < p.length; i++) g.lineTo(p[i].x, p[i].z);
    };
    if (holes) {
      // straight ends, or a round cap would bite into the ground past a deck
      g.globalCompositeOperation = 'destination-out';
      g.strokeStyle = '#000';
      for (const id of edges) {
        const e = this.net.edges[id];
        g.lineCap = e.deck ? 'butt' : 'round';
        g.lineWidth = (e.width * 0.5 + (e.walk ? e.walk + 0.05 : 0.45)) * 2;
        g.beginPath();
        trace(e);
        g.stroke();
      }
      g.globalCompositeOperation = 'source-over';
      return;
    }
    for (const pass of [0, 1]) {
      for (const id of edges) {
        const e = this.net.edges[id];
        if (!pass && !e.walk) continue;
        g.strokeStyle = pass ? (e.major ? PAINT.tarBig : PAINT.tar) : PAINT.walk;
        g.lineWidth = Math.max(pass ? e.width : e.width + e.walk * 2 + 0.6, 1.1 / k);
        g.beginPath();
        trace(e);
        g.stroke();
      }
    }
  }

  /** The material of one square: its own picture, everyone's fine grain. */
  material(cover, holes) {
    const mat = new THREE.MeshStandardMaterial({
      map: cover, roughness: 0.97, metalness: 0, alphaTest: holes ? 0.5 : 0
    });
    const detail = (this._detail ||= { value: groundDetailTexture() });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uDetail = detail;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGround;\nuniform sampler2D uDetail;')
        .replace('#include <map_fragment>', `
vec4 cover = texture2D(map, vMapUv);
${holes ? 'cover.rgb /= max(cover.a, 0.05);' : ''}
diffuseColor.a = cover.a;
float gd = distance(vGround, cameraPosition);
vec3 fine = texture2D(uDetail, vGround.xz * 0.21).rgb;
vec3 broad = texture2D(uDetail, vGround.zx * 0.013).rgb;
float nearby = 1.0 - smoothstep(25.0, 130.0, gd);
float leafy = clamp((cover.g - max(cover.r, cover.b)) * 9.0, 0.0, 1.0);
vec3 grain = mix(vec3(1.0), 0.45 + fine * 1.1, nearby * (0.55 + 0.45 * leafy));
diffuseColor.rgb = cover.rgb * grain * (0.78 + broad.g * 0.44);`);
    };
    mat.customProgramCacheKey = () => (holes ? 'ground-cut' : 'ground-whole');
    return mat;
  }

  coverTexture(canvas, holes) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = QUALITY.tier === 'mobile' ? 2 : 8;
    tex.premultiplyAlpha = !!holes;
    return tex;
  }

  /**
   * One square of ground, built a few rows at a time.
   *
   * The lattice is shared between neighbours and normals come from the height
   * function rather than the triangles, so squares meet without a lit seam;
   * a skirt hanging off the rim covers the hairline where two resolutions do.
   */
  *buildPatch(x0, z0, size, step, px, holes) {
    const n = Math.max(1, Math.round(size / step));
    const w = n + 3;
    const h = new Float32Array(w * w);
    for (let j = 0; j < w; j++) {
      const z = z0 + (j - 1) * step;
      for (let i = 0; i < w; i++) h[j * w + i] = this._corner(Math.round((x0 + (i - 1) * step) / STEP), Math.round(z / STEP));
      if (j % 4 === 3) yield;
    }
    const N = (n + 1) * (n + 1);
    const rim = 4 * n;
    const pos = new Float32Array((N + rim) * 3);
    const nor = new Int8Array((N + rim) * 3);
    const uv = new Float32Array((N + rim) * 2);
    let k = 0;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++, k++) {
        const c = (j + 1) * w + i + 1;
        // coarse ground sits a hand lower, so it loses to any road it meets
        pos[k * 3] = x0 + i * step; pos[k * 3 + 1] = h[c] - (holes ? 0.03 : 0.12); pos[k * 3 + 2] = z0 + j * step;
        const nx = h[c - 1] - h[c + 1];
        const nz = h[c - w] - h[c + w];
        const l = 127 / Math.hypot(nx, 2 * step, nz);
        nor[k * 3] = nx * l; nor[k * 3 + 1] = 2 * step * l; nor[k * 3 + 2] = nz * l;
        uv[k * 2] = i / n; uv[k * 2 + 1] = j / n;
      }
    }
    // four quadrants, one after another, so a coarse square can stop drawing
    // just the quarter that a fine one has taken over
    const idx = new (N + rim > 65535 ? Uint32Array : Uint16Array)(n * n * 6 + rim * 6);
    let q = 0;
    const half = n >> 1;
    const quads = [];
    for (let a = 0; a < 4; a++) {
      const from = q;
      const i0 = a & 1 ? half : 0;
      const i1 = a & 1 ? n : half;
      const j0 = a & 2 ? half : 0;
      const j1 = a & 2 ? n : half;
      for (let j = j0; j < j1; j++) {
        for (let i = i0; i < i1; i++) {
          const v = j * (n + 1) + i;
          idx[q++] = v; idx[q++] = v + n + 1; idx[q++] = v + 1;
          idx[q++] = v + 1; idx[q++] = v + n + 1; idx[q++] = v + n + 2;
        }
      }
      quads.push([from, q - from]);
    }
    const ring = [];
    for (let i = 0; i < n; i++) ring.push(i);
    for (let j = 0; j < n; j++) ring.push(j * (n + 1) + n);
    for (let i = n; i > 0; i--) ring.push(n * (n + 1) + i);
    for (let j = n; j > 0; j--) ring.push(j * (n + 1));
    const drop = holes ? 1.2 : 5;
    for (let r = 0; r < rim; r++) {
      const v = ring[r];
      const o = N + r;
      pos[o * 3] = pos[v * 3]; pos[o * 3 + 1] = pos[v * 3 + 1] - drop; pos[o * 3 + 2] = pos[v * 3 + 2];
      nor[o * 3] = nor[v * 3]; nor[o * 3 + 1] = nor[v * 3 + 1]; nor[o * 3 + 2] = nor[v * 3 + 2];
      uv[o * 2] = uv[v * 2]; uv[o * 2 + 1] = uv[v * 2 + 1];
      const v2 = ring[(r + 1) % rim];
      const o2 = N + ((r + 1) % rim);
      idx[q++] = v; idx[q++] = v2; idx[q++] = o;
      idx[q++] = v2; idx[q++] = o2; idx[q++] = o;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    geo.userData = { quads, rim: [n * n * 6, rim * 6] };
    yield;

    const canvas = (this._spare ||= {})[px]?.pop() || document.createElement('canvas');
    canvas.width = canvas.height = px;
    this.paint(canvas.getContext('2d'), x0, z0, size, px, holes);
    yield;

    const mesh = new THREE.Mesh(geo, this.material(this.coverTexture(canvas, holes), holes));
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.userData.canvas = canvas;
    return mesh;
  }

  dropPatch(mesh) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    mat.map.dispose();
    mat.dispose();
    const c = mesh.userData.canvas;
    const pool = ((this._spare ||= {})[c.width] ||= []);
    if (pool.length < 4) pool.push(c);
  }

  /**
   * Tells the backdrop which squares have closer ground showing.
   * @param {number} cx @param {number} cz the car's square
   * @param {number} size square size in metres
   * @param {Array<[number, number]>} covered squares that are drawn
   */
  maskBackdrop(cx, cz, size, covered) {
    const m = this._mask;
    if (!m) return;
    m.uMaskOrigin.value.set(cx - MASK_R, cz - MASK_R);
    m.uMaskSize.value = size;
    const a = m.uMask.value;
    a.fill(0);
    for (const [ix, iz] of covered) {
      const i = ix - (cx - MASK_R);
      const j = iz - (cz - MASK_R);
      if (i >= 0 && j >= 0 && i < MASK_N && j < MASK_N) a[j * MASK_N + i] = 1;
    }
  }

  /**
   * The whole of Keçiören and the hills behind it, built once: what fills the
   * view past the last square of streamed ground. The street plan is painted
   * on it, so the far side of the valley still looks like a city.
   */
  buildBackdrop() {
    const size = MAP.groundSize;
    const n = Math.round(size / QUALITY.backdropStep);
    const geo = new THREE.PlaneGeometry(size, size, n, n);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, baseHeight(x, z) - 2.2);
      uv.setXY(i, x / size + 0.5, z / size + 0.5);
    }
    geo.computeVertexNormals();

    const px = QUALITY.tier === 'mobile' ? 1024 : 2048;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = px;
    this.paint(canvas.getContext('2d'), -size / 2, -size / 2, size, px, false);
    const tex = this.coverTexture(canvas, false);
    const mat = this.material(tex, false);
    const inner = mat.onBeforeCompile;
    this._mask = {
      uMaskOrigin: { value: new THREE.Vector2(1e6, 1e6) },
      uMaskSize: { value: 640 },
      uMask: { value: new Float32Array(MASK_N * MASK_N) }
    };
    mat.onBeforeCompile = (sh) => {
      inner(sh);
      Object.assign(sh.uniforms, this._mask);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform vec2 uMaskOrigin;
uniform float uMaskSize;
uniform float uMask[${MASK_N * MASK_N}];`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
{
  vec2 cell = floor(vGround.xz / uMaskSize) - uMaskOrigin;
  if (cell.x >= 0.0 && cell.y >= 0.0 && cell.x < ${MASK_N}.0 && cell.y < ${MASK_N}.0) {
    if (uMask[int(cell.y) * ${MASK_N} + int(cell.x)] > 0.5) discard;
  }
}`);
    };
    mat.customProgramCacheKey = () => 'ground-backdrop';

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'terrain-backdrop';
    this.mesh.matrixAutoUpdate = false;
    return this.mesh;
  }
}

export { KERB, HALF };
