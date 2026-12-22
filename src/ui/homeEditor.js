import { BLD, KIND } from '../world/cityData.js';
import { SKIN, SKINS, TINTS, BAY, paintedSkin } from '../world/facades.js';
import { homeOf, setHomeLook } from '../world/homes.js';
import { wallPhoto } from './wallPhoto.js';
import { balconyBays } from '../world/buildings.js';

const FRONTS = [
  ['pvc', 'Düz pencereli'], ['camli', 'Cam balkonlu'], ['bantli', 'Bant pencereli'],
  ['fransiz', 'Fransız balkonlu'], ['modern', 'Yeni yapı'], ['eski', 'Eski yapı']
];
const WALLS = [...TINTS, 0xffffff, 0xf2d16b, 0xe08a4a, 0xb5533c, 0x8fb6c9, 0x7fa68a, 0x8a8f94, 0x5c4a42];
const PLACES = [['yan', 'İki yanda'], ['sol', 'Solda'], ['orta', 'Ortada'], ['sag', 'Sağda'], ['hepsi', 'Boydan boya']];
const TILE_TINTS = [0xb5573c, 0x9c4632, 0x7f4c3d, 0xc97a55, 0x6b4a42, 0x55585c];
const FLAT_TINTS = [0xb9b2a4, 0xe4e2dc, 0x8d8f90, 0x5d6063, 0x8f6d5c, 0x6f8f9c];
const css = (hex) => `#${hex.toString(16).padStart(6, '0')}`;

/** Mosques and sheds are built their own way; everything else can be told what it looks like. */
export const editable = (i) => i >= 0 && BLD.kind[i] !== KIND.cami && BLD.kind[i] !== KIND.kulube;

/**
 * "This is what my building really looks like": the form that says so, with a
 * drawing of the street front that follows along.
 */
export function homeEditor(i, buildings, done) {
  const x = BLD.x[i];
  const z = BLD.z[i];
  const el = document.createElement('div');
  el.className = 'home-edit';
  const view = document.createElement('canvas');
  view.width = 440; view.height = 330;
  const form = document.createElement('div');
  form.className = 'home-form';
  el.append(view, form);

  const change = (look) => { setHomeLook(x, z, look); buildings.change(i); draw(); };
  const row = (label, ...kids) => {
    const r = document.createElement('div');
    r.className = 'home-row';
    const l = document.createElement('span');
    l.textContent = label;
    const box = document.createElement('div');
    box.append(...kids);
    r.append(l, box);
    form.append(r);
  };
  const button = (label, on, fn) => {
    const b = document.createElement('button');
    b.className = `ghost-btn small${on ? ' on' : ''}`;
    b.textContent = label;
    b.setAttribute('aria-pressed', on);
    b.addEventListener('click', fn);
    return b;
  };
  const swatches = (list, now, fn) => list.map((hex) => {
    const b = document.createElement('button');
    b.className = `swatch${hex === now ? ' on' : ''}`;
    b.style.background = css(hex);
    b.setAttribute('aria-label', `Renk ${css(hex)}`);
    b.addEventListener('click', () => fn(hex));
    return b;
  });

  function draw() {
    const b = buildings.spec(i);
    form.innerHTML = '';
    const shots = b.mine?.foto?.length || 0;
    const add = button(shots ? `Fotoğraflar (${shots})` : 'Cepheye fotoğraf koy', false, () => {
      el.replaceChildren(wallPhoto(i, buildings, () => { el.replaceChildren(view, form); draw(); }));
    });
    row('Birebir', add);
    const from = document.createElement('p');
    from.className = 'home-from';
    from.textContent = b.seen ? 'Bu binanın rengi, balkonu ve dükkânı gerçek bir sokak fotoğrafından okundu (KartaView).'
      : 'Bu binanın fotoğrafı yok: rengi, balkonu ve dükkânı tahmin. Doğrusunu sen biliyorsan buradan düzelt.';
    form.append(from);
    const n = document.createElement('b');
    n.textContent = b.floors;
    row('Kat', button('−', false, () => change({ floors: Math.max(1, b.floors - 1) })), n,
      button('+', false, () => change({ floors: Math.min(40, b.floors + 1) })));
    row('Cephe', ...FRONTS.map(([key, name]) => button(name, SKIN[key] === b.skin, () => change({ skin: key }))));
    row('Duvar', ...swatches(WALLS, b.tint, (tint) => change({ tint, trim: b.trim, band: b.band || 'v' })));
    row('2. renk', button('Yok', !b.trim, () => change({ trim: 0 })), ...swatches(WALLS, b.trim, (trim) => change({ trim, band: b.band || 'v' })));
    if (b.trim) {
      row('Deseni', button('Dikey şerit', b.band !== 'h', () => change({ trim: b.trim, band: 'v' })),
        button('Yatay kuşak', b.band === 'h', () => change({ trim: b.trim, band: 'h' })));
    }
    row('Çatı', button('Kiremit', b.pitched, () => change({ roof: 'kiremit', roofTint: undefined })),
      button('Düz teras', !b.pitched, () => change({ roof: 'duz', roofTint: undefined })),
      ...swatches(b.pitched ? TILE_TINTS : FLAT_TINTS, b.roof, (roofTint) => change({ roof: b.pitched ? 'kiremit' : 'duz', roofTint })));
    row('Altı', button('Dükkân', b.shops, () => change({ shops: true })), button('Daire', !b.shops, () => change({ shops: false })));
    if (b.skin !== SKIN.camli) {
      const glazed = !!b.mine?.glazed;
      row('Balkon', button('Yok', !b.balcony, () => change({ balcony: false })),
        button('Açık', b.balcony && !glazed, () => change({ balcony: true, glazed: false, where: b.mine?.where || 'yan' })),
        button('Camlı', b.balcony && glazed, () => change({ balcony: true, glazed: true, where: b.mine?.where || 'yan' })));
      if (b.balcony) row('Yeri', ...PLACES.map(([key, name]) => button(name, b.mine?.where === key, () => change({ balcony: true, where: key }))));
    }
    const last = document.createElement('div');
    last.className = 'map-card-row';
    const ok = button('TAMAM', false, done);
    ok.className = 'primary';
    last.append(ok);
    if (homeOf(x, z)) last.append(button('Sıfırla', false, async () => { await buildings.photos.remove(i); change(null); }));
    form.append(last);
    front(view.getContext('2d'), b);
    if (b.mine?.foto?.includes(b.face)) {
      buildings.photos.picture(i, b.face).then((img) => { if (img) front(view.getContext('2d'), buildings.spec(i), img); });
    }
  }
  draw();
  return el;
}

/** The street front as an architect would draw it: square on, to scale. */
function front(ctx, b, photo = null) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.fillStyle = '#a9c9dc';
  ctx.fillRect(0, 0, W, H);
  const span = b.faces[b.face].span;
  const bays = Math.max(1, Math.round(span / BAY));
  const rows = b.body + (b.shops ? 1.15 : 0) + (b.pitched ? 1.1 : 0.4);
  const s = Math.min((W - 50) / span, (H - 40) / (rows * 3));
  const w = span * s;
  const fl = 3 * s;
  const x0 = (W - w) / 2;
  let y = H - 14;
  ctx.fillStyle = '#6d6b66';
  ctx.fillRect(0, y, W, H);
  const cell = (key, col, r, dx, dy, dw, dh, tint) => {
    const img = paintedSkin(SKIN[key], tint);
    const q = img.width / 4;
    ctx.drawImage(img, (((col % 4) + 4) % 4) * q, (3 - (((r % 4) + 4) % 4)) * q, q, q, dx, dy, dw + 0.6, dh + 0.6);
  };
  const bw = w / bays;
  if (b.shops) {
    const h = fl * 1.15;
    y -= h;
    for (let k = 0; k < bays; k++) cell(SKINS[b.shopSkin].key, b.u0 + k, b.shopRow, x0 + k * bw, y, bw, h, b.tint);
  }
  const v = b.trim && b.band === 'v' && bays > 2;
  const ends = b.seed & 1;
  const mid = bays >> 1;
  const second = (k) => v && (ends ? k === 0 || k === bays - 1 : k >= mid && k < mid + (bays > 5 ? 2 : 1));
  const out = b.balcony && b.skin !== SKIN.camli ? balconyBays(bays, b.mine?.where, b.r(29)) : [];
  for (let r = 0; r < b.body; r++) {
    y -= fl;
    for (let k = 0; k < bays; k++) {
      const shut = b.mine?.glazed && out.includes(k) && (r > 0 || b.shops);
      cell(shut ? 'camli' : SKINS[b.skin].key, shut ? 1 : b.u0 + k, b.v0 + r, x0 + k * bw, y, bw, fl, second(k) ? b.trim : b.tint);
    }
    if (b.trim && b.band === 'h' && r > 0) { ctx.fillStyle = css(b.trim); ctx.fillRect(x0, y + fl * 0.9, w, fl * 0.2); }
    if (b.mine?.glazed || (r === 0 && !b.shops)) continue;
    for (const k of out) {
      ctx.fillStyle = 'rgba(30,28,26,.35)';
      ctx.fillRect(x0 + k * bw + 1, y + fl * 0.62, bw - 2, fl * 0.06);
      ctx.fillStyle = css(b.trim || b.tint);
      ctx.fillRect(x0 + k * bw + 1, y + fl * 0.68, bw - 2, fl * 0.32);
      ctx.strokeStyle = 'rgba(30,28,26,.6)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + k * bw + 1, y + fl * 0.68, bw - 2, fl * 0.32);
    }
  }
  if (photo) {
    const F = b.faces[b.face];
    const h = (b.top - Math.min(F.gA, F.gB)) * s;
    ctx.drawImage(photo, x0, y, w, Math.min(h, H - 14 - y));
  }
  ctx.fillStyle = css(b.roof);
  if (b.pitched) {
    ctx.beginPath();
    ctx.moveTo(x0 - 0.5 * s, y); ctx.lineTo(x0 + w * 0.26, y - fl); ctx.lineTo(x0 + w * 0.74, y - fl); ctx.lineTo(x0 + w + 0.5 * s, y);
    ctx.fill();
  } else ctx.fillRect(x0, y - 3, w, 3);
}
