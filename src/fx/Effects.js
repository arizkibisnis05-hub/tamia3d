import * as THREE from 'three';

const N = 700;

/** Skidmark, glow lampu/nitro, dan skor drift. Asap, percikan, dan api nitro ada di CarController/model. */
export class Effects {
  constructor(scene, car) {
    this.car = car; this.i = 0; this.prev = [null, null]; this.points = 0; this.idle = 0;
    this.pos = new Float32Array(N * 18);
    const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.marks = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 }));
    this.marks.frustumCulled = false; scene.add(this.marks);
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const map = new THREE.CanvasTexture(c);
    const glow = (color, px, y, z) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })); s.position.set(px, y - car.model.body.position.y, z); car.model.body.add(s); return s; };
    this.tail = [-0.45, 0.45].map((px) => glow(0xff1828, px, 0.76, 2.4));
    this.nos = [-0.5, 0.5].map((px) => glow(0x3a8cff, px, 0.4, 2.65));
  }

  clear() { this.pos.fill(0); this.geo.attributes.position.needsUpdate = true; this.prev = [null, null]; this.points = 0; this.idle = 0; }

  /** @returns {number} skor drift yang baru dikunci (0 bila tidak ada) */
  update(dt) {
    const ph = this.car.physics, f = ph.fwd, l = ph.left;
    const mark = !ph.air && Math.abs(ph.vLong) > 3 && (ph.drifting || ph.lockup > 0.2 || ph.spinRatio > 0.1 || ph.hb > 0.5);
    [-0.9, 0.9].forEach((side, k) => {
      if (!mark) { this.prev[k] = null; return; }
      const x = ph.pos.x - f.x * 1.3 + l.x * side, z = ph.pos.z - f.z * 1.3 + l.z * side, y = ph.pos.y + 0.035, a = this.prev[k];
      if (!a) { this.prev[k] = [x, y, z]; return; }
      const dx = x - a[0], dz = z - a[2], d = Math.hypot(dx, dz);
      if (d < 0.35) return;
      if (d < 4) {
        const wx = (-dz / d) * 0.13, wz = (dx / d) * 0.13;
        this.pos.set([a[0] + wx, a[1], a[2] + wz, a[0] - wx, a[1], a[2] - wz, x + wx, y, z + wz, x + wx, y, z + wz, a[0] - wx, a[1], a[2] - wz, x - wx, y, z - wz], this.i * 18);
        this.i = (this.i + 1) % N; this.geo.attributes.position.needsUpdate = true;
      }
      this.prev[k] = [x, y, z];
    });
    const braking = ph.braking || ph.hb > 0.4;
    this.tail.forEach((s) => { s.material.opacity = braking ? 0.8 : 0.3; s.scale.setScalar(braking ? 0.9 : 0.55); });
    this.nos.forEach((s) => { s.material.opacity = ph.nitroActive ? 0.9 : 0; s.scale.setScalar(0.8 + Math.random() * 0.4); });
    if (ph.impact > 3) { this.points = 0; return 0; }
    if (ph.drifting && ph.kmh > 40 && ph.surface === 'road') { this.points += ph.kmh * 12 * dt; this.idle = 0; return 0; }
    this.idle += dt;
    if (this.idle < 0.6 || !this.points) return 0;
    const got = this.points >= 300 ? Math.round(this.points / 100) * 100 : 0; this.points = 0; return got;
  }
}
