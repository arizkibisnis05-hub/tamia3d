import * as THREE from 'three';
import { DIMS } from '../car/SupraGTRModel.js';

const PY = -DIMS.bodyPivotY;
const mat = (color, metalness = 0.9, roughness = 0.3, extra) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });

/** Ubah tampilan mobil sesuai level part, termasuk ruang mesin 2JZ-GTE dengan kap terbuka. */
export class PartVisualUpdater {
  constructor(model) {
    this.model = model;
    this.m = { alu: mat(0xc9ced6), black: mat(0x15161a, 0.6, 0.4), blue: mat(0x1747c9, 0.7, 0.35), carbon: model.mat.carbon,
      red: mat(0xc8141c, 0.5), gold: mat(0xd5a021), led: mat(0x39ff88, 0, 1, { emissive: 0x39ff88, emissiveIntensity: 2 }) };
    this.kit = new THREE.Group(); this.kit.name = 'upgrade_parts'; model.body.add(this.kit);
    this.bay = new THREE.Group(); this.bay.name = 'engine_bay'; this.bay.visible = false; model.body.add(this.bay);
    // kap mesin + ventilasinya dipindah ke engsel belakang agar bisa dibuka
    const body = model.body, hood = body.getObjectByName('hood');
    this.hinge = new THREE.Group(); this.hinge.position.set(0, 0.72 + PY, -0.62); body.add(this.hinge); body.updateMatrixWorld(true);
    const vents = body.children.filter((c) => c.isMesh && Math.abs(Math.abs(c.position.x) - 0.27) < 0.01 && c.position.z < -0.85 && c.position.z > -1.7);
    [hood, ...vents].forEach((o) => o && this.hinge.attach(o));
  }

  setHoodOpen(open) { this.hinge.rotation.x = open ? 1.05 : 0; this.bay.visible = open; }

  _add(parent, geo, m, x, y, z, rx = 0, ry = 0, rz = 0) {
    const o = new THREE.Mesh(geo, this.m[m] || m); o.position.set(x, y + PY, z); o.rotation.set(rx, ry, rz); o.castShadow = true; parent.add(o); return o;
  }
  _box(p, m, w, h, d, x, y, z, rx, ry, rz) { return this._add(p, new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz); }
  _cyl(p, m, r, len, x, y, z, rx, ry, rz) { return this._add(p, new THREE.CylinderGeometry(r, r, len, 18), m, x, y, z, rx, ry, rz); }
  _pipe(m, r, pts) {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    return this._add(this.bay, new THREE.TubeGeometry(curve, 24, r, 10), m, 0, 0, 0);
  }

  update(levels) {
    const L = (id) => levels[id] || 1, H = Math.PI / 2;
    for (const g of [this.kit, this.bay]) { g.traverse((o) => o.geometry?.dispose()); g.clear(); }
    const b = this.bay, k = this.kit, y = 0.76;
    // ruang mesin 2JZ: blok, tutup cam, 6 koil, strut bar, radiator
    this._box(b, 'black', 1.3, 0.04, 1.3, 0, y - 0.07, -1.38);
    this._box(b, 'black', 0.46, 0.18, 0.88, 0, y + 0.02, -1.3);
    const cover = L('piston') >= 4 ? 'red' : L('piston') >= 2 ? 'blue' : 'alu';
    for (const x of [-0.14, 0.14]) this._cyl(b, cover, 0.085, 0.86, x, y + 0.12, -1.3, H);
    for (let i = 0; i < 6; i++) this._box(b, 'alu', 0.09, 0.04, 0.07, 0, y + 0.15, -1.66 + i * 0.14);
    this._cyl(b, 'alu', 0.022, 1.36, 0, y + 0.27, -1.05, 0, 0, H);
    this._box(b, 'alu', 1.0, 0.1, 0.08, 0, y - 0.01, -2.02);
    // turbo: rumah keong membesar sesuai level
    const t = 0.085 + L('turbo') * 0.014;
    this._add(b, new THREE.TorusGeometry(t, t * 0.55, 12, 24), 'alu', 0.46, y + 0.09, -1.45, H);
    this._cyl(b, L('turbo') >= 4 ? 'gold' : 'black', t * 0.55, 0.07, 0.46, y + 0.13, -1.45);
    // pipa intercooler + intake
    this._pipe('alu', 0.05 + L('intercooler') * 0.005, [[0.46, y + 0.09, -1.55], [0.56, y + 0.09, -1.85], [0.3, y + 0.04, -2.0]]);
    this._pipe('alu', 0.055, [[-0.3, y + 0.04, -2.0], [-0.52, y + 0.1, -1.75], [-0.34, y + 0.14, -1.45], [-0.16, y + 0.14, -1.4]]);
    this._cyl(b, 'blue', 0.072, 0.09, 0.54, y + 0.09, -1.8, H, 0, -0.3); this._cyl(b, 'blue', 0.072, 0.09, -0.5, y + 0.09, -1.72, H, 0, 0.3);
    this._add(b, new THREE.ConeGeometry(0.06 + L('intake') * 0.014, 0.2, 18), L('intake') >= 3 ? 'red' : 'black', 0.52, y + 0.08, -1.17, -H);
    // ECU (LED = level), girboks, pelat nama level
    this._box(b, 'black', 0.2, 0.08, 0.24, -0.48, y + 0.02, -0.95);
    for (let i = 0; i < L('ecu'); i++) this._box(b, 'led', 0.022, 0.012, 0.022, -0.55 + i * 0.034, y + 0.065, -0.95);
    this._cyl(b, L('gearbox') >= 3 ? 'gold' : 'alu', 0.1 + L('gearbox') * 0.008, 0.2, 0, y - 0.01, -0.78, H);
    // intercooler depan
    this._box(k, 'alu', 0.5 + L('intercooler') * 0.12, 0.12 + L('intercooler') * 0.014, 0.03, 0, 0.38, -2.36);
    // knalpot
    const er = 0.07 + L('exhaust') * 0.009;
    for (const s of [-1, 1]) this._add(k, new THREE.CylinderGeometry(er, er, 0.14, 20, 1, true), L('exhaust') >= 4 ? this.m.blue : this.m.alu, s * 0.5, 0.4, 2.47, H).material.side = THREE.DoubleSide;
    // tabung nitro di dek belakang
    for (let i = 0; i < L('nitro') - 1; i++) this._cyl(k, 'blue', 0.055, 0.42, -0.45 + i * 0.3, 1.02, 1.62, 0, 0, H);
    // body kit bertahap
    const bk = L('bodykit');
    for (const s of [-1, 1]) {
      if (bk >= 2) this._box(k, 'carbon', 0.26, 0.02, 0.2, s * 0.93, 0.44, -2.08, 0.15, s * 0.3, s * 0.25);
      if (bk >= 3) this._box(k, 'carbon', 0.1, 0.03, 2.2, s * 0.99, 0.15, 0.05);
      if (bk >= 4) this._box(k, 'carbon', 0.02, 0.16, 0.55, s * 0.36, 1.34, 0.75);
    }
    if (bk >= 3) this._box(k, 'carbon', 2.06, 0.02, 0.2, 0, 0.11, -2.4);
    if (bk >= 5) this._box(k, 'carbon', 1.9, 0.025, 0.2, 0, 1.6, 2.2, -0.3);
    // roda: lebar ban, cakram, kaliper; suspensi: tinggi mobil
    this.model.wheels.forEach((w) => {
      w.tire.scale.x = 0.92 + L('tire') * 0.07;
      w.disc.scale.set(1, 0.86 + L('brake') * 0.08, 0.86 + L('brake') * 0.08);
      w.caliper.scale.setScalar(0.9 + L('brake') * 0.09);
    });
    this.model.mat.caliper.color.set(['#555a63', '#1747c9', '#e8b00f', '#d8141c', '#8a2be2'][L('brake') - 1]);
    this.model.rideOffset = (L('suspension') - 1) * 0.015;
    this.model.body.position.y = DIMS.bodyPivotY - this.model.rideOffset;
  }
}
