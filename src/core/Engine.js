import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { damp, dampAngle } from '../utils/MathUtils.js';

/** Preset kualitas: batas pixel ratio & resolusi shadow map. */
const QUALITY = { low: { pr: 1, shadow: 1024 }, medium: { pr: 1.5, shadow: 2048 }, high: { pr: 2, shadow: 4096 } };

/**
 * Core engine: renderer PBR, scene, pencahayaan, kamera (orbit menu / chase),
 * dan game loop fixed-timestep (1/60 dtk). Konvensi: meter, "maju" = -Z.
 */
export class Engine {
  /** Cek dukungan WebGL. */
  static isWebGLAvailable() {
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
  }

  /** @param {HTMLElement} container tempat canvas dipasang */
  constructor(container) {
    this.container = container; this.step = 1 / 60; this.paused = false; this.fps = 60;
    this.mode = 'orbit'; this.chaseTarget = null; this.speedFactor = 0; this.baseFov = 62;
    this.camYaw = 0; this.orbitAngle = 0; this.orbitCenter = new THREE.Vector3();
    this.orbit = { radius: 9, height: 2.6, speed: 0.22, lambda: 3 };
    this.chase = { distance: 6.8, height: 2.7, lookAhead: 4, posLambda: 12, yawLambda: 5, fovBoost: 20 };
    this._updateFns = []; this._renderFns = []; this._acc = 0; this._running = false;
    this._fpsFrames = 0; this._fpsTime = 0;
    this._euler = new THREE.Euler(); this._tmpA = new THREE.Vector3(); this._tmpB = new THREE.Vector3(); this._look = new THREE.Vector3();

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.95;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070b16);
    this.scene.fog = new THREE.FogExp2(0x0a1020, 0.0075);
    this.camera = new THREE.PerspectiveCamera(this.baseFov, 1, 0.1, 1500);
    this.camera.position.set(9, 3, 0);
    this._buildLighting();
    this._onResize = this._onResize.bind(this);
    this._frame = this._frame.bind(this);
    this.setQuality('high');
    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', this._onResize);
    this._onResize();
  }

  /** Lampu bulan (bayangan), fill oranye, hemisphere, dan environment map PBR. */
  _buildLighting() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight(0x6f8cff, 0x1a1410, 0.35));
    const sun = this.sun = new THREE.DirectionalLight(0x9fc4ff, 2.2);
    this.sunOffset = new THREE.Vector3(30, 55, 22);
    sun.castShadow = true;
    const s = sun.shadow;
    s.camera.left = s.camera.bottom = -45; s.camera.right = s.camera.top = 45;
    s.camera.near = 1; s.camera.far = 180; s.bias = -0.0004; s.normalBias = 0.05;
    this.scene.add(sun, sun.target);
    const fill = new THREE.DirectionalLight(0xff8a1f, 0.6);
    fill.position.set(-30, 12, -25);
    this.scene.add(fill);
  }

  /** Kualitas: 'low' | 'medium' | 'high'. */
  setQuality(level) {
    const q = QUALITY[level] || QUALITY.medium;
    this.quality = level; this.pixelRatioCap = q.pr;
    const sh = this.sun.shadow;
    if (sh.mapSize.x !== q.shadow) { sh.mapSize.set(q.shadow, q.shadow); if (sh.map) { sh.map.dispose(); sh.map = null; } }
    this._onResize();
  }

  /** Aktif/nonaktifkan bayangan. */
  setShadows(on) { this.sun.castShadow = !!on; }

  /** Sesuaikan renderer & aspek kamera dengan jendela. */
  _onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.pixelRatioCap));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** Callback fixed-update (dt tetap). Mengembalikan fungsi pelepas. */
  addUpdate(fn) { this._updateFns.push(fn); return () => { this._updateFns = this._updateFns.filter((f) => f !== fn); }; }
  /** Callback render (alpha, frameDt). Mengembalikan fungsi pelepas. */
  addRender(fn) { this._renderFns.push(fn); return () => { this._renderFns = this._renderFns.filter((f) => f !== fn); }; }
  /** Pause fixed-update (render & kamera tetap jalan). */
  setPaused(p) { this.paused = !!p; this._acc = 0; }
  /** Mode kamera: 'orbit' atau 'chase'. */
  setMode(mode) { this.mode = mode; }
  /** Objek yang diikuti kamera chase. */
  setChaseTarget(obj) { this.chaseTarget = obj; if (obj) this.camYaw = this._euler.setFromQuaternion(obj.quaternion, 'YXZ').y; }
  /** Pusat orbit kamera menu. */
  setOrbitCenter(x, y, z) { this.orbitCenter.set(x, y, z); }
  /** Faktor kecepatan 0..1 untuk efek FOV chase. */
  setSpeedFactor(f) { this.speedFactor = f; }

  /** Mulai game loop. */
  start() {
    if (this._running) return;
    this._running = true; this._last = performance.now();
    this._raf = requestAnimationFrame(this._frame);
  }
  /** Hentikan game loop. */
  stop() { this._running = false; cancelAnimationFrame(this._raf); }

  /** Satu frame: akumulasi waktu → fixed update → kamera → render. */
  _frame(now) {
    if (!this._running) return;
    this._raf = requestAnimationFrame(this._frame);
    const frame = Math.min((now - this._last) / 1000, 0.25);
    this._last = now; this._fpsFrames++; this._fpsTime += frame;
    if (this._fpsTime >= 0.5) { this.fps = Math.round(this._fpsFrames / this._fpsTime); this._fpsFrames = 0; this._fpsTime = 0; }
    if (!this.paused) {
      this._acc += frame; let n = 0;
      while (this._acc >= this.step && n < 5) { for (const fn of this._updateFns) fn(this.step); this._acc -= this.step; n++; }
      if (n === 5) this._acc = 0;
    }
    this._updateCamera(frame); this._updateSun();
    const alpha = this._acc / this.step;
    for (const fn of this._renderFns) fn(alpha, frame);
    this.renderer.render(this.scene, this.camera);
  }

  /** Kamera chase (di belakang target, FOV melebar saat cepat) atau orbit menu. */
  _updateCamera(dt) {
    const cam = this.camera, want = this._tmpA, look = this._tmpB;
    let fov = this.baseFov, rate;
    if (this.mode === 'chase' && this.chaseTarget) {
      const t = this.chaseTarget, c = this.chase;
      this.camYaw = dampAngle(this.camYaw, this._euler.setFromQuaternion(t.quaternion, 'YXZ').y, c.yawLambda, dt);
      const s = Math.sin(this.camYaw), co = Math.cos(this.camYaw);
      want.set(t.position.x + s * c.distance, t.position.y + c.height, t.position.z + co * c.distance);
      look.set(t.position.x - s * c.lookAhead, t.position.y + 1.1, t.position.z - co * c.lookAhead);
      fov += this.speedFactor * c.fovBoost; rate = c.posLambda;
    } else {
      const o = this.orbit, c = this.orbitCenter; this.orbitAngle += dt * o.speed;
      want.set(c.x + Math.cos(this.orbitAngle) * o.radius, c.y + o.height, c.z + Math.sin(this.orbitAngle) * o.radius);
      look.set(c.x, c.y + 0.9, c.z); rate = o.lambda;
    }
    const k = 1 - Math.exp(-rate * dt);
    cam.position.lerp(want, k); this._look.lerp(look, k); cam.lookAt(this._look);
    const nf = damp(cam.fov, fov, 4, dt);
    if (Math.abs(nf - cam.fov) > 0.01) { cam.fov = nf; cam.updateProjectionMatrix(); }
  }

  /** Bayangan mengikuti fokus kamera. */
  _updateSun() {
    const f = this.mode === 'chase' && this.chaseTarget ? this.chaseTarget.position : this.orbitCenter;
    this.sun.position.copy(f).add(this.sunOffset);
    this.sun.target.position.copy(f); this.sun.target.updateMatrixWorld();
  }

  /** Bersihkan resource & listener. */
  dispose() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('orientationchange', this._onResize);
    this.renderer.dispose(); this.renderer.domElement.remove();
  }
}
