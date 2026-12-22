import { clamp, lerp } from '../util/math.js';
import { drawBadge } from './icons.js';

const nf = new Intl.NumberFormat('tr-TR');
export const money = (n) => `${nf.format(Math.round(n))} ₺`;

/** Sets text only when it changed: the browser lays the page out for less. */
function put(el, text) {
  if (el.__t === text) return;
  el.__t = text;
  el.textContent = text;
}

/** Everything written over the picture while you drive. */
export class Hud {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.gauge = $('gauge');
    this.ctx = this.gauge.getContext('2d');
    this.el = {
      speed: $('speed'), unit: $('unit'), gear: $('gear'), hull: $('hull'), clock: $('clock'), perf: $('perf'), street: $('plate-street'),
      area: $('plate-area'), plate: $('plate'), toast: $('toast'), banner: $('banner'),
      skill: $('skill'), pot: $('skill-pot'), mult: $('skill-mult'), fuse: $('skill-fuse'), tricks: $('skill-tricks'),
      zone: $('zone'), zoneName: $('zone-name'), zoneValue: $('zone-value'), zoneStars: [...$('zone-stars').children], zoneBar: $('zone-bar'),
      rank: $('rank'), level: $('rank-level'), xp: $('rank-xp'), money: $('rank-money')
    };
    this._rev = 0;
    this._speed = 0;
    this._toastTimer = 0;
    this._queue = [];
    this._cash = null;
    this.mph = false;
    this._size();
    window.addEventListener('resize', () => this._size());
  }

  _size() {
    const r = this.gauge.getBoundingClientRect();
    this._dpr = Math.min(2, window.devicePixelRatio || 1);
    this._w = r.width || 300;
    this._h = r.height || 30;
    this.gauge.width = Math.round(this._w * this._dpr);
    this.gauge.height = Math.round(this._h * this._dpr);
  }

  showToast(text, seconds = 2.4) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('show');
    this._toastTimer = seconds;
  }

  /** The enamel plate. */
  setPlace(street, area) {
    const e = this.el;
    if (e.street.__t !== street) {
      put(e.street, street);
      e.plate.classList.remove('new');
      void e.plate.offsetWidth;
      e.plate.classList.add('new');
    }
    put(e.area, area);
  }

  setRank(profile) {
    const e = this.el;
    put(e.level, String(profile.level));
    e.xp.style.width = `${Math.round(profile.progress * 100)}%`;
    this._cashTo = profile.money;
    if (this._cash === null) { this._cash = profile.money; put(e.money, money(this._cash)); }
  }

  // ------------------------------------------------------------- the banner
  /**
   * @param {{kind?:string, small:string, big:string, note?:string, stars?:number, level?:boolean, secs?:number}} b
   */
  banner(b) {
    this._queue.push(b);
    if (!this._ban) this._nextBanner();
  }

  _nextBanner() {
    const b = this._queue.shift();
    if (!b) return;
    const d = document.createElement('div');
    d.className = `ban${b.level ? ' level' : ''}`;
    if (b.kind) {
      const c = document.createElement('canvas');
      c.width = c.height = 152;
      drawBadge(c.getContext('2d'), b.kind, 76, 76, 70, { done: !!b.done });
      d.append(c);
    }
    const t = document.createElement('div');
    const s = document.createElement('small');
    s.textContent = b.small;
    const h = document.createElement('b');
    h.textContent = b.big;
    t.append(s, h);
    if (b.stars !== undefined) {
      const w = document.createElement('div');
      w.className = 'stars';
      for (let i = 0; i < 3; i++) { const k = document.createElement('i'); if (i < b.stars) k.className = 'on'; w.append(k); }
      t.append(w);
    }
    if (b.note) { const p = document.createElement('p'); p.textContent = b.note; t.append(p); }
    d.append(t);
    this.el.banner.append(d);
    this._ban = { d, t: b.secs ?? 2.9 };
  }

  clearBanners() {
    this._queue.length = 0;
    this._ban?.d.remove();
    this._ban = null;
  }

  // -------------------------------------------------------------- the chain
  setSkill(sk) {
    const e = this.el;
    if (this._skillHold > 0) return;
    e.skill.classList.toggle('hidden', !sk.active);
    e.skill.classList.remove('won', 'lost');
    if (!sk.active) { if (e.tricks.firstChild) e.tricks.innerHTML = ''; return; }
    put(e.pot, nf.format(Math.round(sk.pot + (sk.live?.[1] ?? 0))));
    put(e.mult, `×${sk.mult.toLocaleString('tr-TR')}`);
    e.fuse.style.transform = `scaleX(${sk.live ? 1 : sk.fuse.toFixed(3)})`;
    const live = sk.live ? `${sk.live[0]} ${nf.format(Math.round(sk.live[1]))}` : '';
    let l = e.tricks.querySelector('.live');
    if (live && !l) { l = document.createElement('div'); l.className = 'live'; e.tricks.prepend(l); }
    if (l) { if (live) put(l, live); else l.remove(); }
  }

  trick(label, points) {
    const e = this.el;
    this._skillHold = 0;
    const d = document.createElement('div');
    d.textContent = `${label} +${nf.format(points)}`;
    const l = e.tricks.querySelector('.live');
    if (l) l.after(d); else e.tricks.prepend(d);
    while (e.tricks.children.length > 4) e.tricks.lastChild.remove();
  }

  /** The chain ends: paid out, or gone. */
  endSkill(won, total) {
    const e = this.el;
    e.skill.classList.remove('hidden');
    e.skill.classList.add(won ? 'won' : 'lost');
    put(e.pot, won ? `+${nf.format(total)}` : nf.format(total));
    put(e.mult, won ? '' : 'GİTTİ');
    e.fuse.style.transform = 'scaleX(0)';
    e.tricks.innerHTML = '';
    this._skillHold = 1.3;
  }

  /** The panel for a speed or drift stretch; null puts it away. */
  setZone(a, unit) {
    const e = this.el;
    e.zone.classList.toggle('hidden', !a);
    if (!a) return;
    put(e.zoneName, a.e.name);
    put(e.zoneValue, `${nf.format(Math.round(a.value || 0))} ${unit}`);
    e.zoneStars.forEach((s, i) => s.classList.toggle('on', i < (a.stars || 0)));
    e.zoneBar.style.width = `${Math.round((a.part || 0) * 100)}%`;
  }

  // -------------------------------------------------------------- every frame
  update(dt, v, info) {
    const e = this.el;
    if (this._toastTimer > 0 && (this._toastTimer -= dt) <= 0) e.toast.classList.remove('show');
    if (this._skillHold > 0) this._skillHold -= dt;
    if (this._ban && (this._ban.t -= dt * (this._queue.length ? 1.6 : 1)) <= 0) {
      const { d } = this._ban;
      this._ban = null;
      d.classList.add('out');
      setTimeout(() => d.remove(), 320);
      this._nextBanner();
    }
    if (this._cashTo !== undefined && this._cash !== this._cashTo) {
      const gap = this._cashTo - this._cash;
      this._cash = Math.abs(gap) < 4 ? this._cashTo : this._cash + gap * Math.min(1, dt * 7);
      put(e.money, money(this._cash));
    }

    const kmh = Math.abs(v.speedKmh);
    this._speed = lerp(this._speed, kmh, 1 - Math.exp(-14 * dt));
    this._rev = lerp(this._rev, v.rpm, 1 - Math.exp(-16 * dt));
    const rev = clamp((this._rev - 700) / 6500, 0, 1);
    put(e.speed, String(Math.round(this._speed * (this.mph ? 0.6214 : 1))));
    put(e.unit, this.mph ? 'mph' : 'km/s');
    put(e.gear, v.gear === -1 ? 'R' : String(v.gear));
    e.gear.classList.toggle('hot', rev > 0.93);
    const hurt = clamp(v.damage || 0, 0, 1);
    e.hull.classList.toggle('on', hurt > 0.04);
    e.hull.firstElementChild.style.width = `${Math.round(hurt * 100)}%`;
    put(e.clock, info.clock);
    if (!e.perf.classList.contains('hidden')) {
      put(e.perf, `${info.fps} fps · oyun ${info.msUpdate.toFixed(1)} ms · çizim ${info.msDraw.toFixed(1)} ms · ${info.calls} çağrı`);
    }
    this._revs(rev);
  }

  /** The rev counter: a run of leaning bars that climb. */
  _revs(rev) {
    const g = this.ctx;
    const n = 30;
    const lit = Math.round(rev * n);
    if (lit === this._lit) return;
    this._lit = lit;
    g.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    g.clearRect(0, 0, this._w, this._h);
    const w = this._w - 8;
    const s = w / n;
    for (let i = 0; i < n; i++) {
      const h = this._h * (0.42 + 0.58 * (i / n) ** 1.3);
      const x = i * s + 1;
      g.beginPath();
      g.moveTo(x, this._h); g.lineTo(x + h * 0.22, this._h - h); g.lineTo(x + h * 0.22 + s * 0.68, this._h - h); g.lineTo(x + s * 0.68, this._h);
      g.closePath();
      g.fillStyle = i < lit ? (i > n * 0.86 ? '#ff4a5f' : i > n * 0.66 ? '#f5a81c' : '#f7f1e5') : 'rgba(20,17,15,0.5)';
      g.fill();
    }
  }
}
