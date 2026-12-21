import * as THREE from 'three';
import { QUALITY } from '../quality.js';
import { TileLayer } from './stream.js';

/** Fine squares carry the holes the streets are laid in; coarse ones do not. */
export const FINE = 320;
export const COARSE = 640;

/**
 * The ground round the car, in two rings.
 *
 * Next to the car: 320 m squares on a lattice of a few metres, with the
 * streets cut out of them for the real tarmac to lie in. Past that: 640 m
 * squares four times as coarse, with the streets painted on. Where a fine
 * square exists the quarter of the coarse one under it stops being drawn, and
 * under both of them the backdrop does.
 */
export class TerrainChunks {
  constructor(ground, scene, streamer) {
    this.ground = ground;
    this.group = new THREE.Group();
    this.group.name = 'terrain-detail';
    this.group.matrixAutoUpdate = false;
    scene.add(this.group);
    const mobile = QUALITY.tier === 'mobile';

    this.coarse = streamer.add(new TileLayer({
      name: 'uzak-zemin', size: COARSE, radius: QUALITY.groundFar, weight: 0.35,
      build: (x, z, s) => this._make(x, z, s, QUALITY.terrainStep * 4, mobile ? 256 : 512, false),
      dispose: (m) => this._drop(m)
    }));
    this.fine = streamer.add(new TileLayer({
      name: 'yakin-zemin', size: FINE, radius: QUALITY.groundNear, weight: 0.3,
      build: (x, z, s) => this._make(x, z, s, QUALITY.terrainStep, mobile ? 512 : 1024, true),
      dispose: (m) => this._drop(m)
    }));
    /** Told when a fine square comes or goes, so its streets can follow. */
    this.onChange = null;
  }

  *_make(x, z, size, step, px, holes) {
    const mesh = yield* this.ground.buildPatch(x, z, size, step, px, holes);
    mesh.name = holes ? 'zemin' : 'zemin-uzak';
    this.onChunk?.(mesh);
    this.group.add(mesh);
    this._dirty = true;
    return mesh;
  }

  _drop(mesh) {
    this.ground.dropPatch(mesh);
    this._dirty = true;
  }

  get built() { return this.coarse.tiles.size + this.fine.tiles.size; }

  /** Works out who draws what, whenever a square has come or gone. */
  refresh(x, z) {
    const cx = Math.floor(x / COARSE);
    const cz = Math.floor(z / COARSE);
    if (!this._dirty && cx === this._cx && cz === this._cz) return;
    this._dirty = false;
    this._cx = cx;
    this._cz = cz;
    const covered = [];
    for (const { ix, iz, tile } of this.coarse.tiles.values()) {
      covered.push([ix, iz]);
      const geo = tile.geometry;
      const { quads, rim } = geo.userData;
      const open = quads.filter((_, a) => !this.fine.get(ix * 2 + (a & 1), iz * 2 + (a >> 1)));
      tile.visible = open.length > 0;
      if (open.length === 4) {
        geo.setDrawRange(0, Infinity);
        if (Array.isArray(tile.material)) tile.material = tile.material[0];
        geo.clearGroups();
      } else {
        // one draw per quarter still showing; the rim goes with them
        geo.clearGroups();
        for (const [s, c] of open) geo.addGroup(s, c, 0);
        geo.addGroup(rim[0], rim[1], 0);
        if (!Array.isArray(tile.material)) tile.material = [tile.material];
      }
    }
    // a fine square with no coarse one behind it still hides the backdrop
    this.ground.maskBackdrop(cx, cz, COARSE, covered);
  }
}
