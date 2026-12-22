import { BLD } from '../world/cityData.js';
import { straighten, goodCorners } from '../world/photoWalls.js';

const SIDE = 1600;

/** Reads a picture file, the right way up, no larger than it has to be. */
async function read(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, SIDE / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = Math.max(1, Math.round(img.height * k));
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height);
  img.close?.();
  return c;
}

/**
 * Hangs a photograph on a wall: which wall, which picture, where its corners
 * are. `done` is called when it is on, or when it was all a mistake.
 */
export function wallPhoto(i, buildings, done) {
  const spec = buildings.spec(i);
  const el = document.createElement('div');
  el.className = 'wall-photo';
  const say = document.createElement('p');
  say.className = 'wall-say';
  const row = document.createElement('div');
  row.className = 'map-card-row';
  const button = (label, cls, fn) => {
    const b = document.createElement('button');
    b.className = cls;
    b.textContent = label;
    b.addEventListener('click', fn);
    return b;
  };
  // walls worth a photograph, the street front first
  const walls = spec.faces.map((F, k) => ({ k, F })).filter(({ F }) => F.span > 2.2 && buildings._backing(spec, F) !== 'hidden')
    .sort((a, b) => (b.k === spec.face) - (a.k === spec.face) || b.F.span - a.F.span);
  let at = walls[0]?.k ?? spec.face;

  pick();
  return el;

  // ------------------------------------------------------- which wall
  function pick(note = '') {
    el.innerHTML = '';
    const plan = document.createElement('canvas');
    plan.width = 440; plan.height = 330;
    plan.className = 'wall-plan';
    const side = document.createElement('div');
    side.className = 'home-form';
    say.textContent = note || 'Hangi duvarın fotoğrafı? Planda duvara dokun, sonra o duvarın karşıdan çekilmiş fotoğrafını seç.';
    const has = !!spec.mine?.foto?.includes(at);
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.className = 'hidden';
    file.addEventListener('change', async () => {
      if (!file.files[0]) return;
      say.textContent = 'Fotoğraf açılıyor…';
      try { corners(await read(file.files[0])); } catch { pick('Bu dosya açılamadı. JPG ya da PNG bir fotoğraf seç.'); }
    });
    row.innerHTML = '';
    row.append(button(has ? 'FOTOĞRAFI DEĞİŞTİR' : 'FOTOĞRAF SEÇ', 'primary', () => file.click()));
    if (has) row.append(button('Kaldır', 'ghost-btn', async () => { await buildings.photos.remove(i, at); buildings.change(i); done(); }));
    row.append(button('Vazgeç', 'ghost-btn', done));
    const safe = document.createElement('p');
    safe.className = 'wall-safe';
    safe.textContent = 'Fotoğraf bu cihazda kalır, hiçbir yere gönderilmez.';
    side.append(say, row, safe, file);
    el.append(plan, side);
    drawPlan(plan);
    plan.addEventListener('click', (e) => {
      const r = plan.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width * plan.width;
      const y = (e.clientY - r.top) / r.height * plan.height;
      let best = null;
      for (const w of walls) {
        const [a, b] = w.line;
        const dx = b[0] - a[0]; const dy = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
        const d = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
        if (!best || d < best.d) best = { d, k: w.k };
      }
      if (best) { at = best.k; pick(); }
    });
  }

  /** The building from above, north up, with its street in front of it. */
  function drawPlan(c) {
    const ctx = c.getContext('2d');
    const all = spec.faces;
    const cx = BLD.x[i]; const cz = BLD.z[i];
    const far = Math.max(...all.map((F) => Math.hypot(F.x - cx, F.z - cz)));
    const s = Math.min(c.width, c.height) / 2 / (far * 1.35);
    const P = (x, z) => [c.width / 2 + (x - cx) * s, c.height / 2 + (z - cz) * s];
    ctx.fillStyle = '#26343a';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.beginPath();
    for (const F of all) ctx.lineTo(...P(F.x, F.z));
    ctx.closePath();
    ctx.fillStyle = '#8d8577';
    ctx.fill();
    ctx.lineCap = 'round';
    for (const F of all) line(F, '#5c564c', 5);
    for (const w of walls) {
      w.line = [P(w.F.x, w.F.z), P(w.F.x + w.F.ax * w.F.span, w.F.z + w.F.az * w.F.span)];
      line(w.F, spec.mine?.foto?.includes(w.k) ? '#10b7ac' : '#f7f1e5', 7);
    }
    const now = all[at];
    line(now, '#f5a81c', 13);
    ctx.font = '600 22px "TG Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const street = all[spec.face];
    const q = P(street.x + street.ax * street.span / 2 + street.ox * 30 / s, street.z + street.az * street.span / 2 + street.oz * 30 / s);
    ctx.fillStyle = '#f7f1e5';
    ctx.fillText('SOKAK', Math.max(34, Math.min(c.width - 34, q[0])), Math.max(14, Math.min(c.height - 14, q[1])));
    function line(F, colour, w) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(...P(F.x, F.z));
      ctx.lineTo(...P(F.x + F.ax * F.span, F.z + F.az * F.span));
      ctx.stroke();
    }
  }

  // ------------------------------------------------------- where it is
  function corners(photo) {
    el.innerHTML = '';
    const img = photo.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, photo.width, photo.height);
    const c = document.createElement('canvas');
    c.width = photo.width; c.height = photo.height;
    c.className = 'wall-corners';
    const side = document.createElement('div');
    side.className = 'home-form';
    const out = document.createElement('div');
    out.className = 'wall-out';
    say.textContent = 'Dört noktayı duvarın köşelerine sürükle: üsttekiler çatının altına, alttakiler yere. ' +
      `Bina oyunda ${spec.floors} katlı; farklıysa önce Kat sayısını düzelt.`;
    const { width: W, height: H } = photo;
    const P = [[0.2, 0.85], [0.8, 0.85], [0.8, 0.2], [0.2, 0.2]].map(([x, y]) => ({ x: x * W, y: y * H }));
    const ok = button('DUVARA AS', 'primary', async () => {
      ok.disabled = true;
      const flat = straighten(img, P, spec.faces[at], spec.top);
      if (!flat) { ok.disabled = false; return; }
      try {
        await buildings.photos.add(i, at, flat, at === spec.face);
        buildings.change(i);
        done();
      } catch {
        say.textContent = 'Fotoğraf saklanamadı. Gizli penceredeysen normal pencerede aç, cihazda yer kalmadıysa yer aç.';
        ok.disabled = false;
      }
    });
    row.innerHTML = '';
    row.append(ok, button('Başka fotoğraf', 'ghost-btn', () => pick()));
    side.append(say, out, row);
    el.append(c, side);

    let held = -1;
    let queued = false;
    const paint = () => {
      queued = false;
      const good = goodCorners(P);
      const ctx = c.getContext('2d');
      const k = W / (c.clientWidth || W);      // canvas pixels to one on the screen
      ctx.drawImage(photo, 0, 0);
      ctx.fillStyle = 'rgba(12,16,18,.55)';
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      P.forEach((p, q) => (q ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill('evenodd');
      ctx.strokeStyle = good ? '#f5a81c' : '#d9263e';
      ctx.lineWidth = 2.5 * k;
      ctx.beginPath();
      P.forEach((p, q) => (q ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      P.forEach((p, q) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, (q === held ? 15 : 11) * k, 0, 7);
        ctx.fillStyle = 'rgba(20,17,15,.35)';
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2 * k, 0, 7);
        ctx.fillStyle = '#fff';
        ctx.fill();
      });
      if (held >= 0) {
        // the finger is on the corner: show it larger, out of the way
        const p = P[held];
        const r = 52 * k;
        const x = p.x < W / 2 ? W - r - 8 * k : r + 8 * k;
        const y = p.y < H / 2 ? H - r - 8 * k : r + 8 * k;
        const near = r / 3;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 7);
        ctx.fillStyle = '#14110f';
        ctx.fill();
        ctx.stroke();
        ctx.clip();
        ctx.drawImage(photo, p.x - near, p.y - near, near * 2, near * 2, x - r, y - r, r * 2, r * 2);
        ctx.lineWidth = 1.5 * k;
        ctx.beginPath();
        ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
        ctx.stroke();
        ctx.restore();
      }
      ok.disabled = !good;
      const flat = good && straighten(img, P, spec.faces[at], spec.top, 220);
      if (flat) out.replaceChildren(flat);
    };
    const later = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
    const where = (e) => {
      const r = c.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
    };
    c.addEventListener('pointerdown', (e) => {
      const p = where(e);
      const d = P.map((q) => Math.hypot(q.x - p.x, q.y - p.y));
      held = d.indexOf(Math.min(...d));
      c.setPointerCapture(e.pointerId);
      P[held] = p;
      later();
    });
    c.addEventListener('pointermove', (e) => {
      if (held < 0) return;
      const p = where(e);
      P[held] = { x: Math.max(0, Math.min(W, p.x)), y: Math.max(0, Math.min(H, p.y)) };
      later();
    });
    const drop = () => { held = -1; later(); };
    c.addEventListener('pointerup', drop);
    c.addEventListener('pointercancel', drop);
    requestAnimationFrame(paint);
  }
}
