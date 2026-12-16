export const LAPS = 3;
export const REWARDS = [15000, 10000, 8000, 6000];
const REC = 'tamia3d.records.v1';
export const fmt = (t) => t === null || t === undefined ? '--:--.---' : `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(3).padStart(6, '0')}`;

/** Aturan balapan (tanpa THREE): countdown, checkpoint berurutan, lap, posisi, hasil, rekor. */
export class RaceManager {
  constructor({ track, ais, storage }) {
    Object.assign(this, { track, ais }); this.state = 'idle';
    try { this.storage = storage || globalThis.localStorage; this.records = JSON.parse(this.storage.getItem(REC)) || {}; } catch (e) { this.records = {}; }
  }

  /** @param {Array<{x,z}>} grid slot start; pemain memakai slot ke-4. */
  start(grid) {
    const P = this.track.samples[0];
    this.ais.forEach((a, k) => { const dx = grid[k].x - P.x, dz = grid[k].z - P.z; a.reset(-(dx * P.tx + dz * P.tz), dx * P.lx + dz * P.lz); });
    this.state = 'countdown'; this.count = 3; this.clock = 1; this.time = 0;
    this.lap = 1; this.next = 1; this.last = 0; this.lapStart = 0; this.best = null; this.wrong = 0; this.warned = 0; this.results = null;
    this.index = this.track.samples.length - 6; this.position = 4;
  }

  stop() { this.state = 'idle'; }

  /** Spawn di checkpoint terakhir yang sah (tombol R). */
  respawn(grid) {
    if (this.lap === 1 && this.last === 0) return grid[3];
    const c = this.track.checkpoints[this.last]; return { position: { ...c.position }, yaw: c.yaw };
  }

  /** Jarak tempuh sah pemain dalam meter. */
  progress() {
    const M = this.track.samples.length, cp = this.track.checkpoints[this.last].index;
    let d = (this.index - cp + M) % M; if (d > M / 2) d -= M;
    d = Math.min(d, M / this.track.checkpoints.length + 8);
    return ((this.lap - 1) * M + cp + d) * this.track.step;
  }

  /** @param {{index:number|null, lateral:number, yaw:number, speed:number}} p */
  update(dt, p) {
    const ev = [];
    if (this.state === 'countdown') {
      this.clock -= dt;
      if (this.clock <= 0) { this.count--; this.clock += 1; if (this.count === 0) { this.state = 'racing'; ev.push({ type: 'go' }); } }
      return ev;
    }
    if (this.state !== 'racing' && this.state !== 'finished') return ev;
    this.time += dt;
    const mine = this.state === 'racing' ? this.progress() : this.track.length * LAPS;
    for (const a of this.ais) a.update(dt, this.time, mine - a.s, LAPS);
    if (this.state !== 'racing') return ev;
    const { samples: S, checkpoints: C } = this.track, M = S.length;
    this.warned = Math.max(0, this.warned - dt);
    if (p.index !== null && Math.abs(p.lateral) <= 7.5) {
      this.index = p.index;
      const at = (c) => (p.index - c.index + M) % M < 10;
      if (at(C[this.next])) {
        this.last = this.next; this.next = (this.next + 1) % C.length;
        if (this.last === 0) {
          const lt = this.time - this.lapStart; this.lapStart = this.time; this.best = this.best === null ? lt : Math.min(this.best, lt);
          if (this.lap === LAPS) return [...ev, this._finish()];
          this.lap++; ev.push({ type: 'lap', lap: this.lap, time: lt });
        } else ev.push({ type: 'cp', id: this.last });
      } else if (!this.warned && C.some((c) => c.id !== this.last && c.id !== this.next && at(c))) { this.warned = 3; ev.push({ type: 'missed' }); }
      const dir = -Math.sin(p.yaw) * S[p.index].tx - Math.cos(p.yaw) * S[p.index].tz;
      this.wrong = dir < -0.4 && p.speed > 5 ? this.wrong + dt : 0;
      if (this.wrong > 1.2) { this.wrong = -2; ev.push({ type: 'wrong' }); }
    }
    this.position = this.standings().findIndex((r) => r.player) + 1;
    return ev;
  }

  standings() {
    const rows = [{ name: 'TamiaPlayer', player: true, s: this.state === 'racing' ? this.progress() : this.track.length * LAPS, time: this.state === 'finished' ? this.finishTime : null },
      ...this.ais.map((a) => ({ name: a.name, s: a.s, time: a.time, best: a.best }))];
    return rows.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || b.s - a.s);
  }

  _finish() {
    this.state = 'finished'; this.finishTime = this.time;
    const total = this.track.length * LAPS;
    const rows = this.standings().map((r) => {
      if (r.player) return { ...r, lap: LAPS, best: this.best };
      const done = r.time !== null, avg = Math.max(30, r.s / this.time);
      return { ...r, lap: done ? LAPS : Math.max(1, Math.min(LAPS, Math.floor(r.s / this.track.length) + 1)), time: done ? r.time : this.time + (total - r.s) / avg };
    }).sort((a, b) => a.time - b.time);
    rows.forEach((r, i) => { r.credits = REWARDS[i]; });
    this.position = rows.findIndex((r) => r.player) + 1;
    const rec = this.records, newLap = !rec.bestLap || this.best < rec.bestLap;
    if (newLap) rec.bestLap = this.best;
    if (!rec.bestTime || this.time < rec.bestTime) rec.bestTime = this.time;
    try { this.storage.setItem(REC, JSON.stringify(rec)); } catch (e) { /* storage tidak tersedia */ }
    this.results = { rows, position: this.position, win: this.position === 1, time: this.time, best: this.best, reward: REWARDS[this.position - 1], newLap };
    return { type: 'finish', results: this.results };
  }
}
