import * as THREE from 'three';
import { RoadNetwork } from './network.js';
import { Ground } from './ground.js';
import { TerrainChunks, FINE } from './terrainChunks.js';
import { Streamer, TileLayer } from './stream.js';
import { RoadBuilder } from './roads.js';
import { Buildings } from './buildings.js';
import { Trees } from './trees.js';
import { Props } from './props.js';
import { buildLandmarks, buildTeleferik } from './landmarks.js';
import { Signs } from './signs.js';
import { Festival } from './festival.js';
import { paintSkins, setCityNight } from './facades.js';
import { ColliderGrid } from './colliders.js';
import { QUALITY } from '../quality.js';

/** What the "view distance" setting multiplies every layer's reach by. */
const REACH = [0.5, 0.5, 0.72, 1, 1.3, 1.6];

/**
 * Keçiören, whole: the streets and the hills they run over, and the layers of
 * city that are built round wherever you are. The game tells it where that is
 * and asks it nothing else.
 */
export class City {
  constructor(scene) {
    this.scene = scene;
    this.streamer = new Streamer();
    this.colliders = new ColliderGrid();
    this._reach = 1;
  }

  /**
   * Everything that is not streamed, in steps the loading bar can follow.
   * @param {function(number, string):Promise} step fraction done and a line
   *   to show, awaited so the page can draw it
   * @param {import('./breakables.js').Breakables} breakables
   */
  async build(step, makeBreakables) {
    await step(0, 'Sokaklar çiziliyor…');
    this.network = new RoadNetwork().build();
    this.ground = new Ground(this.network);

    await step(0.2, 'Tepeler yükseliyor…');
    this.backdrop = this.ground.buildBackdrop();
    this.scene.add(this.backdrop);
    this.terrain = new TerrainChunks(this.ground, this.scene, this.streamer);

    this.roads = new RoadBuilder(this.network);
    this.roadGroup = new THREE.Group();
    this.roadGroup.name = 'roads';
    this.roadGroup.matrixAutoUpdate = false;
    this.scene.add(this.roadGroup);
    const { roads, roadGroup } = this;
    this.streamer.add(new TileLayer({
      name: 'yol', size: FINE, radius: QUALITY.groundNear, weight: 0.25,
      * build(x, z, s) { const t = yield* roads.build(x, z, s); roadGroup.add(t); return t; },
      dispose: (t) => roads.dispose(t)
    }));

    await step(0.4, 'Estergon Kalesi kuruluyor…');
    this.landmarks = buildLandmarks(this.network, this.ground, this.colliders);
    this.scene.add(this.landmarks.group);
    this.teleferik = buildTeleferik(this.ground, this.colliders);
    this.scene.add(this.teleferik.group);

    for (const done of paintSkins()) await step(0.45 + done * 0.5, 'Apartmanlar boyanıyor…');

    this.breakables = makeBreakables(this.ground);
    this.buildings = new Buildings(this.network, this.ground, this.colliders, this.breakables, this.streamer);
    this.scene.add(this.buildings.group, this.buildings.photos.group);
    this.trees = new Trees(this.network, this.ground, this.colliders, this.breakables, this.streamer);
    this.scene.add(this.trees.group);
    this.props = new Props(this.network, this.ground, this.colliders, this.breakables, this.streamer);
    this.scene.add(this.props.group);
    this.signs = new Signs(this.network, this.ground, this.props, this.streamer);
    this.scene.add(this.signs.group);
    this.festival = new Festival(this.network, this.ground, this.colliders);
    this.scene.add(this.festival.group);
    this._base = this.streamer.layers.map((L) => L.radius);
    await step(1, 'Mahalleler yerleşiyor…');
  }

  /** @param {number} level the view-distance setting, 1–5 */
  setViewDistance(level) {
    const k = REACH[level] ?? 1;
    if (k === this._reach) return;
    this._reach = k;
    this.streamer.layers.forEach((L, i) => {
      // the ground under the car is not up for negotiation
      L.radius = Math.max(this._base[i] * k, Math.min(this._base[i], 220));
    });
    this.streamer.invalidate();
  }

  /** How far out there is still something to look at. */
  get reach() { return QUALITY.buildFar * this._reach; }

  /** Builds the surroundings of a point before anyone is put there. */
  async preload(x, z, breathe) {
    await this.streamer.preload(x, z, breathe);
    this._settle(x, z);
  }

  /** Is the street here ready to be driven on? */
  ready(x, z) {
    return this.streamer.layers.every((L) => (L.name !== 'yol' && L.name !== 'yakin-zemin' && L.name !== 'yakin-bina') || L.has(x, z));
  }

  _settle(x, z, time = 0) {
    this.terrain.refresh(x, z);
    this.buildings.refresh();
    this.trees.refresh(x, z, time);
  }

  update(x, z, vx, vz, budget, time) {
    this.streamer.update(x, z, vx, vz, budget);
    this._settle(x, z, time);
    this.props.update();
    this.buildings.photos.update(x, z);
  }

  setNight(v) {
    if (Math.abs(v - (this._night ?? -1)) < 0.004) return;
    this._night = v;
    setCityNight(v);
    this.props.setNight(v);
    this.landmarks.setNight(v);
    this.signs.setNight(v);
    this.festival.setNight(v);
  }
}
