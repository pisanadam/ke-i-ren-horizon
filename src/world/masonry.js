import * as THREE from 'three';
import { QUALITY } from '../quality.js';
import { PANE_GLSL, cityNight } from './facades.js';
import { linear } from './mesher.js';

/**
 * What an apartment wall is made of, where a car meets one.
 *
 * A city of twelve thousand apartment blocks cannot be drawn brick by brick,
 * so a wall is a facade until it is struck. Then the stretch around the
 * impact is quietly rebuilt as what an Ankara apartment wall really is: red
 * hollow brick in running bond behind a coat of plaster. The rebuild is meant
 * to be invisible — every brick carries the exact piece of the facade it
 * replaces on its outer face (the same texture, the same windows, lit the
 * same at night), laid flush with no joints showing. From the street the
 * building looks untouched. Only where bricks are knocked out does the inside
 * of the wall show: the plaster skin, the brick behind it, the mortar lines.
 *
 * From then on the wall behaves like masonry:
 *
 *  - whatever the bumper reaches is knocked out brick by brick, with a ragged
 *    edge rather than a clean rectangle, and thrown into the building at the
 *    speed of the car;
 *  - every course above is then checked for support. A brick can sit on the
 *    one below it, or be held by its neighbours for about one brick's length
 *    out over a gap — no further. That is all it takes for the wall above a
 *    hole to come down in a stepped, corbelled arch;
 *  - the bricks round the edge that did stay are knocked a few centimetres
 *    out of true, which opens hairline cracks in the plaster around the hole.
 *
 * Everything that comes loose goes to its own rigid-body pool, still plaster
 * on one face and brick on the rest.
 */

/** Course height and nominal brick length, mortar included. */
const COURSE = 0.21;
const BRICK = 0.42;
/** Wall thickness: one hollow brick laid flat, plaster included. */
const THICK = 0.24;
/** Plaster skin on the outside, as a share of the thickness. */
const PLASTER = 0.025 / THICK;

/**
 * Turns a standard material into one that draws a brick: the outer face
 * (+Z of the unit box) is the wall's skin, everything else is brick in
 * mortar with the plaster layer showing along its outer edge.
 *
 * @param {THREE.Material} material
 * @param {{facade:boolean}} opts `facade` true when the outer face samples
 *   the facade texture through a per-instance UV rectangle; false when it
 *   is a plain plaster colour given per instance (the rubble)
 */
export function brickMaterial(material, { facade }) {
  material.onBeforeCompile = (sh) => {
    if (facade) {
      sh.uniforms.uNight = cityNight;
      sh.uniforms.uShop = material.userData.shop;
    }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
${facade ? `attribute vec2 aVar;
attribute vec4 aUvRect;
attribute vec3 aCol;
attribute vec4 aTint;
varying vec4 vTint;
varying float vSky;` : 'attribute float aVar;\nattribute float aFade;\nvarying float vFade;'}
varying vec3 vBrick;
varying vec3 vBrickCol;
varying float vBrickVar;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
vBrick = position;
${facade ? 'vBrickVar = aVar.x;\nvSky = aVar.y;\nvTint = aTint;\nvBrickCol = aCol;' : 'vBrickVar = aVar;\nvFade = aFade;\nvBrickCol = vec3(1.0);'}
${facade ? `vec2 brickUv = aUvRect.xy + (position.xy + 0.5) * aUvRect.zw;
#ifdef USE_MAP
vMapUv = (mapTransform * vec3(brickUv, 1.0)).xy;
#endif
` : ''}`);
    const anchor = facade ? '#include <map_fragment>' : '#include <color_fragment>';
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vBrick;
varying vec3 vBrickCol;
varying float vBrickVar;
${facade ? `varying vec4 vTint;
varying float vSky;
uniform float uShop;
${PANE_GLSL}` : 'varying float vFade;'}`)
      .replace(anchor, `${facade ? `
// the skin of the wall, exactly as the city's own material draws it
vec4 skin = texture2D(map, vMapUv);
float pane = smoothstep(0.72, 0.95, skin.a);
vec3 paneGlow;
// (a varying is never quite the whole number it was sent as)
vec4 look = paneLook(vMapUv * 4.0, floor(vTint.w + 0.5), uShop, paneGlow);
diffuseColor.rgb = skin.rgb * mix(vec3(1.0), vTint.rgb, 1.0 - smoothstep(0.12, 0.4, skin.a)) * mix(0.62, 1.0, vSky);
diffuseColor.rgb = mix(diffuseColor.rgb, mix(look.rgb, skin.rgb * 0.55, uShop), pane);
diffuseColor.a = 1.0;` : anchor}
${facade ? '' : `// dissolving: a stable screen-space dither eats the piece away, so it
// fades without being transparent (no sorting, no depth trouble)
if (vFade < 0.999) {
  float dither = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
  if (dither > vFade) discard;
}`}
float brickOuter = step(0.4995, vBrick.z);
{
  // A brick is the colour of the piece of apartment it was: off the white
  // plaster it is white, off a window pane it is black, off a frame it is
  // the frame. The faces that were never outside are the same colour,
  // shaded a little darker so the brick still reads as a solid.
  vec3 plaster = ${facade ? 'vBrickCol' : 'diffuseColor.rgb'};
  vec3 clay = plaster * mix(0.74, 0.9, vBrickVar);
  // hollow-brick webs: the end faces of a Turkish brick are a grid of holes
  float endFace = step(0.4995, abs(vBrick.x));
  vec2 web = fract(vec2(vBrick.z * 4.0 + 0.5, vBrick.y * 3.0 + 0.5));
  float hole = endFace * step(0.18, web.x) * step(web.x, 0.82) * step(0.2, web.y) * step(web.y, 0.8);
  clay *= 1.0 - hole * 0.72;
  // mortar round the edge of every face that is not the skin
  float joint = max(step(0.47, abs(vBrick.x)), step(0.44, abs(vBrick.y)));
  vec3 side = mix(clay, plaster * 0.62, joint * (1.0 - endFace));
  side = mix(side, plaster, step(0.5 - ${PLASTER.toFixed(4)}, vBrick.z));
  // the room side, plain
  side = mix(side, plaster * 0.86, step(vBrick.z, -0.4995));
  diffuseColor.rgb = mix(side, diffuseColor.rgb, brickOuter);
}`);
    if (facade) {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.07, pane * brickOuter);')
        .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance = (paneGlow * pane * 1.5
  + skin.rgb * step(0.56, skin.a) * step(skin.a, 0.7) * uNight * 1.6 * uShop) * brickOuter;`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
material.specularColor = mix(material.specularColor, vec3(0.13, 0.145, 0.16), pane * brickOuter);
material.specularColorBlended = mix(material.specularColorBlended, vec3(0.13, 0.145, 0.16), pane * brickOuter);`);
    }
  };
  material.userData.shop = { value: 0 };
  material.customProgramCacheKey = () => (facade ? 'brick-facade' : 'brick-rubble');
  return material;
}

/** A unit box whose instances carry a brick tint and a facade UV patch. */
function brickGeometry(capacity, facade) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.setAttribute('aVar', new THREE.InstancedBufferAttribute(new Float32Array(capacity * (facade ? 2 : 1)), facade ? 2 : 1));
  if (facade) {
    // plaster colour of the building, and its random seed
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4).fill(1), 4));
    geo.setAttribute('aUvRect', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
    // the colour of the bit of facade each brick was cut from (linear)
    geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3));
  }
  return geo;
}

/** The geometry the rubble pool draws its bricks with: random tint per slot. */
export function rubbleGeometry(capacity) {
  const geo = brickGeometry(capacity, false);
  const v = geo.attributes.aVar.array;
  for (let i = 0; i < capacity; i++) v[i] = Math.random();
  geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(capacity).fill(1), 1));
  return geo;
}

const _lum = [];
/**
 * The colour of a rectangle of facade, as an sRGB hex.
 *
 * Not the average: a brick straddling a white jamb and a dark pane would
 * come out a grey that is on neither. A grid of samples is taken and the
 * one in the middle by brightness wins, which is always a colour that is
 * really there — the white of the wall, the black of the glass.
 */
function sampleFacade(px, u0, v0, du, dv, tint) {
  _lum.length = 0;
  const tr = (tint >> 16) / 255;
  const tg = ((tint >> 8) & 255) / 255;
  const tb = (tint & 255) / 255;
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 4; i++) {
      const u = u0 + du * (i + 0.5) / 4;
      const v = v0 + dv * (j + 0.5) / 3;
      const x = Math.min(px.width - 1, Math.floor((((u % 1) + 1) % 1) * px.width));
      const y = Math.min(px.height - 1, Math.floor((((v % 1) + 1) % 1) * px.height));
      const k = (y * px.width + x) * 4;
      let r = px.data[k];
      let g = px.data[k + 1];
      let b = px.data[k + 2];
      // plaster takes the building's colour, glass has none of its own
      if (px.data[k + 3] < 66) { r *= tr; g *= tg; b *= tb; } else if (px.data[k + 3] > 215) { r = 38; g = 42; b = 46; }
      _lum.push({ l: r * 0.3 + g * 0.59 + b * 0.11, hex: ((r | 0) << 16) | ((g | 0) << 8) | (b | 0) });
    }
  }
  _lum.sort((a, b) => a.l - b.l);
  return _lum[_lum.length >> 1].hex;
}

/**
 * A number in [0, 1) that depends only on where a brick is, so every
 * machine in a co-op room lays — and breaks — exactly the same wall.
 */
function luckAt(item, face, r, u) {
  let h = Math.imul(Math.round(item.x * 10) | 0, 73856093) ^
    Math.imul(Math.round(item.z * 10) | 0, 19349663) ^
    Math.imul(face + 1, 83492791) ^ Math.imul(r + 7, 2654435761) ^
    Math.imul(Math.round(u * 100) | 0, 40503);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export class Masonry {
  /**
   * @param {THREE.Scene} scene
   * @param {import('./rigid.js').RigidWorld} rubble where loose bricks go
   */
  constructor(scene, rubble) {
    this.scene = scene;
    this.rubble = rubble;
    /** Bricks standing in walls, across every facade. */
    this.capacity = QUALITY.masonry ?? 12000;
    this.total = 0;
    /** Set by Breakables: takes one facade cell out of its merged mesh. */
    this.hideCell = null;
    /** facade key -> the facade's own material, set by the game */
    this.facades = {};
    /** One instanced layer per facade, made the first time it is needed. */
    this.layers = new Map();

    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
  }

  /** @param {Record<string, THREE.MeshStandardMaterial>} materials one per skin */
  setFacades(materials) { this.facades = materials; }

  /** Room left for new bricks. */
  get room() {
    return this.capacity - this.total;
  }

  _layer(bucket) {
    let L = this.layers.get(bucket);
    if (L) return L;
    const src = this.facades[bucket];
    const cap = Math.max(800, Math.ceil(this.capacity * 0.6));
    const mat = brickMaterial(src.clone(), { facade: true });
    mat.side = THREE.FrontSide;
    mat.userData.shop.value = bucket.startsWith('dukkan') ? 1 : 0;
    const mesh = new THREE.InstancedMesh(brickGeometry(cap, true), mat, cap);
    mesh.name = `masonry-${bucket}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // scattered over however many buildings have been hit
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(mesh);
    L = { mesh, cap, used: 0, free: [], px: src.map.image };
    this.layers.set(bucket, L);
    return L;
  }

  /**
   * Knocks a hole in a wall.
   *
   * @param {object} item the building
   * @param {object} wall one of its wall records
   * @param {number} u where along the wall it was hit, in metres
   * @param {object} blow `vx,vz,speed`
   * @param {{rx:number, ry:number, yc:number}} shape half-width and
   *   half-height of what the car takes out, and the height of its centre
   * @returns {{removed:number, from:number, to:number}|null} null when the
   *   wall could not be turned to brick (out of room), so the caller can
   *   fall back to the plain hole
   */
  strike(item, wall, u, blow, shape) {
    if (this.capacity <= 0) return null;
    const st = this._state(item, wall);
    const L = this._layer(wall.bucket);
    // on a hill the pavement climbs the wall: hit it where the car is
    const up = (wall.g0 ?? 0) + ((wall.g1 ?? 0) - (wall.g0 ?? 0)) * Math.max(0, Math.min(1, u / st.span));
    shape = { ...shape, yc: shape.yc + Math.max(0, up) };
    const reach = shape.rx + 1.3;
    const c0 = Math.max(0, Math.floor((u - reach) / st.cw));
    const c1 = Math.min(st.cols - 1, Math.floor((u + reach) / st.cw));

    let need = 0;
    for (let c = c0; c <= c1; c++) if (!st.colOn[c]) need += st.perCol;
    if (need > this.room || need > L.cap - L.used + L.free.length) return null;
    for (let c = c0; c <= c1; c++) if (!st.colOn[c]) this._raise(item, wall, st, L, c);

    const falling = [];
    const minU = c0 * st.cw;
    const maxU = (c1 + 1) * st.cw;

    // ---- what the car itself takes out ---------------------------------
    for (let r = 0; r < st.rows; r++) {
      const y = (r + 0.5) * st.rowH;
      for (const b of st.byRow[r]) {
        if (!b.alive || b.u < minU || b.u > maxU) continue;
        const dx = (b.u - u) / shape.rx;
        const dy = (y - shape.yc) / shape.ry;
        const d = dx * dx + dy * dy;
        // a ragged edge: each brick's own bit of luck decides the borderline
        if (d < 1 + (b.luck - 0.5) * 0.45) {
          b.alive = false;
          falling.push({ b, y, hit: Math.max(0, 1 - Math.sqrt(d)) });
        }
      }
    }
    if (!falling.length) return { removed: 0, from: c0, to: c1 };

    // ---- and what comes down because of it -----------------------------
    for (let r = 0; r < st.rows; r++) {
      const row = st.byRow[r];
      const n = row.length;
      if (!n) continue;
      const sup = new Array(n);
      for (let i = 0; i < n; i++) {
        const b = row[i];
        if (!b.alive) continue;
        const h = b.len * 0.32;
        sup[i] = this._solid(st, r - 1, b.u - h) || this._solid(st, r - 1, b.u + h) ||
          this._solid(st, r - 1, b.u);
      }
      // distance, in bricks, from the nearest thing holding this one up
      const dl = new Array(n).fill(Infinity);
      const dr = new Array(n).fill(Infinity);
      for (let i = 0; i < n; i++) {
        const b = row[i];
        if (!b.alive) continue;
        if (sup[i]) { dl[i] = 0; continue; }
        const prev = row[i - 1];
        if (prev && Math.abs(prev.u + prev.len / 2 - (b.u - b.len / 2)) < 0.01) {
          if (prev.alive) dl[i] = dl[i - 1] + 1;
        } else if (this._solid(st, r, b.u - b.len / 2 - 0.05)) {
          dl[i] = 1;
        }
      }
      for (let i = n - 1; i >= 0; i--) {
        const b = row[i];
        if (!b.alive) continue;
        if (sup[i]) { dr[i] = 0; continue; }
        const next = row[i + 1];
        if (next && Math.abs(b.u + b.len / 2 - (next.u - next.len / 2)) < 0.01) {
          if (next.alive) dr[i] = dr[i + 1] + 1;
        } else if (this._solid(st, r, b.u + b.len / 2 + 0.05)) {
          dr[i] = 1;
        }
      }
      const y = (r + 0.5) * st.rowH;
      for (let i = 0; i < n; i++) {
        const b = row[i];
        if (!b.alive || sup[i]) continue;
        // mortar holds a brick out over a gap, a second one only sometimes
        const allow = b.luck > 0.78 ? 2 : 1;
        if (Math.min(dl[i], dr[i]) > allow) {
          b.alive = false;
          falling.push({ b, y, hit: 0 });
        }
      }
    }

    for (const f of falling) this._release(L, f.b);

    // ---- the ones that stayed, knocked out of true ---------------------
    for (let r = 0; r < st.rows; r++) {
      const y = (r + 0.5) * st.rowH;
      for (const b of st.byRow[r]) {
        if (!b.alive || b.u < minU || b.u > maxU) continue;
        const dx = (b.u - u) / (shape.rx + 0.9);
        const dy = (y - shape.yc) / (shape.ry + 1.1);
        const d = dx * dx + dy * dy;
        if (d >= 1) continue;
        const k = (1 - d) * (0.5 + b.luck);
        b.shove = (b.shove || 0) + k * 0.03;
        b.twist = (b.twist || 0) + (b.luck - 0.5) * k * 0.12;
        this._place(item, wall, st, L, b, r);
      }
    }
    L.mesh.instanceMatrix.needsUpdate = true;

    this._throw(item, wall, st, L, falling, blow);
    return { removed: falling.length, from: c0, to: c1 };
  }

  /** Takes down every brick of a building whose street is being let go. */
  release(item) {
    for (const wall of item.walls) {
      const st = wall.masonry;
      if (!st) continue;
      const L = this._layer(wall.bucket);
      for (const row of st.byRow) for (const b of row) this._release(L, b);
      L.mesh.instanceMatrix.needsUpdate = true;
      wall.masonry = null;
    }
  }

  /** True when a column of a wall has been rebuilt in brick. */
  isBrick(wall, c) {
    return !!wall.masonry?.colOn[c];
  }

  /** The brick layout of one wall, made the first time it is struck. */
  _state(item, wall) {
    if (wall.masonry) return wall.masonry;
    const span = wall.face < 2 ? wall.hw * 2 : wall.hd * 2;
    const cols = wall.cols;
    const cw = span / cols;
    const rows = Math.max(2, Math.round(wall.bandH / COURSE));
    const perBrick = Math.max(2, Math.round(cw / BRICK));
    wall.masonry = {
      span, cols, cw, rows,
      rowH: wall.bandH / rows,
      perBrick,
      perCol: rows * (perBrick + 1),
      colOn: new Uint8Array(cols),
      byRow: Array.from({ length: rows }, () => [])
    };
    return wall.masonry;
  }

  /** Lays one column of the wall in brick and takes the facade there away. */
  _raise(item, wall, st, L, c) {
    st.colOn[c] = 1;
    for (let fr = 0; fr < wall.rows; fr++) {
      const n = fr * wall.cols + c;
      wall.bricked = wall.bricked || new Set();
      if (wall.bricked.has(n)) continue;
      wall.bricked.add(n);
      this.hideCell?.(wall, n, item);
    }

    const geo = L.mesh.geometry;
    const varA = geo.attributes.aVar;
    const uvA = geo.attributes.aUvRect;
    const colA = geo.attributes.aCol;
    const tintA = geo.attributes.aTint;
    const tint = linear(wall.tint);
    const len = st.cw / st.perBrick;
    const left = c * st.cw;
    for (let r = 0; r < st.rows; r++) {
      const row = st.byRow[r];
      const add = (a, l) => {
        const b = { u: a + l / 2, len: l, alive: true, idx: -1, luck: luckAt(item, wall.face, r, a + l / 2) };
        b.idx = this._alloc(L);
        varA.array[b.idx * 2] = Math.random();
        // as shaded as the wall was at this height
        varA.array[b.idx * 2 + 1] = 0.42 + 0.24 * ((r + 0.5) / st.rows);
        // the patch of facade this brick stands in for
        const texW = wall.texW ?? 13.6;
        const texH = wall.texH ?? 12;
        const u0 = (wall.u0 ?? 0) + a / texW;
        const v0 = (wall.v0 ?? 0) + (r * st.rowH) / texH;
        const du = l / texW;
        const dv = st.rowH / texH;
        uvA.array.set([u0, v0, du, dv], b.idx * 4);
        tintA.array.set([tint[0] / 255, tint[1] / 255, tint[2] / 255, wall.seed], b.idx * 4);
        // and the colour it is, all the way through
        b.colour = sampleFacade(L.px, u0, v0, du, dv, wall.tint);
        this._c.setHex(b.colour);
        colA.array.set([this._c.r, this._c.g, this._c.b], b.idx * 3);
        this._place(item, wall, st, L, b, r);
        row.push(b);
      };
      if (r % 2 === 0) {
        for (let i = 0; i < st.perBrick; i++) add(left + i * len, len);
      } else {
        // running bond: every other course starts on a half brick
        add(left, len / 2);
        for (let i = 0; i < st.perBrick - 1; i++) add(left + len / 2 + i * len, len);
        add(left + st.cw - len / 2, len / 2);
      }
      row.sort((a, b) => a.u - b.u);
    }
    L.mesh.instanceMatrix.needsUpdate = true;
    varA.needsUpdate = true;
    uvA.needsUpdate = true;
    colA.needsUpdate = true;
    tintA.needsUpdate = true;
  }

  /** True where course `r` has something solid at `u`. */
  _solid(st, r, u) {
    if (r < 0) return true;                          // the ground
    if (u < 0.02 || u > st.span - 0.02) return true; // the building's corner
    const c = Math.floor(u / st.cw);
    if (!st.colOn[c]) return true;                   // wall still whole there
    for (const b of st.byRow[r]) {
      if (Math.abs(b.u - u) <= b.len / 2) return b.alive;
    }
    return false;
  }

  /** Where a point on the wall is in the world. */
  _world(item, wall, u, y, inward, out) {
    const hw = wall.hw;
    const hd = wall.hd;
    let lx;
    let lz;
    if (wall.face === 0) { lx = -hw + u; lz = hd - inward; }
    else if (wall.face === 1) { lx = hw - u; lz = -hd + inward; }
    else if (wall.face === 2) { lx = hw - inward; lz = hd - u; }
    else { lx = -hw + inward; lz = -hd + u; }
    const yaw = item.rot ?? 0;
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    return out.set(
      item.x + lx * cs + lz * sn,
      item.y + (wall.baseY ?? 0) + y,
      item.z - lx * sn + lz * cs
    );
  }

  /**
   * The yaw that turns a brick's +Z (its skin) outwards and its +X along the
   * way the facade texture runs on this face.
   */
  _yaw(item, wall) {
    return (item.rot ?? 0) + [0, Math.PI, Math.PI / 2, -Math.PI / 2][wall.face];
  }

  _place(item, wall, st, L, b, r) {
    const y = (r + 0.5) * st.rowH;
    // flush with the facade, pushed out where it was shaken
    this._world(item, wall, b.u, y, THICK / 2 - 0.004 - (b.shove || 0), this._p);
    this._e.set((b.luck - 0.5) * (b.shove || 0) * 1.5, this._yaw(item, wall) + (b.twist || 0), 0);
    this._q.setFromEuler(this._e);
    // whole bricks overlap by a hair: the skin must read as one unbroken wall
    // until it breaks, with no hairline of the room behind showing through
    this._s.set(Math.max(0.02, b.len + 0.003), st.rowH + 0.003, THICK);
    this._m.compose(this._p, this._q, this._s);
    L.mesh.setMatrixAt(b.idx, this._m);
  }

  _alloc(L) {
    this.total++;
    if (L.free.length) return L.free.pop();
    const i = L.used++;
    L.mesh.count = L.used;
    return i;
  }

  _release(L, b) {
    if (b.idx < 0) return;
    L.mesh.setMatrixAt(b.idx, this._zero);
    L.free.push(b.idx);
    b.idx = -1;
    this.total--;
  }

  /** Hands the loose bricks to the rubble pool. */
  _throw(item, wall, st, L, falling, blow) {
    const rubble = this.rubble;
    if (!rubble) return;
    const speed = blow?.speed ?? 8;
    const vx = blow?.vx ?? 0;
    const vz = blow?.vz ?? 0;
    const vl = Math.hypot(vx, vz) || 1;
    const fx = vx / vl;
    const fz = vz / vl;

    // a hole bigger than the pool sends a sample of it: the rest is dust
    let list = falling;
    const budget = Math.floor(rubble.max * 0.9);
    if (list.length > budget) {
      list = list.slice();
      for (let i = list.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        [list[i], list[j]] = [list[j], list[i]];
      }
      list.length = budget;
    }

    const yaw = this._yaw(item, wall);
    for (const f of list) {
      const b = f.b;
      this._world(item, wall, b.u, f.y, THICK / 2, this._p);
      // straight in front of the bumper they leave at most of the car's
      // speed; off to the side, or dropping out of the wall above, barely
      const push = f.hit > 0 ? speed * (0.25 + 0.6 * f.hit) * (0.6 + Math.random() * 0.5) : 0;
      // What the car threw stays a few seconds and then slowly dissolves;
      // of what dropped out of the wall above, some is gone before it lands
      // and the rest is left lying as a heap.
      let fadeAt;
      let fadeFor;
      if (f.hit > 0) {
        fadeAt = 2.5 + Math.random() * 3.5;
        fadeFor = 2.2 + Math.random() * 1.6;
      } else if (Math.random() < 0.45) {
        fadeAt = 0.1 + Math.random() * 0.45;
        fadeFor = 0.5 + Math.random() * 0.6;
      }
      rubble.spawn({
        x: this._p.x, y: this._p.y, z: this._p.z,
        hx: b.len / 2, hy: st.rowH / 2, hz: THICK / 2,
        yaw,
        // falls the colour of the part of the building it came out of
        colour: b.colour ?? wall.tint,
        mass: 4.2 * (b.len / BRICK),
        fadeAt,
        fadeFor,
        restitution: 0.12,
        friction: 0.82,
        vx: fx * push + (Math.random() - 0.5) * (0.6 + f.hit * 3),
        vy: f.hit > 0 ? 0.4 + Math.random() * 2.6 * f.hit : -0.2,
        vz: fz * push + (Math.random() - 0.5) * (0.6 + f.hit * 3),
        sx: (Math.random() - 0.5) * (1.5 + f.hit * 12),
        sy: (Math.random() - 0.5) * (1 + f.hit * 8),
        sz: (Math.random() - 0.5) * (1.5 + f.hit * 12)
      });
    }
  }
}
