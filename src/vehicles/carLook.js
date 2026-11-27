import * as THREE from 'three';

/**
 * The finishing layer of the player's car: what separates a well-shaped mesh
 * from something that reads as a real, photographed car.
 *
 *   * metallic flake under the clear lacquer, so the paint sparkles where the
 *     sun hits it while the reflection on top stays glassy;
 *   * a rubber tyre with a tread pattern and lettering on the sidewall;
 *   * a soft contact shadow, which is what actually puts the car *on* the
 *     road instead of hovering a centimetre above it;
 *   * a halo around each lamp, standing in for the bloom of a camera lens.
 *
 * Everything is generated here at runtime, like the rest of the game.
 */

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// ------------------------------------------------------------ metallic flake

/**
 * Real metallic paint is a basecoat full of tiny aluminium flakes, each
 * tilted a little differently, under a smooth clear lacquer. Each flake
 * catches the light on its own, so the highlight breaks into sparkle — but
 * the lacquer on top reflects the sky as a perfect mirror.
 *
 * MeshPhysicalMaterial already keeps two normals: `normal` for the basecoat
 * and `clearcoatNormal` for the lacquer. Jittering only the first, per flake,
 * gives exactly that. The flakes are cells of a grid in the car's own space,
 * so they stay stuck to the panel as it moves, and they fade out once a flake
 * gets smaller than a pixel — otherwise distant cars would fizz.
 */
export function addPaintFlakes(mat, strength = 0.25, scale = 260) {
  const uniform = { value: strength };
  mat.userData.flake = uniform;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFlake = uniform;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFlakePos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlakePos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vFlakePos;
uniform float uFlake;
vec3 flakeHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 fp = vFlakePos * ${scale.toFixed(1)};
  vec3 cell = floor(fp);
  vec3 h = flakeHash(cell) * 2.0 - 1.0;
  // only some cells hold a flake that faces anywhere interesting
  float keep = step(0.45, flakeHash(cell + 17.0).x);
  float px = length(fwidth(fp));
  float vis = 1.0 - smoothstep(0.5, 2.2, px);
  normal = normalize(normal + mat3(viewMatrix) * h * uFlake * vis * keep);
}`);
  };
  mat.customProgramCacheKey = () => `flake-${scale}`;
  return mat;
}

// ---------------------------------------------------------------------- tyre

let tyreTex = null;

/**
 * Tread and sidewall in one strip. Its width runs once around the tyre and
 * its height follows the lathe profile from the inner bead (bottom) to the
 * outer bead (top), so the middle of the image is the tread and the top
 * twelfth is the visible sidewall.
 */
export function tyreTextures() {
  if (tyreTex) return tyreTex;
  const W = 2048;
  const H = 512;
  const col = canvas(W, H);
  const bmp = canvas(W, H);
  const c = col.getContext('2d');
  const b = bmp.getContext('2d');

  c.fillStyle = '#1d1e21';
  c.fillRect(0, 0, W, H);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, W, H);

  // canvas row → lathe v (the texture is flipped: row 0 is v = 1)
  const row = (v) => (1 - v) * H;

  // the outer and inner walls are a touch lighter and dustier than the tread
  for (const [v0, v1] of [[0.905, 1], [0, 0.095]]) {
    const g = c.createLinearGradient(0, row(v1), 0, row(v0));
    g.addColorStop(0, '#26272a');
    g.addColorStop(1, '#2c2d30');
    c.fillStyle = g;
    c.fillRect(0, row(v1), W, row(v0) - row(v1));
  }

  // --- tread: four circumferential grooves and angled blocks between them
  const t0 = row(0.63);
  const t1 = row(0.37);
  const tH = t1 - t0;
  c.fillStyle = '#18191b';
  c.fillRect(0, t0, W, tH);
  b.fillStyle = '#9a9a9a';
  b.fillRect(0, t0, W, tH);
  const grooves = [0.2, 0.4, 0.6, 0.8];
  for (const f of grooves) {
    const y = t0 + tH * f;
    c.fillStyle = '#0b0b0c';
    c.fillRect(0, y - 5, W, 10);
    b.fillStyle = '#1a1a1a';
    b.fillRect(0, y - 5, W, 10);
  }
  // lateral sipes, angled the way a directional tread is
  const blocks = 96;
  for (let i = 0; i < blocks; i++) {
    const x = (i / blocks) * W;
    for (let lane = 0; lane < 5; lane++) {
      const ya = t0 + tH * (lane / 5) + 6;
      const yb = t0 + tH * ((lane + 1) / 5) - 6;
      const lean = (lane < 2.5 ? 1 : -1) * 9;
      c.strokeStyle = '#0d0d0e';
      b.strokeStyle = '#303030';
      c.lineWidth = b.lineWidth = 4;
      for (const ctx of [c, b]) {
        ctx.beginPath();
        ctx.moveTo(x, ya);
        ctx.lineTo(x + lean, yb);
        ctx.stroke();
      }
    }
  }

  // --- sidewall lettering, raised rubber, worn to grey
  const wallTop = row(1);
  const wallBot = row(0.905);
  const wallMid = (wallTop + wallBot) / 2;
  const wallH = wallBot - wallTop;
  const label = ['ANKARA  PERFORMANCE', '245/35 ZR19  93Y', 'ANKARA  PERFORMANCE', 'RADIAL TUBELESS  M+S'];
  c.font = `bold ${Math.round(wallH * 0.62)}px "Arial Black", Arial, sans-serif`;
  b.font = c.font;
  c.textAlign = b.textAlign = 'center';
  c.textBaseline = b.textBaseline = 'middle';
  for (let i = 0; i < label.length; i++) {
    const x = ((i + 0.5) / label.length) * W;
    // The letters face outward: the top of each letter points away from the
    // rim, which in this image is downward — so they are drawn upside down.
    for (const [ctx, fill] of [[c, '#77797d'], [b, '#e0e0e0']]) {
      ctx.save();
      ctx.translate(x, wallMid);
      ctx.rotate(Math.PI);
      ctx.fillStyle = fill;
      ctx.fillText(label[i], 0, 0);
      ctx.restore();
    }
  }
  // a fine ring moulded just inside the bead
  c.fillStyle = '#34363a';
  c.fillRect(0, wallTop + wallH * 0.06, W, 2);

  const mk = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  tyreTex = { map: mk(col, true), bump: mk(bmp, false) };
  return tyreTex;
}

export function tyreMaterial() {
  const { map, bump } = tyreTextures();
  return new THREE.MeshStandardMaterial({
    map, bumpMap: bump, bumpScale: 2.2,
    roughness: 0.9, metalness: 0, envMapIntensity: 1.2
  });
}

// ------------------------------------------------------------ contact shadow

/**
 * The dark band where a car meets the road. A shadow map cannot draw it —
 * its texels are tens of centimetres across and the sun is rarely overhead —
 * yet it is the single cue that tells the eye the car has weight. A blurred
 * rounded rectangle under the floor, with a darker patch under each tyre.
 */
export function contactShadow(spec, track, axleF, axleR) {
  const planeW = spec.width * 1.42;
  const planeL = spec.length * 1.22;
  const S = 64;
  const T = 128;
  const cv = canvas(S, T);
  const g = cv.getContext('2d');
  const img = g.createImageData(S, T);
  const smooth = (a, bb, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (bb - a)));
    return t * t * (3 - 2 * t);
  };
  const halfW = spec.width / planeW;      // body half-width, as a fraction of the plane's half-width
  const halfL = spec.length / planeL;
  const wheels = [];
  for (const z of [axleF, axleR]) {
    for (const x of [-track, track]) wheels.push([x / (planeW / 2), z / (planeL / 2)]);
  }
  for (let j = 0; j < T; j++) {
    for (let i = 0; i < S; i++) {
      const x = ((i + 0.5) / S) * 2 - 1;
      const y = ((j + 0.5) / T) * 2 - 1;
      const dx = Math.abs(x) / halfW;
      const dy = Math.abs(y) / halfL;
      const d = Math.pow(Math.pow(dx, 4) + Math.pow(dy, 4), 0.25);
      let a = 0.62 * (1 - smooth(0.45, 1.12, d));
      for (const [wx, wy] of wheels) {
        const e = Math.hypot((x - wx) * 6.5, (y + wy) * 4.2);
        a = Math.max(a, 0.92 * (1 - smooth(0.15, 1, e)));
      }
      const o = (j * S + i) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = 0;
      img.data[o + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.PlaneGeometry(planeW, planeL);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthWrite: false, color: 0x000000,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.025;
  mesh.renderOrder = 1;
  mesh.name = 'contact-shadow';
  mesh.frustumCulled = false;
  return mesh;
}

// --------------------------------------------------------------- lamp glow

let haloTex = null;
function haloTexture() {
  if (haloTex) return haloTex;
  const S = 128;
  const cv = canvas(S, S);
  const g = cv.getContext('2d');
  const r = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.08, 'rgba(255,255,255,0.85)');
  r.addColorStop(0.25, 'rgba(255,255,255,0.28)');
  r.addColorStop(0.55, 'rgba(255,255,255,0.06)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, S, S);
  haloTex = new THREE.CanvasTexture(cv);
  haloTex.colorSpace = THREE.SRGBColorSpace;
  return haloTex;
}

/**
 * A soft halo in front of a lamp. Additive, depth-tested — so the body hides
 * it from behind — and scaled by how hard the lamp is burning.
 */
export function lampHalo(colour, size) {
  const mat = new THREE.SpriteMaterial({
    map: haloTexture(), color: colour, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  });
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(size);
  s.userData.size = size;
  s.visible = false;
  return s;
}
