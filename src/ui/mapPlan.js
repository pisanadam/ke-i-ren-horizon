import { LANDMARKS, METRO_LINES, TELEFERIK } from '../world/mapData.js';
import { GREENS, STREAMS, BLD, QUARTERS, PLACES, BORDER, HALF } from '../world/cityData.js';
import { buildingsIn } from '../world/ground.js';

/**
 * The street map, drawn from the same data the city is built from.
 *
 * A single picture of ten kilometres of Keçiören sharp enough to read a side
 * street from would be a gigapixel, so it is made the way web maps are: small
 * square pictures at a handful of scales, painted when first looked at and
 * kept for as long as they are being used. The corner map and the big one
 * share them. Lettering is not in the pictures — it has to stay upright and
 * out of its own way — and is laid over by `label`.
 */

const PX = 512;                     // a tile's edge in pixels
const BASE = 0.055;                 // pixels per metre at level 0
const LEVELS = 7;
const KEEP = 64;

const INK = {
  land: '#14262a', off: '#101d21', block: '#22424a', border: 'rgba(245,168,28,0.55)',
  park: '#1f4d3f', cim: '#24533f', orman: '#1c4637', mezarlik: '#23473c', saha: '#2c6a4c',
  su: '#1c6d86', cali: '#1c3431', askeri: '#1b2f33',
  casing: '#0d181b',
  lane: '#41595c', street: '#5b7577', main: '#93a8a3', avenue: '#d8d3bf', link: '#c08a2c', highway: '#e79a1b'
};
const ORDER = ['lane', 'street', 'main', 'link', 'avenue', 'highway'];
/** Thinnest a class of road is ever drawn, in pixels, by level. */
const THIN = {
  lane: [0, 0, 0.5, 0.8, 1, 1, 1], street: [0, 0.35, 0.8, 1.1, 1.4, 1.5, 1.5],
  main: [0.5, 0.9, 1.4, 2, 2, 2, 2], avenue: [0.9, 1.4, 2.1, 2.6, 3, 3, 3],
  link: [0.6, 1, 1.4, 2, 2, 2, 2], highway: [1.5, 2.2, 3, 3.4, 4, 4, 4]
};

const FONT = "'TG Condensed', 'Arial Narrow', system-ui, sans-serif";

export class MapPlan {
  constructor(network) {
    this.network = network;
    this.landmarks = LANDMARKS;
    this.tiles = new Map();
    this._tick = 0;
    this._greens = GREENS.map((g) => ({ ...bounds(g.ring), kind: g.kind, ring: g.ring }));
    this._streams = STREAMS.map((p) => ({ ...bounds(p), ring: p }));
  }

  // -------------------------------------------------------------- pictures
  _level(zoom) {
    return Math.max(0, Math.min(LEVELS - 1, Math.ceil(Math.log2(zoom / BASE) - 0.35)));
  }

  _tile(l, ix, iz, paint) {
    const key = l * 1e6 + (ix + 200) * 1000 + iz + 200;
    let t = this.tiles.get(key);
    if (!t) {
      if (!paint) return null;
      t = { canvas: this._paint(l, ix, iz), used: this._tick };
      this.tiles.set(key, t);
      if (this.tiles.size > KEEP) this._forget();
    }
    t.used = this._tick;
    return t.canvas;
  }

  _forget() {
    // never one that is on the page being laid out right now
    const old = [...this.tiles].filter(([, t]) => t.used < this._tick).sort((a, b) => a[1].used - b[1].used).slice(0, 12);
    for (const [k, t] of old) { t.canvas.width = t.canvas.height = 0; this.tiles.delete(k); }
  }

  /**
   * Lays the map into a context whose origin is the point (cx, cz).
   * @param {number} zoom context units per metre
   * @param {number} reach how far from the origin it has to cover, in metres
   * @param {number} dense device pixels per context unit
   * @param {number} budget milliseconds that may go on painting new tiles
   * @returns {boolean} false while something is still missing
   */
  draw(ctx, cx, cz, zoom, reach, dense = 1, budget = 14) {
    this._tick++;
    const l = this._level(zoom * dense);
    const size = PX / (BASE * 2 ** l);
    const t0 = performance.now();
    let whole = true;
    const x0 = Math.floor((cx - reach.x) / size);
    const x1 = Math.floor((cx + reach.x) / size);
    const z0 = Math.floor((cz - reach.z) / size);
    const z1 = Math.floor((cz + reach.z) / size);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const px = (ix * size - cx) * zoom;
        const pz = (iz * size - cz) * zoom;
        const w = size * zoom;
        const t = this._tile(l, ix, iz, performance.now() - t0 < budget);
        if (t) { ctx.drawImage(t, px, pz, w + 0.6, w + 0.6); continue; }
        whole = false;
        // a coarser picture of the same ground, until the right one is ready
        for (let up = 1; up <= l; up++) {
          const k = 2 ** up;
          const bx = Math.floor(ix / k);
          const bz = Math.floor(iz / k);
          const b = this._tile(l - up, bx, bz, false);
          if (!b) continue;
          const s = PX / k;
          ctx.drawImage(b, (ix - bx * k) * s, (iz - bz * k) * s, s, s, px, pz, w + 0.6, w + 0.6);
          break;
        }
      }
    }
    return whole;
  }

  _paint(l, ix, iz) {
    const c = document.createElement('canvas');
    c.width = c.height = PX;
    const g = c.getContext('2d', { alpha: false });
    const k = BASE * 2 ** l;
    const size = PX / k;
    const x0 = ix * size;
    const z0 = iz * size;
    const x1 = x0 + size;
    const z1 = z0 + size;
    g.fillStyle = INK.off;
    g.fillRect(0, 0, PX, PX);
    g.setTransform(k, 0, 0, k, -x0 * k, -z0 * k);
    g.fillStyle = INK.land;
    g.fillRect(-HALF, -HALF, HALF * 2, HALF * 2);

    for (const a of this._greens) {
      if (a.x1 < x0 || a.x0 > x1 || a.z1 < z0 || a.z0 > z1) continue;
      g.fillStyle = INK[a.kind] || INK.park;
      trace(g, a.ring, true);
      g.fill();
    }
    g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = INK.su;
    g.lineWidth = Math.max(4, 1.4 / k);
    for (const a of this._streams) {
      if (a.x1 < x0 || a.x0 > x1 || a.z1 < z0 || a.z0 > z1) continue;
      trace(g, a.ring, false);
      g.stroke();
    }

    if (k > 0.3) {
      g.fillStyle = INK.block;
      g.beginPath();
      buildingsIn(x0 - 40, z0 - 40, x1 + 40, z1 + 40, (i) => {
        const cos = Math.cos(BLD.rot[i]);
        const sin = Math.sin(BLD.rot[i]);
        const hw = BLD.hw[i];
        const hd = BLD.hd[i];
        for (let q = 0; q < 4; q++) {
          const lx = q === 0 || q === 3 ? -hw : hw;
          const lz = q < 2 ? -hd : hd;
          const wx = BLD.x[i] + lx * cos + lz * sin;
          const wz = BLD.z[i] - lx * sin + lz * cos;
          if (q) g.lineTo(wx, wz); else g.moveTo(wx, wz);
        }
        g.closePath();
      });
      g.fill();
    }

    const by = {};
    for (const id of this.network.edgesIn(x0 - 30, z0 - 30, x1 + 30, z1 + 30)) {
      const e = this.network.edges[id];
      if (e.tunnel) continue;
      (by[e.type] ??= []).push(e);
    }
    for (const casing of [true, false]) {
      if (casing && k < 0.2) continue;
      for (const type of ORDER) {
        const list = by[type];
        const thin = THIN[type][l];
        if (!list || !thin) continue;
        // batched by width: one stroke a width, not one a street
        const widths = new Map();
        for (const e of list) {
          const w = Math.max(thin / k, Math.round(e.width * 2) / 2);
          if (!widths.has(w)) widths.set(w, []);
          widths.get(w).push(e);
        }
        g.strokeStyle = casing ? INK.casing : INK[type];
        for (const [w, edges] of widths) {
          g.lineWidth = casing ? w + 2 / k : w * 0.86;
          g.beginPath();
          for (const e of edges) {
            const p = e.path;
            g.moveTo(p[0].x, p[0].z);
            for (let i = 1; i < p.length; i++) g.lineTo(p[i].x, p[i].z);
          }
          g.stroke();
        }
      }
    }

    if (BORDER) {
      g.strokeStyle = INK.border;
      g.lineWidth = 2.2 / k;
      g.setLineDash([9 / k, 6 / k]);
      trace(g, BORDER, true);
      g.stroke();
      g.setLineDash([]);
    }
    const m = METRO_LINES[0];
    g.strokeStyle = '#e5404a';
    g.lineWidth = 2.6 / k;
    g.setLineDash([7 / k, 5 / k]);
    g.beginPath();
    m.stations.forEach((s, i) => (i ? g.lineTo(s.x, s.z) : g.moveTo(s.x, s.z)));
    g.stroke();
    g.strokeStyle = '#f7f1e5';
    g.lineWidth = 1.3 / k;
    g.setLineDash([2 / k, 4 / k]);
    g.beginPath();
    g.moveTo(TELEFERIK.from.x, TELEFERIK.from.z);
    g.lineTo(TELEFERIK.to.x, TELEFERIK.to.z);
    g.stroke();
    return c;
  }

  // ------------------------------------------------------------- lettering
  /**
   * Streets as whole lines. The network is cut at every junction; a name is
   * written along a street, so the pieces are joined up again once.
   */
  get streets() {
    if (this._streets) return this._streets;
    const net = this.network;
    const seen = new Uint8Array(net.edges.length);
    const out = [];
    const onward = (node, from) => {
      for (const id of net.nodes[node].edges) {
        const e = net.edges[id];
        if (!seen[id] && e.name === from.name && e.type === from.type) return e;
      }
      return null;
    };
    for (const e of net.edges) {
      if (!e.name || seen[e.id] || e.tunnel) continue;
      seen[e.id] = 1;
      let pts = e.path.slice();
      for (const end of [1, 0]) {
        let node = end ? e.b : e.a;
        for (let n = onward(node, e); n; n = onward(node, e)) {
          seen[n.id] = 1;
          const fwd = n.a === node;
          const p = fwd === !!end ? n.path : n.path.slice().reverse();
          pts = end ? pts.concat(p.slice(1)) : p.slice(0, -1).concat(pts);
          node = fwd ? n.b : n.a;
        }
      }
      let len = 0;
      const cum = [0];
      const b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
      pts.forEach((p, i) => {
        if (i) { len += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z); cum.push(len); }
        b.x0 = Math.min(b.x0, p.x); b.x1 = Math.max(b.x1, p.x);
        b.z0 = Math.min(b.z0, p.z); b.z1 = Math.max(b.z1, p.z);
      });
      out.push({ name: e.name, rank: ORDER.indexOf(e.type), pts, cum, len, ...b });
    }
    out.sort((a, b) => b.rank - a.rank || b.len - a.len);
    this._streets = out;
    return out;
  }

  /** Writes the names over a map drawn at this place and scale. */
  label(ctx, cx, cz, zoom, W, H) {
    const taken = [];
    const fits = (x, y, w, h) => {
      for (const r of taken) if (Math.abs(x - r[0]) * 2 < w + r[2] && Math.abs(y - r[1]) * 2 < h + r[3]) return false;
      taken.push([x, y, w, h]);
      return true;
    };
    const X = (x) => W / 2 + (x - cx) * zoom;
    const Y = (z) => H / 2 + (z - cz) * zoom;
    const write = (text, x, y, fill, halo = 'rgba(10,20,23,0.92)', width = 3.4) => {
      ctx.strokeStyle = halo;
      ctx.lineWidth = width;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = fill;
      ctx.fillText(text, x, y);
    };
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // ---- places worth the trip
    ctx.font = `600 14px ${FONT}`;
    for (const l of LANDMARKS) {
      const x = X(l.x);
      const y = Y(l.z);
      if (x < -90 || x > W + 90 || y < -40 || y > H + 40) continue;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, 7);
      ctx.fillStyle = '#f5a81c';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#14110f';
      ctx.stroke();
      if (fits(x, y - 13, ctx.measureText(l.name).width + 10, 18)) write(l.name, x, y - 13, '#ffd68a');
    }
    if (zoom > 0.09) {
      ctx.font = `600 12px ${FONT}`;
      for (const s of METRO_LINES[0].stations) {
        const x = X(s.x);
        const y = Y(s.z);
        if (x < -60 || x > W + 60 || y < -30 || y > H + 30) continue;
        ctx.fillStyle = '#d9263e';
        ctx.fillRect(x - 6, y - 6, 12, 12);
        ctx.fillStyle = '#fff';
        ctx.fillText('M', x, y + 0.5);
        if (zoom > 0.16 && fits(x, y + 14, ctx.measureText(s.name).width + 8, 15)) write(s.name, x, y + 14, '#ffb9bf');
      }
    }

    // ---- neighbourhoods
    const big = zoom < 0.5;
    ctx.font = `600 ${zoom < 0.1 ? 11 : zoom < 0.2 ? 13 : 16}px ${FONT}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '1px';
    for (const q of QUARTERS) {
      if (zoom < 0.075 && !q.kec) continue;
      const x = X(q.x);
      const y = Y(q.z);
      if (x < -60 || x > W + 60 || y < -30 || y > H + 30) continue;
      const t = q.name.toLocaleUpperCase('tr');
      if (!fits(x, y, ctx.measureText(t).width + 12, 18)) continue;
      ctx.globalAlpha = big ? 1 : 0.55;
      write(t, x, y, q.kec ? '#f7f1e5' : '#93a8a3');
      ctx.globalAlpha = 1;
    }
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    // ---- streets, written along the street
    const least = zoom > 0.95 ? 0 : zoom > 0.42 ? 2 : zoom > 0.15 ? 4 : 9;
    if (least < 9) {
      const hx = W / 2 / zoom;
      const hz = H / 2 / zoom;
      let n = 0;
      for (const s of this.streets) {
        if (s.rank < least || n > 170) break;
        if (s.x1 < cx - hx || s.x0 > cx + hx || s.z1 < cz - hz || s.z0 > cz + hz) continue;
        ctx.font = `600 ${s.rank > 3 ? 13.5 : 12}px ${FONT}`;
        const w = ctx.measureText(s.name).width;
        if (s.len * zoom < w * 0.85) continue;
        const gap = Math.max(w * 2.6, 420) / zoom;
        const many = Math.max(1, Math.floor(s.len / gap));
        for (let i = 0; i < many; i++) {
          const at = ((i + 0.5) / many) * s.len;
          const a = along(s, Math.max(0, at - (w / 2) / zoom));
          const b = along(s, Math.min(s.len, at + (w / 2) / zoom));
          const m = along(s, at);
          const x = X(m.x);
          const y = Y(m.z);
          if (x < 10 || x > W - 10 || y < 10 || y > H - 10) continue;
          let ang = Math.atan2(b.z - a.z, b.x - a.x);
          if (ang > Math.PI / 2) ang -= Math.PI;
          else if (ang < -Math.PI / 2) ang += Math.PI;
          const c = Math.abs(Math.cos(ang));
          const sn = Math.abs(Math.sin(ang));
          if (!fits(x, y, w * c + 14 * sn + 4, w * sn + 14 * c + 4)) continue;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(ang);
          write(s.name, 0, 0, s.rank > 3 ? '#fff7e6' : '#d5e2dd');
          ctx.restore();
          n++;
        }
      }
    }

    // ---- parks, schools, mosques; then doors
    if (zoom > 0.6) {
      ctx.font = `600 11.5px ${FONT}`;
      let n = 0;
      for (const p of PLACES) {
        const x = X(p.x);
        const y = Y(p.z);
        if (x < 0 || x > W || y < 0 || y > H) continue;
        if (n > 60 || !fits(x, y, ctx.measureText(p.name).width + 8, 14)) continue;
        write(p.name, x, y, p.cat === 'park' ? '#8fd9ac' : p.cat === 'hastane' ? '#ff9aa4' : '#a9c6d8');
        n++;
      }
    }
    if (zoom > 1.9) {
      ctx.font = `600 11px ${FONT}`;
      const hx = W / 2 / zoom;
      const hz = H / 2 / zoom;
      buildingsIn(cx - hx, cz - hz, cx + hx, cz + hz, (i) => {
        const a = BLD.addr.get(i);
        if (a) write(a.no, X(BLD.x[i]), Y(BLD.z[i]), '#7fe3da', 'rgba(10,20,23,0.8)', 2.6);
      });
    }
    ctx.restore();
  }
}

function along(s, d) {
  let lo = 1;
  let hi = s.cum.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (s.cum[m] < d) lo = m + 1; else hi = m; }
  const a = s.pts[lo - 1];
  const b = s.pts[lo] || a;
  const t = (d - s.cum[lo - 1]) / Math.max(0.01, s.cum[lo] - s.cum[lo - 1]);
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

function bounds(r) {
  const b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (let i = 0; i < r.length; i += 2) {
    b.x0 = Math.min(b.x0, r[i]); b.x1 = Math.max(b.x1, r[i]);
    b.z0 = Math.min(b.z0, r[i + 1]); b.z1 = Math.max(b.z1, r[i + 1]);
  }
  return b;
}

function trace(g, r, close) {
  g.beginPath();
  g.moveTo(r[0], r[1]);
  for (let i = 2; i < r.length; i += 2) g.lineTo(r[i], r[i + 1]);
  if (close) g.closePath();
}

export { FONT as MAP_FONT };
