import * as THREE from 'three';
import { clamp, damp, dampAngle, wrapAngle } from '../utils/MathUtils.js';
import { SupraGTRModel, DIMS } from './SupraGTRModel.js';
import { CarPhysics } from './CarPhysics.js';

const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false };
const rnd = (a, b) => a + Math.random() * (b - a);

/** Partikel Points 1 draw-call (asap ban, percikan, nitro): ukuran/alpha/warna per partikel. */
class Particles {
  constructor(scene, n = 260) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.age = new Float32Array(n).fill(9); this.life = new Float32Array(n).fill(1); this.grow = new Float32Array(n);
    this.a0 = new Float32Array(n); this.grav = new Float32Array(n); for (let k = 0; k < n; k++) this.pos[k * 3 + 1] = -999;
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } }, transparent: true, depthWrite: false, fog: false,
      vertexShader: 'attribute float aSize;attribute float aAlpha;attribute vec3 aColor;uniform float uScale;varying float vA;varying vec3 vC;void main(){vA=aAlpha;vC=aColor;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=aSize*uScale/max(0.1,-mv.z);gl_Position=projectionMatrix*mv;}',
      fragmentShader: 'varying float vA;varying vec3 vC;void main(){float d=length(gl_PointCoord-.5)*2.;float a=smoothstep(1.,.15,d)*vA;if(a<.003)discard;gl_FragColor=vec4(vC,a);}',
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5; this.points.name = 'car_particles';
    const v = new THREE.Vector2();
    this.points.onBeforeRender = (r, s, cam) => { r.getDrawingBufferSize(v); this.mat.uniforms.uScale.value = v.y / (2 * Math.tan((cam.fov * Math.PI) / 360)); };
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, size, grow, life, alpha, r, g, b, grav = 0) {
    const k = this.i, p = k * 3; this.i = (k + 1) % this.n;
    this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z; this.vel[p] = vx; this.vel[p + 1] = vy; this.vel[p + 2] = vz;
    this.col[p] = r; this.col[p + 1] = g; this.col[p + 2] = b; this.size[k] = size; this.grow[k] = grow; this.life[k] = life; this.a0[k] = alpha; this.age[k] = 0; this.grav[k] = grav;
  }

  update(dt) {
    for (let k = 0; k < this.n; k++) {
      if (this.age[k] >= this.life[k]) { if (this.alpha[k] !== 0) { this.alpha[k] = 0; this.pos[k * 3 + 1] = -999; } continue; }
      const p = k * 3, t = (this.age[k] += dt) / this.life[k], drag = Math.exp(-1.4 * dt);
      this.vel[p] *= drag; this.vel[p + 2] *= drag; this.vel[p + 1] = this.vel[p + 1] * drag - this.grav[k] * dt;
      this.pos[p] += this.vel[p] * dt; this.pos[p + 1] += this.vel[p + 1] * dt; this.pos[p + 2] += this.vel[p + 2] * dt;
      this.size[k] = Math.max(0.01, this.size[k] + this.grow[k] * dt);
      this.alpha[k] = this.a0[k] * Math.min(1, t * 8) * (1 - t) ** 1.5;
    }
    for (const a of ['position', 'aColor', 'aSize', 'aAlpha']) this.geo.attributes[a].needsUpdate = true;
  }

  dispose() { this.points.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}

/**
 * Perekat input → fisika → model (+ audio, partikel). Panggil `update(dt, input.state)` di fixed step.
 * `group` = Object3D mobil, `chaseTarget` = anchor kamera (yaw bercampur arah gerak saat drift).
 */
export class CarController {
  /** @param {{scene:THREE.Scene, world:object, assets?:object, audio?:object}} o */
  constructor({ scene, world, assets, audio = null }) {
    this.scene = scene; this.audio = audio;
    this.model = new SupraGTRModel(assets); this.physics = new CarPhysics(world);
    this.group = this.model.group; scene.add(this.group);
    this.chaseTarget = new THREE.Object3D(); scene.add(this.chaseTarget);
    this.particles = new Particles(scene); this.heat = 0; this._emit = { smoke: 0, nitro: 0 }; this.anchorYaw = 0;
  }

  get hud() { const p = this.physics; return { kmh: p.kmh, gear: p.gearLabel, nitro: p.nitro, rpm: p.rpm }; }

  /** Taruh mobil di spawn {position,yaw}. */
  reset(spawn) {
    this.physics.reset(spawn); this.heat = 0; this.anchorYaw = spawn.yaw || 0;
    this._apply(0); this.chaseTarget.position.copy(this.group.position); this.chaseTarget.rotation.set(0, this.anchorYaw, 0);
    this.model.setBrakeLights(false); this.model.setReverse(false); this.model.setNitro(0);
  }

  /** Satu langkah fixed. */
  update(dt, input) {
    const ph = this.physics, inp = input || IDLE;
    ph.step(dt, inp); this._apply(dt);
    const m = this.model, au = this.audio;
    m.setBrakeLights(ph.braking || ph.hb > 0.4); m.setReverse(ph.gear < 0 && ph.vLong < -0.2);
    m.setNitro(ph.nitroActive ? 1 : 0);
    this.heat = damp(this.heat, ph.braking ? clamp(Math.abs(ph.vLong) / 45, 0, 1) * Math.max(ph.brk, ph.thr) : 0, ph.braking ? 2 : 0.5, dt); m.setBrakeHeat(this.heat);
    this._effects(dt);
    if (au) {
      if (ph.shiftEvent) au.shift(ph.shiftEvent);
      if (ph.impact > 2) au.impact(ph.impact);
      au.update({ rpm: ph.rpm, throttle: ph.thr, speed: Math.abs(ph.vLong), squeal: ph.squeal, nitro: ph.nitroActive, limiter: ph.limiter });
    }
    this.particles.update(dt);
  }

  /** Terapkan state fisika ke transform model (posisi, yaw, body roll/pitch, roda). */
  _apply(dt) {
    const ph = this.physics, g = this.group, v = ph.visual, b = this.model.body;
    g.position.set(ph.pos.x, ph.pos.y, ph.pos.z); g.rotation.set(0, ph.yaw, 0);
    b.rotation.set(v.pitch, 0, v.roll);
    b.position.y = DIMS.bodyPivotY - (this.model.rideOffset || 0) + v.heave + Math.abs(v.pitch) * 1.1 + Math.abs(v.roll) * 0.5; // cegah splitter/skirt menembus tanah
    const R = DIMS.wheelRadius;
    this.model.wheels.forEach((w, i) => {
      const s = ph.wheels[i];
      w.pivot.position.y = R + clamp(s.dev, -0.12, 0.12) + (ph.air ? 0.06 : 0);
      w.pivot.rotation.y = w.front ? ph.steerAngle : 0;
      w.spin.rotation.x -= w.side * s.omega * dt;
    });
    // anchor kamera: yaw mobil dicampur arah gerak saat melaju (kamera tetap melihat ke arah lintasan saat drift)
    const vx = ph.vLong * ph.fwd.x + ph.vLat * ph.left.x, vz = ph.vLong * ph.fwd.z + ph.vLat * ph.left.z;
    let target = ph.yaw;
    if (ph.vLong > 6) target = ph.yaw + wrapAngle(Math.atan2(-vx, -vz) - ph.yaw) * 0.5;
    this.anchorYaw = dt > 0 ? dampAngle(this.anchorYaw, target, 7, dt) : target;
    this.chaseTarget.position.copy(g.position); this.chaseTarget.rotation.y = this.anchorYaw;
  }

  /** Asap ban (wheelspin/drift/handbrake), semburan nitro, percikan tabrakan. */
  _effects(dt) {
    const ph = this.physics, P = this.particles, e = this._emit, f = ph.fwd, l = ph.left, y = ph.pos.y + 0.12;
    const vx = ph.vLong * f.x + ph.vLat * l.x, vz = ph.vLong * f.z + ph.vLat * l.z;
    if (ph.smoke > 0.12 && Math.abs(ph.vLong) > 1 || ph.spinRatio > 0.05) {
      e.smoke += (20 + ph.smoke * 60) * dt;
      while (e.smoke >= 1) {
        e.smoke -= 1; const s = Math.random() < 0.5 ? -1 : 1, zb = -DIMS.rearZ, ht = DIMS.halfTrack;
        P.emit(ph.pos.x + f.x * zb + l.x * ht * s, y, ph.pos.z + f.z * zb + l.z * ht * s, vx * 0.25 + rnd(-0.6, 0.6), rnd(0.6, 1.5), vz * 0.25 + rnd(-0.6, 0.6),
          rnd(0.5, 0.8), rnd(1.4, 2.2), rnd(1.0, 1.6), 0.28 + ph.smoke * 0.3, 0.86, 0.87, 0.9, -0.1);
      }
    }
    if (ph.nitroActive) {
      e.nitro += 70 * dt;
      while (e.nitro >= 1) {
        e.nitro -= 1; const s = Math.random() < 0.5 ? -1 : 1, zb = -2.5;
        P.emit(ph.pos.x + f.x * zb + l.x * 0.5 * s, ph.pos.y + 0.4, ph.pos.z + f.z * zb + l.z * 0.5 * s, vx - f.x * 6 + rnd(-0.5, 0.5), rnd(-0.3, 0.5), vz - f.z * 6 + rnd(-0.5, 0.5), 0.22, 0.4, rnd(0.2, 0.4), 0.8, 0.35, 0.65, 1);
      }
    }
    if (ph.impact > 2.5) {
      const n = Math.min(18, 6 + Math.floor(ph.impact));
      for (let i = 0; i < n; i++) P.emit(ph.impactPoint.x, ph.pos.y + rnd(0.2, 0.8), ph.impactPoint.z, rnd(-5, 5), rnd(1.5, 5), rnd(-5, 5), 0.1, 0, rnd(0.3, 0.6), 1, 1, 0.65, 0.2, 14);
    }
  }

  dispose() { this.particles.dispose(); this.model.dispose(); this.chaseTarget.removeFromParent(); }
}
