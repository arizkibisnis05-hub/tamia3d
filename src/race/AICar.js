const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Batas kecepatan per sample: tikungan (akselerasi lateral) + jarak pengereman. */
export function speedProfile(S, step, vmax = 82, aLat = 12, decel = 10) {
  const M = S.length, v = S.map((p, i) => {
    let d = S[(i + 4) % M].yaw - S[(i - 4 + M) % M].yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    return Math.min(vmax, Math.sqrt(aLat / Math.max(1e-4, Math.abs(d) / (8 * step))));
  });
  for (let k = 2 * M - 1; k >= 0; k--) { const i = k % M; v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % M] ** 2 + 2 * decel * step)); }
  return v;
}

/** Lawan AI mengikuti spline lintasan. `s` = jarak dari garis start (negatif saat di grid). */
export class AICar {
  constructor(track, profile, { name, skill, lane }, mesh) { Object.assign(this, { track, profile, name, skill, homeLane: lane, mesh }); this.reset(0, lane); }

  reset(back, lat) {
    this.s = -back; this.lane = lat; this.v = 0; this.time = null; this.lapStart = 0; this.best = null; this.lapsDone = 0; this.t = 0; this.place();
  }

  /** @param {number} gap jarak pemain dikurangi jarak AI (meter) untuk rubber-banding */
  update(dt, time, gap, laps) {
    const { track } = this, L = track.length, M = track.samples.length;
    const i = Math.floor((((this.s % L) + L) % L) / track.step) % M;
    const band = 1 + clamp(gap / 400, -0.1, 0.18);
    const target = this.profile[i] * this.skill * band;
    this.v += clamp(target - this.v, -16 * dt, 10 * band * (1 - this.v / 105) * dt);
    this.s += this.v * dt; this.t += dt;
    this.lane += clamp(this.homeLane + Math.sin(this.t * 0.4 + this.skill * 40) * 0.7 - this.lane, -dt, dt);
    if (this.time === null && this.s >= (this.lapsDone + 1) * L) {
      const lap = time - this.lapStart; this.best = this.best === null ? lap : Math.min(this.best, lap);
      this.lapStart = time; this.lapsDone++; if (this.lapsDone >= laps) this.time = time;
    }
    this.place();
  }

  place() {
    const { track } = this, S = track.samples, M = S.length, L = track.length;
    const u = (((this.s % L) + L) % L) / track.step, i = Math.floor(u) % M, f = u - Math.floor(u), a = S[i], b = S[(i + 1) % M];
    this.x = a.x + (b.x - a.x) * f + a.lx * this.lane; this.z = a.z + (b.z - a.z) * f + a.lz * this.lane;
    if (this.mesh) { this.mesh.position.set(this.x, a.y + (b.y - a.y) * f, this.z); this.mesh.rotation.set(Math.atan2(b.y - a.y, track.step), a.yaw, 0, 'YXZ'); }
  }
}
