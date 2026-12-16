import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../utils/MathUtils.js';
import { chunkedInstances } from './TrackBuilder.js';

const HDR = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

/** Mobil dekor low-poly (body extrude, kabin kaca, roda, lampu). Depan = -Z. */
export function makeDecorCar(color = 0xc0141c) {
  const g = new THREE.Group(), sh = new THREE.Shape();
  [[-2.2, 0.3], [-2.25, 0.75], [-1.6, 0.95], [-0.9, 1.38], [0.6, 1.38], [1.4, 0.96], [2.25, 0.7], [2.25, 0.3]].forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  const bg = new THREE.ExtrudeGeometry(sh, { depth: 1.8, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 }).translate(0, 0.12, -0.9).rotateY(-Math.PI / 2);
  const body = new THREE.Mesh(bg, new THREE.MeshPhysicalMaterial({ color, metalness: 0.65, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.9 }));
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.34, 1.7), new THREE.MeshStandardMaterial({ color: 0x0a1018, metalness: 0.9, roughness: 0.08 })); glass.position.set(0, 1.18, 0.1);
  g.add(body, glass);
  const wg = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 18).rotateZ(Math.PI / 2), wm = new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.75 }), rm = new THREE.MeshStandardMaterial({ color: 0xb8bdc4, metalness: 1, roughness: 0.25 });
  for (const x of [-0.95, 0.95]) for (const z of [-1.35, 1.4]) { const w = new THREE.Mesh(wg, wm), r = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.3, 12).rotateZ(Math.PI / 2), rm); w.position.set(x, 0.36, z); r.position.copy(w.position); g.add(w, r); }
  for (const x of [-0.65, 0.65]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.05), new THREE.MeshBasicMaterial({ color: HDR(0xdff6ff, 1.6) })), tl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.05), new THREE.MeshBasicMaterial({ color: HDR(0xff2020, 1.6) }));
    hl.position.set(x, 0.62, -2.3); tl.position.set(x, 0.7, 2.3); g.add(hl, tl);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return g;
}

/**
 * Bengkel montage: dinding panel, atap + rangka, lantai epoxy mengilap, lift hidrolik 2-tiang dengan mobil,
 * kabinet alat (instanced), rak mesin, tumpukan ban, banner MONTAGE + neon TAMIA Racing, lampu sorot/neon.
 * Pintu di sisi barat (-X lokal) menghadap apron jalan menuju jalur.
 */
export class GarageMontage {
  constructor(engine, tx, { x = 95, z = 30, y = 0, width = 48, depth = 36, height = 9.5, trackX = 5 } = {}) {
    Object.assign(this, { engine, tx, x, z, y, width, depth, height, trackX }); this.W = width; this.D = depth; this.H = height;
    this.group = new THREE.Group(); this.group.position.set(x, y, z); this.group.name = 'GarageMontage'; this.lights = []; this.colliders = []; this.instanced = [];
    this.doorWidth = 10; this.doorHeight = 5.5; this.lift = { x: x + 8, z: z - 3 };
  }

  build() { this._shell(); this._floor(); this._lift(); this._props(); this._decor(); this._lights(); this._apron(); this.setLightsActive(false); return this; }

  /** Apakah titik dunia (x,z) di dalam footprint bengkel. */
  contains(px, pz, m = 0) { return Math.abs(px - this.x) <= this.W / 2 + m && Math.abs(pz - this.z) <= this.D / 2 + m; }
  /** Nyalakan/matikan lampu bengkel (hemat shader di luar). */
  setLightsActive(on) { this.lights.forEach((l) => { l.visible = on; }); this.active = on; }

  _box(w, h, d, px, py, pz, mat, { cast = true, wall = false } = {}) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(px, py, pz); m.castShadow = cast; m.receiveShadow = true; this.group.add(m);
    if (wall) this.colliders.push({ minX: this.x + px - w / 2, maxX: this.x + px + w / 2, minZ: this.z + pz - d / 2, maxZ: this.z + pz + d / 2 });
    return m;
  }

  _shell() {
    const { W, D, H, tx } = this, T = 0.4, wm = (w, h) => tx.material('wallPanel', { repeat: [w / 3, h / 3], metalness: 0.5, roughness: 1, envMapIntensity: 0.35 });
    this._box(W, H, T, 0, H / 2, -D / 2, wm(W, H), { wall: true }); this._box(W, H, T, 0, H / 2, D / 2, wm(W, H), { wall: true }); this._box(T, H, D, W / 2, H / 2, 0, wm(D, H), { wall: true });
    const seg = (D - this.doorWidth) / 2; for (const s of [-1, 1]) this._box(T, H, seg, -W / 2, H / 2, s * (this.doorWidth / 2 + seg / 2), wm(seg, H), { wall: true });
    this._box(T, H - this.doorHeight, this.doorWidth, -W / 2, this.doorHeight + (H - this.doorHeight) / 2, 0, wm(this.doorWidth, H));
    const dark = new THREE.MeshStandardMaterial({ color: 0x23272c, metalness: 0.7, roughness: 0.55 });
    this._box(W + 0.8, 0.3, D + 0.8, 0, H + 0.15, 0, dark);
    // Rangka: balok melintang + kolom (instanced).
    const bm = [], cm = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    for (let k = -3; k <= 3; k++) bm.push(m4.clone().compose(new THREE.Vector3(0, H - 0.35, k * 5.5), q, one));
    for (const px of [-W / 2 + 0.5, W / 2 - 0.5]) for (let k = -2; k <= 2; k++) cm.push(m4.clone().compose(new THREE.Vector3(px, H / 2, k * 7.2), q, one));
    this.instanced.push(...chunkedInstances(this.group, new THREE.BoxGeometry(W, 0.5, 0.3), dark, bm, { cell: 1000 }), ...chunkedInstances(this.group, new THREE.BoxGeometry(0.5, H, 0.5), dark, cm, { cell: 1000 }));
    // Tabung neon fluoresen (HDR) dua baris.
    const tm = [], tubeMat = new THREE.MeshBasicMaterial({ color: HDR(0xdff0ff, 2.2) });
    for (const z of [-7, 5]) for (let k = -3; k <= 3; k++) tm.push(m4.clone().compose(new THREE.Vector3(k * 6.2, H - 0.7, z), q, one));
    this.instanced.push(...chunkedInstances(this.group, new THREE.BoxGeometry(3.2, 0.08, 0.2), tubeMat, tm, { cell: 1000, cast: false, receive: false }));
    for (const [px, pz, c] of [[-W / 2 + 0.6, -D / 2 + 0.6, 0x2b6bff], [W / 2 - 0.6, -D / 2 + 0.6, 0x2b6bff], [-W / 2 + 0.6, D / 2 - 0.6, 0x8b3bff], [W / 2 - 0.6, D / 2 - 0.6, 0x8b3bff]]) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.12, 6, 0.12), new THREE.MeshBasicMaterial({ color: HDR(c, 2.5) })); t.position.set(px, 3.2, pz); this.group.add(t);
    }
  }

  _floor() {
    const { W, D, tx } = this, f = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), tx.material('epoxy', { repeat: [W / 6, D / 6], type: 'physical', clearcoat: 1, clearcoatRoughness: 0.04, metalness: 0.15, envMapIntensity: 1.1, roughness: 1 }));
    f.position.y = 0.02; f.receiveShadow = true; this.group.add(f);
    const ym = new THREE.MeshBasicMaterial({ color: 0xd8b21c }), lx = this.lift.x - this.x, lz = this.lift.z - this.z;
    for (const [w, d, px, pz] of [[8, 0.12, lx, lz - 3.5], [8, 0.12, lx, lz + 3.5], [0.12, 7, lx - 4, lz], [0.12, 7, lx + 4, lz]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.01, d), ym); m.position.set(px, 0.035, pz); this.group.add(m); }
  }

  _lift() {
    const lx = this.lift.x - this.x, lz = this.lift.z - this.z, blue = new THREE.MeshStandardMaterial({ color: 0x1d4fc4, metalness: 0.6, roughness: 0.35 }), steel = new THREE.MeshStandardMaterial({ color: 0x2a2d31, metalness: 0.8, roughness: 0.5 });
    for (const s of [-1, 1]) {
      this._box(0.5, 4.4, 0.6, lx + s * 2.1, 2.2, lz, blue); this._box(1.2, 0.08, 1.2, lx + s * 2.1, 0.06, lz, steel, { cast: false });
      for (const dz of [-1.5, 1.5]) this._box(0.18, 0.18, 1.8, lx + s * 1.1, 1.75, lz + dz, steel);
      this._box(0.3, 0.2, 4.2, lx + s * 0.78, 1.82, lz, steel);
      this.colliders.push({ minX: this.lift.x + s * 2.1 - 0.35, maxX: this.lift.x + s * 2.1 + 0.35, minZ: this.lift.z - 0.4, maxZ: this.lift.z + 0.4 });
    }
    this._box(4.7, 0.3, 0.5, lx, 4.3, lz, blue);
    const car = makeDecorCar(0xf2f4f6); car.position.set(lx, 1.95, lz); car.rotation.y = Math.PI / 2; this.group.add(car); this.liftCar = car;
    const red = makeDecorCar(0xc8101c); red.position.set(-12, 0, 8); red.rotation.y = 0.55; this.group.add(red); this.colliders.push({ minX: this.x - 14, maxX: this.x - 10, minZ: this.z + 5, maxZ: this.z + 11 });
    this.showcase = new THREE.Vector3(this.lift.x, 2.4, this.lift.z);
  }

  _props() {
    const { W, D } = this, r = mulberry32(2024), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), cabM = [], cabC = [], hdl = [];
    const pal = [0xb3201f, 0x6b7178, 0x1f4aa8, 0xb3201f];
    for (let k = 0; k < 40; k++) { const px = -W / 2 + 2 + k * 1.1; cabM.push(m4.clone().compose(new THREE.Vector3(px, 0.5, -D / 2 + 0.6), q, one)); cabC.push(new THREE.Color(pal[(r() * 4) | 0])); for (let d = 0; d < 3; d++) hdl.push(m4.clone().compose(new THREE.Vector3(px, 0.2 + d * 0.3, -D / 2 + 0.96), q, one)); }
    const steel = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.4 });
    this.instanced.push(...chunkedInstances(this.group, new THREE.BoxGeometry(1.0, 1.0, 0.75), steel, cabM, { cell: 1000, colors: cabC }), ...chunkedInstances(this.group, new THREE.BoxGeometry(0.7, 0.05, 0.05), new THREE.MeshStandardMaterial({ color: 0xcfd4da, metalness: 1, roughness: 0.2 }), hdl, { cell: 1000, cast: false }));
    this.colliders.push({ minX: this.x - W / 2, maxX: this.x + W / 2, minZ: this.z - D / 2, maxZ: this.z - D / 2 + 1.1 });
    // Rak biru + mesin.
    const blue = new THREE.MeshStandardMaterial({ color: 0x1d4fbf, metalness: 0.5, roughness: 0.45 }), engM = [], engGeo = mergeGeometries([new THREE.BoxGeometry(0.9, 0.5, 0.55).translate(0, 0.25, 0), new THREE.BoxGeometry(0.85, 0.2, 0.5).translate(0, 0.6, 0), new THREE.CylinderGeometry(0.12, 0.12, 0.8, 10).rotateZ(Math.PI / 2).translate(0, 0.78, 0.2)]);
    for (let rk = 0; rk < 3; rk++) {
      const px = -W / 2 + 4 + rk * 3.6, pz = -D / 2 + 2.2;
      for (const sx of [-1.4, 1.4]) for (const sz of [-0.5, 0.5]) this._box(0.1, 3, 0.1, px + sx, 1.5, pz + sz, blue, { cast: false });
      for (const sy of [0.2, 1.1, 2.0]) this._box(3, 0.08, 1.2, px, sy, pz, blue, { cast: false });
      for (const sy of [1.14, 2.04]) for (const sx of [-0.7, 0.7]) engM.push(m4.clone().compose(new THREE.Vector3(px + sx, sy, pz), q, one));
      this.colliders.push({ minX: this.x + px - 1.6, maxX: this.x + px + 1.6, minZ: this.z + pz - 0.7, maxZ: this.z + pz + 0.7 });
    }
    this.instanced.push(...chunkedInstances(this.group, engGeo, this.tx.material('wallPanel', { metalness: 0.9, roughness: 0.6, color: 0x9aa0a8 }), engM, { cell: 1000 }));
    // Tumpukan ban (torus).
    const tireM = []; for (let s = 0; s < 3; s++) for (let k = 0; k < 4; k++) tireM.push(m4.clone().compose(new THREE.Vector3(W / 2 - 3, 0.16 + k * 0.3, 3 + s * 1.2), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), one));
    this.instanced.push(...chunkedInstances(this.group, new THREE.TorusGeometry(0.33, 0.15, 8, 18), new THREE.MeshStandardMaterial({ color: 0x151618, roughness: 0.85 }), tireM, { cell: 1000 }));
    this.colliders.push({ minX: this.x + W / 2 - 3.8, maxX: this.x + W / 2 - 2.2, minZ: this.z + 2.2, maxZ: this.z + 6.2 });
  }

  _decor() {
    const { D, W, tx } = this, bz = -D / 2 + 0.26;
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(11, 2.75), tx.material('banner', { roughness: 0.9, metalness: 0 })); banner.position.set(-9, 5.2, bz + 0.1); this.group.add(banner);
    const n = tx.get('neon').map, sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 5), new THREE.MeshStandardMaterial({ map: n, emissiveMap: n, emissive: 0xffffff, emissiveIntensity: 1.7, roughness: 0.6 })); sign.position.set(13, 4.9, bz + 0.1); this.group.add(sign);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(10.3, 5.3, 0.15), new THREE.MeshStandardMaterial({ color: 0x0b0c10, metalness: 0.7, roughness: 0.4 })); frame.position.set(13, 4.9, bz); this.group.add(frame);
  }

  _lights() {
    const { H } = this, add = (l, x, y, z) => { l.position.set(x, y, z); this.group.add(l); this.lights.push(l); return l; };
    for (const [px, pz, tx2, tz2] of [[-10, -4, -10, -2], [8, -3, 8, -3], [14, 4, 12, 2]]) { const s = add(new THREE.SpotLight(0xfff3e0, 260, 0, 0.75, 0.6, 2), px, H - 0.6, pz); s.target.position.set(tx2, 0, tz2); this.group.add(s.target); }
    add(new THREE.PointLight(0x3a6bff, 110, 0, 2), -20, 5, -13); add(new THREE.PointLight(0xff2848, 90, 0, 2), 16, 4, -14); add(new THREE.PointLight(0x8a3bff, 80, 0, 2), 0, 6, 12);
  }

  /** Apron aspal dari pintu bengkel ke jalur gunung. */
  _apron() {
    const x0 = this.x - this.W / 2, len = x0 - this.trackX, m = new THREE.Mesh(new THREE.PlaneGeometry(len, 9).rotateX(-Math.PI / 2), this.tx.material('asphalt', { repeat: [len / 9, 1], envMapIntensity: 0.3 }));
    m.position.set(this.trackX + len / 2, this.y + 0.03, this.z); m.receiveShadow = true; this.apron = { x0: this.trackX, x1: x0, z: this.z, half: 4.5 }; this.engine.scene.add(m); this.apronMesh = m;
  }

  /** Spawn mobil pemain di dalam bengkel menghadap pintu (barat), yaw=+π/2. */
  get spawn() { return { position: { x: this.x - 8, y: this.y, z: this.z + 1 }, yaw: Math.PI / 2 }; }
}
