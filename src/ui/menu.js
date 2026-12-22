import { CARS } from '../vehicles/catalog.js';
import { MODS, defaultTune, loadTunes, saveTunes, option, tunedSpec } from '../vehicles/tuning.js';
import { power, priceOf, tierOf } from '../game/profile.js';
import { money } from './hud.js';

/** A wider palette than the catalogue's, offered on every car. */
const EXTRA_COLOURS = [
  0xffffff, 0xc9ced4, 0x8f959c, 0x4a4f56, 0x22262b, 0x0d0f12,
  0xd11f1f, 0x8a1f2f, 0xf0a500, 0xf5e663, 0x2f7a4a, 0x1b6b5a,
  0x1b4fa0, 0x2f6fae, 0x34d3ff, 0x6a3fa0, 0xd06aa8, 0x7a4a2a
];

const $ = (id) => document.getElementById(id);

/**
 * The front of the house: the title page, and the garage behind it. The car
 * you see is the real one, standing on the festival ground.
 */
export class Menu {
  /** @param {{profile, onSelect, onColour, onDrive, onPage}} o */
  constructor({ profile, onSelect, onDrive, onColour, onPage }) {
    this.el = $('menu');
    this.garage = $('garage');
    this.profile = profile;
    this.page = 'ana';
    this.tunes = loadTunes();
    this.modGroup = 'boya';
    this.onSelect = onSelect;
    this.onDrive = onDrive;
    this.onColour = onColour;
    this.onPage = onPage;
    this.order = [...CARS].sort((a, b) => power(a) - power(b));
    this.index = Math.max(0, this.order.findIndex((c) => c.id === (profile.d.car || 'hatchback')));

    $('car-prev').addEventListener('click', () => this.step(-1));
    $('car-next').addEventListener('click', () => this.step(1));
    $('btn-drive').addEventListener('click', () => this.onDrive());
    $('btn-cars').addEventListener('click', () => this.open('garaj'));
    $('btn-garage-back').addEventListener('click', () => this.back());
    $('btn-pick').addEventListener('click', () => this._pick());
    $('mod-reset').addEventListener('click', () => {
      this.tunes[this.car.id] = defaultTune();
      saveTunes(this.tunes);
      this.render();
      this.onSelect();
    });
    for (const b of document.querySelectorAll('#mod-tabs .tab')) {
      b.addEventListener('click', () => { this.modGroup = b.dataset.group; this._mods(); });
    }
    window.addEventListener('keydown', (e) => {
      if (this.garage.classList.contains('hidden') || !$('settings').classList.contains('hidden')) return;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.step(-1);
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.step(1);
      if (e.code === 'Enter') { e.preventDefault(); this._pick(); }
    });
    this._strip();
  }

  get car() { return this.order[this.index]; }

  get colour() { return this.tune.colour ?? this.car.colours[0]; }

  /** The saved build for the selected car, created on first sight. */
  get tune() {
    const { id } = this.car;
    return (this.tunes[id] ??= defaultTune());
  }

  /** The spec the game should actually drive, mods included. */
  get spec() { return tunedSpec(this.car, this.tune); }

  setMod(key, value) {
    this.tune[key] = value;
    saveTunes(this.tunes);
    this.render();
    this.onSelect();
  }

  step(dir) { this.select((this.index + dir + this.order.length) % this.order.length); }

  select(i) {
    if (i === this.index) return;
    this.index = i;
    this.render();
    this.onSelect();
  }

  /** Drives the car on show, or buys it first. */
  _pick() {
    const { car, profile } = this;
    if (!profile.owns(car.id)) {
      if (!profile.buy(car)) return;
      this.onBuy?.(car);
      this._strip();
      this.render();
      return;
    }
    profile.d.car = car.id;
    profile.save();
    this.open('ana');
    this.onDrive();
  }

  /** Leaves the garage in a car that is yours. */
  back() {
    if (this.profile.owns(this.car.id)) { this.profile.d.car = this.car.id; this.profile.save(); } else {
      const i = this.order.findIndex((c) => c.id === this.profile.d.car);
      this.select(i >= 0 ? i : this.order.findIndex((c) => this.profile.owns(c.id)));
    }
    this.open('ana');
  }

  render() {
    const { car, spec, profile } = this;
    const pi = power(spec);
    const tier = tierOf(pi);
    const own = profile.owns(car.id);
    $('car-name').textContent = car.name;
    $('car-class').textContent = car.class;
    $('car-desc').textContent = car.desc;
    $('menu-car-name').textContent = car.name;
    $('menu-car-class').textContent = `${tier.name} ${pi}`;
    const p = $('car-pi');
    p.textContent = pi;
    p.dataset.c = tier.name;
    p.style.setProperty('--pi', tier.colour);
    for (const k of ['speed', 'accel', 'grip', 'brake']) $(`st-${k}`).style.width = `${Math.round(Math.min(1, spec.stats[k] ?? 0.5) * 100)}%`;

    const pick = $('btn-pick');
    const price = priceOf(car);
    const poor = !own && price > profile.money;
    pick.classList.toggle('poor', poor);
    pick.querySelector('b').textContent = own ? 'BUNU SÜR' : 'SATIN AL';
    $('pick-note').textContent = own ? '' : poor ? `${money(price)} · ${money(price - profile.money)} eksik` : money(price);

    const row = $('color-row');
    row.innerHTML = '';
    for (const hex of new Set([...car.colours, ...EXTRA_COLOURS])) {
      const b = document.createElement('button');
      b.className = `swatch${hex === this.colour ? ' on' : ''}`;
      b.style.background = `#${hex.toString(16).padStart(6, '0')}`;
      b.setAttribute('aria-label', 'Bu renk');
      b.addEventListener('click', () => { this.tune.colour = hex; saveTunes(this.tunes); this.render(); this.onColour(hex); });
      row.append(b);
    }
    [...$('car-strip').children].forEach((b, i) => {
      b.classList.toggle('on', i === this.index);
      if (i === this.index && !this.garage.classList.contains('hidden')) b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    });
    this._mods();
  }

  _strip() {
    const s = $('car-strip');
    s.innerHTML = '';
    this.order.forEach((c, i) => {
      const pi = power(c);
      const b = document.createElement('button');
      b.style.setProperty('--pi', tierOf(pi).colour);
      const own = this.profile.owns(c.id);
      b.className = own ? '' : 'locked';
      b.append(c.name);
      const n = document.createElement('span');
      n.textContent = own ? `${pi} · senin` : `${pi} · ${money(priceOf(c))}`;
      b.append(n);
      b.addEventListener('click', () => this.select(i));
      s.append(b);
    });
  }

  /** The parts list: one cell per option, click to cycle. */
  _mods() {
    for (const b of document.querySelectorAll('#mod-tabs .tab')) b.classList.toggle('on', b.dataset.group === this.modGroup);
    const paint = this.modGroup === 'boya';
    $('color-row').classList.toggle('hidden', !paint);
    const grid = $('mod-grid');
    grid.innerHTML = '';
    const t = this.tune;
    for (const mod of MODS) {
      if (paint ? mod.key !== 'paint' : mod.group !== this.modGroup || mod.key === 'paint') continue;
      const cell = document.createElement('button');
      cell.className = 'opt';
      const name = document.createElement('span');
      name.textContent = mod.label;
      const val = document.createElement('span');
      val.className = 'val';
      val.textContent = option(mod, t[mod.key] ?? mod.values[0].v).t;
      cell.append(name, val);
      cell.addEventListener('click', () => {
        const i = mod.values.findIndex((o) => o.v === (t[mod.key] ?? mod.values[0].v));
        this.setMod(mod.key, mod.values[(i + 1 + mod.values.length) % mod.values.length].v);
      });
      grid.append(cell);
    }
  }

  open(page) {
    this.page = page;
    this.el.classList.toggle('hidden', page !== 'ana');
    this.garage.classList.toggle('hidden', page !== 'garaj');
    if (page === 'garaj') this._strip();
    this.render();
    this.onPage?.(page);
  }

  show() { this.open('ana'); }

  hide() {
    this.el.classList.add('hidden');
    this.garage.classList.add('hidden');
  }

  get visible() { return !this.el.classList.contains('hidden') || !this.garage.classList.contains('hidden'); }
}
