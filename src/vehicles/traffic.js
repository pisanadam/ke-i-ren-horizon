import * as THREE from 'three';
import { buildCarParts, CAR_MATERIALS } from './carModel.js';
import { CAR_BY_ID, TRAFFIC_MIX, TRAFFIC_COLOURS } from './catalog.js';
import { makeRng, clamp, damp, randRange } from '../util/math.js';
import { QUALITY } from '../quality.js';
import { StruckCars } from './struck.js';

const MAX_AGENTS = QUALITY.trafficAgents;

const SPAWN_MIN = 65;
/**
 * Past this the glass, the lamps and the wheels come off a traffic car.
 * Measured: wheels alone were 47% of one, and there are ninety of them.
 */
const DETAIL_DIST = 95;
/** And past this only the shape and the colour of one are left. */
const BODY_DIST = 210;
/** Parked cars this near are drawn as whole cars rather than shells. */
const PARKED_REACH = QUALITY.tier === 'mobile' ? 22 : 46;
const MAX_PARKED = QUALITY.tier === 'mobile' ? 8 : 26;
const _parkedColour = new THREE.Color();
const LIT = new THREE.Color(1, 1, 1);
const UNLIT = new THREE.Color(0.1, 0.1, 0.1);
const SPAWN_MAX = QUALITY.trafficSpawnMax;
const DESPAWN = QUALITY.trafficSpawnMax + 100;

/**
 * Background traffic. Agents are kinematic: they ride the road graph, keep to
 * the right, queue behind each other and obey the signals. One that is hit
 * leaves its rails and becomes a real car (`struck.js`) until it has stopped
 * rolling and, if it still can, driven off.
 */
export class Traffic {
  constructor(world, scene) {
    this.world = world;
    this.scene = scene;
    this.rng = makeRng(31415926);
    this.agents = [];
    this.density = 1;
    this.types = [];
    this.time = 0;

    this._buildMeshes();
    for (let i = 0; i < MAX_AGENTS; i++) {
      this.agents.push({
        active: false, type: 0, colour: new THREE.Color(0xffffff),
        edge: null, forward: true, s: 0, lane: 0, laneOffset: 0,
        speed: 0, desired: 12, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0,
        nudgeX: 0, nudgeZ: 0, twist: 0, dodge: 0, stuck: 0, wheelSpin: 0,
        /** The real car it has become, once something has driven into it. */
        struck: null
      });
    }
    /** Every car that has been hit, parked or moving. */
    this.struck = new StruckCars(scene, world, this);
  }

  _buildMeshes() {
    const dummyGroup = new THREE.Group();
    dummyGroup.name = 'traffic';
    this.group = dummyGroup;

    this.glowMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true, toneMapped: false, color: 0x4a4a4a
    });

    for (const entry of TRAFFIC_MIX) {
      const spec = CAR_BY_ID[entry.id];
      if (!spec) continue;
      const parts = buildCarParts(spec, 'low');
      // instanced traffic uses the single merged glow mesh; the player-only
      // split-out light geometries would just leak
      parts.signGlow?.dispose();
      parts.headLight?.dispose();
      parts.tailLight?.dispose();

      const paintMat = CAR_MATERIALS.paint();
      const detailMat = CAR_MATERIALS.detail();
      // nobody looks into these, and dark panes hide that there is nothing inside
      const glassMat = CAR_MATERIALS.glass();
      glassMat.transparent = false;
      glassMat.opacity = 1;

      /**
       * Two sets of the same body, near and far.
       *
       * An InstancedMesh casts a shadow or it does not; there is no deciding
       * per instance. Splitting the buffer in two is what lets the cars beside
       * you throw a shadow while the ninety on the far side of the district
       * stay out of the shadow map altogether — measured at 127k triangles a
       * frame of shadow nobody could resolve.
       */
      const paint = new THREE.InstancedMesh(parts.paint, paintMat, MAX_AGENTS + MAX_PARKED);
      const paintFar = new THREE.InstancedMesh(parts.paint, paintMat, MAX_AGENTS);
      const detail = parts.detail ? new THREE.InstancedMesh(parts.detail, detailMat, MAX_AGENTS + MAX_PARKED) : null;
      const detailFar = parts.detail ? new THREE.InstancedMesh(parts.detail, detailMat, MAX_AGENTS) : null;
      const glass = parts.glass ? new THREE.InstancedMesh(parts.glass, glassMat, MAX_AGENTS + MAX_PARKED) : null;
      const glow = parts.glow ? new THREE.InstancedMesh(parts.glow, this.glowMaterial, MAX_AGENTS + MAX_PARKED) : null;
      const wheels = new THREE.InstancedMesh(parts.wheel, detailMat, (MAX_AGENTS + MAX_PARKED + 16) * 4);

      for (const m of [paint, detail, glass, glow, wheels]) {
        if (!m) continue;
        m.castShadow = true;
        m.count = 0;
        m.frustumCulled = false;
        dummyGroup.add(m);
      }
      for (const m of [paintFar, detailFar]) {
        if (!m) continue;
        m.castShadow = false;
        m.receiveShadow = true;
        m.count = 0;
        m.frustumCulled = false;
        dummyGroup.add(m);
      }

      this.types.push({
        spec, entry, parts, paint, paintFar, detail, detailFar, glass, glow, wheels,
        cursor: 0, farCursor: 0, midCount: 0, wheelCursor: 0
      });
    }

    this.byId = Object.fromEntries(this.types.map((t) => [t.spec.id, t]));
    this._parked = [];

    // weighted picker
    this._weights = [];
    let total = 0;
    this.types.forEach((t, i) => {
      total += t.entry.weight;
      this._weights.push({ i, upTo: total });
    });
    this._weightTotal = total;

    this._dummy = new THREE.Object3D();
    this._probe = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
  }

  _pickType() {
    const r = this.rng() * this._weightTotal;
    for (const w of this._weights) if (r <= w.upTo) return w.i;
    return 0;
  }

  /** Offsets are to the right of the way the car is heading. */
  _laneFor(edge) {
    if (edge.oneway) {
      // the whole width is ours: lanes from the right-hand kerb across
      const n = Math.max(1, Math.round(edge.width / 3.6));
      const idx = Math.min(n - 1, Math.floor(this.rng() * n));
      return { lane: idx, offset: edge.width * 0.5 - (edge.width / n) * (idx + 0.5) };
    }
    const perSide = edge.width >= 13 ? 2 : 1;
    const laneW = edge.width / (2 * perSide);
    const idx = perSide > 1 ? (this.rng() > 0.55 ? 1 : 0) : 0;
    return { lane: idx, offset: laneW * (idx + 0.5) };
  }

  /**
   * Spawns onto whatever road happens to be nearest a random point in a ring
   * around the player, which keeps traffic dense wherever you actually are.
   */
  _spawn(agent, playerPos) {
    const net = this.world.network;
    for (let attempt = 0; attempt < 14; attempt++) {
      const ang = this.rng() * Math.PI * 2;
      const dist = SPAWN_MIN + Math.sqrt(this.rng()) * (SPAWN_MAX - SPAWN_MIN);
      const px = playerPos.x + Math.cos(ang) * dist;
      const pz = playerPos.z + Math.sin(ang) * dist;

      const near = net.nearestRoad(px, pz);
      if (!near || near.dist > 30) continue;
      const edge = net.edges[near.edge];
      if (!edge || edge.length < 26 || edge.tunnel) continue;
      // most of the traffic is on the big streets
      if (edge.minor && this.rng() < 0.45) continue;

      let s = clamp(near.s, 4, edge.length - 4);
      const forward = edge.oneway || this.rng() > 0.5;
      if (!forward) s = edge.length - s;
      net.pointAlong(edge, s, forward, this._probe);

      const d = Math.hypot(this._probe.x - playerPos.x, this._probe.z - playerPos.z);
      if (d < SPAWN_MIN * 0.8) continue;

      // don't drop a car on top of another
      let clash = false;
      for (const other of this.agents) {
        if (!other.active) continue;
        if (Math.hypot(other.x - this._probe.x, other.z - this._probe.z) < 13) { clash = true; break; }
      }
      if (clash) continue;

      const lane = this._laneFor(edge);
      agent.active = true;
      agent.type = this._pickType();
      agent.colour.setHex(TRAFFIC_COLOURS[Math.floor(this.rng() * TRAFFIC_COLOURS.length)]);
      agent.edge = edge;
      agent.forward = forward;
      agent.s = s;
      agent.lane = lane.lane;
      agent.laneOffset = lane.offset;
      agent.desired = edge.speed * randRange(this.rng, 0.82, 1.12);
      agent.speed = agent.desired * 0.7;
      agent.nudgeX = agent.nudgeZ = agent.twist = 0;
      agent.dodge = agent.stuck = 0;
      agent.y = this._probe.y;
      this._place(agent);
      return true;
    }
    return false;
  }

  _place(agent) {
    const p = this.world.network.pointAlong(agent.edge, agent.s, agent.forward, this._probe);
    // right of travel = heading x up, so cars keep to the right like in Turkey
    const rx = -p.dz;
    const rz = p.dx;
    const off = agent.laneOffset + agent.dodge;
    agent.x = p.x + rx * off + agent.nudgeX;
    agent.z = p.z + rz * off + agent.nudgeZ;
    agent.yaw = Math.atan2(p.dx, p.dz) + agent.twist;
    const spec = this.types[agent.type].spec;
    const fwdX = Math.sin(agent.yaw);
    const fwdZ = Math.cos(agent.yaw);
    const rightX = -Math.cos(agent.yaw);
    const rightZ = Math.sin(agent.yaw);
    const wb = spec.wheelBase * 0.5;
    const tr = spec.width * 0.41;
    const h = (f, r) => this.world.ground.heightAt(
      agent.x + fwdX * wb * f + rightX * tr * r,
      agent.z + fwdZ * wb * f + rightZ * tr * r,
      p.y + 0.4
    );
    const fl = h(1, -1); const fr = h(1, 1);
    const rl = h(-1, -1); const rr = h(-1, 1);
    agent.y = (fl + fr + rl + rr) * 0.25;
    agent.pitch = -Math.atan2((fl + fr - rl - rr) * 0.5, wb * 2);
    agent.roll = -Math.atan2((fr + rr - fl - rl) * 0.5, tr * 2);
  }

  /** Choose the next leg at a junction, preferring to carry straight on. */
  _advanceEdge(agent) {
    const net = this.world.network;
    const nodeId = agent.forward ? agent.edge.b : agent.edge.a;
    const node = net.nodes[nodeId];
    if (!node) { agent.active = false; return; }

    const headX = Math.sin(agent.yaw);
    const headZ = Math.cos(agent.yaw);
    const options = [];

    for (const id of node.edges) {
      if (id === agent.edge.id && node.edges.length > 1) continue;
      const e = net.edges[id];
      const forward = e.a === nodeId;
      if (e.oneway && !forward) continue;
      const p = forward ? e.path[0] : e.path[e.path.length - 1];
      const q = forward ? e.path[1] : e.path[e.path.length - 2];
      let dx = q.x - p.x;
      let dz = q.z - p.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const dot = dx * headX + dz * headZ;
      if (dot < -0.72) continue;              // no U-turns
      const weight = Math.pow(clamp(dot + 1.05, 0.05, 2), 3.2);
      options.push({ e, forward, weight });
    }

    if (!options.length) {
      // a one-way street that ends where the map does
      if (agent.edge.oneway) { this._retire(agent); return; }
      // dead end: turn around
      agent.forward = !agent.forward;
      agent.s = 0;
      return;
    }

    let total = 0;
    for (const o of options) total += o.weight;
    let r = this.rng() * total;
    let chosen = options[options.length - 1];
    for (const o of options) {
      r -= o.weight;
      if (r <= 0) { chosen = o; break; }
    }

    agent.edge = chosen.e;
    agent.forward = chosen.forward;
    agent.s = 0;
    const lane = this._laneFor(chosen.e);
    agent.lane = lane.lane;
    agent.laneOffset = lane.offset;
    agent.desired = chosen.e.speed * randRange(this.rng, 0.82, 1.12);
  }

  /** 0 empties the roads, 1 is the normal amount. */
  setDensity(d) { this.density = Math.max(0, Math.min(1.5, d)); }

  /** Closes the streets for a race: nobody but the field is out there. */
  setClosed(on) {
    this.closed = on;
    if (!on) return;
    for (const a of this.agents) if (a.active) this._retire(a);
    // and the marshals have cleared away what was lying in it
    this.struck.clear();
  }

  update(dt, playerVehicle) {
    this.time += dt;
    const net = this.world.network;
    const player = playerVehicle.position;

    // ---- spawn / despawn -------------------------------------------------
    for (const a of this.agents) {
      if (!a.active) continue;
      if (Math.hypot(a.x - player.x, a.z - player.z) > DESPAWN) this._retire(a);
    }
    // the settings screen can thin the traffic out, or empty the roads
    const wanted = this.closed ? 0 : Math.round(this.agents.length * this.density);
    let live = 0;
    for (const a of this.agents) if (a.active) live++;
    if (live > wanted) {
      let over = live - wanted;
      for (const a of this.agents) {
        if (over <= 0) break;
        if (!a.active) continue;
        if (Math.hypot(a.x - player.x, a.z - player.z) < 120) continue;
        if (a.struck) continue;            // nobody tows a wreck in front of you
        a.active = false;
        over--;
        live--;
      }
    }
    let budget = 7;
    for (const a of this.agents) {
      if (a.active || budget <= 0 || live >= wanted) continue;
      if (this._spawn(a, player)) { budget--; live++; }
    }

    // ---- drive -----------------------------------------------------------
    for (const a of this.agents) {
      if (!a.active) continue;

      // a car that has been hit is not driving anywhere
      if (a.struck && !a.struck.riding) continue;

      let target = a.desired;

      // slow for the corner ahead
      const remaining = a.edge.length - a.s;
      const nodeId = a.forward ? a.edge.b : a.edge.a;

      // traffic signal
      if (remaining < 42) {
        const state = net.lightFor(nodeId, a.edge.id);
        if (state === 'red' || state === 'yellow') {
          const stopLine = Math.max(0, remaining - ((a.forward ? a.edge.mouthB : a.edge.mouthA) + 6.4));
          if (stopLine < 1.2) target = 0;
          else target = Math.min(target, Math.sqrt(2 * 3.4 * stopLine));
        } else {
          target = Math.min(target, a.edge.speed * 0.95);
        }
      }
      if (remaining < 22) target = Math.min(target, a.edge.speed * 0.72);

      // queue behind whatever is in front
      const aheadX = Math.sin(a.yaw);
      const aheadZ = Math.cos(a.yaw);
      const gapNeeded = 7 + a.speed * 0.9;
      for (const b of this.agents) {
        if (b === a || !b.active) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const along = dx * aheadX + dz * aheadZ;
        if (along <= 0.5 || along > gapNeeded + 8) continue;
        const side = Math.abs(dx * aheadZ - dz * aheadX);
        if (side > 2.4) continue;
        // a wreck is something to steer round, not to queue behind
        if (b.struck && !b.struck.riding) continue;
        const t = clamp((along - 5.2) / gapNeeded, 0, 1);
        target = Math.min(target, b.speed * t + (t > 0.85 ? 1.5 : 0));
      }

      // round whatever is lying in the road, if there is room to
      let around = 0;
      for (const w of this.struck.cars) {
        if (w.riding) continue;
        const dx = w.x - a.x;
        const dz = w.z - a.z;
        const along = dx * aheadX + dz * aheadZ;
        if (along < -7 || along > gapNeeded + 12 || Math.abs(w.y - a.y) > 3) continue;
        const right = dz * aheadX - dx * aheadZ;
        const mine = right + a.dodge;               // measured from its own lane
        const clear = 1.35 + w.ext.l + (Math.abs(w.fx * aheadZ - w.fz * aheadX) > 0.5 ? 1.2 : 0);
        if (Math.abs(mine) < clear) {
          // past it on the left, on the right if that is the shorter way
          const room = a.edge.width * 0.5 - 1.1;
          const left = mine - clear;
          const rightward = mine + clear;
          const ok = (d) => Math.abs(a.laneOffset + d) < room;
          if (ok(left) && (!ok(rightward) || -left < rightward + 0.8)) around = left;
          else if (ok(rightward)) around = rightward;
        }
        if (along > 0.5 && Math.abs(right) < clear - 0.25) {
          const t = clamp((along - 5.6) / gapNeeded, 0, 1);
          target = Math.min(target, 12 * t * t);
          // creeping out from behind it
          if (around && Math.abs(a.dodge - around) > 0.3 && along > 5.2) target = Math.max(target, 1.4);
        }
      }
      a.dodge += clamp(around - a.dodge, -1, 1) * Math.min(1, dt * 0.35 * Math.max(0, Math.min(4, a.speed)));
      if (Math.abs(a.dodge) > 0.4) target = Math.min(target, 6);

      // and behind the player
      {
        const dx = player.x - a.x;
        const dz = player.z - a.z;
        const along = dx * aheadX + dz * aheadZ;
        const side = Math.abs(dx * aheadZ - dz * aheadX);
        if (along > 0.5 && along < gapNeeded + 8 && side < 2.8) {
          const t = clamp((along - 5.5) / gapNeeded, 0, 1);
          target = Math.min(target, playerVehicle.forwardSpeed * t + 1.0);
        }
      }

      target = Math.max(0, target);
      const accel = target > a.speed ? 3.0 : 7.0;
      a.speed = damp(a.speed, target, accel * 0.55, dt);
      if (a.speed < 0.05) a.speed = 0;
      // stuck behind a crash with no way round: gone, once nobody is looking
      a.stuck = a.speed < 0.3 ? a.stuck + dt : 0;
      if (a.stuck > 40 && Math.hypot(a.x - player.x, a.z - player.z) > 70) { this._retire(a); continue; }

      a.s += a.speed * dt;
      a.wheelSpin += (a.speed / (0.32 * Math.PI * 2)) * dt * 6.0;

      if (a.s >= a.edge.length) {
        a.s -= a.edge.length;
        this._advanceEdge(a);
        if (!a.active) continue;
      }

      if (a.nudgeX || a.nudgeZ || a.twist) {
        // back into its lane as it picks up speed, the way it would be steered
        const k = Math.min(1.3, a.speed * 0.16);
        a.nudgeX = damp(a.nudgeX, 0, k, dt);
        a.nudgeZ = damp(a.nudgeZ, 0, k, dt);
        a.twist = damp(a.twist, 0, k * 1.3, dt);
      }
      this._place(a);
    }

    this.struck.update(dt, playerVehicle);
    this._render(player?.position ?? player);
  }

  /**
   * A car that was only knocked finds its lane again and drives on from where
   * it was left. Says no when that is nowhere near a lane.
   */
  rejoin(a, s) {
    const net = this.world.network;
    const p = this._probe;
    let best = -1;
    let bd = 25;
    for (let d = -24; d <= 24; d += 1) {
      const at = a.s + d;
      if (at < 1 || at > a.edge.length - 1) continue;
      net.pointAlong(a.edge, at, a.forward, p);
      const q = (p.x - s.x) ** 2 + (p.z - s.z) ** 2;
      if (q < bd) { bd = q; best = at; }
    }
    if (best < 0 || this.closed) return false;
    net.pointAlong(a.edge, best, a.forward, p);
    const yaw = Math.atan2(p.dx, p.dz);
    const twist = Math.atan2(Math.sin(s.yaw - yaw), Math.cos(s.yaw - yaw));
    if (Math.abs(twist) > 1.1) return false;
    a.s = best;
    a.dodge = a.stuck = 0;
    a.twist = twist;
    a.nudgeX = s.x - (p.x - p.dz * a.laneOffset);
    a.nudgeZ = s.z - (p.z + p.dx * a.laneOffset);
    a.speed = 0;
    this._place(a);
    return true;
  }

  /**
   * Lays out the instances for this frame.
   *
   * The instances of one car model live in one buffer, and an InstancedMesh is
   * either drawn whole or not at all — there is no per-instance culling to
   * lean on. What there is is the order they are written in: near cars first,
   * far cars after. Then the parts nobody can make out at range simply stop
   * counting partway down the buffer, and a car on the far side of the
   * junction costs a shell instead of a shell, glass, lamps and four wheels.
   */
  _render(focus) {
    const dummy = this._dummy;
    const fx = focus?.x ?? 0;
    const fz = focus?.z ?? 0;
    const parked = this.props ? this.props.closeCars(fx, fz, PARKED_REACH, MAX_PARKED, this._parked) : this._parked;
    const near2 = DETAIL_DIST * DETAIL_DIST;
    const mid2 = BODY_DIST * BODY_DIST;

    for (const t of this.types) {
      t.cursor = 0;
      t.farCursor = 0;
      t.midCount = 0;
      t.wheelCursor = 0;
    }

    const pose = (a) => {
      dummy.position.set(a.x, a.y, a.z);
      dummy.rotation.set(a.pitch ?? 0, a.yaw, a.roll ?? 0, 'YXZ');
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
    };

    // ---- close enough to look at: everything, and a shadow -------------
    for (const a of this.agents) {
      if (!a.active || a.struck) continue;
      const dx = a.x - fx;
      const dz = a.z - fz;
      if (dx * dx + dz * dz > near2) continue;
      const t = this.types[a.type];
      const i = t.cursor++;
      if (i >= MAX_AGENTS) continue;
      pose(a);
      t.paint.setMatrixAt(i, dummy.matrix);
      t.paint.setColorAt(i, a.colour);
      if (t.detail) t.detail.setMatrixAt(i, dummy.matrix);
      if (t.glass) t.glass.setMatrixAt(i, dummy.matrix);
      if (t.glow) { t.glow.setMatrixAt(i, dummy.matrix); t.glow.setColorAt(i, LIT); }

      // wheels get their own transforms so they actually turn
      const carMat = dummy.matrix.clone();
      for (const w of t.parts.wheels) {
        const wi = t.wheelCursor++;
        dummy.position.set(w.x, w.y, w.z);
        dummy.rotation.set(a.wheelSpin, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        dummy.matrix.premultiply(carMat);
        t.wheels.setMatrixAt(wi, dummy.matrix);
      }
    }

    // ---- and the ones left at the kerb, which are the same cars ---------
    for (const c of parked) {
      const t = this.byId[c.type];
      if (!t) continue;
      const i = t.cursor++;
      dummy.matrix.fromArray(c.matrix);
      t.paint.setMatrixAt(i, dummy.matrix);
      t.paint.setColorAt(i, _parkedColour.setHex(c.it.colour));
      if (t.detail) t.detail.setMatrixAt(i, dummy.matrix);
      if (t.glass) t.glass.setMatrixAt(i, dummy.matrix);
      // lamps, but nobody has them on
      if (t.glow) { t.glow.setMatrixAt(i, dummy.matrix); t.glow.setColorAt(i, this._dark ? UNLIT : LIT); }
      const carMat = dummy.matrix.clone();
      for (const w of t.parts.wheels) {
        dummy.position.set(w.x, w.y, w.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        dummy.matrix.premultiply(carMat);
        t.wheels.setMatrixAt(t.wheelCursor++, dummy.matrix);
      }
    }

    // ---- the ones with dents have bodies of their own, but the same wheels
    for (const c of this.struck.cars) for (const w of c.wheels) c.type.wheels.setMatrixAt(c.type.wheelCursor++, w.matrix);

    // ---- down the street: body and trim, no shadow ---------------------
    for (const a of this.agents) {
      if (!a.active || a.struck) continue;
      const dx = a.x - fx;
      const dz = a.z - fz;
      const d2 = dx * dx + dz * dz;
      if (d2 <= near2 || d2 > mid2) continue;
      const t = this.types[a.type];
      const i = t.farCursor++;
      if (i >= MAX_AGENTS) continue;
      pose(a);
      t.paintFar.setMatrixAt(i, dummy.matrix);
      t.paintFar.setColorAt(i, a.colour);
      if (t.detailFar) t.detailFar.setMatrixAt(i, dummy.matrix);
      // behind the near ones in the same buffers: no holes for windows
      if (t.glass) t.glass.setMatrixAt(t.cursor + i, dummy.matrix);
      if (t.glow) { t.glow.setMatrixAt(t.cursor + i, dummy.matrix); t.glow.setColorAt(t.cursor + i, LIT); }
      t.midCount = t.farCursor;
    }

    // ---- and the far end of the district: a shape and a colour ---------
    for (const a of this.agents) {
      if (!a.active || a.struck) continue;
      const dx = a.x - fx;
      const dz = a.z - fz;
      if (dx * dx + dz * dz <= mid2) continue;
      const t = this.types[a.type];
      const i = t.farCursor++;
      if (i >= MAX_AGENTS) continue;
      pose(a);
      t.paintFar.setMatrixAt(i, dummy.matrix);
      t.paintFar.setColorAt(i, a.colour);
    }

    for (const t of this.types) {
      t.paint.count = t.cursor;
      t.paint.instanceMatrix.needsUpdate = true;
      if (t.paint.instanceColor) t.paint.instanceColor.needsUpdate = true;
      t.paintFar.count = t.farCursor;
      t.paintFar.instanceMatrix.needsUpdate = true;
      if (t.paintFar.instanceColor) t.paintFar.instanceColor.needsUpdate = true;
      if (t.detail) { t.detail.count = t.cursor; t.detail.instanceMatrix.needsUpdate = true; }
      if (t.detailFar) { t.detailFar.count = t.midCount; t.detailFar.instanceMatrix.needsUpdate = true; }
      for (const m of [t.glass, t.glow]) {
        if (!m) continue;
        m.count = t.cursor + t.midCount;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
      t.wheels.count = t.wheelCursor;
      t.wheels.instanceMatrix.needsUpdate = true;
    }
  }

  /** Takes an agent off the road, and its dented bodywork with it. */
  _retire(a) {
    if (a.struck) this.struck.release(a.struck);
    a.active = false;
  }

  /** Positions for the minimap. */
  forEachActive(fn) {
    for (const a of this.agents) if (a.active) fn(a);
  }

  setNight(isNight) {
    this._dark = isNight;
    this.glowMaterial.color.setScalar(isNight ? 1.0 : 0.29);
  }
}
