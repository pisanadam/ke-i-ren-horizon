import { makeRng } from './util/math.js';

/**
 * The car radio.
 *
 * No recordings: every bar is played live by a handful of oscillators. The
 * tunes are made up on the spot too — a melody is drawn from the station's
 * scale every eight bars, over a drum pattern and a bass line that stay put
 * long enough to nod along to.
 */
const STATIONS = [
  // Hicaz, the scale with the wide step in it, over a darbuka
  { name: 'Radyo Tiftik 06.4', bpm: 124, root: 50, scale: [0, 1, 4, 5, 7, 8, 10], bass: [0, 0, 5, 1], drum: 'darbuka', lead: 'saz', swing: 0.06, seed: 6 },
  { name: 'Gece Vardiyası FM', bpm: 104, root: 45, scale: [0, 2, 3, 5, 7, 8, 10], bass: [0, 5, 3, 4], drum: 'makine', lead: 'uzay', swing: 0, seed: 41 },
  // nine beats to the bar, counted 2-2-2-3
  { name: 'Dokuz Sekizlik', bpm: 150, root: 52, scale: [0, 2, 3, 5, 7, 9, 10], bass: [0, 3, 6, 0], drum: 'dokuz', lead: 'saz', swing: 0.03, seed: 9, steps: 18 }
];

const hz = (n) => 440 * 2 ** ((n - 69) / 12);

export class Radio {
  constructor(audio) {
    this.audio = audio;
    this.at = 0;
    this.level = 0.5;
    try { this.at = Math.max(0, Math.min(STATIONS.length, +(localStorage.getItem('kecioren-radyo') ?? 0) || 0)); } catch { /* fine */ }
  }

  start() {
    const { ctx } = this.audio;
    if (!ctx || this.out) return;
    this.out = ctx.createGain();
    this.out.connect(this.audio.master);
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 15000;
    this.lp.connect(this.out);
    // a bit of room
    const d = ctx.createDelay(1);
    d.delayTime.value = 0.29;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    this.send = ctx.createGain();
    this.send.gain.value = 0.3;
    this.send.connect(d); d.connect(fb); fb.connect(d); d.connect(this.lp);
    const n = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const a = n.getChannelData(0);
    for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
    this.noise = n;
    this.setLevel(this.level);
    this._tune();
    this.timer = setInterval(() => this._ahead(), 90);
  }

  setLevel(v) {
    this.level = v;
    if (this.out) this.out.gain.setTargetAtTime(v * 0.34 * (this.quiet ? 0.25 : 1), this.audio.ctx.currentTime, 0.12);
  }

  /** Turned down behind the pause screen and the maps. */
  duck(on) { if (on !== this.quiet) { this.quiet = on; this.setLevel(this.level); } }

  next() {
    this.at = (this.at + 1) % (STATIONS.length + 1);
    try { localStorage.setItem('kecioren-radyo', String(this.at)); } catch { /* fine */ }
    this._tune();
    return this.at < STATIONS.length ? STATIONS[this.at].name : 'Radyo kapalı';
  }

  _tune() {
    this.st = STATIONS[this.at] || null;
    this.step = 0;
    this.bar = 0;
    this.when = (this.audio.ctx?.currentTime ?? 0) + 0.15;
    if (this.st) this.rng = makeRng(this.st.seed * 977 + Math.floor(performance.now()));
  }

  _ahead() {
    const { ctx } = this.audio;
    if (!this.st || ctx.state !== 'running' || this.level <= 0) { this.when = ctx.currentTime + 0.1; return; }
    if (this.when < ctx.currentTime) this.when = ctx.currentTime + 0.05;
    while (this.when < ctx.currentTime + 0.25) {
      this._play(this.step, this.when);
      const s = 60 / this.st.bpm / (this.st.steps ? 2 : 4);
      this.when += s * (1 + (this.step % 2 ? -this.st.swing : this.st.swing));
      if (++this.step >= (this.st.steps || 16)) { this.step = 0; this.bar++; }
    }
  }

  _phrase() {
    const { rng, st } = this;
    const n = st.steps || 16;
    const p = [];
    let at = 4 + Math.floor(rng() * 4);
    for (let b = 0; b < 2; b++) {
      for (let i = 0; i < n; i++) {
        const strong = i % 4 === 0;
        if (rng() < (strong ? 0.82 : i % 2 ? 0.28 : 0.58)) {
          at += Math.round((rng() - 0.5) * (strong ? 5 : 2.6));
          at = Math.max(0, Math.min(11, at));
          p.push({ i: i + b * n, d: at, orn: rng() < 0.22 });
        }
      }
    }
    p[p.length - 1].d = 7;                         // home
    return p;
  }

  _play(i, t) {
    const { st, bar } = this;
    const n = st.steps || 16;
    if (i === 0 && bar % 8 === 0) this.tune = this._phrase();
    const root = st.root + st.scale[st.bass[Math.floor(bar / 2) % 4] % 7] - (st.bass[Math.floor(bar / 2) % 4] > 4 ? 12 : 0);
    const full = bar % 16 >= 2;
    if (st.drum === 'dokuz') {
      if ([0, 8].includes(i)) this._dum(t, 1);
      if ([4, 12, 16].includes(i)) this._tek(t, 0.9);
      if ([2, 6, 10, 14, 15, 17].includes(i)) this._tek(t, 0.28);
      if (full && [0, 4, 8, 12].includes(i)) this._bass(t, root, 0.2);
    } else if (st.drum === 'darbuka') {
      if (i % 4 === 0) this._kick(t, full ? 0.9 : 0.5);
      if ([0, 6].includes(i)) this._dum(t, 0.8);
      if ([3, 10, 12].includes(i)) this._tek(t, 0.8);
      if (i % 2) this._tek(t, 0.16);
      if (full && i % 4 === 2) this._bass(t, root, 0.13);
      if (full && [7, 15].includes(i)) this._bass(t, root + 12, 0.08);
    } else {
      if (i % 8 === 0 || i === 10) this._kick(t, 1);
      if (i % 8 === 4) this._snare(t);
      if (i % 2 === 0) this._hat(t, i % 4 === 2 ? 0.2 : 0.1);
      if (full) this._bass(t, root + (i % 4 === 3 ? 12 : 0), 0.12);
      if (i === 0) this._pad(t, root + 24, (60 / st.bpm) * 4);
    }
    if (!full) return;
    const at = i + (bar % 2) * n;
    if (bar % 8 < 6 || st.drum !== 'makine') {
      for (const p of this.tune) {
        if (p.i !== at) continue;
        const note = st.root + 12 + st.scale[p.d % 7] + 12 * Math.floor(p.d / 7);
        if (st.lead === 'saz') {
          if (p.orn) this._saz(t - 0.045 > 0 ? t - 0.045 : t, note + 1, 0.05);
          this._saz(t, note, 0.32);
          if (i % 4 === 0) this._saz(t + 0.012, note - 12, 0.25, 0.4);
        } else this._space(t, note);
      }
    }
  }

  // ---------------------------------------------------------- the players
  _env(node, t, peak, len, wet = 0) {
    const g = this.audio.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    node.connect(g);
    g.connect(this.lp);
    if (wet) g.connect(this.send);
  }

  _osc(type, f, t, len) {
    const o = this.audio.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.start(t);
    o.stop(t + len + 0.05);
    return o;
  }

  _filter(node, type, f, q = 1) {
    const b = this.audio.ctx.createBiquadFilter();
    b.type = type; b.frequency.value = f; b.Q.value = q;
    node.connect(b);
    return b;
  }

  _hiss(t, len) {
    const s = this.audio.ctx.createBufferSource();
    s.buffer = this.noise;
    s.start(t, Math.random() * 0.2, len + 0.02);
    return s;
  }

  _kick(t, k) {
    const o = this._osc('sine', 128, t, 0.28);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.09);
    this._env(o, t, 0.85 * k, 0.27);
  }

  _dum(t, k) {
    const o = this._osc('sine', 168, t, 0.24);
    o.frequency.exponentialRampToValueAtTime(92, t + 0.05);
    this._env(o, t, 0.6 * k, 0.24);
  }

  _tek(t, k) {
    this._env(this._filter(this._hiss(t, 0.07), 'bandpass', 3100, 2.4), t, 0.6 * k, 0.065);
    this._env(this._osc('triangle', 680, t, 0.05), t, 0.16 * k, 0.05);
  }

  _snare(t) {
    this._env(this._filter(this._hiss(t, 0.2), 'bandpass', 1900, 0.8), t, 0.55, 0.19, 1);
    this._env(this._osc('triangle', 190, t, 0.1), t, 0.3, 0.1);
  }

  _hat(t, k) { this._env(this._filter(this._hiss(t, 0.05), 'highpass', 8200), t, k, 0.045); }

  _bass(t, n, len) {
    const o = this._osc('sawtooth', hz(n - 12), t, len + 0.05);
    const f = this._filter(o, 'lowpass', 900, 7);
    f.frequency.setValueAtTime(1100, t);
    f.frequency.exponentialRampToValueAtTime(190, t + len);
    this._env(f, t, 0.42, len + 0.05);
  }

  /** A long-necked lute, near enough: bright pluck, two strings not quite in tune. */
  _saz(t, n, len, k = 1) {
    for (const d of [-0.05, 0.06]) {
      const o = this._osc('sawtooth', hz(n + 12 + d), t, len);
      const f = this._filter(o, 'bandpass', 2300, 1.1);
      f.frequency.setValueAtTime(4200, t);
      f.frequency.exponentialRampToValueAtTime(900, t + len);
      this._env(f, t, 0.17 * k, len, 1);
    }
  }

  _space(t, n) {
    for (const d of [-0.08, 0.08]) this._env(this._filter(this._osc('square', hz(n + 12 + d), t, 0.4), 'lowpass', 2600, 2), t, 0.075, 0.4, 1);
  }

  _pad(t, n, len) {
    for (const d of [0, 3, 7, 12]) {
      const g = this.audio.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.045, t + len * 0.3);
      g.gain.linearRampToValueAtTime(0.0001, t + len * 1.05);
      this._filter(this._osc('sawtooth', hz(n + d) * (1 + (Math.random() - 0.5) * 0.006), t, len * 1.05), 'lowpass', 1300, 0.7).connect(g);
      g.connect(this.lp);
    }
  }
}
