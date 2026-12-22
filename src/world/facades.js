import * as THREE from 'three';
import { makeRng } from '../util/math.js';
import { QUALITY } from '../quality.js';

/**
 * The skins of the city, and the one material that draws them all.
 *
 * Every wall and roof in Keçiören is drawn by a single material from a stack
 * of pictures, so a square of the city with a hundred and fifty buildings in
 * fifteen styles is one draw call. A picture covers four window bays by four
 * storeys. It does not hold final colours: plaster is painted near white and
 * takes the building's own colour, and the alpha channel says what each pixel
 * is made of — 0 plaster, ½ frames, sills and signs, 1 glass. The glass is
 * then finished in the shader, window by window: which ones have their
 * curtains drawn, which are lit at night, and what sky they reflect. That is
 * why a repeated picture never reads as repeated.
 */

export const BAY = 3.4;
export const FLOOR = 3.0;
export const SHOP_H = 4.2;

const S = 512;                 // painters work in these units
const C = S / 4;               // one bay by one storey
const MX = C / BAY;            // pixels per metre along
const MY = C / FLOOR;          // and up

const FRAME = '#808080';
const GLASS = '#ffffff';
const WALL = '#000000';

class Painter {
  constructor(px) {
    this.px = px;
    this.c = document.createElement('canvas');
    this.m = document.createElement('canvas');
    for (const c of [this.c, this.m]) c.width = c.height = px;
    this.g = this.c.getContext('2d', { willReadFrequently: true });
    this.k = this.m.getContext('2d', { willReadFrequently: true });
  }

  begin(seed, base = '#efeeea', rough = 1) {
    this.rng = makeRng(9000 + seed * 131);
    const { g, k, rng } = this;
    for (const x of [g, k]) { x.setTransform(this.px / S, 0, 0, this.px / S, 0, 0); x.globalAlpha = 1; }
    k.fillStyle = WALL;
    k.fillRect(0, 0, S, S);
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 2600 * rough; i++) {
      g.fillStyle = rng() > 0.5 ? `rgba(0,0,0,${rng() * 0.05})` : `rgba(255,255,255,${rng() * 0.06})`;
      const w = 1 + rng() * 3;
      g.fillRect(rng() * S, rng() * S, w, w);
    }
    // soot and rain, always from the top down
    for (let i = 0; i < 26 * rough; i++) {
      const x = rng() * S;
      const y = rng() * S;
      const h = 30 + rng() * 100;
      const gr = g.createLinearGradient(0, y, 0, y + h);
      gr.addColorStop(0, `rgba(60,55,48,${0.03 + rng() * 0.05})`);
      gr.addColorStop(1, 'rgba(60,55,48,0)');
      g.fillStyle = gr;
      g.fillRect(x, y, 2 + rng() * 9, h);
    }
  }

  /** A patch of something, with what it is made of. */
  rect(x, y, w, h, colour, kind = null) {
    this.g.fillStyle = colour;
    this.g.fillRect(x, y, w, h);
    if (kind) { this.k.fillStyle = kind; this.k.fillRect(x, y, w, h); }
  }

  /** Runs `fn(x, y, col, row)` with the corner of every bay, y at the ceiling. */
  each(fn) {
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) fn(c * C, r * C, c, r);
  }

  /**
   * A window: set back in the wall, frame, panes and a sill.
   * @param x,y,w,h the opening @param {number} panes across
   */
  window(x, y, w, h, panes = 2, { frame = '#eceae4', top = 0, sill = true, bar = 3 } = {}) {
    const { g } = this;
    this.rect(x - 2, y - 2, w + 4, h + 4, 'rgba(70,64,56,0.55)');
    this.rect(x, y, w, h, frame, FRAME);
    const pw = (w - bar * (panes + 1)) / panes;
    for (let i = 0; i < panes; i++) {
      const px = x + bar + i * (pw + bar);
      if (top) {
        this.rect(px, y + bar, pw, top - bar, '#46525c', GLASS);
        this.rect(px, y + top + bar, pw, h - top - bar * 2, '#46525c', GLASS);
      } else this.rect(px, y + bar, pw, h - bar * 2, '#46525c', GLASS);
    }
    // the lintel's shadow on the recessed frame
    const gr = g.createLinearGradient(0, y, 0, y + 9);
    gr.addColorStop(0, 'rgba(0,0,0,0.5)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x, y, w, 9);
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(x, y, 2, h);
    if (sill) {
      this.rect(x - 5, y + h, w + 10, 4, '#dedbd3', FRAME);
      this.rect(x - 4, y + h + 4, w + 8, 3, 'rgba(0,0,0,0.28)');
      const st = g.createLinearGradient(0, y + h + 6, 0, y + h + 40);
      st.addColorStop(0, 'rgba(70,64,54,0.15)');
      st.addColorStop(1, 'rgba(70,64,54,0)');
      g.fillStyle = st;
      g.fillRect(x - 3, y + h + 6, 5, 34);
      g.fillRect(x + w - 2, y + h + 6, 5, 34);
    }
  }

  ac(x, y) {
    this.rect(x, y, 24, 17, '#e3e3de', FRAME);
    this.rect(x, y + 17, 24, 3, 'rgba(0,0,0,0.3)');
    this.g.strokeStyle = 'rgba(80,80,80,0.55)';
    this.g.lineWidth = 1.2;
    this.g.beginPath();
    this.g.arc(x + 9, y + 8.5, 6, 0, 7);
    this.g.stroke();
  }

  rail(x, y, w, h, colour = '#3d4145', step = 6) {
    for (let i = 0; i <= w; i += step) this.rect(x + i, y, 1.4, h, colour, FRAME);
    this.rect(x - 1, y - 2, w + 3, 3, colour, FRAME);
  }

  /** RGBA rows, bottom one first, as the shader wants them. */
  read(out, at) {
    const n = this.px;
    const a = this.g.getImageData(0, 0, n, n).data;
    const b = this.k.getImageData(0, 0, n, n).data;
    for (let y = 0; y < n; y++) {
      let i = (n - 1 - y) * n * 4;
      let o = at + y * n * 4;
      for (let x = 0; x < n; x++, i += 4, o += 4) {
        out[o] = a[i]; out[o + 1] = a[i + 1]; out[o + 2] = a[i + 2]; out[o + 3] = b[i];
      }
    }
  }
}

const SHOPS = [
  ['BAKKAL', '#c8102e', '#fff'], ['ECZANE', '#f4f4f0', '#c8102e'], ['FIRIN', '#7a3b12', '#ffe7b0'], ['KUAFÖR', '#1b1b1f', '#f0c8d8'],
  ['MARKET', '#e8590c', '#fff'], ['KASAP', '#8c1220', '#fff'], ['BERBER', '#14375e', '#fff'], ['LOKANTA', '#9b1c1c', '#ffe08a'],
  ['KIRTASİYE', '#0b7285', '#fff'], ['MANAV', '#2b8a3e', '#fff'], ['DÖNER', '#d9480f', '#fff3bf'], ['EMLAK', '#1864ab', '#fff'],
  ['PASTANE', '#862e58', '#ffe3ec'], ['TERZİ', '#495057', '#fff'], ['NALBUR', '#e6a700', '#1b1b1f'], ['ÇAY OCAĞI', '#5c2a12', '#ffd8a8'],
  ['KURUYEMİŞ', '#4a2c17', '#ffd43b'], ['TELEFON', '#1b1b1f', '#4dabf7'], ['OPTİK', '#0c4a6e', '#fff'], ['ÇİÇEKÇİ', '#b0215e', '#fff'],
  ['PİDE', '#a61e1e', '#fff'], ['TUHAFİYE', '#5f3dc4', '#fff'], ['OTO LASTİK', '#212529', '#ffd43b'], ['SÜT ÜRÜNLERİ', '#e7f5ff', '#1864ab'],
  ['ÇİĞ KÖFTE', '#c92a2a', '#fff'], ['GİYİM', '#212529', '#fff'], ['MOBİLYA', '#6d4c33', '#fff'], ['KAHVALTI', '#f59f00', '#3b2106'],
  ['HALI YIKAMA', '#1971c2', '#fff'], ['ANAHTAR', '#c8102e', '#ffe066'], ['TATLICI', '#5c1a3a', '#ffd8a8'], ['BİLGİSAYAR', '#0b3d2e', '#b2f2bb']
];

function shopRow(p, list) {
  p.begin(90 + list.length, '#c9c5bb', 0.6);
  const { g, k, rng } = p;
  // a picture is four shops by four, each one bay wide and a shop floor high
  const M = C / SHOP_H;
  p.each((x, y, c, r) => {
    const [name, bg, fg] = list[r * 4 + c];
    const shut = rng() > 0.84;
    const top = y + 0.35 * M;
    const signH = 0.8 * M;
    // opening
    const oy = top + signH + 4;
    const oh = y + C - oy - 3;
    p.rect(x + 3, oy - 3, C - 6, oh + 6, '#4e4a44');
    if (shut) {
      p.rect(x + 5, oy, C - 10, oh, '#8d9196', FRAME);
      for (let i = 0; i < oh; i += 5) p.rect(x + 5, oy + i, C - 10, 1.6, 'rgba(0,0,0,0.22)');
    } else {
      p.rect(x + 5, oy, C - 10, oh, '#2b2e31', FRAME);
      const door = rng() > 0.5 ? 0 : 1;
      const dw = 30;
      const wx = door ? x + 8 : x + 8 + dw + 3;
      const ww = C - 16 - dw - 3;
      p.rect(wx, oy + 3, ww, oh - 14, '#5b5447', GLASS);
      p.rect(door ? wx + ww + 3 : x + 8, oy + 3, dw, oh - 6, '#4a463e', GLASS);
      // goods in the window
      for (let i = 0; i < 16; i++) {
        const h = 4 + rng() * 12;
        g.fillStyle = `hsl(${rng() * 360 | 0} ${30 + rng() * 40 | 0}% ${40 + rng() * 30 | 0}%)`;
        g.fillRect(wx + 2 + rng() * (ww - 10), oy + oh - 13 - h, 4 + rng() * 6, h);
      }
    }
    // sign: a lit box over the opening
    p.rect(x + 3, top, C - 6, signH, bg, '#a0a0a0');
    p.rect(x + 3, top + signH, C - 6, 3, 'rgba(0,0,0,0.4)');
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fillRect(x + 3, top, C - 6, 2);
    g.fillStyle = fg;
    let f = 19;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    do { g.font = `800 ${f}px "Arial Narrow", Arial, sans-serif`; f -= 1; } while (g.measureText(name).width > C - 18 && f > 8);
    g.fillText(name, x + C / 2, top + signH / 2 + 1);
    // a strip of awning on some
    if (rng() > 0.62) {
      const n = 9;
      const alt = rng() > 0.5 ? bg : '#b8332a';
      for (let i = 0; i < n; i++) p.rect(x + 2 + (i * (C - 4)) / n, oy - 2, (C - 4) / n + 0.5, 13, i % 2 ? '#f1ede2' : alt, FRAME);
      p.rect(x + 2, oy + 11, C - 4, 4, 'rgba(0,0,0,0.35)');
    }
    k.globalAlpha = 1;
  });
}

/**
 * The pictures, in the order they are stacked. `win` says where the windows
 * sit (half width as a share of the bay, foot and head in metres above the
 * floor), so sills and frames can be modelled over them up close.
 */
export const SKINS = [
  { key: 'pvc', win: [0.27, 0.95, 2.35], paint(p) {
    p.begin(1);
    p.each((x, y) => {
      p.rect(x, y + C - 5, C, 5, 'rgba(0,0,0,0.07)');
      const w = 0.54 * C;
      p.window(x + (C - w) / 2, y + C - 2.35 * MY, w, 1.4 * MY, 2);
      if (p.rng() > 0.74) p.ac(x + C - 27, y + C - 0.95 * MY + 6);
    });
  } },
  { key: 'camli', win: null, paint(p) {
    // glazed-in balconies between ordinary windows
    p.begin(2);
    p.each((x, y, c) => {
      if (c & 1) {
        p.rect(x, y, C, C, 'rgba(0,0,0,0.05)');
        const w = 0.88 * C;
        const x0 = x + (C - w) / 2;
        p.rect(x0 - 3, y + C - 2.72 * MY - 3, w + 6, 2.72 * MY + 3, 'rgba(50,46,40,0.35)');
        p.rect(x0, y + C - 0.95 * MY, w, 0.95 * MY, '#d8d5cc');
        p.rect(x0, y + C - 0.95 * MY, w, 3, '#8b8d8f', FRAME);
        p.window(x0, y + C - 2.7 * MY, w, 1.75 * MY, 5, { sill: false, bar: 2 });
        p.rect(x0 - 3, y + C - 6, w + 6, 6, '#bdbab1');
      } else {
        const w = 0.5 * C;
        p.window(x + (C - w) / 2, y + C - 2.35 * MY, w, 1.4 * MY, 2);
        if (p.rng() > 0.7) p.ac(x + 3, y + C - 0.95 * MY + 7);
      }
    });
  } },
  { key: 'bantli', win: [0.36, 1.0, 2.4], paint(p) {
    p.begin(3);
    p.each((x, y) => {
      p.rect(x, y + C - 0.88 * MY, C, 0.88 * MY, '#c2beb4');
      p.rect(x, y + C - 0.9 * MY, C, 2, 'rgba(255,255,255,0.5)');
      p.rect(x, y + C - 2, C, 2, 'rgba(0,0,0,0.3)');
      const w = 0.72 * C;
      p.window(x + (C - w) / 2, y + C - 2.4 * MY, w, 1.4 * MY, 3);
    });
  } },
  { key: 'fransiz', win: [0.21, 0.12, 2.42], paint(p) {
    p.begin(4);
    p.each((x, y, c) => {
      if (c % 2 === 0) p.rect(x + 0.12 * C, y, 0.76 * C, C, '#cfcac0');
      const w = 0.42 * C;
      const x0 = x + (C - w) / 2;
      p.window(x0, y + C - 2.42 * MY, w, 2.3 * MY, 2, { sill: false });
      p.rect(x0 - 6, y + C - 0.12 * MY, w + 12, 5, '#c9c6bd', FRAME);
      p.rail(x0 - 5, y + C - 1.08 * MY, w + 10, 0.94 * MY);
    });
  } },
  { key: 'modern', win: [0.33, 0.35, 2.65], paint(p) {
    p.begin(5, '#ecebe7', 0.5);
    p.each((x, y, c, r) => {
      if (c === 3) p.rect(x, y, C, C, '#8f8d88');
      p.rect(x, y + C - 3, C, 3, 'rgba(0,0,0,0.25)');
      p.rect(x, y, 1.5, C, 'rgba(0,0,0,0.16)');
      const w = 0.66 * C;
      p.window(x + (C - w) / 2 + ((r + c) % 2 ? 6 : -6), y + C - 2.65 * MY, w, 2.3 * MY, 2, { frame: '#34383c', top: 0.7 * MY, sill: false });
    });
  } },
  { key: 'eski', win: [0.17, 0.95, 2.2], paint(p) {
    p.begin(6, '#e6e2d8', 2.2);
    const { g, rng } = p;
    for (let i = 0; i < 16; i++) {
      // plaster that has come away
      g.fillStyle = `rgba(${150 + rng() * 30 | 0},${120 + rng() * 25 | 0},${100 + rng() * 20 | 0},0.22)`;
      g.beginPath();
      g.ellipse(rng() * S, rng() * S, 5 + rng() * 20, 4 + rng() * 14, rng() * 3, 0, 7);
      g.fill();
    }
    p.each((x, y) => {
      const w = 0.34 * C;
      p.window(x + (C - w) / 2, y + C - 2.2 * MY, w, 1.25 * MY, 2, { frame: rng() > 0.5 ? '#6b4a2f' : '#e4e0d6' });
    });
  } },
  { key: 'ofis', win: null, paint(p) {
    p.begin(7, '#b9bcbe', 0.3);
    p.each((x, y) => {
      p.rect(x, y, C, C, '#5a6066', FRAME);
      for (let i = 0; i < 2; i++) {
        p.rect(x + 2 + i * (C / 2), y + 2, C / 2 - 4, C * 0.66, '#3f5161', GLASS);
        p.rect(x + 2 + i * (C / 2), y + C * 0.7, C / 2 - 4, C * 0.27, '#4c5a66', '#d0d0d0');
      }
    });
  } },
  { key: 'kamu', win: null, paint(p) {
    p.begin(8);
    p.each((x, y) => {
      p.rect(x, y + C - 0.8 * MY, C, 0.8 * MY, '#b4afa4');
      const w = 0.86 * C;
      p.window(x + (C - w) / 2, y + C - 2.6 * MY, w, 1.65 * MY, 3, { top: 0.45 * MY });
      p.rect(x, y, 5, C, '#d6d2c8');
    });
  } },
  { key: 'sanayi', win: null, paint(p) {
    p.begin(9, '#d5d6d4', 0.6);
    const { g } = p;
    for (let x = 0; x < S; x += 8) {
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, 0, 3, S);
      g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(x + 4, 0, 2, S);
    }
    for (let r = 0; r < 4; r += 2) {
      p.rect(0, r * C + 26, S, 34, '#777c80', FRAME);
      for (let x = 0; x < S; x += 32) p.rect(x + 2, r * C + 29, 28, 28, '#50606a', GLASS);
    }
  } },
  { key: 'sagir', win: null, paint(p) {
    p.begin(10, '#e9e6df', 1.8);
    p.each((x, y, c) => {
      p.rect(x, y + C - 3, C, 3, 'rgba(0,0,0,0.05)');
      if (c === 1) { p.rect(x + 50, y, 5, C, '#c4c1b8', FRAME); p.rect(x + 55, y, 3, C, 'rgba(0,0,0,0.16)'); }
      if (c === 3 && p.rng() > 0.5) p.window(x + 50, y + C - 2.1 * MY, 0.17 * C, 0.6 * MY, 1);
    });
  } },
  { key: 'tas', win: null, paint(p) {
    // dressed Ankara stone with pointed windows, for mosques and old halls
    p.begin(11, '#e5e0d2', 0.8);
    const { g, k, rng } = p;
    for (let r = 0; r < 16; r++) {
      for (let c = 0; c < 8; c++) {
        const o = r % 2 ? 32 : 0;
        g.fillStyle = `rgba(${rng() > 0.5 ? '255,250,235' : '110,98,80'},${rng() * 0.13})`;
        g.fillRect(c * 64 + o, r * 32, 64, 32);
        if (o && c === 7) g.fillRect(0, r * 32, 32, 32);
        g.fillStyle = 'rgba(90,80,66,0.25)';
        g.fillRect(c * 64 + o, r * 32, 1.4, 32);
      }
      g.fillStyle = 'rgba(90,80,66,0.28)';
      g.fillRect(0, r * 32, S, 1.4);
    }
    const arch = (ctx, x, y, w, h) => {
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      ctx.lineTo(x, y + h * 0.36);
      ctx.quadraticCurveTo(x, y + h * 0.12, x + w / 2, y);
      ctx.quadraticCurveTo(x + w, y + h * 0.12, x + w, y + h * 0.36);
      ctx.lineTo(x + w, y + h);
      ctx.closePath();
      ctx.fill();
    };
    for (let r = 0; r < 4; r += 2) {
      for (let c = 0; c < 4; c++) {
        const x = c * C + 36;
        const y = r * C + 34;
        g.fillStyle = '#bcb29b'; arch(g, x - 7, y - 9, 70, 190);
        g.fillStyle = '#d9d2bf'; k.fillStyle = FRAME; arch(g, x, y, 56, 178); arch(k, x, y, 56, 178);
        g.fillStyle = '#42525e'; k.fillStyle = GLASS; arch(g, x + 5, y + 7, 46, 168); arch(k, x + 5, y + 7, 46, 168);
        for (const [ax, ay, aw, ah] of [[x + 26, y + 8, 3, 168], [x + 5, y + 70, 46, 3], [x + 5, y + 122, 46, 3]]) p.rect(ax, ay, aw, ah, '#cfc7b2', FRAME);
      }
    }
  } },
  { key: 'dukkan1', win: null, paint(p) { shopRow(p, SHOPS.slice(0, 16)); } },
  { key: 'dukkan2', win: null, paint(p) { shopRow(p, SHOPS.slice(16)); } },
  { key: 'kiremit', win: null, paint(p) {
    // Marseille tiles, one picture to about five metres
    p.begin(14, '#dcd8d4', 0.4);
    const { g, rng } = p;
    const w = S / 20;
    const h = S / 16;
    for (let r = 0; r < 16; r++) {
      for (let c = 0; c < 20; c++) {
        const x = c * w;
        const y = r * h;
        const v = 178 + rng() * 74;
        g.fillStyle = `rgb(${v | 0},${v * 0.97 | 0},${v * 0.95 | 0})`;
        g.fillRect(x, y, w, h);
        const gr = g.createLinearGradient(x, 0, x + w, 0);
        gr.addColorStop(0, 'rgba(0,0,0,0.42)');
        gr.addColorStop(0.35, 'rgba(255,255,255,0.22)');
        gr.addColorStop(0.7, 'rgba(0,0,0,0.05)');
        gr.addColorStop(1, 'rgba(0,0,0,0.38)');
        g.fillStyle = gr;
        g.fillRect(x, y, w, h);
      }
      const sh = g.createLinearGradient(0, r * h, 0, r * h + 9);
      sh.addColorStop(0, 'rgba(0,0,0,0.5)');
      sh.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sh;
      g.fillRect(0, r * h, S, 9);
    }
  } },
  { key: 'dam', win: null, paint(p) {
    p.begin(15, '#cbc8c0', 2);
    const { g, rng } = p;
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(${rng() > 0.5 ? '40,38,34' : '255,250,240'},${0.03 + rng() * 0.07})`;
      g.beginPath();
      g.ellipse(rng() * S, rng() * S, 14 + rng() * 60, 10 + rng() * 40, rng() * 3, 0, 7);
      g.fill();
    }
    for (let x = 0; x < S; x += C) p.rect(x, 0, 2, S, 'rgba(0,0,0,0.16)');
  } }
];

export const SKIN = Object.fromEntries(SKINS.map((s, i) => [s.key, i]));

/** Plaster colours you actually see from the ring road. */
export const TINTS = [
  0xe3d6bc, 0xdcc9a4, 0xe9e2d0, 0xd8b98f, 0xd9a883, 0xc98f6d, 0xefe9dc, 0xc9cbc7,
  0xb9c3c4, 0xd6cfa6, 0xe6c9a8, 0xcfa58c, 0xb7a68e, 0xe8dcc4, 0xa9b7a4, 0xd3b7a7,
  0xf0ead8, 0xc4a57c, 0xd0c5b4, 0xbfae9a
];
export const ROOFS = [0x94563f, 0x8a4c3a, 0x9d6548, 0x7f4c3d, 0x96593f, 0x70493e, 0x86594d, 0x6f6a66];

const px = QUALITY.preset === 'dusuk' ? 256 : QUALITY.tier === 'mobile' ? 512 : 1024;
let stack = null;
const uNight = { value: 0 };
export { uNight as cityNight };

/** Paints every skin. A generator, because it is a second's work on a phone. */
export function* paintSkins() {
  if (stack) return stack;
  const p = new Painter(px);
  const data = new Uint8Array(px * px * 4 * SKINS.length);
  for (let i = 0; i < SKINS.length; i++) {
    SKINS[i].paint(p);
    p.read(data, i * px * px * 4);
    yield i / SKINS.length;
  }
  const tex = new THREE.DataArrayTexture(data, px, px, SKINS.length);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = QUALITY.tier === 'mobile' ? 4 : 12;
  tex.needsUpdate = true;
  return (stack = tex);
}

/** One skin on its own, for bricks cut out of it. */
export function skinTexture(i) {
  const n = px * px * 4;
  const tex = new THREE.DataTexture(stack.image.data.subarray(i * n, (i + 1) * n), px, px);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** One skin as a small picture on plaster of a given colour, for the drawing board. */
const painted = new Map();
export function paintedSkin(i, tint) {
  const id = `${i}/${tint}`;
  if (painted.has(id)) return painted.get(id);
  if (painted.size > 60) painted.clear();
  const S = 256;
  const step = px / S;
  const from = stack.image.data;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const out = ctx.createImageData(S, S);
  const T = [(tint >> 16) & 255, (tint >> 8) & 255, tint & 255];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const k = (i * px * px + Math.floor((S - 1 - y) * step) * px + Math.floor(x * step)) * 4;
      const o = (y * S + x) * 4;
      const a = from[k + 3];
      for (let q = 0; q < 3; q++) out.data[o + q] = a > 210 ? 46 + q * 9 : a < 66 ? (from[k + q] * T[q]) / 255 : from[k + q];
      out.data[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  painted.set(id, c);
  return c;
}

/** How dark it is, 0–1: lights the windows of the whole city at once. */
export function setCityNight(v) { uNight.value = v; }

/** Shared by the walls and by the bricks knocked out of them. */
export const PANE_GLSL = `
uniform float uNight;
float paneHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
/** What is behind a window: colour of the pane in rgb, how lit in a. */
vec4 paneLook(vec2 cell, float seed, float shop, out vec3 glow) {
  vec2 id = floor(cell);
  vec2 f = fract(cell);
  float h1 = paneHash(id + seed * 7.31);
  float h2 = paneHash(id.yx + seed * 3.17 + 19.7);
  float h3 = paneHash(id + seed * 1.93 + 51.1);
  float flat_ = smoothstep(0.12, 0.5, max(fwidth(cell.x), fwidth(cell.y)));
  vec3 room = mix(vec3(0.012, 0.016, 0.02), vec3(0.05, 0.055, 0.06), h1);
  // curtains either side, or a net across the whole window
  float side = abs(f.x - 0.5);
  float drape = step(0.35, h2) * smoothstep(0.0, 0.02, side - 0.30 + h3 * 0.20);
  float net = step(0.62, h1) * 0.55;
  vec3 cloth = mix(vec3(0.62, 0.58, 0.50), mix(vec3(0.42, 0.24, 0.2), vec3(0.34, 0.42, 0.46), h3), step(0.6, h3) * 0.7);
  float blind = step(0.78, h3) * step(0.62 - h1 * 0.35, f.y);
  float cover = max(max(drape, net), blind) * (1.0 - shop);
  cover = mix(cover, 0.3 * (1.0 - shop), flat_);
  vec3 col = mix(room, cloth * 0.75, cover);
  float on = step(h2 * 0.75 + h3 * 0.25, 0.42);
  on = mix(on, 0.4, flat_);
  on = mix(on, step(0.18, h1), shop);
  vec3 lamp = mix(vec3(1.0, 0.66, 0.33), vec3(0.8, 0.9, 1.0), step(0.8, h1));
  lamp = mix(lamp, mix(vec3(1.0, 0.82, 0.56), vec3(0.86, 0.95, 1.0), step(0.6, h2)), shop);
  glow = lamp * on * (0.55 + 0.45 * h3) * mix(1.0, 0.7, cover) * uNight;
  return vec4(col, on);
}`;

/**
 * The material of every wall and roof in the city.
 *
 * Per vertex: `uv` in bays and storeys, `color` the building's plaster, and
 * four bytes in `aFac`: which skin, a random number for the building, how
 * open to the sky the spot is, and whether it is a shop front.
 */
export function cityMaterial() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSkins = { value: stack };
    sh.uniforms.uNight = uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aFac;
varying vec2 vCell;
varying vec4 vFac;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCell = uv;
vFac = aFac;`)
      .replace('#include <uv_vertex>', '#include <uv_vertex>');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray uSkins;
varying vec2 vCell;
varying vec4 vFac;
${PANE_GLSL}`)
      .replace('#include <color_fragment>', `
vec4 skin = texture(uSkins, vec3(vCell * 0.25, floor(vFac.x + 0.5)));
float plaster = 1.0 - smoothstep(0.12, 0.4, skin.a);
float pane = smoothstep(0.72, 0.95, skin.a);
vec3 paneGlow;
vec4 look = paneLook(vCell, floor(vFac.y + 0.5), vFac.w, paneGlow);
vec3 body = skin.rgb * mix(vec3(1.0), vColor.rgb, plaster);
body *= mix(0.62, 1.0, vFac.z / 255.0);
diffuseColor.rgb = mix(body, mix(look.rgb, skin.rgb * 0.55, vFac.w), pane);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.07, pane);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <emissivemap_fragment>', `
// a shop shows its shelves, brightest under the ceiling lights
vec3 inside = mix(vec3(0.95), (skin.rgb * 1.5 + 0.1) * (0.22 + 0.5 * fract(vCell.y)), vFac.w);
totalEmissiveRadiance = paneGlow * pane * inside;
// shop signs are lit boxes
totalEmissiveRadiance += skin.rgb * step(0.56, skin.a) * step(skin.a, 0.7) * uNight * 1.25 * vFac.w;`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
// a pane is a mirror at a glance and a hole up close
material.specularColor = mix(material.specularColor, vec3(0.13, 0.145, 0.16), pane);
material.specularColorBlended = mix(material.specularColorBlended, vec3(0.13, 0.145, 0.16), pane);`);
  };
  mat.customProgramCacheKey = () => 'city';
  return mat;
}
