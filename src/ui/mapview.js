import { clamp } from '../util/math.js';
import { drawBadge, COLOURS } from './icons.js';
import { peerColour } from './minimap.js';
import { homeEditor, editable } from './homeEditor.js';
import { BLD, buildingAt } from '../world/cityData.js';

const MIN = 0.055;
const MAX = 5;

/**
 * The map screen: every street and neighbourhood by name, the things there
 * are to do, and the search that finds your own front door.
 */
export class MapView {
  constructor(plan, game, book) {
    this.plan = plan;
    this.game = game;
    this.book = book;
    const $ = (id) => document.getElementById(id);
    this.el = $('mapview');
    this.canvas = $('mapcanvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.input = $('map-search');
    this.list = $('map-results');
    this.card = $('map-card');

    this.zoom = 0.24;                 // pixels per metre
    this.centre = { x: 0, z: 0 };
    this.open = false;
    this.pick = null;
    this._dpr = Math.min(2, window.devicePixelRatio || 1);
    this._pointers = new Map();
    this._moved = 0;

    this._bindPointer();
    $('map-close').addEventListener('click', () => this.game.closeMap());
    $('map-centre').addEventListener('click', () => {
      const p = this.game.me;
      this.flyTo(p.x, p.z, Math.max(this.zoom, 0.8));
    });
    $('map-all').addEventListener('click', () => this.flyTo(0, 300, this._whole()));
    $('map-in').addEventListener('click', () => this._zoomBy(1.5));
    $('map-out').addEventListener('click', () => this._zoomBy(1 / 1.5));

    this.input.addEventListener('input', () => this._search());
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.list.querySelector('button')?.click();
      if (e.key === 'Escape') { if (this.input.value) { this.input.value = ''; this._search(); } else this.game.closeMap(); }
    });
    this.input.addEventListener('keyup', (e) => e.stopPropagation());
    window.addEventListener('resize', () => { if (this.open) { this._resize(); this.draw(); } });
  }

  // ---------------------------------------------------------------- search
  _search() {
    const text = this.input.value.trim();
    this.list.innerHTML = '';
    if (text.length < 2) { this.list.classList.add('hidden'); return; }
    this.list.classList.remove('hidden');
    this._select(null);
    const found = this.book.find(text, 20);
    if (!found.length) {
      const p = document.createElement('p');
      p.className = 'none';
      p.textContent = 'Bulunamadı. Sokağın adını kısaltmadan dene ya da haritada evinin üstüne dokun.';
      this.list.append(p);
      return;
    }
    for (const it of found) {
      const b = document.createElement('button');
      const name = document.createElement('b');
      name.textContent = it.door ? `${it.name} No: ${it.door}` : it.name;
      const area = document.createElement('span');
      area.textContent = [it.kind === 'sokak' && it.area ? `${it.area} Mah.` : it.area, it.note].filter(Boolean).join(' · ');
      b.append(name, area);
      b.addEventListener('click', () => {
        this.input.blur();
        this.list.classList.add('hidden');
        this.flyTo(it.x, it.z, it.kind === 'mahalle' ? 0.5 : it.door ? 2.4 : 1.2);
        this._select({ x: it.x, z: it.z, name: name.textContent, area: area.textContent, edges: it.edges });
      });
      this.list.append(b);
    }
  }

  /** Opens the card for a place, or closes it. */
  _select(p) {
    this.pick = p;
    this.card.classList.remove('wide');
    if (p) { p.house = buildingAt(p.x, p.z); if (p.house < 0) p.house = buildingAt(p.x, p.z, p.kind === 'ev' ? 16 : 5); }
    this.card.classList.toggle('hidden', !p);
    if (p) {
      this.card.innerHTML = '';
      const h = document.createElement('h3');
      h.textContent = p.name;
      const s = document.createElement('p');
      s.textContent = p.area || '';
      const row = document.createElement('div');
      row.className = 'map-card-row';
      const add = (label, cls, fn) => {
        const b = document.createElement('button');
        b.className = cls;
        b.textContent = label;
        b.addEventListener('click', fn);
        row.append(b);
      };
      if (p.start) add(p.startLabel || 'BAŞLA', 'primary', () => { this.game.closeMap(); p.start(); });
      add('IŞINLAN', p.start ? 'ghost-btn' : 'primary', () => this.game.goTo(p));
      add('ROTA ÇİZ', 'ghost-btn', () => { this.game.setWaypoint(p); this.game.closeMap(); });
      if (!p.start && p.kind !== 'ev') add('EVİM YAP', 'ghost-btn', () => { this.game.setHome(p); this._select({ ...p, kind: 'ev', area: 'Evin' }); });
      if (!p.start && editable(p.house)) {
        add('BİNAYI DÜZENLE', 'ghost-btn', () => {
          this.card.classList.add('wide');
          row.replaceWith(homeEditor(p.house, this.game.city.buildings, () => this._select(p)));
        });
      }
      this.card.append(h, s, row);
    }
    this.draw();
  }

  // --------------------------------------------------------------- pointer
  _bindPointer() {
    const c = this.canvas;
    const gap = () => { const [a, b] = [...this._pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture?.(e.pointerId);
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this._fly = null;
      if (this._pointers.size === 1) this._moved = 0;
      if (this._pointers.size === 2) this._pinch = gap();
      this.input.blur();
    });
    c.addEventListener('pointermove', (e) => {
      const was = this._pointers.get(e.pointerId);
      if (!was) return;
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._pointers.size === 2) {
        const d = gap();
        if (this._pinch > 0) this.zoom = clamp(this.zoom * (d / this._pinch), MIN, MAX);
        this._pinch = d;
        this._moved += 20;
      } else {
        this.centre.x -= (e.clientX - was.x) / this.zoom;
        this.centre.z -= (e.clientY - was.y) / this.zoom;
        this._moved += Math.abs(e.clientX - was.x) + Math.abs(e.clientY - was.y);
      }
      this.draw();
    });
    const release = (e) => {
      if (!this._pointers.delete(e.pointerId)) return;
      if (this._pointers.size || this._moved > 8 || e.type === 'pointercancel') return;
      const r = c.getBoundingClientRect();
      this._tap(e.clientX - r.left, e.clientY - r.top);
    };
    c.addEventListener('pointerup', release);
    c.addEventListener('pointercancel', release);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      this._zoomBy(Math.exp(-e.deltaY * 0.0014), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
  }

  _tap(sx, sy) {
    let best = null;
    let bd = 20;
    for (const m of this.game.markers()) {
      const p = this._at(m.x, m.z);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < bd) { bd = d; best = m; }
    }
    if (best) { this._select({ x: best.x, z: best.z, name: best.name, area: best.line, kind: best.kind, start: best.start, startLabel: best.startLabel }); return; }
    const x = this.centre.x + (sx - this._w / 2) / this.zoom;
    const z = this.centre.z + (sy - this._h / 2) / this.zoom;
    const d = this.book.describe(x, z);
    this._select({ x, z, name: d.name, area: d.area ? `${d.area} Mah.` : '' });
  }

  /** Zooms about a point on the screen, the middle unless told otherwise. */
  _zoomBy(k, sx = this._w / 2, sy = this._h / 2) {
    const was = this.zoom;
    this.zoom = clamp(was * k, MIN, MAX);
    this.centre.x += (sx - this._w / 2) * (1 / was - 1 / this.zoom);
    this.centre.z += (sy - this._h / 2) * (1 / was - 1 / this.zoom);
    this.draw();
  }

  flyTo(x, z, zoom) {
    this._fly = { x0: this.centre.x, z0: this.centre.z, k0: this.zoom, x, z, k: zoom, t: performance.now() };
    this.draw();
  }

  _whole() { return clamp(Math.min(this._w, this._h) / 9400, MIN, 1); }

  _resize() {
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.round(r.width * this._dpr);
    this.canvas.height = Math.round(r.height * this._dpr);
    this._w = r.width;
    this._h = r.height;
  }

  _at(x, z) {
    return { x: this._w / 2 + (x - this.centre.x) * this.zoom, y: this._h / 2 + (z - this.centre.z) * this.zoom };
  }

  /** @param {boolean} [seek] put the cursor straight in the search box */
  show(seek = false) {
    this.open = true;
    this.el.classList.remove('hidden');
    const p = this.game.me;
    this._resize();
    this.centre.x = p.x;
    this.centre.z = p.z;
    this.zoom = clamp(this.zoom, 0.12, 0.6);
    this._select(null);
    this.list.classList.add('hidden');
    this.input.value = '';
    if (seek) this.input.focus();
    this.draw();
  }

  close() {
    this.open = false;
    this.el.classList.add('hidden');
    this._pointers.clear();
    this.input.blur();
  }

  /** Asks for a redraw; however many ask, one happens. */
  draw() {
    if (!this.open || this._asked) return;
    this._asked = true;
    requestAnimationFrame(() => { this._asked = false; if (this.open) this._draw(); });
  }

  _draw() {
    const f = this._fly;
    if (f) {
      const t = clamp((performance.now() - f.t) / 620, 0, 1);
      const e = t * t * (3 - 2 * t);
      // pulls back a little on the way, so a long hop reads as a journey
      const far = Math.min(1.6, Math.hypot(f.x - f.x0, f.z - f.z0) * Math.min(f.k, f.k0) / 900);
      this.zoom = Math.exp(Math.log(f.k0) + (Math.log(f.k) - Math.log(f.k0)) * e - Math.sin(e * Math.PI) * far);
      this.zoom = clamp(this.zoom, MIN, MAX);
      this.centre.x = f.x0 + (f.x - f.x0) * e;
      this.centre.z = f.z0 + (f.z - f.z0) * e;
      if (t >= 1) this._fly = null;
      this.draw();
    }
    const ctx = this.ctx;
    const W = this._w;
    const H = this._h;
    const g = this.game;
    ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    ctx.fillStyle = '#101d21';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2, H / 2);
    const whole = this.plan.draw(ctx, this.centre.x, this.centre.z, this.zoom,
      { x: W / 2 / this.zoom, z: H / 2 / this.zoom }, this._dpr, f ? 6 : 14);
    if (!whole) this.draw();
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.centre.x, -this.centre.z);
    ctx.lineJoin = ctx.lineCap = 'round';

    // the streets driven so far, lit up
    const known = g.discovery?.path;
    if (known) {
      ctx.strokeStyle = 'rgba(25,211,197,0.85)';
      ctx.lineWidth = Math.max(4, 1.8 / this.zoom);
      ctx.stroke(known);
    }
    if (this.pick?.edges) {
      ctx.strokeStyle = '#f5a81c';
      ctx.lineWidth = Math.max(7, 4 / this.zoom);
      ctx.beginPath();
      for (const id of this.pick.edges) g.network.edges[id].path.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
      ctx.stroke();
    }
    const route = g.route?.points;
    if (route?.length > 1) {
      ctx.beginPath();
      route.forEach((q, i) => (i ? ctx.lineTo(q.x, q.z) : ctx.moveTo(q.x, q.z)));
      ctx.strokeStyle = '#0c2a18';
      ctx.lineWidth = 7.5 / this.zoom;
      ctx.stroke();
      ctx.strokeStyle = COLOURS.hedef;
      ctx.lineWidth = 4 / this.zoom;
      ctx.stroke();
    }
    ctx.restore();

    this.plan.label(ctx, this.centre.x, this.centre.z, this.zoom, W, H);

    const r = clamp(8 + this.zoom * 6, 9, 14);
    for (const m of g.markers()) {
      if (m.minor && this.zoom < 0.2) continue;
      const p = this._at(m.x, m.z);
      if (p.x < -20 || p.x > W + 20 || p.y < -20 || p.y > H + 20) continue;
      drawBadge(ctx, m.kind, p.x, p.y, m.big ? r * 1.5 : r, { done: m.done });
    }
    if (g.waypoint) {
      const p = this._at(g.waypoint.x, g.waypoint.z);
      drawBadge(ctx, 'hedef', p.x, p.y, 13, { done: true });
    }
    const house = this.pick && !this.pick.start ? this.pick.house : -1;
    if (house >= 0 && this.zoom > 0.5) {
      ctx.beginPath();
      for (let q = BLD.at[house]; q < BLD.at[house + 1]; q++) { const p = this._at(BLD.RX[q], BLD.RZ[q]); ctx.lineTo(p.x, p.y); }
      ctx.closePath();
      ctx.fillStyle = 'rgba(245,168,28,.75)';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (this.pick) {
      const p = this._at(this.pick.x, this.pick.z);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 17, 0, 7);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.font = "600 13px 'TG Condensed', sans-serif";
    for (const pl of g.coop?.peers?.values?.() ?? []) {
      if (pl.mapX === null) continue;
      const p = this._at(pl.mapX, pl.mapZ);
      arrow(ctx, p.x, p.y, pl.mapYaw, 8, peerColour(pl));
      ctx.strokeStyle = 'rgba(0,0,0,.8)';
      ctx.lineWidth = 3;
      const name = (pl.name || '').slice(0, 14);
      ctx.strokeText(name, p.x, p.y - 13);
      ctx.fillStyle = '#fff';
      ctx.fillText(name, p.x, p.y - 13);
    }
    const me = g.me;
    const p = this._at(me.x, me.z);
    arrow(ctx, p.x, p.y, me.yaw, 12, '#f7f1e5');
  }
}

/** The pointer that stands for a car: nose the way the car is facing. */
export function arrow(ctx, x, y, yaw, r, fill) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI - yaw);
  ctx.beginPath();
  ctx.moveTo(0, -r); ctx.lineTo(r * 0.72, r * 0.8); ctx.lineTo(0, r * 0.42); ctx.lineTo(-r * 0.72, r * 0.8);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.strokeStyle = '#14110f';
  ctx.lineWidth = 1.8;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
