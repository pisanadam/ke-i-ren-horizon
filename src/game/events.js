import * as THREE from 'three';
import { POINTS, QUARTERS, quarterAt, inRing } from '../world/cityData.js';
import { FESTIVAL, RAMPS } from '../world/mapData.js';
import { reserve } from '../world/reserve.js';
import { buildCourse } from './course.js';
import { drawBadge, COLOURS } from '../ui/icons.js';

/**
 * Everything there is to do in town that is not a race: cameras to beat,
 * streets to fly down or slide down, hills to jump off, and the goats.
 *
 * All of it sits on real places. The cameras on the ring road are the real
 * ones; the drift streets were found by measuring how much every street in
 * the district bends, the jumps by looking for hillsides steep, smooth and
 * empty enough to land on.
 */

/** Streets with a camera on their longest straight. */
const RADAR_STREETS = [
  ['Şehit Ömer Halisdemir Bulvarı', 1968, 3727, 205], ['Fatih Caddesi', 1182, 2430, 165], ['Etlik Caddesi', -1747, 3222, 170],
  ['Bağlum Bulvarı', -621, -4090, 190], ['Kızlarpınarı Caddesi', 1933, 815, 160], ['Gün Sazak Caddesi', 408, 2340, 150],
  ['Yunus Emre Caddesi', -731, 3080, 150], ['Sanatoryum Caddesi', 349, -18, 165], ['Ayvalı Caddesi', -2751, 1866, 155],
  ['Aşık Veysel Caddesi', -868, 101, 135], ['Osmangazi Caddesi', 457, -1189, 145], ['Çambaşı Caddesi', -1224, 173, 145]
];

/** [name, from, to, average km/h for three stars] */
const FAST = [
  ['Pasinler Uçuşu', [-318, -1665], [-448, -642], 128], ['Etlik İnişi', [-2993, 1647], [-2389, 2482], 124],
  ['Köşk Düzlüğü', [2136, -158], [2800, 183], 120], ['Gün Sazak Koşusu', [398, 1133], [423, 1951], 122],
  ['Estergon Caddesi Dalışı', [-4046, 1138], [-3459, 1820], 126], ['Yozgat Bulvarı Koridoru', [-2306, -645], [-2510, 11], 135],
  ['Bağlum Bulvarı Koridoru', [-1271, -5035], [-827, -4400], 135]
];

/** [name, from, to, points for three stars] */
const DRIFT = [
  ['1921. Cadde Kıvrımları', [-4451, -114], [-4354, -488], 5200], ['Ovacık Yılanı', [-1454, -930], [-1947, -860], 6500],
  ['Kanuni Halkası', [-64, -2434], [360, -2007], 8000], ['Çığ Sokağı İnişi', [960, 1970], [855, 1699], 5600],
  ['Yükseltepe Salyangozu', [-3596, -1329], [-3864, -1237], 5400], ['Tepebaşı Virajları', [911, 526], [812, 132], 6400],
  ['Yeşilöz Dönemeci', [3559, 1867], [3168, 1797], 5200], ['Osmangazi Savrulması', [809, -2753], [878, -2320], 6800]
];

/** [name, x, z, yaw, metres for three stars] */
const JUMPS = [
  ['Bademlik Yamacı', 1655, -1540, 1.963, 78], ['Karakaya Uçurumu', 485, -3700, 1.963, 78], ['Esertepe Kanadı', -1900, 1475, 0.785, 76],
  ['Kanuni Rampası', 935, -2665, 2.356, 74], ['23 Nisan Havası', 2565, -690, 1.964, 70], ['Yeşilöz Atlayışı', 3590, 1520, 1.178, 66],
  ['Yükseltepe Sıçraması', -3475, -1270, 5.498, 66], ['Yeşiltepe Rampası', 3656, -27, 2.749, 64], ['Ovacık Kaçışı', -1045, -3565, 5.105, 64]
];

// The ramps have to be in the ground before the ground is made, and the
// run-up and landing kept clear of trees before those are planted.
for (const [, x, z, yaw] of JUMPS) {
  RAMPS.push({ x: x - Math.sin(yaw) * 13, z: z - Math.cos(yaw) * 13, yaw, len: 13, wide: 8, rise: 2.7 });
  for (let d = -96; d <= 104; d += 8) reserve(x + Math.sin(yaw) * d, z + Math.cos(yaw) * d, 9);
}
reserve(FESTIVAL.x, FESTIVAL.z, FESTIVAL.r + 4);

const NEAR = 380;
const UNIT = { radar: 'km/s', hiz: 'km/s ort.', drift: 'puan', atlama: 'm' };
export const KIND_NAME = { radar: 'Radar', hiz: 'Hız bölgesi', drift: 'Drift bölgesi', atlama: 'Atlama', pano: 'Keçi panosu', yaris: 'Yarış' };

export class Events {
  /**
   * @param {object} g the game: network, ground, scene, profile, skills
   */
  constructor(g) {
    this.g = g;
    this.net = g.network;
    this.list = [];
    this.active = null;            // the zone being driven
    this.onResult = null;
    this.group = new THREE.Group();
    this.group.name = 'events';
    g.scene.add(this.group);
    this._was = new THREE.Vector3();
    this._t = 0;
    this._look = 0;

    // ---- cameras
    const cams = [];
    for (const c of POINTS.cameras) if (!cams.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 400)) cams.push(c);
    cams.forEach((c, i) => this._onRoad('radar', `radar-cevre-${i}`, `Çevre Yolu Radarı ${i + 1}`, c.x, c.z, 250, 'Gerçek radar noktası'));
    for (const [name, x, z, goal] of RADAR_STREETS) this._onRoad('radar', `radar-${name}`, name, x, z, goal);

    // ---- streets to fly down or slide down
    for (const [kind, set] of [['hiz', FAST], ['drift', DRIFT]]) {
      for (const [name, a, b, goal] of set) {
        this.list.push({ kind, id: `${kind}-${name}`, name, x: a[0], z: a[1], a: { x: a[0], z: a[1] }, b: { x: b[0], z: b[1] }, goal });
      }
    }
    for (const [name, x, z, yaw, goal] of JUMPS) {
      this.list.push({ kind: 'atlama', id: `atlama-${name}`, name, x: x - Math.sin(yaw) * 16, z: z - Math.cos(yaw) * 16, yaw, goal, lip: { x, z } });
    }
    this._goats();
    for (const e of this.list) e.line = this._line(e);
  }

  /** Something that stands across a street: which way the street runs there. */
  _onRoad(kind, id, name, x, z, goal, note) {
    const r = this.net.nearestRoad(x, z);
    if (!r || r.dist > 40) return;
    const e = this.net.edges[r.edge];
    const p = this.net.pointAlong(e, r.s, true);
    this.list.push({ kind, id, name, x: p.x, z: p.z, y: p.y, yaw: Math.atan2(p.dx, p.dz), hw: e.width / 2, goal, note, both: !e.oneway, edge: e.id });
  }

  /**
   * One board in every neighbourhood of Keçiören, at the end of a blind
   * alley if it has one: somewhere you would only ever find by looking.
   */
  _goats() {
    const net = this.net;
    const main = net.mainEdges();
    const best = new Map();
    for (const n of net.nodes) {
      if (n.edges.length !== 1) continue;
      const e = net.edges[n.edges[0]];
      if (!main[e.id] || e.tunnel || e.deck || e.length < 34 || e.oneway || e.type === 'highway' || e.type === 'link') continue;
      const end = e.a === n.id ? e.path[0] : e.path[e.path.length - 1];
      const q = quarterAt(end.x, end.z);
      if (!q?.kec) continue;
      const score = Math.min(e.length, 160) + e.width * 6 - Math.hypot(end.x - q.x, end.z - q.z) * 0.05;
      if (!best.has(q.name) || best.get(q.name).score < score) best.set(q.name, { e, atA: e.a === n.id, score });
    }
    for (const q of QUARTERS) {
      if (!q.kec) continue;
      let hit = best.get(q.name);
      if (!hit) {
        const r = net.snapToDrivable(q.x, q.z, null, (e) => inRing(q.ring, e.path[0].x, e.path[0].z) && e.type !== 'highway');
        if (!r) continue;
        hit = { e: net.edges[r.edge], atA: true, s: r.s };
      }
      const { e } = hit;
      const p = net.pointAlong(e, hit.s ?? e.length - 7, !hit.atA);
      this.list.push({ kind: 'pano', id: `pano-${q.name}`, name: `${q.name} keçisi`, area: q.name, x: p.x, z: p.z, y: p.y, yaw: Math.atan2(p.dx, p.dz), hw: e.width / 2, minor: true });
    }
  }

  _line(e) {
    if (e.kind === 'pano') return 'Panoyu devir, ödülü kap';
    const what = { radar: 'Kameranın önünden geç', hiz: 'Ortalama hızını yüksek tut', drift: 'Yan yan git, puan topla', atlama: 'Ne kadar uzağa uçarsın?' }[e.kind];
    return `${KIND_NAME[e.kind]} · ${what} · 3 yıldız: ${e.goal} ${UNIT[e.kind]}`;
  }

  done(e) {
    const p = this.g.profile;
    return e.kind === 'pano' ? p.d.boards.includes(e.id) : p.starsOf(e.id) >= 3;
  }

  get goats() { return this.list.filter((e) => e.kind === 'pano'); }

  /** 0 to 3: one at 68 % of the goal, two at 85. */
  static rate(value, goal) { return value >= goal ? 3 : value >= goal * 0.85 ? 2 : value >= goal * 0.68 ? 1 : 0; }

  // ------------------------------------------------------------- the world
  _raise(e) {
    const g = new THREE.Group();
    const ground = this.g.ground;
    if (e.a && !e.course) {
      e.course = buildCourse(this.net, [e.a, e.b]) || undefined;
      if (e.course) {
        const p = e.course.at(3);
        e.x = p.x; e.z = p.z; e.y = p.y; e.yaw = Math.atan2(p.dx, p.dz); e.hw = p.hw;
        const q = e.course.at(e.course.length - 3);
        e.end = { x: q.x, z: q.z, y: q.y, yaw: Math.atan2(q.dx, q.dz), hw: q.hw };
      }
    }
    e.y = ground.heightAt(e.x, e.z, (e.y ?? ground.heightAt(e.x, e.z)) + 0.5);
    if (e.kind === 'pano') {
      const m = new THREE.Mesh(boardGeometry(), boardMaterial());
      m.position.set(e.x, e.y, e.z);
      m.rotation.y = e.yaw;
      m.castShadow = true;
      g.add(m);
    } else {
      const stripe = (at) => {
        const m = new THREE.Mesh(this._stripe(at), lineMaterial(e.kind));
        m.renderOrder = 3;
        g.add(m);
      };
      if (e.kind !== 'atlama') {
        stripe(e);
        if (e.end) stripe(e.end);
      }
      for (const at of [e, e.end]) {
        if (!at) continue;
        for (const s of e.kind === 'atlama' ? [-1, 1] : [1, -1]) {
          const post = new THREE.Mesh(postGeometry(), postMaterial(e.kind));
          const off = (at.hw ?? 5.2) + 0.7;
          const x = at.x - Math.cos(at.yaw) * s * off;
          const z = at.z + Math.sin(at.yaw) * s * off;
          post.position.set(x, ground.heightAt(x, z, at.y + 0.6), z);
          post.rotation.y = at.yaw;
          post.castShadow = true;
          g.add(post);
        }
      }
    }
    if (e.kind !== 'pano') {
      const b = new THREE.Sprite(badgeMaterial(e.kind));
      b.position.set(e.x, e.y + 6.4, e.z);
      b.scale.setScalar(2.6);
      b.userData.bob = e.y + 6.4;
      g.add(b);
    }
    this.group.add(g);
    e.mesh = g;
  }

  /** A band of light laid across the street, following its camber. */
  _stripe(at) {
    const fx = Math.sin(at.yaw);
    const fz = Math.cos(at.yaw);
    const pos = [];
    const uv = [];
    const idx = [];
    const N = 8;
    for (let j = 0; j <= 1; j++) {
      for (let i = 0; i <= N; i++) {
        const a = (i / N - 0.5) * 2 * at.hw;
        const l = (j - 0.5) * 3.4;
        const x = at.x - fz * a + fx * l;
        const z = at.z + fx * a + fz * l;
        pos.push(x, this.g.ground.heightAt(x, z, at.y + 0.5) + 0.05, z);
        uv.push(i / N, j);
      }
    }
    for (let i = 0; i < N; i++) idx.push(i, i + 1, i + N + 1, i + 1, i + N + 2, i + N + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  _lower(e) {
    this.group.remove(e.mesh);
    e.mesh.traverse((o) => { if (o.isMesh && o.geometry !== boardGeo && o.geometry !== postGeo) o.geometry.dispose(); });
    e.mesh = null;
  }

  /** Puts the things near a point up, and takes the far ones down. */
  _stage(x, z) {
    let one = false;
    for (const e of this.list) {
      const d = Math.hypot(e.x - x, e.z - z);
      if (!e.mesh && !one && d < NEAR && !(e.kind === 'pano' && this.done(e))) { this._raise(e); one = true; } else if (e.mesh && d > NEAR + 120 && e !== this.active?.e) this._lower(e);
    }
  }

  // --------------------------------------------------------------- the play
  /** @param {boolean} busy a race is on, so nothing here counts */
  update(dt, v, busy) {
    this._t += dt;
    const p = v.position;
    this._look -= dt;
    if (this._look <= 0) { this._look = 0.2; this._stage(p.x, p.z); }
    const ox = this._was.x;
    const oz = this._was.z;
    this._was.copy(p);
    const jumped = Math.hypot(p.x - ox, p.z - oz) > 18;      // moved by hand, not driven
    for (const e of this.list) {
      if (!e.mesh) continue;
      const s = e.mesh.children[e.mesh.children.length - 1];
      if (s.isSprite) s.position.y = s.userData.bob + Math.sin(this._t * 1.8 + e.x) * 0.25;
      if (busy || jumped) continue;
      if (e.kind === 'radar') {
        const side = this._crossed(e, ox, oz, p);
        if (side && (side > 0 || e.both)) this._finish(e, Math.round(v.speedKmh));
      } else if (e.kind === 'pano') {
        if (this.done(e) || v.speed < 2.5) continue;
        const dx = p.x - e.x;
        const dz = p.z - e.z;
        const reach = v.spec.length * 0.5 + 0.5;
        if (Math.abs(dx * Math.sin(e.yaw) + dz * Math.cos(e.yaw)) < reach && Math.abs(dx * Math.cos(e.yaw) - dz * Math.sin(e.yaw)) < 1.9 + v.spec.width * 0.4) this._smash(e, v);
      } else if (e.course && !this.active && this._crossed(e, ox, oz, p) > 0) {
        this.active = { e, t: 0, s: 3, from: this.g.skills.driftTotal, still: 0 };
        this.onStart?.(e);
      }
    }
    if (busy) this.active = null;
    this._zone(dt, v, jumped);
    this._jump(dt, v, busy);
  }

  /** +1 or -1 when the line across the road was driven over just now. */
  _crossed(e, ox, oz, p) {
    const fx = Math.sin(e.yaw);
    const fz = Math.cos(e.yaw);
    const a = (ox - e.x) * fx + (oz - e.z) * fz;
    const b = (p.x - e.x) * fx + (p.z - e.z) * fz;
    if ((a < 0) === (b < 0)) return 0;
    if (Math.abs((p.x - e.x) * fz - (p.z - e.z) * fx) > e.hw + 2.5 || Math.abs(p.y - e.y) > 3.5) return 0;
    return b >= 0 ? 1 : -1;
  }

  _zone(dt, v, jumped) {
    const a = this.active;
    if (!a) return;
    const { e } = a;
    a.t += dt;
    const at = e.course.progress(v.position.x, v.position.z, a.s);
    if (at.off < 40) a.s = at.s;
    a.still = v.speed < 2 ? a.still + dt : 0;
    a.value = e.kind === 'hiz' ? (Math.max(1, a.s - 3) / Math.max(0.4, a.t)) * 3.6 : this.g.skills.driftTotal - a.from;
    a.stars = Events.rate(a.value, e.goal);
    a.part = a.s / e.course.length;
    if (jumped || at.off > 40 || a.still > 6 || a.t > 150) {
      this.active = null;
      this.onLeave?.(e);
    } else if (a.s > e.course.length - 6) {
      this.active = null;
      this._finish(e, Math.round(a.value));
    }
  }

  _jump(dt, v, busy) {
    const p = v.position;
    if (v.airborne) {
      if (!this._fly) {
        this._fly = null;
        const e = this.list.find((o) => o.kind === 'atlama' && Math.hypot(p.x - o.lip.x, p.z - o.lip.z) < 9);
        if (e && !busy) this._fly = { e, x: p.x, z: p.z, t: 0 };
      } else this._fly.t += dt;
    } else if (this._fly) {
      const f = this._fly;
      this._fly = null;
      const d = Math.hypot(p.x - f.x, p.z - f.z);
      if (f.t > 0.4 && d > 8 && d < 400) this._finish(f.e, Math.round(d));
    }
  }

  _finish(e, value) {
    const stars = Events.rate(value, e.goal);
    const r = this.g.profile.stars(e.id, stars, value);
    this.onResult?.({ e, value, unit: UNIT[e.kind], stars, more: r.more, record: r.record, best: r.best });
  }

  _smash(e, v) {
    const d = this.g.profile.d;
    d.boards.push(e.id);
    this._lower(e);
    const cos = Math.cos(e.yaw);
    const sin = Math.sin(e.yaw);
    for (let i = 0; i < 12; i++) {
      const lx = ((i % 4) - 1.5) * 0.8;
      const y = 0.7 + Math.floor(i / 4) * 0.6;
      this.g.rigid?.spawn({
        x: e.x + lx * cos, y: e.y + y, z: e.z - lx * sin, hx: 0.38, hy: 0.28, hz: 0.04, mass: 5, yaw: e.yaw,
        vx: v.velocity.x * (0.7 + Math.random() * 0.5) + (Math.random() - 0.5) * 4, vy: 3 + Math.random() * 5,
        vz: v.velocity.z * (0.7 + Math.random() * 0.5) + (Math.random() - 0.5) * 4,
        sx: Math.random() * 9, sy: Math.random() * 9, sz: Math.random() * 9,
        colour: [0xf5a81c, 0x14110f, 0xd9263e, 0xf7f1e5][i % 4], fadeAt: 9, fadeFor: 2
      });
    }
    this.onResult?.({ e, board: true, count: d.boards.length, total: this.goats.length });
    this.g.profile.save();
  }

  /** Closest thing still to do, for the radio and the festival board. */
  nearest(x, z, kinds) {
    let best = null;
    let bd = Infinity;
    for (const e of this.list) {
      if (kinds && !kinds.includes(e.kind)) continue;
      if (this.done(e)) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
}

// ----------------------------------------------------------- shared pieces
const mats = {};

function badgeMaterial(kind) {
  if (mats[`b${kind}`]) return mats[`b${kind}`];
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  drawBadge(c.getContext('2d'), kind, 64, 64, 58);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return (mats[`b${kind}`] = new THREE.SpriteMaterial({ map: t, transparent: true, fog: false, toneMapped: false }));
}

export function badgeSprite(kind, size = 3) {
  const s = new THREE.Sprite(badgeMaterial(kind));
  s.scale.setScalar(size);
  return s;
}

function lineMaterial(kind) {
  if (mats[`l${kind}`]) return mats[`l${kind}`];
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.globalAlpha = 0.25;
  g.fillRect(0, 8, 256, 48);
  g.globalAlpha = 1;
  g.fillRect(0, 4, 256, 5);
  g.fillRect(0, 55, 256, 5);
  // the hooked row off the edge of a kilim
  for (let i = 0; i < 8; i++) { g.beginPath(); g.moveTo(i * 32, 50); g.lineTo(i * 32 + 16, 18); g.lineTo(i * 32 + 32, 50); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  const col = new THREE.Color(COLOURS[kind]).multiplyScalar(2.2);
  return (mats[`l${kind}`] = new THREE.MeshBasicMaterial({
    map: t, color: col, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false
  }));
}

let postGeo = null;
function postGeometry() {
  if (postGeo) return postGeo;
  postGeo = new THREE.BoxGeometry(0.34, 3.4, 0.34);
  postGeo.translate(0, 1.7, 0);
  return postGeo;
}

function postMaterial(kind) {
  return (mats[`p${kind}`] ??= (() => {
    const c = document.createElement('canvas');
    c.width = 16; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#14110f';
    g.fillRect(0, 0, 16, 128);
    g.fillStyle = COLOURS[kind];
    for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(0, 8 + i * 20); g.lineTo(16, i * 20); g.lineTo(16, 10 + i * 20); g.lineTo(0, 18 + i * 20); g.fill(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.6 });
  })());
}

let boardGeo = null;
function boardGeometry() {
  if (boardGeo) return boardGeo;
  // a face on two legs, all one texture: the bottom strip of it is timber
  const face = new THREE.BoxGeometry(3.2, 1.9, 0.08);
  const u = face.attributes.uv;
  for (let i = 0; i < u.count; i++) {
    const side = i < 16;
    u.setY(i, side ? 0.02 : 0.1 + u.getY(i) * 0.9);
  }
  face.translate(0, 1.6, 0);
  const pos = [...face.attributes.position.array];
  const nor = [...face.attributes.normal.array];
  const uv = [...u.array];
  const idx = [...face.index.array];
  for (const x of [-1.2, 1.2]) {
    const leg = new THREE.BoxGeometry(0.12, 1.7, 0.12);
    leg.translate(x, 0.8, -0.09);
    const base = pos.length / 3;
    pos.push(...leg.attributes.position.array);
    nor.push(...leg.attributes.normal.array);
    for (let i = 0; i < leg.attributes.position.count; i++) uv.push(0.5, 0.02);
    idx.push(...[...leg.index.array].map((n) => n + base));
  }
  boardGeo = new THREE.BufferGeometry();
  boardGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  boardGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  boardGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  boardGeo.setIndex(idx);
  return boardGeo;
}

function boardMaterial() {
  return (mats.pano ??= (() => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 340;
    const g = c.getContext('2d');
    g.fillStyle = '#f5a81c';
    g.fillRect(0, 0, 512, 306);
    g.fillStyle = '#6b4a2e';
    g.fillRect(0, 306, 512, 34);
    kilimBand(g, 0, 0, 512, 34, ['#14110f', '#d9263e']);
    kilimBand(g, 0, 272, 512, 34, ['#14110f', '#d9263e']);
    goat(g, 158, 156, 1.02);
    g.fillStyle = '#14110f';
    g.textAlign = 'center';
    g.font = "800 italic 74px 'TG Condensed', Impact, sans-serif";
    g.fillText('BENİ', 372, 146);
    g.fillText('DEVİR!', 372, 214);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.22, roughness: 0.8 });
  })());
}

/** A row of kilim triangles. */
export function kilimBand(g, x, y, w, h, [dark, bright]) {
  g.fillStyle = dark;
  g.fillRect(x, y, w, h);
  g.fillStyle = bright;
  const n = Math.max(1, Math.round(w / (h * 1.15)));
  const s = w / n;
  for (let i = 0; i < n; i++) {
    g.beginPath();
    g.moveTo(x + i * s, y + h * 0.9); g.lineTo(x + (i + 0.5) * s, y + h * 0.1); g.lineTo(x + (i + 1) * s, y + h * 0.9);
    g.fill();
  }
}

/** The Angora goat, head on: long ears, curled horns, a beard. */
export function goat(g, x, y, k = 1, ink = '#14110f', wool = '#f7f1e5') {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.lineJoin = g.lineCap = 'round';
  // horns, curling out and down
  g.strokeStyle = ink;
  g.lineWidth = 20;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(s * 18, -42);
    g.bezierCurveTo(s * 34, -108, s * 104, -100, s * 98, -46);
    g.bezierCurveTo(s * 94, -14, s * 62, -22, s * 70, -44);
    g.stroke();
  }
  // ears
  g.fillStyle = wool;
  g.lineWidth = 7;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(s * 34, -14); g.quadraticCurveTo(s * 96, -6, s * 88, 40); g.quadraticCurveTo(s * 52, 34, s * 32, 14);
    g.closePath(); g.fill(); g.stroke();
  }
  // face
  g.beginPath();
  g.moveTo(-40, -34); g.quadraticCurveTo(0, -66, 40, -34); g.quadraticCurveTo(44, 24, 24, 62); g.quadraticCurveTo(0, 80, -24, 62); g.quadraticCurveTo(-44, 24, -40, -34);
  g.closePath(); g.fill(); g.stroke();
  // fringe of mohair
  g.beginPath();
  for (const [a, b] of [[-26, -34], [-9, -44], [9, -44], [26, -34]]) { g.moveTo(a + 13, b); g.arc(a, b, 13, 0, 7); }
  g.fill(); g.stroke();
  // beard
  g.beginPath();
  g.moveTo(-14, 68); g.lineTo(-6, 102); g.lineTo(2, 84); g.lineTo(9, 100); g.lineTo(15, 68);
  g.closePath(); g.fill(); g.stroke();
  // sunglasses: it is a festival
  g.fillStyle = ink;
  g.beginPath(); g.roundRect(-38, -14, 32, 22, 7); g.roundRect(6, -14, 32, 22, 7); g.fill();
  g.fillRect(-10, -10, 20, 6);
  g.beginPath(); g.ellipse(-8, 46, 4, 5, 0, 0, 7); g.ellipse(8, 46, 4, 5, 0, 0, 7); g.fill();
  g.restore();
}
