/**
 * The marks the game uses for things you can go and do. One set, drawn with
 * a pen, for the maps, the signs in the world and the HUD.
 *
 * The festival's own is the koçboynuzu, the ram's-horn of Anatolian kilims:
 * a stem and two hooked horns. In a town named after its goats it needed no
 * further thought.
 */

export const COLOURS = {
  festival: '#f5a81c', yaris: '#d9263e', radar: '#10b7ac', hiz: '#4aa3ff', drift: '#b765e8', atlama: '#ff7a3c',
  pano: '#f7f1e5', ev: '#5ce08a', hedef: '#5ce08a', metro: '#d9263e'
};

/** The horns, on a grid ten units wide, centred on 0,0. */
export function horns(g) {
  g.moveTo(0, 5); g.lineTo(0, -4);
  g.moveTo(-4.5, -4); g.lineTo(4.5, -4); g.lineTo(4.5, 2); g.lineTo(2.2, 2); g.lineTo(2.2, -1.2);
  g.moveTo(-4.5, -4); g.lineTo(-4.5, 2); g.lineTo(-2.2, 2); g.lineTo(-2.2, -1.2);
}

const PEN = {
  festival: horns,
  pano: horns,
  yaris(g) {
    g.moveTo(-3.4, 5); g.lineTo(-3.4, -4.6); g.lineTo(4.4, -4.6); g.lineTo(2.4, -1.8); g.lineTo(4.4, 1); g.lineTo(-3.4, 1);
  },
  radar(g) { g.arc(0, 1.6, 4.6, Math.PI, 0); g.moveTo(0, 1.6); g.lineTo(2.6, -1.4); g.moveTo(-4.6, 4.4); g.lineTo(4.6, 4.4); },
  hiz(g) { g.moveTo(-4, -3.6); g.lineTo(-0.4, 0); g.lineTo(-4, 3.6); g.moveTo(0.4, -3.6); g.lineTo(4, 0); g.lineTo(0.4, 3.6); },
  drift(g) { g.moveTo(-4, 4.4); g.bezierCurveTo(-4, -2, 1, 3, 1, -4.4); g.moveTo(0, 4.4); g.bezierCurveTo(0, -1, 4.6, 2.4, 4.6, -3); },
  atlama(g) { g.moveTo(-5, 4); g.lineTo(0, 4); g.lineTo(0, 0.6); g.moveTo(-3, 0); g.quadraticCurveTo(0.4, -6.6, 4.4, -0.6); g.moveTo(4.6, -4); g.lineTo(4.4, -0.6); g.lineTo(1.4, -1.4); },
  ev(g) { g.moveTo(-5, 0); g.lineTo(0, -4.6); g.lineTo(5, 0); g.moveTo(-3.4, -1); g.lineTo(-3.4, 4.4); g.lineTo(3.4, 4.4); g.lineTo(3.4, -1); },
  hedef(g) { g.moveTo(-3, 5); g.lineTo(-3, -4.6); g.lineTo(4, -2); g.lineTo(-3, 0.6); },
  metro(g) { g.moveTo(-4, 4); g.lineTo(-4, -4); g.lineTo(0, 1.6); g.lineTo(4, -4); g.lineTo(4, 4); }
};

/** The mark on its own, as a stroke. */
export function drawMark(g, kind, x, y, size, colour, weight = 1.5) {
  g.save();
  g.translate(x, y);
  g.scale(size / 10, size / 10);
  g.beginPath();
  (PEN[kind] || horns)(g);
  g.strokeStyle = colour;
  g.lineWidth = weight;
  g.lineJoin = 'miter';
  g.lineCap = 'butt';
  g.stroke();
  g.restore();
}

/** The mark on its badge: a lozenge, as on a kilim. */
export function drawBadge(g, kind, x, y, r, { done = false, dim = false } = {}) {
  g.save();
  g.globalAlpha *= dim ? 0.55 : 1;
  g.beginPath();
  g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y);
  g.closePath();
  g.fillStyle = done ? COLOURS[kind] : '#14110f';
  g.strokeStyle = done ? '#14110f' : COLOURS[kind];
  g.lineWidth = Math.max(1.4, r * 0.14);
  g.fill();
  g.stroke();
  drawMark(g, kind, x, y, r * 0.95, done ? '#14110f' : COLOURS[kind], 1.6);
  g.restore();
}

/** The same mark as SVG, for the page. */
export const HORNS_SVG =
  '<svg viewBox="-5.5 -5.5 11 11" aria-hidden="true"><path d="M0 5V-4M-4.5-4H4.5V2H2.2V-1.2M-4.5-4V2H-2.2V-1.2" ' +
  'fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
