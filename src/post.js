import * as THREE from 'three';

/**
 * The last thing that happens to a frame.
 *
 * The world is drawn into a half-float buffer, so a headlight can be brighter
 * than white. What is brighter than white is blurred down a short chain of
 * shrinking buffers and laid back over the picture, the sun throws its rays
 * out of the same buffer, and one last pass does everything else at once:
 * the rush at the edges of the frame at speed, exposure, the film curve, the
 * colour grade, the vignette. One pass because on a phone every pass costs.
 *
 * Level 0 draws straight to the screen the way three.js does it. Level 1 has
 * no rush and no rays. Level 2 has everything.
 */

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT = /* glsl */`
varying vec2 vUv;
uniform sampler2D tMap; uniform vec2 uTexel; uniform float uKnee;
vec3 tap(vec2 o) {
  vec3 c = min(texture2D(tMap, vUv + o * uTexel).rgb, vec3(24.0));
  float l = max(c.r, max(c.g, c.b));
  float k = max(0.0, l - uKnee);
  return c * (k / max(l, 1e-4)) / (1.0 + k * 0.12);
}
void main() {
  gl_FragColor = vec4((tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.25, 1.0);
}`;

const DOWN = /* glsl */`
varying vec2 vUv;
uniform sampler2D tMap; uniform vec2 uTexel;
void main() {
  vec3 s = texture2D(tMap, vUv).rgb * 4.0;
  s += texture2D(tMap, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  s += texture2D(tMap, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(s * 0.125, 1.0);
}`;

const UP = /* glsl */`
varying vec2 vUv;
uniform sampler2D tMap; uniform vec2 uTexel; uniform float uGain;
void main() {
  vec3 s = texture2D(tMap, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, 0.0)).rgb;
  s += texture2D(tMap, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(0.0, 1.0)).rgb;
  s += (texture2D(tMap, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tMap, vUv + uTexel * vec2(0.5, -0.5)).rgb
    + texture2D(tMap, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tMap, vUv + uTexel * vec2(0.5, 0.5)).rgb) * 2.0;
  gl_FragColor = vec4(s / 12.0 * uGain, 1.0);
}`;

const RAYS = /* glsl */`
varying vec2 vUv;
uniform sampler2D tMap; uniform vec2 uSun; uniform vec2 uStep;
// Twice over the picture: long strides towards the sun, then short ones that
// fill the gaps between them. No dice thrown, so nothing to see but light.
void main() {
  vec2 d = (uSun - vUv) * uStep.x;
  vec2 p = vUv;
  vec3 s = vec3(0.0);
  float w = 1.0, t = 0.0;
  for (int i = 0; i < 12; i++) { s += texture2D(tMap, clamp(p, 0.002, 0.998)).rgb * w; t += w; w *= uStep.y; p += d; }
  gl_FragColor = vec4(s / t, 1.0);
}`;

const FINAL = /* glsl */`
varying vec2 vUv;
uniform sampler2D tScene, tBloom, tRays;
uniform vec3 uTint, uFlash;
uniform vec2 uRes, uCentre;
uniform float uBloom, uRays, uRush, uExposure, uNight, uTime, uFade;

vec3 filmic(vec3 c) {
  // the ACES fit three.js uses, so nothing changes hue between levels
  const mat3 A = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  c = A * (c / 0.6);
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(B * c, 0.0, 1.0);
}
void main() {
  vec3 c;
#ifdef RUSH
  vec2 away = vUv - uCentre;
  float edge = smoothstep(0.24, 0.78, length(away * vec2(1.0, 0.86)));
  // the car sits low in the middle and stays sharp
  float body = smoothstep(0.0, 1.0, length((vUv - vec2(0.5, 0.3)) * vec2(3.2, 2.7)));
  float amount = uRush * edge * body;
  if (amount > 0.002) {
    vec2 st = away * amount * -0.032;
    float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    vec2 p = vUv + st * j;
    c = vec3(0.0);
    for (int i = 0; i < 6; i++) { c += min(texture2D(tScene, p).rgb, vec3(24.0)); p += st; }
    c /= 6.0;
  } else c = min(texture2D(tScene, vUv).rgb, vec3(24.0));
#else
  c = min(texture2D(tScene, vUv).rgb, vec3(24.0));
#endif
  c += texture2D(tBloom, vUv).rgb * uBloom;
#ifdef RUSH
  c += texture2D(tRays, vUv).rgb * uRays * uTint;
#endif
  c = filmic(c * uExposure);

  // the grade: a little more contrast, warm where it is bright, cool where not
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.14 - uNight * 0.06);
  c = pow(c, vec3(1.0 / 2.2));
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.24);
  l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c += mix(vec3(-0.004, 0.002, 0.008), vec3(0.020, 0.007, -0.016), smoothstep(0.12, 0.82, l)) * (1.0 - uNight * 0.6);

  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * (0.5 + uRush * 0.35);
  c = mix(c, uFlash, uFade);
  c += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}`;

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.level = 2;
    this.samples = 0;
    this.exposure = 1;
    this.rush = 0;
    this.w = 0;
    this.h = 0;
    this.flash = 0;

    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(tri);
    this.quad.frustumCulled = false;

    const mat = (frag, uniforms, defines) => new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: frag, uniforms, defines: defines || {}, depthTest: false, depthWrite: false, toneMapped: false
    });
    const v = (value) => ({ value });
    this.mBright = mat(BRIGHT, { tMap: v(null), uTexel: v(new THREE.Vector2()), uKnee: v(1) });
    this.mDown = mat(DOWN, { tMap: v(null), uTexel: v(new THREE.Vector2()) });
    this.mUp = mat(UP, { tMap: v(null), uTexel: v(new THREE.Vector2()), uGain: v(1) });
    this.mUp.blending = THREE.CustomBlending;
    this.mUp.blendSrc = THREE.OneFactor;
    this.mUp.blendDst = THREE.OneFactor;
    this.mRays = mat(RAYS, { tMap: v(null), uSun: v(new THREE.Vector2()), uStep: v(new THREE.Vector2()) });
    this.mFinal = mat(FINAL, {
      tScene: v(null), tBloom: v(null), tRays: v(null),
      uTint: v(new THREE.Color()), uFlash: v(new THREE.Color(1, 1, 1)),
      uRes: v(new THREE.Vector2()), uCentre: v(new THREE.Vector2(0.5, 0.56)),
      uBloom: v(0.5), uRays: v(0), uRush: v(0), uExposure: v(1), uNight: v(0), uTime: v(0), uFade: v(0)
    }, { RUSH: 1 });
    this._v = new THREE.Vector3();
    this._size = new THREE.Vector2();
  }

  /** @param {number} level 0 none, 1 light, 2 everything */
  setLevel(level) {
    if (this.level === level) return;
    this.level = level;
    if (level) {
      if (level >= 2) this.mFinal.defines.RUSH = 1; else delete this.mFinal.defines.RUSH;
      this.mFinal.needsUpdate = true;
    } else this._free();
  }

  _free() {
    for (const t of [this.scene, this.rays, this.rays0, ...(this.chain || [])]) t?.dispose();
    this.scene = this.rays = this.rays0 = this.chain = null;
    this.w = 0;
  }

  _resize(w, h) {
    if (this.w === w && this.h === h) return;
    this._free();
    this.w = w;
    this.h = h;
    const make = (tw, th, o = {}) => new THREE.WebGLRenderTarget(Math.max(2, tw | 0), Math.max(2, th | 0), {
      type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, ...o
    });
    this.scene = make(w, h, { depthBuffer: true, samples: this.samples });
    this.chain = [];
    let bw = w / 4;
    let bh = h / 4;
    for (let i = 0; i < 5 && bh > 6; i++) { this.chain.push(make(bw, bh)); bw /= 2; bh /= 2; }
    this.rays = make(w / 4, h / 4);
    this.rays0 = make(w / 8, h / 8);
  }

  _pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.cam);
  }

  /**
   * Draws the frame.
   * @param {{speed:number, sun:THREE.Vector3, sunColour:THREE.Color, day:number, night:number, dt:number}} o
   */
  render(scene, camera, o) {
    const r = this.renderer;
    if (!this.level) {
      r.toneMappingExposure = this.exposure;
      r.render(scene, camera);
      return;
    }
    r.getDrawingBufferSize(this._size);
    this._resize(this._size.x, this._size.y);

    const shadowAuto = r.shadowMap.autoUpdate;
    r.setRenderTarget(this.scene);
    r.render(scene, camera);
    r.shadowMap.autoUpdate = false;
    const auto = r.autoClear;
    r.autoClear = false;

    // ---- what glows
    const c = this.chain;
    this.mBright.uniforms.tMap.value = this.scene.texture;
    this.mBright.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
    this.mBright.uniforms.uKnee.value = 1.05 - o.night * 0.35;
    this._pass(this.mBright, c[0]);
    for (let i = 1; i < c.length; i++) {
      this.mDown.uniforms.tMap.value = c[i - 1].texture;
      this.mDown.uniforms.uTexel.value.set(1 / c[i - 1].width, 1 / c[i - 1].height);
      this._pass(this.mDown, c[i]);
    }

    // ---- shafts from the sun, taken before the glow is spread back up
    const f = this.mFinal.uniforms;
    let rays = 0;
    if (this.level >= 2 && o.day > 0.05) {
      const p = this._v.copy(o.sun).multiplyScalar(5000).add(camera.position).project(camera);
      if (p.z < 1) {
        const off = Math.max(Math.abs(p.x), Math.abs(p.y));
        rays = Math.max(0, 1 - Math.max(0, off - 0.7) / 0.8) * o.day;
      }
      if (rays > 0.01) {
        this.mRays.uniforms.tMap.value = c[Math.min(1, c.length - 1)].texture;
        this.mRays.uniforms.uSun.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
        this.mRays.uniforms.uStep.value.set(1 / 12, 0.92);
        this._pass(this.mRays, this.rays0);
        this.mRays.uniforms.tMap.value = this.rays0.texture;
        this.mRays.uniforms.uStep.value.set(1 / 144, 1);
        this._pass(this.mRays, this.rays);
      }
    }
    for (let i = c.length - 1; i > 0; i--) {
      this.mUp.uniforms.tMap.value = c[i].texture;
      this.mUp.uniforms.uTexel.value.set(1 / c[i].width, 1 / c[i].height);
      this.mUp.uniforms.uGain.value = 0.9;
      this._pass(this.mUp, c[i - 1]);
    }

    // ---- everything else
    this.rush += (Math.min(1, Math.max(0, (o.speed - 14) / 46)) - this.rush) * Math.min(1, o.dt * 4);
    this.flash = Math.max(0, this.flash - o.dt * 2.4);
    f.tScene.value = this.scene.texture;
    f.tBloom.value = c[0].texture;
    f.tRays.value = this.rays.texture;
    f.uRays.value = rays * 0.36;
    f.uTint.value.copy(o.sunColour);
    f.uBloom.value = 0.42 + o.night * 0.3;
    f.uRush.value = this.rush * (this.rushScale ?? 1);
    f.uExposure.value = this.exposure;
    f.uNight.value = o.night;
    f.uTime.value = (f.uTime.value + 0.37) % 61;
    f.uFade.value = this.flash;
    this._pass(this.mFinal, null);

    r.autoClear = auto;
    r.shadowMap.autoUpdate = shadowAuto;
  }
}
