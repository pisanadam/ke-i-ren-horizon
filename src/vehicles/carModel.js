import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from '../util/math.js';
import { QUALITY as TIER } from '../quality.js';
import { pressShell } from './build/shell.js';
import { dress, sheets } from './build/bodywork.js';
import { furnish, fit } from './build/fittings.js';
import { buildWheel, buildCaliper } from './build/wheels.js';
import { Sheet } from './build/patch.js';
import { pramParts } from './build/pram.js';
import { styleFor } from './styles.js';

/**
 * Cars.
 *
 * `styles.js` says what each one looks like, `build/` presses and cuts the
 * metal, and this file sorts the result into meshes. Four grades: `high` is
 * the car you own, `mid` the ones you race, `low` the traffic, and `crash`
 * what a traffic car is swapped for when somebody drives into it.
 *
 * Local space: +Z is forward, +X is the car's LEFT, Y = 0 is the road.
 */

/** Clear-coated paint on the player's car, where the device can carry it. */
const RICH_PAINT = TIER.tier !== 'mobile';

const GRADES = {
  // stations round the plan, rows up the flank, rows in to the middle, then
  // the same for the glasshouse
  high: { u: 124, a: 22, d: 12, c: 56, s: 8, r: 5, t: 9, fine: true, gaps: true, floor: true, gap: 0.0065, wheel: 2 },
  mid: { u: 52, a: 10, d: 5, c: 26, s: 4, r: 3, t: 4, fine: false, gaps: true, floor: true, gap: 0.009, wheel: 1 },
  low: { u: 34, a: 6, d: 3, c: 16, s: 2, r: 2, t: 2, fine: false, gaps: false, floor: false, low: true, wheel: 0 },
  // the traffic's car again, with panels small enough to fold
  crash: RICH_PAINT
    ? { u: 72, a: 12, d: 9, c: 30, s: 4, r: 3, t: 5, fine: false, gaps: true, floor: false, gap: 0.009, low: true, wheel: 0 }
    : { u: 52, a: 8, d: 6, c: 24, s: 3, r: 2, t: 3, fine: false, gaps: true, floor: false, gap: 0.011, low: true, wheel: 0 }
};

/** Light has trouble getting under the sills and into the corners. */
function shader(S) {
  return (x, y, z, nx, ny) => {
    const h = clamp((y - S.sill * 0.55) / 0.42, 0, 1);
    return (0.62 + 0.38 * h) * (ny < -0.2 ? 0.8 : 1);
  };
}

/**
 * Builds all geometry for one vehicle spec.
 * @param {object} spec entry from the catalogue
 * @param {'high'|'mid'|'low'|'crash'} grade
 */
export function buildCarParts(spec, grade = 'high') {
  const Q = GRADES[grade] ?? GRADES.high;
  if (spec.body === 'pram') return pram(spec, Q);

  const S = styleFor(spec);
  const shell = pressShell(S, Q);
  const out = sheets();
  const driver = Q.low ? null : new Sheet();
  const helm = Q.fine ? new Sheet() : null;
  const cut = dress(shell, S, Q, out);
  const inner = Q.low ? null : furnish(shell, S, Q, out, driver, helm);
  const { plates } = fit(shell, S, Q, out, cut);
  if (S.chassis) undercarriage(S, out);
  if (S.jet) jet(S, shell, out);

  const { tyre, rim } = buildWheel(S.wr, S.ww, Q.wheel, S.rim);
  const track = S.wid / 2 - S.ww / 2 - (S.up ? -0.12 : 0.012);
  const wheels = [];
  for (const z of [S.axF, S.axR]) for (const s of [-1, 1]) wheels.push({ x: s * track, y: S.wr, z, front: z > 0 });

  const shade = shader(S);
  const base = {
    wheels, spec, style: S, inner,
    dims: { sillY: S.sill, beltY: shell.deck(0, (shell.cab?.z0 ?? 0)), roofY: S.H, noseZ: S.noseZ, tailZ: S.noseZ - S.len },
    lamp: lampSpot(S, shell)
  };

  if (Q.low) {
    // the traffic is drawn thousands of times: few materials, few triangles
    const detail = join([out.detail.build({ shade }), out.gloss.build({ shade }), out.chrome.build(), out.grille.build()]);
    return {
      ...base,
      paint: out.paint.build({ shade }), detail, glass: out.glass.build(),
      glow: join([out.head.build(), out.tail.build(), out.sign.build()]),
      signGlow: null, headLight: null, tailLight: null, chrome: null,
      wheel: join([tyre.build(), rim.build()]), wheelL: null, caliper: null
    };
  }
  return {
    ...base,
    paint: out.paint.build({ shade }),
    detail: out.detail.build({ shade }),
    gloss: out.gloss.build({ shade }),
    chrome: out.chrome.build(),
    grille: out.grille.build({ uv: true }),
    glass: out.glass.build(),
    lens: out.lens.build(),
    redlens: out.redlens.build(),
    headLight: out.head.build(), tailLight: out.tail.build(), signGlow: out.sign.build(),
    plates: plates.length ? join(plates) : null,
    driver: driver?.build() ?? null,
    helm: helm?.build() ?? null,
    tyre: tyre.build(), rim: rim.build(), caliper: buildCaliper(S.wr, S.ww, S.caliper, S.rim.big).build()
  };
}

/** Where the headlamps are, for the beams. */
function lampSpot(S, shell) {
  const g = S.face.lamps.find((l) => l.eyes) ?? S.face.lamps[0];
  const y0 = shell.sill(S.noseZ); const y1 = shell.deck(S.wid * 0.25, S.noseZ - 0.12);
  const t = g?.eyes?.[0]?.[1] ?? g?.p?.[0]?.[1] ?? 0.8;
  const a = g?.eyes?.[0]?.[0] ?? 0.75;
  return { x: Math.min(0.92, a) * S.wid / 2, y: y0 + (y1 - y0) * Math.min(1, t), z: S.noseZ - 0.12 };
}

function join(list) {
  const l = list.filter(Boolean);
  if (!l.length) return null;
  if (l.length === 1) return l[0];
  // one of them may be past sixteen bits
  const wide = l.some((g) => g.index.array instanceof Uint32Array) || l.reduce((n, g) => n + g.attributes.position.count, 0) > 65535;
  if (wide) for (const g of l) if (!(g.index.array instanceof Uint32Array)) g.setIndex(new THREE.BufferAttribute(new Uint32Array(g.index.array), 1));
  const m = mergeGeometries(l, false);
  l.forEach((g) => g.dispose());
  return m;
}

/** Axles, ladder frame and springs, for the ones that stand high enough to show them. */
function undercarriage(S, out) {
  const T = out.detail; const w = S.wid / 2;
  const box = (a, b, c, x, y, z, col, m) => { const g = new THREE.BoxGeometry(a, b, c); g.translate(x, y, z); T.geo(g, col, m); };
  box(0.12, 0.18, S.len * 0.86, w * 0.42, S.sill - 0.04, S.noseZ - S.len / 2, 0x17191c, true);
  for (const z of [S.axF, S.axR]) {
    const ax = new THREE.CylinderGeometry(0.09, 0.09, S.wid * 0.92, 10).rotateZ(Math.PI / 2).translate(0, S.wr, z); T.geo(ax, 0x24272b);
    T.geo(new THREE.SphereGeometry(0.2, 12, 10).translate(0, S.wr, z), 0x2a2d31);
    const h = Math.max(0.12, S.sill - S.wr + 0.12);
    for (const d of [-0.24, 0.24]) {
      const sp = new THREE.CylinderGeometry(0.045, 0.045, h * 1.1, 8).translate(w * 0.62, S.wr + h / 2, z + d); T.geo(sp, 0xd9263e, true);
      for (let i = 0; i < 5; i++) T.geo(new THREE.TorusGeometry(0.075, 0.014, 5, 12).rotateX(Math.PI / 2).translate(w * 0.62, S.wr + 0.08 + (h * i) / 5, z + d), 0xf5a81c, true);
    }
  }
}

/** The turbine on the back of the lorry that has one. */
function jet(S, shell, out) {
  const y = S.deck[S.deck.length - 1][1] + 0.62; const z0 = shell.zAt(0.56); const z1 = shell.tailZ - 0.1;
  const len = z0 - z1; const T = out.chrome;
  const body = new THREE.LatheGeometry([[0.4, 0], [0.56, 0.05], [0.6, 0.3], [0.56, len * 0.5], [0.5, len * 0.8], [0.44, len]].map(([r, h]) => new THREE.Vector2(r, h)), 26);
  body.rotateX(-Math.PI / 2); body.translate(0, y, z0);
  T.geo(body, 0xaab0b7);
  for (const f of [0.18, 0.42, 0.66]) T.geo(new THREE.TorusGeometry(0.585 - f * 0.1, 0.02, 6, 30).translate(0, y, z0 - len * f), 0x6e747b);
  const hole = new THREE.CircleGeometry(0.42, 24).rotateY(Math.PI).translate(0, y, z1 + 0.12); out.tail.geo(hole, 0xff7a2a);
  const fan = new THREE.CircleGeometry(0.5, 24).translate(0, y, z0 + 0.0); out.detail.geo(fan, 0x101113);
  for (let i = 0; i < 12; i++) { const b = new THREE.BoxGeometry(0.05, 0.46, 0.02).translate(0, 0.25, 0).rotateY(0.5).rotateZ((i / 12) * Math.PI * 2).translate(0, y, z0 + 0.03); out.gloss.geo(b, 0x3a3e43); }
  T.geo(new THREE.ConeGeometry(0.12, 0.24, 16).rotateX(Math.PI / 2).translate(0, y, z0 + 0.12), 0xd5dade);
  for (const z of [z0 - len * 0.3, z0 - len * 0.7]) { const g = new THREE.BoxGeometry(1.0, 0.5, 0.12).translate(0, y - 0.6, z); out.detail.geo(g, 0x1c1e21); }
}

/** The pram goes its own way, but arrives in the same shape. */
function pram(spec, Q) {
  const p = pramParts(spec, { wheelSeg: Q.wheel === 2 ? 28 : 12 });
  const { tyre, rim } = buildWheel(spec.wheelRadius, spec.wheelWidth ?? 0.1, Q.wheel, { spokes: 8, wide: 0.12, colour: 0xc9ced4, big: 0.72 });
  const y = 0.62;
  return {
    paint: p.paint, detail: p.detail, glass: p.glass, headLight: p.head, tailLight: p.tail, signGlow: p.sign, glow: null,
    tyre: tyre.build(), rim: rim.build(), caliper: null, wheel: null, wheels: p.wheels, spec, style: {},
    inner: { eye: { x: 0, y: 1.1, z: -0.3 } },
    dims: { sillY: 0.5, beltY: 0.76, roofY: 1.1, noseZ: spec.length / 2, tailZ: -spec.length / 2 }, lamp: { x: 0, y, z: 0.4 }
  };
}

const _views = new WeakMap();
/**
 * Where the outside cameras stand on a car: on the bonnet looking over it,
 * and down at the bumper.
 */
export function viewPoints(spec) {
  let v = _views.get(spec);
  if (v) return v;
  if (spec.body === 'pram') v = { roof: 1.1, hood: { y: 1.25, z: 0.1 }, bumper: { y: 0.5, z: spec.length / 2 + 0.05 } };
  else {
    const S = styleFor(spec);
    const deck = (f) => { const d = S.deck; let i = 1; while (i < d.length - 1 && d[i][0] < f) i++; const [a, b] = [d[i - 1], d[i]]; return a[1] + (b[1] - a[1]) * clamp((f - a[0]) / (b[0] - a[0]), 0, 1); };
    const c = S.cab.cowl;
    v = {
      roof: S.H,
      hood: c < 0.06 ? { y: deck(c) + 0.7, z: S.noseZ + 0.08 } : { y: Math.max(deck(c), deck(c * 0.5)) + 0.27, z: S.noseZ - c * S.len + 0.06 },
      bumper: { y: Math.max(0.42, S.sill + 0.3), z: S.noseZ + 0.06 }
    };
  }
  _views.set(spec, v);
  return v;
}

/** Height of the sill — a few things outside still want to know. */
export function sillHeight(spec) {
  return spec.body === 'pram' ? 0.5 : styleFor(spec).sill;
}

// ------------------------------------------------------------------ materials
let hexTex = null;
/** Honeycomb for everything that breathes. */
function honeycomb() {
  if (hexTex || typeof document === 'undefined') return hexTex;
  const c = document.createElement('canvas');
  c.width = 104; c.height = 180;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 104, 180);
  g.strokeStyle = '#3c4045'; g.lineWidth = 13;
  const hex = (x, y) => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; g.lineTo(x + Math.cos(a) * 60, y + Math.sin(a) * 60); } g.closePath(); g.stroke(); };
  for (const [x, y] of [[0, 0], [104, 0], [52, 90], [0, 180], [104, 180], [-52, 90], [156, 90]]) hex(x, y);
  hexTex = new THREE.CanvasTexture(c);
  hexTex.wrapS = hexTex.wrapT = THREE.RepeatWrapping;
  hexTex.repeat.set(1 / 0.024, 1 / 0.0415);
  hexTex.colorSpace = THREE.SRGBColorSpace;
  hexTex.anisotropy = 4;
  return hexTex;
}

let contactTex = null;
/** A soft dark patch, darkest between the wheels. */
function contactTexture() {
  if (contactTex || typeof document === 'undefined') return contactTex;
  const W = 64; const H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  const edge = (t, soft) => { const v = clamp((1 - Math.abs(t)) / soft, 0, 1); return v * v * (3 - 2 * v); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) img.data[(y * W + x) * 4 + 3] = 255 * edge((x + 0.5) / W * 2 - 1, 0.5) * edge((y + 0.5) / H * 2 - 1, 0.26);
  g.putImageData(img, 0, 0);
  contactTex = new THREE.CanvasTexture(c);
  return contactTex;
}

const plateTex = new Map();
/** A Turkish number plate. */
function plateTexture(text) {
  if (plateTex.has(text)) return plateTex.get(text);
  const c = document.createElement('canvas');
  c.width = 512; c.height = 112;
  const g = c.getContext('2d');
  g.fillStyle = '#f4f5f3'; g.fillRect(0, 0, 512, 112);
  g.fillStyle = '#1547a8'; g.fillRect(0, 0, 50, 112);
  g.fillStyle = '#fff'; g.font = '700 26px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('TR', 25, 98);
  g.strokeStyle = '#15171a'; g.lineWidth = 6; g.strokeRect(3, 3, 506, 106);
  g.fillStyle = '#101214'; g.font = "700 86px 'Arial Narrow', Arial, sans-serif"; g.textBaseline = 'middle';
  g.fillText(text, 282, 60, 420);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  plateTex.set(text, t);
  return t;
}

/**
 * Two layers of paint: a coloured, slightly metallic base with flakes in it,
 * and lacquer on top. The flakes are a handful of tiny mirrors a square
 * centimetre, each tipped its own way; they only show close up in the sun,
 * and that is exactly when a car looks painted rather than moulded.
 */
function flakes(mat, amount) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFlake = { value: amount };
    mat.userData.flake = sh.uniforms.uFlake;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vLocal; uniform float uFlake;
      vec3 flakeHash(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float dist = length(vViewPosition);
        float k = uFlake * clamp(1.0 - dist / 9.0, 0.0, 1.0);
        if (k > 0.0) normal = normalize(normal + (flakeHash(floor(vLocal * 520.0)) - 0.5) * k);
      }`);
  };
  mat.customProgramCacheKey = () => 'flake';
}

/**
 * Sheet metal that has been folded is not smooth any more: it breaks into
 * flat facets with sharp edges between them. `aBent` says how much of that
 * there is at each vertex, and is missing, so nought, on a car that is whole.
 */
function creased(mat) {
  const before = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    before.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBent; varying float vBent;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBent = aBent;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vBent;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = min(1.0, roughnessFactor + vBent * 0.16);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (vBent > 0.01) {
        normal = normalize(mix(normal, normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), vBent));
        nonPerturbedNormal = normal;
      }`);
  };
  mat.customProgramCacheKey = () => `${key}|bent`;
  return mat;
}

const MATS = {
  paint: (rich = false) => {
    if (!rich) return creased(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.3, metalness: 0.32, envMapIntensity: 1.25 }));
    const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.4, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.05 });
    flakes(m, 0.17);
    return creased(m);
  },
  detail: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05, envMapIntensity: 0.7 }),
  gloss: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 0.1, envMapIntensity: 1.2 }),
  chrome: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 1, envMapIntensity: 1.35 }),
  rim: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.85, envMapIntensity: 1.4 }),
  glass: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.66, envMapIntensity: 1.5 }),
  lens: () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.12, envMapIntensity: 1.6 }),
  redlens: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.5, envMapIntensity: 1.2 }),
  glow: () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: 0x555555 })
};

/** Same plate for the same car every time. */
export function plateFor(id) {
  let h = 7;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) % 99991;
  const L = 'ABCDEFGHJKLMNPRSTUVYZ';
  return `06 ${L[h % 21]}${L[(h >> 3) % 21]}${L[(h >> 6) % 21]} ${100 + (h % 899)}`;
}

/**
 * A whole car, with steerable wheels and lamps that can be told apart.
 */
export function createPlayerCar(spec, colourHex, grade = 'high') {
  const parts = buildCarParts(spec, grade);
  const group = new THREE.Group();
  group.name = `car-${spec.id}`;
  // yaw about the world axis first, then lean with the ground underneath
  group.rotation.order = 'YXZ';
  const rich = RICH_PAINT && grade === 'high';

  const paintMat = MATS.paint(rich);
  paintMat.color.setHex(colourHex);
  const ps = spec.paintStyle;
  if (ps && ps.id !== 'duz') {
    paintMat.roughness = ps.roughness;
    paintMat.metalness = ps.metalness;
    if (paintMat.clearcoat !== undefined) {
      paintMat.clearcoat = ps.id === 'mat' ? 0 : 1;
      paintMat.clearcoatRoughness = ps.id === 'sedef' ? 0.015 : 0.035;
    }
  }
  const mats = { detail: MATS.detail(), gloss: MATS.gloss(), chrome: MATS.chrome(), rim: MATS.rim(), glass: MATS.glass() };
  if (spec.glassOpacity !== undefined) mats.glass.opacity = spec.glassOpacity;

  const bodyRoot = new THREE.Group();
  group.add(bodyRoot);

  // The traffic's version of the same car does two jobs here: it is what
  // throws the shadow, a twentieth of the triangles for the same outline, and
  // it stands in for the whole car once that is too far off to tell.
  const lite = spec.body === 'pram' ? null : buildCarParts(spec, 'low');
  const near = [];
  const far = [];
  if (lite) {
    const ghost = new THREE.Mesh(join([lite.paint.clone(), lite.detail.clone()]), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    ghost.castShadow = true;
    // a finger's width inside the real one, or the panels shade themselves
    ghost.scale.set(0.96, 0.97, 0.985);
    bodyRoot.add(ghost);
  }
  const put = (geo, mat, shadow = false) => {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadow && !lite;
    m.receiveShadow = shadow;
    bodyRoot.add(m);
    near.push(m);
    return m;
  };
  put(parts.paint, paintMat, true);
  put(parts.detail, mats.detail, true);
  put(parts.gloss, mats.gloss, true);
  put(parts.chrome, mats.chrome);
  if (parts.grille) put(parts.grille, new THREE.MeshStandardMaterial({ map: honeycomb(), vertexColors: true, roughness: 0.5, metalness: 0.3, envMapIntensity: 0.6 }));
  if (parts.plates) put(parts.plates, new THREE.MeshStandardMaterial({ map: plateTexture(spec.plate || plateFor(spec.id)), roughness: 0.5 }));
  const driver = put(parts.driver, mats.detail, false);
  // the steering wheel, on its column
  let helm = null;
  if (parts.helm && parts.inner) {
    const w = parts.inner.wheel;
    const column = new THREE.Group();
    column.position.set(w.x, w.y, w.z);
    column.rotation.x = w.tilt;
    helm = new THREE.Mesh(parts.helm, mats.detail);
    column.add(helm);
    bodyRoot.add(column);
  }

  const headMat = new THREE.MeshBasicMaterial({ color: 0x554b38, toneMapped: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0x521411, toneMapped: false });
  const signMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: 0xffffff });
  put(parts.headLight, headMat);
  put(parts.tailLight, tailMat);
  put(parts.signGlow, signMat);
  // where it stands: the light that does not get in under it
  const { noseZ, tailZ } = parts.dims;
  const under = new THREE.Mesh(new THREE.PlaneGeometry(spec.width * 1.42, (noseZ - tailZ) * 1.16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    map: contactTexture(), color: 0x000000, transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
  }));
  under.position.set(0, 0.035, (noseZ + tailZ) / 2);
  under.renderOrder = -1;
  group.add(under);

  // glass last, over everything it covers
  const clear = [];
  for (const [g, m] of [[parts.lens, 'lens'], [parts.redlens, 'redlens']]) { const k = put(g, g ? MATS[m]() : null); if (k) k.renderOrder = 1; }
  const pane = put(parts.glass, mats.glass);
  if (pane) { pane.renderOrder = 2; clear.push(pane); }

  if (lite) {
    const glass = MATS.glass();
    glass.transparent = false;
    glass.opacity = 1;
    for (const [g, m] of [[lite.paint, paintMat], [lite.detail, mats.detail], [lite.glass, glass], [lite.glow, MATS.glow()]]) {
      const k = new THREE.Mesh(g, m);
      k.visible = false;
      bodyRoot.add(k);
      far.push(k);
    }
  }

  const wheelsLite = [];
  const wheelMeshes = parts.wheels.map((w) => {
    const holder = new THREE.Group();
    holder.position.set(w.x, w.y, w.z);
    // the face looks out: turn the left-hand geometry round for the right side
    const spin = new THREE.Group();
    const side = new THREE.Group();
    if (w.x < 0) side.rotation.y = Math.PI;
    const tyre = new THREE.Mesh(parts.tyre, mats.detail);
    const rim = new THREE.Mesh(parts.rim, mats.rim);
    tyre.castShadow = !lite;
    side.add(tyre, rim);
    near.push(tyre, rim);
    if (lite) {
      const w2 = new THREE.Mesh(lite.wheel, mats.detail);
      w2.castShadow = true;
      side.add(w2);
      wheelsLite.push(w2);
    }
    if (w.s) side.scale.setScalar(w.s);
    spin.add(side);
    holder.add(spin);
    if (parts.caliper) {
      const cal = new THREE.Mesh(parts.caliper, mats.gloss);
      if (w.x < 0) cal.rotation.y = Math.PI;
      holder.add(cal);
      near.push(cal);
    }
    holder.userData = { front: w.front, spin, baseX: w.x, baseY: w.y, baseZ: w.z, radius: w.r ?? spec.wheelRadius };
    group.add(holder);
    return holder;
  });

  // near by, the plain wheel only throws the shadow of the good one
  const hidden = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  for (const w of wheelsLite) w.material = hidden;
  let away = false;

  return {
    group, bodyRoot, paintMat, headMat, tailMat, signMat, wheelMeshes, spec, driver,
    detailMat: mats.detail, chromeMat: mats.chrome, glassMat: mats.glass, wheelMat: mats.rim,
    dims: parts.dims, lamp: parts.lamp, eye: parts.inner?.eye ?? null, parts,
    setColour(hex) { paintMat.color.setHex(hex); },
    /** Swap to the plain version when it is down the road. */
    setFar(on) {
      if (!lite || away === on) return;
      away = on;
      for (const m of near) m.visible = !on;
      for (const m of far) m.visible = on;
      for (const w of wheelsLite) w.material = on ? mats.detail : hidden;
      if (driver && !on) driver.visible = this._manned !== false && !this._inside;
    },
    /** Somebody at the wheel, or an empty seat. */
    setDriver(on) { this._manned = on; if (driver) driver.visible = on && !this._inside; },
    /** Seen from the driver's seat: nobody in the way, and no film on the glass. */
    setInside(on) {
      if (this._inside === on) return;
      this._inside = on;
      if (driver) driver.visible = !on && this._manned !== false;
      for (const m of clear) m.visible = !on;
    },
    /** @param {number} angle of the front wheels, right is positive */
    steer(angle) { if (helm) helm.rotation.z = angle * 3.6; }
  };
}

export { MATS as CAR_MATERIALS };
