/**
 * Ground that is spoken for: the castle, the festival field, the metro
 * stairs. Trees, lamps and parked cars look here before they settle.
 */
const spots = [];

export function reserve(x, z, r) { spots.push({ x, z, r }); }

export function isReserved(x, z, pad = 0) {
  for (const s of spots) {
    const dx = x - s.x;
    const dz = z - s.z;
    const r = s.r + pad;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}
