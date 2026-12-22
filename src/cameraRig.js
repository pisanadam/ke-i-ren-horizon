import * as THREE from 'three';
import { damp, dampAngle, clamp, lerp } from './util/math.js';
import { viewPoints } from './vehicles/carModel.js';

const UP = new THREE.Vector3(0, 1, 0);

export const CAMERA_MODES = [
  { id: 'chase', label: 'Takip' },
  { id: 'far', label: 'Geniş' },
  { id: 'cockpit', label: 'Kokpit' },
  { id: 'hood', label: 'Kaput' },
  { id: 'bumper', label: 'Tampon' },
  { id: 'orbit', label: 'Serbest' },
  { id: 'top', label: 'Kuşbakışı' }
];

/**
 * Chase camera with a spring, plus cockpit, orbit and top-down variants.
 * The orbit mode is mouse-driven; the rest follow the car.
 */
export class CameraRig {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.modeIndex = 0;
    this.pos = new THREE.Vector3(0, 10, -20);
    this.look = new THREE.Vector3();
    this.yaw = 0;
    this.orbitYaw = 0;
    this.orbitPitch = 0.42;
    this.orbitDist = 14;
    this.shake = 0;
    /** The car on the screen, for the view from its seat. */
    this.car = null;
    this.back = 7;
    this.rise = 2;
    this._t = 0;
    this._tmp = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._dragging = false;

    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this._dragging = true;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      dom.setPointerCapture?.(e.pointerId);
    });
    dom.addEventListener('pointerup', (e) => {
      this._dragging = false;
      dom.releasePointerCapture?.(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this._dragging) return;
      const dx = e.clientX - this._lastX;
      const dy = e.clientY - this._lastY;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      this.orbitYaw -= dx * 0.005;
      this.orbitPitch = clamp(this.orbitPitch + dy * 0.004, -0.25, 1.3);
      if (this.mode.id !== 'orbit') this.setMode('orbit');
    });
    dom.addEventListener('wheel', (e) => {
      this.orbitDist = clamp(this.orbitDist + e.deltaY * 0.02, 5, 90);
      e.preventDefault();
    }, { passive: false });
  }

  get mode() {
    return CAMERA_MODES[this.modeIndex];
  }

  setMode(id) {
    const i = CAMERA_MODES.findIndex((m) => m.id === id);
    if (i >= 0) this.modeIndex = i;
  }

  next() {
    this.modeIndex = (this.modeIndex + 1) % CAMERA_MODES.length;
    return this.mode;
  }

  addShake(amount) {
    this.shake = Math.min(1, this.shake + amount);
  }

  /**
   * Third-person chase for a walking character. Much closer in than the car
   * camera, and it orbits with the mouse rather than snapping behind.
   */
  follow(dt, actor, ground) {
    const p = actor.position;
    this.yaw = dampAngle(this.yaw, this.orbitYaw ?? this.yaw, 9, dt);
    const dist = 4.2;
    const height = 1.7;
    const dx = p.x - Math.sin(this.yaw) * dist;
    const dz = p.z - Math.cos(this.yaw) * dist;
    const groundY = ground.heightAt(dx, dz);
    const desiredY = Math.max(p.y, groundY) + height;

    this.pos.x = damp(this.pos.x, dx, 9, dt);
    this.pos.y = damp(this.pos.y, desiredY, 8, dt);
    this.pos.z = damp(this.pos.z, dz, 9, dt);
    const camGround = ground.heightAt(this.pos.x, this.pos.z) + 0.8;
    if (this.pos.y < camGround) this.pos.y = camGround;

    this.camera.position.copy(this.pos);
    this.camera.lookAt(p.x, p.y + 1.35, p.z);
  }

  snapToActor(actor) {
    this.orbitYaw = actor.yaw;
    this.yaw = actor.yaw;
    this.pos.set(
      actor.position.x - Math.sin(this.yaw) * 4.2,
      actor.position.y + 1.7,
      actor.position.z - Math.cos(this.yaw) * 4.2
    );
  }

  update(dt, vehicle, ground) {
    const spec = vehicle.spec;
    const p = vehicle.position;
    const speed = vehicle.speed;
    const mode = this.mode.id;

    const sinY = Math.sin(vehicle.yaw);
    const cosY = Math.cos(vehicle.yaw);

    const eye = mode === 'cockpit' ? this.car?.eye : null;
    this.car?.setInside(!!eye);
    this.camera.near = eye ? 0.14 : 0.4;

    if (eye) {
      // sat in it: every lean and pitch of the body comes along
      const root = this.car.bodyRoot;
      root.updateWorldMatrix(true, false);
      this.camera.position.set(eye.x, eye.y, eye.z);
      root.localToWorld(this.camera.position);
      // the head turns into the corner a little, as it does
      this.peek = damp(this.peek ?? 0, -vehicle.steer * 0.5, 5, dt);
      this._target.set(eye.x + Math.sin(this.peek) * 20, eye.y - 1.7, eye.z + Math.cos(this.peek) * 20);
      root.localToWorld(this._target);
      this.camera.up.set(0, 1, 0).transformDirection(root.matrixWorld).lerp(UP, 0.5).normalize();
      this.camera.lookAt(this._target);
      this.camera.up.copy(UP);
      this._lens(lerp(62, 74, clamp(speed / 60, 0, 1)), dt);
      this._applyShake(dt, speed);
      return;
    }

    if (mode === 'hood' || mode === 'bumper' || mode === 'cockpit') {
      const at = viewPoints(spec)[mode === 'bumper' ? 'bumper' : 'hood'];
      this.camera.position.set(p.x + sinY * at.z, p.y + at.y + Math.sin(-vehicle.pitch) * at.z, p.z + cosY * at.z);
      const lookAhead = 26;
      this._target.set(
        p.x + sinY * (at.z + lookAhead),
        this.camera.position.y + Math.sin(-vehicle.pitch) * lookAhead - 1.1,
        p.z + cosY * (at.z + lookAhead)
      );
      this.camera.lookAt(this._target);
      this.camera.rotateZ(-vehicle.roll * 0.5 - vehicle.bodyRoll * 0.8);
      this._lens(lerp(62, 80, clamp(speed / 60, 0, 1)), dt);
      this._applyShake(dt, speed);
      return;
    }

    if (mode === 'top') {
      const h = 58 + speed * 0.9;
      this.camera.position.set(p.x, p.y + h, p.z - 0.01);
      this.camera.lookAt(p.x, p.y, p.z);
      this.camera.fov = 55;
      this.camera.updateProjectionMatrix();
      return;
    }

    if (mode === 'orbit') {
      const d = this.orbitDist;
      const cp = Math.cos(this.orbitPitch);
      this._target.set(
        p.x + Math.sin(this.orbitYaw) * cp * d,
        p.y + Math.sin(this.orbitPitch) * d + 1.5,
        p.z + Math.cos(this.orbitYaw) * cp * d
      );
      const minY = ground.heightAt(this._target.x, this._target.z) + 1.5;
      this._target.y = Math.max(this._target.y, minY);
      this.camera.position.lerp(this._target, 1 - Math.exp(-9 * dt));
      this.camera.lookAt(p.x, p.y + 1, p.z);
      this.camera.fov = 55;
      this.camera.updateProjectionMatrix();
      return;
    }

    // ---- chase / far -----------------------------------------------------
    // Close and low, the car a good third of the picture. The camera hangs
    // off the car, not off a point in the world chasing it, so it stays that
    // close at any speed; what is damped is the angle, the rise and the slack
    // the car pulls out of it when it takes off.
    const far = mode === 'far';
    const roof = viewPoints(spec).roof;
    const speedT = clamp(speed / 55, 0, 1);
    const pull = clamp(((speed - (this._was ?? speed)) / Math.max(dt, 1e-3)) * 0.045, -0.5, 0.8);
    this._was = speed;
    const dist = (far ? 6.6 : 3.3) + spec.length * 0.62 + speedT * (far ? 1.6 : 0.5) + pull;
    const height = (far ? 1.9 : 0.72) + roof * 0.88 - speedT * 0.12;

    // aim slightly into the direction of travel so drifts read well
    const velYaw = speed > 4 ? Math.atan2(vehicle.velocity.x, vehicle.velocity.z) : vehicle.yaw;
    const blended = vehicle.yaw + clamp(Math.atan2(
      Math.sin(velYaw - vehicle.yaw), Math.cos(velYaw - vehicle.yaw)
    ), -1.1, 1.1) * 0.42;
    this.yaw = dampAngle(this.yaw, blended, 5.5 + speedT * 3, dt);

    this.back = damp(this.back, dist, 4, dt);
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    this.pos.x = p.x - sy * this.back;
    this.pos.z = p.z - cy * this.back;
    const groundY = ground.heightAt(this.pos.x, this.pos.z, p.y + 1);
    // up a hill the road falls away behind: follow it down part of the way
    const under = groundY > p.y ? groundY : lerp(p.y, groundY, 0.45);
    this.rise = damp(this.rise, under + height - p.y, 6, dt);
    this.pos.y = Math.max(p.y + this.rise, groundY + 0.65);
    this.camera.position.copy(this.pos);

    const lookAhead = 3 + speedT * 5;
    const aheadY = ground.heightAt(p.x + sy * 9, p.z + cy * 9, p.y + 1);
    this.nod = damp(this.nod ?? 0, clamp(aheadY - p.y, -2.2, 2.2) * 0.3, 4, dt);
    this.look.set(p.x + sy * lookAhead, p.y + roof * 0.78 + this.nod, p.z + cy * lookAhead);
    this.camera.lookAt(this.look);
    this._lens(lerp(56, 78, speedT ** 0.8), dt);
    this._applyShake(dt, speed);
  }

  /** Field of view, eased: going fast opens the picture out. */
  _lens(fov, dt) {
    this.camera.fov = damp(this.camera.fov, fov, 5, dt);
    this.camera.updateProjectionMatrix();
  }

  _applyShake(dt, speed = 0) {
    // the road coming up through the car, from about a hundred on
    const buzz = this.steady ? 0 : clamp((speed - 28) / 45, 0, 1) ** 1.5 * 0.0016;
    if (buzz > 0) {
      this._t += dt;
      this.camera.rotateX(Math.sin(this._t * 61) * buzz + Math.sin(this._t * 37 + 1) * buzz * 0.7);
      this.camera.rotateZ(Math.sin(this._t * 47 + 2) * buzz * 0.8);
    }
    if (this.shake <= 0.001) {
      this.shake = 0;
      return;
    }
    const s = this.shake * 0.14;
    this.camera.position.x += (Math.random() - 0.5) * s;
    this.camera.position.y += (Math.random() - 0.5) * s;
    this.camera.position.z += (Math.random() - 0.5) * s;
    this.shake = damp(this.shake, 0, 6, dt);
  }

  snapTo(vehicle) {
    const spec = vehicle.spec;
    this.yaw = vehicle.yaw;
    this.back = 3.3 + spec.length * 0.62;
    this.rise = 0.72 + viewPoints(spec).roof * 0.88;
    this._was = vehicle.speed;
    this.nod = 0;
    const p = vehicle.position;
    this.pos.set(p.x - Math.sin(this.yaw) * this.back, p.y + this.rise, p.z - Math.cos(this.yaw) * this.back);
    this.look.set(p.x, p.y + 1, p.z);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }
}
