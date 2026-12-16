import { fmt, LAPS } from '../race/RaceManager.js';

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** HUD balap: posisi, lap, timer, minimap, tachometer, nitro, drift, notifikasi. */
export class RaceHUD {
  constructor(root, samples) {
    this.root = root; this.cache = {}; this.tick = 0;
    root.innerHTML = `<div class="rh-pos race"><small>POSITION</small><b data-k="pos"></b><ol data-k="list"></ol></div>
      <div class="rh-time race"><small>LAP</small><b data-k="lap"></b><small>TIME</small><span data-k="time"></span><small>BEST</small><span data-k="best"></span></div>
      <canvas class="rh-map" width="200" height="200"></canvas><canvas class="rh-tach" width="240" height="240"></canvas>
      <div class="rh-nitro"><i></i><span>NITRO</span></div><div class="rh-drift" data-k="drift"></div>
      <div class="rh-count" data-k="count"></div><div class="rh-note" data-k="note" role="status"></div>`;
    const q = (s) => root.querySelector(s);
    this.map = q('.rh-map').getContext('2d'); this.tach = q('.rh-tach').getContext('2d'); this.nitro = q('.rh-nitro i');
    const xs = samples.map((p) => p.x), zs = samples.map((p) => p.z), x0 = Math.min(...xs), z0 = Math.min(...zs);
    const k = 180 / Math.max(Math.max(...xs) - x0, Math.max(...zs) - z0);
    this.pt = (x, z) => [10 + (x - x0) * k, 10 + (z - z0) * k];
    this.base = canvas(200, 200); const c = this.base.getContext('2d');
    c.beginPath(); samples.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...this.pt(p.x, p.z))); c.closePath();
    c.strokeStyle = '#dbe8f5'; c.lineWidth = 5; c.lineJoin = 'round'; c.stroke();
  }

  set(k, v) { if (this.cache[k] === v) return; this.cache[k] = v; this.root.querySelector(`[data-k="${k}"]`).innerHTML = v; }
  setMode(racing) { this.root.classList.toggle('free', !racing); this.set('note', ''); this.set('count', ''); this.set('drift', ''); this.noteT = this.driftT = this.goT = 0; }
  note(text, sec = 2) { this.set('note', text); this.noteT = sec; }
  drift(points) { this.set('drift', points ? `DRIFT COMBO!<b>+${points.toLocaleString('id-ID')}</b>` : ''); this.driftT = 0.3; }
  go() { this.set('count', 'GO!'); this.goT = 0.9; }

  update(dt, car, race, driftPoints) {
    if (driftPoints > 100) this.drift(Math.round(driftPoints / 100) * 100);
    if (this.noteT > 0 && (this.noteT -= dt) <= 0) this.set('note', '');
    if (this.driftT > 0 && (this.driftT -= dt) <= 0) this.set('drift', '');
    if (this.goT > 0 && (this.goT -= dt) <= 0) this.set('count', '');
    if ((this.tick += dt) < 1 / 30) return; this.tick = 0;
    const ph = car.physics, c = this.tach, A = Math.PI * 0.75, R = Math.PI * 1.5, r = Math.min(1, ph.rpm / 9000);
    c.clearRect(0, 0, 240, 240); c.fillStyle = 'rgba(5,9,18,.78)'; c.beginPath(); c.arc(120, 120, 116, 0, 7); c.fill();
    const arc = (a, b, col) => { c.strokeStyle = col; c.lineWidth = 10; c.beginPath(); c.arc(120, 120, 104, A + R * a, A + R * b); c.stroke(); };
    arc(0, 1, '#17243a'); arc(0, Math.min(r, 0.78), '#19b8ff'); if (r > 0.78) arc(0.78, r, '#ff2d3d');
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'italic 700 15px sans-serif';
    for (let n = 0; n <= 9; n++) { const a = A + (R * n) / 9; c.fillStyle = n >= 7 ? '#ff5560' : '#cfe0f0'; c.fillText(n, 120 + Math.cos(a) * 84, 120 + Math.sin(a) * 84); }
    c.fillStyle = '#fff'; c.font = 'italic 900 52px sans-serif'; c.fillText(ph.gearLabel, 120, 106);
    c.font = 'italic 900 46px sans-serif'; c.fillText(Math.round(ph.kmh), 120, 172); c.font = '700 13px sans-serif'; c.fillText('KM/H', 120, 208); c.fillText('RPM ×1000', 120, 66);
    this.nitro.style.height = ph.nitro + '%';
    const m = this.map; m.clearRect(0, 0, 200, 200); m.drawImage(this.base, 0, 0);
    const dot = (x, z, col, s) => { m.fillStyle = col; m.beginPath(); m.arc(...this.pt(x, z), s, 0, 7); m.fill(); };
    const racing = race.state !== 'idle';
    if (racing) race.ais.forEach((a) => dot(a.x, a.z, '#29c8ff', 5));
    dot(ph.pos.x, ph.pos.z, '#ff2d3d', 7);
    if (!racing) return;
    this.set('pos', `${race.position}<i>/4</i>`); this.set('lap', `${race.lap}<i>/${LAPS}</i>`);
    this.set('time', fmt(race.time)); this.set('best', fmt(race.records.bestLap));
    this.set('list', race.standings().map((s) => `<li class="${s.player ? 'me' : ''}">${s.name}</li>`).join(''));
    if (race.state === 'countdown') this.set('count', String(race.count));
  }
}
