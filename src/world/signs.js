import * as THREE from 'three';
import { TileLayer } from './stream.js';
import { BLD, KIND, POINTS, quarterAt } from './cityData.js';
import { isReserved } from './reserve.js';
import { QUALITY } from '../quality.js';

const SIZE = 110;
const FONT = "'TG Condensed', 'Arial Narrow', sans-serif";
const FACES = [
  (w, d) => [0, d, 0, 1, w * 2],
  (w, d) => [0, -d, 0, -1, w * 2],
  (w, d) => [w, 0, 1, 0, d * 2],
  (w, d) => [-w, 0, -1, 0, d * 2]
];
const BOARD = {
  okul: ['#f4f4ef', '#173a86'], cami: ['#1f6b4a', '#f7f1e5'], hastane: ['#f4f4ef', '#c3202f'], kamu: ['#173a86', '#f7f1e5']
};

/**
 * The writing on the wall.
 *
 * A blue plate at every corner with the street's own name on it, the number
 * by the door where the map knows it, the names of schools, mosques and
 * offices over their entrances, and the name of the stop at every bus stop.
 * It is what turns a street plan into your street.
 *
 * Each square of town paints all of its signs into one picture and draws
 * them in one go.
 */
export class Signs {
  constructor(network, ground, props, streamer) {
    this.net = network;
    this.ground = ground;
    this.props = props;
    this.group = new THREE.Group();
    this.group.name = 'signs';
    this.group.matrixAutoUpdate = false;
    this.glow = { value: 0.1 };

    const file = (each) => {
      const m = new Map();
      each((x, z, v) => {
        const k = Math.floor(x / SIZE) * 4096 + Math.floor(z / SIZE);
        let a = m.get(k);
        if (!a) m.set(k, (a = []));
        a.push(v);
      });
      return m;
    };
    this.doors = file((put) => { for (const [i, a] of BLD.addr) put(BLD.x[i], BLD.z[i], [i, a]); });
    this.names = file((put) => { for (const [i, n] of BLD.name) put(BLD.x[i], BLD.z[i], [i, n]); });
    this.stops = file((put) => { for (const p of POINTS.busStops) if (p.name) put(p.x, p.z, p); });
    this.corners = file((put) => { for (const n of network.nodes) if (n.edges.length > 1) put(n.x, n.z, n); });

    this.layer = streamer.add(new TileLayer({
      name: 'tabela', size: SIZE, radius: QUALITY.tier === 'mobile' ? 95 : 170, weight: 0.9,
      build: (x, z, s, ix, iz) => this._tile(ix * 4096 + iz),
      dispose: (t) => {
        this.group.remove(t);
        t.geometry.dispose();
        t.material.map.dispose();
        t.material.dispose();
      }
    }));
  }

  * _tile(cell) {
    const items = [];
    for (const n of this.corners.get(cell) || []) { this._corner(items, n); yield; }
    for (const [i, a] of this.doors.get(cell) || []) this._door(items, i, a);
    yield;
    for (const [i, name] of this.names.get(cell) || []) this._board(items, i, name);
    for (const p of this.stops.get(cell) || []) this._stop(items, p);
    if (!items.length) return null;
    yield;
    return yield* this._paint(items);
  }

  /** The post at a crossing, with a plate for every street that meets there. */
  _corner(items, n) {
    const net = this.net;
    const streets = [];
    for (const id of n.edges) {
      const e = net.edges[id];
      if (!e.name || e.tunnel || e.bridge || e.type === 'highway' || e.type === 'link') continue;
      if (streets.some((s) => s.e.name === e.name)) continue;
      streets.push({ e, atA: e.a === n.id });
    }
    // where a street merely carries on there is nothing to announce
    if (streets.length < (n.edges.length > 2 ? 1 : 2)) return;
    const q = {};
    let spot = null;
    for (const { e, atA } of streets) {
      const mouth = Math.min((atA ? e.mouthA : e.mouthB) + 0.9, e.length * 0.5);
      net.pointAlong(e, mouth, atA, q);
      for (const s of [1, -1]) {
        const off = e.width / 2 + 0.55;
        const x = q.x - q.dz * off * s;
        const z = q.z + q.dx * off * s;
        if (isReserved(x, z) || !this.props._clear(x, z, 0.15, 0.2)) continue;
        spot = { x, z };
        break;
      }
      if (spot) break;
    }
    if (!spot) return;
    const y = this.ground.heightAt(spot.x, spot.z);
    const area = quarterAt(spot.x, spot.z)?.name || '';
    items.push({ pole: true, x: spot.x, y, z: spot.z, h: 2.55 + Math.min(3, streets.length) * 0.42 });
    streets.slice(0, 3).forEach(({ e, atA }, i) => {
      net.pointAlong(e, Math.min(6, e.length * 0.5), atA, q);
      // the plate runs the way its street runs, and reads from both sides
      const nx = -q.dz;
      const nz = q.dx;
      for (const s of [1, -1]) {
        items.push({
          text: e.name, sub: area ? `${area} Mah.` : '', kind: 'sokak', w: 1.55, h: 0.4,
          x: spot.x + nx * 0.05 * s, y: y + 2.5 + i * 0.42, z: spot.z + nz * 0.05 * s, nx: nx * s, nz: nz * s, once: `${e.name}|${area}`
        });
      }
    });
  }

  _face(i, f = BLD.face[i]) {
    const [lx, lz, nx, nz, span] = FACES[f](BLD.hw[i], BLD.hd[i]);
    const c = Math.cos(BLD.rot[i]);
    const s = Math.sin(BLD.rot[i]);
    return { x: BLD.x[i] + lx * c + lz * s, z: BLD.z[i] - lx * s + lz * c, nx: nx * c + nz * s, nz: -nx * s + nz * c, span };
  }

  _door(items, i, a) {
    const f = this._face(i);
    const side = Math.min(1.9, f.span * 0.3);
    const x = f.x + f.nz * side;
    const z = f.z - f.nx * side;
    items.push({
      text: String(a.no).slice(0, 7), sub: a.street, kind: 'kapi', w: 0.62, h: 0.44,
      x: x + f.nx * 0.09, y: this.ground.heightAt(f.x + f.nx * 0.6, f.z + f.nz * 0.6) + 2.25, z: z + f.nz * 0.09, nx: f.nx, nz: f.nz
    });
  }

  _board(items, i, name) {
    const kind = Object.keys(BOARD).find((k) => KIND[k] === BLD.kind[i]) || 'diger';
    const f = this._face(i);
    if (f.span < 4) return;
    const w = Math.min(f.span * 0.86, Math.max(2.6, name.length * 0.36));
    const h = Math.min(1.05, Math.max(0.5, (w / name.length) * 2.3));
    items.push({
      text: name, kind, w, h,
      x: f.x + f.nx * 0.13, y: this.ground.heightAt(f.x + f.nx, f.z + f.nz) + 3.45, z: f.z + f.nz * 0.13, nx: f.nx, nz: f.nz
    });
  }

  _stop(items, p) {
    const net = this.net;
    const r = net.nearestRoad(p.x, p.z);
    if (!r || r.deck) return;
    const e = net.edges[r.edge];
    const q = net.pointAlong(e, r.s, true, {});
    let s = (p.x - q.x) * -q.dz + (p.z - q.z) * q.dx >= 0 ? 1 : -1;
    if (e.oneway) s = 1;
    const off = e.width / 2 + 0.5;
    const x = q.x - q.dz * s * off + q.dx * 2.9;
    const z = q.z + q.dx * s * off + q.dz * 2.9;
    if (!this.props._clear(x, z, 0.1, 0.4)) return;
    const y = this.ground.heightAt(x, z);
    items.push({ pole: true, x, y, z, h: 3.05 });
    for (const k of [1, -1]) {
      items.push({
        text: p.name, sub: 'EGO · OTOBÜS', kind: 'durak', w: 1.3, h: 0.5, x: x + q.dx * 0.06 * k, y: y + 2.55, z: z + q.dz * 0.06 * k,
        nx: q.dx * k, nz: q.dz * k, once: `d${p.name}`
      });
    }
  }

  /** One picture for the lot, and the quads that show it. */
  * _paint(items) {
    const W = 1024;
    const half = QUALITY.tier === 'mobile' ? 0.5 : 1;
    const cells = new Map();
    const signs = items.filter((i) => !i.pole);
    // same height on the same shelf
    for (const it of signs) {
      const px = it.kind === 'sokak' ? [310, 80] : it.kind === 'kapi' ? [90, 64] : it.kind === 'durak' ? [208, 80] : [Math.min(1000, Math.max(120, Math.round((it.w / it.h) * 84))), 84];
      it.key = it.once || `${it.kind}${it.text}${it.x}`;
      if (!cells.has(it.key)) cells.set(it.key, { it, w: px[0], h: px[1] });
    }
    const list = [...cells.values()].sort((a, b) => b.h - a.h);
    let x = 0;
    let y = 0;
    let shelf = 0;
    for (const c of list) {
      if (x + c.w + 4 > W) { x = 0; y += shelf + 4; shelf = 0; }
      c.x = x; c.y = y;
      x += c.w + 4;
      shelf = Math.max(shelf, c.h);
    }
    const need = y + shelf + 8;
    const H = Math.min(2048, 2 ** Math.ceil(Math.log2(Math.max(64, need))));
    const canvas = document.createElement('canvas');
    canvas.width = W * half;
    canvas.height = H * half;
    const g = canvas.getContext('2d');
    g.scale(half, half);
    g.fillStyle = '#6f7478';
    g.fillRect(0, 0, W, H);
    let n = 0;
    for (const c of list) {
      if (c.y + c.h > H) { c.lost = true; continue; }
      draw(g, c.it, c.x, c.y, c.w, c.h);
      if (++n % 5 === 0) yield;
    }

    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];
    const quad = (px, py, pz, nx, nz, w, h, u0, v0, u1, v1) => {
      const b = pos.length / 3;
      const rx = nz;
      const rz = -nx;
      for (const [a, c, u, v] of [[-1, 0, u0, v0], [1, 0, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]]) {
        pos.push(px + rx * a * w * 0.5, py + c * h, pz + rz * a * w * 0.5);
        nor.push(nx, 0, nz);
        uv.push(u, v);
      }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    };
    const gu = 1 - 2 / W;
    const gv = 2 / H;
    for (const it of items) {
      if (it.pole) {
        for (const [a, b] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) quad(it.x + a * 0.04, it.y - 0.3, it.z + b * 0.04, a, b, 0.08, it.h + 0.3, gu, gv, gu, gv);
        continue;
      }
      const c = cells.get(it.key);
      if (c.lost) continue;
      quad(it.x, it.y, it.z, it.nx, it.nz, it.w, it.h, (c.x + 0.5) / W, 1 - (c.y + c.h - 0.5) / H, (c.x + c.w - 0.5) / W, 1 - (c.y + 0.5) / H);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0 });
    // the sheeting on a street sign throws headlights back; a little light of
    // its own after dark stands in for that
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uGlow = this.glow;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGlow;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uGlow;');
    };
    mat.customProgramCacheKey = () => 'tabela';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  setNight(v) { this.glow.value = 0.06 + v * 0.42; }
}

function draw(g, it, x, y, w, h) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  const fit = (text, size, max, weight = 600) => {
    g.font = `${weight} ${size}px ${FONT}`;
    const m = g.measureText(text).width;
    if (m > max) g.font = `${weight} ${Math.max(9, (size * max) / m)}px ${FONT}`;
  };
  if (it.kind === 'sokak') {
    g.fillStyle = '#f7f7f2';
    g.fillRect(x, y, w, h);
    g.fillStyle = '#1553b6';
    g.fillRect(x + 4, y + 4, w - 8, h - 8);
    g.fillStyle = '#fff';
    fit(it.text, 44, w - 26);
    g.fillText(it.text, x + w / 2, y + 32);
    fit(it.sub.toLocaleUpperCase('tr'), 18, w - 40);
    g.fillText(it.sub.toLocaleUpperCase('tr'), x + w / 2, y + 63);
  } else if (it.kind === 'kapi') {
    g.fillStyle = '#f7f7f2';
    g.fillRect(x, y, w, h);
    g.fillStyle = '#1553b6';
    g.fillRect(x + 3, y + 3, w - 6, h - 6);
    g.fillStyle = '#fff';
    fit(it.text, 42, w - 16);
    g.fillText(it.text, x + w / 2, y + 26);
    fit(it.sub, 12, w - 10);
    g.fillText(it.sub, x + w / 2, y + 53);
  } else if (it.kind === 'durak') {
    g.fillStyle = '#d9263e';
    g.fillRect(x, y, w, h);
    g.fillStyle = '#f7f1e5';
    g.fillRect(x + 4, y + 26, w - 8, h - 30);
    fit(it.sub, 18, w - 16);
    g.fillText(it.sub, x + w / 2, y + 14);
    g.fillStyle = '#14110f';
    fit(it.text, 32, w - 18);
    g.fillText(it.text, x + w / 2, y + 53);
  } else {
    const [bg, fg] = BOARD[it.kind] || ['#23262b', '#f7f1e5'];
    g.fillStyle = bg;
    g.fillRect(x, y, w, h);
    g.strokeStyle = fg;
    g.globalAlpha = 0.5;
    g.lineWidth = 2;
    g.strokeRect(x + 5, y + 5, w - 10, h - 10);
    g.globalAlpha = 1;
    g.fillStyle = fg;
    fit(it.text, 56, w - 34);
    g.fillText(it.text, x + w / 2, y + h / 2 + 2);
  }
  g.restore();
}
