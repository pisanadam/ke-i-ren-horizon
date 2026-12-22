import * as THREE from 'three';
import { clamp, lerp, smoothstep, makeRng } from '../util/math.js';
import { QUALITY } from '../quality.js';

/**
 * How far haze eats into the view.
 *
 * Three's own fog is a smoothstep: nothing, then everything. Air does not
 * work like that — it thickens gently from the first metre and never quite
 * closes — so the shared shader chunk is swapped for one that behaves. It
 * has to happen before the first material compiles, hence at import.
 */
THREE.ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
  float fogT = max(0.0, (vFogDepth - fogNear) / (fogFar - fogNear));
  float fogFactor = 1.0 - exp(-2.2 * fogT * sqrt(fogT));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif
`;

const hex = (h) => new THREE.Color(h);
/**
 * The light through a day, keyed on how high the sun stands. Between two rows
 * everything is blended, so dawn and dusk are the same table read backwards.
 */
const LIGHT = [
  // sun°   zenith            middle            horizon           glow by the sun   sunlight          power  sky fill           ground bounce      fill
  [-16, hex(0x03060f), hex(0x070d1c), hex(0x0f1830), hex(0x000000), hex(0x8fa8e0), 0.10, hex(0x5a6ea6), hex(0x1c1a1a), 0.5],
  [-7, hex(0x0b1836), hex(0x1b2b56), hex(0x4a4566), hex(0x5a2c30), hex(0x8fa8e0), 0.10, hex(0x6a7cb0), hex(0x242020), 0.55],
  [-1, hex(0x1d3566), hex(0x54608e), hex(0xc87f5c), hex(0xff6a2c), hex(0xff8a4a), 0.30, hex(0x8a92c0), hex(0x40302a), 0.62],
  [6, hex(0x2a5596), hex(0x7f9cc2), hex(0xefb27a), hex(0xff9a48), hex(0xffa35c), 2.10, hex(0xb4bccc), hex(0x7a6048), 0.72],
  [17, hex(0x235fae), hex(0x6ba2d8), hex(0xe4d2b6), hex(0xffc27a), hex(0xffd09a), 3.10, hex(0xc2cbd6), hex(0x8a745a), 0.78],
  [34, hex(0x1b57ad), hex(0x4f92d6), hex(0xbcd4e6), hex(0xffe2b4), hex(0xffeccd), 3.50, hex(0xc8d4e0), hex(0x928268), 0.82],
  [62, hex(0x164ea2), hex(0x4488d2), hex(0xaccbe4), hex(0xfff0d2), hex(0xfff4e2), 3.60, hex(0xccd8e4), hex(0x96886e), 0.84]
];

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = (modelMatrix * vec4(position, 0.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w;
}`;

const SKY_FRAG = /* glsl */`
varying vec3 vDir;
uniform vec3 uZenith, uMid, uHorizon, uGlow, uSunDir, uSunCol;
uniform float uCover, uTime, uNight, uGrey, showSunDisc;

float h21(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
const mat2 R = mat2(0.8, 0.6, -0.6, 0.8);
float fbm(vec2 p) {
  float s = vn(p) * 0.5; p = R * p * 2.03;
  s += vn(p) * 0.25; p = R * p * 2.01;
  s += vn(p) * 0.125; p = R * p * 2.02;
  return s + vn(p) * 0.0625;
}
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.2, h));
  col = mix(col, uZenith, smoothstep(0.1, 0.78, h));

  float c = max(dot(d, uSunDir), 0.0);
  float low = 1.0 - smoothstep(0.0, 0.55, h);
  col += uGlow * (pow(c, 5.0) * 0.28 * low + pow(c, 42.0) * 0.42 + pow(c, 420.0) * 0.9);

  if (d.y > 0.015) {
    // fair-weather cumulus on a plane, lit from where the sun is
    vec2 uv = d.xz / (d.y + 0.14) * 1.15 + uTime * vec2(0.0035, 0.0018);
    float n = fbm(uv);
    float edge = 0.62 - uCover * 0.34;
    float m = smoothstep(edge, edge + 0.2, n);
    if (m > 0.002) {
      float toSun = fbm(uv + uSunDir.xz * 0.16);
      float lit = clamp(0.62 + (n - toSun) * 2.6, 0.0, 1.0);
      vec3 shade = mix(uMid, uHorizon, 0.55) * 0.72;
      vec3 bright = uSunCol * 0.95 + uHorizon * 0.22;
      vec3 cc = mix(shade, bright, lit) + uGlow * pow(c, 9.0) * 0.6;
      cc = mix(cc, uMid * 1.25, uNight);
      col = mix(col, cc, m * smoothstep(0.015, 0.17, d.y) * 0.92);
    }
    // a few streaks of ice much higher up
    float ci = fbm(d.xz / (d.y + 0.35) * vec2(1.1, 3.6) + 7.0);
    col = mix(col, uSunCol * 0.7 + uMid * 0.4, smoothstep(0.52, 0.86, ci) * 0.3 * smoothstep(0.08, 0.4, d.y) * (1.0 - uNight));
  }
  // what the sky lends to walls and tarmac: the same light, less of the blue
  col = mix(col, vec3(dot(col, vec3(0.3, 0.5, 0.2))) * vec3(1.06, 1.0, 0.95), uGrey);
  col += uSunCol * smoothstep(0.99982, 0.99993, c) * 26.0 * showSunDisc;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * Sky dome, sun, moon-lit night and everything that has to change colour as
 * the clock runs: haze, skylight, window lights and street lamps.
 */
export class SkyEnv {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    // Late afternoon: the light a city built of plaster and tile looks best in.
    this.hour = 16.6;
    this.timeScale = 26;      // an hour of daylight is a little over two minutes
    this.autoAdvance = true;
    this.cover = 0.42;

    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.ShaderMaterial({
      name: 'sky',
      uniforms: {
        uZenith: { value: hex(0) }, uMid: { value: hex(0) }, uHorizon: { value: hex(0) },
        uGlow: { value: hex(0) }, uSunCol: { value: hex(0) }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uCover: { value: this.cover }, uTime: { value: 0 }, uNight: { value: 0 }, uGrey: { value: 0 }, showSunDisc: { value: 1 }
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    }));
    this.sky.scale.setScalar(8000);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(QUALITY.shadowMap, QUALITY.shadowMap);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = QUALITY.shadowFar + 200;
    this.sun.shadow.bias = -0.00035;
    // A large normal bias hides acne but peels the shadow away from whatever
    // casts it. With the map snapped to its own texel grid (see `update`) the
    // acne is stable, so the bias can come down and cars keep their contact
    // shadow instead of hovering.
    this.sun.shadow.normalBias = 0.16;
    const cam = this.sun.shadow.camera;
    const ext = QUALITY.shadowExtent;
    this.shadowExtent = ext;
    cam.left = -ext; cam.right = ext; cam.top = ext; cam.bottom = -ext;
    cam.updateProjectionMatrix();

    this._lightAxes = {
      dir: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
      snap: new THREE.Vector3()
    };
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
    scene.add(this.hemi);

    scene.fog = new THREE.Fog(0xbfd0e0, 60, 3600);

    this._buildStars();

    this.sunPos = new THREE.Vector3();
    this.fogScale = 1;
    this.dayFactor = 1;
    this.nightFactor = 0;
    this._row = LIGHT[0].map((v) => (v.isColor ? v.clone() : v));
    this._moon = new THREE.Vector3();
  }

  _buildStars() {
    const rng = makeRng(24680);
    const N = 900;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      // upper hemisphere only
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(clamp(rng() * 0.98 + 0.02, 0, 1));
      const r = 6000;
      pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      pos[i * 3 + 1] = Math.cos(phi) * r * 0.9 + 400;
      pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xfff6e0, size: 18, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, fog: false
    }));
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);

    this.moon = new THREE.Mesh(
      new THREE.SphereGeometry(110, 20, 16),
      new THREE.MeshBasicMaterial({ color: 0xf2f0e4, fog: false, transparent: true, opacity: 0 })
    );
    this.moon.frustumCulled = false;
    this.scene.add(this.moon);
  }

  setHour(h) {
    this.hour = ((h % 24) + 24) % 24;
  }

  advance(hours) {
    this.setHour(this.hour + hours);
  }

  get clockText() {
    const h = Math.floor(this.hour);
    const m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  /** 0 off, 1 low, 2 high — driven by the settings screen. */
  setShadowQuality(level) {
    this.shadowLevel = level;
    this.sun.castShadow = level > 0;
    const size = level >= 2 ? QUALITY.shadowMap : Math.max(512, QUALITY.shadowMap / 2);
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  /** The row of the light table for this height of sun. */
  _light(elev) {
    let i = 1;
    while (i < LIGHT.length - 1 && LIGHT[i][0] < elev) i++;
    const a = LIGHT[i - 1];
    const b = LIGHT[i];
    const t = clamp((elev - a[0]) / (b[0] - a[0]), 0, 1);
    const r = this._row;
    for (let k = 1; k < r.length; k++) {
      if (r[k].isColor) r[k].copy(a[k]).lerp(b[k], t);
      else r[k] = lerp(a[k], b[k], t);
    }
    return r;
  }

  update(dt, focus) {
    const h0 = this.hour;
    // nights are pretty and hard to see in; they pass twice as fast
    const rate = h0 > 20.5 || h0 < 4.5 ? this.timeScale * 2.2 : this.timeScale;
    if (this.autoAdvance) this.setHour(h0 + (dt * rate) / 3600);

    const h = this.hour;
    const elevDeg = 62 * Math.sin(((h - 6) / 12) * Math.PI);
    const azimDeg = 190 + (h - 12) * 14;
    const phi = THREE.MathUtils.degToRad(90 - elevDeg);
    const theta = THREE.MathUtils.degToRad(azimDeg);
    this.sunPos.setFromSphericalCoords(1, phi, theta);

    const day = smoothstep(-6, 8, elevDeg);
    this.dayFactor = day;
    this.nightFactor = 1 - day;
    this.elevation = elevDeg;
    const [, zenith, mid, horizon, glow, sunCol, power, fill, bounce, fillPower] = this._light(elevDeg);

    // ---- sky -------------------------------------------------------------
    const u = this.sky.material.uniforms;
    u.uZenith.value.copy(zenith);
    u.uMid.value.copy(mid);
    u.uHorizon.value.copy(horizon);
    u.uGlow.value.copy(glow);
    u.uSunCol.value.copy(sunCol);
    u.uSunDir.value.copy(this.sunPos);
    u.uNight.value = 1 - smoothstep(-8, 1, elevDeg);
    u.uCover.value = this.cover;
    u.uTime.value += dt;
    this.sky.position.set(focus.x, 0, focus.z);

    // ---- sun ------------------------------------------------------------
    // After dark the same light becomes the moon: opposite the sun, blue, dim.
    const moonlit = elevDeg < -3;
    const dir = moonlit ? this._moon.set(-this.sunPos.x, Math.max(0.5, -this.sunPos.y), -this.sunPos.z).normalize()
      : this.sunPos;
    // The shadow map follows the car, and if it slid smoothly every edge in
    // the world would crawl and sparkle as the texel grid drifted under it.
    // Quantising the centre to whole shadow texels — measured along the
    // light's own axes — pins the grid in place, so shadows stay still.
    const a = this._lightAxes;
    a.dir.copy(dir).normalize();
    a.up.set(0, 1, 0);
    if (Math.abs(a.dir.y) > 0.98) a.up.set(0, 0, 1);
    a.right.crossVectors(a.up, a.dir).normalize();
    a.up.crossVectors(a.dir, a.right).normalize();

    const texel = (this.shadowExtent * 2) / this.sun.shadow.mapSize.x;
    const fx = focus.x;
    const fy = focus.y;
    const fz = focus.z;
    const along = fx * a.dir.x + fy * a.dir.y + fz * a.dir.z;
    const across = Math.round((fx * a.right.x + fy * a.right.y + fz * a.right.z) / texel) * texel;
    const upward = Math.round((fx * a.up.x + fy * a.up.y + fz * a.up.z) / texel) * texel;
    a.snap
      .copy(a.dir).multiplyScalar(along)
      .addScaledVector(a.right, across)
      .addScaledVector(a.up, upward);

    const sunDist = 400;
    this.sun.position.copy(a.snap).addScaledVector(a.dir, sunDist);
    this.sun.target.position.copy(a.snap);
    this.sun.target.updateMatrixWorld();
    // the hand-over from sun to moon happens while neither gives any light
    const hand = Math.min(1, Math.abs(elevDeg + 3) / 3);
    this.sun.intensity = (moonlit ? 0.62 : power) * hand;
    this.sun.color.copy(sunCol);
    this.sun.castShadow = (this.shadowLevel ?? 2) > 0 && elevDeg > 1.5;

    // ---- skylight ---------------------------------------------------------
    // The hemisphere light is a stand-in for the sky. Once a real environment
    // map is doing that job it has to give way, or the scene is lit twice.
    const ibl = this.scene.environment ? clamp(this.scene.environmentIntensity ?? 0, 0, 1) : 0;
    this.hemi.intensity = fillPower * 1.9 * (1 - 0.62 * ibl) * lerp(1.8, 1, day);
    this.hemi.color.copy(fill);
    this.hemi.groundColor.copy(bounce);

    // ---- haze ------------------------------------------------------------
    // The horizon's own colour, so the far hills melt into the sky they stand
    // against instead of into a grey of their own.
    const fog = this.scene.fog;
    fog.color.copy(horizon).lerp(mid, 0.28);
    fog.near = lerp(20, 90, day) * this.fogScale;
    fog.far = lerp(2300, 4600, day) * QUALITY.fogFarScale * this.fogScale;
    this.renderer.setClearColor(fog.color, 1);

    // ---- night sky -------------------------------------------------------
    const starOpacity = 1 - smoothstep(-9, -2, elevDeg);
    this.stars.material.opacity = starOpacity * 0.9;
    this.stars.visible = starOpacity > 0.01;
    this.stars.position.set(focus.x, 0, focus.z);
    this.moon.visible = this.stars.visible;
    this.moon.material.opacity = starOpacity;
    this.moon.position.set(focus.x, 0, focus.z).addScaledVector(this._moon, 5200);
  }

  /** 0 during the day, 1 at night — drives window and street lighting. */
  get lightsOn() {
    return clamp(1 - smoothstep(-2, 9, 62 * Math.sin(((this.hour - 6) / 12) * Math.PI)), 0, 1);
  }
}
