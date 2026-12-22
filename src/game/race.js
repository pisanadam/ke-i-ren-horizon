import * as THREE from 'three';
import { LANDMARKS, METRO_LINES, FESTIVAL } from '../world/mapData.js';
import { QUARTERS } from '../world/cityData.js';
import { buildCourse } from './course.js';

const place = (id) => {
  if (id === 'festival') return FESTIVAL;
  return LANDMARKS.find((l) => l.id === id) || METRO_LINES[0].stations.find((s) => s.name === id) ||
    QUARTERS.find((q) => q.name === id);
};

/** On the through streets below the castle and by the Aşık Veysel statue. */
const KALE = { x: 1165, z: 2409 };
const VEYSEL = { x: -700, z: -60 };

/**
 * The races. `via` names places on the map; the streets in between are
 * worked out from the real network. `need` is the level that opens it.
 */
export const RACES = [
  { id: 'ilk-gaz', name: 'İlk Gaz', blurb: 'Festivalden kaleye, oradan belediyeye. Isınma turu.', via: ['festival', KALE, 'belediye'], need: 1 },
  { id: 'kizlarpinari', name: 'Kızlarpınarı Sürati', blurb: 'Dümdüz sanma: cadde boyunca metro duraklarından geçiyor.', via: ['Belediye', 'Mecidiye', 'Kuyubaşı', 'Dutluk'], need: 1 },
  { id: 'kale-tirmanisi', name: 'Kale Tırmanışı', blurb: 'Dışkapı’dan yokuş yukarı Estergon’a.', via: ['Dışkapı', 'Meteoroloji', 'estergon'], need: 2 },
  { id: 'etlik-halkasi', name: 'Etlik Halkası', blurb: 'Gülhane, şehir hastanesi ve Antares arasında geniş bir tur.', via: ['gulhane', 'hospital', 'antares', 'gulhane'], need: 3 },
  { id: 'sanatoryum', name: 'Sanatoryum İnişi', blurb: 'Tepeden başla, frenleri unut.', via: ['sanatoryum', 'Şehitler', 'Kuyubaşı', 'belediye'], need: 4 },
  { id: 'aktepe', name: 'Aktepe Virajları', blurb: 'Dar sokaklar, keskin köşeler.', via: ['Aktepe', 'Dutluk'], need: 5 },
  { id: 'forum-kosusu', name: 'Forum Koşusu', blurb: 'Aşık Veysel’den kuzeye, Forum’un önüne.', via: ['veysel', 'forum'], need: 6 },
  { id: 'cevre-yolu', name: 'Çevre Yolu Maratonu', blurb: 'Şehrin kuzey sınırı. Motorun sonunu göreceksin.', via: [{ x: -1500, z: -2700 }, { x: 512, z: -2969 }, { x: 2589, z: -2810 }], need: 7 },
  { id: 'buyuk-tur', name: 'Büyük Keçiören Turu', blurb: 'İlçenin dört köşesi tek yarışta.', via: ['festival', 'Dutluk', 'sanatoryum', VEYSEL, 'antares', 'gulhane', KALE], need: 9 }
];

/** mm:ss.d — the only time format the game ever needs. */
export function formatTime(t) {
  if (!Number.isFinite(t)) return '--:--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

/** Turns a race's list of places into a line and gates; null if undrivable. */
export function prepareRace(def, net) {
  const via = def.via.map((v) => (typeof v === 'string' ? place(v) : v));
  if (via.some((v) => !v)) return null;
  const course = buildCourse(net, via);
  if (!course || course.length < 500) return null;
  const L = course.length;
  const n = Math.max(3, Math.min(36, Math.round(L / 460)));
  const gates = [];
  for (let i = 1; i <= n; i++) {
    const p = course.at(i === n ? L - 2 : (L * i) / n);
    gates.push({ x: p.x, y: p.y, z: p.z, dx: p.dx, dz: p.dz, hw: p.hw, s: i === n ? L - 2 : (L * i) / n, name: p.name });
  }
  const start = course.at(4);
  // what an ordinary good lap would take, for races against the clock
  let par = 0;
  for (let i = 1; i < course.line.length; i++) par += (course.line[i].s - course.line[i - 1].s) / Math.min(course.line[i].v * 1.05, 34);
  return { def, course, gates, start: { x: start.x, z: start.z, yaw: Math.atan2(start.dx, start.dz) }, length: L, par };
}

// ---------------------------------------------------------------- the gates

const H = 6.4;

/**
 * The two gates that are ever on screen: the one you are driving at and the
 * one after it. Each is a pair of leaning flags with a kilim edge, and a
 * chevron of light on the road between them.
 */
export class RaceGates {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    const tex = flagTexture();
    const tex2 = flagTexture(true);
    this.pair = [1, 0.45].map((a) => {
      const g = new THREE.Group();
      const cloth = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.3, opacity: 1, side: THREE.DoubleSide, fog: false });
      cloth.color.setScalar(a * 1.5);
      const geo = new THREE.PlaneGeometry(1.7, H, 1, 10);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getY(i) / H + 0.5) * 2.2) * 0.4);
      const l = new THREE.Mesh(geo, cloth);
      const other = cloth.clone();
      other.map = tex2;
      const r = new THREE.Mesh(geo, other);
      l.position.y = r.position.y = H / 2;
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
        map: chevronTexture(), color: new THREE.Color(2.4, 1.25, 0.2), transparent: true, opacity: a, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -4
      }));
      g.add(l, r, glow);
      g.traverse((o) => { o.frustumCulled = false; o.renderOrder = 4; });
      this.group.add(g);
      return { g, l, r, glow };
    });
    this.t = 0;
  }

  show() { this.group.visible = true; }

  hide() { this.group.visible = false; }

  update(dt, gates, index, ground) {
    this.t += dt;
    this.pair.forEach((G, i) => {
      const c = gates[index + i];
      G.g.visible = !!c;
      if (!c) return;
      const half = c.hw + 1.1;
      const y = ground.heightAt(c.x, c.z, c.y + 0.5);
      G.g.position.set(c.x, y, c.z);
      G.g.rotation.y = Math.atan2(c.dx, c.dz);
      G.l.position.x = half;
      G.r.position.x = -half;
      G.l.rotation.y = Math.PI;
      G.r.rotation.y = Math.PI;
      G.r.scale.x = -1;
      G.glow.scale.set(c.hw * 1.5, 1, 9);
      G.glow.position.set(0, 0.12, -6 + ((this.t * 5) % 3));
      if (!i) G.glow.material.opacity = 0.55 + Math.sin(this.t * 6) * 0.25;
    });
  }
}

function flagTexture(turned = false) {
  const c = document.createElement('canvas');
  c.width = 96; c.height = 384;
  const g = c.getContext('2d');
  // a feather flag: straight mast, belly of cloth
  g.beginPath();
  g.moveTo(4, 384); g.lineTo(4, 40); g.quadraticCurveTo(10, 0, 50, 4); g.quadraticCurveTo(98, 12, 92, 90);
  g.lineTo(76, 330); g.lineTo(10, 344); g.lineTo(10, 384); g.closePath();
  g.fillStyle = '#f5a81c';
  g.fill();
  g.save();
  g.clip();
  g.fillStyle = '#d9263e';
  g.fillRect(0, 0, 100, 60);
  g.fillStyle = '#14110f';
  for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(i * 16 - 8, 60); g.lineTo(i * 16, 74); g.lineTo(i * 16 + 8, 60); g.fill(); }
  g.fillRect(0, 0, 7, 384);
  // the flag across the road is this one seen from behind: write it backwards
  if (turned) { g.translate(100, 0); g.scale(-1, 1); }
  g.translate(50, 320);
  g.rotate(-Math.PI / 2);
  g.font = "800 italic 58px 'TG Condensed', Impact, sans-serif";
  g.textBaseline = 'middle';
  g.fillText('TAM GAZ', 0, -4);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function chevronTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff';
  g.lineWidth = 13;
  for (let i = 0; i < 3; i++) {
    g.globalAlpha = 1 - i * 0.3;
    g.beginPath();
    g.moveTo(12, 52 + i * 36); g.lineTo(64, 18 + i * 36); g.lineTo(116, 52 + i * 36);
    g.stroke();
  }
  return new THREE.CanvasTexture(c);
}

// --------------------------------------------------------------- a live run

const COUNT_IN = 3.9;

/** One attempt at one race: the clock, the gates, and how far along you are. */
export class RaceSession {
  constructor(prepared) {
    this.race = prepared;
    this.course = prepared.course;
    this.index = 0;
    this.time = 0;
    this.countdown = COUNT_IN;
    this.state = 'countdown';   // countdown · running · done
    this.s = 0;                 // metres along the course
    this.off = 0;               // and metres away from it
    this.missed = 0;
    this._tick = Math.ceil(COUNT_IN);
  }

  get gate() { return this.race.gates[this.index]; }

  get running() { return this.state === 'countdown' || this.state === 'running'; }

  /** @returns {null|'tick'|'go'|'gate'|'miss'|'finish'} what just happened */
  update(dt, x, z) {
    if (this.state === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) { this.state = 'running'; return 'go'; }
      const t = Math.ceil(this.countdown);
      if (t !== this._tick) { this._tick = t; return 'tick'; }
      return null;
    }
    if (this.state !== 'running') return null;
    this.time += dt;
    const at = this.course.progress(x, z, this.s);
    this.s = at.off < 60 ? at.s : this.s;
    this.off = at.off;
    const g = this.gate;
    const ahead = (x - g.x) * g.dx + (z - g.z) * g.dz;
    const aside = Math.abs((x - g.x) * g.dz - (z - g.z) * g.dx);
    // the last one only wants to be reached: there may be nowhere to go past it
    if (this.index === this.race.gates.length - 1 && ahead > -3 && at.s > this.race.length - 8 && aside < g.hw + 6) { this.index++; this.state = 'done'; return 'finish'; }
    // stayed on the street and went past it: a clipped corner is not a miss
    const past = at.s > g.s + 0.5 && at.s < g.s + 60 && at.off < g.hw + 4.5;
    if (!past) {
      if (ahead < 0 || ahead > 26) return null;
      if (aside > g.hw + 3.2) return aside < 46 ? this._miss() : null;
    }
    this._said = false;
    this.index++;
    if (this.index >= this.race.gates.length) { this.state = 'done'; return 'finish'; }
    return 'gate';
  }

  _miss() {
    if (this._said) return null;
    this._said = true;
    return 'miss';
  }
}
