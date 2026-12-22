import { styleFor } from '../vehicles/styles.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BLD, POINTS, coverAt, COVER } from './cityData.js';
import { buildingsIn } from './ground.js';
import { Mesher } from './mesher.js';
import { TileLayer } from './stream.js';
import { isReserved } from './reserve.js';
import { softDotTexture } from '../textures.js';
import { makeRng, randRange, randPick } from '../util/math.js';
import { QUALITY } from '../quality.js';
import { CAR_BY_ID, TRAFFIC_COLOURS } from '../vehicles/catalog.js';

const SIZE = 200;
const M = new Mesher();
const STEEL = 0x5a6067;
const DARK = 0x22262b;

/** How far along a street its lamps stand, the same whoever asks. */
export function lampSpots(e) {
  const gap = e.type === 'highway' ? 42 : e.major ? 32 : 38;
  const n = Math.max(0, Math.floor((e.length - 16) / gap) + 1);
  if (e.length < 22) return { n: 0, s0: 0, gap };
  return { n, s0: (e.length - (n - 1) * gap) / 2, gap };
}

/**
 * What stands in the street: lamps, signals, bus shelters, skips, benches,
 * telegraph poles with their wires, and the cars everyone leaves half on the
 * pavement. Built in squares round the car like the rest of the city, and
 * nearly all of it gives way if you drive at it.
 */
export class Props {
  constructor(network, ground, colliders, breakables, streamer) {
    this.net = network;
    this.ground = ground;
    this.colliders = colliders;
    this.breakables = breakables;
    this.group = new THREE.Group();
    this.group.name = 'props';
    this.group.matrixAutoUpdate = false;
    this.night = { value: 0 };

    this.street = glowMaterial(this.night, { roughness: 0.72, metalness: 0.15 });
    this.carPaint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.3, envMapIntensity: 1.2 });
    this.lampGeo = lampGeometry();
    this.poolGeo = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
    this.poolMaterial = new THREE.MeshBasicMaterial({
      map: softDotTexture(), color: 0xffcf90, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
    this.lensGeo = new THREE.CircleGeometry(0.15, 10);
    this.lensMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.wireMaterial = new THREE.LineBasicMaterial({ color: 0x1c1e22, transparent: true, opacity: 0.7 });
    /** The shells parked cars are drawn as, in the traffic's own sizes. */
    this.shells = ['sedan', 'hatchback', 'suv', 'kamyonet'].map((id) => ({ id, geo: carShell(CAR_BY_ID[id]) }));

    this._stops = this._file(POINTS.busStops);
    this._lit = new Map();
    for (const l of network.lights) {
      const k = Math.floor(l.x / SIZE) * 4096 + Math.floor(l.z / SIZE);
      let a = this._lit.get(k);
      if (!a) this._lit.set(k, (a = []));
      a.push(l);
    }

    this.layer = streamer.add(new TileLayer({
      name: 'esya', size: SIZE, radius: QUALITY.propNear, weight: 0.7,
      build: (x, z, s, ix, iz) => this._tile(x, z, s, ix, iz),
      dispose: (t) => this._drop(t)
    }));
  }

  _file(points) {
    const m = new Map();
    for (const p of points) {
      const k = Math.floor(p.x / SIZE) * 4096 + Math.floor(p.z / SIZE);
      let a = m.get(k);
      if (!a) m.set(k, (a = []));
      a.push(p);
    }
    return m;
  }

  /** Room for something `r` across that is not tarmac and not a building. */
  _clear(x, z, r, wall = r) {
    if (isReserved(x, z)) return false;
    const net = this.net;
    if (net._find(x, z, undefined, false) && net._hit.d < net.seg.hw[net._hit.i] + r) return false;
    let hit = false;
    buildingsIn(x - 45, z - 45, x + 45, z + 45, (j) => {
      if (hit) return;
      const dx = x - BLD.x[j];
      const dz = z - BLD.z[j];
      const c = Math.cos(BLD.rot[j]);
      const s = Math.sin(BLD.rot[j]);
      if (Math.abs(dx * c - dz * s) < BLD.hw[j] + wall && Math.abs(dx * s + dz * c) < BLD.hd[j] + wall) hit = true;
    });
    return !hit;
  }

  /** Makes something breakable out of what `draw` writes to the mesher. */
  _thing(items, o, hx, hz, rot, draw) {
    o.start = M.v;
    draw();
    o.count = M.v - o.start;
    o.box = this.colliders.add(o.x, o.z, hx, hz, rot);
    items.push(o);
    return o;
  }

  * _tile(x0, z0, size, ix, iz) {
    M.reset();
    const net = this.net;
    const items = [];
    const lamps = [];
    const lenses = [];
    const signals = [];
    const cars = this.shells.map(() => []);
    const wires = [];
    const q = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
    const inside = (x, z) => x >= x0 && z >= z0 && x < x0 + size && z < z0 + size;
    const cell = ix * 4096 + iz;

    // ---- bus stops, with a shelter where the pavement has room
    const stops = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const p of this._stops.get((ix + a) * 4096 + iz + b) || []) stops.push(p);
    for (const p of this._stops.get(cell) || []) {
      const r = net.nearestRoad(p.x, p.z);
      if (!r || r.deck) continue;
      const e = net.edges[r.edge];
      net.pointAlong(e, r.s, true, q);
      let sd = (p.x - q.x) * -q.dz + (p.z - q.z) * q.dx >= 0 ? 1 : -1;
      if (e.oneway) sd = 1;
      const nx = -q.dz * sd;
      const nz = q.dx * sd;
      const off = e.width * 0.5 + 1.15;
      const x = q.x + nx * off;
      const z = q.z + nz * off;
      if (!inside(x, z) || !this._clear(x, z, 0.5, 0.7)) continue;
      const y = this.ground.heightAt(x, z);
      // local +Z looks at the road
      this._shelter(items, x, y, z, Math.atan2(-nx, -nz));
      yield;
    }

    // ---- signals
    for (const l of this._lit.get(cell) || []) {
      const node = net.nodes[l.node];
      for (let g = 0; g < 2; g++) {
        for (const id of l.groups[g]) {
          const e = net.edges[id];
          const atA = e.a === node.id;
          if (e.oneway && atA) continue;                 // nobody arrives this way
          const mouth = (atA ? e.mouthA : e.mouthB) + 5.2;
          if (e.length < mouth + 4) continue;
          net.pointAlong(e, e.length - mouth, !atA, q);      // heading in
          const hw = e.width * 0.5;
          const x = q.x - q.dz * (hw + 0.45);
          const z = q.z + q.dx * (hw + 0.45);
          this._signal(items, lenses, x, this.ground.heightAt(x, z), z, q.dx, q.dz, Math.min(hw * (e.oneway ? 1.1 : 0.8), 4.6), l, g);
        }
      }
      signals.push(l);
      yield;
    }

    // ---- street by street
    for (const id of net.edgesIn(x0, z0, x0 + size, z0 + size)) {
      const e = net.edges[id];
      if (e.tunnel) continue;
      const rng = makeRng(id * 7919 + 13);
      const hw = e.width * 0.5;

      // lamps, on alternate sides unless the other side is a central reserve
      const L = lampSpots(e);
      let side = rng() < 0.5 ? 1 : -1;
      for (let n = 0; n < L.n; n++) {
        net.pointAlong(e, L.s0 + n * L.gap, true, q);
        if (e.oneway && e.major) side = 1; else side = -side;
        const off = hw + (e.type === 'highway' ? 1.3 : e.walk ? 0.4 : 0.8);
        const nx = -q.dz * side;
        const nz = q.dx * side;
        const x = q.x + nx * off;
        const z = q.z + nz * off;
        if (!inside(x, z) || !this._clear(x, z, 0.12, 0.15)) continue;
        const k = e.type === 'highway' ? 1.35 : e.major ? 1.12 : 0.88;
        const y = e.deck ? q.y + 0.1 : this.ground.heightAt(x, z);
        lamps.push({ x, y, z, k, yaw: Math.atan2(-nx, -nz), py: q.y, slope: e, dx: q.dx, dz: q.dz, dy: slopeAt(net, e, L.s0 + n * L.gap, q.y) });
      }

      if (e.type === 'highway' || e.type === 'link' || e.deck || !e.walk) { yield; continue; }

      // cars, two wheels up on the kerb
      if (e.length > 34) {
        const sides = e.width > 8.6 && !e.oneway ? [1, -1] : [e.oneway || rng() < 0.7 ? 1 : -1];
        const full = e.major ? 0.34 : 0.3 + rng() * 0.45;
        for (const sd of sides) {
          for (let s = e.mouthA + 9; s < e.length - e.mouthB - 9; s += randRange(rng, 5.4, 7)) {
            const die = rng();
            const kind = Math.min(3, (rng() * rng() * 5) | 0);
            const colour = randPick(rng, TRAFFIC_COLOURS);
            const wob = randRange(rng, -0.04, 0.04);
            if (die > full) continue;
            net.pointAlong(e, s, true, q);
            const nx = -q.dz * sd;
            const nz = q.dx * sd;
            const off = hw + 0.32;
            const x = q.x + nx * off;
            const z = q.z + nz * off;
            if (!inside(x, z) || isReserved(x, z, 2)) continue;
            if (net._find(q.x + nx * (hw + 1.2), q.z + nz * (hw + 1.2), undefined, true) && net._hit.d < net.seg.hw[net._hit.i] + 0.5) continue;
            if (stops.some((p) => Math.hypot(p.x - x, p.z - z) < 13)) continue;
            let blocked = false;
            buildingsIn(x - 30, z - 30, x + 30, z + 30, (j) => {
              const dx = x - BLD.x[j]; const dz = z - BLD.z[j];
              const c = Math.cos(BLD.rot[j]); const sn = Math.sin(BLD.rot[j]);
              if (Math.abs(dx * c - dz * sn) < BLD.hw[j] + 1.1 && Math.abs(dx * sn + dz * c) < BLD.hd[j] + 1.1) blocked = true;
            });
            if (blocked) continue;
            const yaw = Math.atan2(q.dx, q.dz) + (sd > 0 ? 0 : Math.PI) + wob;
            cars[kind].push({ x, z, y: q.y + 0.06, yaw, colour, lean: 0.075, dy: slopeAt(net, e, s, q.y) * (sd > 0 ? 1 : -1) });
          }
        }
      }
      yield;

      // skips, bins and benches
      for (let s = 24 + rng() * 30; s < e.length - 18; s += randRange(rng, 45, 110)) {
        const what = rng();
        const sd = e.oneway || rng() > 0.5 ? 1 : -1;
        net.pointAlong(e, s, true, q);
        const nx = -q.dz * sd;
        const nz = q.dx * sd;
        const off = hw + (what < 0.45 ? 0.62 : 0.8);
        const x = q.x + nx * off;
        const z = q.z + nz * off;
        if (!inside(x, z) || !this._clear(x, z, 0.3, 0.5)) continue;
        if (cars.some((a) => a.some((c) => Math.hypot(c.x - x, c.z - z) < 3.4))) continue;
        const y = this.ground.heightAt(x, z);
        const yaw = Math.atan2(-nx, -nz);
        if (what < 0.45) this._skip(items, x, y, z, yaw, rng() < 0.7 ? 0x3f7d4e : 0x7d8790);
        else if (what < 0.75) this._bin(items, x, y, z);
        else if (e.walk >= 2) this._bench(items, x, y, z, yaw + Math.PI);
      }

      // telegraph poles down the older back streets
      if (e.minor && e.length > 50 && rng() < 0.42) {
        const sd = rng() > 0.5 ? 1 : -1;
        let prev = null;
        for (let s = 9; s < e.length - 5; s += 34) {
          net.pointAlong(e, s, true, q);
          const off = hw + Math.max(0.7, e.walk - 0.15);
          const x = q.x - q.dz * off * sd;
          const z = q.z + q.dx * off * sd;
          if (!this._clear(x, z, 0.2, 0.2)) { prev = null; continue; }
          const y = this.ground.heightAt(x, z);
          const yaw = Math.atan2(q.dx, q.dz);
          if (inside(x, z)) {
            this._thing(items, { kind: 'lamba', x, y, z, height: 8.2, colour: 0x6b6257 }, 0.18, 0.18, 0, () => {
              M.colour(0x6b6257).column(x, y, z, 0.17, 0.11, 8.2, 6);
              M.box(x, z, yaw, -0.85, 0.85, y + 7.5, y + 7.62, -0.06, 0.06, 'fblrtu', 0);
            });
          }
          const cx = Math.cos(yaw); const cz = -Math.sin(yaw);
          if (prev && inside(prev.x, prev.z)) {
            for (const o of [-0.7, 0, 0.7]) wire(wires, prev.x + prev.cx * o, prev.y + 7.65, prev.z + prev.cz * o, x + cx * o, y + 7.65, z + cz * o, 0.9);
            // and one to somebody's wall
          }
          prev = { x, y, z, cx, cz };
        }
      }
      yield;
    }

    // ---- hand it all over
    const root = new THREE.Group();
    root.name = 'esya';
    root.matrixAutoUpdate = false;
    root.items = items;
    root.cars = [];
    root.x0 = x0; root.z0 = z0;
    const geo = M.build();
    if (geo) {
      const mesh = new THREE.Mesh(geo, this.street);
      mesh.name = 'esya';
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      for (const it of items) it.mesh = mesh;
    }
    yield;

    const m = new THREE.Matrix4();
    const E = new THREE.Euler(0, 0, 0, 'YXZ');
    const Q = new THREE.Quaternion();
    const P = new THREE.Vector3();
    const S = new THREE.Vector3();
    const col = new THREE.Color();
    const inst = (g, mat, n, name) => {
      const mesh = new THREE.InstancedMesh(g, mat, n);
      mesh.name = name;
      mesh.matrixAutoUpdate = false;
      root.add(mesh);
      return mesh;
    };

    if (lamps.length) {
      const mesh = inst(this.lampGeo, this.street, lamps.length, 'lambalar');
      mesh.castShadow = true;
      const pools = QUALITY.lampPools ? inst(this.poolGeo, this.poolMaterial, lamps.length, 'isik') : null;
      if (pools) { pools.renderOrder = 1; pools.visible = this.night.value > 0.02; root.pools = pools; }
      lamps.forEach((l, i) => {
        E.set(0, l.yaw, 0);
        mesh.setMatrixAt(i, m.compose(P.set(l.x, l.y - 0.05, l.z), Q.setFromEuler(E), S.setScalar(l.k)));
        const ref = [{ mesh, index: i }];
        if (pools) {
          const f = 1.9 * l.k;
          // laid along the slope of the street
          E.set(-Math.atan(l.dy), Math.atan2(l.dx, l.dz), 0);
          pools.setMatrixAt(i, m.compose(P.set(l.x + Math.sin(l.yaw) * f, l.py + 0.05, l.z + Math.cos(l.yaw) * f), Q.setFromEuler(E), S.set(6.5 * l.k, 1, 8.5 * l.k)));
          ref.push({ mesh: pools, index: i });
        }
        items.push({ kind: 'lamba', x: l.x, y: l.y, z: l.z, height: 8 * l.k, colour: STEEL, headColour: DARK, instances: ref, box: this.colliders.add(l.x, l.z, 0.16, 0.16) });
      });
      mesh.computeBoundingSphere();
      pools?.computeBoundingSphere();
    }

    cars.forEach((a, k) => {
      if (!a.length) return;
      const mesh = inst(this.shells[k].geo, this.carPaint, a.length, 'park');
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const spec = CAR_BY_ID[this.shells[k].id];
      a.forEach((c, i) => {
        // up on the kerb with the right-hand wheels, and along the hill
        E.set(-Math.atan(c.dy), c.yaw, c.lean);
        mesh.setMatrixAt(i, m.compose(P.set(c.x, c.y, c.z), Q.setFromEuler(E), S.setScalar(1)));
        mesh.setColorAt(i, col.setHex(c.colour));
        const it = {
          kind: 'park', x: c.x, y: c.y, z: c.z, height: 1.5, yaw: c.yaw, colour: c.colour,
          instances: [{ mesh, index: i }], box: this.colliders.add(c.x, c.z, spec.width * 0.5, spec.length * 0.5, c.yaw)
        };
        items.push(it);
        root.cars.push({ it, type: this.shells[k].id, mesh, index: i, matrix: mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16), pitch: E.x, roll: c.lean, shown: true });
      });
      mesh.computeBoundingSphere();
    });
    yield;

    if (lenses.length) {
      const mesh = inst(this.lensGeo, this.lensMaterial, lenses.length, 'isiklar');
      col.setHex(0x0c0c0c);
      lenses.forEach((l, i) => {
        E.set(0, l.yaw, 0);
        mesh.setMatrixAt(i, m.compose(P.set(l.x, l.y, l.z), Q.setFromEuler(E), S.setScalar(1)));
        mesh.setColorAt(i, col);
        (l.item.instances ||= []).push({ mesh, index: i });
      });
      mesh.computeBoundingSphere();
      root.lenses = lenses;
      root.lensMesh = mesh;
    }

    if (wires.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
      const line = new THREE.LineSegments(g, this.wireMaterial);
      line.matrixAutoUpdate = false;
      root.add(line);
    }

    for (const it of items) this.breakables.add(it);
    this.group.add(root);
    return root;
  }

  _drop(root) {
    root.removeFromParent();
    for (const it of root.items) {
      this.breakables.remove(it);
      this.colliders.remove(it.box);
    }
    for (const m of root.children) {
      if (m.isInstancedMesh) m.dispose(); else m.geometry.dispose();
    }
  }

  // --------------------------------------------------------------- pieces

  _shelter(items, x, y, z, yaw) {
    const s = Math.sin(yaw); const c = Math.cos(yaw);
    const o = {
      kind: 'durak', x, y, z, height: 2.5, yaw, colour: 0x39404a,
      pieces: [
        { y: y + 2.4, hx: 2, hy: 0.06, hz: 0.7, mass: 90, colour: 0x39404a, spread: 0.4 },
        { y: y + 1.3, dz: -0.6, hx: 1.9, hy: 0.9, hz: 0.04, mass: 60, colour: 0x86a7b4, spread: 0.8, shape: 'glass' },
        { y: y + 1.2, dx: 1.9, hx: 0.05, hy: 1.1, hz: 0.4, mass: 40, colour: 0xd8a02c, spread: 1 },
        { y: y + 0.5, dz: -0.3, hx: 1.3, hy: 0.05, hz: 0.2, mass: 30, colour: 0x8a6a42, spread: 0.7 }
      ]
    };
    this._thing(items, o, 2, 0.75, yaw, () => {
      const box = (...a) => M.box(x, z, yaw, ...a, 0);
      M.colour(0x39404a);
      box(-2, 2, y + 2.4, y + 2.5, -0.8, 0.75, 'fblrtu');
      for (const px of [-1.9, 1.84]) for (const pz of [-0.72, 0.55]) box(px, px + 0.07, y, y + 2.4, pz, pz + 0.07, 'fblr');
      M.colour(0x9cb8c2);
      box(-1.84, 1.84, y + 0.35, y + 2.15, -0.7, -0.67, 'fbt');
      M.colour(0x8a6a42);
      box(-1.3, 1.3, y + 0.45, y + 0.52, -0.55, -0.15, 'fblrtu');
      // the poster at the end lights up at dusk
      M.colour(0x2b3036);
      box(1.72, 1.9, y + 0.3, y + 2.2, -0.62, 0.52, 'fbt');
      glowing(() => { M.colour([0xd8a02c, 0x2f8f8a, 0xb8483a][(Math.abs(x * 7 + z) | 0) % 3]); box(1.7, 1.92, y + 0.42, y + 2.08, -0.54, 0.44, 'lr'); });
      // the flag of the stop
      M.colour(STEEL).column(x - 2.4 * c + 0.5 * s, y, z + 2.4 * s + 0.5 * c, 0.05, 0.05, 2.7, 5);
    });
  }

  _signal(items, lenses, x, y, z, dx, dz, arm, light, group) {
    const H = 5.3;
    // local +Z faces the oncoming driver
    const yaw = Math.atan2(-dx, -dz);
    const lx = dz; const lz = -dx;            // towards the middle of the road
    const o = { kind: 'lamba', x, y, z, height: H, colour: 0x3c4148, headColour: DARK };
    const heads = [[x + lx * arm, y + H - 0.62, z + lz * arm, 1], [x, y + 2.6, z, 0.85]];
    this._thing(items, o, 0.16, 0.16, 0, () => {
      M.colour(0x3c4148).column(x, y, z, 0.13, 0.09, H, 6);
      const a = Math.atan2(-lz, lx);
      M.box(x, z, a, 0, arm + 0.2, y + H - 0.12, y + H, -0.05, 0.05, 'fblrtu', 0);
      for (const h of heads) {
        M.colour(DARK);
        M.box(h[0], h[2], yaw, -0.21, 0.21, h[1] - 0.6, h[1] + 0.6, 0.08, 0.3, 'fblrtu', 0);
        M.colour(0x14171a);
        M.box(h[0], h[2], yaw, -0.32, 0.32, h[1] - 0.72, h[1] + 0.72, 0.05, 0.08, 'fblrtu', 0);
      }
    });
    for (const h of heads) {
      for (let k = 0; k < 3; k++) {
        lenses.push({
          x: h[0] + Math.sin(yaw) * 0.31, y: h[1] + 0.38 - k * 0.38, z: h[2] + Math.cos(yaw) * 0.31,
          yaw, light, group, k, item: o
        });
      }
    }
  }

  _skip(items, x, y, z, yaw, colour) {
    this._thing(items, {
      kind: 'cop', x, y, z, height: 1.2, yaw, colour,
      pieces: [{ y: y + 0.65, hx: 0.85, hy: 0.5, hz: 0.5, mass: 130, colour, spread: 0.2 }, { y: y + 1.3, hx: 0.85, hy: 0.04, hz: 0.5, mass: 14, colour: DARK, spread: 0.8 }]
    }, 0.85, 0.5, yaw, () => {
      M.colour(colour).box(x, z, yaw, -0.85, 0.85, y + 0.18, y + 1.12, -0.5, 0.5, 'fblru', 0);
      M.colour(colour, 0.72).box(x, z, yaw, -0.9, 0.9, y + 1.0, y + 1.1, -0.55, 0.55, 'fblrtu', 0);
      M.colour(DARK).box(x, z, yaw, -0.8, 0.8, y + 1.1, y + 1.28, -0.46, 0.46, 'fblrt', 0);
      for (const wx of [-0.7, 0.6]) M.box(x, z, yaw, wx, wx + 0.1, y, y + 0.2, -0.42, 0.42, 'fblr', 0);
    });
  }

  _bin(items, x, y, z) {
    this._thing(items, {
      kind: 'cop', x, y, z, height: 1, colour: 0x2f6f78,
      pieces: [{ y: y + 0.6, hx: 0.24, hy: 0.4, hz: 0.24, mass: 18, colour: 0x2f6f78, spread: 0.8, restitution: 0.3 }]
    }, 0.24, 0.24, 0, () => {
      M.colour(0x2f6f78).column(x, y + 0.2, z, 0.21, 0.26, 0.75, 8, true);
      M.colour(DARK).column(x, y, z, 0.05, 0.05, 0.25, 4);
    });
  }

  _bench(items, x, y, z, yaw) {
    this._thing(items, {
      kind: 'cop', x, y, z, height: 0.9, yaw, colour: 0x8a6a42,
      pieces: [{ y: y + 0.5, hx: 0.9, hy: 0.05, hz: 0.24, mass: 26, colour: 0x8a6a42, spread: 0.6 }, { y: y + 0.8, hx: 0.9, hy: 0.2, hz: 0.04, mass: 16, colour: 0x8a6a42, spread: 0.9 }]
    }, 0.9, 0.3, yaw, () => {
      M.colour(0x9a7748);
      for (const k of [-0.2, -0.03, 0.14]) M.box(x, z, yaw, -0.9, 0.9, y + 0.43, y + 0.48, k, k + 0.13, 'fblrtu', 0);
      for (const k of [0.62, 0.8]) M.box(x, z, yaw, -0.9, 0.9, y + k, y + k + 0.13, -0.27, -0.23, 'fblrtu', 0);
      M.colour(DARK);
      for (const k of [-0.75, 0.68]) M.box(x, z, yaw, k, k + 0.07, y, y + 0.9, -0.27, 0.24, 'fblr', 0);
    });
  }

  // ---------------------------------------------------------------- frames

  /** Turns every signal in sight to match the junction it belongs to. */
  update() {
    for (const root of this.group.children) {
      if (!root.lenses) continue;
      let dirty = false;
      for (let i = 0; i < root.lenses.length; i++) {
        const l = root.lenses[i];
        const st = l.light.state[l.group];
        if (l.was === st) continue;
        l.was = st;
        const on = (l.k === 0 && st === 'red') || (l.k === 1 && st === 'yellow') || (l.k === 2 && st === 'green');
        root.lensMesh.setColorAt(i, on ? LENS[l.k] : UNLIT[l.k]);
        dirty = true;
      }
      if (dirty) root.lensMesh.instanceColor.needsUpdate = true;
    }
  }

  setNight(v) {
    this.night.value = v;
    this.poolMaterial.opacity = v * 0.5;
    const on = v > 0.02;
    if (on === this._on) return;
    this._on = on;
    for (const root of this.group.children) if (root.pools) root.pools.visible = on;
  }

  /**
   * The parked cars close enough to be looked at. Their shells are put away
   * and the caller draws the full model in their place.
   */
  closeCars(x, z, reach, max, out = []) {
    out.length = 0;
    for (const root of this.group.children) {
      const gx = Math.max(root.x0 - x, 0, x - root.x0 - SIZE);
      const gz = Math.max(root.z0 - z, 0, z - root.z0 - SIZE);
      const by = Math.hypot(gx, gz) < reach + 20;
      if (!by && !root.opened) continue;
      root.opened = by;
      for (const c of root.cars) {
        const near = !c.it.gone && out.length < max && Math.hypot(c.it.x - x, c.it.z - z) < reach;
        if (near) out.push(c);
        if (c.it.gone || c.shown === !near) continue;
        c.shown = !near;
        const a = c.mesh.instanceMatrix.array;
        if (near) a.fill(0, c.index * 16, c.index * 16 + 16); else a.set(c.matrix, c.index * 16);
        c.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    return out;
  }
}

const LENS = [new THREE.Color(4.2, 0.25, 0.12), new THREE.Color(4.0, 2.2, 0.15), new THREE.Color(0.2, 3.4, 0.9)];
const UNLIT = [new THREE.Color(0.07, 0.012, 0.01), new THREE.Color(0.06, 0.04, 0.008), new THREE.Color(0.008, 0.05, 0.02)];

const _q = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
/** Climb of a street, metres per metre, at a point along it. */
function slopeAt(net, e, s, y) {
  const s2 = Math.min(e.length, s + 4);
  net.pointAlong(e, s2, true, _q);
  return s2 - s > 1 ? (_q.y - y) / (s2 - s) : 0;
}

/** Everything `draw` writes shines after dark. */
function glowing(draw) {
  const from = M.v;
  draw();
  for (let i = from; i < M.v; i++) M.uv[i * 2] = 2;
}

function wire(out, ax, ay, az, bx, by, bz, sag) {
  const N = 5;
  for (let i = 0; i < N; i++) {
    for (const t of [i / N, (i + 1) / N]) {
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t - Math.sin(t * Math.PI) * sag, az + (bz - az) * t);
    }
  }
}

/** Plain vertex-coloured stuff whose marked parts (u = 2) light up at night. */
function glowMaterial(night, o) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  mat.defines = { ...mat.defines, USE_UV: '' };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = night;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * step(1.5, vUv.x) * uNight * 3.0;');
  };
  mat.customProgramCacheKey = () => 'glow';
  return mat;
}

/** An eight-metre lamp: pole, arm over the road (+Z), and the head. */
function lampGeometry() {
  M.reset();
  M.colour(STEEL).column(0, 0, 0, 0.12, 0.07, 7.8, 6);
  M.colour(0x474d54).column(0, 0, 0, 0.17, 0.15, 0.7, 6);
  M.colour(STEEL);
  M.quad(-0.04, 7.7, 0, 0.04, 7.7, 0, 0.04, 8.05, 1.7, -0.04, 8.05, 1.7, 0, 0, 0, 0);
  M.quad(0.04, 7.6, 0, -0.04, 7.6, 0, -0.04, 7.97, 1.7, 0.04, 7.97, 1.7, 0, 0, 0, 0);
  M.quad(0.04, 7.6, 0, 0.04, 7.97, 1.7, 0.04, 8.05, 1.7, 0.04, 7.7, 0, 0, 0, 0, 0);
  M.quad(-0.04, 7.97, 1.7, -0.04, 7.6, 0, -0.04, 7.7, 0, -0.04, 8.05, 1.7, 0, 0, 0, 0);
  M.colour(0x30353a).box(0, 0, 0, -0.16, 0.16, 7.98, 8.12, 1.55, 2.3, 'fblrt', 0);
  glowing(() => { M.colour(0xffd9a0).box(0, 0, 0, -0.14, 0.14, 7.97, 8.0, 1.6, 2.26, 'u', 0); });
  return M.build();
}

/**
 * A parked car in eighty-odd triangles: a real side profile, sides that lean
 * in over the glass, dark arches and lamps. White, to be tinted per car.
 */
function carShell(spec) {
  M.reset();
  // the same sheet the full model is pressed from, so nothing jumps as you
  // drive up to it
  const S = styleFor(spec);
  const C = S.cab;
  const W = spec.width / 2;
  const r = spec.wheelRadius;
  const low = S.sill;
  const Z = (f) => S.noseZ - f * S.len;
  const deck = (f) => { const d = S.deck; let i = 1; while (i < d.length - 1 && d[i][0] < f) i++; const [p, q] = [d[i - 1], d[i]]; return p[1] + (q[1] - p[1]) * Math.min(1, Math.max(0, (f - p[0]) / (q[0] - p[0]))); };
  const L = Z(0); const B = Z(1);
  const top = 1 - C.tum * 0.55;
  const bonnet = deck(0.03); const belt = deck(0.96);
  // side profile from the front bumper over the roof to the back, [z, y, half width]
  const P = [
    [L, low + 0.05, W * 0.86], [L, bonnet - 0.12, W * 0.88], [Z(0.05), deck(0.05), W * 0.92], [Z(C.cowl), deck(C.cowl) + 0.02, W * 0.94],
    [Z(C.head), C.yh, W * top], [Z(C.tail), C.yt, W * top], [Z(C.foot), deck(C.foot) + 0.02, W * 0.92],
    [Z(0.985), belt, W * 0.93], [B, belt - 0.2, W * 0.9], [B, low + 0.08, W * 0.86]
  ];
  const glass = new Set([3, 5]);
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i]; const b = P[i + 1];
    M.colour(glass.has(i) ? 0x1d262e : 0xffffff, glass.has(i) ? 1 : 1);
    M.quad(-a[2], a[1], a[0], a[2], a[1], a[0], b[2], b[1], b[0], -b[2], b[1], b[0], 0, 0, 0, 0);
  }
  // flanks: from the sill to the waist, and the side glass above it
  const waist = (z) => deck((S.noseZ - z) / S.len) - 0.03;
  const sides = [B, Z(0.96), Z(C.foot), Z(C.cowl), Z(0.05), L].filter((z, i, a) => i === 0 || z > a[i - 1] + 0.01);
  for (const s of [1, -1]) {
    for (let i = 0; i < sides.length - 1; i++) {
      const z0 = sides[i]; const z1 = sides[i + 1];
      if (z1 - z0 < 0.02) continue;
      const w0 = i === 0 ? W * 0.9 : W; const w1 = i === sides.length - 2 ? W * 0.9 : W;
      M.colour(0xffffff);
      const q = [[s * w0, low, z0], [s * w1, low, z1], [s * w1 * 0.985, waist(z1), z1], [s * w0 * 0.985, waist(z0), z0]];
      if (s > 0) q.reverse();
      M.quad(...q[0], ...q[1], ...q[2], ...q[3], 0, 0, 0, 0);
    }
    const g = [[s * W * 0.985, deck(C.foot) - 0.03, Z(C.foot)], [s * W * 0.985, deck(C.cowl) - 0.03, Z(C.cowl)], [s * W * top, C.yh, Z(C.head)], [s * W * top, C.yt, Z(C.tail)]];
    if (s > 0) g.reverse();
    M.colour(0x1d262e);
    M.quad(...g[0], ...g[1], ...g[2], ...g[3], 0, 0, 0, 0);
    for (const wz of [S.axF, S.axR]) wheel(s * (W - 0.02), r, wz, r, s);
    // lamps, front and back
    M.colour(0xe9eef0);
    M.box(0, 0, 0, s > 0 ? W * 0.5 : -W * 0.86, s > 0 ? W * 0.86 : -W * 0.5, bonnet - 0.3, bonnet - 0.16, L - 0.05, L + 0.015, 'f', 0);
    M.colour(0x8a1712);
    M.box(0, 0, 0, s > 0 ? W * 0.56 : -W * 0.88, s > 0 ? W * 0.88 : -W * 0.56, belt - 0.3, belt - 0.14, B - 0.015, B + 0.05, 'b', 0);
  }
  M.colour(0x202326);
  M.box(0, 0, 0, -W * 0.8, W * 0.8, low, low + 0.2, L - 0.1, L + 0.02, 'ft', 0);
  M.box(0, 0, 0, -W * 0.8, W * 0.8, low, low + 0.2, B - 0.02, B + 0.1, 'bt', 0);
  M.colour(0xe8e8e4);
  M.box(0, 0, 0, -0.26, 0.26, low + 0.22, low + 0.33, L, L + 0.025, 'f', 0);
  M.box(0, 0, 0, -0.26, 0.26, low + 0.3, low + 0.41, B - 0.025, B, 'b', 0);
  return M.build();
}

function wheel(x, y, z, r, s) {
  const N = 9;
  const disc = (rad, off, hex) => {
    M.colour(hex);
    const c = M.vert(x + s * off, y, z, s, 0, 0, 0, 0);
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      M.vert(x + s * off, y + Math.sin(a) * rad, z + Math.cos(a) * rad, s, 0, 0, 0, 0);
    }
    for (let i = 0; i < N; i++) if (s > 0) M.tri(c, c + i + 2, c + i + 1); else M.tri(c, c + i + 1, c + i + 2);
  };
  disc(r * 1.12, 0.012, 0x0c0d0e);
  disc(r * 0.62, 0.024, 0x9a9fa5);
}
