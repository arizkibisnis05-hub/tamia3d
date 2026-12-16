import { clamp, damp, lerp, smoothstep } from '../utils/MathUtils.js';

/** Parameter default Supra GTR (SI: meter, kg, N, rad). Semua bisa di-override lewat konstruktor. */
export const CAR_PARAMS = {
  mass: 1400, inertia: 1900, a: 1.25, b: 1.30, wheelbase: 2.55, track: 1.80, wheelRadius: 0.34, cgHeight: 0.5,
  corneringFront: 120000, corneringRear: 130000, mu: 1.4, downforce: 1.1,
  cdA: 1.0, rolling: 0.016, brakeForce: 19000, brakeBias: 0.62, handbrakeForce: 11000,
  idleRpm: 950, redline: 7300, shiftUp: 6900, shiftDown: 3300, peakTorque: 790,
  ratios: [3.6, 2.19, 1.54, 1.19, 1.0, 0.84], reverseRatio: 3.3, finalDrive: 3.4, driveEff: 0.88,
  nitroForce: 6500, nitroDrain: 30, nitroRegen: 8, maxSteer: 0.62,
  collisionRadius: 0.95, collisionOffset: 1.45, restitution: 0.22,
};

const G = 9.81;
const sgn = (v) => (v < 0 ? -1 : 1);

/**
 * Fisika mobil arcade-realistis: model sepeda (slip angle + friction circle), mesin & gearbox otomatis,
 * rem + ABS, handbrake drift, nitro, suspensi visual (roll/pitch/heave), ikuti tanah, tabrakan.
 * Konvensi: maju = -Z, yaw + = kiri, vLong + = maju, vLat + = kiri. Tidak bergantung THREE.
 */
export class CarPhysics {
  /** @param {object} world WorldManager (getGroundHeight, getTrackInfo, collide, garage) */
  constructor(world, params = {}) {
    this.world = world; this.p = { ...CAR_PARAMS, ...params };
    this.wheels = [0, 1, 2, 3].map(() => ({ omega: 0, dev: 0 })); // 0 FL, 1 FR, 2 RL, 3 RR
    this.fwd = { x: 0, z: -1 }; this.left = { x: -1, z: 0 };
    this.visual = { pitch: 0, roll: 0, heave: 0 };
    this.reset({ position: { x: 0, y: 0, z: 0 }, yaw: 0 });
  }

  /** Taruh mobil di spawn {position,yaw}; semua kecepatan/gear/nitro direset. */
  reset(spawn) {
    const sp = spawn.position;
    this.pos = { x: sp.x, y: sp.y, z: sp.z }; this.yaw = spawn.yaw || 0;
    this.vLong = 0; this.vLat = 0; this.vVert = 0; this.yawRate = 0; this.air = false;
    this.rpm = this.p.idleRpm; this.gear = 1; this.shiftTimer = 0; this.shiftEvent = 0;
    this.thr = 0; this.brk = 0; this.steerAngle = 0; this.hb = 0; this.nitro = 100; this.nitroActive = false;
    this.ax = 0; this.ay = 0; this.spinRatio = 0; this.slipF = 0; this.slipR = 0; this.smoke = 0; this.squeal = 0;
    this.lockup = 0; this.impact = 0; this.impactPoint = { x: sp.x, z: sp.z }; this.drifting = false; this.driftAngle = 0;
    this.braking = false; this.driveCmd = 0; this.limiter = false; this.surface = 'road';
    this.susPitch = { x: 0, v: 0 }; this.susRoll = { x: 0, v: 0 }; this.susHeave = { x: 0, v: 0 };
    this._lastSpawn = spawn; this._axes();
    this._ground(); this.pos.y = this.groundY; this._tp = this.terrainPitch; this._tr = this.terrainRoll;
    this.visual.pitch = this._tp; this.visual.roll = this._tr; this.visual.heave = 0; this.landed = 0;
  }

  get speed() { return this.vLong; }
  get kmh() { return Math.abs(this.vLong) * 3.6; }
  get gearLabel() { return this.gear < 0 ? 'R' : Math.abs(this.vLong) < 0.5 && this.driveCmd === 0 ? 'N' : this.gear; }

  _axes() {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.fwd.x = -s; this.fwd.z = -c; this.left.x = -c; this.left.z = s;
  }

  /** Kurva torsi mesin (Nm) pada rpm. */
  torque(rpm) {
    const t = clamp(rpm / this.p.redline, 0, 1.05);
    let c = 0.45 + 0.55 * Math.sin((Math.PI / 2) * Math.min(1, t / 0.62));
    if (t > 0.62) c *= 1 - 0.28 * ((t - 0.62) / 0.38) ** 2;
    return this.p.peakTorque * c;
  }

  _wheelRpm(gear) {
    const r = gear < 0 ? this.p.reverseRatio : this.p.ratios[gear - 1];
    return (Math.abs(this.vLong) / this.p.wheelRadius) * r * this.p.finalDrive * 9.5493;
  }

  /** Permukaan: gesekan relatif & hambatan gelinding. */
  _surface(x, z) {
    const w = this.world;
    if (w.garage && w.garage.contains(x, z, 1)) return { id: 'garage', mu: 0.95, roll: 1 };
    const q = w.getTrackInfo ? w.getTrackInfo(x, z) : null;
    if (q && q.onRoad) return { id: 'road', mu: 1, roll: 1 };
    if (x > 3 && x < 73 && Math.abs(z - 30) < 5.5) return { id: 'apron', mu: 1, roll: 1 };
    return { id: 'grass', mu: 0.72, roll: 5 };
  }

  /** Tinggi tanah di 4 roda → y rata-rata, pitch/roll tanah, deviasi per roda. */
  _ground() {
    const p = this.p, w = this.world, f = this.fwd, l = this.left, ht = p.track / 2;
    const zf = p.a, zr = -p.b, h = [];
    for (const [zz, side] of [[zf, 1], [zf, -1], [zr, 1], [zr, -1]]) // FL, FR, RL, RR (side +1 = kiri)
      h.push(w.getGroundHeight(this.pos.x + f.x * zz + l.x * ht * side, this.pos.z + f.z * zz + l.z * ht * side));
    const hF = (h[0] + h[1]) / 2, hR = (h[2] + h[3]) / 2, hL = (h[0] + h[2]) / 2, hRt = (h[1] + h[3]) / 2, avg = (hF + hR) / 2;
    this.groundY = avg; this.groundH = h;
    this.terrainPitch = Math.atan2(hF - hR, p.wheelbase); this.terrainRoll = Math.atan2(hRt - hL, p.track);
    const pd = (hF - hR) / 2, rd = (hL - hRt) / 2;
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sF, sL], i) => { this.wheels[i].dev = h[i] - (avg + sF * pd + sL * rd); });
  }

  /**
   * Satu langkah fisika.
   * @param {number} dt detik (fixed 1/60)
   * @param {{steer:number,throttle:number,brake:number,handbrake:boolean,nitro:boolean}} inp
   */
  step(dt, inp) {
    const p = this.p, R = p.wheelRadius, L = p.wheelbase, m = p.mass;
    this.thr = damp(this.thr, inp.throttle, 16, dt); this.brk = damp(this.brk, inp.brake, 18, dt);
    this.shiftEvent = 0; this.impact = 0;
    const surf = this._surface(this.pos.x, this.pos.z); this.surface = surf.id;
    const mu = p.mu * surf.mu;

    // ---- kemudi (menyempit saat cepat + bantuan counter-steer drift)
    const sp = Math.abs(this.vLong);
    let tgt = -inp.steer * (p.maxSteer / (1 + (sp / 24) ** 2));
    if (this.vLong > 5) tgt += clamp(Math.atan2(this.vLat, this.vLong) * 0.6, -0.3, 0.3);
    tgt = clamp(tgt, -p.maxSteer, p.maxSteer);
    this.steerAngle = damp(this.steerAngle, tgt, Math.abs(tgt) > Math.abs(this.steerAngle) ? 10 : 14, dt);
    const dlt = this.steerAngle, cd = Math.cos(dlt), sd = Math.sin(dlt);

    // ---- perintah gas / rem / mundur
    let drive = 0, brake = 0;
    if (this.vLong > 0.8) { drive = this.thr; brake = this.brk; if (this.gear < 1) this.gear = 1; }
    else if (this.vLong < -0.8) { drive = -this.brk; brake = this.thr; this.gear = -1; }
    else if (this.brk > this.thr + 0.05) { drive = -this.brk; this.gear = -1; }
    else { drive = this.thr; if (this.gear < 1) this.gear = 1; }
    this.driveCmd = drive; this.braking = brake > 0.05 || (drive < 0 && this.vLong > 0.5);

    // ---- gearbox otomatis
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    if (this.gear >= 1 && this.shiftTimer === 0) {
      const wr = this._wheelRpm(this.gear);
      if (this.gear < 6 && wr >= p.shiftUp && this.thr > 0.2) { this.gear++; this.shiftTimer = 0.26; this.shiftEvent = 1; }
      else if (this.gear > 1 && wr < p.shiftDown && this._wheelRpm(this.gear - 1) < p.redline * 0.92) { this.gear--; this.shiftTimer = 0.18; this.shiftEvent = -1; }
    }
    // ---- rpm
    const wrpm = this._wheelRpm(this.gear || 1), clutch = 1 - smoothstep(3, 9, sp);
    let rt = Math.max(p.idleRpm, wrpm);
    rt = Math.max(rt, lerp(rt, p.idleRpm + (p.redline - p.idleRpm) * 0.6 * Math.abs(drive), clutch));
    if (this.spinRatio > 0) rt = Math.max(rt, wrpm * (1 + this.spinRatio * 0.5));
    if (this.shiftTimer > 0.05) rt = Math.max(p.idleRpm, rt * 0.82);
    this.rpm = damp(this.rpm, rt, rt > this.rpm ? 22 : 9, dt);
    this.limiter = this.rpm > p.redline - 60; if (this.limiter) this.rpm = p.redline - 120 + Math.random() * 60;

    // ---- nitro
    const nOn = inp.nitro && this.nitro > 0 && this.vLong > 4 && drive > 0.05;
    this.nitroActive = nOn;
    this.nitro = clamp(this.nitro + (nOn ? -p.nitroDrain : p.nitroRegen) * dt, 0, 100);

    // ---- gaya penggerak
    const ratio = this.gear < 0 ? p.reverseRatio : p.ratios[Math.max(1, this.gear) - 1];
    let T = this.torque(this.rpm) * Math.abs(drive);
    if (this.shiftTimer > 0.1 || this.limiter) T = 0;
    let Fdrive = Math.sign(drive) * (T * ratio * p.finalDrive * p.driveEff) / R;
    if (nOn) Fdrive += p.nitroForce * (1 - 0.35 * clamp(sp / 90, 0, 1));

    // ---- beban sumbu (transfer bobot + downforce) & batas traksi
    const v2 = this.vLong * this.vLong, down = p.downforce * v2;
    const Fzf = Math.max(1500, (m * G * p.b) / L - (m * this.ax * p.cgHeight) / L + down * 0.4);
    const Fzr = Math.max(1500, (m * G * p.a) / L + (m * this.ax * p.cgHeight) / L + down * 0.6);
    const Lf = mu * Fzf, Lr = mu * Fzr, sl = sgn(this.vLong) * clamp(Math.abs(this.vLong) / 0.5, 0, 1);
    this.hb = damp(this.hb, inp.handbrake ? 1 : 0, inp.handbrake ? 12 : 3.5, dt);

    // rem + ABS
    const Fb = brake * p.brakeForce;
    const Fbf = Math.min(Fb * p.brakeBias, 0.85 * Lf), Fbr = Math.min(Fb * (1 - p.brakeBias), 0.85 * Lr);
    // roda belakang: penggerak, wheelspin, handbrake
    let Fxr = Fdrive;
    this.spinRatio = Math.abs(Fdrive) > Lr ? clamp(Math.abs(Fdrive) / Lr - 1, 0, 2) : 0;
    if (this.spinRatio > 0) Fxr = Math.sign(Fdrive) * Lr * 0.9;
    const hbF = this.hb * Math.min(p.handbrakeForce, Lr * 0.9) * clamp(sp / 2, 0, 1);
    Fxr = clamp(Fxr - sl * (Fbr + hbF), -Lr, Lr);
    const Fxf = -sl * Fbf;
    this.lockup = Math.max(0, Fb / (p.brakeForce) - 0.85) * 3 * clamp(sp / 8, 0, 1);

    // ---- gaya lateral (slip angle + friction circle)
    const vden = Math.max(sp, 2), r = this.yawRate;
    const af = ((this.vLat + p.a * r) - this.vLong * Math.tan(dlt)) / vden;
    const ar = (this.vLat - p.b * r) / vden;
    const tire = (al, C, Fmax) => -Fmax * Math.tanh((C * al) / Fmax) * (1 - 0.18 * smoothstep(0.12, 0.45, Math.abs(al)));
    const Fmf = Math.max(0.2 * Lf, Math.sqrt(Math.max(0, Lf * Lf - Fxf * Fxf)));
    const Fmr = Math.max(0.18 * Lr, Math.sqrt(Math.max(0, Lr * Lr - Fxr * Fxr))) * lerp(1, 0.28, this.hb);
    const Fyf = tire(af, p.corneringFront, Fmf), Fyr = tire(ar, p.corneringRear, Fmr);
    this.slipF = smoothstep(0.05, 0.3, Math.abs(af)); this.slipR = smoothstep(0.05, 0.3, Math.abs(ar));

    // ---- gaya lain
    const slope = clamp((this.groundH[0] + this.groundH[1] - this.groundH[2] - this.groundH[3]) / 2 / L, -0.4, 0.4);
    const Fres = -0.6 * p.cdA * this.vLong * Math.abs(this.vLong) - sl * p.rolling * surf.roll * m * G - m * G * slope;
    const Fnx = Fxf * cd - Fyf * sd, Fny = Fyf * cd + Fxf * sd;
    this.ax = (Fxr + Fnx + Fres) / m; this.ay = (Fny + Fyr) / m;

    // ---- integrasi (2 substep)
    const n = 2, h = dt / n, prevV = this.vLong;
    for (let i = 0; i < n; i++) {
      const vl = this.vLong;
      this.vLong += (this.ax + this.vLat * this.yawRate) * h;
      this.vLat += (this.ay - vl * this.yawRate) * h;
      this.yawRate += ((p.a * Fny - p.b * Fyr) / p.inertia - this.yawRate * 1.1) * h;
      const low = 1 - smoothstep(1, 5, Math.abs(this.vLong));
      if (low > 0) {
        const k = Math.min(1, 10 * h) * low;
        this.vLat = lerp(this.vLat, 0, k); this.yawRate = lerp(this.yawRate, (this.vLong * Math.tan(dlt)) / L, k);
      }
      if (surf.id === 'grass') this.vLat = damp(this.vLat, 0, 1.2, h);
      this.yaw += this.yawRate * h; this._axes();
      this.pos.x += (this.vLong * this.fwd.x + this.vLat * this.left.x) * h;
      this.pos.z += (this.vLong * this.fwd.z + this.vLat * this.left.z) * h;
    }
    if (prevV * this.vLong < 0 && Math.abs(drive) < 0.05) this.vLong = 0;
    if (Math.abs(this.vLong) < 0.6 && this.thr < 0.05 && this.brk < 0.05) this.vLong *= 1 - Math.min(1, 8 * dt);

    // ---- tabrakan, tanah, suspensi
    this._collide();
    this._vertical(dt);
    this._suspension(dt, surf);

    // ---- keluaran untuk visual/audio
    const slipAng = Math.atan2(Math.abs(this.vLat), Math.max(Math.abs(this.vLong), 1));
    this.driftAngle = Math.atan2(this.vLat, Math.max(this.vLong, 1));
    this.drifting = sp > 6 && slipAng > 0.2;
    this.smoke = clamp(Math.max(this.spinRatio * 0.8, this.drifting ? 0.35 + slipAng : 0, this.hb * clamp(sp / 12, 0, 1), this.lockup), 0, 1);
    this.squeal = clamp(Math.max(this.slipF, this.slipR) * clamp(sp / 8, 0, 1) + this.lockup + this.spinRatio * 0.5, 0, 1);
    const wf = this.vLong / R, spin = Math.sign(drive || 1) * this.spinRatio * 30;
    this.wheels[0].omega = this.wheels[1].omega = wf * (1 - Math.min(1, this.lockup));
    this.wheels[2].omega = this.wheels[3].omega = (wf + spin) * (1 - this.hb);
    if (!Number.isFinite(this.pos.x + this.pos.y + this.pos.z + this.yaw + this.vLong + this.vLat) || this.pos.y < -40) this.reset(this._lastSpawn);
  }

  /** Tabrakan 2 lingkaran (depan & belakang) dengan world.collide; pantulan + torsi yaw. */
  _collide() {
    const p = this.p, w = this.world;
    for (const s of [p.collisionOffset, -p.collisionOffset]) {
      const q = { x: this.pos.x + this.fwd.x * s, z: this.pos.z + this.fwd.z * s }, bx = q.x, bz = q.z;
      const hit = w.collide(q, p.collisionRadius);
      if (!hit || !hit.hit) continue;
      const dx = q.x - bx, dz = q.z - bz; this.pos.x += dx; this.pos.z += dz;
      let nx = hit.nx, nz = hit.nz;
      if (dx * nx + dz * nz < 0) { nx = -nx; nz = -nz; }
      let vx = this.vLong * this.fwd.x + this.vLat * this.left.x, vz = this.vLong * this.fwd.z + this.vLat * this.left.z;
      const vn = vx * nx + vz * nz;
      if (vn >= 0) continue;
      const J = -(1 + p.restitution) * vn; vx += J * nx; vz += J * nz;
      const tx = -nz, tz = nx, vt = vx * tx + vz * tz; vx -= vt * tx * 0.12; vz -= vt * tz * 0.12;
      this.vLong = vx * this.fwd.x + vz * this.fwd.z; this.vLat = vx * this.left.x + vz * this.left.z;
      const rx = this.fwd.x * s, rz = this.fwd.z * s;
      this.yawRate = clamp(this.yawRate + clamp(((rz * nx - rx * nz) * J * p.mass * 0.7) / p.inertia, -1.2, 1.2), -3, 3);
      if (-vn > this.impact) { this.impact = -vn; this.impactPoint = { x: q.x - nx * p.collisionRadius, z: q.z - nz * p.collisionRadius }; }
    }
    this._axes();
  }

  /** Ikuti tanah (tidak menembus lantai), lompatan di puncak tanjakan, pendaratan. */
  _vertical(dt) {
    this._ground();
    const gy = this.groundY, yb = this.pos.y + this.vVert * dt - 0.5 * G * dt * dt;
    if (yb > gy + 0.02) { this.pos.y = yb; this.vVert -= G * dt; this.air = true; this.landed = 0; }
    else {
      this.landed = this.air ? -this.vVert : 0;
      this.vVert = clamp((gy - this.pos.y) / dt, -25, 25); this.pos.y = gy; this.air = false;
      if (this.landed > 3) this.impact = Math.max(this.impact, this.landed * 0.4);
    }
    if (this.pos.y < gy) this.pos.y = gy;
  }

  /** Pegas-peredam visual: pitch (squat/dive), roll (kemiringan tikungan), heave (pendaratan). */
  _suspension(dt, surf) {
    const spring = (s, target, k, c) => { s.v += (k * (target - s.x) - c * s.v) * dt; s.x += s.v * dt; };
    spring(this.susPitch, clamp(this.ax * 0.0055, -0.05, 0.05), 120, 15);
    spring(this.susRoll, clamp(-this.ay * 0.0065, -0.09, 0.09), 110, 13);
    const heaveT = this.air ? 0.03 : surf.id === 'grass' ? Math.sin(performance.now() * 0.03) * 0.006 : 0;
    if (this.landed > 3) this.susHeave.v -= this.landed * 0.15;
    spring(this.susHeave, heaveT, 160, 14);
    this._tp = damp(this._tp, this.terrainPitch, 20, dt); this._tr = damp(this._tr, this.terrainRoll, 20, dt);
    this.visual.pitch = this._tp + this.susPitch.x; this.visual.roll = this._tr + this.susRoll.x;
    this.visual.heave = clamp(this.susHeave.x, -0.12, 0.08);
  }
}
