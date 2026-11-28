import * as THREE from 'three';
import { makeRng } from './util/math.js';

const cache = new Map();

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finish(c, { repeat = [1, 1], srgb = true, aniso = 8 } = {}) {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = aniso;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function memo(key, build) {
  if (!cache.has(key)) cache.set(key, build());
  return cache.get(key);
}

/** Speckled asphalt with faint cracks and patch repairs. */
export function asphaltTexture() {
  return memo('asphalt', () => {
    const S = 512;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const rng = makeRng(4711);

    g.fillStyle = '#3a3d42';
    g.fillRect(0, 0, S, S);

    const img = g.getImageData(0, 0, S, S);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rng() - 0.5) * 46;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    }
    g.putImageData(img, 0, 0);

    // tar-sealed cracks
    g.strokeStyle = 'rgba(24,25,28,0.55)';
    for (let i = 0; i < 22; i++) {
      g.lineWidth = 1 + rng() * 2.2;
      g.beginPath();
      let x = rng() * S;
      let y = rng() * S;
      g.moveTo(x, y);
      for (let s = 0; s < 6; s++) {
        x += (rng() - 0.5) * 90;
        y += (rng() - 0.5) * 90;
        g.lineTo(x, y);
      }
      g.stroke();
    }

    // lighter asphalt patches
    for (let i = 0; i < 12; i++) {
      g.fillStyle = `rgba(${72 + rng() * 22 | 0},${74 + rng() * 22 | 0},${80 + rng() * 22 | 0},0.16)`;
      const w = 40 + rng() * 130;
      const h = 30 + rng() * 90;
      g.fillRect(rng() * S, rng() * S, w, h);
    }
    return finish(c, { repeat: [1, 1] });
  });
}

/** Dry Ankara grass — olive/khaki rather than lush green. */
export function grassTexture() {
  return memo('grass', () => {
    const S = 256;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const rng = makeRng(90210);
    // Neutral: the hue comes from the terrain's vertex colours, so the same
    // texture can be grass in a park and dust and gravel between apartments.
    g.fillStyle = '#8c8c8c';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 5200; i++) {
      const t = rng();
      const v = t > 0.72 ? 150 + rng() * 45 : 95 + rng() * 40;
      g.fillStyle = `rgba(${v | 0},${v | 0},${v | 0},0.5)`;
      g.fillRect(rng() * S, rng() * S, 1 + rng() * 3, 1 + rng() * 3);
    }
    return finish(c, { repeat: [1, 1] });
  });
}

/**
 * Kilit taşı: the interlocking concrete pavers every Ankara pavement is laid
 * in. Bone-shaped blocks about 22 × 11 cm in running bond, grey with the odd
 * paler or warmer one, the joints full of grit. The texture repeats every
 * four metres, so one image holds 18 × 36 of them.
 *
 * Returns the colour map; the matching bump map (raised blocks, sunk joints)
 * hangs off it as `.userData.bump`.
 */
export function sidewalkTexture() {
  return memo('sidewalk', () => {
    const S = 512;
    const COLS = 18;
    const ROWS = 36;
    const bw = S / COLS;
    const bh = S / ROWS;
    const rng = makeRng(31337);
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const b = canvas(S, S);
    const gb = b.getContext('2d');

    // the joints: sand and grit, darker than the blocks
    g.fillStyle = '#5f5b54';
    g.fillRect(0, 0, S, S);
    gb.fillStyle = '#202020';
    gb.fillRect(0, 0, S, S);

    // one bone: a rectangle pinched in at the middle of its long sides
    const bone = (ctx, x, y, w, h) => {
      const j = 1.2;               // half a joint
      const n = h * 0.16;          // depth of the waist
      const x0 = x + j, x1 = x + w - j, y0 = y + j, y1 = y + h - j;
      const xm = x + w / 2;
      ctx.beginPath();
      ctx.moveTo(x0 + 1.5, y0);
      ctx.lineTo(xm - w * 0.14, y0);
      ctx.lineTo(xm, y0 + n);
      ctx.lineTo(xm + w * 0.14, y0);
      ctx.lineTo(x1 - 1.5, y0);
      ctx.lineTo(x1, y0 + 1.5);
      ctx.lineTo(x1, y1 - 1.5);
      ctx.lineTo(x1 - 1.5, y1);
      ctx.lineTo(xm + w * 0.14, y1);
      ctx.lineTo(xm, y1 - n);
      ctx.lineTo(xm - w * 0.14, y1);
      ctx.lineTo(x0 + 1.5, y1);
      ctx.lineTo(x0, y1 - 1.5);
      ctx.lineTo(x0, y0 + 1.5);
      ctx.closePath();
    };

    for (let r = 0; r < ROWS; r++) {
      const shift = r % 2 ? bw / 2 : 0;
      for (let k = -1; k < COLS; k++) {
        const x = k * bw + shift;
        const y = r * bh;
        // grey, with a scatter of paler, darker and faintly warm blocks
        const t = rng();
        let v = 150 + (rng() - 0.5) * 26;
        let warm = 0;
        if (t > 0.94) v += 28;
        else if (t > 0.88) v -= 26;
        else if (t > 0.84) warm = 14;
        for (const dx of [0, S]) {
          if (x + dx > S || x + dx + bw < 0) continue;
          bone(g, x + dx, y, bw, bh);
          g.fillStyle = `rgb(${v + warm | 0},${v + warm * 0.4 | 0},${v - warm * 0.4 - 6 | 0})`;
          g.fill();
          bone(gb, x + dx, y, bw, bh);
          gb.fillStyle = '#d8d8d8';
          gb.fill();
        }
      }
    }
    // wear and grime on top
    for (let i = 0; i < 7000; i++) {
      const v = rng();
      g.fillStyle = v > 0.5 ? `rgba(255,255,255,${(v - 0.5) * 0.12})` : `rgba(0,0,0,${v * 0.14})`;
      g.fillRect(rng() * S, rng() * S, 1.5, 1.5);
    }
    for (let i = 0; i < 26; i++) {
      const x = rng() * S;
      const y = rng() * S;
      const r = 10 + rng() * 40;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(40,36,30,0.10)');
      grd.addColorStop(1, 'rgba(40,36,30,0)');
      g.fillStyle = grd;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }

    const tex = finish(c, { repeat: [1, 1] });
    tex.userData.bump = finish(b, { repeat: [1, 1], srgb: false });
    return tex;
  });
}

const FACADE_PALETTES = {
  // Ankara apartment blocks, from street photos of Keçiören and Etlik: the
  // plaster is painted, and painted in colour — egg-yolk yellow, salmon,
  // terracotta, sage — with plenty of cream and beige in between.
  sand:   { wall: '#d8bd8c', trim: '#bfa275', glass: '#2c3a4a' },
  cream:  { wall: '#eadcbb', trim: '#cfc09f', glass: '#31404f' },
  brick:  { wall: '#b9694c', trim: '#9b553c', glass: '#2b3846' },
  grey:   { wall: '#bdbab2', trim: '#a19e96', glass: '#2a3644' },
  ochre:  { wall: '#dba855', trim: '#bd8f42', glass: '#2d3b4b' },
  white:  { wall: '#ebe8df', trim: '#cfcbc0', glass: '#33424f' },
  teal:   { wall: '#a3b59a', trim: '#8a9b82', glass: '#28353f' },
  salmon: { wall: '#e2a28f', trim: '#c78774', glass: '#2c3a48' },
  yellow: { wall: '#ecc956', trim: '#cfaa3e', glass: '#2d3a48' },
  pink:   { wall: '#dcb0b0', trim: '#c09494', glass: '#2d3946' }
};

export const FACADE_KEYS = Object.keys(FACADE_PALETTES);

/** The plain wall and trim colours of a facade, for things built to match it. */
export function facadePalette(key) {
  return FACADE_PALETTES[key] || FACADE_PALETTES.sand;
}

/**
 * Builds a tiling apartment facade: one texture cell == one floor by one window bay.
 * Returns { map, emissiveMap } so windows can light up after dark.
 *
 * Drawn the way a typical Ankara block actually looks from the street: white
 * PVC windows split into a fixed pane and an opening one with a transom over
 * it, the aluminium box of a roller shutter above every window and the
 * shutter itself left at whatever height the tenant last pulled it to, a
 * marble sill, net curtains behind the glass, a few balconies glazed in to
 * make another room, and the grey streaks the rain leaves under each sill.
 *
 * The window opening keeps exactly the proportions of the old 64 px cell —
 * the near-field geometry in apartmentDetail.js is aligned to it.
 */
export function facadeTexture(key = 'sand', seed = 7) {
  return memo(`facade:${key}:${seed}`, () => {
    const pal = FACADE_PALETTES[key] || FACADE_PALETTES.sand;
    const CELL = 128;
    const K = CELL / 64;            // scale from the old layout
    const COLS = 4;
    const ROWS = 4;
    const W = CELL * COLS;
    const H = CELL * ROWS;
    const rng = makeRng(1000 + seed * 97);

    const c = canvas(W, H);
    const g = c.getContext('2d');
    const e = canvas(W, H);
    const ge = e.getContext('2d');

    g.fillStyle = pal.wall;
    g.fillRect(0, 0, W, H);
    ge.fillStyle = '#000';
    ge.fillRect(0, 0, W, H);

    // plaster: blotchy repaint patches, then fine grain
    for (let i = 0; i < 40; i++) {
      const r = 20 + rng() * 70;
      const x = rng() * W;
      const y = rng() * H;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = rng() > 0.5;
      grd.addColorStop(0, dark ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.05)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 26000; i++) {
      const v = rng();
      g.fillStyle = v > 0.5 ? `rgba(0,0,0,${(v - 0.5) * 0.09})` : `rgba(255,255,255,${v * 0.06})`;
      g.fillRect(rng() * W, rng() * H, 1.5, 1.5);
    }

    const curtainTones = ['#efe9dc', '#f3efe6', '#e7dfcf', '#ece6e0', '#ddd5c4'];

    for (let r = 0; r < ROWS; r++) {
      // one floor reads as one flat, so the glazed balcony runs the row
      const glazedRow = rng() > 0.78;
      for (let col = 0; col < COLS; col++) {
        const x = col * CELL;
        const y = r * CELL;

        // floor band: a moulded concrete ledge, lit on top, shadowed below
        g.fillStyle = pal.trim;
        g.fillRect(x, y + CELL - 7 * K, CELL, 7 * K);
        g.fillStyle = 'rgba(255,255,255,0.18)';
        g.fillRect(x, y + CELL - 7 * K, CELL, 2);
        g.fillStyle = 'rgba(0,0,0,0.22)';
        g.fillRect(x, y + CELL - 1, CELL, 1);

        // the window opening — same place as the 64 px layout
        const wx = x + 12 * K;
        const wy = y + 10 * K;
        const ww = CELL - 24 * K;
        const wh = CELL - 26 * K;

        // rain streaks from the sill down to the ledge
        for (let k = 0; k < 4; k++) {
          const sx = wx + rng() * ww;
          const grd = g.createLinearGradient(0, wy + wh, 0, y + CELL - 7 * K);
          grd.addColorStop(0, 'rgba(40,36,30,0.16)');
          grd.addColorStop(1, 'rgba(40,36,30,0)');
          g.fillStyle = grd;
          g.fillRect(sx, wy + wh + 4, 2 + rng() * 4, y + CELL - 7 * K - (wy + wh + 4));
        }

        const glazed = glazedRow && (col === 1 || col === 2);
        // plaster reveal around the opening
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);

        // glass with the sky in it
        g.fillStyle = pal.glass;
        g.fillRect(wx, wy, ww, wh);
        const grd = g.createLinearGradient(wx, wy, wx + ww * 0.6, wy + wh);
        grd.addColorStop(0, 'rgba(200,222,245,0.50)');
        grd.addColorStop(0.45, 'rgba(130,160,190,0.14)');
        grd.addColorStop(1, 'rgba(20,30,45,0.30)');
        g.fillStyle = grd;
        g.fillRect(wx, wy, ww, wh);

        // net curtains: pale, a little translucent, gathered on one side
        const tone = curtainTones[Math.floor(rng() * curtainTones.length)];
        const cover = 0.45 + rng() * 0.55;
        const fromLeft = rng() > 0.5;
        const cw = ww * cover;
        const cx0 = fromLeft ? wx : wx + ww - cw;
        g.globalAlpha = 0.55;
        g.fillStyle = tone;
        g.fillRect(cx0, wy + 3, cw, wh - 3);
        g.globalAlpha = 0.18;
        g.fillStyle = '#000';
        for (let f = 0; f < cw; f += 6) g.fillRect(cx0 + f, wy + 3, 2, wh - 3);
        g.globalAlpha = 1;

        // roller shutter, pulled down to wherever it was left
        const drop = rng() < 0.55 ? rng() * rng() * 0.9 : 0;
        if (drop > 0.04) {
          const sh = wh * drop;
          g.fillStyle = rng() > 0.4 ? '#e9e6de' : '#c9bea8';
          g.fillRect(wx, wy, ww, sh);
          g.fillStyle = 'rgba(0,0,0,0.13)';
          for (let sl = 4; sl < sh; sl += 5) g.fillRect(wx, wy + sl, ww, 1.2);
          g.fillStyle = 'rgba(0,0,0,0.3)';
          g.fillRect(wx, wy + sh - 2, ww, 2);
        }

        // white PVC frame: outer frame, a mullion, a transom over the opener
        const fw = 5;
        g.fillStyle = glazed ? '#b9bcbf' : '#f2f1ec';
        g.fillRect(wx, wy, ww, fw);
        g.fillRect(wx, wy + wh - fw, ww, fw);
        g.fillRect(wx, wy, fw, wh);
        g.fillRect(wx + ww - fw, wy, fw, wh);
        const mx = wx + ww * (rng() > 0.5 ? 0.5 : 0.62);
        g.fillRect(mx - 2, wy, 4, wh);
        const ty = wy + wh * 0.26;
        g.fillRect(fromLeft ? mx : wx, ty - 2, fromLeft ? wx + ww - mx : mx - wx, 4);
        // a hint of depth: shadow inside the top and left of the frame
        g.fillStyle = 'rgba(0,0,0,0.18)';
        g.fillRect(wx + fw, wy + fw, ww - fw * 2, 2);
        g.fillRect(wx + fw, wy + fw, 2, wh - fw * 2);

        // shutter box above the window
        g.fillStyle = '#e3e0d8';
        g.fillRect(wx - 2, wy - 10, ww + 4, 9);
        g.fillStyle = 'rgba(0,0,0,0.2)';
        g.fillRect(wx - 2, wy - 2, ww + 4, 1.5);

        // marble sill, overhanging, with its shadow
        g.fillStyle = '#ece8df';
        g.fillRect(wx - 6, wy + wh, ww + 12, 5);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(wx - 6, wy + wh + 5, ww + 12, 3);

        if (glazed) {
          // glazed-in balcony: an aluminium band across the bay at rail height
          g.fillStyle = '#c7cacd';
          g.fillRect(x, y + CELL - 7 * K - 26, CELL, 26);
          g.fillStyle = 'rgba(0,0,0,0.12)';
          for (let k = 0; k < 4; k++) g.fillRect(x + k * CELL / 4, y + CELL - 7 * K - 26, 2, 26);
        } else if (rng() > 0.62) {
          // open balcony rail: steel bars and a top rail
          g.fillStyle = 'rgba(50,52,55,0.85)';
          g.fillRect(x + 10, y + CELL - 7 * K - 28, CELL - 20, 4);
          for (let b = 0; b < 14; b++) {
            g.fillRect(x + 12 + b * ((CELL - 24) / 14), y + CELL - 7 * K - 28, 2, 26);
          }
        }

        // an AC unit or a satellite dish here and there
        if (rng() > 0.8) {
          g.fillStyle = '#dcdcd7';
          g.fillRect(x + CELL - 30, y + CELL - 7 * K - 26, 22, 16);
          g.fillStyle = 'rgba(0,0,0,0.3)';
          g.beginPath();
          g.arc(x + CELL - 19, y + CELL - 7 * K - 18, 5, 0, Math.PI * 2);
          g.fill();
        } else if (rng() > 0.9) {
          g.fillStyle = '#e8e7e2';
          g.beginPath();
          g.ellipse(x + 14, y + CELL - 7 * K - 24, 9, 11, -0.3, 0, Math.PI * 2);
          g.fill();
        }

        // lit-window mask: warm interiors, a few cool ones; the curtain
        // softens it and a lowered shutter blocks it
        if (rng() > 0.42) {
          const warm = rng() > 0.24;
          ge.fillStyle = warm ? '#ffcb75' : '#cfe6ff';
          ge.globalAlpha = 0.55 + rng() * 0.45;
          const top = wy + wh * drop;
          ge.fillRect(wx + fw, top, ww - fw * 2, wy + wh - fw - top);
          ge.globalAlpha = 1;
        }
      }
    }

    return {
      map: finish(c, { repeat: [1, 1] }),
      emissiveMap: finish(e, { repeat: [1, 1], srgb: true })
    };
  });
}

/**
 * Clay roof tiles, the half-round Turkish kind, laid in courses. One repeat
 * is two metres along the eaves by two up the slope.
 */
export function roofTileTexture() {
  return memo('roof-tiles', () => {
    const S = 256;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const rng = makeRng(808);
    g.fillStyle = '#8f4330';
    g.fillRect(0, 0, S, S);
    const cols = 12;
    const rows = 8;
    const tw = S / cols;
    const th = S / rows;
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        const x = k * tw + (r % 2 ? tw / 2 : 0);
        const y = r * th;
        const v = 0.82 + rng() * 0.3;
        const base = [168 * v, 82 * v, 56 * v].map((n) => Math.min(255, n | 0));
        const grd = g.createLinearGradient(x, 0, x + tw, 0);
        grd.addColorStop(0, `rgb(${base[0] * 0.62 | 0},${base[1] * 0.62 | 0},${base[2] * 0.62 | 0})`);
        grd.addColorStop(0.45, `rgb(${base[0]},${base[1]},${base[2]})`);
        grd.addColorStop(1, `rgb(${base[0] * 0.55 | 0},${base[1] * 0.55 | 0},${base[2] * 0.55 | 0})`);
        g.fillStyle = grd;
        for (const dx of [0, -S]) g.fillRect(x + dx + 1, y, tw - 2, th - 2);
        // the lower lip of each course casts a shadow on the one below
        g.fillStyle = 'rgba(0,0,0,0.35)';
        for (const dx of [0, -S]) g.fillRect(x + dx + 1, y + th - 3, tw - 2, 3);
        // moss and soot
        if (rng() > 0.85) {
          g.fillStyle = `rgba(${rng() > 0.5 ? '60,70,40' : '30,28,26'},0.25)`;
          g.fillRect(x + rng() * tw * 0.5, y + rng() * th * 0.5, tw * 0.5, th * 0.4);
        }
      }
    }
    return finish(c, { repeat: [1, 1] });
  });
}

/** Ground-floor shopfronts: glazing, signage bands, roller shutters. */
export function shopTexture(seed = 3) {
  return memo(`shop:${seed}`, () => {
    const CELL = 96;
    const COLS = 4;
    const W = CELL * COLS;
    const H = CELL;
    const rng = makeRng(500 + seed * 31);
    const c = canvas(W, H);
    const g = c.getContext('2d');
    const e = canvas(W, H);
    const ge = e.getContext('2d');

    g.fillStyle = '#8d8a84';
    g.fillRect(0, 0, W, H);
    ge.fillStyle = '#000';
    ge.fillRect(0, 0, W, H);

    const signColors = ['#d0342c', '#1f6fb2', '#2e8b57', '#e0a800', '#7a3fa0', '#c2410c', '#0f766e'];

    for (let col = 0; col < COLS; col++) {
      const x = col * CELL;
      // signage band
      const sc = signColors[Math.floor(rng() * signColors.length)];
      g.fillStyle = sc;
      g.fillRect(x + 2, 6, CELL - 4, 20);
      ge.fillStyle = sc;
      ge.globalAlpha = 0.9;
      ge.fillRect(x + 2, 6, CELL - 4, 20);
      ge.globalAlpha = 1;

      // fake lettering
      g.fillStyle = 'rgba(255,255,255,0.85)';
      let lx = x + 10;
      const words = 1 + Math.floor(rng() * 2);
      for (let w = 0; w < words; w++) {
        const letters = 3 + Math.floor(rng() * 5);
        for (let l = 0; l < letters; l++) {
          g.fillRect(lx, 13, 4, 8);
          lx += 6;
        }
        lx += 6;
      }

      if (rng() > 0.78) {
        // closed roller shutter
        g.fillStyle = '#7f8288';
        g.fillRect(x + 4, 30, CELL - 8, H - 34);
        g.fillStyle = 'rgba(0,0,0,0.18)';
        for (let s = 0; s < 14; s++) g.fillRect(x + 4, 32 + s * 4, CELL - 8, 1.6);
      } else {
        // glazed front
        g.fillStyle = '#20303c';
        g.fillRect(x + 4, 30, CELL - 8, H - 34);
        const grd = g.createLinearGradient(x, 30, x + CELL, H);
        grd.addColorStop(0, 'rgba(220,235,250,0.35)');
        grd.addColorStop(1, 'rgba(20,30,45,0.15)');
        g.fillStyle = grd;
        g.fillRect(x + 4, 30, CELL - 8, H - 34);
        g.fillStyle = 'rgba(240,240,235,0.6)';
        g.fillRect(x + CELL / 2 - 1, 30, 2, H - 34);
        ge.fillStyle = '#fff3d0';
        ge.globalAlpha = 0.8;
        ge.fillRect(x + 6, 32, CELL - 12, H - 38);
        ge.globalAlpha = 1;
      }
    }
    return {
      map: finish(c, { repeat: [1, 1] }),
      emissiveMap: finish(e, { repeat: [1, 1] })
    };
  });
}

/** Flat roof: gravel, water tanks are added as geometry elsewhere. */
export function roofTexture() {
  return memo('roof', () => {
    const S = 128;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const rng = makeRng(2024);
    g.fillStyle = '#57534c';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 2600; i++) {
      const v = 60 + rng() * 70;
      g.fillStyle = `rgba(${v | 0},${v | 0},${(v - 6) | 0},0.5)`;
      g.fillRect(rng() * S, rng() * S, 2, 2);
    }
    return finish(c, { repeat: [1, 1] });
  });
}

/** Turkish flag for the civic buildings. */
export function flagTexture() {
  return memo('flag', () => {
    const W = 192;
    const H = 128;
    const c = canvas(W, H);
    const g = c.getContext('2d');
    g.fillStyle = '#e30a17';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff';
    // crescent = big circle minus a smaller offset circle
    g.beginPath();
    g.arc(W * 0.375, H * 0.5, H * 0.25, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#e30a17';
    g.beginPath();
    g.arc(W * 0.42, H * 0.5, H * 0.2, 0, Math.PI * 2);
    g.fill();
    // five-pointed star
    g.fillStyle = '#fff';
    const cx = W * 0.545;
    const cy = H * 0.5;
    const R = H * 0.125;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? R : R * 0.42;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      i === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
    return finish(c, { repeat: [1, 1] });
  });
}

/** Soft round blob used for tyre smoke and headlight pools. */
export function softDotTexture() {
  return memo('softdot', () => {
    const S = 128;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.45, 'rgba(255,255,255,0.45)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
    return finish(c, { repeat: [1, 1], srgb: false });
  });
}

/** Elongated soft blob for skid marks. */
export function skidTexture() {
  return memo('skid', () => {
    const S = 64;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, S, 0);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(0.25, 'rgba(0,0,0,0.85)');
    grd.addColorStop(0.75, 'rgba(0,0,0,0.85)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
    return finish(c, { repeat: [1, 1], srgb: false });
  });
}

/** Signboard used by landmarks (metro entrance, hospital, stadium…). */
export function signTexture(text, bg = '#c8102e', fg = '#ffffff') {
  return memo(`sign:${text}:${bg}`, () => {
    const W = 512;
    const H = 128;
    const c = canvas(W, H);
    const g = c.getContext('2d');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = fg;
    g.font = 'bold 58px Inter, Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, W / 2, H / 2 + 4, W - 30);
    return finish(c, { repeat: [1, 1] });
  });
}

export function disposeTextureCache() {
  for (const v of cache.values()) {
    if (v?.dispose) v.dispose();
    else if (v?.map) { v.map.dispose(); v.emissiveMap?.dispose(); }
  }
  cache.clear();
}
