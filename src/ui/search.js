import { QUARTERS, PLACES, BLD, quarterAt } from '../world/cityData.js';
import { LANDMARKS, METRO_LINES } from '../world/mapData.js';

/**
 * Finding a street the way people type one: no accents, no full stops,
 * "sok" for Sokak, the door number tacked on the end.
 */

const LETTERS = { ı: 'i', İ: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c', â: 'a', î: 'i', û: 'u' };
const SHORT = {
  sk: 'sokak', sok: 'sokak', sokagi: 'sokak', sokak: 'sokak', cd: 'cadde', cad: 'cadde', caddesi: 'cadde', cadde: 'cadde',
  mah: 'mahalle', mahallesi: 'mahalle', blv: 'bulvar', bulv: 'bulvar', bulvari: 'bulvar', sht: 'sehit'
};

export function fold(s) {
  return s.toLocaleLowerCase('tr').replace(/[ışğüöçâîû]/g, (c) => LETTERS[c]).replace(/i̇/g, 'i');
}
const words = (s) => fold(s).split(/[^a-z0-9]+/).filter(Boolean).map((w) => SHORT[w] || w);

export class AddressBook {
  constructor(network) {
    this.network = network;
    this.items = null;
  }

  /** Read the first time somebody searches: it takes a moment. */
  _read() {
    const net = this.network;
    const main = net.mainEdges();
    const streets = new Map();
    for (const e of net.edges) {
      if (!e.name || e.tunnel) continue;
      const m = e.path[e.path.length >> 1];
      const q = quarterAt(m.x, m.z);
      const key = `${e.name}|${q?.name || ''}`;
      let s = streets.get(key);
      if (!s) streets.set(key, (s = { kind: 'sokak', name: e.name, area: q?.name || '', kec: !!q?.kec, len: 0, best: -1, x: 0, z: 0, edges: [] }));
      s.len += e.length;
      s.edges.push(e.id);
      const worth = e.length * (main[e.id] ? 1 : 0.01);
      if (worth > s.best) {
        s.best = worth;
        const p = net.pointAlong(e, e.length / 2);
        s.x = p.x; s.z = p.z;
      }
    }
    // door numbers, filed under the street they are written against
    this.doors = new Map();
    for (const [i, a] of BLD.addr) {
      const k = words(a.street).join(' ');
      if (!this.doors.has(k)) this.doors.set(k, []);
      this.doors.get(k).push({ no: a.no, x: BLD.x[i], z: BLD.z[i], area: quarterAt(BLD.x[i], BLD.z[i])?.name || '' });
    }
    const items = [...streets.values()];
    for (const q of QUARTERS) items.push({ kind: 'mahalle', name: `${q.name} Mahallesi`, area: q.kec ? 'Keçiören' : 'komşu ilçe', kec: q.kec, x: q.x, z: q.z, len: 5000 });
    for (const l of LANDMARKS) items.push({ kind: 'yer', name: l.name, area: quarterAt(l.x, l.z)?.name || '', kec: true, x: l.x, z: l.z, len: 9000 });
    for (const s of METRO_LINES[0].stations) items.push({ kind: 'yer', name: `${s.name} Metro`, area: 'M4', kec: true, x: s.x, z: s.z, len: 6000 });
    for (const p of PLACES) items.push({ kind: 'yer', name: p.name, area: quarterAt(p.x, p.z)?.name || '', kec: true, x: p.x, z: p.z, len: 300 });
    const named = new Set();
    for (const [i, name] of BLD.name) {
      const k = `${name}|${BLD.x[i] >> 6}|${BLD.z[i] >> 6}`;
      if (named.has(k)) continue;
      named.add(k);
      items.push({ kind: 'yer', name, area: quarterAt(BLD.x[i], BLD.z[i])?.name || '', kec: true, x: BLD.x[i], z: BLD.z[i], len: 200 });
    }
    for (const it of items) { it.w = words(it.name); it.a = words(it.area); it.text = it.w.join(' '); }
    this.items = items;
  }

  /**
   * @param {string} text what was typed
   * @returns {Array<{kind, name, area, x, z, door?, note?}>}
   */
  find(text, max = 24) {
    if (!this.items) this._read();
    const q = words(text);
    if (!q.length) return [];
    // "Yavuz Sokak 14", "Yavuz Sokak no 14/3", "599. Sokak 14-16": what is
    // written last is a door, unless a street goes by that number
    const tail = /^(.*\D[ .:]+)(\d+[a-z]?)((?:\s*[-/]\s*[0-9a-z]{1,4})*)\s*$/.exec(fold(text));
    const street = tail ? words(tail[1]).filter((w) => w !== 'no') : [];
    const run = (qs) => {
      const out = [];
      for (const it of this.items) {
        let score = 0;
        let ok = true;
        for (let i = 0; i < qs.length; i++) {
          const w = qs[i];
          const k = it.w.findIndex((t) => t.startsWith(w));
          if (k >= 0) score += (it.w[k] === w ? 12 : 6) + (k === i ? 4 : 0);
          else if (it.a.some((t) => t.startsWith(w))) score += 3;
          else if (w === 'mahalle' || w === 'sokak' || w === 'cadde') score -= 2;
          else { ok = false; break; }
        }
        if (!ok) continue;
        if (it.text === qs.join(' ')) score += 20;
        if (it.kec) score += 3;
        out.push([score + Math.min(3, it.len / 1500) - it.w.length * 0.4, it]);
      }
      return out.sort((a, b) => b[0] - a[0]).slice(0, max).map((o) => o[1]);
    };
    const whole = run(q.filter((w) => w !== 'no'));
    if (!street.length) return whole;
    const door = tail[2];
    const full = tail[2] + tail[3].replace(/\s/g, '');
    const digits = (t) => /^\d*/.exec(t)[0];
    const doors = [];
    const without = [];
    for (const it of run(street)) {
      if (it.kind !== 'sokak') continue;
      const list = (this.doors.get(it.text) || []).filter((d) => !it.area || d.area === it.area);
      const hit = list.find((d) => fold(d.no) === full) || list.find((d) => fold(d.no) === door) || list.find((d) => digits(d.no) === digits(door));
      if (hit) doors.push({ ...it, x: hit.x, z: hit.z, door: hit.no, exact: true });
      else without.push({ ...it, note: list.length ? `${full} numara haritada yok` : 'bu sokakta kapı numarası kayıtlı değil' });
    }
    const named = whole.filter((it) => it.w.includes(door));
    return [...doors, ...named, ...(named.length ? [] : without), ...whole.filter((it) => !named.includes(it))].slice(0, max);
  }

  /** What a point on the map is called. */
  describe(x, z) {
    const q = quarterAt(x, z);
    let name = '';
    let bd = 24 * 24;
    for (const [i, a] of BLD.addr) {
      const d = (BLD.x[i] - x) ** 2 + (BLD.z[i] - z) ** 2;
      if (d < bd) { bd = d; name = `${a.street} No: ${a.no}`; }
    }
    if (!name) {
      const r = this.network.nearestRoad(x, z);
      if (r) name = this.network.edges[r.edge].name || '';
    }
    return { name: name || 'İşaretli nokta', area: q?.name || '' };
  }
}
