import { CARS } from '../vehicles/catalog.js';

/**
 * Everything a player has earned, and where it is kept.
 */

const KEY = 'kecioren-ilerleme';
const FIRST_CARS = ['hatchback', 'sedan', 'taksi'];
const FIRST_MONEY = 45000;

/**
 * One number for how quick a car is, 100 to 999, so any two can be compared
 * at a glance and races can find you opponents who are neither.
 */
export function power(spec) {
  const pull = Math.min(24, spec.power / spec.mass) / 24;
  const top = Math.min(400, spec.topSpeed * 3.6) / 400;
  const grip = Math.min(1.7, spec.grip) / 1.7;
  if (spec.grip <= 0) return 999;
  return Math.round(Math.min(998, 40 + 960 * (pull ** 0.6 * 0.46 + top * 0.34 + (grip ** 2) * 0.2)));
}

export function priceOf(car) {
  if (FIRST_CARS.includes(car.id)) return 0;
  if (car.id === 'bebek') return 150000;
  return Math.round(((power(car) / 100) ** 3.1 * 780) / 500) * 500;
}

/** What it takes to get from a level to the next. */
export const levelCost = (n) => 700 + n * 260;

export class Profile extends EventTarget {
  constructor() {
    super();
    this.d = {
      xp: 0, level: 1, money: FIRST_MONEY, owned: [...FIRST_CARS], stars: {}, boards: [], races: {},
      home: null, roads: '', best: 0, km: 0, startAt: 'festival'
    };
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (raw && typeof raw === 'object') Object.assign(this.d, raw);
    } catch { /* a spoiled save starts again rather than breaking the game */ }
    this.d.owned = this.d.owned.filter((id) => CARS.some((c) => c.id === id));
    for (const id of FIRST_CARS) if (!this.d.owned.includes(id)) this.d.owned.push(id);
    // closing the tab does not wait for a timer
    window.addEventListener('pagehide', () => { if (this._t) this.flush(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this._t) this.flush(); });
  }

  /** Written a moment later, so a busy second is one write and not thirty. */
  save() { this._t ||= setTimeout(() => this.flush(), 700); }

  flush() {
    clearTimeout(this._t);
    this._t = 0;
    try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch { /* private window */ }
  }

  _say(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  get level() { return this.d.level; }

  get money() { return this.d.money; }

  /** How far through the current level, 0 to 1. */
  get progress() { return this.d.xp / levelCost(this.d.level); }

  earn(xp, money = 0) {
    const d = this.d;
    d.xp += Math.round(xp);
    d.money += Math.round(money);
    while (d.xp >= levelCost(d.level)) {
      d.xp -= levelCost(d.level);
      d.level++;
      const gift = 6000 + d.level * 1500;
      d.money += gift;
      this._say('level', { level: d.level, gift });
    }
    this._say('change');
    this.save();
  }

  owns(id) { return this.free || this.d.owned.includes(id); }

  buy(car) {
    const p = priceOf(car);
    if (this.owns(car.id) || p > this.d.money) return false;
    this.d.money -= p;
    this.d.owned.push(car.id);
    this._say('change');
    this.flush();
    return true;
  }

  /** @returns {number} how many stars are new */
  stars(id, n, value) {
    const was = this.d.stars[id] || { n: 0, best: 0 };
    const more = Math.max(0, n - was.n);
    const record = value > was.best;
    if (more || record) {
      this.d.stars[id] = { n: Math.max(n, was.n), best: Math.max(value, was.best) };
      this.save();
    }
    return { more, record, best: Math.max(value, was.best) };
  }

  starsOf(id) { return this.d.stars[id]?.n || 0; }

  get starTotal() { return Object.values(this.d.stars).reduce((s, v) => s + v.n, 0); }
}

/** The streets that have been driven, one bit each. */
export class Discovery {
  constructor(network, profile) {
    this.net = network;
    this.profile = profile;
    const n = network.edges.length;
    this.bits = new Uint8Array(Math.ceil(n / 8));
    try {
      const raw = atob(profile.d.roads || '');
      if (raw.length === this.bits.length) for (let i = 0; i < raw.length; i++) this.bits[i] = raw.charCodeAt(i);
    } catch { /* start with a blank map */ }
    this.names = new Set();
    const all = new Set();
    this.path = new Path2D();
    const main = network.mainEdges();
    for (const e of network.edges) {
      if (e.name && main[e.id]) all.add(e.name);
      if (this.bits[e.id >> 3] & (1 << (e.id & 7))) this._draw(e);
    }
    this.total = all.size;
  }

  _draw(e) {
    if (e.name) this.names.add(e.name);
    e.path.forEach((p, i) => (i ? this.path.lineTo(p.x, p.z) : this.path.moveTo(p.x, p.z)));
  }

  /** @returns {string|null} the name of a street met for the first time */
  visit(id) {
    if (this.bits[id >> 3] & (1 << (id & 7))) return null;
    this.bits[id >> 3] |= 1 << (id & 7);
    const e = this.net.edges[id];
    const fresh = e.name && !this.names.has(e.name) ? e.name : null;
    this._draw(e);
    clearTimeout(this._t);
    this._t = setTimeout(() => {
      let s = '';
      for (const b of this.bits) s += String.fromCharCode(b);
      this.profile.d.roads = btoa(s);
      this.profile.save();
    }, 2500);
    return fresh;
  }
}

/** What a car's number is called: from a back street up to the ring road. */
const TIERS = [
  [0, 'MAHALLE', '#8fd9ac'], [430, 'SOKAK', '#10b7ac'], [540, 'CADDE', '#4aa3ff'],
  [650, 'BULVAR', '#f5a81c'], [750, 'OTOBAN', '#ff7a3c'], [850, 'EFSANE', '#ff5d74']
];
export function tierOf(pi) {
  let t = TIERS[0];
  for (const x of TIERS) if (pi >= x[0]) t = x;
  return { name: t[1], colour: t[2] };
}
