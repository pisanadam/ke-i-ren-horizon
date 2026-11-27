import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/**
 * Bloom: light spilling past the edge of anything brighter than white.
 *
 * A camera lens does this to a headlight, a street lamp at night or the sun
 * glinting off a bonnet, and the eye reads it as "this is bright" in a way a
 * clipped white patch never is. The frame is rendered in half-float first so
 * those values survive past 1, the bright part is blurred and laid back on
 * top, and only then is the picture tone-mapped.
 *
 * Level 0 skips all of it and renders straight to the screen, exactly as
 * before — the low profiles never pay for the extra passes.
 */
/**
 * The frame is stored in half floats, which top out at 65,504 — and the sun
 * disc is drawn at about 760,000. Those pixels come back as infinity, and one
 * infinity in a blur becomes NaN across the whole bloom: the picture goes to
 * white haze. Anything not finite, or absurdly large, is pulled back first.
 */
const SANITIZE = `
vec3 sanitize( vec3 c ) {
  c = max( c, vec3( 0.0 ) );
  if ( !( c.r < 6.0e4 ) ) c.r = 6.0e4;
  if ( !( c.g < 6.0e4 ) ) c.g = 6.0e4;
  if ( !( c.b < 6.0e4 ) ) c.b = 6.0e4;
  return c;
}`;

/** The brightest a pixel may be going into the blur. */
const MAX_BLOOM = 6;

const LEVELS = [
  null,
  // By day a sunlit white wall is already several times brighter than 1, so
  // the threshold sits high and only the sun, its glints and lit lamps get
  // over it. At night everything is dim and the street lamps should glow.
  { strength: 0.25, radius: 0.3, day: 14, night: 1.4 },
  { strength: 0.4, radius: 0.42, day: 12, night: 1.1 }
];

export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.level = 0;
    this.composer = null;
    this._w = 0;
    this._h = 0;
    this._pr = 0;
  }

  _build() {
    const r = this.renderer;
    const size = r.getSize(new THREE.Vector2());
    // keep the multisampling the canvas would have had
    const samples = r.getContext().getContextAttributes()?.antialias ? 4 : 0;
    const target = new THREE.WebGLRenderTarget(size.x * r.getPixelRatio(), size.y * r.getPixelRatio(), {
      type: THREE.HalfFloatType, samples
    });
    this.composer = new EffectComposer(r, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.4, 0.4, 1);
    // The sun disc is drawn at hundreds of thousands; let that into the blur
    // and the whole frame turns to haze. Whatever passes the threshold is
    // capped first, so the sun gets a halo like any other bright light.
    const hp = this.bloom.materialHighPassFilter;
    hp.fragmentShader = hp.fragmentShader.replace(
      'gl_FragColor = mix( outputColor, texel, alpha );',
      `vec4 c = mix( outputColor, texel, alpha );
      c.rgb = sanitize( c.rgb );
      float l = max( luminance( c.rgb ), 1e-4 );
      gl_FragColor = vec4( c.rgb * min( 1.0, ${MAX_BLOOM.toFixed(1)} / l ), c.a );`
    );
    hp.fragmentShader = hp.fragmentShader.replace('void main() {', SANITIZE + '\nvoid main() {');
    hp.needsUpdate = true;
    this.bloom.highPassUniforms.smoothWidth.value = 0.5;
    this.composer.addPass(this.bloom);
    // The same guard on the way out: ACES of infinity is NaN, which would
    // punch a black hole where the sun is.
    const out = new OutputPass();
    out.material.fragmentShader = out.material.fragmentShader
      .replace('void main() {', SANITIZE + '\nvoid main() {')
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );',
        'gl_FragColor = texture2D( tDiffuse, vUv ); gl_FragColor.rgb = sanitize( gl_FragColor.rgb );');
    out.material.needsUpdate = true;
    this.composer.addPass(out);
    this._w = this._h = this._pr = 0;
  }

  /** 0 off, 1 subtle, 2 strong. */
  setLevel(level) {
    const p = LEVELS[level] ?? null;
    this.level = p ? level : 0;
    if (!p) return;
    try {
      if (!this.composer) this._build();
      this.bloom.radius = p.radius;
      this._preset = p;
      this.setNight(this._night ?? 0);
    } catch (e) {
      // no half-float targets on this device: carry on without bloom
      console.warn('bloom unavailable', e);
      this.level = 0;
    }
  }

  /** 0 at noon, 1 in full dark; moves the threshold between the two. */
  setNight(night) {
    this._night = night;
    const p = this._preset;
    if (!p || !this.bloom) return;
    const n = Math.min(1, Math.max(0, night));
    this.bloom.threshold = p.day + (p.night - p.day) * n;
    // by day the glare is a hint around the sun, not a veil over the street
    this.bloom.strength = p.strength * (0.4 + 0.6 * n);
  }

  render() {
    if (!this.level || !this.composer) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const r = this.renderer;
    const size = r.getSize(new THREE.Vector2());
    const pr = r.getPixelRatio();
    if (size.x !== this._w || size.y !== this._h || pr !== this._pr) {
      this._w = size.x;
      this._h = size.y;
      this._pr = pr;
      this.composer.setPixelRatio(pr);
      this.composer.setSize(size.x, size.y);
    }
    this.composer.render();
  }
}
