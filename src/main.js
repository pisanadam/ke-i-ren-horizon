import * as THREE from 'three';
import './styles.css';

import { City } from './world/city.js';
import { buildRamps } from './world/ramps.js';
import { SkyEnv } from './world/skyEnv.js';
import { Reflections, markReflective } from './world/reflections.js';
import { RigidWorld } from './world/rigid.js';
import { Breakables } from './world/breakables.js';
import { Masonry, brickMaterial, rubbleGeometry } from './world/masonry.js';
import { ApartmentDetail } from './world/apartmentDetail.js';
import { PedestrianCrowd } from './world/pedestrianCrowd.js';
import { SPAWN_POINTS, LANDMARKS, FESTIVAL } from './world/mapData.js';
import { coverAt, COVER, quarterAt } from './world/cityData.js';
import { findRoute, TURN_LABEL, TURN_ARROW } from './world/route.js';
import { Profile } from './game/profile.js';
import { Play } from './game/play.js';
import { Radio } from './radio.js';
import { AddressBook } from './ui/search.js';

import { createPlayerCar } from './vehicles/carModel.js';
import { Vehicle } from './vehicles/vehicle.js';
import { BodyDamage, settleDamage } from './vehicles/damage.js';
import { Topple, toughness } from './world/topple.js';
import { Traffic } from './vehicles/traffic.js';
import { OnFoot } from './vehicles/onFoot.js';
import { CARS } from './vehicles/catalog.js';

import { Effects } from './effects.js';
import { AudioEngine } from './audio.js';
import { Input } from './input.js';
import { CameraRig } from './cameraRig.js';
import { Hud } from './ui/hud.js';
import { MiniMap } from './ui/minimap.js';
import { MapPlan } from './ui/mapPlan.js';
import { MapView } from './ui/mapview.js';
import { Menu } from './ui/menu.js';
import { Settings } from './ui/settings.js';
import { Coop } from './net/coop.js';

// Every visitor to the published site meets in this one public world. The
// WebRTC room still elects a temporary relay player, but nobody has to type a
// code or press a multiplayer button.
const PUBLIC_WORLD_ROOM = '064010';
import { RtcTransport } from './net/rtc.js';
import { clamp, damp, lerp, makeRng } from './util/math.js';
import { installTouchGuards } from './util/touchGuards.js';
import { QUALITY, IS_TOUCH, PRESET, PRESET_LIVE } from './quality.js';
import { Post } from './post.js';

/** How fast you have to be going, in m/s, to go through a wall. */
const WALL_SPEED = 22;
/** Below going through, the speed at which a wall still loses a few bricks. */
const CHIP_SPEED = 9;
/** What is left of your speed once you have. */
const WALL_TOLL = 0.42;
/** What it costs your own bodywork, as a share of the speed you hit it at. */
const DENT_TOLL = { cop: 0.16, lamba: 0.36, durak: 0.3, agac: 0.5, bina: 0.38 };
/** How long the wreck lies there before you are given a car back. */
const WRECK_TIME = 3.6;
/** What a wreck asks of the physics: nothing, with the brakes on. */
const DEAD_INPUT = { steer: 0, throttle: 0, brake: 1, handbrake: true };

class Game {
  constructor() {
    this.state = 'loading';
    this.clockTime = 0;
    this.fps = 60;
    this._fpsAcc = 0;
    this._fpsFrames = 0;
    this._msUpdate = 0;
    this._msDraw = 0;
    this.msUpdate = 0;
    this.msDraw = 0;
    this._showcaseAngle = 0;
    this._hornWas = false;
    this.waypoint = null;
    this.clockScale = 1;
    this.shakeScale = 1;
    
    this.canWreck = true;
    this.profile = new Profile();
    /** Whoever the player is right now, for the maps. */
    this.me = { x: 0, z: 0, yaw: 0, speed: 0 };
    this._ambientAcc = 0;
    /**
     * Dynamic resolution.
     *
     * Every other optimisation makes the frame cheaper by a fixed amount and
     * then hopes it was enough; this one aims at a frame rate and holds it.
     * The scene is drawn into a smaller buffer and scaled up when the machine
     * cannot keep up, and the buffer grows back the moment it can — which is
     * the only way to promise a frame rate without knowing what it is running
     * on. Held between 60% and 100% of the chosen resolution: below that the
     * softness costs more than the frames are worth.
     */
    this.fpsTarget = 60;
    this._resAuto = 1;
    this._resHold = 0;
    this._frameAvg = 1 / 60;
    // How long the world streamer may spend building ground each frame.
    // More cores means more headroom for it without costing frame rate.
    this.streamBudget = Math.max(3, Math.min(10, (navigator.hardwareConcurrency || 4)));

    installTouchGuards();

    this.canvas = document.getElementById('scene');
    // Multisampling is fixed when the context is made, so unlike everything
    // else in the settings it has to be read before there is a Settings to
    // read it from.
    let aa = true;
    let post = PRESET_LIVE[PRESET].post;
    try {
      const saved = JSON.parse(localStorage.getItem('kecioren-ayarlar') || '{}');
      if (saved.antialias === 0) aa = false;
      if (typeof saved.post === 'number') post = saved.post;
    } catch { /* bozuk kayıt kenarları yumuşak bıraksın */ }
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      // with the film pass on, the smoothing happens in its buffer instead
      antialias: aa && !post,
      powerPreference: 'high-performance'
    });
    this.renderer.info.autoReset = false;
    this.post = new Post(this.renderer);
    this.post.samples = aa ? 4 : 0;
    this.post.setLevel(post);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY.pixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    // PCFSoftShadowMap is deprecated in this version of three and silently
    // falls back to PCF anyway, so ask for PCF and get the softening from a
    // stable, texel-snapped shadow camera instead (see world/skyEnv.js).
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.4, 9000);

    window.addEventListener('resize', () => this._onResize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'driving') this.pause();
    });
  }

  _onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  // ------------------------------------------------------------------ boot
  async load() {
    const bar = document.getElementById('load-bar');
    const text = document.getElementById('load-text');
    const step = async (pct, label) => {
      bar.style.width = `${pct}%`;
      text.textContent = label;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    };

    this.city = new City(this.scene);
    await this.city.build(
      (done, label) => step(3 + done * 62, label),
      (ground) => this._makeBreakables(ground)
    );
    const { city } = this;
    this.network = city.network;
    this.ground = city.ground;
    this.colliders = city.colliders;
    this.landmarks = city.landmarks;
    this.teleferik = city.teleferik;
    this.props = city.props;
    this.world = {
      network: this.network,
      ground: this.ground,
      colliders: this.colliders
    };
    this.scene.add(buildRamps(this.ground, this.colliders));

    this.masonry.setFacades(city.buildings.bricks);

    await step(68, 'Trafik akıyor…');
    this.skyEnv = new SkyEnv(this.scene, this.renderer);
    this.effects = new Effects(this.scene);
    this.traffic = new Traffic(this.world, this.scene);
    this._wireCrashes();
    this.traffic.props = city.props;
    this.scene.add(this.traffic.group);
    this.pedestrians = new PedestrianCrowd(this.network, this.ground, makeRng(4207));
    this.scene.add(this.pedestrians.group);
    this.pedestrians.onHit = (person, speed) => {
      const hard = Math.min(1, speed / 24);
      this.audio?.thud(Math.max(0.22, hard));
      this.rig?.addShake(hard * 0.42 * this.shakeScale);
      this.effects?.burst(person.x, person.y + 0.8, person.z, 7 + Math.round(hard * 8), {
        vx: person.vel.x * 0.22, vz: person.vel.z * 0.22,
        spread: 1.1, lift: 1.7, size: 0.42, life: 0.7,
        tint: [0.72, 0.70, 0.66]
      });
    };

    // ---- what a car sees when it looks around itself ---------------------
    // Only the big, still things go into the reflection probe. Trees, street
    // furniture, traffic and the player's own car are left out: six extra
    // renders of the whole city would cost more than the reflection is worth,
    // and a car that reflects itself looks wrong anyway.
    this.reflections = new Reflections(this.renderer, this.scene);
    this.reflections.skyMaterial = this.skyEnv.sky.material;
    markReflective(this.skyEnv.sky, true);
    markReflective(this.skyEnv.stars, true);
    markReflective(this.skyEnv.moon, true);
    markReflective(city.backdrop);
    markReflective(city.landmarks.group);
    const mirrored = new Set(['uzak-bina', 'yakin-bina', 'uzak-zemin', 'yakin-zemin']);
    city.streamer.onTile = (tile, layer) => {
      if (mirrored.has(layer.name)) markReflective(tile);
    };

    await step(72, 'Araçlar hazırlanıyor…');
    this.audio = new AudioEngine();
    this.input = new Input();
    this.input.bind(window);
    this.rig = new CameraRig(this.camera, this.canvas);
    this.hud = new Hud();
    this.plan = new MapPlan(this.network);
    this.minimap = new MiniMap(this.plan);
    this.book = new AddressBook(this.network);
    this.play = new Play(this);
    this.radio = new Radio(this.audio);
    await step(74, 'Yarışlar kuruluyor…');
    this.play.prepare();
    this.mapView = new MapView(this.plan, this, this.book);

    // the player character: Ankara's own, and the one you step out as
    this.onFoot = new OnFoot(this.world, {
      skin: 0x6b4227, hair: 0x140f0c, shirt: 0x2b3f5c,
      trousers: 0x24262b, shoes: 0x131417, build: 1.22
    });
    this.scene.add(this.onFoot.group);

    this.menu = new Menu({
      profile: this.profile,
      onSelect: () => this._setupPlayer(this.menu.spec, this.menu.colour, true),
      onColour: (colour) => this.playerCar.setColour(colour),
      onDrive: () => this.startDriving()
    });
    this.menu.onBuy = (car) => { this.hud.showToast(`${car.name} artık senin`, 2.4); this.audio.fanfare(1); };
    this._setupPlayer(this.menu.spec, this.menu.colour);
    this._setupHeadlights();

    this.settings = new Settings(this);
    this.settings.applyAll();
    this.coop = new Coop(this);
    this._bindCoop();
    this._joinPublicWorld();
    this._bindMetro();

    document.getElementById('btn-fullscreen').addEventListener('click', () => this.toggleFullscreen());
    document.getElementById('btn-settings').addEventListener('click', () => this.openSettings());
    document.getElementById('btn-pause-settings').addEventListener('click', () => this.openSettings());
    document.getElementById('btn-resume').addEventListener('click', () => this.resume());
    document.getElementById('btn-garage').addEventListener('click', () => this.toGarage());
    document.getElementById('btn-map').addEventListener('click', () => this.openMap());
    document.getElementById('btn-home').addEventListener('click', () => this.goHome());
    document.getElementById('btn-races').addEventListener('click', () => this.openRaces());
    document.getElementById('btn-menu-races').addEventListener('click', () => this.openRaces());
    document.getElementById('btn-menu-map').addEventListener('click', () => this.openMap());
    document.getElementById('btn-find').addEventListener('click', () => this.openMap(true));
    document.getElementById('btn-menu-settings').addEventListener('click', () => this.openSettings());
    document.getElementById('prompt').addEventListener('pointerup', () => this.input.actions.add('interact'));
    // pointerup, not click: the double-tap guard can swallow the synthetic
    // click that follows a fast tap, and the minimap is tapped in a hurry
    this.minimap.canvas.addEventListener('pointerup', () => this.openMap());

    const home = this._laneSpot(FESTIVAL.x, FESTIVAL.z, 0);
    await city.preload(home.x, home.z, (f) => step(76 + f * 23, 'Mahalleler yerleşiyor…'));
    await step(100, 'Hazır!');
    document.getElementById('loading').classList.add('hidden');
    this.toGarage(true);
  }

  /** Everything that gets knocked down, and what happens when it is. */
  _makeBreakables(ground) {
    // Loose objects: everything that gets knocked down lands in here.
    this.rigid = new RigidWorld(ground, this.scene);
    this.breakables = new Breakables(this.rigid);
    this.breakables.onCar = (item, blow) => this.traffic?.struck.shunt(item, blow) ?? false;
    // Walls come apart as bricks, and the bricks get a pool of their own: a
    // hole is a couple of hundred of them, and they must not push the wreck
    // of a car out of the shared one.
    const rubbleMax = QUALITY.rubble ?? 150;
    this.brickRubble = new RigidWorld(ground, this.scene, {
      max: rubbleMax,
      life: 60,
      name: 'brick-rubble',
      geometry: rubbleGeometry(rubbleMax),
      // plaster on the face that was outside, brick and mortar on the rest
      material: brickMaterial(
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 }),
        { facade: false }
      )
    });
    this.masonry = new Masonry(this.scene, this.brickRubble);
    this.breakables.setMasonry(this.masonry);
    // the blocks around you, modelled: sills, surrounds, ledges, entrances
    this.apartmentDetail = new ApartmentDetail(this.scene, this.breakables);
    this.breakables.onWallChanged = (item) => this.apartmentDetail.invalidate(item);
    // With a wall missing you look straight through the shell, so the tile
    // that house is part of stops culling its back faces.
    this.breakables.onOpened = (item) => {
      if (item.mesh) item.mesh.material = this.city.buildings.opened;
      if (item.kind === 'bina') this.city.buildings.photos.pierce(item);
    };
    this.breakables.onBreak = (item, blow) => {
      let hard = Math.min(1, (blow?.speed ?? 8) / 28);
      // Another player's crash: as loud and as shaky as it is close to you.
      // Across town it is only the dust.
      if (blow?.remote) {
        const me = this.state === 'foot' ? this.onFoot?.position : this.vehicle?.position;
        const d = me ? Math.hypot((blow.x ?? item.x) - me.x, (blow.z ?? item.z) - me.z) : 999;
        hard *= Math.max(0, 1 - d / 90);
      }
      // one crash a frame however many things went down at once, or ploughing
      // into a row of parked cars fires a dozen overlapping sounds
      if (hard > 0.02) this._crash = Math.max(this._crash ?? 0, hard);
      this._crashKind = item.kind;
      this.rig?.addShake(Math.min(0.7, hard) * this.shakeScale);

      // dust: masonry throws up a cloud, a lamp post barely anything
      const dust = { bina: 44, park: 5, agac: 7, durak: 5, lamba: 3, cop: 2 }[item.kind] ?? 4;
      this.effects?.burst(
        blow?.x ?? item.x,
        (blow?.y ?? item.y) + 0.8,
        blow?.z ?? item.z,
        Math.round(dust * (0.5 + hard)),
        {
          vx: blow?.vx ?? 0,
          vz: blow?.vz ?? 0,
          spread: item.kind === 'bina' ? 3.4 : 1.8,
          lift: item.kind === 'bina' ? 4.5 : 2.4,
          size: item.kind === 'bina' ? 2.2 : 1.3,
          life: item.kind === 'bina' ? 2.2 : 1.2,
          tint: item.kind === 'agac' ? [0.52, 0.47, 0.38] : [0.76, 0.73, 0.68]
        }
      );
    };
    return this.breakables;
  }

  /** What a crash sounds, feels and looks like, whoever is in it. */
  _wireCrashes() {
    const cars = this.traffic.struck;
    cars.breakables = this.breakables;
    cars.effects = this.effects;
    cars.needs = (item) => toughness(item).need * 1.1;
    cars.others = () => (this.play?.race ? this.play.rivals.cars : null);
    this.topple = new Topple(this.scene, this.world, this.rigid);
    this.breakables.topple = this.topple;
    const ear = (x, z) => {
      const p = this.state === 'foot' ? this.onFoot.position : this.vehicle.position;
      return Math.max(0, 1 - Math.hypot(x - p.x, z - p.z) / 70);
    };
    cars.onCrash = (vn, x, y, z, mine) => {
      const v = this.vehicle;
      if (mine) {
        // read by the next frame, along with everything else that was hit
        if (vn > 3.5) v.crash = Math.max(v.crash, Math.min(1, vn / 17));
        else v.impact = Math.max(v.impact, vn / 14);
      } else if (vn > 2) {
        const k = Math.min(1, vn / 16) * ear(x, z);
        if (k > 0.05) this.audio?.thud(k * 0.8);
      }
      if (vn > 5) this.effects?.burst(x, y - 0.1, z, 2 + vn * 0.25, { vx: mine ? v.velocity.x : 0, vz: mine ? v.velocity.z : 0, spread: 0.9, lift: 1, size: 0.55, life: 0.7, tint: [0.62, 0.6, 0.57] });
    };
    this.topple.onLand = (k, x, y, z, item) => {
      const loud = k * ear(x, z);
      if (loud > 0.05) this.audio?.thud(loud * 0.7);
      this.effects?.burst(x, y, z, item.kind === 'agac' ? 10 : 5, { spread: 2.2, lift: 0.9, size: 1.1, life: 1.1, tint: [0.66, 0.62, 0.54] });
    };
  }

  /** The player's car as something a loose bin can be hit by. */
  _bumper() {
    const v = this.vehicle;
    const b = (this._bump ??= {});
    b.x = v.position.x; b.y = v.position.y; b.z = v.position.z; b.yaw = v.yaw;
    b.vx = v.velocity.x; b.vz = v.velocity.z; b.hw = v.spec.width / 2; b.hl = v.spec.length / 2; b.roof = v.spec.height ?? 1.4;
    return b;
  }

  // ---------------------------------------------------------------- player
  _setupPlayer(spec, colour, keepPlace = false) {
    const prev = this.vehicle;
    if (this.playerCar) {
      // detach the shared headlight rig first, or its geometry gets disposed
      // along with the old body and the beam comes back broken
      if (this.headlights) this.playerCar.group.remove(this.headlights);
      this.scene.remove(this.playerCar.group);
      this.playerCar.group.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry?.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => m?.dispose());
      });
    }
    this.audio?.setVehicle(spec);
    this.playerCar = createPlayerCar(spec, colour, QUALITY.tier === 'mobile' ? 'mid' : 'high');
    this.rig.car = this.playerCar;
    if (this.bodyDamage) this.bodyDamage.gone = true;
    this.scene.add(this.playerCar.group);
    // the panels remember the shape they were built with, so they can be bent
    this.bodyDamage = new BodyDamage(this.playerCar);
    this._wreckTimer = 0;

    this.vehicle = new Vehicle(spec, this.world);
    // what happens when the car meets something that can be knocked down
    this.vehicle.onFrail = (box, speed, dx, dz, px, pz) => {
      if (!box.brk || !this.breakables) return false;
      const item = box.brk;
      // What it takes to go through, and what it costs you. A lamp column is
      // barely there; a wall is a wall, and needs a proper run at it.
      const tough = toughness(item);
      const wall = item.kind === 'bina';
      if (speed < (wall ? WALL_SPEED : tough.need)) {
        // Too slow to go through a wall is not too slow to mark it: the
        // bricks the bumper met come out of the face, and the car stops.
        if (wall && speed > CHIP_SPEED &&
          this.breakables.chip(item, { speed, vx: dx * speed, vz: dz * speed, x: px, z: pz })) {
          this.coop?.sendHit(item, { speed, vx: dx * speed, vz: dz * speed, x: px, z: pz }, true);
        }
        return false;
      }
      if (!this.breakables.smash(item, {
        speed, vx: dx * speed, vz: dz * speed, x: px, z: pz
      })) return false;
      // everybody else in the room sees the same thing come down
      this.coop?.sendHit(item, { speed, vx: dx * speed, vz: dz * speed, x: px, z: pz }, false);
      // it has to be brought up to speed, and that comes out of yours
      const m = this.vehicle.spec.mass;
      this.vehicle.velocity.multiplyScalar(wall ? WALL_TOLL : m / (m + tough.mass * 1.15));
      this.vehicle.impact = Math.max(this.vehicle.impact, Math.min(1, speed / 22));
      // It gave way, so it costs the car less than a wall would — but a
      // post across the front of the bonnet still leaves its print in it.
      const thin = Math.min(box.hx, box.hz) < 0.45 && item.kind !== 'cop';
      this.vehicle.addDent(thin ? box.cx : px, thin ? box.cz : pz, -dx, -dz, speed * (DENT_TOLL[item.kind] ?? 0.4), thin ? 0.14 : 0.6);
      return true;
    };
    // another car: the two of them sort it out between themselves
    this.vehicle.onCar = (box) => {
      const item = box.brk;
      const v = this.vehicle;
      if (!this.traffic.struck.yields(box)) return false;
      if (item && v.speed > 2) this.coop?.sendHit(item, { speed: v.speed, vx: v.velocity.x, vz: v.velocity.z, x: v.position.x, z: v.position.z }, false);
      return true;
    };
    // ran into a tree and the tree won
    this.vehicle.onStop = (item, speed, dx, dz) => { if (speed > 1.5) this.topple.shake(item, speed, dx, dz); };
    if (keepPlace && prev) {
      this.vehicle.position.copy(prev.position);
      this.vehicle.yaw = prev.yaw;
      this.vehicle.position.y = this.ground.heightAt(prev.position.x, prev.position.z, prev.position.y);
    } else {
      this._toShowroom();
    }
    this.effects?.clearSkids();
    // the lamps sit at this car's corners, so the rig is rebuilt with it
    if (this.headlights) {
      this.headlights.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry?.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => m?.dispose());
      });
      const manual = this.headlightsManual;
      const main = this.mainBeam;
      this._setupHeadlights();
      this.headlightsManual = manual;
      this.mainBeam = main;
    }
  }

  /**
   * Headlights.
   *
   * One spotlight aimed down the middle was the old rig, which lit the road
   * as an even wash with no shape to it. A real pair throws two overlapping
   * cones from where the lamps actually are, with a dipped beam that stops
   * short and a main beam that reaches; the pool of light on the tarmac is
   * what sells it in the dark.
   */
  _setupHeadlights() {
    const rig = new THREE.Group();
    const spec = this.vehicle?.spec ?? CARS[0];
    const lamp = this.playerCar?.lamp ?? { x: spec.width * 0.34, y: 0.65, z: spec.length * 0.5 - 0.06 };
    const half = lamp.x;
    const lampY = lamp.y;
    const lampZ = lamp.z + 0.1;

    this.headBeams = [];

    for (const side of [-1, 1]) {
      const beam = new THREE.SpotLight(0xfff4e2, 0, 120, 0.44, 0.7, 0.75);
      beam.position.set(side * half, lampY + 0.5, lampZ);
      // aimed down and slightly outboard, like a dipped beam
      beam.target.position.set(side * half * 3.4, -1.1, lampZ + 30);
      rig.add(beam, beam.target);
      this.headBeams.push(beam);

    }

    // Pool on the tarmac. Shaped like a beam pattern — narrow at the car,
    // spreading out and fading at the cut-off — instead of a plain rectangle.
    const poolGeo = new THREE.PlaneGeometry(1, 1, 12, 18);
    const pp = poolGeo.attributes.position;
    const alpha = new Float32Array(pp.count);
    for (let i = 0; i < pp.count; i++) {
      const u = pp.getX(i) + 0.5;        // 0..1 across
      const v = pp.getY(i) + 0.5;        // 0..1 along
      const spread = 0.35 + v * 0.65;
      pp.setX(i, (u - 0.5) * spread);
      // bright just ahead of the bumper, fading out at the cut-off
      const along = Math.sin(Math.min(1, v * 1.15) * Math.PI) ** 0.8;
      const across = 1 - Math.pow(Math.abs((u - 0.5) * 2), 2.2);
      alpha[i] = Math.max(0, along * across);
    }
    poolGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    poolGeo.rotateX(-Math.PI / 2);

    const poolMat = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 }, uColour: { value: new THREE.Color(0xfff1dc) } },
      vertexShader: `
        attribute float aAlpha;
        varying float vA;
        void main() {
          vA = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float uOpacity;
        uniform vec3 uColour;
        varying float vA;
        void main() {
          gl_FragColor = vec4(uColour * vA * uOpacity, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      // It multiplies what is there instead of laying a wash over it, so the
      // grain of the tarmac and the paint on it come up out of the dark.
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.OneFactor
    });
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.scale.set(spec.width * 6, 1, 26);
    pool.position.set(0, 0.09, 13);
    pool.renderOrder = 2;
    rig.add(pool);

    this.headlights = rig;
    this.headlightPool = pool;
    this.headlightsManual = null;
    this.mainBeam = false;
    if (this.playerCar) this.playerCar.group.add(rig);
  }

  // -------------------------------------------------------------- waypoint
  setWaypoint(p, quiet = false) {
    this.waypoint = p ? { x: p.x, z: p.z, name: p.name } : null;
    this._buildRoute();
    if (this.waypoint && !quiet) {
      this.hud.showToast(p.name ? `Rota çizildi: ${p.name}` : 'Rota çizildi', 1.8);
      this.audio.blip(760, 0.1, 0.06);
    }
  }

  // ------------------------------------------------------- places and home
  /** Straight there, from wherever you are, title page included. */
  async goTo(p) {
    this.play.abortRace(null);
    if (this.state === 'map') this.closeMap();
    if (this.state === 'garage') { this.startDriving({ at: p }); return; }
    if (this.state === 'paused') this.resume();
    if (this.state === 'foot') this._enterCar();
    await this._travelTo(p.x, p.z, this.vehicle.yaw, p.name || '');
    this.hud.showToast(p.name || 'Geldin', 2.2);
  }

  setHome(p) {
    this.profile.d.home = { x: p.x, z: p.z, name: p.name, area: p.area || '' };
    this.profile.flush();
    this.play._marks = null;
    this._homeText();
    this.audio.fanfare(0);
  }

  goHome() {
    const h = this.profile.d.home;
    if (!h) { this.openMap(true); return; }
    this.goTo(h);
  }

  _homeText() {
    const h = this.profile.d.home;
    document.getElementById('drive-from').textContent = h ? `Evinden başla: ${h.name}` : 'Festivalden başla';
    document.getElementById('btn-home').textContent = h ? 'EVE GİT' : 'EVİNİ BUL';
  }

  // what the maps read
  get race() { return this.play?.race; }

  get rivals() { return this.play?.rivals; }

  get discovery() { return this.play?.discovery; }

  markers() { return this.play.markers(); }

  _whereAmI() {
    const { me } = this;
    const a = this.state === 'foot' || (this.state === 'map' && this._beforeMap === 'foot') ? this.onFoot : this.vehicle;
    me.x = a.position.x; me.z = a.position.z; me.yaw = a.yaw; me.speed = a === this.vehicle ? a.speed : 0;
  }

  /**
   * Feeds the ambient bed with what is actually around the car: how built-up
   * the surroundings are, how much parkland, and whether it is dark.
   */
  _updateAmbient(dt) {
    this._ambientAcc += dt;
    if (this._ambientAcc < 0.35) {
      this.audio.updateAmbient(dt, this._ambientEnv || { builtUp: 0, green: 0, night: 0 });
      return;
    }
    this._ambientAcc = 0;

    const p = this.vehicle.position;
    // houses and trees within earshot, counted rather than looked up
    let green = 0;
    for (let a = 0; a < 6; a++) {
      const c = coverAt(p.x + Math.cos(a) * 70, p.z + Math.sin(a) * 70);
      if (c >= COVER.park && c <= COVER.mezarlik) green += 1 / 6;
    }
    const near = this.breakables.near(p.x, p.z, 60, (this._nearList ??= []), true);
    let built = 0;
    for (const it of near) if (it.kind === 'bina') built++;
    near.length = 0;
    built = clamp(built / 14, 0, 1);
    green = Math.max(green, (1 - built) * 0.45);

    this._ambientEnv = { builtUp: built, green, night: clamp(this.skyEnv?.lightsOn ?? 0, 0, 1) };
    this.audio.updateAmbient(dt, this._ambientEnv);
  }

  // ------------------------------------------------------------- on foot
  /**
   * The E key. What it does depends on where you are standing: get out of
   * the car, get back in, or go down to the metro.
   */
  _interact() {
    if (this.state === 'driving') {
      if (this.vehicle.dead) {
        this.hud.showToast('Araç hurda · R ile yenisini al', 1.6);
        return;
      }
      const offer = this.play.offer();
      if (offer?.act) { offer.act(); return; }
      if (Math.abs(this.vehicle.speedKmh) > 6) {
        this.hud.showToast('Önce dur', 1.2);
        return;
      }
      this._exitCar();
      return;
    }
    if (this.state !== 'foot') return;

    if (this.onFoot.nearestCar(this.vehicle)) {
      this._enterCar();
      return;
    }
    const station = this._nearestStation();
    if (station) this._openMetro(station);
  }

  _exitCar() {
    this.play.abortRace('Yarış bitti, araçtan indin');
    this.play.skills.reset();
    this.hud.setSkill(this.play.skills);
    this.hud.setZone(null);
    this.state = 'foot';
    this.input.releaseAll();
    this.onFoot.exit(this.vehicle);
    this.rig.snapToActor(this.onFoot);
    this.audio.horn(false);
    this._hornWas = false;
    this.hud.showToast('Araçtan indin · E ile bin', 2.6);
  }

  _enterCar() {
    this.state = 'driving';
    this.onFoot.active = false;
    this.onFoot.group.visible = false;
    this.input.releaseAll();
    this.rig.snapTo(this.vehicle);
    this.hud.showToast('Araca bindin', 1.6);
  }

  /** The little "press E to…" line under the HUD. */
  _updatePrompt() {
    const el = document.getElementById('prompt');
    if (!el) return;
    let text = '';
    if (this.state === 'driving') {
      text = this.play.offer()?.text || '';
    } else if (this.state === 'foot') {
      if (this.onFoot.nearestCar(this.vehicle)) text = 'E — araca bin';
      else {
        const st = this._nearestStation();
        if (st) text = `E — M4 metrosuna bin · ${st.name}`;
      }
    }
    el.textContent = text;
    el.classList.toggle('hidden', !text);
  }

  // --------------------------------------------------------------- metro
  /** The M4 entrance the player is standing at, if any. */
  _nearestStation(reach = 7) {
    const p = this.onFoot.position;
    let best = null;
    let bd = reach;
    for (const st of this.landmarks.stations) {
      const d = Math.hypot(st.x - p.x, st.z - p.z);
      if (d < bd) { bd = d; best = st; }
    }
    return best;
  }

  _bindMetro() {
    this._metroEl = document.getElementById('metro');
    document.getElementById('metro-close').addEventListener('click', () => this._closeMetro());
  }

  /** The line as a list: tap a station and you come up its stairs. */
  _openMetro(from) {
    const list = document.getElementById('metro-list');
    list.innerHTML = '';
    for (const st of this.landmarks.stations) {
      const b = document.createElement('button');
      b.className = 'metro-stop' + (st === from ? ' here' : '');
      b.textContent = st === from ? `${st.name} · buradasın` : st.name;
      b.disabled = st === from;
      b.addEventListener('click', () => { this._closeMetro(); this._rideMetro(st); });
      list.appendChild(b);
    }
    this.input.releaseAll();
    this._metroEl.classList.remove('hidden');
  }

  _closeMetro() {
    this._metroEl.classList.add('hidden');
    this.input.clearActions();
  }

  async _rideMetro(st) {
    const x = st.x + Math.sin(st.yaw) * 6.5;
    const z = st.z + Math.cos(st.yaw) * 6.5;
    await this._behindCurtain(x, z, `M4 · ${st.name}`, () => {
      this.onFoot.placeAt(x, z, st.yaw);
      this.rig.snapToActor(this.onFoot);
    });
    this.hud.showToast(`${st.name} istasyonu · R ile aracını çağır`, 3);
  }

  /**
   * Moves the player across town. The screen fades, the streets there are
   * built while nobody is looking, and the screen comes back.
   * @param {function} place puts whoever is travelling at the far end; run
   *   again once the walls there exist, so nobody arrives inside one
   */
  async _behindCurtain(x, z, label, place) {
    if (this.city.ready(x, z)) { place(); return; }
    this._travelling = true;
    this.input.releaseAll();
    this.audio?.horn(false);
    const curtain = document.getElementById('curtain');
    document.getElementById('curtain-text').textContent = label || '';
    curtain.classList.add('on');
    await new Promise((r) => setTimeout(r, 260));
    place();
    await this.city.preload(x, z, () => new Promise((r) => requestAnimationFrame(r)));
    place();
    this.effects?.clearSkids();
    this._travelling = false;
    this.input.clearActions();
    requestAnimationFrame(() => curtain.classList.remove('on'));
  }

  /** Recomputes the suggested route from wherever the player is now. */
  _buildRoute() {
    if (!this.waypoint) {
      this.route = null;
      this._routeLeg = 0;
      return;
    }
    const p = this.state === 'foot' ? this.onFoot.position : this.vehicle.position;
    this.route = findRoute(this.network, p.x, p.z, this.waypoint.x, this.waypoint.z);
    this._routeLeg = 0;
    this._routeAge = 0;
  }

  /**
   * The turn banner. Shows the distance to the next manoeuvre and what it is,
   * and steps through the legs as they are passed.
   */
  _updateNav(dt) {
    const el = document.getElementById('nav');
    if (!el) return;
    if (!this.route || !this.waypoint || this.race) {
      el.classList.add('hidden');
      return;
    }
    const p = this.state === 'foot' ? this.onFoot.position : this.vehicle.position;

    // step past any leg we have already reached
    while (this._routeLeg < this.route.legs.length - 1) {
      const leg = this.route.legs[this._routeLeg];
      if (Math.hypot(leg.x - p.x, leg.z - p.z) > 26) break;
      this._routeLeg++;
    }
    const leg = this.route.legs[this._routeLeg];
    const d = Math.hypot(leg.x - p.x, leg.z - p.z);

    // if the player has wandered well off the line, plan again
    this._routeAge = (this._routeAge ?? 0) + dt;
    if (this._routeAge > 2.5) {
      this._routeAge = 0;
      let best = Infinity;
      for (const q of this.route.points) {
        best = Math.min(best, (q.x - p.x) ** 2 + (q.z - p.z) ** 2);
      }
      if (best > 90 * 90) this._buildRoute();
    }

    el.classList.remove('hidden');
    document.getElementById('nav-arrow').textContent = TURN_ARROW[leg.turn] ?? '↑';
    document.getElementById('nav-dist').textContent =
      d > 950 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 10) * 10} m`;
    document.getElementById('nav-step').textContent =
      leg.name ? `${TURN_LABEL[leg.turn]} · ${leg.name}` : TURN_LABEL[leg.turn];
  }

  /**
   * Back-face culling.
   *
   * Three.js already culls back faces by default, but a handful of surfaces
   * are deliberately double-sided — the embankments, the ramp skirts, the
   * skirts of the ramps — because they are open shells you can end up behind.
   * "Agresif" forces even those to a single side, which halves their
   * fragment cost at the price of the odd surface vanishing from behind.
   */
  setCulling(level) {
    if (this._cullLevel === level) return;
    this._cullLevel = level;
    const seen = new Set();
    this.scene.traverse((o) => {
      if (!o.isMesh && !o.isInstancedMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m || seen.has(m)) continue;
        seen.add(m);
        if (m.userData.baseSide === undefined) m.userData.baseSide = m.side;
        if (level === 0) m.side = THREE.DoubleSide;
        else if (level >= 2) m.side = THREE.FrontSide;
        else m.side = m.userData.baseSide;
        m.needsUpdate = true;
      }
    });
  }

  // ---------------------------------------------------------------- co-op
  _bindCoop() {
    const el = document.getElementById('coop');
    const input = document.getElementById('coop-input');
    const nameEl = document.getElementById('coop-name');
    const status = document.getElementById('coop-status');
    const list = document.getElementById('coop-list');

    document.getElementById('coop-hint').textContent =
      'Siteye giren herkes otomatik olarak aynı çevrim içi Keçiören’e bağlanır.';
    nameEl.value = localStorage.getItem('kecioren-surucu-adi') ||
      `Sürücü ${Math.floor(1000 + Math.random() * 9000)}`;
    input.value = PUBLIC_WORLD_ROOM;
    input.disabled = true;

    const refresh = () => {
      status.textContent = this.coop.active
        ? `Çevrim içi · ${this.coop.count} oyuncu`
        : this.coop.status;
      list.innerHTML = '';
      for (const p of this.coop.peers.values()) {
        const li = document.createElement('li');
        li.textContent = p.name;
        list.appendChild(li);
      }
      const badge = document.getElementById('coop-badge');
      if (badge) {
        badge.classList.toggle('on', this.coop.active);
        badge.textContent = `${this.coop.count} kişi`;
      }
    };
    this.coop.onChange = refresh;

    document.getElementById('btn-coop').addEventListener('click', () => {
      if (this.state === 'driving') this.pause();
      this.input?.releaseAll();
      el.classList.remove('hidden');
      refresh();
    });
    document.getElementById('coop-close').addEventListener('click', () => {
      el.classList.add('hidden');
      this.input?.clearActions();
    });
    document.getElementById('coop-new').addEventListener('click', () => {
      input.value = PUBLIC_WORLD_ROOM;
    });
    document.getElementById('coop-leave').addEventListener('click', () => {
      this.coop.leave();
      this.hud.showToast('Co-op kapatıldı', 1.6);
    });
    // One button, because there is no longer a wrong one to press: both
    // players type the same code and the room sorts out who hosts it.
    document.getElementById('coop-join').addEventListener('click', () => {
      const code = PUBLIC_WORLD_ROOM;
      this._coopAsked = true;
      localStorage.setItem('kecioren-surucu-adi', nameEl.value);
      if (!this.coop.join(code, nameEl.value || 'Oyuncu')) return;
      this.hud.showToast('Ortak dünyaya bağlanılıyor…', 2.6);
    });

    // When it is not going to work, say why and put the way out on screen
    // instead of leaving a spinner running for ever.
    this.coop.onTrouble = (kind) => {
      const help = document.getElementById('coop-manual-help');
      if (kind === 'signal' && help) help.open = true;
      // it was tried on the quiet: nobody has to be told it did not work
      if (!this._coopAsked) return;
      this.hud.showToast(
        kind === 'signal'
          ? 'Buluşma servisine ulaşılamıyor — ağ engelliyor olabilir, elle bağlanmayı dene'
          : 'Arkadaşına ulaşılamadı — ikiniz de aynı kodu yazıp BAĞLAN dediniz mi?',
        5
      );
    };

    // ---- copy-and-paste rescue -----------------------------------------
    const mine = document.getElementById('coop-mine');
    const theirs = document.getElementById('coop-theirs');
    document.getElementById('coop-mk').addEventListener('click', async () => {
      mine.value = 'üretiliyor…';
      try {
        mine.value = await this.coop.manualOffer(nameEl.value || 'Oyuncu');
        mine.select();
      } catch (err) {
        mine.value = `hata: ${err.message}`;
      }
    });
    document.getElementById('coop-ma').addEventListener('click', async () => {
      const text = theirs.value.trim();
      if (!text) return;
      try {
        const reply = await this.coop.manualAccept(text, nameEl.value || 'Oyuncu');
        // pasting an offer makes us the host, and produces an answer to send back
        if (reply) { mine.value = reply; mine.select(); }
        else this.hud.showToast('Bağlanılıyor…', 2);
      } catch (err) {
        this.hud.showToast(`Kod okunamadı: ${err.message}`, 3);
      }
    });

    input.addEventListener('input', () => {
      input.value = input.value.replace(/\D/g, '').slice(0, 6);
    });
    nameEl.addEventListener('change', () => {
      const clean = nameEl.value.trim().slice(0, 16) || 'Oyuncu';
      nameEl.value = clean;
      localStorage.setItem('kecioren-surucu-adi', clean);
    });
    refresh();
  }

  /** Join the public world immediately and re-elect a host if it disappears. */
  _joinPublicWorld() {
    const connect = () => {
      if (this.coop.active || this.coop.tp) return;
      const name = localStorage.getItem('kecioren-surucu-adi') ||
        document.getElementById('coop-name')?.value || 'Oyuncu';
      this.coop.join(PUBLIC_WORLD_ROOM, name);
    };
    this.coop.onDisconnect = () => {
      clearTimeout(this._publicReconnectTimer);
      this.coop.tp?.close();
      this.coop.tp = null;
      this._publicReconnectTimer = setTimeout(connect, 1800 + Math.random() * 2200);
    };
    window.addEventListener('online', () => {
      if (!this.coop.active) {
        this.coop.leave();
        setTimeout(connect, 400);
      }
    });
    connect();
  }

  // ------------------------------------------------------------------ races
  openRaces() {
    if (this.state === 'map') this.closeMap();
    if (this.state === 'driving' || this.state === 'foot') this.pause();
    this.input.releaseAll();
    this.play.openRaces();
  }

  closeRaces() { this.play.closeRaces(); }

  onRaceInvite(id, who) { this.play.invite(id, who); }

  onRaceFinish(id, time, who) { this.play.onRaceFinish(id, time, who); }

  /** Paper over the bonnet of whoever won. */
  confetti() {
    const p = this.vehicle.position;
    for (let i = 0; i < 46; i++) {
      this.rigid.spawn({
        x: p.x + (Math.random() - 0.5) * 7, y: p.y + 4 + Math.random() * 3, z: p.z + (Math.random() - 0.5) * 7,
        hx: 0.09, hy: 0.01, hz: 0.14, mass: 0.05, vx: this.vehicle.velocity.x * 0.8, vy: 2 + Math.random() * 3, vz: this.vehicle.velocity.z * 0.8,
        sx: Math.random() * 12, sy: Math.random() * 12, sz: Math.random() * 12, colour: [0xf5a81c, 0xd9263e, 0x10b7ac, 0xf7f1e5][i % 4], fadeAt: 5, fadeFor: 1
      });
    }
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.();
    }
  }

  openSettings() {
    if (this.state === 'driving') this.pause();
    this.input?.releaseAll();
    this.settings.open();
  }

  settingsClosed() {
    this.input?.clearActions();
  }

  /** @param {boolean} [seek] straight to the search box */
  openMap(seek = false) {
    if (!['driving', 'paused', 'foot', 'garage'].includes(this.state) || this._travelling) return;
    this._beforeMap = this.state;
    this.state = 'map';
    this.input.releaseAll();
    this.audio.horn(false);
    this._hornWas = false;
    this._whereAmI();
    document.getElementById('map-count').textContent = this.play.summary;
    this.mapView.show(seek);
  }

  closeMap() {
    if (this.state !== 'map') return;
    this.mapView.close();
    this.state = this._beforeMap;
    this.input.clearActions();
  }

  // ----------------------------------------------------------------- states
  toGarage(initial = false) {
    this.play.abortRace(null);
    this.play.closeResult();
    if (this.state === 'map') this.mapView.close();
    this.state = 'garage';
    this.input.releaseAll();
    this.onFoot.active = false;
    this.onFoot.group.visible = false;
    document.body.classList.remove('driving');
    for (const id of ['hud', 'touch', 'pause', 'races']) document.getElementById(id).classList.add('hidden');
    document.getElementById('rank').classList.remove('hidden');
    this.play.skills.reset();
    this.hud.clearBanners();
    this._homeText();
    this._repairCar();
    this.menu.show();
    this._toShowroom();
    this._showcaseAngle = this.city.festival.heading + 0.5;
    if (initial) this.rig.snapTo(this.vehicle);
    this.audio.horn(false);
  }

  /** @param {{at?:{x,z,name}, quiet?:boolean}} [o] where to, if not home */
  async startDriving(o = {}) {
    this.audio.start();
    this.audio.resume();
    this.radio.start();
    this.menu.hide();
    document.body.classList.add('driving');
    document.getElementById('hud').classList.remove('hidden');
    if (this.input.hasTouch || IS_TOUCH) {
      document.body.classList.add('touch');
      document.getElementById('touch').classList.remove('hidden');
      // phones only give us the full viewport once we ask, and only from a tap
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      screen.orientation?.lock?.('landscape').catch(() => {});
    }
    this.hud._size();
    this.minimap.resize();
    this.state = 'driving';
    this.input.clearActions();
    this.rig.setMode('chase');
    if (o.quiet) return;
    const h = this.profile.d.home;
    const to = o.at || h || { x: FESTIVAL.x, z: FESTIVAL.z, name: FESTIVAL.name };
    await this._travelTo(to.x, to.z, 0, to.name, this.coop?.gridSlot?.() ?? 0);
    this.hud.showToast(o.at ? to.name : h ? 'Evindesin. M haritayı açar' : 'Festivale hoş geldin. M haritayı açar', 3.4);
  }

  /** Stands the car on the festival ground for the garage screen. */
  _toShowroom() {
    const f = FESTIVAL;
    this.vehicle.reset(f.x, f.z, 0.5);
    if (this.city && !this.city.ready(f.x, f.z)) this.city.preload(f.x, f.z);
  }

  pause() {
    if (this.state !== 'driving' && this.state !== 'foot') return;
    this._beforePause = this.state;
    this.state = 'paused';
    document.getElementById('pause').classList.remove('hidden');
    document.getElementById('pause-stats').innerHTML = `
      <div><b>${this.discovery.names.size}/${this.discovery.total}</b>keşfedilen sokak</div>
      <div><b>${this.profile.d.boards.length}/${this.play.events.goats.length}</b>keçi panosu</div>
      <div><b>${this.profile.starTotal}</b>yıldız</div>
      <div><b>${Math.round(this.profile.d.km)} km</b>sürülen yol</div>`;
    this.audio.horn(false);
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = this._beforePause || 'driving';
    document.getElementById('pause').classList.add('hidden');
    this.input.clearActions();
  }

  /**
   * Something another player in the room broke. It is found by where it
   * stands and broken here with the same blow, so the hole comes out the
   * same shape (the bricks are laid from their position, not from chance).
   */
  applyRemoteHit(ev) {
    if (!this.breakables) return;
    const item = this.breakables.at(ev.k, ev.x, ev.z);
    if (!item) return;
    const blow = { speed: ev.sp, vx: ev.vx, vz: ev.vz, x: ev.bx, z: ev.bz, remote: true };
    if (ev.c) this.breakables.chip(item, blow, true);
    else this.breakables.smash(item, blow);
  }

  /**
   * A place in the right-hand lane of the street closest to a point.
   * @param {number} heading which way the car would like to face
   * @param {number} [slot] how many lengths further back down the queue
   */
  _laneSpot(x, z, heading = 0, slot = 0) {
    const main = this.network;
    let near = main.nearestRoad(x, z);
    // a stub inside a barracks is no place to be put down
    if (!near || !main.isMainEdge(near.edge) || near.dist > near.halfWidth + 3) {
      near = main.snapToDrivable(x, z) || near;
    }
    if (!near) return { x, z, y: this.ground.heightAt(x, z), yaw: heading };
    const e = main.edges[near.edge];
    const probe = main.pointAlong(e, near.s, true);
    // keep whichever direction of travel is closest to the one asked for
    const forward = e.oneway || Math.sin(heading) * probe.dx + Math.cos(heading) * probe.dz >= 0;
    const lane = e.oneway && e.width < 6 ? 0 : Math.max(0, Math.min(e.width * 0.22, e.width * 0.5 - 1.6));
    const hw = this.vehicle.spec.width * 0.55;
    const hl = this.vehicle.spec.length * 0.5;
    let pick = null;
    for (const off of [0, 7, -7, 14, -14, 22, -22]) {
      const s = clamp(near.s + (off - slot * 6.5) * (forward ? 1 : -1), 4, Math.max(4, e.length - 4));
      const p = main.pointAlong(e, s, forward);
      const at = {
        x: p.x - p.dz * lane, z: p.z + p.dx * lane, y: p.y, yaw: Math.atan2(p.dx, p.dz)
      };
      pick ??= at;
      if (this.colliders.overlaps(at.x, at.z, hw, hl, at.yaw, 0.2)) continue;
      return at;
    }
    return pick;
  }

  /** Drops the car in the right-hand lane of whichever street is closest. */
  _placeOnRoad(x, z, heading, slot = 0) {
    const at = this._laneSpot(x, z, heading, slot);
    this.vehicle.reset(at.x, at.z, at.yaw, at.y + 0.4);
  }

  /** The same, wherever in town that is. */
  async _travelTo(x, z, heading, label, slot = 0) {
    const at = this._laneSpot(x, z, heading, slot);
    await this._behindCurtain(at.x, at.z, label, () => {
      this._placeOnRoad(x, z, heading, slot);
      this.rig.snapTo(this.vehicle);
    });
    this.effects.clearSkids();
  }

  /**
   * The state of the bodywork, once a frame.
   *
   * Dents are pushed in here rather than in the physics step because bending
   * a panel means walking a vertex buffer, and the solver has no business
   * knowing what the car looks like. Two a frame is the cap, and the rest
   * wait their turn: nobody sees a fold arrive a frame late.
   */
  _updateDamage(dt) {
    const v = this.vehicle;

    if (v.dents.length) {
      for (const d of v.dents.splice(0, 2)) this.bodyDamage?.press(d);
    }

    if (v.dead) {
      this._wreckTimer -= dt;
      // the wreck goes on smoking where it stopped
      this._smokeAcc = (this._smokeAcc ?? 0) + dt;
      if (this._smokeAcc > 0.08) {
        this._smokeAcc = 0;
        this.effects?.emitSmoke(
          v.position.x + (Math.random() - 0.5) * 1.6,
          v.position.y + 0.7,
          v.position.z + (Math.random() - 0.5) * 1.6,
          (Math.random() - 0.5) * 0.9, 1.6 + Math.random(), (Math.random() - 0.5) * 0.9,
          2.4, 2.2, [0.16, 0.15, 0.14]
        );
      }
      if (this._wreckTimer <= 0) this._reviveCar();
      return;
    }

    if (v.damage >= 1) {
      // With wrecking switched off the shell still takes everything it can —
      // it simply never gives up. The bar sits full and you drive on in it.
      // In a race it is a rewind to the last gate instead: nobody wants to
      // lose the whole thing to one lamp post.
      if (this.play.race && this.play.recover()) {
        this.hud.showToast('Ağır kaza · son kapıdan devam', 2.4);
        return;
      }
      if (this.canWreck) {
        this._wreckCar();
        return;
      }
      v.damage = 0.995;
    }

    // Past two thirds gone the engine bay starts smoking, which is the only
    // warning you get that the next wall is the last one.
    if (v.damage > 0.62) {
      this._smokeAcc = (this._smokeAcc ?? 0) + dt;
      const every = 0.34 - (v.damage - 0.62) * 0.6;
      if (this._smokeAcc > every) {
        this._smokeAcc = 0;
        const nose = v.spec.length * 0.42;
        const grey = 0.5 - (v.damage - 0.62) * 0.9;
        this.effects?.emitSmoke(
          v.position.x + Math.sin(v.yaw) * nose + (Math.random() - 0.5) * 0.5,
          v.position.y + 0.9,
          v.position.z + Math.cos(v.yaw) * nose + (Math.random() - 0.5) * 0.5,
          -v.velocity.x * 0.2 + (Math.random() - 0.5) * 0.6,
          1.4 + Math.random(),
          -v.velocity.z * 0.2 + (Math.random() - 0.5) * 0.6,
          1.1, 1.3, [grey, grey * 0.96, grey * 0.92]
        );
      }
    }
  }

  /** The shell has taken everything it can. */
  _wreckCar() {
    const v = this.vehicle;
    if (v.dead) return;
    v.dead = true;
    v.damage = 1;
    this._wreckTimer = WRECK_TIME;
    this._smokeAcc = 0;

    this.audio.crash(1, 'park');
    this.rig.addShake(1.1 * this.shakeScale);
    this.hud.showToast('Araç hurdaya çıktı', 2.6);
  }

  /** A fresh one, straightened out, back on the road. */
  _reviveCar() {
    const v = this.vehicle;
    v.mend();
    this._wreckTimer = 0;
    this.bodyDamage?.repair();
    this._placeOnRoad(v.position.x, v.position.z, v.yaw);
    this.rig.snapTo(v);
    this.hud.showToast('Yeni araç geldi', 2);
  }

  /** Panel-beats whatever is left of it without waiting for a new one. */
  _repairCar() {
    this.vehicle.mend();
    this._wreckTimer = 0;
    this.bodyDamage?.repair();
  }

  /** The street under the player, or the last one they were on. */
  _streetName() {
    const p = this.state === 'foot' ? this.onFoot.position : this.vehicle.position;
    const r = this.network.nearestRoad(p.x, p.z, p.y);
    if (r && r.dist < r.halfWidth + 14) this._street = this.network.edges[r.edge].name || '';
    return this._street || '';
  }

  /** Where we are, the way a local would say it. */
  _districtName() {
    const p = this.state === 'foot' ? this.onFoot.position : this.vehicle.position;
    for (const l of LANDMARKS) {
      if (Math.hypot(l.x - p.x, l.z - p.z) < l.radius * 0.6) return l.name;
    }
    const q = quarterAt(p.x, p.z);
    return q ? `${q.name} Mah.` : 'Ankara';
  }

  // ------------------------------------------------------------------ input
  _handleActions() {
    const input = this.input;

    if (input.consume('map')) {
      if (this.state === 'map') this.closeMap();
      else this.openMap();
    }
    if (input.consume('pause')) {
      if (this.state === 'map') this.closeMap();
      else if (!document.getElementById('races').classList.contains('hidden')) this.closeRaces();
      else if (this.play.showing) this.play.closeResult();
      else if (this.state === 'driving' || this.state === 'foot') this.pause();
      else if (this.state === 'garage' && this.menu.page === 'garaj') this.menu.back();
      else if (this.state === 'paused') this.resume();
    }
    if (input.consume('garage')) {
      if (this.state === 'map') this.closeMap();
      if (this.state === 'driving' || this.state === 'paused') this.toGarage();
      else if (this.state === 'garage') this.startDriving();
    }
    if (input.consume('camera')) {
      const m = this.rig.next();
      if (this.state === 'driving') this.hud.showToast(`Kamera: ${m.label}`, 1.4);
    }
    if (input.consume('time')) {
      this.skyEnv.advance(3);
      if (this.state === 'driving') this.hud.showToast(`Saat ${this.skyEnv.clockText}`, 1.6);
    }
    if (input.consume('lights')) {
      // off -> dipped -> main -> off
      if (this.headlightsManual === null) this.headlightsManual = this.skyEnv.lightsOn < 0.5;
      if (!this.headlightsManual) { this.headlightsManual = true; this.mainBeam = false; }
      else if (!this.mainBeam) this.mainBeam = true;
      else { this.headlightsManual = false; this.mainBeam = false; }
      this.hud.showToast(
        !this.headlightsManual ? 'Farlar kapalı' : (this.mainBeam ? 'Uzun far' : 'Kısa far'), 1.4
      );
    }
    if (input.consume('mute')) {
      this.audio.setMuted(!this.audio.muted);
      this.hud.showToast(this.audio.muted ? 'Ses kapalı' : 'Ses açık', 1.4);
    }
    if (input.consume('fullscreen')) this.toggleFullscreen();
    if (input.consume('settings')) {
      this.settings.isOpen ? this.settings.close() : this.openSettings();
    }
    if (input.consume('races')) {
      const open = !document.getElementById('races').classList.contains('hidden');
      if (open) this.closeRaces(); else this.openRaces();
    }
    if (input.consume('interact')) this._interact();
    if (input.consume('radio')) this.hud.showToast(this.radio.next(), 2);

    if (this.state === 'foot') {
      if (input.consume('respawn')) {
        // the car comes to you
        this._placeOnRoad(this.onFoot.position.x, this.onFoot.position.z, this.onFoot.yaw);
        this._enterCar();
      }
      return;
    }
    if (this.state !== 'driving') return;

    // A wreck takes no orders but the one that ends it early
    if (this.vehicle.dead) {
      if (input.consume('respawn')) this._reviveCar();
      return;
    }

    if (input.consume('respawn') && !this.play.recover()) {
      this._repairCar();
      this._placeOnRoad(this.vehicle.position.x, this.vehicle.position.z, this.vehicle.yaw);
      this.rig.snapTo(this.vehicle);
      this.hud.showToast('Araç yola alındı ve onarıldı', 1.8);
    }
    if (input.consume('teleport')) {
      this.play.abortRace();
      const p = SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)];
      this.audio.blip(880, 0.12, 0.07);
      this._travelTo(p.x, p.z, this.vehicle.yaw, p.name)
        .then(() => this.hud.showToast(p.name, 2.2));
    }
  }

  // ------------------------------------------------------------------- loop
  start() {
    let last = performance.now();
    const tick = (now) => {
      requestAnimationFrame(tick);
      let dt = (now - last) / 1000;
      last = now;
      if (dt > 0.1) dt = 0.1;
      if (dt <= 0) return;

      this._fpsAcc += dt;
      this._fpsFrames++;
      if (this._fpsAcc > 0.5) {
        this.fps = Math.round(this._fpsFrames / this._fpsAcc);
        this.msUpdate = this._msUpdate / this._fpsFrames;
        this.msDraw = this._msDraw / this._fpsFrames;
        this._fpsAcc = 0;
        this._fpsFrames = 0;
        this._msUpdate = 0;
        this._msDraw = 0;
      }

      this._adaptResolution(dt);
      /**
       * Where the frame went, for the corner readout.
       *
       * The clock after `render` returns does not include the GPU's own work —
       * the driver is still busy when the call comes back — so what is being
       * timed is the CPU cost of walking the scene and submitting the draws.
       * That is the honest thing to show, because on this game it is the part
       * that was the bottleneck, and it is the one number the graphics
       * settings could never move.
       */
      const t0 = performance.now();
      this.update(dt);
      const t1 = performance.now();
      this._render(dt);
      this._msUpdate += t1 - t0;
      this._msDraw += performance.now() - t1;
    };
    requestAnimationFrame(tick);
  }

  _render(dt) {
    this.renderer.info.reset();
    const sky = this.skyEnv;
    this.post.render(this.scene, this.camera, {
      speed: this.state === 'driving' ? this.vehicle.speed : 0,
      sun: sky.sunPos, sunColour: sky.sun.color, day: sky.dayFactor, night: sky.lightsOn, dt
    });
  }

  /**
   * Keeps the frame rate at the target by moving the resolution.
   *
   * The frame time is smoothed hard, because a single long frame is usually a
   * chunk of ground being built and not a machine that cannot cope. Changes
   * are small and rare — one twentieth at a time, at most twice a second —
   * since resizing the drawing buffer costs a frame of its own, and a
   * resolution that hunts up and down is worse to look at than a slightly soft
   * one that stays put.
   */
  _adaptResolution(dt) {
    if (!this.fpsTarget) return;
    this._frameAvg += (Math.min(dt, 0.25) - this._frameAvg) * 0.06;
    this._resHold -= dt;
    if (this._resHold > 0) return;

    const target = 1 / this.fpsTarget;
    const was = this._resAuto;
    // 12% of headroom either way, so a frame rate sitting on the target is
    // left alone instead of being nudged every half second
    if (this._frameAvg > target * 1.12) this._resAuto = Math.max(0.6, was - 0.05);
    else if (this._frameAvg < target * 0.88) this._resAuto = Math.min(1, was + 0.05);
    if (this._resAuto === was) return;

    this._resHold = 0.5;
    this._applyPixelRatio();
  }

  /** The user's resolution setting, with whatever the auto scaler decided. */
  _applyPixelRatio() {
    const base = Math.min(window.devicePixelRatio || 1, QUALITY.pixelRatio);
    this.renderer.setPixelRatio(base * (this.resScale ?? 1) * this._resAuto);
  }

  update(dt) {
    const input = this.input.update(dt);
    this._handleActions();

    const away = !!this._travelling;      // between two parts of town
    const driving = this.state === 'driving' && !away;
    const onFoot = this.state === 'foot' && !away;
    const paused = this.state === 'paused' || this.state === 'map' || away;

    // ---- vehicle -------------------------------------------------------
    if (driving) {
      const prevImpact = this.vehicle.impact;
      this._crash = 0;
      this._crashKind = null;
      // a wreck steers itself: no throttle, and the brakes locked on
      this.vehicle.update(dt, this.vehicle.dead ? DEAD_INPUT : input);
      // a car sent flying counts as a crash too, not a bump
      if (this.vehicle.crash > 0) {
        this._crash = Math.max(this._crash, this.vehicle.crash);
        this._crashKind = this._crashKind || 'park';
        this.vehicle.crash = 0;
      }
      if (this._crash > 0) {
        this.audio.crash(this._crash, this._crashKind);
        this.rig.addShake(Math.min(0.9, this._crash) * this.shakeScale);
      } else if (this.vehicle.impact > prevImpact + 0.05) {
        this.audio.thud(this.vehicle.impact);
        this.rig.addShake(this.vehicle.impact * 0.9 * this.shakeScale);
      }
      this._updateDamage(dt);
      this.play.update(dt);
      this.clockTime += dt;
    } else if (onFoot) {
      input.cameraYaw = this.rig.orbitYaw ?? this.rig.yaw;
      this.onFoot.update(dt, input);
      this.clockTime += dt;
      // the parked car settles on its springs while you are away from it
      this.vehicle.velocity.multiplyScalar(Math.exp(-6 * dt));
      this.vehicle.position.y = damp(
        this.vehicle.position.y,
        this.ground.heightAt(this.vehicle.position.x, this.vehicle.position.z, this.vehicle.position.y), 8, dt
      );
    } else if (!paused) {
      // slowly rotate the showcase car in the garage
      this._showcaseAngle += dt * 0.22;
      this.vehicle.yaw = this._showcaseAngle;
      this.vehicle.position.y = damp(
        this.vehicle.position.y,
        this.ground.heightAt(this.vehicle.position.x, this.vehicle.position.z),
        8, dt
      );
      this.vehicle.wheelSpin = 0;
      this.vehicle.steer = 0;
      this.clockTime += dt;
    }
    if ((driving || onFoot) && !paused) this.coop?.resolveLocalCollisions();
    this.vehicle.applyTo(this.playerCar);
    this.playerCar.steer(this.vehicle.steer);
    this.playerCar.setDriver(!onFoot && this.state !== 'garage');
    if (this.state === 'garage' || onFoot) this.playerCar.setInside(false);
    if (onFoot) this.onFoot.applyToModel();

    // ---- world ---------------------------------------------------------
    if (!paused) {
      this.network.updateLights(this.clockTime);
      this.traffic.update(dt, this.vehicle);
      this.teleferik.update(dt);
      this.city.festival.update(dt, this.camera.position.x, this.camera.position.z);
      const focus = onFoot ? this.onFoot.position : this.vehicle.position;
      const v = this.vehicle.velocity;
      this.city.update(focus.x, focus.z, onFoot ? 0 : v.x, onFoot ? 0 : v.z, this.streamBudget, this.clockTime);
      this.pedestrians.update(dt, this.clockTime, focus, driving ? this.vehicle : null);
      this.effects.update(dt);
      settleDamage(3);
      this.topple.update(dt, this._bumper());
      this.rigid.update(dt, focus);
      this.brickRubble.update(dt, focus);
      this.apartmentDetail.update(focus.x, focus.z, dt);
      this._emitTyreEffects(dt);
      this.skyEnv.update(dt * this.clockScale, onFoot ? this.onFoot.position : this.vehicle.position);
      this.reflections.update(
        dt, onFoot ? this.onFoot.position : this.vehicle.position, this.skyEnv.hour
      );
      // The environment map gets checked before it is trusted, and again
      // every so often after. On a stack where it comes out broken the whole
      // world renders unlit, and that is not a thing to ship and hope about.
      if (this.reflections.target && !this.reflections.checked) {
        if (!this.reflections.selfTest(this.camera)) {
          this.hud?.showToast('Yansımalar bu cihazda çalışmadı, kapatıldı', 3.4);
        }
      }
      this._updateNight(dt);
      this._updateFlags();
    }

    // ---- camera --------------------------------------------------------
    if (this.state === 'garage') {
      // a slow walk round it, the car kept clear of whatever is written
      // over the picture: to the right of the title page, centred in the garage
      const page = this.menu.page;
      this._shift = damp(this._shift ?? 1, page === 'ana' ? 1 : 0, 4, dt);
      const L = this.vehicle.spec.length;
      const t = this.city.festival.heading + 0.75 + Math.sin(this.clockTime * 0.1) * 0.85;
      const r = 3.3 + L * (1.02 + this._shift * 0.18);
      const p = this.vehicle.position;
      const c = this.camera;
      c.position.set(p.x + Math.sin(t) * r, p.y + 1.25 + L * 0.06, p.z + Math.cos(t) * r);
      const wide = Math.min(1, c.aspect / 1.6);
      const off = this._shift * L * 0.42 * wide;
      c.lookAt(p.x - Math.cos(t) * off, p.y + 0.62 + this.vehicle.spec.cabinHeight * 0.15 - (1 - this._shift) * 0.12, p.z + Math.sin(t) * off);
      c.fov = c.aspect < 1 ? 66 : 42;
      c.near = 0.4;
      c.updateProjectionMatrix();
    } else if (onFoot) {
      // the camera trails behind whichever way the character is facing
      this.rig.orbitYaw = this.onFoot.yaw;
      this.rig.follow(dt, this.onFoot, this.ground);
    } else if (!paused) {
      this.rig.update(dt, this.vehicle, this.ground);
    }

    // ---- audio ---------------------------------------------------------
    if (onFoot) {
      // the engine is off; only the world is audible
      this.audio.update(this.vehicle, { throttle: 0, brake: 0, handbrake: false }, dt);
      this._updateAmbient(dt);
    } else if (driving) {
      this.audio.update(this.vehicle, input, dt);
      this._updateAmbient(dt);
      if (input.horn !== this._hornWas) {
        this.audio.horn(input.horn);
        this._hornWas = input.horn;
      }
    } else if (this._hornWas) {
      this.audio.horn(false);
      this._hornWas = false;
    }

    this.radio.duck(paused || this.state === 'garage');
    this.coop?.update(dt);
    this._updatePrompt();
    if (driving || onFoot) this._updateNav(dt); else document.getElementById('nav')?.classList.add('hidden');

    // ---- ui ------------------------------------------------------------
    if (driving || onFoot || paused) {
      this._whereAmI();
      this._placeT = (this._placeT ?? 0) - dt;
      if (this._placeT <= 0) { this._placeT = 0.2; this.hud.setPlace(this._streetName() || 'Keçiören', this._districtName()); }
      this.hud.update(dt, this.vehicle, {
        clock: this.skyEnv.clockText,
        fps: this.fps,
        msUpdate: this.msUpdate,
        msDraw: this.msDraw,
        calls: this.renderer.info.render.calls
      });
      if (this.state !== 'map') this.minimap.draw(dt, this);
      this._arrive();
    }
  }

  /** Clears the marker once you are on top of it. */
  _arrive() {
    const w = this.waypoint;
    if (!w || Math.hypot(w.x - this.me.x, w.z - this.me.z) > 24) return;
    this.setWaypoint(null);
    this.hud.showToast(w.name ? `Vardın: ${w.name}` : 'Vardın', 2.2);
    this.audio.blip(980, 0.16, 0.08);
  }

  /** Rubber and smoke from the driven wheels. */
  _emitTyreEffects(dt) {
    if (this.state !== 'driving') return;
    const v = this.vehicle;
    const spec = v.spec;
    const slip = v.slip;
    const speed = v.speed;
    if (slip < 0.16 || speed < 2.5) return;

    const sinY = Math.sin(v.yaw);
    const cosY = Math.cos(v.yaw);
    const rear = -spec.wheelBase / 2;
    const track = spec.width / 2 - spec.wheelWidth * 0.55;

    for (const sx of [-1, 1]) {
      const lx = sx * track;
      const x = v.position.x + cosY * lx + sinY * rear;
      const z = v.position.z - sinY * lx + cosY * rear;
      const y = this.ground.heightAt(x, z, v.position.y);

      if (v.onRoad) {
        this.effects.addSkid(
          `r${sx}`, x, y, z, sinY, cosY, spec.wheelWidth * 1.5, clamp(slip * 1.3, 0, 1)
        );
      }

      if (Math.random() < clamp(slip, 0, 1) * dt * 64) {
        const tint = v.onRoad ? [0.85, 0.85, 0.84] : [0.72, 0.64, 0.46];
        this.effects.emitSmoke(
          x + (Math.random() - 0.5) * 0.5,
          y + 0.25,
          z + (Math.random() - 0.5) * 0.5,
          (Math.random() - 0.5) * 2 - v.velocity.x * 0.08,
          0.5 + Math.random() * 0.7,
          (Math.random() - 0.5) * 2 - v.velocity.z * 0.08,
          0.6 + Math.random() * 0.5,
          0.9 + Math.random() * 0.7,
          tint
        );
      }
    }
  }

  /** Everything that switches on after dark. */
  _updateNight(dt) {
    const night = this.skyEnv.lightsOn;
    const on = this.headlightsManual === null ? night > 0.5 : this.headlightsManual;

    this.city.setNight(night);
    this.effects.smokeMat.uniforms.uLight.value = lerp(1.15, 0.1, night);
    // traffic lights and other cars
    this.traffic.setNight(night > 0.4);

    // player lights
    const main = on && this.mainBeam;
    const target = on ? (main ? 46 : 26) : 0;
    for (const beam of this.headBeams) {
      beam.intensity = damp(beam.intensity, target, 7, dt);
      beam.visible = beam.intensity > 0.05;
      // main beam looks further ahead and flattens out
      beam.angle = damp(beam.angle, main ? 0.36 : 0.46, 5, dt);
      beam.distance = main ? 165 : 105;
    }
    const pool = this.headlightPool.material.uniforms.uOpacity;
    pool.value = damp(pool.value, on ? (4.2 * night + 0.25) * (main ? 1.35 : 1) : 0, 6, dt);
    this.headlightPool.scale.z = damp(this.headlightPool.scale.z, main ? 62 : 40, 5, dt);
    this.headlightPool.position.z = this.headlightPool.scale.z * 0.5 + this.vehicle.spec.length * 0.42;
    this.playerCar.headMat.color.setScalar(on ? 1 : 0.33);

    const braking = this.input.state.brake > 0.05 && this.vehicle.forwardSpeed > 0.4;
    const tail = braking ? 1 : (on ? 0.55 : 0.22);
    this.playerCar.tailMat.color.setRGB(tail, tail * 0.14, tail * 0.11);
    this.playerCar.signMat.color.setScalar(lerp(0.42, 1, night));
  }

  _updateFlags() {
    const t = this.clockTime;
    for (const flag of this.landmarks.flagMeshes) {
      const pos = flag.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const wave = Math.sin(t * 3.2 + x * 1.6) * 0.16 * ((x + 1.8) / 3.6);
        pos.setZ(i, wave + Math.sin(t * 2.1 + y * 2.2) * 0.05 * ((x + 1.8) / 3.6));
      }
      pos.needsUpdate = true;
      flag.geometry.computeVertexNormals();
    }
  }
}

const game = new Game();
game.load().then(() => game.start());

// expose for quick tinkering in the console
window.kecioren = game;
// the transport on its own, so a room can be tried without a live service
window.kecioren.RtcTransport = RtcTransport;
