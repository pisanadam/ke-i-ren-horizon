/**
 * How every car in the game is drawn.
 *
 * A style sheet is a side view, a plan and a set of shapes laid on the metal.
 * Heights are metres above the road; places along the car are a share of its
 * length from the nose. Shapes on the nose and the tail are addressed by
 * `[a, t]`: `a` in half-widths out from the middle (past 1 it is round the
 * corner), `t` from the sill (0) to the edge of the bonnet or boot (1), and
 * past 1 on to the top of the wing.
 *
 * These are designs of our own. They follow how a kind of car is proportioned,
 * not any maker's drawing.
 */

const clone = (v) => (Array.isArray(v) ? v.map(clone) : v && typeof v === 'object' ? merge({}, v) : v);
/** Deep for sheets, whole for lists. */
export function merge(a, ...more) {
  for (const b of more) {
    for (const k in b) {
      const v = b[k];
      a[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? merge({ ...a[k] }, v) : clone(v);
    }
  }
  return a;
}

const PLAIN = {
  H: 1.45, fo: 0.45, sill: 0.2, noseUp: 0.02, tailUp: 0.07,
  nF: 2.7, RF: 0.86, nR: 3.1, RR: 0.62, noseW: 0.93, foreW: 0.99, waist: 0.015, hipW: 1, rearW: 0.96,
  deck: [[0, 0.72], [0.05, 0.77], [0.27, 0.95], [0.5, 0.97], [0.78, 1.01], [0.86, 1.03], [1, 1.02]], deckSoft: 0.05,
  crown: [[0, 0.03], [0.1, 0.05], [0.27, 0.055], [0.5, 0.03], [0.86, 0.035], [1, 0.02]],
  edge: [0.06, 0.05, 0.04],
  nose: [[0, 0.07], [0.09, 0.015], [0.3, 0], [0.5, 0.005], [0.7, 0.03], [0.88, 0.07], [1, 0.11]],
  tail: [[0, 0.1], [0.12, 0.02], [0.4, 0], [0.55, 0.012], [0.8, 0.02], [1, 0.045]],
  line: { t: 0.76, over: 0.035, pow: 1.4, under: 0.05, crease: 0.011, scoop: 0.02, at: 0.4 },
  flare: [0.012, 0.014], flareW: 0.2, arch: { k: 1.15, square: 2 },
  bumps: [], doors: [[0.31, 0.53], [0.535, 0.745]], doorLow: 0.075, doorRake: 0, handleT: 0.84,
  hood: { f1: 0.245, w1: 0.86, w0: 0.72, lead: 0.24, bow: 0.12 }, boot: { f0: 0.875, w: 0.66, low: 0.44 },
  fuel: [0.8, 0.82], bumper: [0.56, 0.5], under: [0.16, 0.2],
  cab: {
    cowl: 0.265, head: 0.425, peak: 0.52, tail: 0.735, foot: 0.885, yh: 1.37, yt: 1.36, bowed: 0.012, bowedR: 0.012, fall: 2, soft: 0.05,
    bow: 0.16, bowR: 0.12, shelf: 0.03, tum: 0.3, curve: 0.12, rail: 0.1, narrow: 0.07, narrowF: 0.02, crown: 0.045,
    dlo: { low: 0.018, sideTop: 0.06, post: 0.02, postR: 0.05, sill: 0.05, head: 0.02, headR: 0.03, sillR: 0.05, front: 0.27, back: 0.835, rake: 1.0, rakeF: 0, round: 0.07, b: 0.535, bw: 0.07, lean: -0.12, trim: 0.014 }
  },
  face: { mouths: [], lamps: [], badge: 0.8, plate: 0.22 },
  back: { mouths: [], lamps: [], pipes: [], badge: 0.86, plate: 0.62 },
  rows: 2, seat: {}, mirror: {}, fin: true, rim: {}, caliper: 0x5a5e63
};

const like = (base, o) => merge({}, base, o);

// ---------------------------------------------------------------- everyday
const SEDAN = like(PLAIN, {
  face: {
    mouths: [
      { p: [[-0.4, 0.62], [0.4, 0.62], [0.34, 0.78], [-0.34, 0.78]], r: 0.05, bars: 5, barColour: 0x9ba1a8, rim: 0.012 },
      { p: [[-0.5, 0.2], [0.5, 0.2], [0.42, 0.36], [-0.42, 0.36]], r: 0.04 },
      { p: [[0.78, 0.2], [0.9, 0.22], [0.9, 0.36], [0.8, 0.32]], r: 0.04, depth: 0.03 }
    ],
    lamps: [{ p: [[0.55, 0.68], [0.95, 0.76], [1.06, 0.92], [0.62, 0.82]], r: 0.05, drl: 'alt', eyes: [[0.7, 0.76, 0.036], [0.86, 0.8, 0.034]] }]
  },
  back: {
    lamps: [{ p: [[0.5, 0.72], [1.1, 0.74], [1.18, 0.9], [0.5, 0.88]], r: 0.05, light: 'halka' }],
    pipes: [{ a: 0.62, t: 0.09, r: 0.034 }]
  }
});

const SEDAN_90 = like(PLAIN, {      // the square saloon every Ankara street has one of
  H: 1.42, sill: 0.22, nF: 4.2, RF: 0.6, nR: 4.6, RR: 0.5, noseW: 0.96, foreW: 1, rearW: 0.97, waist: 0.005,
  deck: [[0, 0.78], [0.04, 0.8], [0.26, 0.91], [0.5, 0.92], [0.8, 0.93], [0.87, 0.95], [1, 0.94]], deckSoft: 0.03,
  crown: [[0, 0.02], [0.27, 0.03], [0.5, 0.02], [1, 0.015]], edge: [0.035, 0.035, 0.03],
  nose: [[0, 0.06], [0.1, 0.0], [0.42, 0], [0.46, 0.045], [0.7, 0.05], [1, 0.07]],
  tail: [[0, 0.07], [0.1, 0.0], [0.4, 0], [0.44, 0.04], [0.8, 0.045], [1, 0.06]],
  line: { t: 0.78, over: 0.02, pow: 1.1, under: 0.03, crease: 0.014, scoop: 0.004, at: 0.45 },
  flare: [0.01, 0.01], flareW: 0.08,
  cab: { cowl: 0.285, head: 0.415, peak: 0.52, tail: 0.725, foot: 0.835, yh: 1.355, yt: 1.355, bow: 0.08, bowR: 0.05, tum: 0.24, curve: 0.08, rail: 0.07, soft: 0.03, crown: 0.03, narrow: 0.03, bowed: 0.005, bowedR: 0.005, dlo: { rake: 0.55, back: 0.79, round: 0.03, sideTop: 0.055, b: 0.53, bw: 0.06, lean: -0.06, low: 0.014, front: 0.285 } },
  doors: [[0.315, 0.53], [0.535, 0.73]], hood: { f1: 0.265, w1: 0.9, w0: 0.86, lead: 0.12, bow: 0.05 }, boot: { f0: 0.85, w: 0.8, low: 0.5 },
  bumper: [0.44, 0.42], under: [0, 0], handles: 'siyah', fin: false, brightTrim: true, fuel: [0.83, 0.75],
  face: {
    badge: 0.72, plate: 0.24,
    mouths: [{ p: [[-0.5, 0.6], [0.5, 0.6], [0.5, 0.84], [-0.5, 0.84]], r: 0.02, bars: 6, barColour: 0x2a2c2f, rim: 0.012, depth: 0.035 }, { p: [[-0.56, 0.12], [0.56, 0.12], [0.52, 0.2], [-0.52, 0.2]], r: 0.02, depth: 0.03 }],
    lamps: [{ p: [[0.6, 0.6], [0.9, 0.6], [0.9, 0.84], [0.6, 0.84]], r: 0.03, drl: false, bowl: 0x8d949b, eyes: [[0.75, 0.72, 0.062]] }]
  },
  back: { badge: 0.9, plate: 0.72, mouths: [], lamps: [{ p: [[0.5, 0.58], [0.98, 0.58], [0.98, 0.84], [0.5, 0.84]], r: 0.02, light: 'bloklar', n: 3 }], pipes: [{ a: 0.6, t: 0.04, r: 0.026 }] },
  rim: { style: 'steel', spokes: 10, colour: 0x9ea4aa, big: 0.62 }
});

const HATCH = like(PLAIN, {
  H: 1.49, sill: 0.2, fo: 0.56, RF: 0.8, RR: 0.46, nR: 2.9, rearW: 0.95,
  deck: [[0, 0.72], [0.05, 0.79], [0.25, 0.97], [0.5, 0.99], [0.8, 1.05], [1, 1.06]],
  tail: [[0, 0.1], [0.12, 0.01], [0.42, 0], [0.5, 0.03], [0.8, 0.05], [1, 0.075]],
  cab: { cowl: 0.25, head: 0.44, peak: 0.55, tail: 0.88, foot: 0.965, yh: 1.42, yt: 1.42, bow: 0.18, bowR: 0.1, tum: 0.29, narrow: 0.05, dlo: { rake: 0.35, back: 0.865, b: 0.565, front: 0.255, headR: 0.09, sillR: 0.03, postR: 0.07 } },
  doors: [[0.3, 0.56], [0.565, 0.78]], hood: { f1: 0.225, w1: 0.86, w0: 0.72, lead: 0.24, bow: 0.12 }, boot: { f0: 0.99, w: 0.72, low: 0.42 }, fuel: [0.85, 0.82],
  face: SEDAN.face,
  back: { badge: 0.8, plate: 0.56, lamps: [{ p: [[0.62, 0.66], [1.0, 0.68], [1.12, 0.94], [0.68, 0.92]], r: 0.06, light: 'halka' }], pipes: [{ a: 0.6, t: 0.08, r: 0.032 }] },
  roofLip: { d: 0.2, in: 0.02 }
});

const WAGON = like(SEDAN, {
  H: 1.47, RR: 0.46,
  deck: [[0, 0.72], [0.05, 0.77], [0.27, 0.95], [0.5, 0.97], [0.8, 1.0], [1, 1.0]],
  tail: HATCH.tail,
  cab: { tail: 0.905, foot: 0.97, yt: 1.4, dlo: { rake: 0.5, back: 0.93, c: 0.75, cw: 0.06, headR: 0.08, sillR: 0.03, postR: 0.06 } },
  boot: { f0: 0.99, w: 0.72, low: 0.42 }, rails: 0xaab0b6, fuel: [0.86, 0.82],
  back: { lamps: [{ p: [[0.58, 0.68], [1.16, 0.7], [1.16, 0.92], [0.66, 0.9]], r: 0.05, light: 'halka' }] }
});

const SUV = like(HATCH, {
  H: 1.66, sill: 0.3, fo: 0.5, nF: 3.0, RF: 0.72, nR: 3.4, RR: 0.46,
  deck: [[0, 0.92], [0.05, 0.98], [0.25, 1.12], [0.5, 1.13], [0.8, 1.17], [1, 1.17]],
  arch: { k: 1.16, square: 2.3 }, flare: [0.02, 0.025],
  line: { t: 0.74, over: 0.03, under: 0.045, scoop: 0.03, crease: 0.012 },
  nose: [[0, 0.09], [0.1, 0.02], [0.3, 0], [0.55, 0.005], [0.8, 0.03], [1, 0.07]],
  cab: { cowl: 0.255, head: 0.42, peak: 0.52, tail: 0.88, foot: 0.965, yh: 1.59, yt: 1.6, tum: 0.26, narrow: 0.05, dlo: { rake: 0.4, back: 0.88, c: 0.77, cw: 0.05 } },
  clad: { arch: 0.05, low: 0.1 }, under: [0.2, 0.24], rails: 0x8d9399,
  face: {
    badge: 0.7, plate: 0.3,
    mouths: [
      { p: [[-0.44, 0.52], [0.44, 0.52], [0.5, 0.8], [-0.5, 0.8]], r: 0.05, bars: 4, barColour: 0x8d9399, rim: 0.014 },
      { p: [[-0.55, 0.16], [0.55, 0.16], [0.48, 0.34], [-0.48, 0.34]], r: 0.04 },
      { p: [[0.76, 0.32], [0.92, 0.34], [0.92, 0.52], [0.78, 0.5]], r: 0.04, depth: 0.03 }
    ],
    lamps: [{ p: [[0.62, 0.76], [1.0, 0.8], [1.06, 0.9], [0.62, 0.86]], r: 0.045, drl: 'alt', eyes: [[0.76, 0.81, 0.034], [0.9, 0.83, 0.034]] }]
  },
  back: { badge: 0.84, plate: 0.6, lamps: [{ p: [[0.55, 0.72], [1.14, 0.74], [1.14, 0.9], [0.62, 0.88]], r: 0.05, light: 'halka' }], pipes: [{ a: 0.6, t: 0.08, r: 0.036 }] }
});

const OFFROAD = like(SUV, {         // upright, square, bolted together
  H: 1.86, sill: 0.46, fo: 0.42, nF: 6, RF: 0.4, nR: 7, RR: 0.3, noseW: 0.97, foreW: 0.98, hipW: 1, rearW: 0.985, waist: 0, noseUp: 0.06, tailUp: 0.1,
  deck: [[0, 1.14], [0.03, 1.16], [0.27, 1.19], [0.6, 1.19], [1, 1.19]], deckSoft: 0.025, crown: [[0, 0.02], [0.27, 0.03], [1, 0.01]], edge: [0.035, 0.035, 0.03],
  nose: [[0, 0.06], [0.12, 0.0], [0.4, 0], [0.45, 0.03], [1, 0.04]], tail: [[0, 0.06], [0.1, 0.0], [0.4, 0.0], [0.44, 0.03], [1, 0.035]],
  line: { t: 0.82, over: 0.012, pow: 1, under: 0.02, crease: 0.01, scoop: 0, at: 0.4 }, arch: { k: 1.24, square: 4 }, flare: [0.05, 0.05], flareW: 0.05,
  dome: { x: 0.52, e: 0.03, h: 0.035, f0: 0.03, f1: 0.25 },
  cab: { cowl: 0.3, head: 0.385, peak: 0.55, tail: 0.945, foot: 0.985, yh: 1.82, yt: 1.83, bow: 0.05, bowR: 0.03, tum: 0.13, curve: 0.02, rail: 0.06, soft: 0.025, crown: 0.02, narrow: 0.01, bowed: 0, bowedR: 0, dlo: { rake: 0.05, back: 0.95, round: 0.05, low: 0.03, sideTop: 0.11, b: 0.55, bw: 0.1, lean: 0, c: 0.765, cw: 0.1, front: 0.315, rakeF: 0.4, post: 0.03, headR: 0.03, sillR: 0.02 } },
  doors: [[0.33, 0.55], [0.555, 0.765]], hood: { f1: 0.27, w1: 0.86, w0: 0.84, lead: 0.1, bow: 0.02 }, boot: null,
  clad: { arch: 0.075, low: 0 }, under: [0.3, 0.28], handles: 'siyah', bumper: [0, 0],
  face: {
    badge: 0.78, plate: 0.2,
    mouths: [{ p: [[-0.52, 0.56], [0.52, 0.56], [0.52, 0.9], [-0.52, 0.9]], r: 0.03, posts: 5, barColour: 0x17181a, barH: 0.05, barTray: 'gloss', depth: 0.04 }],
    lamps: [{ p: [[0.72, 0.71], [0.745, 0.71], [0.745, 0.75], [0.72, 0.75]], r: 0.115, drl: 'halka', dw: 0.012, eyes: [[0.732, 0.73, 0.055]] }]
  },
  back: { badge: null, plate: 0.2, lamps: [{ p: [[0.86, 0.5], [0.9, 0.5], [0.9, 0.84], [0.86, 0.84]], r: 0.05, light: 'bloklar', n: 1 }], pipes: [{ a: 0.7, t: 0.0, r: 0.035 }] },
  rails: null, rack: false, roofLip: null, spare: 1.12, steps: true, fin: false,
  rim: { spokes: 6, wide: 0.42, colour: 0x2b2e32, big: 0.58, concave: 0.1 }, mirror: { w: 0.2, h: 0.2, black: true, up: 0.16 }
});

const PICKUP = like(SUV, {
  H: 1.8, sill: 0.42, fo: 0.42, nF: 3.8, RF: 0.62, nR: 6, RR: 0.3, rearW: 0.98,
  deck: [[0, 1.08], [0.04, 1.12], [0.24, 1.2], [0.5, 1.2], [0.62, 1.22], [1, 1.22]], deckSoft: 0.03,
  tail: [[0, 0.02], [0.2, 0], [0.32, 0], [0.36, 0.05], [1, 0.055]],
  cab: { cowl: 0.235, head: 0.345, peak: 0.44, tail: 0.595, foot: 0.635, yh: 1.74, yt: 1.74, bow: 0.12, bowR: 0.02, tum: 0.22, dlo: { rake: 0.12, back: 0.615, b: 0.43, c: undefined, bw: 0.08, headR: 0.06, sillR: 0.05, postR: 0.1 } },
  doors: [[0.27, 0.43], [0.435, 0.6]], hood: { f1: 0.215, w1: 0.88, w0: 0.8, lead: 0.16, bow: 0.06 }, boot: null, bed: { f0: 0.655, f1: 0.985, rim: 0.09, deep: 0.46 }, cabBack: 0.62,
  fuel: [0.7, 0.72], rails: null, roofLip: null, steps: true, bumper: [0.44, 0],
  back: { badge: 0.72, plate: 0.18, lamps: [{ p: [[0.9, 0.5], [0.97, 0.5], [0.97, 0.86], [0.9, 0.86]], r: 0.05, light: 'bloklar', n: 1 }], pipes: [{ a: 0.6, t: 0.0, r: 0.036 }] },
  mirror: { w: 0.22, h: 0.2, up: 0.14 }
});

const MPV = like(HATCH, {
  H: 1.76, sill: 0.24, fo: 0.48, nF: 3, RF: 0.75, nR: 4, RR: 0.4,
  deck: [[0, 0.86], [0.05, 0.92], [0.18, 1.06], [0.5, 1.08], [1, 1.1]],
  cab: { cowl: 0.17, head: 0.38, peak: 0.52, tail: 0.92, foot: 0.975, yh: 1.68, yt: 1.7, bow: 0.22, bowR: 0.06, tum: 0.2, curve: 0.06, narrow: 0.02, dlo: { rake: 0.2, back: 0.93, b: 0.49, c: 0.72, cw: 0.07, front: 0.2, headR: 0.1, sideTop: 0.09, rakeF: 0.4 } },
  doors: [[0.26, 0.485], [0.49, 0.71]], hood: { f1: 0.15, w1: 0.84, w0: 0.74, lead: 0.2, bow: 0.1 }, rails: 0x9aa0a6, rows: 3, seat: { z: 0.42 },
  back: { lamps: [{ p: [[0.84, 0.6], [1.02, 0.62], [1.02, 1.0], [0.88, 1.0]], r: 0.05, light: 'halka' }] }
});

const VAN = like(MPV, {              // the dolmuş: a tall box with a face
  H: 2.62, sill: 0.34, fo: 0.42, nF: 4.4, RF: 0.62, nR: 8, RR: 0.24, noseW: 0.9, foreW: 0.99, hipW: 1, rearW: 0.985, waist: 0, noseUp: 0, tailUp: 0.02,
  deck: [[0, 0.95], [0.04, 1.02], [0.13, 1.2], [0.3, 1.22], [1, 1.22]], crown: [[0, 0.04], [0.13, 0.05], [0.3, 0.02], [1, 0.0]],
  edge: [0.05, 0.03, 0.02], line: { t: 0.62, over: 0.01, pow: 1, under: 0.025, crease: 0.012, scoop: 0, at: 0.4 }, flare: [0.02, 0.02], flareW: 0.07,
  tail: [[0, 0.02], [0.12, 0], [0.3, 0], [0.34, 0.025], [1, 0.03]],
  cab: { cowl: 0.105, head: 0.265, peak: 0.42, tail: 0.965, foot: 0.985, yh: 2.42, yt: 2.56, bow: 0.16, bowR: 0.01, tum: 0.075, curve: 0.015, rail: 0.13, soft: 0.05, crown: 0.05, narrow: 0, narrowF: 0.03, shelf: 0.012, bowed: 0.03, bowedR: 0, dlo: { low: 0.03, sideTop: 0.52, rake: 0, back: 0.955, b: 0.345, bw: 0.12, c: 0.55, cw: 0.08, front: 0.18, rakeF: 0.7, lean: 0, head: 0.26, headR: 0.2, sillR: 0.05, postR: 0.2, post: 0.02, round: 0.05 } },
  doors: [[0.19, 0.345], [0.37, 0.56]], hood: { f1: 0.095, w1: 0.8, w0: 0.7, lead: 0.14, bow: 0.06 }, boot: { f0: 0.999, w: 0.86, low: 0.2 }, fuel: null,
  face: {
    badge: 0.72, plate: 0.18,
    mouths: [{ p: [[-0.46, 0.46], [0.46, 0.46], [0.42, 0.66], [-0.42, 0.66]], r: 0.05, bars: 3, barColour: 0x2a2c2f }, { p: [[-0.6, 0.1], [0.6, 0.1], [0.56, 0.3], [-0.56, 0.3]], r: 0.04 }],
    lamps: [{ p: [[0.66, 0.5], [0.96, 0.56], [1.04, 0.94], [0.8, 0.86]], r: 0.05, drl: 'dis', eyes: [[0.82, 0.62, 0.045], [0.94, 0.78, 0.036]] }]
  },
  back: { badge: null, plate: 0.24, lamps: [{ p: [[0.92, 0.42], [0.95, 0.42], [0.95, 0.94], [0.92, 0.94]], r: 0.045, light: 'bloklar', n: 1 }], pipes: [{ a: 0.7, t: 0.02, r: 0.035 }] },
  rails: null, roofLip: null, rows: 4, seat: { z: 0.3, x: 0.48 }, wheelFlat: true, tallScreen: true, fin: false, under: [0.14, 0.16], bumper: [0, 0],
  rim: { style: 'steel', spokes: 8, colour: 0xb4b9be, big: 0.62 }, mirror: { w: 0.18, h: 0.3, black: true, up: 0.22, f: 0.17, back: 0.1 }
});

const BUS = like(VAN, {
  H: 3.02, sill: 0.3, fo: 0.52, nF: 9, RF: 0.5, nR: 10, RR: 0.36, noseW: 0.97, foreW: 1, rearW: 0.98,
  deck: [[0, 1.08], [1, 1.08]], deckSoft: 0.02, crown: [[0, 0], [1, 0]], edge: [0.01, 0.01, 0.01],
  nose: [[0, 0.04], [0.15, 0], [0.6, 0], [1, 0.02]], line: { t: 0.4, over: 0.004, pow: 1, under: 0.01, crease: 0.006, scoop: 0, at: 0.4 },
  cab: { cowl: 0.0135, head: 0.024, peak: 0.3, tail: 0.985, foot: 0.992, yh: 2.86, yt: 2.9, bow: 0.05, bowR: 0.02, tum: 0.025, curve: 0, rail: 0.15, crown: 0.05, soft: 0.04, narrow: 0, narrowF: 0, shelf: 0.004, bowed: 0.02, dlo: { low: 0.02, sideTop: 0.6, sill: 0.0, head: 0.02, front: 0.03, rakeF: 0, back: 0.965, b: 0.12, bw: 0.1, c: 0.55, cw: 0.1, post: 0.06, headR: 0.5, sillR: 0.06, postR: 0.25, round: 0.05 } },
  doors: [[0.045, 0.115], [0.42, 0.53], [0.76, 0.86]], doorLow: 0.03, hood: null, boot: { f0: 1.2, w: 0.8, low: 0.24 }, handles: false,
  face: {
    badge: 0.72, plate: 0.2, mouths: [{ p: [[-0.55, 0.06], [0.55, 0.06], [0.55, 0.12], [-0.55, 0.12]], r: 0.02, depth: 0.03 }],
    lamps: [{ p: [[0.66, 0.34], [0.95, 0.34], [0.98, 0.52], [0.7, 0.52]], r: 0.05, drl: 'alt', eyes: [[0.74, 0.43, 0.06], [0.9, 0.43, 0.06]] }]
  },
  back: { badge: null, plate: 0.22, mouths: [{ p: [[-0.5, 0.5], [0.5, 0.5], [0.5, 0.86], [-0.5, 0.86]], r: 0.02, depth: 0.03, bars: 9, barColour: 0x1b1d20, barTray: 'gloss' }], lamps: [{ p: [[0.84, 0.36], [0.9, 0.36], [0.9, 0.8], [0.84, 0.8]], r: 0.03, light: 'bloklar', n: 1 }], pipes: [] },
  rows: 9, seat: { z: 0.085, x: 0.72 }, destination: 1.7, mirror: { w: 0.16, h: 0.36, black: true, up: 1.1, f: 0.02, back: -0.16 }, under: [0.1, 0.1],
  rim: { style: 'steel', spokes: 10, colour: 0xc6cace, big: 0.6 }
});

// ----------------------------------------------------------------- the quick
const COUPE = like(PLAIN, {          // engine in front, drive behind, two doors
  H: 1.3, low: true, sill: 0.14, fo: 0.44, nF: 2.35, RF: 1.0, nR: 2.6, RR: 0.74, noseW: 0.9, foreW: 0.985, waist: 0.035, hipW: 1.0, rearW: 0.95,
  deck: [[0, 0.6], [0.06, 0.68], [0.2, 0.8], [0.33, 0.88], [0.55, 0.88], [0.78, 0.93], [0.9, 0.95], [1, 0.94]],
  crown: [[0, 0.03], [0.1, 0.05], [0.33, 0.045], [0.55, 0.02], [0.9, 0.03], [1, 0.02]], edge: [0.07, 0.07, 0.05],
  bumps: [{ x: 0.8, f: 0.2, wx: 0.2, wz: 0.5, h: 0.045 }, { x: 0.86, f: 0.8, wx: 0.24, wz: 0.55, h: 0.035 }],
  nose: [[0, 0.06], [0.08, 0.0], [0.28, 0.0], [0.5, 0.02], [0.75, 0.07], [1, 0.17]],
  tail: [[0, 0.12], [0.14, 0.02], [0.4, 0], [0.55, 0.01], [0.78, 0.035], [1, 0.03]],
  line: { t: 0.72, over: 0.05, pow: 1.5, under: 0.06, crease: 0.013, scoop: 0.04, at: 0.36 }, flare: [0.024, 0.03], flareW: 0.24, arch: { k: 1.1 },
  cab: { cowl: 0.325, head: 0.465, peak: 0.54, tail: 0.7, foot: 0.885, yh: 1.235, yt: 1.225, bow: 0.2, bowR: 0.16, tum: 0.42, curve: 0.22, rail: 0.12, narrow: 0.12, crown: 0.05, bowed: 0.012, bowedR: 0.02, dlo: { rake: 1.7, back: 0.79, b: undefined, bw: 0.05, front: 0.33, round: 0.05, sideTop: 0.05, post: 0.015, postR: 0.045 } },
  doors: [[0.355, 0.665]], doorLow: 0.06, handles: 'gizli', rows: 2, hood: { f1: 0.3, w1: 0.86, w0: 0.66, lead: 0.34, bow: 0.26 }, boot: { f0: 0.89, w: 0.62, low: 0.42 }, fuel: [0.78, 0.86],
  under: [0.14, 0.26], skirt: 0.045, splitter: { out: 0.03 }, sideBlade: 0.03, duck: 0.03,
  face: {
    badge: 0.93, plate: 0.3,
    mouths: [{ p: [[-0.42, 0.26], [0.42, 0.26], [0.5, 0.56], [-0.5, 0.56]], r: 0.05, depth: 0.07 }, { p: [[0.72, 0.2], [0.92, 0.26], [0.96, 0.5], [0.8, 0.42]], r: 0.04, depth: 0.05 }],
    lamps: [{ p: [[0.56, 0.72], [0.92, 0.8], [1.12, 1.0], [0.72, 0.9]], r: 0.04, drl: 'alt', eyes: [[0.74, 0.81, 0.032], [0.89, 0.87, 0.032]] }]
  },
  back: { badge: 0.9, plate: 0.42, diffuser: { t: 0.24, w: 0.52, fins: 4 }, lamps: [{ p: [[0.34, 0.7], [1.0, 0.72], [1.12, 0.84], [0.4, 0.82]], r: 0.04, light: 'halka' }], pipes: [{ a: 0.7, t: 0.15, r: 0.046 }] },
  rim: { spokes: 5, fork: 0.16, forkAt: 0.25, colour: 0x2c2f33, big: 0.74 }, caliper: 0xd9263e
});

const MUSCLE = like(COUPE, {
  H: 1.36, sill: 0.17, fo: 0.42, nF: 3.6, RF: 0.72, nR: 3.8, RR: 0.55, noseW: 0.95, waist: 0.03, hipW: 1.01, rearW: 0.98,
  deck: [[0, 0.8], [0.04, 0.85], [0.3, 0.98], [0.5, 0.97], [0.7, 1.01], [0.87, 1.05], [1, 1.02]], deckSoft: 0.035,
  dome: { x: 0.36, e: 0.025, h: 0.035, f0: 0.05, f1: 0.31 },
  nose: [[0, 0.09], [0.1, 0.02], [0.4, 0.03], [0.6, 0.0], [0.92, 0.0], [1, 0.03]],
  tail: [[0, 0.12], [0.14, 0.03], [0.42, 0.02], [0.52, 0.03], [0.9, 0.0], [1, 0.02]],
  line: { t: 0.7, over: 0.045, pow: 1.2, under: 0.05, crease: 0.018, scoop: 0.035, at: 0.4 }, flare: [0.03, 0.045], arch: { k: 1.13 },
  cab: { cowl: 0.345, head: 0.465, peak: 0.55, tail: 0.7, foot: 0.865, yh: 1.3, yt: 1.29, tum: 0.36, bow: 0.14, dlo: { rake: 1.5, back: 0.755, front: 0.35 } },
  doors: [[0.375, 0.665]], hood: { f1: 0.32, w1: 0.88, w0: 0.84, lead: 0.14, bow: 0.08 }, splitter: { out: 0.05 },
  hoodVents: [{ p: [[0.16, 0.2], [0.24, 0.2], [0.24, 0.27], [0.16, 0.27]], r: 0.012 }],
  face: {
    badge: 0.74, plate: null,
    mouths: [{ p: [[-0.4, 0.58], [0.4, 0.58], [0.42, 0.88], [-0.42, 0.88]], r: 0.03, depth: 0.07, bars: 2, barTray: 'gloss', barColour: 0x15171a }, { p: [[-0.5, 0.16], [0.5, 0.16], [0.56, 0.36], [-0.56, 0.36]], r: 0.03, depth: 0.06 }],
    lamps: [{ p: [[0.6, 0.73], [0.61, 0.73], [0.61, 0.735], [0.6, 0.735]], r: 0.1, drl: 'halka', dw: 0.008, eyes: [[0.605, 0.732, 0.05]] }, { p: [[0.83, 0.73], [0.84, 0.73], [0.84, 0.735], [0.83, 0.735]], r: 0.085, drl: 'halka', dw: 0.007, eyes: [[0.835, 0.732, 0.042]] }]
  },
  back: { badge: 0.76, plate: 0.34, diffuser: { t: 0.22, w: 0.5, fins: 4 }, lamps: [{ p: [[0.34, 0.66], [0.94, 0.66], [0.96, 0.86], [0.34, 0.86]], r: 0.03, light: 'bloklar', n: 3 }], pipes: [{ a: 0.72, t: 0.13, r: 0.05 }, { a: 0.6, t: 0.13, r: 0.05 }] },
  rim: { spokes: 5, wide: 0.36, colour: 0x24272a, big: 0.7, concave: 0.45 }
});

const MID = like(COUPE, {            // engine behind the seats
  H: 1.16, sill: 0.1, fo: 0.5, nF: 2.2, RF: 1.05, nR: 3.0, RR: 0.62, noseW: 0.86, foreW: 0.97, waist: 0.05, hipW: 1.01, rearW: 0.97, noseUp: 0.01, tailUp: 0.1,
  deck: [[0, 0.44], [0.06, 0.52], [0.16, 0.66], [0.27, 0.74], [0.45, 0.78], [0.62, 0.86], [0.8, 0.92], [1, 0.9]],
  crown: [[0, 0.02], [0.15, 0.03], [0.27, 0.03], [0.5, 0.01], [0.8, 0.0], [1, 0.0]],
  bumps: [{ x: 0.78, f: 0.19, wx: 0.22, wz: 0.42, h: 0.08 }, { x: 0.84, f: 0.77, wx: 0.24, wz: 0.55, h: 0.055 }],
  nose: [[0, 0.04], [0.1, 0.0], [0.24, 0.0], [0.5, 0.06], [0.75, 0.16], [1, 0.32]],
  tail: [[0, 0.24], [0.2, 0.08], [0.42, 0.02], [0.6, 0.0], [0.85, 0.02], [1, 0.0]],
  line: { t: 0.66, over: 0.07, pow: 1.5, under: 0.07, crease: 0.014, scoop: 0.07, at: 0.42 }, flare: [0.03, 0.035], arch: { k: 1.08 },
  cab: { cowl: 0.235, head: 0.42, peak: 0.475, tail: 0.6, foot: 0.86, yh: 1.1, yt: 1.095, bow: 0.3, bowR: 0.12, tum: 0.55, curve: 0.3, rail: 0.12, narrow: 0.3, crown: 0.045, bowed: 0.02, bowedR: 0.01, dlo: { rake: 1.1, back: 0.62, front: 0.27, rakeF: 0.2, round: 0.05, low: 0.02, sideTop: 0.045 } },
  doors: [[0.285, 0.565]], rows: 1, hood: { f1: 0.21, w1: 0.62, w0: 0.42, lead: 0.42, bow: 0.3 }, boot: { f0: 0.62, w: 0.6, low: 0.5 }, louvre: true, fuel: null, fin: false, bumper: [0, 0.4],
  vents: [{ p: [[0.6, 0.36], [0.6, 0.84], [0.635, 0.8], [0.64, 0.42]], r: 0.035, depth: 0.13 }],
  hoodVents: [{ p: [[0.2, 0.12], [0.44, 0.13], [0.42, 0.155], [0.2, 0.145]], r: 0.012 }],
  under: [0.1, 0.42], splitter: { out: 0.05 }, sideBlade: 0.05, duck: 0,
  face: {
    badge: 0.86, plate: null,
    mouths: [{ p: [[0.36, 0.2], [0.86, 0.24], [0.96, 0.56], [0.5, 0.42]], r: 0.05, depth: 0.09 }, { p: [[-0.2, 0.16], [0.2, 0.16], [0.2, 0.28], [-0.2, 0.28]], r: 0.03, depth: 0.05 }],
    lamps: [{ p: [[0.62, 0.92], [0.94, 1.0], [1.06, 1.42], [0.9, 1.3]], r: 0.035, drl: 'alt', eyes: [[0.82, 1.06, 0.03], [0.93, 1.2, 0.028]] }]
  },
  back: { badge: 0.8, plate: 0.42, diffuser: { t: 0.36, w: 0.6, fins: 6 }, mouths: [{ p: [[-0.7, 0.58], [0.7, 0.58], [0.74, 0.76], [-0.74, 0.76]], r: 0.04, depth: 0.06 }], lamps: [{ p: [[0.56, 0.84], [0.98, 0.84], [1.06, 0.92], [0.6, 0.92]], r: 0.025, light: 'halka' }], pipes: [{ a: 0.13, t: 0.5, r: 0.05 }] },
  mirror: { w: 0.18, h: 0.11, up: 0.14, back: 0.16 }, rim: { spokes: 10, wide: 0.17, colour: 0x26292d, big: 0.77, concave: 0.4 }, caliper: 0xf5a81c
});

const ROAD = like(COUPE, {           // no roof
  open: { back: 0.66 }, H: 1.22, cab: { cowl: 0.36, head: 0.45, peak: 0.52, tail: 0.6, foot: 0.7, yh: 1.17, yt: 1.12, bow: 0.18, tum: 0.36 },
  deck: [[0, 0.58], [0.06, 0.66], [0.2, 0.79], [0.36, 0.86], [0.55, 0.85], [0.75, 0.88], [0.9, 0.89], [1, 0.88]], doors: [[0.385, 0.635]], rows: 1, hood: { f1: 0.335, w1: 0.86, w0: 0.66, lead: 0.32, bow: 0.24 }, boot: { f0: 0.8, w: 0.64, low: 0.44 }, hoops: { f: 0.665, h: 0.2 }, fin: false, seat: { z: 0.575 }
});

const stripes = (colour, w0, w1) => ({ colour, f: (sh) => (d, o) => { const x = Math.abs(d[o]); void sh; return Math.min(x - w0, w1 - x); } });
const flashes = (colour, y0, y1, slope) => ({ colour, kinds: 1,
  edges: [(d, o) => d[o + 3] - 0.45, (d, o) => d[o + 1] - d[o + 2] * slope - y0, (d, o) => y1 - d[o + 1] + d[o + 2] * slope],
  f: (sh) => (d, o) => { const y = d[o + 1] - d[o + 2] * slope; void sh; return Math.min(y - y0, y1 - y, (d[o + 3] - 0.45) * 0.25); } });

/** Every car, by its id in the catalogue. */
export const STYLES = {
  // ------------------------------------------------------------- mahalle
  hatchback: like(HATCH, { H: 1.47, rim: { spokes: 7, colour: 0xaab0b6, big: 0.66 }, face: { mouths: [{ p: [[-0.44, 0.22], [0.44, 0.22], [0.36, 0.44], [-0.36, 0.44]], r: 0.05 }, { p: [[-0.36, 0.72], [0.36, 0.72], [0.36, 0.76], [-0.36, 0.76]], r: 0.03, depth: 0.03 }, { p: [[0.76, 0.24], [0.9, 0.27], [0.88, 0.36], [0.78, 0.34]], r: 0.04, depth: 0.03 }], lamps: [{ p: [[0.56, 0.68], [0.92, 0.74], [1.1, 1.0], [0.78, 0.92]], r: 0.06, drl: 'alt', eyes: [[0.74, 0.79, 0.04], [0.91, 0.87, 0.034]] }] } }),
  sedan: SEDAN_90,
  taksi: like(SEDAN, { taxi: true, rim: { style: 'steel', spokes: 9, colour: 0xb8bdc2, big: 0.64 }, livery: [] }),
  polis: like(SEDAN, { police: true, rim: { spokes: 5, colour: 0x3a3d41, big: 0.68 }, livery: [flashes(0x1553b6, 0.56, 0.72, 0), flashes(0xd9263e, 0.52, 0.55, 0)] }),
  'aile-sedan': like(SEDAN, { rim: { spokes: 10, wide: 0.2, colour: 0xa9afb5, big: 0.68 }, back: { lamps: [{ p: [[0.3, 0.76], [1.1, 0.78], [1.16, 0.9], [0.62, 0.88], [0.3, 0.84]], r: 0.035, light: 'halka' }] } }),
  ekonomik: like(SEDAN, { H: 1.48, RF: 0.76, cab: { cowl: 0.25, head: 0.42, yh: 1.4, yt: 1.39, tail: 0.72, foot: 0.86 }, rim: { style: 'steel', spokes: 8, colour: 0xaab0b6, big: 0.62 }, face: { mouths: [{ p: [[-0.36, 0.66], [0.36, 0.66], [0.32, 0.76], [-0.32, 0.76]], r: 0.04, bars: 2, barColour: 0xb0b6bc }, { p: [[-0.6, 0.2], [0.6, 0.2], [0.52, 0.4], [-0.52, 0.4]], r: 0.05 }], lamps: [{ p: [[0.56, 0.64], [0.9, 0.66], [1.02, 0.94], [0.68, 0.86]], r: 0.06, drl: false, bowl: 0x8d949b, eyes: [[0.78, 0.76, 0.05]] }] }, back: { lamps: [{ p: [[0.66, 0.62], [1.0, 0.64], [1.06, 0.9], [0.74, 0.9]], r: 0.05, light: 'bloklar', n: 1 }] } }),
  kompakt: like(HATCH, { H: 1.46, rim: { spokes: 5, fork: 0.14, colour: 0x9ba1a7, big: 0.68 }, face: { mouths: [{ p: [[-0.5, 0.6], [0.5, 0.6], [0.44, 0.76], [-0.44, 0.76]], r: 0.03, bars: 3, barColour: 0x44484d }, { p: [[-0.6, 0.18], [0.6, 0.18], [0.66, 0.38], [-0.66, 0.38]], r: 0.03 }], lamps: [{ p: [[0.58, 0.66], [0.98, 0.7], [1.06, 0.88], [0.6, 0.8]], r: 0.04, drl: 'L', eyes: [[0.7, 0.735, 0.034], [0.86, 0.765, 0.034]] }] } }),
  hibrit: like(HATCH, { H: 1.45, RF: 0.95, nF: 2.4, cab: { cowl: 0.225, head: 0.44, peak: 0.52, tail: 0.8, foot: 0.965, yh: 1.4, yt: 1.34, bow: 0.22, dlo: { rake: 1.3, back: 0.86, b: 0.545 } }, roofLip: null, duck: 0.03, posts: 'siyah', rim: { spokes: 9, wide: 0.24, twist: 0.3, colour: 0x8f959b, big: 0.68 }, face: { mouths: [{ p: [[-0.62, 0.2], [0.62, 0.2], [0.46, 0.4], [-0.46, 0.4]], r: 0.04 }], lamps: [{ p: [[0.5, 0.74], [0.9, 0.78], [1.12, 1.0], [0.8, 0.9]], r: 0.03, drl: 'ust', eyes: [[0.8, 0.83, 0.03]] }] }, back: { lamps: [{ p: [[0.0, 0.86], [0.8, 0.86], [1.06, 0.6], [1.1, 0.62], [0.96, 0.96], [0.0, 0.94]], r: 0.02, light: 'halka' }], pipes: [] } }),
  station: WAGON,
  mpv: MPV,
  minivan: like(MPV, { H: 1.9, fo: 0.44, cab: { cowl: 0.15, head: 0.35, yh: 1.82, yt: 1.84, tum: 0.15 }, rim: { style: 'steel', spokes: 8, colour: 0xa8adb3, big: 0.64 }, rails: null }),
  kamyonet: like(PICKUP, { rim: { spokes: 6, wide: 0.3, colour: 0xa5abb1, big: 0.64 } }),
  dolmus: like(VAN, { ac: 0.62, livery: [flashes(0x1553b6, 0.74, 0.86, 0)] }),
  otobus: like(BUS, { ac: 0.5, livery: [flashes(0x10b7ac, 0.3, 0.62, 0)] }),
  crossover: like(SUV, { H: 1.6, sill: 0.25, cab: { yh: 1.53, yt: 1.49, tail: 0.84, foot: 0.96, dlo: { rake: 0.9, back: 0.88, c: undefined } }, deck: [[0, 0.86], [0.05, 0.93], [0.25, 1.07], [0.5, 1.08], [0.8, 1.13], [1, 1.14]], roof: 'siyah', rails: null, rim: { spokes: 5, fork: 0.16, colour: 0x33363a, big: 0.7 } }),
  'mini-suv': like(SUV, { rim: { spokes: 6, wide: 0.28, colour: 0x8f959b, big: 0.66 }, face: { lamps: [{ p: [[0.6, 0.84], [1.0, 0.86], [1.04, 0.9], [0.6, 0.88]], r: 0.022, drl: 'halka', dw: 0.006 }, { p: [[0.74, 0.58], [0.88, 0.58], [0.9, 0.66], [0.76, 0.66]], r: 0.045, drl: false, eyes: [[0.82, 0.62, 0.042]] }], mouths: [{ p: [[-0.46, 0.5], [0.46, 0.5], [0.46, 0.76], [-0.46, 0.76]], r: 0.05, bars: 3, barColour: 0x8d9399 }, { p: [[-0.55, 0.16], [0.55, 0.16], [0.48, 0.32], [-0.48, 0.32]], r: 0.04 }] } }),
  suv: like(OFFROAD, { bull: 0x17191b, rack: true, rails: 0x17181a, lampBar: false, scoop: false, seatC: 0x4a3524 }),

  // --------------------------------------------------------------- cadde
  'ust-sedan': like(SEDAN, { H: 1.46, sill: 0.17, fo: 0.38, nF: 3, RF: 0.8, deck: [[0, 0.78], [0.05, 0.83], [0.28, 0.98], [0.5, 1.0], [0.78, 1.02], [0.87, 1.04], [1, 1.02]], brightTrim: true, handles: 'krom', cab: { cowl: 0.29, head: 0.435, tail: 0.725, foot: 0.875, dlo: { back: 0.82, b: 0.525 } }, doors: [[0.325, 0.52], [0.525, 0.745]], rim: { spokes: 10, wide: 0.15, colour: 0xc4c9cf, big: 0.72 }, seatC: 0x6b4a2e,
    face: { badge: 0.9, mouths: [{ p: [[-0.36, 0.42], [0.36, 0.42], [0.4, 0.84], [-0.4, 0.84]], r: 0.04, posts: 6, barColour: 0xc6cad0, rim: 0.016 }, { p: [[0.6, 0.16], [0.9, 0.2], [0.94, 0.36], [0.62, 0.3]], r: 0.04, depth: 0.04 }], lamps: [{ p: [[0.6, 0.7], [1.0, 0.72], [1.08, 0.86], [0.6, 0.82]], r: 0.04, drl: 'L', eyes: [[0.71, 0.76, 0.034], [0.86, 0.77, 0.034]] }] }, back: { lamps: [{ p: [[0.34, 0.74], [1.1, 0.76], [1.12, 0.88], [0.34, 0.84]], r: 0.03, light: 'halka' }], pipes: [{ a: 0.62, t: 0.1, r: 0.045, oval: 1.7 }] } }),
  elektrikli: like(SEDAN, { H: 1.42, sill: 0.16, fo: 0.46, nF: 2.4, RF: 0.95, deck: [[0, 0.66], [0.06, 0.75], [0.24, 0.92], [0.5, 0.95], [0.8, 1.02], [1, 1.04]], handles: 'gizli', posts: 'siyah', sunroof: [0.1, 0.1], duck: 0.02, cab: { cowl: 0.235, head: 0.43, peak: 0.5, tail: 0.74, foot: 0.935, yh: 1.355, yt: 1.31, bow: 0.22, dlo: { rake: 1.7, back: 0.875, b: 0.53 } }, doors: [[0.29, 0.525], [0.53, 0.755]], hood: { f1: 0.215 }, boot: { f0: 0.93, w: 0.7, low: 0.46 }, rim: { spokes: 5, wide: 0.44, twist: 0.22, colour: 0x3b3f44, big: 0.74, concave: 0.05 },
    face: { badge: 0.86, plate: 0.3, mouths: [{ p: [[-0.6, 0.14], [0.6, 0.14], [0.52, 0.26], [-0.52, 0.26]], r: 0.03 }], lamps: [{ p: [[0.0, 0.74], [0.6, 0.75], [1.06, 0.92], [1.06, 0.96], [0.56, 0.8], [0.0, 0.78]], r: 0.012, drl: 'halka', dw: 0.005, dIn: 0.003, depth: 0.02 }, { p: [[0.72, 0.52], [0.9, 0.56], [0.92, 0.66], [0.76, 0.62]], r: 0.035, drl: false, eyes: [[0.79, 0.585, 0.03], [0.9, 0.61, 0.026]] }] }, back: { badge: 0.62, plate: 0.42, lamps: [{ p: [[-0.1, 0.78], [0.7, 0.78], [1.18, 0.82], [1.18, 0.88], [0.7, 0.85], [-0.1, 0.85]], r: 0.015, light: 'halka' }], pipes: [], diffuser: { t: 0.2, w: 0.5, fins: 4 } } }),
  tesla: null, togg: null,
  kei: like(ROAD, { H: 1.16, sill: 0.15, fo: 0.5, RF: 0.62, RR: 0.42, nF: 2.7, nR: 3.2, bumps: [{ x: 0.8, f: 0.18, wx: 0.16, wz: 0.34, h: 0.03 }], cab: { cowl: 0.33, head: 0.435, yh: 1.12, tail: 0.62, foot: 0.72 }, open: { back: 0.68 }, hoops: { f: 0.69, h: 0.2 }, doors: [[0.355, 0.655]], hood: { f1: 0.305, lead: 0.24, bow: 0.16 }, rim: { spokes: 8, wide: 0.2, colour: 0xd8dce0, big: 0.68 }, caliper: 0x8a8f95, splitter: null, sideBlade: 0, face: { mouths: [{ p: [[-0.46, 0.2], [0.46, 0.2], [0.4, 0.44], [-0.4, 0.44]], r: 0.06 }], lamps: [{ p: [[0.66, 0.74], [0.8, 0.76], [0.9, 0.98], [0.74, 0.96]], r: 0.1, drl: 'alt', eyes: [[0.77, 0.85, 0.045]] }] }, back: { lamps: [{ p: [[0.76, 0.66], [0.78, 0.66], [0.78, 0.68], [0.76, 0.68]], r: 0.12, light: 'halka' }], pipes: [{ a: 0, t: 0.16, r: 0.045 }] } }),
  roadster: like(ROAD, { rim: { spokes: 7, wide: 0.24, colour: 0xb4bac0, big: 0.7 }, seatC: 0x8a3b22, face: { mouths: [{ p: [[-0.42, 0.24], [0.42, 0.24], [0.36, 0.52], [-0.36, 0.52]], r: 0.08, depth: 0.07 }], lamps: [{ p: [[0.62, 0.72], [0.9, 0.78], [1.04, 1.0], [0.76, 0.92]], r: 0.05, drl: 'alt', eyes: [[0.79, 0.84, 0.036]] }] }, back: { lamps: [{ p: [[0.62, 0.7], [0.98, 0.72], [1.02, 0.82], [0.64, 0.82]], r: 0.06, light: 'halka' }], pipes: [{ a: 0.6, t: 0.13, r: 0.042 }] } }),
  'cabrio-gt': like(ROAD, { H: 1.28, cab: { yh: 1.22, cowl: 0.345, head: 0.45, foot: 0.72, tail: 0.62 }, open: { back: 0.7 }, rows: 2, hoops: null, deck: [[0, 0.62], [0.06, 0.7], [0.2, 0.83], [0.35, 0.91], [0.55, 0.9], [0.78, 0.94], [0.9, 0.95], [1, 0.93]], boot: { f0: 0.85, w: 0.64, low: 0.44 }, brightTrim: true, seatC: 0xb98a5a, rim: { spokes: 5, fork: 0.17, forkAt: 0.2, colour: 0xc9ced4, big: 0.74 }, face: { mouths: [{ p: [[-0.5, 0.3], [0.5, 0.3], [0.44, 0.62], [-0.44, 0.62]], r: 0.05, posts: 7, barColour: 0xc6cad0, rim: 0.014, depth: 0.07 }, { p: [[0.72, 0.2], [0.92, 0.26], [0.96, 0.44], [0.8, 0.38]], r: 0.04, depth: 0.05 }] }, back: { pipes: [{ a: 0.66, t: 0.14, r: 0.045, oval: 1.6 }] } }),
  'hot-hatch': like(HATCH, { H: 1.42, sill: 0.15, rows: 2, doors: [[0.3, 0.6]], arch: { k: 1.1 }, flare: [0.03, 0.035], flareW: 0.14, deck: [[0, 0.7], [0.05, 0.77], [0.25, 0.94], [0.5, 0.96], [0.8, 1.02], [1, 1.03]], cab: { yh: 1.35, yt: 1.34, dlo: { b: 0.605, bw: 0.06, rake: 0.55 } }, roofLip: { d: 0.34, in: 0.02, h: 0.05, black: true }, splitter: { out: 0.035 }, sideBlade: 0.03, skirt: 0.04, canards: [[0.34, 0]], under: [0.14, 0.3], rim: { spokes: 5, fork: 0.15, forkAt: 0.15, colour: 0x1d1f22, big: 0.74 }, caliper: 0xd9263e, seatSide: 0xa31d2e,
    face: { plate: 0.36, mouths: [{ p: [[-0.5, 0.16], [0.5, 0.16], [0.6, 0.54], [-0.6, 0.54]], r: 0.04, depth: 0.07 }, { p: [[-0.36, 0.7], [0.36, 0.7], [0.36, 0.75], [-0.36, 0.75]], r: 0.025, depth: 0.03, rim: 0.007, rimColour: 0xd9263e, rimTray: 'gloss' }, { p: [[0.78, 0.2], [0.94, 0.24], [0.98, 0.5], [0.86, 0.44]], r: 0.03, depth: 0.05 }], lamps: [{ p: [[0.54, 0.7], [0.94, 0.76], [1.08, 0.94], [0.62, 0.84]], r: 0.04, drl: 'L', eyes: [[0.7, 0.78, 0.034], [0.87, 0.82, 0.032]] }] }, back: { diffuser: { t: 0.28, w: 0.5, fins: 5 }, lamps: [{ p: [[0.5, 0.7], [1.04, 0.74], [1.14, 0.92], [0.62, 0.86]], r: 0.04, light: 'halka' }], pipes: [{ a: 0.0, t: 0.17, r: 0.06 }, { a: 0.14, t: 0.17, r: 0.042 }] } }),
  drift: like(COUPE, { H: 1.29, nF: 3.2, RF: 0.78, nR: 3.4, RR: 0.6, bumps: [{ x: 0.86, f: 0.2, wx: 0.18, wz: 0.45, h: 0.03 }], duck: 0.0, arch: { k: 1.1 }, flare: [0.055, 0.065], flareW: 0.1, clad: null, splitter: { out: 0.07 }, sideBlade: 0.06, canards: [[0.36, 0], [0.5, 0]], wing: { in: 0.12, h: 0.2, w: 0.8, legs: 0.5, chord: 0.2, plates: 0.12, angle: 0.18 }, rollBar: { f: 0.62, y: 1.17, x: 0.5, c: 0xf5a81c }, rim: { spokes: 6, style: 'dish', wide: 0.24, colour: 0xf7f1e5, big: 0.72, concave: 0.2 }, caliper: 0xf5a81c, suitAlt: 0xd9263e, hoodVents: [{ p: [[0.14, 0.17], [0.4, 0.17], [0.44, 0.22], [0.14, 0.22]], r: 0.012 }],
    face: { plate: null, mouths: [{ p: [[-0.56, 0.12], [0.56, 0.12], [0.6, 0.56], [-0.6, 0.56]], r: 0.04, depth: 0.1 }, { p: [[0.78, 0.18], [0.92, 0.2], [0.94, 0.42], [0.82, 0.4]], r: 0.04, depth: 0.05 }], lamps: [{ p: [[0.5, 0.74], [0.92, 0.76], [1.02, 0.92], [0.54, 0.88]], r: 0.035, drl: 'halka', dw: 0.006, eyes: [[0.64, 0.81, 0.034], [0.82, 0.82, 0.034]] }] }, back: { lamps: [{ p: [[0.4, 0.68], [0.94, 0.68], [0.96, 0.86], [0.4, 0.86]], r: 0.04, light: 'bloklar', n: 3 }], pipes: [{ a: 0.66, t: 0.16, r: 0.07, out: 0.1, colour: 0x8fa0c8 }] }, livery: [flashes(0x10b7ac, 0.3, 0.52, -0.12), flashes(0xf5a81c, 0.55, 0.6, -0.12)] }),
  rotary: like(COUPE, { H: 1.23, nF: 2.1, RF: 1.05, nR: 2.3, RR: 0.8, waist: 0.045, deck: [[0, 0.54], [0.06, 0.61], [0.2, 0.73], [0.33, 0.82], [0.55, 0.82], [0.78, 0.86], [0.9, 0.87], [1, 0.85]], bumps: [{ x: 0.78, f: 0.2, wx: 0.22, wz: 0.5, h: 0.06 }, { x: 0.84, f: 0.8, wx: 0.24, wz: 0.55, h: 0.05 }], cab: { yh: 1.17, yt: 1.14, tail: 0.68, foot: 0.87, tum: 0.5, dlo: { rake: 1.4, back: 0.77 } }, wing: { in: 0.1, h: 0.1, w: 0.78, legs: 0.62, chord: 0.17, paint: true, sweep: -0.08, angle: 0.08 }, rim: { spokes: 5, wide: 0.34, twist: 0.12, colour: 0xc0c5cb, big: 0.73, concave: 0.35 },
    face: { mouths: [{ p: [[-0.42, 0.16], [0.42, 0.16], [0.36, 0.44], [-0.36, 0.44]], r: 0.12, depth: 0.08 }, { p: [[0.76, 0.22], [0.86, 0.24], [0.86, 0.34], [0.78, 0.33]], r: 0.05, depth: 0.04 }], lamps: [{ p: [[0.66, 0.84], [0.88, 0.9], [1.02, 1.1], [0.84, 1.06]], r: 0.05, drl: 'dis', eyes: [[0.78, 0.92, 0.034], [0.9, 1.02, 0.028]] }] }, back: { lamps: [{ p: [[-0.05, 0.68], [0.94, 0.7], [1.0, 0.82], [-0.05, 0.82]], r: 0.05, light: 'yok', eyes: [[0.62, 0.75, 0.05], [0.84, 0.755, 0.045]] }], pipes: [{ a: 0.6, t: 0.14, r: 0.06 }] } }),
  'coupe-ri': like(COUPE, { rim: { spokes: 5, fork: 0.15, colour: 0xa9afb5, big: 0.74 }, brightTrim: false, face: { plate: 0.22, mouths: [{ p: [[-0.32, 0.5], [-0.06, 0.5], [-0.06, 0.78], [-0.3, 0.78]], r: 0.04, posts: 4, barColour: 0x1c1e21, barTray: 'gloss', rim: 0.01, rimTray: 'gloss', rimColour: 0x15171a }, { p: [[0.06, 0.5], [0.32, 0.5], [0.3, 0.78], [0.06, 0.78]], r: 0.04, posts: 3, barColour: 0x1c1e21, barTray: 'gloss', rim: 0.01, rimTray: 'gloss', rimColour: 0x15171a }, { p: [[-0.5, 0.12], [0.5, 0.12], [0.46, 0.32], [-0.46, 0.32]], r: 0.04 }, { p: [[0.72, 0.16], [0.92, 0.2], [0.96, 0.4], [0.78, 0.34]], r: 0.04, depth: 0.05 }] } }),
  ralli: like(SEDAN, { H: 1.44, sill: 0.2, arch: { k: 1.14 }, flare: [0.045, 0.05], flareW: 0.1, rim: { spokes: 7, wide: 0.24, colour: 0xd8b04a, big: 0.66 }, caliper: 0x222428, scoop: true, splitter: { out: 0.03, h: 0.03 }, wing: { in: 0.16, h: 0.27, w: 0.72, legs: 0.6, chord: 0.24, plates: 0.2, paint: true, angle: 0.16, lamp: true }, lampBar: false, dome: { x: 0.3, e: 0.03, h: 0.05, f0: 0.1, f1: 0.25 }, hoodVents: [{ p: [[-0.2, 0.13], [0.2, 0.13], [0.2, 0.16], [-0.2, 0.16]], r: 0.02 }], seatSide: 0x1553b6, suitAlt: 0x1553b6, back: { diffuser: { t: 0.22, w: 0.5, fins: 4 }, pipes: [{ a: 0.6, t: 0.1, r: 0.06 }] }, face: { mouths: [{ p: [[-0.4, 0.56], [0.4, 0.56], [0.36, 0.76], [-0.36, 0.76]], r: 0.05 }, { p: [[-0.56, 0.14], [0.56, 0.14], [0.5, 0.42], [-0.5, 0.42]], r: 0.04, depth: 0.07 }, { p: [[0.76, 0.2], [0.92, 0.22], [0.92, 0.42], [0.8, 0.4]], r: 0.05, depth: 0.04 }] }, livery: [flashes(0xf5a81c, 0.42, 0.7, 0.16), flashes(0xf7f1e5, 0.73, 0.78, 0.16)] }),
  kas: like(MUSCLE, { livery: [stripes(0x101113, 0.05, 0.27)], wing: null, duck: 0.05 }),
  'super-hatch': null,

  // --------------------------------------------------------------- bulvar
  'gt-coupe': like(COUPE, { H: 1.31, nF: 2.6, deck: [[0, 0.66], [0.06, 0.73], [0.2, 0.85], [0.34, 0.92], [0.55, 0.91], [0.78, 0.95], [0.9, 0.97], [1, 0.95]], cab: { cowl: 0.345, head: 0.475, peak: 0.55, tail: 0.7, foot: 0.9, yh: 1.25, yt: 1.23, dlo: { rake: 2.0, back: 0.8 } }, doors: [[0.375, 0.675]], hood: { f1: 0.32 }, vents: [{ p: [[0.295, 0.5], [0.295, 0.72], [0.315, 0.72], [0.312, 0.5]], r: 0.012, depth: 0.05, back: true }], brightTrim: true, rim: { spokes: 10, wide: 0.14, colour: 0x3a3d41, big: 0.76 }, seatC: 0x7c4a2c,
    face: { badge: 0.9, plate: 0.16, mouths: [{ p: [[-0.5, 0.3], [0.5, 0.3], [0.38, 0.72], [-0.38, 0.72]], r: 0.06, posts: 8, barColour: 0xb9bec5, rim: 0.014, depth: 0.08 }, { p: [[0.72, 0.2], [0.94, 0.26], [0.96, 0.44], [0.8, 0.36]], r: 0.04, depth: 0.05 }], lamps: [{ p: [[0.6, 0.76], [0.94, 0.86], [1.1, 1.14], [0.84, 1.02]], r: 0.045, drl: 'alt', eyes: [[0.78, 0.88, 0.034], [0.92, 0.98, 0.03]] }] }, back: { lamps: [{ p: [[0.3, 0.76], [0.96, 0.78], [1.14, 0.88], [0.34, 0.84]], r: 0.03, light: 'halka' }], pipes: [{ a: 0.66, t: 0.16, r: 0.05 }, { a: 0.54, t: 0.16, r: 0.05 }] } }),
  'turbo-coupe': like(COUPE, { H: 1.3, fo: 0.52, nF: 2.15, RF: 0.95, nR: 2.2, RR: 0.92, hipW: 1.02, rearW: 0.96, waist: 0.03, deck: [[0, 0.58], [0.06, 0.66], [0.2, 0.8], [0.28, 0.87], [0.55, 0.89], [0.75, 0.92], [0.9, 0.85], [1, 0.74]], bumps: [{ x: 0.76, f: 0.17, wx: 0.2, wz: 0.5, h: 0.075 }, { x: 0.86, f: 0.78, wx: 0.24, wz: 0.55, h: 0.04 }], cab: { cowl: 0.275, head: 0.425, peak: 0.5, tail: 0.66, foot: 0.95, yh: 1.235, yt: 1.21, bow: 0.16, narrow: 0.2, fall: 2.2, dlo: { rake: 1.6, back: 0.745, sillR: 0.32 } }, doors: [[0.31, 0.6]], hood: { f1: 0.25, w0: 0.5, w1: 0.72 }, boot: { f0: 0.95, w: 0.6, low: 0.7 }, vents: [{ p: [[0.69, 0.56], [0.705, 0.8], [0.72, 0.78], [0.71, 0.56]], r: 0.02, depth: 0.08 }], wing: { in: 0.16, h: 0.14, w: 0.76, legs: 0.5, chord: 0.24, paint: true, sweep: -0.12, angle: 0.1, lamp: true }, rim: { spokes: 5, fork: 0.12, forkAt: 0, colour: 0xb7bcc2, big: 0.75 }, caliper: 0xf5a81c,
    face: { mouths: [{ p: [[-0.34, 0.16], [0.34, 0.16], [0.34, 0.34], [-0.34, 0.34]], r: 0.04, depth: 0.07 }, { p: [[0.56, 0.16], [0.88, 0.2], [0.9, 0.42], [0.58, 0.38]], r: 0.04, depth: 0.07 }], lamps: [{ p: [[0.76, 0.96], [0.78, 0.96], [0.8, 1.1], [0.77, 1.1]], r: 0.125, drl: 'halka', dw: 0.008, eyes: [[0.79, 1.02, 0.042]] }] }, back: { badge: 0.6, plate: 0.42, lamps: [{ p: [[-0.05, 0.84], [0.8, 0.84], [1.06, 0.86], [1.06, 0.92], [0.8, 0.9], [-0.05, 0.9]], r: 0.02, light: 'halka' }], pipes: [{ a: 0.62, t: 0.2, r: 0.05 }, { a: 0.5, t: 0.2, r: 0.05 }] } }),
  supra6: like(COUPE, { H: 1.28, nF: 2.15, RF: 1.05, nR: 2.2, RR: 0.86, deck: [[0, 0.58], [0.06, 0.66], [0.2, 0.8], [0.34, 0.88], [0.55, 0.88], [0.78, 0.94], [0.9, 0.95], [1, 0.9]], bumps: [{ x: 0.78, f: 0.2, wx: 0.22, wz: 0.5, h: 0.055 }, { x: 0.84, f: 0.79, wx: 0.26, wz: 0.5, h: 0.06 }], cab: { cowl: 0.355, head: 0.48, peak: 0.55, tail: 0.7, foot: 0.92, yh: 1.225, yt: 1.2, narrow: 0.2, dlo: { rake: 1.2, back: 0.77 } }, doors: [[0.385, 0.665]], hood: { f1: 0.33 }, wing: { in: 0.14, h: 0.24, w: 0.82, legs: 0.7, chord: 0.24, paint: true, sweep: -0.1, droop: 0.05, angle: 0.12 }, rim: { spokes: 5, fork: 0.13, forkAt: 0.1, colour: 0xc6cbd0, big: 0.75, concave: 0.4 }, caliper: 0xd9263e, hoodVents: [{ p: [[0.3, 0.24], [0.42, 0.25], [0.42, 0.29], [0.3, 0.28]], r: 0.012 }],
    face: { mouths: [{ p: [[-0.3, 0.2], [0.3, 0.2], [0.22, 0.56], [-0.22, 0.56]], r: 0.05, depth: 0.09 }, { p: [[0.5, 0.2], [0.86, 0.26], [0.94, 0.5], [0.58, 0.42]], r: 0.05, depth: 0.07 }], lamps: [{ p: [[0.62, 0.8], [0.9, 0.86], [1.12, 1.16], [0.84, 1.04]], r: 0.05, drl: 'alt', eyes: [[0.74, 0.88, 0.03], [0.85, 0.96, 0.03], [0.96, 1.04, 0.026]] }] }, back: { lamps: [{ p: [[0.46, 0.7], [0.94, 0.74], [1.08, 0.84], [0.54, 0.82]], r: 0.06, light: 'yok', eyes: [[0.56, 0.76, 0.036], [0.72, 0.78, 0.036], [0.88, 0.79, 0.036]] }], pipes: [{ a: 0.0, t: 0.16, r: 0.075, oval: 1.2 }] } }),
  spor: null,
  'awd-japon': like(COUPE, { H: 1.35, nF: 3.1, RF: 0.82, nR: 3.4, RR: 0.62, waist: 0.02, deck: [[0, 0.7], [0.05, 0.76], [0.2, 0.87], [0.33, 0.95], [0.55, 0.95], [0.78, 1.0], [0.89, 1.02], [1, 1.0]], bumps: [{ x: 0.86, f: 0.2, wx: 0.2, wz: 0.5, h: 0.03 }, { x: 0.86, f: 0.8, wx: 0.24, wz: 0.55, h: 0.03 }], cab: { cowl: 0.33, head: 0.465, peak: 0.54, tail: 0.69, foot: 0.885, yh: 1.285, yt: 1.27, tum: 0.38, dlo: { rake: 1.5, back: 0.79 } }, arch: { k: 1.1 }, flare: [0.045, 0.05], flareW: 0.12, wing: { in: 0.14, h: 0.24, w: 0.86, legs: 0.62, chord: 0.24, paint: true, plates: 0.14, angle: 0.14 }, hoodVents: [{ p: [[0.18, 0.16], [0.36, 0.165], [0.36, 0.19], [0.18, 0.19]], r: 0.014 }], vents: [{ p: [[0.292, 0.5], [0.292, 0.74], [0.31, 0.74], [0.306, 0.5]], r: 0.012, depth: 0.05, back: true }], rim: { spokes: 7, fork: 0.1, forkAt: 0.2, colour: 0x2e3135, big: 0.76 }, caliper: 0xf5a81c, splitter: { out: 0.05 },
    face: { mouths: [{ p: [[-0.42, 0.2], [0.42, 0.2], [0.34, 0.68], [-0.34, 0.68]], r: 0.05, depth: 0.08, bars: 3, barColour: 0x1a1c1f, barTray: 'gloss' }, { p: [[0.74, 0.18], [0.92, 0.22], [0.96, 0.46], [0.82, 0.42]], r: 0.04, depth: 0.05 }], lamps: [{ p: [[0.56, 0.72], [0.9, 0.8], [1.08, 1.02], [0.76, 0.92]], r: 0.045, drl: 'kanca', eyes: [[0.72, 0.82, 0.034], [0.88, 0.89, 0.032]] }] }, back: { diffuser: { t: 0.26, w: 0.54, fins: 5 }, lamps: [{ p: [[0.42, 0.64], [0.98, 0.66], [1.04, 0.84], [0.42, 0.82]], r: 0.04, light: 'yok', eyes: [[0.56, 0.74, 0.056], [0.84, 0.75, 0.056]] }], pipes: [{ a: 0.72, t: 0.15, r: 0.05 }, { a: 0.6, t: 0.15, r: 0.05 }] } }),
  pist: null,

  // ------------------------------------------------------- otoban, efsane
  'v12-super': like(MID, { H: 1.13, nF: 2.7, RF: 0.95, nR: 3.8, RR: 0.5, line: { t: 0.62, over: 0.08, pow: 1.1, under: 0.08, crease: 0.02, scoop: 0.08, at: 0.44 }, deckSoft: 0.03, cab: { cowl: 0.2, head: 0.415, peak: 0.47, yh: 1.075, yt: 1.07, bowed: 0.0, dlo: { rake: 0.8, back: 0.6 } }, vents: [{ p: [[0.585, 0.3], [0.6, 0.94], [0.65, 0.9], [0.64, 0.36]], r: 0.03, depth: 0.16 }], wing: { in: 0.12, h: 0.2, w: 0.86, legs: 0.5, chord: 0.3, angle: 0.12, plates: 0.1 }, rim: { spokes: 5, fork: 0.2, forkAt: 0.3, colour: 0x1d1f22, big: 0.78, concave: 0.5 },
    face: { mouths: [{ p: [[0.3, 0.14], [0.88, 0.18], [1.0, 0.62], [0.56, 0.44]], r: 0.03, depth: 0.12 }], lamps: [{ p: [[0.62, 0.94], [0.96, 1.02], [1.04, 1.3], [0.86, 1.2]], r: 0.025, drl: 'kanca', dw: 0.01, eyes: [[0.8, 1.05, 0.03], [0.94, 1.14, 0.026]] }] }, back: { lamps: [{ p: [[0.5, 0.82], [0.94, 0.8], [1.04, 0.94], [0.94, 0.96], [0.86, 0.86], [0.5, 0.88]], r: 0.015, light: 'halka' }], pipes: [{ a: 0.0, t: 0.66, r: 0.06, oval: 1.7 }], plate: 0.42 } }),
  'v8-orta': like(MID, { rim: { spokes: 5, fork: 0.17, forkAt: 0.1, colour: 0xb4b9bf, big: 0.78, concave: 0.4 }, caliper: 0xf5a81c, back: { mouths: [{ p: [[-0.5, 0.56], [0.5, 0.56], [0.54, 0.7], [-0.54, 0.7]], r: 0.04, depth: 0.06 }], lamps: [{ p: [[0.68, 0.84], [0.7, 0.84], [0.7, 0.85], [0.68, 0.85]], r: 0.075, light: 'halka' }, { p: [[0.88, 0.84], [0.9, 0.84], [0.9, 0.85], [0.88, 0.85]], r: 0.065, light: 'halka' }], pipes: [{ a: 0.56, t: 0.42, r: 0.05 }, { a: 0.44, t: 0.42, r: 0.05 }] } }),
  hiper: like(MID, { H: 1.12, nF: 2.0, RF: 1.15, RR: 0.7, waist: 0.07, hipW: 1.02, posts: 'siyah', roof: 'siyah', line: { scoop: 0.1, at: 0.44 }, cab: { cowl: 0.215, head: 0.4, peak: 0.45, tail: 0.58, foot: 0.93, yh: 1.06, yt: 1.045, narrow: 0.5, tum: 0.6 }, wing: { in: 0.18, h: 0.16, w: 0.9, legs: 0.42, chord: 0.32, sweep: -0.1, angle: 0.1 }, vents: [{ p: [[0.55, 0.22], [0.57, 0.98], [0.66, 0.9], [0.64, 0.34]], r: 0.03, depth: 0.18 }], rim: { spokes: 9, wide: 0.17, twist: 0.35, colour: 0x24262a, big: 0.79, concave: 0.45 }, rimC: true, caliper: 0x10b7ac,
    face: { mouths: [{ p: [[0.24, 0.12], [0.9, 0.18], [0.98, 0.7], [0.7, 0.5], [0.34, 0.36]], r: 0.03, depth: 0.12 }], lamps: [{ p: [[0.66, 1.0], [0.8, 1.02], [1.0, 1.5], [0.94, 1.54]], r: 0.03, drl: 'ic', dw: 0.01, eyes: [[0.8, 1.14, 0.026], [0.88, 1.28, 0.026], [0.95, 1.4, 0.022]] }] }, back: { diffuser: { t: 0.42, w: 0.66, fins: 8 }, lamps: [{ p: [[-0.05, 0.86], [0.8, 0.86], [1.12, 0.8], [1.12, 0.84], [0.82, 0.9], [-0.05, 0.9]], r: 0.012, light: 'halka' }], pipes: [{ a: 0.0, t: 0.7, r: 0.055 }, { a: 0.13, t: 0.7, r: 0.055 }], plate: 0.46, badge: 0.96 } }),
  'e-hiper': null, prototip: null,

  // ---------------------------------------------------------- canavarlar
  canavar: null, 'dehset-kamyon': null
};

STYLES.tesla = like(STYLES.elektrikli, { H: 1.43, handles: 'gizli', sunroof: [0.05, 0.05], brightTrim: true, rim: { spokes: 10, wide: 0.2, twist: 0.15, colour: 0x8d9298, big: 0.73 }, cab: { tail: 0.72, foot: 0.93 },
  face: { plate: 0.28, mouths: [{ p: [[-0.7, 0.12], [0.7, 0.12], [0.6, 0.3], [-0.6, 0.3]], r: 0.03 }, { p: [[0.8, 0.26], [0.94, 0.28], [0.94, 0.42], [0.86, 0.4]], r: 0.03, depth: 0.03 }], lamps: [{ p: [[0.56, 0.74], [0.94, 0.8], [1.12, 0.98], [0.76, 0.88]], r: 0.035, drl: 'alt', eyes: [[0.76, 0.82, 0.03], [0.9, 0.88, 0.028]] }] }, back: { lamps: [{ p: [[0.5, 0.78], [1.1, 0.82], [1.12, 0.92], [0.6, 0.88]], r: 0.035, light: 'halka' }], pipes: [] } });
STYLES.togg = like(STYLES.crossover, { H: 1.66, sill: 0.24, handles: 'gizli', rim: { spokes: 5, wide: 0.4, colour: 0x5c6167, big: 0.73, concave: 0.1 }, cab: { yh: 1.59, yt: 1.55 }, fuel: null,
  face: { badge: 0.8, plate: 0.3, mouths: [{ p: [[-0.44, 0.42], [0.44, 0.42], [0.56, 0.62], [-0.56, 0.62]], r: 0.03, flush: 'gloss', colour: 0x101113 }, { p: [[-0.6, 0.12], [0.6, 0.12], [0.54, 0.26], [-0.54, 0.26]], r: 0.03 }], lamps: [{ p: [[0.0, 0.86], [0.7, 0.86], [1.06, 0.92], [1.06, 0.94], [0.7, 0.88], [0.0, 0.88]], r: 0.01, drl: 'halka', dw: 0.005, dIn: 0.002, depth: 0.02 }, { p: [[0.72, 0.68], [0.96, 0.72], [0.98, 0.8], [0.76, 0.78]], r: 0.035, drl: false, eyes: [[0.8, 0.735, 0.03], [0.92, 0.75, 0.03]] }] }, back: { badge: 0.7, lamps: [{ p: [[-0.05, 0.82], [0.7, 0.82], [1.14, 0.84], [1.14, 0.9], [0.7, 0.88], [-0.05, 0.88]], r: 0.012, light: 'halka' }], pipes: [] } });
STYLES['super-hatch'] = like(STYLES['hot-hatch'], { rim: { spokes: 10, wide: 0.15, colour: 0xcfd4d9, big: 0.76 }, caliper: 0x10b7ac, doors: [[0.3, 0.56], [0.565, 0.78]], cab: { dlo: { b: 0.565 } }, livery: [flashes(0x101113, 0.28, 0.4, 0)], face: { mouths: [{ p: [[-0.48, 0.18], [0.48, 0.18], [0.62, 0.66], [-0.62, 0.66]], r: 0.04, depth: 0.08, bars: 2, barColour: 0x1a1c1f, barTray: 'gloss' }, { p: [[0.8, 0.18], [0.96, 0.22], [0.98, 0.52], [0.88, 0.48]], r: 0.03, depth: 0.05 }] }, back: { pipes: [{ a: 0.64, t: 0.17, r: 0.05 }, { a: 0.52, t: 0.17, r: 0.05 }] } });
STYLES.spor = like(STYLES['v8-orta'], { H: 1.18, nF: 2.3, wing: null, duck: 0.04, louvre: true, rim: { spokes: 5, wide: 0.3, colour: 0xc4c9cf, big: 0.76, concave: 0.35 }, caliper: 0xf5a81c, cab: { yh: 1.12, yt: 1.11 }, face: { mouths: [{ p: [[-0.44, 0.16], [0.44, 0.16], [0.52, 0.4], [-0.52, 0.4]], r: 0.05, depth: 0.09, posts: 7, barColour: 0x1b1d20, barTray: 'gloss' }, { p: [[0.76, 0.2], [0.94, 0.24], [0.96, 0.5], [0.84, 0.44]], r: 0.04, depth: 0.06 }], lamps: [{ p: [[0.64, 0.88], [0.9, 0.96], [1.08, 1.36], [0.88, 1.24]], r: 0.04, drl: 'dis', eyes: [[0.79, 1.0, 0.03], [0.92, 1.16, 0.03]] }] } });
STYLES.pist = like(STYLES['turbo-coupe'], { H: 1.27, arch: { k: 1.09 }, flare: [0.06, 0.07], flareW: 0.12, splitter: { out: 0.09 }, canards: [[0.42, 0], [0.62, 0]], rollBar: { f: 0.58, y: 1.14, x: 0.5 }, rows: 1, wing: { in: 0.1, h: 0.34, w: 0.94, legs: 0.48, swan: true, chord: 0.3, plates: 0.24, angle: 0.2, paint: false, lamp: false, sweep: 0 }, hoodVents: [{ p: [[0.12, 0.1], [0.4, 0.11], [0.42, 0.16], [0.12, 0.16]], r: 0.014 }], rim: { spokes: 5, fork: 0.12, forkAt: 0, colour: 0xb07a3a, big: 0.76, concave: 0.35 }, livery: [stripes(0xd9263e, 0, 0.16), flashes(0xd9263e, 0.2, 0.34, 0)], seatSide: 0xa31d2e });
STYLES['e-hiper'] = like(STYLES.hiper, { nF: 2.4, wing: null, duck: 0.06, louvre: false, roof: 'boya', cab: { foot: 0.9, dlo: { sillR: 0.4 } }, hoodVents: [], rim: { spokes: 5, wide: 0.42, twist: 0.25, colour: 0x2a2d31, big: 0.79, concave: 0.15 }, caliper: 0x10b7ac, face: { mouths: [{ p: [[0.5, 0.14], [0.9, 0.18], [0.96, 0.4], [0.62, 0.3]], r: 0.03, depth: 0.08 }], lamps: [{ p: [[0.0, 0.86], [0.7, 0.9], [1.08, 1.36], [1.04, 1.4], [0.66, 0.96], [0.0, 0.92]], r: 0.012, drl: 'halka', dw: 0.006, dIn: 0.002, depth: 0.02 }] }, back: { mouths: [], pipes: [], lamps: [{ p: [[-0.05, 0.84], [0.8, 0.84], [1.12, 0.74], [1.12, 0.78], [0.82, 0.89], [-0.05, 0.89]], r: 0.012, light: 'halka' }] } });
STYLES.prototip = like(MID, { H: 1.05, sill: 0.07, nF: 2.6, RF: 0.9, nR: 6, RR: 0.24, noseW: 0.95, foreW: 1, waist: 0.1, hipW: 1.0, rearW: 0.99, tailUp: 0.16,
  deck: [[0, 0.32], [0.08, 0.36], [0.2, 0.46], [0.35, 0.52], [0.6, 0.6], [0.8, 0.66], [1, 0.62]], bumps: [{ x: 0.8, f: 0.185, wx: 0.24, wz: 0.52, h: 0.36 }, { x: 0.84, f: 0.79, wx: 0.24, wz: 0.75, h: 0.2 }], arch: { k: 1.05 }, flare: [0, 0], edge: [0.05, 0.09, 0.03],
  cab: { cowl: 0.27, head: 0.42, peak: 0.47, tail: 0.6, foot: 0.96, yh: 1.0, yt: 0.99, shelf: 0.34, tum: 0.32, curve: 0.3, narrow: 0.55, narrowF: 0.05, bow: 0.22, rail: 0.1, dlo: { rake: 0.6, back: 0.575, front: 0.3, sillR: 0.9 } }, doors: [[0.36, 0.56]], doorLow: 0.2, hood: null, boot: null, louvre: false, roof: 'siyah', vents: [], hoodVents: [{ p: [[0.7, 0.12], [0.86, 0.12], [0.86, 0.15], [0.7, 0.15]], r: 0.014 }], seat: { x: 0, single: true }, plate: false, badge: false,
  splitter: { out: 0.08 }, sideBlade: 0.06, canards: [[0.5, 0]], wing: { in: 0.02, h: 0.34, w: 0.96, legs: 0.4, swan: true, chord: 0.32, plates: 0.3, angle: 0.16 }, mirror: { w: 0.16, h: 0.1, up: 0.12, f: 0.3, black: true }, bumper: [0, 0],
  face: { mouths: [{ p: [[0.18, 0.3], [0.4, 0.3], [0.42, 0.62], [0.24, 0.62]], r: 0.03, depth: 0.1 }], lamps: [{ p: [[0.7, 0.9], [0.92, 0.96], [0.94, 1.7], [0.78, 1.7]], r: 0.05, drl: 'dis', eyes: [[0.8, 1.1, 0.036], [0.84, 1.4, 0.036]] }] }, back: { badge: null, mouths: [{ p: [[-0.86, 0.5], [0.86, 0.5], [0.86, 0.84], [-0.86, 0.84]], r: 0.02, depth: 0.05 }], lamps: [{ p: [[0.9, 0.5], [0.94, 0.5], [0.94, 1.0], [0.9, 1.0]], r: 0.02, light: 'dolu' }], pipes: [{ a: 0.12, t: 0.7, r: 0.05 }] },
  rim: { spokes: 12, wide: 0.11, colour: 0x1b1d20, big: 0.72, stripe: 0xf5a81c }, livery: [stripes(0xf5a81c, 0.2, 0.3), flashes(0xf7f1e5, 0.28, 0.36, 0)] });
STYLES.canavar = like(PICKUP, { up: 0.86, H: 1.78, sill: 0.5, nF: 5, RF: 0.42, flare: [0.03, 0.03], clad: { arch: 0.05, low: 0 }, lampBar: true, dome: { x: 0.4, e: 0.03, h: 0.06, f0: 0.04, f1: 0.22 }, rollBar: { f: 0.68, y: 1.92, x: 0.8, c: 0x14161a, stay: 0.7 }, steps: false, rim: { spokes: 6, style: 'dish', wide: 0.4, colour: 0xd8d4c8, big: 0.48 }, plate: false, chassis: true, livery: [flashes(0xf5a81c, 0.7, 0.86, 0.1), flashes(0xd9263e, 0.9, 0.96, 0.1)], arch: { k: 0.8, square: 2.6 } });
STYLES['dehset-kamyon'] = like(PICKUP, { up: 0.42, H: 2.7, sill: 0.62, nF: 8, RF: 0.4, nR: 9, RR: 0.24, deck: [[0, 1.72], [0.03, 1.76], [0.22, 1.84], [0.4, 1.82], [0.5, 1.6], [1, 1.6]], deckSoft: 0.05, dome: { x: 0.5, e: 0.04, h: 0.06, f0: 0.02, f1: 0.22 }, cab: { cowl: 0.235, head: 0.3, peak: 0.38, tail: 0.5, foot: 0.525, yh: 2.62, yt: 2.62, tum: 0.1, curve: 0.02, bow: 0.06, dlo: { back: 0.505, b: undefined, sideTop: 0.14, front: 0.25, rakeF: 0.1 } }, doors: [[0.27, 0.5]], bed: null, cabBack: 0.52, hood: { f1: 0.225, w0: 0.9, w1: 0.94, lead: 0.1, bow: 0.02 }, bull: 0xb9bec5, lampBar: true, plate: 0.1, steps: false, chassis: true, jet: true, seat: { x: 0.55 }, rows: 1, wheelFlat: true, arch: { k: 1.06, square: 4 }, flare: [0.05, 0.05], flareW: 0.05, clad: null, rim: { spokes: 8, style: 'dish', wide: 0.3, colour: 0xc9ced4, big: 0.6 },
  face: { badge: 0.94, plate: 0.06, mouths: [{ p: [[-0.6, 0.3], [0.6, 0.3], [0.56, 0.86], [-0.56, 0.86]], r: 0.03, posts: 11, barColour: 0xd2d6db, rim: 0.03, depth: 0.08 }], lamps: [{ p: [[0.8, 0.44], [0.92, 0.44], [0.92, 0.6], [0.8, 0.6]], r: 0.05, drl: 'halka', eyes: [[0.86, 0.52, 0.07]] }] }, livery: [flashes(0xf5a81c, 1.3, 1.5, 0), flashes(0xf7f1e5, 1.22, 1.27, 0)] });

const FALLBACK = SEDAN;

/** The finished sheet for one car: the style, sized to the spec. */
export function styleFor(spec) {
  const S = merge({}, STYLES[spec.id] ?? FALLBACK);
  S.len = spec.length; S.wid = spec.width;
  S.wr = spec.wheelRadius; S.ww = spec.wheelWidth ?? 0.24;
  const over = S.len - spec.wheelBase;
  S.axF = spec.wheelBase / 2; S.axR = -spec.wheelBase / 2;
  S.noseZ = S.axF + over * S.fo;
  S.arch = { r: spec.wheelRadius * S.arch.k, square: S.arch.square ?? 2 };
  // springs shortened or lengthened in the garage move the whole shell
  const lift = (S.up ?? 0) + (spec.lift ?? 0);
  if (lift) {
    S.sill += lift; S.H += lift;
    S.deck = S.deck.map(([f, y]) => [f, y + lift]);
    S.cab.yh += lift; S.cab.yt += lift;
    if (S.rollBar) S.rollBar.y += lift;
    if (S.spare) S.spare += lift;
  }
  S.cab.H = S.H;
  const c = S.cab.dlo;
  c.rk = 1 / Math.hypot(1, c.rake); c.rkF = 1 / Math.hypot(1, c.rakeF);
  if (spec.rim && spec.rim.id !== 'stok') S.rim = merge({}, { big: S.rim.big, concave: S.rim.concave }, spec.rim);
  if (spec.wingAdded && !S.wing && S.roofLip) S.roofLip = { d: 0.38, in: 0.01, h: 0.06, black: true };
  else if (spec.wingAdded && !S.wing && !S.bed && S.boot) S.wing = { in: 0.13, h: 0.2, w: 0.8, legs: 0.58, chord: 0.22, plates: 0.12, angle: 0.14 };
  if (spec.wingRemoved) { S.wing = null; S.roofLip = null; S.duck = 0; }
  return S;
}
