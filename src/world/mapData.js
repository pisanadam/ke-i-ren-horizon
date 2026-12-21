import { HALF, geo, QUARTERS } from './cityData.js';

/**
 * What the game knows about Keçiören that is not a street or a building.
 *
 * Streets, footprints, neighbourhood borders and hills are real and come out
 * of `cityData.js`; this file holds the choices made on top of them — how a
 * class of road looks, which places are worth a marker, where the festival
 * is. Positions are written as real latitude and longitude, so any of them
 * can be checked against a map.
 *
 * Coordinates are metres, one to one with the ground. North is -Z, east +X.
 */

export const MAP = {
  half: HALF,          // the detailed city spans -HALF..HALF on both axes
  groundSize: 14000    // the hills carry on past it to the horizon
};

/**
 * How each class of road is built. `walk` is the pavement width, `speed` what
 * traffic does on it in m/s. The carriageway width is not here: it is worked
 * out street by street from the gap between the real buildings.
 */
export const ROAD_TYPES = {
  trunk:     { type: 'highway', major: true,  minor: false, speed: 24, walk: 0,   marks: 'highway' },
  link:      { type: 'link',    major: true,  minor: false, speed: 13, walk: 0,   marks: 'edge' },
  primary:   { type: 'avenue',  major: true,  minor: false, speed: 18, walk: 3.2, marks: 'lanes' },
  secondary: { type: 'avenue',  major: true,  minor: false, speed: 16, walk: 2.8, marks: 'lanes' },
  tertiary:  { type: 'main',    major: true,  minor: false, speed: 13, walk: 2.2, marks: 'lanes' },
  street:    { type: 'street',  major: false, minor: true,  speed: 9.5, walk: 1.5, marks: 'none' },
  lane:      { type: 'lane',    major: false, minor: true,  speed: 7,  walk: 1.1, marks: 'none' }
};

const at = (lat, lon, o) => ({ ...geo(lat, lon), ...o });

/** Places with a marker of their own on every map. */
export const LANDMARKS = [
  at(39.98058, 32.86622, { id: 'estergon', name: 'Estergon Kalesi', rot: 0.5, radius: 60 }),
  at(39.97829, 32.86739, { id: 'belediye', name: 'Keçiören Belediyesi', rot: 0, radius: 55 }),
  at(39.95885, 32.81996, { id: 'hospital', name: 'Etlik Şehir Hastanesi', rot: 0, radius: 260 }),
  at(39.97558, 32.87303, { id: 'akvaryum', name: 'Deniz Dünyası Akvaryum', rot: 0, radius: 50 }),
  at(40.00054, 32.85587, { id: 'sanatoryum', name: 'Atatürk Sanatoryum Hastanesi', rot: 0, radius: 160 }),
  at(39.96399, 32.83906, { id: 'gulhane', name: 'Gülhane Hastanesi', rot: 0, radius: 180 }),
  at(39.96934, 32.81910, { id: 'antares', name: 'Antares AVM', rot: 0, radius: 110 }),
  at(40.01596, 32.82074, { id: 'forum', name: 'Forum Ankara', rot: 0, radius: 160 }),
  at(39.96611, 32.86425, { id: 'muze', name: 'Atatürk ve Millî Mücadele Müzesi', rot: 0, radius: 40 }),
  at(40.00362, 32.84239, { id: 'veysel', name: 'Aşık Veysel Anıtı', rot: 0, radius: 40 }),
  at(39.99961, 32.85941, { id: 'bagevi', name: 'Eski Ankara Bağ Evi', rot: 0, radius: 35 }),
  at(39.97173, 32.82411, { id: 'aybu', name: 'Yıldırım Beyazıt Üniversitesi', rot: 0, radius: 120 }),
  at(39.96951, 32.86213, { id: 'meteoroloji', name: 'Meteoroloji Müzesi', rot: 0, radius: 60 })
];

/**
 * The M4. In Keçiören it runs in tube, so what is on the street is the
 * entrances; the line itself is only drawn on the map.
 */
export const METRO_LINES = [
  {
    id: 'M4', name: 'M4 Keçiören Metrosu', colour: 0xd0342c,
    stations: [
      at(39.95546, 32.85868, { name: 'Dışkapı' }),
      at(39.96640, 32.86392, { name: 'Meteoroloji' }),
      at(39.97800, 32.86820, { name: 'Belediye' }),
      at(39.98375, 32.87530, { name: 'Mecidiye' }),
      at(39.99036, 32.87535, { name: 'Kuyubaşı' }),
      at(39.99973, 32.87035, { name: 'Dutluk' }),
      at(39.99622, 32.86100, { name: 'Şehitler' })
    ]
  }
];

/** The real cable car: a 1.65 km line up the valley, past the castle. */
export const TELEFERIK = {
  name: 'Keçiören Teleferiği',
  from: geo(39.98378, 32.86580),
  to: geo(39.96886, 32.86557),
  towerCount: 9,
  cabinCount: 16,
  cableHeight: 24,
  speed: 4.6
};

/** Neighbourhood labels for the maps. */
export const ZONES = QUARTERS.map((q) => ({ name: q.name, x: q.x, z: q.z, kec: q.kec }));

/**
 * The festival ground, where every session starts: the big flat lawn in
 * Kavacık Subayevleri, a hundred metres across, with the castle on its hill
 * to the north-west.
 */
export const FESTIVAL = { x: 1612, z: 2820, r: 54, name: 'Tam Gaz Festivali' };

/** Where the player can be dropped with the "N" key. Snapped to the road. */
export const SPAWN_POINTS = [
  at(39.97829, 32.86739, { name: 'Keçiören Belediyesi' }),
  at(39.98058, 32.86622, { name: 'Estergon Kalesi' }),
  at(39.96934, 32.81910, { name: 'Antares AVM' }),
  at(40.01596, 32.82074, { name: 'Forum Ankara' }),
  at(40.00054, 32.85587, { name: 'Sanatoryum' }),
  at(39.99036, 32.87535, { name: 'Kuyubaşı' }),
  at(39.96399, 32.83906, { name: 'Gülhane' }),
  ...QUARTERS.filter((q) => q.kec).map((q) => ({ name: q.name, x: q.x, z: q.z }))
];

/** Jump ramps on open ground. Filled in by the search in `ramps.js`. */
export const RAMPS = [];

/** Local ramp coordinates for a world point, or null if it is not on one. */
export function rampAt(x, z) {
  for (const r of RAMPS) {
    const dx = x - r.x;
    const dz = z - r.z;
    if (dx > 40 || dx < -40 || dz > 40 || dz < -40) continue;
    // into the ramp's frame: u runs up the slope, v across it. Forward is
    // (sin yaw, cos yaw) and right is (cos yaw, -sin yaw), the same basis
    // ramps.js meshes with — getting the sign wrong skews the drivable
    // surface away from the one you can see.
    const c = Math.cos(r.yaw);
    const sn = Math.sin(r.yaw);
    const u = dx * sn + dz * c;
    const v = dx * c - dz * sn;
    if (u < 0 || u > r.len) continue;
    if (Math.abs(v) > r.wide / 2) continue;
    return { ramp: r, u: u / r.len, v: v / (r.wide / 2) };
  }
  return null;
}
