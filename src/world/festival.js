import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FESTIVAL } from './mapData.js';
import { Kit } from './landmarks.js';
import { goat, kilimBand } from '../game/events.js';
import { createCrowdParts } from '../vehicles/person.js';
import { makeRng } from '../util/math.js';

const INK = 0x1b1714;
const BONE = 0xf7f1e5;
const OCHRE = 0xf5a81c;
const CARMINE = 0xd9263e;
const TURQ = 0x10b7ac;

/**
 * Tam Gaz Festivali: a stage, a wheel, an arch to drive out under, tents and
 * a crowd, on the big lawn in Kavacık Subayevleri. And the balloons, which
 * hang over the district by day so there is always a way to say where the
 * festival is.
 *
 * Everything still is merged into two meshes; what moves is a handful more.
 */
export class Festival {
  constructor(network, ground, colliders) {
    this.group = new THREE.Group();
    this.group.name = 'festival';
    this.night = 0;
    this.t = 0;
    const F = FESTIVAL;
    const road = network.nearestRoad(F.x, F.z);
    const out = network.pointAlong(network.edges[road.edge], road.s, true);
    // the arch looks at the road, the stage is behind you as you leave
    this.yaw = Math.atan2(out.x - F.x, out.z - F.z);
    const base = ground.heightAt(F.x, F.z);
    const kit = new Kit({ x: F.x, y: 0, z: F.z }, this.yaw);
    const cos = Math.cos(this.yaw);
    const sin = Math.sin(this.yaw);
    const world = (x, z) => [F.x + x * cos + z * sin, F.z - x * sin + z * cos];
    const at = (x, z) => ground.heightAt(...world(x, z));
    const wall = (x, z, hx, hz) => { const [a, b] = world(x, z); colliders.add(a, b, hx, hz, this.yaw); };
    const screens = [];
    const screen = (tex, w, h, x, y, z, rot, glow = 1) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: true }));
      const [a, b] = world(x, z);
      m.position.set(a, y, b);
      m.rotation.y = this.yaw + rot;
      m.userData.glow = glow;
      this.group.add(m);
      screens.push(m);
      return m;
    };

    // ---- the stage, at the back of the field
    const SZ = -41;
    const sy = Math.max(at(0, SZ), at(-11, SZ), at(11, SZ));
    kit.box(26, 2.6, 13, 0, sy + 0.1, SZ, INK);
    for (const x of [-12, 12]) for (const z of [-6, 6]) lattice(kit, x, sy - 0.6, SZ + z, 11.5);
    kit.box(27, 0.7, 0.7, 0, sy + 11, SZ + 6, 0x54575c);
    kit.box(27, 0.5, 14, 0, sy + 11.6, SZ, INK);
    for (const s of [-1, 1]) {
      kit.box(3.2, 6.4, 2.6, s * 15.6, sy + 2.6, SZ + 5, 0x23262b);
      for (let i = 0; i < 3; i++) kit._place(new THREE.CylinderGeometry(0.85, 0.85, 0.1, 14).rotateX(Math.PI / 2), s * 15.6, sy + 1 + i * 1.9, SZ + 6.35, 0, 'solid', 0x0b0c0e);
      wall(s * 15.6, SZ + 5, 1.8, 1.5);
    }
    wall(0, SZ, 13.2, 6.7);
    this.big = screen(stageTexture(), 21, 7.9, 0, sy + 6.2, SZ - 5.6, 0, 1.25);

    // ---- the arch out to the road
    const AZ = Math.min(46, road.dist - road.halfWidth - 5);
    const ay = at(0, AZ);
    for (const s of [-1, 1]) {
      const y = at(s * 8, AZ);
      kit.box(2.2, 9.4 + ay - y, 2.2, s * 8, (y + ay + 9.4) / 2 - 0.2, AZ, OCHRE);
      kit.box(2.5, 0.5, 2.5, s * 8, y + 0.25, AZ, INK);
      wall(s * 8, AZ, 1.2, 1.2);
    }
    kit.box(18.4, 2.9, 1.7, 0, ay + 8.4, AZ, INK);
    const sign = archTexture();
    screen(sign, 18, 2.6, 0, ay + 8.4, AZ + 0.87, 0, 1.3);
    screen(sign, 18, 2.6, 0, ay + 8.4, AZ - 0.87, Math.PI, 1.3);

    // ---- tents down one side
    const tents = [CARMINE, BONE, TURQ, OCHRE, BONE, CARMINE];
    tents.forEach((c, i) => {
      const x = -34 + Math.abs(i - 2.5) * 1.4;
      const z = -26 + i * 10.4;
      const y = at(x, z);
      for (const a of [-3, 3]) for (const b of [-3, 3]) kit.cyl(0.07, 0.07, 2.7, 5, x + a, y + 1.35, z + b, 0xd8d8d8);
      kit.cone(4.6, 2.4, 4, x, y + 3.8, z, c, Math.PI / 4);
      kit.box(6.2, 0.5, 6.2, x, y + 2.75, z, c);
      kit.box(5, 1, 1, x + 1.6, y + 0.5, z, 0x6b4a2e, Math.PI / 2);
      wall(x, z, 3.2, 3.2);
    });

    // ---- bunting and bulbs between poles round the field
    const poles = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.35;
      const x = Math.sin(a) * 27;
      const z = Math.cos(a) * 27 - 2;
      const y = at(x, z);
      kit.cyl(0.09, 0.12, 6.2, 6, x, y + 3.1, z, INK);
      poles.push([x, y + 6.1, z]);
    }
    const bulbs = [];
    for (let i = 0; i < poles.length; i++) {
      const p = poles[i];
      const q = poles[(i + 1) % poles.length];
      for (let k = 0; k <= 9; k++) {
        const u = k / 9;
        const y = p[1] + (q[1] - p[1]) * u - Math.sin(u * Math.PI) * 1.5;
        const [a, b] = world(p[0] + (q[0] - p[0]) * u, p[2] + (q[2] - p[2]) * u);
        bulbs.push([a, y, b]);
      }
    }
    this.bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffffff }), bulbs.length);
    const M = new THREE.Matrix4();
    const C = new THREE.Color();
    bulbs.forEach((b, i) => {
      this.bulbs.setMatrixAt(i, M.makeTranslation(...b));
      this.bulbs.setColorAt(i, C.setHex([0xffd58a, 0xff8a6a, 0x8af0e6, 0xffd58a][i % 4]));
    });
    this.group.add(this.bulbs);

    // ---- the wheel
    const WX = 33;
    const WZ = -14;
    const wy = at(WX, WZ);
    const R = 12.5;
    const hub = wy + R + 2.6;
    for (const s of [-1, 1]) {
      const [x0, z0] = [WX + s * 1.8, WZ];
      for (const t of [-1, 1]) {
        const g = new THREE.BoxGeometry(0.5, R + 4, 0.5);
        g.rotateX(t * 0.36);
        kit._place(g, x0, wy + (R + 3) / 2, z0 + t * 2.7, 0, 'solid', BONE);
      }
    }
    kit.box(5.4, 0.5, 13, WX, wy + 0.2, WZ, INK);
    wall(WX, WZ, 2.8, 6.4);
    this._wheel(world(WX, WZ), hub, R);

    // ---- feather flags out to the road
    this._flags(world, at, AZ);

    for (const k of ['solid', 'glow']) {
      if (!kit[k].length) continue;
      const m = new THREE.Mesh(mergeGeometries(kit[k], false), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 }));
      kit[k].forEach((g) => g.dispose());
      m.castShadow = m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
    this.screens = screens;
    this._beams(world, sy + 11.5, SZ);
    this._crowd(world, at, SZ);
    this._balloons(ground);
    this.heading = this.yaw;
    this.base = base;
  }

  _wheel([x, z], y, R) {
    const w = new THREE.Group();
    w.position.set(x, y, z);
    w.rotation.y = this.yaw;
    const parts = [];
    const paint = (g, hex) => {
      const c = new THREE.Color(hex);
      const n = g.attributes.position.count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      parts.push(g);
    };
    const N = 12;
    for (const s of [-0.9, 0.9]) {
      const rim = new THREE.TorusGeometry(R, 0.16, 6, 48);
      rim.rotateY(Math.PI / 2); rim.translate(s, 0, 0);
      paint(rim, OCHRE);
      const inner = new THREE.TorusGeometry(R * 0.55, 0.1, 5, 36);
      inner.rotateY(Math.PI / 2); inner.translate(s, 0, 0);
      paint(inner, CARMINE);
      for (let i = 0; i < N; i++) {
        const sp = new THREE.BoxGeometry(0.12, R, 0.12);
        sp.translate(0, R / 2, 0); sp.rotateX((i / N) * Math.PI * 2); sp.translate(s, 0, 0);
        paint(sp, BONE);
      }
    }
    const axle = new THREE.CylinderGeometry(0.6, 0.6, 3.4, 12);
    axle.rotateZ(Math.PI / 2);
    paint(axle, INK);
    this.wheel = new THREE.Mesh(mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; }), false), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }));
    this.wheel.castShadow = true;
    this.wheelMat = this.wheel.material;
    w.add(this.wheel);

    const cab = new THREE.CylinderGeometry(0.95, 0.7, 1.5, 8);
    cab.translate(0, -1.3, 0);
    this.cabins = new THREE.InstancedMesh(cab, new THREE.MeshStandardMaterial({ roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0 }), N);
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) this.cabins.setColorAt(i, c.setHex([CARMINE, TURQ, OCHRE, BONE][i % 4]));
    this.cabins.castShadow = true;
    this.cabins.frustumCulled = false;
    w.add(this.cabins);
    this._R = R;
    this._N = N;
    this.group.add(w);
  }

  _flags(world, at, AZ) {
    const spots = [];
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) spots.push([s * 9.5, AZ - 5 - i * 6.2]);
    const geo = new THREE.PlaneGeometry(1.5, 5.4, 6, 8);
    geo.translate(0.75, 3.1, 0);
    this.flagTime = { value: 0 };
    const mat = new THREE.MeshStandardMaterial({ map: featherTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.85 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.flagTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = instanceMatrix[3][0] * 0.7 + instanceMatrix[3][2] * 0.4;
          transformed.z += sin(uT * 3.1 + position.x * 2.4 + position.y * 0.6 + ph) * 0.16 * position.x * smoothstep(0.6, 3.0, position.y);`);
    };
    const m = new THREE.InstancedMesh(geo, mat, spots.length);
    const M = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const one = new THREE.Vector3(1, 1, 1);
    spots.forEach(([x, z], i) => {
      const [a, b] = world(x, z);
      m.setMatrixAt(i, M.compose(new THREE.Vector3(a, at(x, z), b), q, one));
    });
    m.castShadow = true;
    this.group.add(m);
  }

  _beams(world, y, SZ) {
    const g = new THREE.ConeGeometry(5, 90, 14, 1, true);
    g.translate(0, -45, 0);
    g.rotateX(Math.PI);
    const p = g.attributes.position;
    const a = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const f = Math.max(0, 1 - p.getY(i) / 90) ** 2; a[i * 3] = a[i * 3 + 1] = a[i * 3 + 2] = f; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.beams = [OCHRE, TURQ, CARMINE, OCHRE].map((c, i) => {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
        color: new THREE.Color(c), vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide
      }));
      const [x, z] = world(-9 + i * 6, SZ + 5);
      m.position.set(x, y, z);
      m.visible = false;
      this.group.add(m);
      return m;
    });
  }

  /** The people in front of the stage. They do not go anywhere; they jump. */
  _crowd(world, at, SZ) {
    const geo = fanGeometry();
    const N = 70;
    const rng = makeRng(1919);
    this.fans = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), N);
    this.fanAt = [];
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const row = Math.floor(i / 14);
      const x = -11.5 + (i % 14) * 1.75 + (rng() - 0.5) * 0.9;
      const z = SZ + 9.5 + row * 1.7 + (rng() - 0.5) * 0.8;
      const [a, b] = world(x, z);
      this.fanAt.push({ x: a, y: at(x, z), z: b, yaw: this.yaw + Math.PI + (rng() - 0.5) * 0.5, f: 5.4 + rng() * 1.6, p: rng() * 6, h: 0.93 + rng() * 0.16 });
      this.fans.setColorAt(i, c.setHSL(rng(), 0.35 + rng() * 0.3, 0.5 + rng() * 0.25));
    }
    this.fans.frustumCulled = false;
    this.group.add(this.fans);
  }

  _balloons(ground) {
    const spots = [
      [FESTIVAL.x + 60, FESTIVAL.z - 90, 95, 0], [1150, 1950, 150, 1], [350, 300, 170, 2], [-1500, 1900, 165, 0], [2350, -300, 150, 1]
    ];
    const pts = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const a = t * Math.PI * 0.93;
      pts.push(new THREE.Vector2(Math.sin(a) * 9.5 * (a > 1.9 ? 1 - (a - 1.9) * 0.24 : 1), Math.cos(a) * -11 + 0));
    }
    const env = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(Math.max(0.01, p.x), -p.y)).reverse(), 28);
    const basket = new THREE.BoxGeometry(2, 1.5, 2);
    basket.translate(0, -15.5, 0);
    this.balloons = spots.map(([x, z, h, k]) => {
      const g = new THREE.Group();
      const y = ground.heightAt(x, z) + h;
      const cloth = new THREE.Mesh(env, new THREE.MeshStandardMaterial({ map: balloonTexture(k), roughness: 0.8, side: THREE.DoubleSide, emissive: 0xff9a40, emissiveIntensity: 0 }));
      const b = new THREE.Mesh(basket, new THREE.MeshStandardMaterial({ color: 0x7a5532, roughness: 0.95 }));
      const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, c]) => [new THREE.Vector3(a, -14.8, c), new THREE.Vector3(a * 1.9, -10, c * 1.9)])
      ), new THREE.LineBasicMaterial({ color: 0x3a3029 }));
      g.add(cloth, b, lines);
      g.position.set(x, y, z);
      g.userData = { x, y, z, p: x * 0.01 };
      this.group.add(g);
      return g;
    });
  }

  setNight(v) {
    this.night = v;
    for (const s of this.screens) s.material.color.setScalar((0.72 + v * 0.75) * s.userData.glow);
    this.bulbs.material.color.setScalar(0.75 + v * 2.6);
    this.cabins.material.emissiveIntensity = v * 0.12;
    for (const b of this.balloons) b.children[0].material.emissiveIntensity = v * 0.55;
    for (const b of this.beams) { b.material.opacity = v * 0.2; b.visible = v > 0.05; }
  }

  update(dt, x, z) {
    this.t += dt;
    const { t } = this;
    for (const b of this.balloons) {
      const u = b.userData;
      b.position.set(u.x + Math.sin(t * 0.03 + u.p) * 22, u.y + Math.sin(t * 0.11 + u.p) * 5, u.z + Math.cos(t * 0.027 + u.p) * 22);
      b.rotation.y = t * 0.03 + u.p;
    }
    const near = Math.hypot(x - FESTIVAL.x, z - FESTIVAL.z);
    if (near > 1400) return;
    this.flagTime.value = t;
    const turn = t * 0.12;
    this.wheel.rotation.x = turn;
    M4.identity();
    for (let i = 0; i < this._N; i++) {
      const a = turn + (i / this._N) * Math.PI * 2;
      M4.setPosition(0, Math.cos(a) * this._R, Math.sin(a) * this._R);
      this.cabins.setMatrixAt(i, M4);
    }
    this.cabins.instanceMatrix.needsUpdate = true;
    this.beams.forEach((b, i) => b.rotation.set(Math.sin(t * 0.5 + i * 1.7) * 0.42, 0, Math.cos(t * 0.37 + i * 2.3) * 0.42));
    if (this.fans) {
      this.fans.visible = near < 260;
      if (this.fans.visible) {
        this.fanAt.forEach((f, i) => {
          const j = Math.abs(Math.sin(t * f.f * 0.5 + f.p));
          E.set(0, f.yaw + Math.sin(t * 0.9 + f.p) * 0.2, Math.sin(t * 2.6 + f.p) * 0.05);
          M4.compose(P.set(f.x, f.y + j * 0.24, f.z), Q.setFromEuler(E), S.setScalar(f.h));
          this.fans.setMatrixAt(i, M4);
        });
        this.fans.instanceMatrix.needsUpdate = true;
      }
    }
  }
}

const M4 = new THREE.Matrix4();
const P = new THREE.Vector3();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const S = new THREE.Vector3();

/** Four posts and their zigzag: a truss, near enough. */
function lattice(kit, x, y, z, h) {
  for (const a of [-0.3, 0.3]) for (const b of [-0.3, 0.3]) kit.box(0.09, h, 0.09, x + a, y + h / 2, z + b, 0x8b8f94);
  for (let i = 0; i < h; i += 1.1) kit.box(0.62, 0.06, 0.62, x, y + i, z, 0x70747a);
}

/** Somebody with both arms in the air, in one piece. */
function fanGeometry() {
  const p = createCrowdParts('low');
  const out = [];
  const put = (geo, hex, x, y, z, rx = 0, rz = 0) => {
    const g = geo.clone();
    if (rz) g.rotateZ(rz);
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    if (!g.attributes.color) {
      const c = new THREE.Color(hex);
      const n = g.attributes.position.count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
    out.push(g);
  };
  put(p.pelvis, 0x2b3040, 0, 0.93, 0);
  put(p.torso, 0xffffff, 0, 1.24, 0);
  put(p.head, 0xb77a56, 0, 1.6, 0);
  for (const s of [-1, 1]) {
    put(p.thigh, 0x2b3040, s * 0.09, 0.66, 0);
    put(p.shin, 0x2b3040, s * 0.09, 0.27, 0);
    put(p.foot, 0x17191c, s * 0.09, 0.05, 0.04);
    put(p.upperArm, 0xffffff, s * 0.27, 1.55, 0, 0, -s * 2.7);
    put(p.foreArm, 0xb77a56, s * 0.35, 1.8, 0.02, 0, -s * 2.9);
    put(p.hand, 0xb77a56, s * 0.38, 1.98, 0.02);
  }
  const g = mergeGeometries(out, false);
  out.forEach((o) => o.dispose());
  Object.values(p).forEach((o) => o.dispose());
  return g;
}

function canvasTexture(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const stageTexture = () => canvasTexture(1024, 384, (g, w, h) => {
  const s = g.createLinearGradient(0, 0, 0, h);
  s.addColorStop(0, '#d9263e'); s.addColorStop(0.55, '#f5a81c'); s.addColorStop(1, '#ffd98a');
  g.fillStyle = s;
  g.fillRect(0, 0, w, h);
  // the hills, the castle's towers, and the road up
  g.fillStyle = '#7d1b2b';
  g.beginPath(); g.moveTo(0, 300); g.quadraticCurveTo(200, 170, 420, 270); g.quadraticCurveTo(700, 130, 1024, 260); g.lineTo(1024, 384); g.lineTo(0, 384); g.fill();
  kilimBand(g, 0, 0, w, 40, ['#14110f', '#f5a81c']);
  kilimBand(g, 0, h - 40, w, 40, ['#14110f', '#f5a81c']);
  goat(g, 170, 190, 1.12);
  g.fillStyle = '#14110f';
  g.font = "800 italic 190px 'TG Condensed', Impact, sans-serif";
  g.fillText('TAM GAZ', 330, 232);
  g.font = "600 52px 'TG Condensed', sans-serif";
  g.fillText('FESTİVALİ · KEÇİÖREN · ANKARA', 338, 300);
});

const archTexture = () => canvasTexture(1024, 148, (g, w, h) => {
  g.fillStyle = '#14110f';
  g.fillRect(0, 0, w, h);
  kilimBand(g, 0, h - 26, w, 26, ['#14110f', '#d9263e']);
  g.fillStyle = '#f5a81c';
  g.textAlign = 'center';
  g.font = "800 italic 108px 'TG Condensed', Impact, sans-serif";
  g.fillText('TAM GAZ', w / 2, 98);
  g.font = "600 40px 'TG Condensed', sans-serif";
  g.fillStyle = '#f7f1e5';
  g.fillText('KEÇİÖREN', 150, 80);
  g.fillText('FESTİVALİ', w - 150, 80);
});

const featherTexture = () => canvasTexture(128, 460, (g) => {
  g.beginPath();
  g.moveTo(3, 460); g.lineTo(3, 40); g.quadraticCurveTo(10, 0, 60, 4); g.quadraticCurveTo(128, 14, 122, 110); g.lineTo(100, 400); g.lineTo(11, 418); g.lineTo(11, 460);
  g.closePath();
  g.clip();
  g.fillStyle = '#10b7ac';
  g.fillRect(0, 0, 128, 460);
  kilimBand(g, 0, 60, 128, 34, ['#f7f1e5', '#d9263e']);
  kilimBand(g, 0, 330, 128, 34, ['#f7f1e5', '#d9263e']);
  g.fillStyle = '#14110f';
  g.fillRect(0, 0, 9, 460);
  g.translate(66, 316);
  g.rotate(-Math.PI / 2);
  g.fillStyle = '#f7f1e5';
  g.font = "800 italic 72px 'TG Condensed', Impact, sans-serif";
  g.textBaseline = 'middle';
  g.fillText('TAM GAZ', 0, 0);
});

const SKIN = [['#d9263e', '#f7f1e5', '#14110f'], ['#10b7ac', '#f5a81c', '#14110f'], ['#f5a81c', '#d9263e', '#f7f1e5']];
const balloonTexture = (k) => canvasTexture(512, 512, (g, w, h) => {
  const [a, b, c] = SKIN[k];
  g.fillStyle = a;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 8; i += 2) { g.fillStyle = b; g.globalAlpha = 0.9; g.fillRect((i * w) / 8, 0, w / 8, h); }
  g.globalAlpha = 1;
  // a belt of ram's horns round the middle
  g.fillStyle = c;
  g.fillRect(0, h * 0.38, w, h * 0.2);
  g.strokeStyle = b === c ? a : b;
  g.lineWidth = 9;
  for (let i = 0; i < 4; i++) {
    const x = ((i + 0.5) * w) / 4;
    const y = h * 0.48;
    const s = 8.4;
    g.beginPath();
    g.moveTo(x, y + 5 * s); g.lineTo(x, y - 4 * s);
    g.moveTo(x - 5 * s, y - 4 * s); g.lineTo(x + 5 * s, y - 4 * s); g.lineTo(x + 5 * s, y + 2 * s); g.lineTo(x + 2.4 * s, y + 2 * s); g.lineTo(x + 2.4 * s, y - s);
    g.moveTo(x - 5 * s, y - 4 * s); g.lineTo(x - 5 * s, y + 2 * s); g.lineTo(x - 2.4 * s, y + 2 * s); g.lineTo(x - 2.4 * s, y - s);
    g.stroke();
  }
});
