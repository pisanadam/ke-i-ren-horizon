/**
 * What people have told the game their own building looks like.
 *
 * The map knows where every building stands and how it is shaped. No open
 * source knows what colour yours is painted or whether its balconies are
 * glazed; whoever lives there does. What they say is kept in this browser,
 * under the building's place on the map, and laid over what was made up.
 */
const KEY = 'kecioren-binalar';

let homes = {};
try {
  const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (raw && typeof raw === 'object') homes = raw;
} catch { /* a spoiled note is the same as none */ }

const at = (x, z) => `${Math.round(x)},${Math.round(z)}`;

/** @returns {{floors?:number,skin?:string,tint?:number,trim?:number,band?:string,roof?:string,roofTint?:number,shops?:boolean,balcony?:boolean,glazed?:boolean,where?:string,foto?:number[]}|undefined} */
export const homeOf = (x, z) => homes[at(x, z)];

/** Every building somebody has described: `fn(x, z, look)`. */
export function eachHome(fn) {
  for (const k in homes) { const [x, z] = k.split(',').map(Number); fn(x, z, homes[k]); }
}

/** Lays `look` over what is known about a building; `null` forgets it all. */
export function setHomeLook(x, z, look) {
  if (look) homes[at(x, z)] = { ...homes[at(x, z)], ...look };
  else delete homes[at(x, z)];
  try { localStorage.setItem(KEY, JSON.stringify(homes)); } catch { /* private window */ }
}
