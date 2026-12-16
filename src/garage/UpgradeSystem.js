export const MAX_LEVEL = 5;
/** [id, nama, biaya dasar, keterangan] */
export const PARTS = [
  ['turbo', 'Turbo', 3000, 'Torsi dan tenaga naik'], ['intercooler', 'Intercooler', 1500, 'Udara masuk lebih dingin'],
  ['ecu', 'ECU', 2000, 'Torsi naik, shift lebih tinggi'], ['exhaust', 'Exhaust', 1200, 'Aliran buang lebih lega'],
  ['intake', 'Intake', 1000, 'Napas mesin lebih lega'], ['piston', 'Piston & Rod', 2500, 'Torsi lebih besar'],
  ['gearbox', 'Girboks', 2200, 'Rugi tenaga kecil, shift cepat'], ['tire', 'Ban', 1500, 'Grip naik'],
  ['suspension', 'Suspensi', 1600, 'Stabil di tikungan, lebih ceper'], ['brake', 'Rem', 1400, 'Jarak rem lebih pendek'],
  ['nitro', 'Nitro', 1800, 'Dorongan kuat dan tahan lama'], ['bodykit', 'Body Kit', 2000, 'Downforce naik, drag turun'],
].map(([id, name, cost, desc]) => ({ id, name, cost, desc }));

/** Parameter fisika (override CAR_PARAMS) untuk satu set level. */
export function paramsFor(levels) {
  const n = (id) => (levels[id] || 1) - 1;
  return {
    peakTorque: 575 + n('turbo') * 28 + n('intercooler') * 10 + n('ecu') * 12 + n('exhaust') * 7 + n('intake') * 6 + n('piston') * 10,
    shiftUp: 6700 + n('ecu') * 80, driveEff: 0.85 + n('gearbox') * 0.015, finalDrive: 3.4 + n('gearbox') * 0.03,
    mu: 1.22 + n('tire') * 0.065 + n('suspension') * 0.02,
    corneringFront: 120000 * (0.94 + n('suspension') * 0.04), corneringRear: 130000 * (0.94 + n('suspension') * 0.04),
    brakeForce: 14000 + n('brake') * 1800,
    nitroForce: 4500 + n('nitro') * 1000, nitroDrain: 34 - n('nitro') * 3,
    downforce: 0.9 + n('bodykit') * 0.12, cdA: 1.02 - n('bodykit') * 0.02,
    mass: 1420 - n('bodykit') * 8 - n('piston') * 5,
  };
}

/** Angka tampilan (estimasi arcade dari parameter fisika). */
export function statsFor(levels) {
  const p = paramsFor(levels), hp = p.peakTorque * 0.944 * (p.driveEff / 0.88);
  const top = Math.cbrt((hp * 746 * 0.88) / (0.6 * p.cdA)) * 3.6 * 1.03;
  const accel = 2.8 * (721 / p.peakTorque) ** 0.6 * (1.38 / p.mu) ** 0.7 * (p.mass / 1400);
  const decel = Math.min((p.brakeForce * 0.81) / p.mass, p.mu * 9.81 * 0.85);
  return { hp: Math.round(hp), torque: Math.round(p.peakTorque), top: Math.round(top), accel: +accel.toFixed(2), grip: +(p.mu * 0.83).toFixed(2), brake: Math.round(771.6 / (2 * decel)) };
}

export class UpgradeSystem {
  constructor(save) { this.save = save; this.listeners = []; }
  get credits() { return this.save.data.credits; }
  get paint() { return this.save.data.paint; }
  get levels() { return { ...this.save.data.levels }; }
  level(id) { return this.save.data.levels[id] || 1; }
  cost(id) { const p = PARTS.find((x) => x.id === id); return !p || this.level(id) >= MAX_LEVEL ? null : p.cost * this.level(id); }
  getStats(levels = this.levels) { return statsFor(levels); }
  getParams() { return paramsFor(this.levels); }
  onChange(fn) { this.listeners.push(fn); }
  _commit() { this.save.save(); this.listeners.forEach((f) => f(this)); }
  /** @returns {'ok'|'max'|'poor'} */
  upgrade(id) {
    const c = this.cost(id);
    if (c === null) return 'max';
    if (c > this.credits) return 'poor';
    this.save.data.credits -= c; this.save.data.levels[id] += 1; this._commit(); return 'ok';
  }
  addCredits(n) { if (Number.isFinite(n) && n > 0) { this.save.data.credits += Math.floor(n); this._commit(); } }
  setPaint(hex) { this.save.data.paint = hex; this._commit(); }
  reset() { this.save.reset(); this._commit(); }
  /** Terapkan ke CarController. */
  applyTo(car) { Object.assign(car.physics.p, this.getParams()); car.model.setPaint(this.paint); }
}
