const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * Audio prosedural Web Audio (tanpa file): mesin 6-silinder per RPM, turbo, blow-off, decit ban,
 * nitro, pergantian gigi, benturan. AudioContext dibuat/di-resume saat gesture pertama pengguna.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null; this.ready = false; this.muted = false; this.volume = 0.6; this.active = false; this._lastThr = 0;
    this._unlock = this._unlock.bind(this);
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, this._unlock, { passive: true });
  }

  _unlock() {
    if (!this.ctx) { try { this._build(); } catch (e) { this.ctx = null; return; } }
    if (this.ctx && this.ctx.state === 'suspended' && this.active) this.ctx.resume();
  }

  _noiseBuffer(sec = 2) {
    const c = this.ctx, b = c.createBuffer(1, c.sampleRate * sec, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  _curve(k) {
    const n = 256, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
    return c;
  }

  _build() {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(), noise = this._noiseBuffer();
    this.master = c.createGain(); this.master.gain.value = 0; this.master.connect(c.destination);
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6; comp.connect(this.master); this.bus = comp;
    const loop = () => { const s = c.createBufferSource(); s.buffer = noise; s.loop = true; s.start(); return s; };
    // mesin: osilator ganda + sub, lewat waveshaper & lowpass
    this.osc = [['sawtooth', 1], ['square', 2], ['sine', 0.5], ['sawtooth', 3.02]].map(([type, mul]) => {
      const o = c.createOscillator(), g = c.createGain(); o.type = type; o.connect(g); o.start(); return { o, g, mul };
    });
    this.oscGain = [0.34, 0.12, 0.45, 0.07];
    this.shaper = c.createWaveShaper(); this.shaper.curve = this._curve(6); this.shaper.oversample = '2x';
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = 1.2;
    this.engGain = c.createGain(); this.engGain.gain.value = 0;
    this.osc.forEach((x) => x.g.connect(this.shaper)); this.shaper.connect(this.lp); this.lp.connect(this.engGain); this.engGain.connect(this.bus);
    // intake / hembusan
    this.intake = c.createBiquadFilter(); this.intake.type = 'bandpass'; this.intake.Q.value = 0.8; this.intakeGain = c.createGain(); this.intakeGain.gain.value = 0;
    const n1 = loop(); n1.connect(this.intake); this.intake.connect(this.intakeGain); this.intakeGain.connect(this.bus);
    // turbo whistle
    this.turbo = c.createOscillator(); this.turbo.type = 'sine'; this.turboGain = c.createGain(); this.turboGain.gain.value = 0;
    this.turbo.connect(this.turboGain); this.turboGain.connect(this.bus); this.turbo.start();
    // decit ban
    this.sq = c.createBiquadFilter(); this.sq.type = 'bandpass'; this.sq.frequency.value = 1500; this.sq.Q.value = 6; this.sqGain = c.createGain(); this.sqGain.gain.value = 0;
    const n2 = loop(); n2.playbackRate.value = 1; n2.connect(this.sq); this.sq.connect(this.sqGain); this.sqGain.connect(this.bus);
    // nitro
    this.nit = c.createBiquadFilter(); this.nit.type = 'highpass'; this.nit.frequency.value = 1800; this.nitGain = c.createGain(); this.nitGain.gain.value = 0;
    const n3 = loop(); n3.connect(this.nit); this.nit.connect(this.nitGain); this.nitGain.connect(this.bus);
    this._noise = noise; this.ready = true;
  }

  /** Aktifkan/nonaktifkan suara (aktif saat bermain). */
  setActive(on) {
    this.active = on; if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (on) { this.ctx.resume(); this.master.gain.cancelScheduledValues(t); this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, t, 0.15); }
    else { this.master.gain.setTargetAtTime(0, t, 0.08); setTimeout(() => { if (!this.active && this.ctx) this.ctx.suspend(); }, 400); }
  }
  setMuted(m) { this.muted = m; if (this.ready && this.active) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05); }
  setVolume(v) { this.volume = clamp(v, 0, 1); if (this.ready && this.active && !this.muted) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05); }

  /**
   * Perbarui suara tiap frame.
   * @param {{rpm:number,throttle:number,speed:number,squeal:number,nitro:boolean,boost?:number,limiter?:boolean,redline?:number}} s
   */
  update(s) {
    if (!this.ready || !this.active || this.ctx.state !== 'running') return;
    const c = this.ctx, t = c.currentTime, k = 0.04, rpm = s.rpm, thr = clamp(s.throttle, 0, 1), load = 0.35 + 0.65 * thr;
    const f = (rpm / 60) * 3; // 6 silinder 4-tak → 3 pembakaran per putaran
    this.osc.forEach((x, i) => { x.o.frequency.setTargetAtTime(f * x.mul, t, k); x.g.gain.setTargetAtTime(this.oscGain[i] * (i === 3 ? thr : 1), t, k); });
    this.lp.frequency.setTargetAtTime(500 + rpm * 0.45 + thr * 1800, t, k);
    this.engGain.gain.setTargetAtTime((0.2 + 0.5 * load) * (s.limiter ? 0.55 : 1), t, k);
    this.intake.frequency.setTargetAtTime(400 + rpm * 0.35, t, k); this.intakeGain.gain.setTargetAtTime(thr * 0.18 * clamp(rpm / 6000, 0.2, 1), t, k);
    const spool = clamp(((rpm - 2500) / 4500) * thr, 0, 1);
    this.turbo.frequency.setTargetAtTime(1800 + spool * 4200, t, 0.08); this.turboGain.gain.setTargetAtTime(spool * spool * 0.03, t, 0.08);
    this.sq.frequency.setTargetAtTime(1100 + clamp(s.speed, 0, 60) * 18, t, 0.05); this.sqGain.gain.setTargetAtTime(clamp(s.squeal, 0, 1) * 0.22, t, 0.05);
    this.nitGain.gain.setTargetAtTime(s.nitro ? 0.28 : 0, t, s.nitro ? 0.05 : 0.2);
    // blow-off saat gas dilepas di rpm tinggi
    if (this._lastThr > 0.6 && thr < 0.15 && rpm > 4200) this.blowOff();
    this._lastThr = thr;
  }

  _burst(freq, q, dur, gain, type = 'bandpass', sweepTo = null) {
    if (!this.ready || !this.active) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this._noise; f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.bus); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  /** Suara "pssh" blow-off valve. */
  blowOff() { this._burst(3500, 1.2, 0.45, 0.35, 'bandpass', 1400); }
  /** Letupan pergantian gigi (dir +1 naik, -1 turun). */
  shift(dir = 1) { this._burst(dir > 0 ? 900 : 600, 2, 0.12, 0.25, 'bandpass', 200); }
  /** Benturan; `strength` ≈ kecepatan tumbukan (m/s). */
  impact(strength) {
    if (!this.ready || !this.active) return;
    const g = clamp(strength / 20, 0.1, 1), c = this.ctx, t = c.currentTime, o = c.createOscillator(), og = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(35, t + 0.3);
    og.gain.setValueAtTime(0.6 * g, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.35); o.connect(og); og.connect(this.bus); o.start(t); o.stop(t + 0.4);
    this._burst(2200, 0.6, 0.25, 0.5 * g, 'bandpass', 400);
  }

  dispose() {
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.removeEventListener(ev, this._unlock);
    if (this.ctx) this.ctx.close(); this.ctx = null; this.ready = false;
  }
}
