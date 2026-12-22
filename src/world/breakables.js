import * as THREE from 'three';

/**
 * Things that give when you hit them.
 *
 * The street furniture is merged into a handful of big static meshes, which
 * is what keeps a city this size drawing in a few hundred calls — so a lamp
 * post is not an object that can simply be moved. What it *is* is a known run
 * of vertices inside one of those meshes, or one instance among many. This is
 * the register of them all: what stands where, how it is drawn and which
 * collider is its. Knocking something over takes the collider out of the
 * world and hands the thing itself, whole, to whoever knows how it falls —
 * `topple.js` for posts, trees and bins, `struck.js` for parked cars. Walls
 * are the exception: they come apart brick by brick (`masonry.js`).
 *
 * Only the touched slice of the vertex buffer is re-uploaded, so felling a
 * post at 90 km/h costs a few kilobytes rather than the whole mesh.
 */

const CELL = 24;
const cellKey = (ix, iz) => (ix + 1024) * 2048 + iz + 1024;

export class Breakables {
  constructor(rigid) {
    this.rigid = rigid;
    this.scene = rigid?.scene ?? null;
    this.count = 0;
    this._ids = 0;
    this.cells = new Map();
    this.broken = 0;
    this.masonry = null;
    /** Posts, trees and bins go over in here. */
    this.topple = null;
    /** Parked cars become real ones: `(item, blow) => boolean`. */
    this.onCar = () => false;
    this.onBreak = () => {};
  }

  /**
   * @param {object} o `mesh` the merged mesh, `start`/`count` its vertex run,
   *   `x,y,z` where it stands, `box` its collider, `kind`, plus whatever
   *   shape data the pieces need.
   */
  add(o) {
    const item = o;
    item.gone = false;
    item.id = this._ids++;
    this.count++;
    if (item.box) {
      item.box.frail = true;
      item.box.brk = item;
    }
    const k = cellKey(Math.floor(o.x / CELL), Math.floor(o.z / CELL));
    let arr = this.cells.get(k);
    if (!arr) this.cells.set(k, (arr = []));
    arr.push(item);
    return item;
  }

  /**
   * Takes something off the books because the square of the city it stands in
   * is being let go. Whatever was knocked out of it goes too: by the time the
   * street is built again, somebody has been round to repair it.
   */
  remove(item) {
    const k = cellKey(Math.floor(item.x / CELL), Math.floor(item.z / CELL));
    const arr = this.cells.get(k);
    const i = arr ? arr.indexOf(item) : -1;
    if (i < 0) return;
    arr[i] = arr[arr.length - 1];
    arr.pop();
    if (!arr.length) this.cells.delete(k);
    this.count--;
    if (item.box) item.box.brk = null;
    this.onRemove?.(item);
    if (item.topple) this.topple?.forget(item);
    if (item.walls) this.masonry?.release(item);
    for (const root of item.rooms || []) {
      root.removeFromParent();
      for (const m of root.children) m.geometry.dispose();
    }
  }

  /**
   * The thing of this kind standing at a spot, gone or not. Co-op hits name
   * what they broke by where it stands: every machine builds the same city
   * in the same places, but how many lamp posts or blocks come before it in
   * the list depends on each player's graphics profile.
   */
  at(kind, x, z) {
    let best = null;
    let bd = 1.5;
    for (const it of this.near(x, z, 1.5, [], true)) {
      if (it.kind !== kind) continue;
      const d = Math.hypot(it.x - x, it.z - z);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  /** Everything standing within `r` of a point. */
  near(x, z, r, out = [], all = false) {
    out.length = 0;
    const x0 = Math.floor((x - r) / CELL);
    const x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL);
    const z1 = Math.floor((z + r) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        for (const it of this.cells.get(cellKey(ix, iz)) || []) {
          if ((all || !it.gone) && Math.hypot(it.x - x, it.z - z) <= r) out.push(it);
        }
      }
    }
    return out;
  }

  /**
   * Knocks one down.
   * @param {object} item from `near` or `box.brk`
   * @param {{vx:number, vz:number, speed:number}} blow what hit it
   */
  smash(item, blow) {
    // Ordinary props disappear once. Buildings keep their remaining walls,
    // so a later impact may open a second, separate way through the shell.
    if (!item || (item.gone && !item.walls)) return false;

    // A building does not vanish — the wall you drove at does. Each face of a
    // block is its own quad, so the one facing the impact can be taken out on
    // its own, leaving a hole to drive through and the rest standing.
    if (item.walls) return this._breach(item, blow);

    if (item.kind === 'park') {
      if (!this.onCar(item, blow)) return false;
    } else {
      item.gone = true;
      if (item.box) item.box.solid = false;
      if (this.topple) {
        item.hide = () => this._hide(item, item.start, item.count);
        this.topple.fell(item, blow);
      } else {
        this._hide(item, item.start, item.count);
        this._hideInstances(item);
      }
    }
    this.broken++;
    this.onBreak(item, blow);
    return true;
  }

  /**
   * Hands the walls over to the brick layer: from then on a struck wall turns
   * into courses of brick that come apart one at a time.
   */
  setMasonry(masonry) {
    this.masonry = masonry;
    masonry.hideCell = (wall, n, item) => this._hide(wall.mesh, wall.cells[n], 4, item);
  }

  /**
   * A knock that does not go through: a few bricks out of the face of the
   * wall where the bumper met it, and the car stops all the same.
   * @returns {boolean} whether anything came off
   */
  chip(item, blow, force = false) {
    if (!this.masonry || !item?.walls) return false;
    const now = performance.now();
    // a knock relayed from another player is applied whatever the timing
    if (!force && item._chipAt && now - item._chipAt < 450) return false;
    item._chipAt = now;
    const { wall, t } = this._locate(item, blow);
    if (!wall) return false;
    const { span } = wall;
    const k = Math.max(0, Math.min(1, ((blow?.speed ?? 0) - 9) / 13));
    const res = this.masonry.strike(item, wall, t * span, blow, {
      rx: 0.26 + k * 0.3, ry: 0.2 + k * 0.2, yc: 0.5
    });
    if (!res || !res.removed) return false;
    this.onWallChanged?.(item);
    this.onOpened?.(item);
    this.onBreak(item, { ...blow, speed: (blow?.speed ?? 8) * 0.5 });
    return true;
  }

  /**
   * Which wall of a building was hit, and how far along it (0..1, in the
   * direction its texture runs), from where the car is and where it is going.
   *
   * It is whichever one the car is actually up against — not whichever one it
   * is heading towards. Those are the same thing on the way in and opposite
   * ones on the way out: standing inside a building pressed against the far
   * wall, the direction of travel names the wall you came in through, and you
   * would tear another hole in that one while the wall in front of you stayed
   * shut.
   */
  _locate(item, blow) {
    const at = blow && blow.x !== undefined;
    let wall = null;
    let t = 0.5;
    let best = at ? 3.5 : Infinity;
    for (const w of item.walls) {
      const { F, span } = w;
      if (!at) {
        // nothing to go by but the heading: the wall that looks at the car most
        const d = (blow?.vx ?? 0) * F.ox + (blow?.vz ?? 0) * F.oz - span * 1e-3;
        if (d < best) { best = d; wall = w; }
        continue;
      }
      const u = (blow.x - F.x) * F.ax + (blow.z - F.z) * F.az;
      const k = Math.max(0, Math.min(span, u));
      const d = Math.hypot(F.x + F.ax * k - blow.x, F.z + F.az * k - blow.z);
      if (d < best) { best = d; wall = w; t = k / span; }
    }
    return { wall, t };
  }

  /**
   * Takes the struck wall out of a building.
   *
   * Which wall it is comes from the direction of travel in the building's own
   * frame: whichever face the car is heading into. The whole footprint stops
   * being solid at that point, so what is left is a shell you can drive into.
   */
  _breach(item, blow) {
    const { wall, t } = this._locate(item, blow);
    if (!wall || wall.exhausted) return false;

    // A car-wide bite out of the wall: the column it went in at plus its
    // neighbour, both rows of the reachable band. What is left of the wall
    // stays standing, which is the difference between a hole and a demolition.
    const hit = Math.min(wall.cols - 1, Math.floor(t * wall.cols));
    const bite = (blow?.speed ?? 0) > 34 ? 3 : 2;
    const from = Math.max(0, Math.min(wall.cols - bite, hit - Math.floor(bite / 2)));
    const to = Math.min(wall.cols - 1, from + bite - 1);

    // Brick by brick where there is room for it: what the bumper reaches is
    // knocked out, and the courses above come down until they arch.
    const { F, span } = wall;
    const fast = Math.max(0, Math.min(1, ((blow?.speed ?? 0) - 22) / 18));
    // centred on the same columns the collider opens, so the gap you can see
    // is the gap you can drive through
    const bricks = this.masonry?.strike(item, wall, (from + to + 1) / 2 / wall.cols * span, blow, {
      rx: (to - from + 1) * span / wall.cols * 0.5 + 0.15,
      ry: 1.45 + fast * 0.9,
      yc: 0.5
    });

    if (!bricks) {
      const opened = [];
      wall.holes = wall.holes || new Set();
      for (let r = 0; r < wall.rows; r++) {
        for (let c = from; c <= to; c++) {
          const n = r * wall.cols + c;
          if (wall.holes.has(n)) continue;
          wall.holes.add(n);
          this._hide(wall.mesh, wall.cells[n], 4, item);
          opened.push(n);
        }
      }
      if (!opened.length) return false;
      if (wall.holes.size >= wall.cols * wall.rows) wall.exhausted = true;
    } else if (!bricks.removed) {
      return false;
    }
    // the sills and surrounds hung on that stretch of wall have to go
    this.onWallChanged?.(item);

    // Where the hole is, in the world — the collider is told to let anything
    // through there, so the rest of the building still stops you.
    const u = ((from + to + 1) / 2 / wall.cols) * span;
    const worldX = F.x + F.ax * u;
    const worldZ = F.z + F.az * u;
    const holeWidth = ((to - from + 1) * span) / wall.cols;
    if (item.box) {
      item.box.holes = item.box.holes || [];
      item.box.holes.push({ x: worldX, z: worldZ, r: holeWidth * 0.52 + 0.9 });
      // and from now on the footprint is a shell with a room in it, so what
      // you drove into is somewhere you can drive around
      if (item.box.shell === undefined) item.box.shell = 0.8;
    }
    this._showBreach(item, wall, worldX, worldZ, holeWidth, !!bricks);

    const first = !item.gone;
    item.gone = true;
    if (first) {
      this.broken++;
      // Once a wall is open you can see the inside of the others, and a
      // single-sided shell would look like a box with no far wall.
      this.onOpened?.(item);
    }
    // the bricks are the rubble; slabs are only for a wall that never was brick
    if (!bricks) this._scatter({ ...item, x: worldX, z: worldZ, y: item.y }, blow);
    this.onBreak(item, { ...blow, x: worldX, z: worldZ, y: item.y + 1.5 });
    return true;
  }

  /** Adds concrete jambs, a lintel and a floor behind a new facade hole. */
  _showBreach(item, wall, x, z, width, bricks = false) {
    if (!this.scene) return;
    if (!this._concrete) {
      this._concrete = new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 0.98 });
      this._inside = new THREE.MeshStandardMaterial({ color: 0x4b4945, roughness: 1, side: THREE.DoubleSide });
    }
    // stands in the hole, looking out at the street
    const root = new THREE.Group();
    root.position.set(x, item.y + (wall.baseY ?? 0) + 0.025, z);
    root.rotation.y = Math.atan2(wall.F.ox, wall.F.oz);
    root.name = 'building-breach';
    const height = wall.bandH ?? 4.4;
    const depth = Math.min(3.6, Math.min(item.hw ?? 6, item.hd ?? 6) * 0.62);

    const add = (w, h, d, px, py, pz, mat = this._concrete) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(px, py, pz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
    };
    this.scene.add(root);
    (item.rooms ||= []).push(root);
    // In brick, the hole's edges are the bricks themselves: all it needs is
    // the floor of the room behind it.
    add(width, 0.12, depth, 0, 0.035, -depth / 2, this._inside);
    if (bricks) return;
    const edge = 0.18;
    add(edge, height, depth, -width * 0.5, height * 0.5, -depth / 2);
    add(edge, height, depth, width * 0.5, height * 0.5, -depth / 2);
    add(width + edge * 2, edge, depth, 0, height - edge * 0.5, -depth / 2);
    // Uneven masonry around the opening keeps the edge from looking laser-cut.
    for (let i = 0; i < 7; i++) {
      const side = i % 2 ? -1 : 1;
      const size = 0.10 + Math.random() * 0.16;
      add(size, size * 1.6, 0.34, side * width * 0.5, 0.35 + (i / 7) * (height - 0.65), -0.12);
    }
  }

  /** Collapses a run of vertices onto one point, where nothing can see them. */
  _hide(meshOrItem, start, count, owner) {
    const item = owner ?? meshOrItem;
    const mesh = owner ? meshOrItem : meshOrItem.mesh;
    if (!mesh || !count) return;
    const attr = mesh.geometry.attributes.position;
    const arr = attr.array;
    const base = item.y ?? 0;
    for (let i = start; i < start + count; i++) {
      arr[i * 3] = item.x;
      arr[i * 3 + 1] = base;
      arr[i * 3 + 2] = item.z;
    }
    // only the touched slices go back to the GPU. Ranges accumulate until the
    // renderer uploads them and clears the list itself: clearing here would
    // throw away the other cells hidden in the same frame, which is exactly
    // what a hole made of several cells does.
    if (attr.addUpdateRange) attr.addUpdateRange(start * 3, count * 3);
    attr.needsUpdate = true;
  }

  /** Lamp heads, light pools and signal lenses live in instanced meshes. */
  _hideInstances(item) {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const ref of item.instances || []) {
      ref.mesh.setMatrixAt(ref.index, zero);
      ref.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Rubble off a wall, handed to the rigid-body pool. */
  _scatter(item, blow) {
    const rigid = this.rigid;
    if (!rigid) return;
    const vx = blow?.vx ?? 0;
    const vz = blow?.vz ?? 0;
    const speed = blow?.speed ?? 6;
    const kick = Math.min(1.35, speed / 18);
    const pieces = wallPieces(item);

    // one shared tumble, so the wreck leaves as a wreck and only comes apart
    // when it lands — pieces given independent spins fly off like confetti
    const tumble = {
      x: (Math.random() - 0.5) * 3.4 * kick,
      y: (Math.random() - 0.5) * 2.6 * kick,
      z: (Math.random() - 0.5) * 3.4 * kick
    };

    for (const p of pieces) {
      // Anything higher up leaves faster: when a column shears at the base the
      // top of it is swinging through the biggest arc.
      const lever = item.height > 2
        ? 0.35 + (p.y - item.y) / Math.max(1, item.height)
        : 1;
      const spread = p.spread ?? 0.5;
      // piece offsets are given in the thing's own frame
      const yaw = item.yaw ?? item.rot ?? 0;
      const cs = Math.cos(yaw);
      const sn = Math.sin(yaw);
      const dx = p.dx ?? 0;
      const dz = p.dz ?? 0;
      rigid.spawn({
        x: item.x + dx * cs + dz * sn,
        y: p.y,
        z: item.z - dx * sn + dz * cs,
        hx: p.hx, hy: p.hy, hz: p.hz,
        yaw: (p.yaw ?? 0) + yaw,
        shape: p.shape ?? 'box',
        colour: p.colour,
        mass: p.mass,
        restitution: p.restitution ?? 0.16,
        friction: 0.7,
        vx: vx * kick * lever * 0.8 + (Math.random() - 0.5) * 2.2 * spread,
        vy: 1.2 + kick * 3.2 * lever + Math.random() * spread,
        vz: vz * kick * lever * 0.8 + (Math.random() - 0.5) * 2.2 * spread,
        sx: tumble.x + (Math.random() - 0.5) * 3 * spread,
        sy: tumble.y + (Math.random() - 0.5) * 3 * spread,
        sz: tumble.z + (Math.random() - 0.5) * 3 * spread
      });
    }
  }
}

/** Masonry off a breached wall. */
function wallPieces(item) {
  const pieces = [];
  // a mix: a few slabs off the edge of the hole and a lot of small rubble
  for (let i = 0; i < 4; i++) {
    pieces.push({
      y: item.y + 0.5 + Math.random() * 3.6,
      dx: (Math.random() - 0.5) * 4.2,
      dz: (Math.random() - 0.5) * 1.4,
      hx: 0.42 + Math.random() * 0.5,
      hy: 0.3 + Math.random() * 0.4,
      hz: 0.22 + Math.random() * 0.2,
      mass: 260 + Math.random() * 220,
      colour: item.colour ?? 0xb9b3a6,
      spread: 1, restitution: 0.06, friction: 0.9
    });
  }
  for (let i = 0; i < 10; i++) {
    pieces.push({
      y: item.y + 0.3 + Math.random() * 4.2,
      dx: (Math.random() - 0.5) * 5.2,
      dz: (Math.random() - 0.5) * 2.4,
      hx: 0.1 + Math.random() * 0.22,
      hy: 0.1 + Math.random() * 0.2,
      hz: 0.1 + Math.random() * 0.22,
      mass: 25 + Math.random() * 60,
      colour: item.colour ?? 0xb9b3a6,
      spread: 1.8, restitution: 0.2, friction: 0.8
    });
  }
  return pieces;
}
