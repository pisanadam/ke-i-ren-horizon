import { clamp } from '../util/math.js';
import { drawBadge, COLOURS } from './icons.js';

/**
 * The corner map. It turns with the car, so the street you want is on the
 * side of the map it is on in front of you, and it sees further the faster
 * you go.
 */
export class MiniMap {
  constructor(plan) {
    this.plan = plan;
    this.canvas = document.getElementById('minimap');
    this.ctx = this.canvas.getContext('2d');
    this.zoom = 0.7;                  // css pixels per metre
    this.scale = 1;                   // what the wheel does to that
    this._wait = 0;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.canvas.addEventListener('wheel', (e) => {
      this.scale = clamp(this.scale * (e.deltaY > 0 ? 0.88 : 1.14), 0.3, 2.4);
      e.preventDefault();
    }, { passive: false });
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = r.width || 236;
    this.h = r.height || 190;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  }

  /** @param {object} g the game */
  draw(dt, g) {
    // thirty pictures a second are plenty for something this small
    this._wait -= dt;
    if (this._wait > 0) return;
    this._wait = 1 / 32;

    const me = g.me;
    const ctx = this.ctx;
    const { w: W, h: H } = this;
    const want = clamp(0.82 - me.speed * 0.0125, 0.36, 0.82) * this.scale;
    this.zoom += (want - this.zoom) * 0.06;
    const k = this.zoom;
    // the car sits below the middle: what is ahead matters more
    const ox = W / 2;
    const oy = H * 0.66;
    const turn = me.yaw + Math.PI;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#101d21';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(turn);
    const reach = (Math.hypot(W, H) * 0.62) / k;
    this.plan.draw(ctx, me.x, me.z, k, { x: reach, z: reach }, this.dpr, 3);
    ctx.scale(k, k);
    ctx.translate(-me.x, -me.z);
    const line = g.race?.course?.line || g.route?.points;
    if (line?.length > 1) {
      ctx.beginPath();
      line.forEach((q, i) => (i ? ctx.lineTo(q.x, q.z) : ctx.moveTo(q.x, q.z)));
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0c1f16';
      ctx.lineWidth = 6.6 / k;
      ctx.stroke();
      ctx.strokeStyle = g.race ? COLOURS.festival : COLOURS.hedef;
      ctx.lineWidth = 3.8 / k;
      ctx.stroke();
    }
    ctx.restore();

    const at = (x, z) => {
      const dx = (x - me.x) * k;
      const dy = (z - me.z) * k;
      return [ox + dx * cos - dy * sin, oy + dx * sin + dy * cos];
    };
    /** Pins a point to the frame when it is off the map. */
    const pin = (x, z, pad) => {
      const [px, py] = at(x, z);
      const dx = px - ox;
      const dy = py - oy;
      const t = Math.min(1, dx > 0 ? (W - pad - ox) / dx : dx < 0 ? (pad - ox) / dx : 9, dy > 0 ? (H - pad - oy) / dy : dy < 0 ? (pad - oy) / dy : 9);
      return [ox + dx * t, oy + dy * t, t < 1];
    };

    ctx.fillStyle = '#7fb7b4';
    g.traffic.forEachActive((a) => {
      const [x, y] = at(a.x, a.z);
      if (x > 0 && x < W && y > 0 && y < H) ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    });
    for (const m of g.markers()) {
      if (g.race && m.kind !== 'ev') continue;
      const [x, y] = at(m.x, m.z);
      if (x > 6 && x < W - 6 && y > 6 && y < H - 6) drawBadge(ctx, m.kind, x, y, 8.5, { done: m.done });
      else if (m.big) { const p = pin(m.x, m.z, 11); drawBadge(ctx, m.kind, p[0], p[1], 8.5, { dim: true }); }
    }
    for (const r of g.rivals?.cars ?? []) {
      const [x, y] = at(r.x, r.z);
      if (x < 2 || x > W - 2 || y < 2 || y > H - 2) continue;
      ctx.beginPath();
      ctx.arc(x, y, 3.6, 0, 7);
      ctx.fillStyle = COLOURS.yaris;
      ctx.fill();
    }

    /**
     * The people you are playing with. Never dropped when they leave the
     * map: a friend is pinned to the rim in the direction they are in,
     * because "which way?" is the whole reason to look.
     */
    ctx.font = "600 11px 'TG Condensed', sans-serif";
    ctx.textAlign = 'center';
    for (const p of g.coop?.peers?.values?.() ?? []) {
      if (p.mapX === null) continue;
      const [x, y, off] = pin(p.mapX, p.mapZ, 8);
      ctx.beginPath();
      ctx.arc(x, y, off ? 3.4 : 4.6, 0, 7);
      ctx.fillStyle = peerColour(p);
      ctx.fill();
      ctx.strokeStyle = '#14110f';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      if (!off) ctx.fillText((p.name || '').slice(0, 10), x, y - 8);
    }

    const aim = g.race ? g.race.gate : g.waypoint;
    if (aim) {
      const p = pin(aim.x, aim.z, 12);
      drawBadge(ctx, g.race ? 'yaris' : 'hedef', p[0], p[1], 9.5, { done: true });
    }

    ctx.beginPath();
    ctx.moveTo(ox, oy - 10); ctx.lineTo(ox + 7, oy + 8); ctx.lineTo(ox, oy + 4); ctx.lineTo(ox - 7, oy + 8);
    ctx.closePath();
    ctx.fillStyle = '#f7f1e5';
    ctx.strokeStyle = '#14110f';
    ctx.lineWidth = 1.6;
    ctx.fill();
    ctx.stroke();

    // which way is north
    const nx = Math.sin(turn);
    const ny = -Math.cos(turn);
    const t = Math.min((nx > 0 ? W - 11 - ox : ox - 11) / Math.max(0.01, Math.abs(nx)), (ny > 0 ? H - 11 - oy : oy - 11) / Math.max(0.01, Math.abs(ny)));
    ctx.font = "600 13px 'TG Condensed', sans-serif";
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(16,29,33,.9)';
    ctx.lineWidth = 3;
    const X = ox + nx * t;
    const Y = oy + ny * t;
    ctx.strokeText('K', X, Y);
    ctx.fillStyle = '#f5a81c';
    ctx.fillText('K', X, Y);
    ctx.textBaseline = 'alphabetic';
  }
}

/**
 * A colour for one other player.
 *
 * Their car's paint if we have heard which car they are in — you look for the
 * red dot because your friend is in the red one — and otherwise a fixed hue
 * off their id, so two friends never come out the same colour.
 */
export function peerColour(peer) {
  if (peer.colour !== null && peer.colour !== undefined) {
    return `#${(peer.colour & 0xffffff).toString(16).padStart(6, '0')}`;
  }
  const hue = (Math.abs(peer.id | 0) * 47) % 360;
  return `hsl(${hue}, 82%, 62%)`;
}
