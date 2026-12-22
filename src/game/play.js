import { FESTIVAL } from '../world/mapData.js';
import { Skills } from './skills.js';
import { Events, KIND_NAME } from './events.js';
import { Rivals } from './rivals.js';
import { Discovery } from './profile.js';
import { RACES, prepareRace, RaceGates, RaceSession, formatTime } from './race.js';
import { money } from '../ui/hud.js';

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat('tr-TR');
/** What each finishing place is worth, as a share of the win. */
const SHARE = [1, 0.72, 0.55, 0.42, 0.34, 0.28];
const PLACE = ['BİRİNCİ', 'İKİNCİ', 'ÜÇÜNCÜ', 'DÖRDÜNCÜ', 'BEŞİNCİ', 'ALTINCI'];

/**
 * The festival's rules: races and rivals, tricks and their pot, cameras and
 * goats, streets seen for the first time, and what all of it earns.
 */
export class Play {
  constructor(g) {
    this.g = g;
    this.profile = g.profile;
    this.skills = new Skills();
    g.skills = this.skills;
    this.discovery = new Discovery(g.network, g.profile);
    this.events = new Events(g);
    this.rivals = new Rivals(g.scene, g.ground);
    this.gates = new RaceGates(g.scene);
    this.race = null;
    this.plan = [];                 // every race, ready to drive
    this._marks = null;
    this._roadT = 0;
    this._edge = -1;

    const { hud, profile } = g;
    hud.setRank(profile);
    profile.addEventListener('change', () => { hud.setRank(profile); this._marks = null; });
    profile.addEventListener('level', (e) => {
      const fresh = RACES.filter((r) => r.need === e.detail.level).map((r) => r.name);
      hud.banner({ level: true, small: 'Seviye atladın', big: `SEVİYE ${e.detail.level}`, note: `+${money(e.detail.gift)}${fresh.length ? ` · Yeni yarış: ${fresh.join(', ')}` : ''}`, secs: 3.6 });
      g.audio.fanfare(1);
    });

    this.skills.onTrick = (l, p) => hud.trick(l, p);
    this.skills.onBank = (t) => {
      hud.endSkill(true, t);
      if (t > 150) profile.earn(t * 0.1, t * 0.5);
      if (t > profile.d.best) { if (profile.d.best > 1500) hud.banner({ small: 'En iyi zincirin', big: nf.format(t), kind: 'drift' }); profile.d.best = t; }
      g.audio.blip(1040, 0.12, 0.05);
    };
    this.skills.onLost = (t) => { hud.endSkill(false, t); g.audio.blip(170, 0.25, 0.07); };

    this.events.onStart = (e) => { hud.showToast(e.kind === 'hiz' ? 'Gaza bas! Ortalama hız ölçülüyor' : 'Yan yan git! Puan sayılıyor', 2.2); g.audio.blip(880, 0.15, 0.07); };
    this.events.onLeave = () => hud.showToast('Bölgeden çıktın', 1.6);
    this.events.onResult = (r) => this._result(r);
    this.rivals.onBump = (k) => { g.audio.thud(k); g.rig.addShake(k * 0.5 * g.shakeScale); };

    $('rr-next').addEventListener('click', () => this.closeResult());
    $('rr-again').addEventListener('click', () => { const r = this._last; this.closeResult(); if (r) this.startRace(r); });
    $('races-close').addEventListener('click', () => this.closeRaces());
    $('races-quit').addEventListener('click', () => { this.abortRace('Yarış bırakıldı'); this.closeRaces(); });
  }

  /** Lays every course out; done behind the loading bar. */
  prepare() {
    for (const def of RACES) {
      const r = prepareRace(def, this.g.network);
      if (r) this.plan.push(r);
    }
  }

  open(def) { return this.profile.free || this.profile.level >= def.need; }

  // ----------------------------------------------------------------- markers
  /** Everything with a badge, for the maps. */
  markers() {
    if (this._marks) return this._marks;
    const d = this.profile.d;
    const out = [{ kind: 'festival', x: FESTIVAL.x, z: FESTIVAL.z, name: FESTIVAL.name, line: 'Festival alanı', big: true, done: true }];
    if (d.home) out.push({ kind: 'ev', x: d.home.x, z: d.home.z, name: d.home.name, line: d.home.area ? `Evin · ${d.home.area}` : 'Evin', big: true, done: true });
    for (const r of this.plan) {
      const ok = this.open(r.def);
      const best = d.races[r.def.id];
      out.push({
        kind: 'yaris', x: r.start.x, z: r.start.z, name: r.def.name, done: best?.place === 1,
        line: ok ? `${(r.length / 1000).toFixed(1).replace('.', ',')} km · ${r.def.blurb}` : `Seviye ${r.def.need} olunca açılır`,
        start: ok ? () => this.startRace(r) : null, startLabel: 'YARIŞA GİR'
      });
    }
    for (const e of this.events.list) {
      const done = this.events.done(e);
      if (e.kind === 'pano' && done) continue;
      out.push({ kind: e.kind, x: e.x, z: e.z, name: e.name, line: e.line, minor: true, done });
    }
    return (this._marks = out);
  }

  // ------------------------------------------------------------------ events
  _result(r) {
    const { hud, audio, rig, post } = this.g;
    if (r.board) {
      hud.banner({ kind: 'pano', done: true, small: r.e.name, big: 'KEÇİ DEVRİLDİ', note: `${r.count}/${r.total} pano · +${money(2500)}` });
      this.profile.earn(300, 2500);
      audio.crash(0.6, 'park');
      rig.addShake(0.4);
      if (r.count === r.total) hud.banner({ level: true, small: 'Bütün mahallelerin keçileri', big: 'KEÇİ SULTANI', note: `+${money(100000)}` });
      if (r.count === r.total) this.profile.earn(3000, 100000);
      return;
    }
    if (r.e.kind === 'radar') { post.flash = 0.75; audio.shutter(); }
    const pay = r.more * 350 + r.stars * 40 + 40;
    this.profile.earn(pay, r.more * 2500 + r.stars * 250);
    hud.banner({
      kind: r.e.kind, small: r.e.name, big: `${nf.format(r.value)} ${r.unit}`, stars: r.stars,
      note: r.more ? `Yeni yıldız · +${money(r.more * 2500 + r.stars * 250)}` : r.record ? 'Yeni rekorun' : `Rekorun ${nf.format(r.best)} ${r.unit}`
    });
    audio.stars(r.stars);
    this._marks = null;
  }

  // ------------------------------------------------------------------- races
  openRaces() {
    const list = $('race-list');
    list.innerHTML = '';
    for (const r of this.plan) {
      const best = this.profile.d.races[r.def.id];
      const ok = this.open(r.def);
      const b = document.createElement('button');
      b.className = 'race-item';
      b.disabled = !ok;
      const n = document.createElement('b');
      n.textContent = r.def.name;
      const s = document.createElement('span');
      s.textContent = ok ? `${(r.length / 1000).toFixed(1).replace('.', ',')} km` : `Seviye ${r.def.need}`;
      const p = document.createElement('p');
      p.textContent = r.def.blurb;
      const t = document.createElement('span');
      t.textContent = best ? `${best.place}. · ${formatTime(best.time)}` : '';
      b.append(n, s, p, t);
      b.addEventListener('click', () => { this.closeRaces(); this.startRace(r); });
      list.append(b);
    }
    $('races-quit').classList.toggle('hidden', !this.race);
    $('races').classList.remove('hidden');
  }

  closeRaces() {
    $('races').classList.add('hidden');
    this.g.input.clearActions();
  }

  /** Puts the field on the grid and starts the count. */
  async startRace(prepared, invited = false) {
    const { g } = this;
    if (g._travelling) return;
    this.closeResult();
    if (g.state === 'garage') await g.startDriving({ quiet: true });
    if (g.state === 'paused') g.resume();
    if (g.state === 'foot') g._enterCar();
    if (g.state !== 'driving') return;
    this.abortRace(null);
    this._board = [];
    this._boardId = prepared.def.id;
    if (!invited) g.coop?.sendRaceStart(prepared.def.id);
    g.setWaypoint(null, true);
    g._repairCar();
    g.traffic.setClosed(true);
    this.skills.reset();

    const { course } = prepared;
    const slot = g.coop?.gridSlot?.() ?? 0;
    const p = course.at(Math.max(4, 20 - slot * 7));
    const lane = Math.min(1.9, p.hw * 0.42) * (slot % 2 ? -1 : 1);
    const x = p.x - p.dz * lane;
    const z = p.z + p.dx * lane;
    const yaw = Math.atan2(p.dx, p.dz);
    await g._behindCurtain(x, z, prepared.def.name, () => {
      g.vehicle.reset(x, z, yaw, p.y + 0.5);
      g.rig.snapTo(g.vehicle);
    });
    if (g.state !== 'driving') { g.traffic.setClosed(false); return; }
    const order = this.plan.indexOf(prepared);
    this.rivals.line(course, g.vehicle.spec, Math.min(1, 0.06 + order * 0.09 + (this.profile.d.races[prepared.def.id]?.wins || 0) * 0.08), 5, order + 1);
    this.rivals.setNight(g.skyEnv.lightsOn > 0.4);
    this.race = new RaceSession(prepared);
    this.race.dist = prepared.length;
    this.gates.show();
    this.gates.update(0, prepared.gates, 0, g.ground);
    document.body.classList.add('racing');
    $('race-hud').classList.remove('hidden');
    $('nav').classList.add('hidden');
    this._boardT = 0;
  }

  /** Ends an attempt early. A null message means "just clear". */
  abortRace(msg = 'Yarış iptal edildi') {
    if (!this.race) return;
    this.race = null;
    this.gates.hide();
    this.rivals.clear();
    this.g.traffic.setClosed(false);
    document.body.classList.remove('racing');
    $('race-hud').classList.add('hidden');
    $('race-count').classList.add('hidden');
    if (msg) this.g.hud.showToast(msg, 2.2);
  }

  /** A room-mate picked a race: an offer, not an order. */
  invite(id, who) {
    const r = this.plan.find((q) => q.def.id === id);
    if (!r || this.race) return;
    this._invite = { r, who, until: performance.now() + 14000 };
  }

  onRaceFinish(id, time, who) {
    if (this._boardId !== id) return;
    this._board.push({ name: who, time });
    this.g.hud.showToast(`${who} bitirdi · ${formatTime(time)}`, 3);
  }

  /** What E would do here, if anything: `{ text, act }`. */
  offer() {
    if (this.race || this.g.state !== 'driving') return null;
    const i = this._invite;
    if (i) {
      if (performance.now() > i.until) this._invite = null;
      else return { text: `E — ${i.who} yarışa çağırıyor: ${i.r.def.name}`, act: () => { this._invite = null; this.startRace(i.r, true); } };
    }
    const p = this.g.vehicle.position;
    for (const r of this.plan) {
      if (Math.hypot(r.start.x - p.x, r.start.z - p.z) > 17) continue;
      if (!this.open(r.def)) return { text: `${r.def.name} · seviye ${r.def.need} olunca açılır` };
      return { text: `E — yarışa gir: ${r.def.name}`, act: () => this.startRace(r) };
    }
    return null;
  }

  _raceStep(dt) {
    const { race, g } = this;
    if (!race) return;
    const v = g.vehicle;
    if (v.dead) { this.abortRace('Araç hurdaya çıktı, yarış bitti'); return; }
    const p = v.position;
    const was = race.state;
    const ev = race.update(dt, p.x, p.z);
    race.dist = Math.max(0, race.race.length - race.s);
    const count = $('race-count');
    if (was === 'countdown') {
      const n = Math.ceil(race.countdown);
      if (ev === 'tick' && n <= 3 && n > 0) {
        count.innerHTML = `<b>${n}</b>`;
        count.classList.remove('hidden');
        g.audio.blip(520, 0.16, 0.09);
      } else if (ev === 'go') {
        count.innerHTML = '<b>GAZ!</b>';
        g.audio.blip(1040, 0.4, 0.11);
        this._goHide = 0.8;
      }
      // held on the line until the lights go
      if (race.state === 'countdown') { v.velocity.x *= 0.2; v.velocity.z *= 0.2; }
    }
    if (this._goHide > 0 && (this._goHide -= dt) <= 0) count.classList.add('hidden');
    this.rivals.update(dt, race.state === 'running', { s: race.s, vehicle: v }, race.time);
    if (ev === 'gate') g.audio.blip(860, 0.14, 0.07);
    if (ev === 'miss') g.hud.showToast('Kapıyı kaçırdın! Geri dön', 2);
    if (race.off > 45 && race.state === 'running') {
      this._lostT = (this._lostT || 0) + dt;
      if (this._lostT > 1.2) { this._lostT = -4; g.hud.showToast('Yoldan çıktın · R ile son kapıya dön', 2.6); }
    } else this._lostT = 0;
    if (ev === 'finish') { this._finish(); return; }
    this.gates.update(dt, race.race.gates, race.index, g.ground);
    this._hud(dt);
  }

  /** R during a race: back to the last gate, facing the right way. */
  recover() {
    const { race, g } = this;
    if (!race || race.state !== 'running') return false;
    const last = race.race.gates[race.index - 1];
    const p = race.course.at(last ? last.s : 20);
    g._repairCar();
    g.vehicle.reset(p.x, p.z, Math.atan2(p.dx, p.dz), p.y + 0.4);
    race.s = last ? last.s : 20;
    g.rig.snapTo(g.vehicle);
    this.skills.reset();
    return true;
  }

  /** Everybody, first to last. */
  _order() {
    const { race } = this;
    const rows = this.rivals.cars.map((c) => ({ name: c.name, left: c.done ? -1000 + c.time : race.race.length - c.s, done: c.done }));
    for (const r of this.g.coop?.racers(race.race.def.id) ?? []) rows.push({ name: r.name, left: r.dist });
    for (const r of this._board) rows.push({ name: r.name, left: -1000 + r.time, done: true });
    rows.push({ name: 'Sen', left: race.dist, me: true });
    return rows.sort((a, b) => a.left - b.left);
  }

  _hud(dt) {
    const { race } = this;
    $('race-time').textContent = formatTime(race.time);
    this._boardT -= dt;
    if (this._boardT > 0) return;
    this._boardT = 0.25;
    const rows = this._order();
    const at = rows.findIndex((r) => r.me);
    race.place = at + 1;
    $('race-pos').textContent = at + 1;
    $('race-of').textContent = `/${rows.length}`;
    $('race-cp').textContent = `${race.index}/${race.race.gates.length} kapı`;
    const ol = $('race-board');
    ol.innerHTML = '';
    const from = Math.max(0, Math.min(rows.length - 6, at - 3));
    rows.slice(from, from + 6).forEach((r, i) => {
      const li = document.createElement('li');
      if (r.me) li.className = 'me';
      const b = document.createElement('b');
      b.textContent = from + i + 1;
      const s = document.createElement('span');
      s.textContent = r.name;
      li.append(b, s);
      ol.append(li);
    });
  }

  _finish() {
    const { race, g } = this;
    const { def, length } = race.race;
    const time = race.time;
    race.dist = 0;
    g.coop?.sendRaceFinish(def.id, time);
    const rows = [
      ...this.rivals.cars.map((c) => ({ name: c.name, time: c.done ? c.time : time + Math.max(0.4, (length - c.s) / Math.max(9, c.v * 0.9)) })),
      ...this._board, { name: 'Sen', time, me: true }
    ].sort((a, b) => a.time - b.time);
    const place = rows.findIndex((r) => r.me) + 1;
    const best = this.profile.d.races[def.id];
    const share = SHARE[Math.min(SHARE.length, place) - 1] * (best ? 1 : 1.5);
    const xp = Math.round((500 + length * 0.22) * share);
    const cash = Math.round(((4000 + length * 2.6) * share) / 50) * 50;
    this.profile.d.races[def.id] = {
      place: Math.min(best?.place ?? 99, place), time: Math.min(best?.time ?? Infinity, time), wins: (best?.wins || 0) + (place === 1 ? 1 : 0)
    };
    this._last = race.race;
    this.abortRace(null);

    $('rr-name').textContent = def.name;
    $('rr-place').textContent = PLACE[place - 1] || `${place}.`;
    const ol = $('rr-board');
    ol.innerHTML = '';
    rows.slice(0, 7).forEach((r, i) => {
      const li = document.createElement('li');
      if (r.me) li.className = 'me';
      for (const t of [`${i + 1}`, r.name, formatTime(r.time)]) { const s = document.createElement('span'); s.textContent = t; li.append(s); }
      ol.append(li);
    });
    $('rr-prize').textContent = `+${money(cash)} · +${nf.format(xp)} puan${!best ? ' · ilk bitiriş ödülü' : time < best.time ? ' · yeni rekorun' : ''}`;
    $('race-result').classList.remove('hidden');
    this.showing = true;
    this._resultT = 14;
    this.profile.earn(xp, cash);
    g.audio.fanfare(place === 1 ? 2 : place < 4 ? 1 : 0);
    if (place === 1) g.confetti?.();
  }

  closeResult() {
    if (!this.showing) return;
    this.showing = false;
    $('race-result').classList.add('hidden');
    this.g.input.clearActions();
  }

  // -------------------------------------------------------------- every frame
  update(dt) {
    const { g, skills } = this;
    const v = g.vehicle;
    if (this.showing && (this._resultT -= dt) <= 0) this.closeResult();
    this._raceStep(dt);
    if (!v.dead) {
      skills.update(dt, v, (fn) => { g.traffic.forEachActive(fn); this.rivals.cars.forEach(fn); });
      this.events.update(dt, v, !!this.race);
    } else if (skills.active) skills.lose();
    g.hud.setSkill(skills);
    const a = this.events.active;
    g.hud.setZone(a, a?.e.kind === 'hiz' ? 'km/s' : 'puan');

    // ---- streets seen for the first time
    this._roadT -= dt;
    if (this._roadT <= 0) {
      this._roadT = 0.22;
      const r = g.network.nearestRoad(v.position.x, v.position.z, v.position.y);
      if (r && r.dist < r.halfWidth + 1 && r.edge !== this._edge) {
        this._edge = r.edge;
        const name = this.discovery.visit(r.edge);
        if (name) {
          const n = this.discovery.names.size;
          this.profile.earn(20, 100);
          if (!this.race) g.hud.showToast(`Yeni sokak: ${name} · ${nf.format(n)}/${nf.format(this.discovery.total)}`, 2);
          if (n % 100 === 0) g.hud.banner({ kind: 'festival', done: true, small: 'Keşif', big: `${n} SOKAK`, note: `+${money(15000)}` });
          if (n % 100 === 0) this.profile.earn(500, 15000);
        }
      }
      this.profile.d.km += (v.speed * 0.22) / 1000;
    }
  }

  /** A line for the map screen. */
  get summary() {
    const e = this.events;
    return `${nf.format(this.discovery.names.size)}/${nf.format(this.discovery.total)} sokak · ` +
      `${this.profile.d.boards.length}/${e.goats.length} keçi · ${this.profile.starTotal}/${e.list.filter((x) => x.kind !== 'pano').length * 3} yıldız`;
  }
}

export { KIND_NAME };
