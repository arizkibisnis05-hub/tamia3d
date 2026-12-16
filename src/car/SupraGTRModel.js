import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Dimensi mobil (meter). Origin root = di tanah, tengah wheelbase; maju = -Z; kanan = +X. */
export const DIMS = { wheelRadius: 0.34, frontZ: -1.25, rearZ: 1.30, halfTrack: 0.9, tireWidth: 0.3, bodyPivotY: 0.35 };

/** Interpolasi linear kolom `col` dari tabel stasiun pada z. */
function stationAt(st, z, col) {
  if (z <= st[0][0]) return st[0][col];
  for (let i = 0; i < st.length - 1; i++) if (z <= st[i + 1][0]) { const t = (z - st[i][0]) / (st[i + 1][0] - st[i][0]); return st[i][col] + (st[i + 1][col] - st[i][col]) * t; }
  return st[st.length - 1][col];
}

/** Loft superellipse: stasiun [z, halfWidth, yBottom, yTop, exponent] → mesh tertutup (UV planar x,z). */
function loft(st, ring = 28) {
  const pos = [], uv = [], idx = [], e = (n) => 2 / n;
  st.forEach(([z, hw, yb, yt, n]) => {
    const cy = (yb + yt) / 2, hh = (yt - yb) / 2;
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const x = Math.sign(c) * Math.abs(c) ** e(n) * hw; pos.push(x, cy + Math.sign(s) * Math.abs(s) ** e(n) * hh, z); uv.push(x * 1.4, z * 1.4);
    }
  });
  for (let k = 0; k < st.length - 1; k++) for (let i = 0; i < ring; i++) {
    const a = k * ring + i, b = k * ring + ((i + 1) % ring), c = a + ring, d = b + ring; idx.push(a, b, c, b, d, c);
  }
  for (const [k, front] of [[0, true], [st.length - 1, false]]) {
    const ci = pos.length / 3, [z, , yb, yt] = st[k]; pos.push(0, (yb + yt) / 2, z); uv.push(0, z * 1.4);
    for (let i = 0; i < ring; i++) { const a = k * ring + i, b = k * ring + ((i + 1) % ring); front ? idx.push(a, ci, b) : idx.push(a, b, ci); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

/** Tekstur teks kanvas (plat nomor / banner kaca). */
function textTexture(lines, w, h, bg, fg) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  lines.forEach(([txt, font, color, y, skew]) => {
    x.save(); x.font = font; x.fillStyle = color || fg; x.transform(1, 0, skew || 0, 1, 0, 0); x.fillText(txt, w / 2 - (skew || 0) * y, y); x.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

const BODY = [ // [z, hw, yb, yt, n]
  [-2.34, 0.45, 0.31, 0.50, 3.0], [-2.30, 0.80, 0.26, 0.60, 3.4], [-2.12, 0.90, 0.22, 0.70, 3.2], [-1.75, 0.95, 0.20, 0.76, 3.2],
  [-1.28, 0.96, 0.20, 0.80, 3.2], [-0.62, 0.94, 0.20, 0.87, 3.2], [0.0, 0.92, 0.20, 0.90, 3.2], [0.7, 0.93, 0.20, 0.93, 3.2],
  [1.3, 0.97, 0.22, 0.98, 3.2], [1.8, 0.96, 0.26, 1.00, 3.2], [2.15, 0.90, 0.34, 0.95, 3.2], [2.29, 0.70, 0.40, 0.85, 3.0],
];
const CABIN = [
  [-0.62, 0.66, 0.80, 0.90, 2.6], [-0.40, 0.68, 0.80, 1.08, 2.6], [-0.10, 0.69, 0.80, 1.22, 2.6], [0.35, 0.69, 0.80, 1.28, 2.6],
  [0.85, 0.68, 0.80, 1.27, 2.6], [1.25, 0.64, 0.80, 1.14, 2.6], [1.55, 0.56, 0.80, 0.98, 2.6],
];
const ROOF = [[-0.18, 0.50, 1.15, 1.225, 3], [0.35, 0.58, 1.215, 1.292, 3], [0.85, 0.57, 1.205, 1.282, 3], [1.2, 0.5, 1.07, 1.145, 3]];

/**
 * Model prosedural Toyota Supra A80 widebody (gaya GTR). Hierarki:
 * `car_root` → `car_body` (kulit, sayap, lampu; roll/pitch/heave) + `wheel_FL|FR|RL|RR` (pivot steer, y)
 * → `inner_*` (flip sisi kiri) → `spin_*` (rotation.x berputar) berisi `tire_*`,`rim_*`,`disc_*`; `caliper_*` di `inner_*`.
 */
export class SupraGTRModel {
  /** @param {import('../core/AssetManager.js').AssetManager} [assets] untuk tekstur karbon (opsional) */
  constructor(assets) {
    this.group = new THREE.Group(); this.group.name = 'car_root';
    this.body = new THREE.Group(); this.body.name = 'car_body'; this.body.position.y = DIMS.bodyPivotY; this.group.add(this.body);
    this.wheels = []; this.owned = [];
    this._materials(assets); this._buildBody(); this._buildLights(); this._buildWheels();
    this.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.flames.forEach((f) => { f.castShadow = false; }); this.body.getObjectByName('glass').castShadow = false;
    for (const k of ['rubber', 'rim', 'chrome', 'glass']) this.mat[k].side = THREE.DoubleSide;
    this.setHeadlights(true); this.setBrakeLights(false); this.setReverse(false); this.setNitro(0); this.setBrakeHeat(0);
  }

  _materials(assets) {
    const own = (m) => { this.owned.push(m); return m; };
    let carbonMap = null; try { carbonMap = assets ? assets.getTexture('carbon', 3, 3) : null; } catch (e) { carbonMap = null; }
    const M = this.mat = {
      paint: own(new THREE.MeshPhysicalMaterial({ color: 0x9da2ab, metalness: 0.88, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.3 })),
      carbon: own(new THREE.MeshPhysicalMaterial({ color: 0xc8c8c8, map: carbonMap, metalness: 0.45, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1 })),
      glass: own(new THREE.MeshPhysicalMaterial({ color: 0x0a1018, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.62, envMapIntensity: 1.6, depthWrite: false })),
      black: own(new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.55, metalness: 0.3 })),
      interior: own(new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.9 })),
      rubber: own(new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.88, metalness: 0 })),
      rim: own(new THREE.MeshPhysicalMaterial({ color: 0x1a1b1f, metalness: 0.85, roughness: 0.3, clearcoat: 0.6, envMapIntensity: 1.2 })),
      caliper: own(new THREE.MeshPhysicalMaterial({ color: 0xd01414, metalness: 0.3, roughness: 0.35, clearcoat: 1 })),
      disc: own(new THREE.MeshStandardMaterial({ color: 0x9a9ca0, metalness: 0.9, roughness: 0.4, emissive: 0xff3a00, emissiveIntensity: 0 })),
      chrome: own(new THREE.MeshStandardMaterial({ color: 0xb9bcc2, metalness: 1, roughness: 0.18, envMapIntensity: 1.4 })),
      head: own(new THREE.MeshStandardMaterial({ color: 0xcfe6ff, emissive: 0x7fb8ff, emissiveIntensity: 2.2 })),
      lens: own(new THREE.MeshStandardMaterial({ color: 0x0a0e18, metalness: 0.6, roughness: 0.1 })),
      tail: own(new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1010, emissiveIntensity: 0.9 })),
      reverse: own(new THREE.MeshStandardMaterial({ color: 0x555555, emissive: 0xffffff, emissiveIntensity: 0 })),
      flame: own(new THREE.MeshBasicMaterial({ color: 0x55aaff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })),
    };
    const plate = (lines) => own(new THREE.MeshStandardMaterial({ map: textTexture(lines, 256, 128, '#e8e8ea', '#111'), roughness: 0.5 }));
    M.plateFront = plate([['Supra', 'italic 64px Georgia, serif', '#111', 68, -0.2]]);
    M.plateRear = plate([['TAMIA', 'italic 900 50px Arial, sans-serif', '#111', 48, -0.15], ['Racing', 'italic 38px "Brush Script MT", cursive', '#d41919', 96, -0.2]]);
    M.banner = own(new THREE.MeshBasicMaterial({ map: textTexture([['TAMIA Racing', 'italic 900 78px Arial, sans-serif', '#f4f4f6', 64, -0.2]], 1024, 128, null), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  }

  _mesh(geo, mat, x, y, z, parent = this.body, name = '') {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (name) m.name = name; parent.add(m); this.owned.push(geo); return m;
  }
  _box(w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = this.body) {
    const m = this._mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent); m.rotation.set(rx, ry, rz); return m;
  }

  _buildBody() {
    const M = this.mat, b = this.body, py = -DIMS.bodyPivotY; b.position.y = DIMS.bodyPivotY;
    const shell = this._mesh(loft(BODY, 32), M.paint, 0, py, 0, b, 'shell');
    this._mesh(loft(CABIN, 28), M.glass, 0, py, 0, b, 'glass');
    this._mesh(loft(ROOF, 24), M.carbon, 0, py, 0, b, 'roof');
    // kap mesin karbon + ventilasi
    const hood = [-2.2, -1.9, -1.5, -1.0, -0.62].map((z) => [z, 0.40 + (z + 2.2) * 0.12, stationAt(BODY, z, 3) - 0.04, stationAt(BODY, z, 3) + 0.014, 4]);
    this._mesh(loft(hood, 20), M.carbon, 0, py, 0, b, 'hood');
    for (const x of [-0.27, 0.27]) for (const z of [-1.5, -1.05]) {
      const y = stationAt(BODY, z, 3) + 0.022 + py, sl = Math.atan2(stationAt(BODY, z + 0.1, 3) - stationAt(BODY, z - 0.1, 3), 0.2);
      this._box(0.3, 0.016, 0.24, M.black, x, y, z, -sl); this._box(0.34, 0.012, 0.03, M.carbon, x, y + 0.008, z - 0.13, -sl); this._box(0.34, 0.012, 0.03, M.carbon, x, y + 0.008, z + 0.13, -sl);
    }
    // bumper depan: splitter, canard, intercooler, lubang udara
    this._box(1.98, 0.03, 0.46, M.carbon, 0, 0.13 + py, -2.12, 0.05);
    this._box(1.7, 0.06, 0.12, M.carbon, 0, 0.17 + py, -2.34);
    this._box(0.96, 0.17, 0.05, M.chrome, 0, 0.42 + py, -2.325); this._box(1.0, 0.2, 0.03, M.black, 0, 0.42 + py, -2.31);
    for (const s of [-1, 1]) {
      this._box(0.02, 0.11, 0.3, M.carbon, s * 0.98, 0.22 + py, -1.98, 0, 0, s * 0.15);
      this._box(0.3, 0.1, 0.03, M.black, s * 0.68, 0.38 + py, -2.2); // intake sudut
      this._box(0.08, 0.12, 2.1, M.carbon, s * 0.93, 0.2 + py, 0.05); // side skirt
      this._box(0.02, 0.14, 0.34, M.black, s * 0.965, 0.6 + py, -0.78); // ventilasi fender
      for (let i = 0; i < 4; i++) this._box(0.025, 0.012, 0.3, M.carbon, s * 0.972, 0.55 + i * 0.035 + py, -0.78);
      this._box(0.05, 0.05, 0.16, M.paint, s * 0.88, 1.02 + py, -0.37); this._box(0.15, 0.1, 0.1, M.paint, s * 0.8, 1.05 + py, -0.37); // spion
    }
    // plat nomor
    const pf = this._mesh(new THREE.PlaneGeometry(0.46, 0.23), M.plateFront, 0, 0.40 + py, -2.352, b); pf.rotation.y = Math.PI;
    this._mesh(new THREE.PlaneGeometry(0.46, 0.23), M.plateRear, 0, 0.55 + py, 2.296, b);
    // banner kaca depan
    const phi = Math.atan2(0.18, 0.22), bn = this._mesh(new THREE.PlaneGeometry(1.3, 0.16), M.banner, 0, 1.0 + py + 0.05, -0.51, b);
    bn.rotation.x = -Math.PI / 2 - phi; bn.position.y = 0.985 + py + 0.05; bn.position.z = -0.47;
    // interior sederhana
    this._box(1.3, 0.1, 0.4, M.interior, 0, 0.93 + py + 0.02, -0.32, -0.2);
    for (const x of [-0.36, 0.36]) { this._box(0.4, 0.5, 0.12, M.interior, x, 1.0 + py + 0.05, 0.55, -0.15); this._box(0.4, 0.08, 0.45, M.interior, x, 0.86 + py + 0.05, 0.3); }
    const sw = this._mesh(new THREE.TorusGeometry(0.17, 0.018, 8, 20), M.black, -0.36, 1.03 + py, -0.1, b); sw.rotation.x = -1.0;
    // diffuser + bumper belakang + knalpot
    this._box(1.5, 0.05, 0.55, M.carbon, 0, 0.27 + py, 2.08, 0.22); this._box(1.7, 0.05, 0.2, M.carbon, 0, 0.18 + py, 2.28, 0.1);
    for (let i = -3; i <= 3; i++) this._box(0.015, 0.1, 0.5, M.carbon, i * 0.21, 0.28 + py, 2.1, 0.22);
    for (const s of [-1, 1]) { const ex = this._mesh(new THREE.CylinderGeometry(0.07, 0.065, 0.4, 20, 1, true), M.chrome, s * 0.5, 0.4 + py, 2.3, b); ex.rotation.x = Math.PI / 2; this._box(0.11, 0.11, 0.02, M.black, s * 0.5, 0.4 + py, 2.2); }
    // sayap GT
    const wy = 1.46 + py;
    this._box(1.98, 0.035, 0.42, M.carbon, 0, wy, 2.08, -0.12); this._box(1.98, 0.03, 0.14, M.carbon, 0, wy - 0.02, 2.2, 0.35); this._box(1.98, 0.05, 0.015, M.carbon, 0, wy + 0.04, 2.27, -0.12);
    for (const s of [-1, 1]) {
      this._box(0.025, 0.34, 0.56, M.carbon, s * 0.99, wy, 2.08);
      this._box(0.05, 0.54, 0.06, M.carbon, s * 0.45, 1.2 + py, 1.98, -0.55); this._box(0.07, 0.05, 0.2, M.black, s * 0.45, 0.98 + py, 1.9);
    }
    // wide fender (flare) per roda
    const sh = new THREE.Shape(); sh.absarc(0, 0, 0.5, 0, Math.PI, false); sh.lineTo(-0.385, 0); sh.absarc(0, 0, 0.385, Math.PI, 0, true); sh.closePath();
    const flare = new THREE.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 20 });
    flare.translate(0, 0, -0.1); flare.rotateY(Math.PI / 2); this.owned.push(flare);
    for (const z of [DIMS.frontZ, DIMS.rearZ]) for (const s of [-1, 1]) {
      const f = new THREE.Mesh(flare, M.paint); f.position.set(s * 0.935, DIMS.wheelRadius + py + 0.02, z); b.add(f);
      const rv = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 8), M.chrome); rv.rotation.z = Math.PI / 2; rv.position.set(s * 1.04, 0.6 + py, z - 0.5); b.add(rv); this.owned.push(rv.geometry);
    }
    // aliran kap: rekahan panel depan
    this._box(1.26, 0.005, 0.02, M.black, 0, stationAt(BODY, -0.62, 3) + 0.012 + py, -0.62);
    this.shell = shell;
  }

  _buildLights() {
    const M = this.mat, b = this.body, py = -DIMS.bodyPivotY;
    this.tailMats = M.tail;
    for (const s of [-1, 1]) {
      this._box(0.62, 0.2, 0.05, M.lens, s * 0.47, 0.76 + py, 2.275, -0.05); // rumah lampu belakang
      for (const x of [0.25, 0.47, 0.69]) { const t = this._mesh(new THREE.TorusGeometry(0.075, 0.017, 10, 28), M.tail, s * x * 0.93, 0.76 + py, 2.305, b); t.rotation.x = -0.1; }
      this._box(0.15, 0.04, 0.02, M.reverse, s * 0.15, 0.55 + py, 2.3);
      // lampu depan: rumah, lensa projector + angel eye
      this._box(0.6, 0.19, 0.06, M.lens, s * 0.62, 0.6 + py, -2.15, 0.12, s * 0.18);
      for (const x of [0.48, 0.72]) {
        const ring = this._mesh(new THREE.TorusGeometry(0.075, 0.015, 10, 28), M.head, s * x, 0.6 + py, -2.19, b); ring.rotation.set(0.1, s * 0.15, 0);
        this._mesh(new THREE.CircleGeometry(0.058, 20), M.head, s * x, 0.6 + py, -2.185, b).rotation.y = Math.PI;
      }
      this._box(0.2, 0.06, 0.04, M.head, s * 0.2, 0.56 + py, -2.26); // lampu kabut/DRL
    }
    // nyala nitro (knalpot)
    this.flames = [-1, 1].map((s) => { const g = new THREE.ConeGeometry(0.07, 1, 12, 1, true); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.5); const f = this._mesh(g, M.flame, s * 0.5, 0.4 - DIMS.bodyPivotY, 2.48, b); f.castShadow = false; f.visible = false; return f; });
  }

  _buildWheels() {
    const R = DIMS.wheelRadius, M = this.mat;
    const pts = [[0.22, -0.15], [0.29, -0.155], [0.325, -0.13], [0.34, -0.07], [0.345, 0], [0.34, 0.07], [0.325, 0.13], [0.29, 0.155], [0.22, 0.15]].map(([r, y]) => new THREE.Vector2(r, y));
    const tire = new THREE.LatheGeometry(pts, 32); tire.rotateZ(-Math.PI / 2);
    const parts = [];
    const barrel = new THREE.LatheGeometry([[0.0, 0.07], [0.19, 0.085], [0.226, 0.125], [0.228, 0.1], [0.224, -0.12], [0.212, -0.135]].map(([r, y]) => new THREE.Vector2(r, y)), 28); barrel.rotateZ(-Math.PI / 2); parts.push(barrel);
    const cap = new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16); cap.rotateZ(-Math.PI / 2); cap.translate(0.1, 0, 0); parts.push(cap);
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.BoxGeometry(0.026, 0.19, 0.05); sp.translate(0.095, 0.135, 0); sp.rotateX((i / 10) * Math.PI * 2); parts.push(sp);
    }
    const rim = mergeGeometries(parts.map((g) => (g.index ? g : g.toNonIndexed()))); parts.forEach((g) => g.dispose());
    const disc = new THREE.CylinderGeometry(0.16, 0.16, 0.03, 32); disc.rotateZ(-Math.PI / 2); disc.translate(0.035, 0, 0);
    const cal = new THREE.BoxGeometry(0.075, 0.11, 0.17);
    this.owned.push(tire, rim, disc, cal);
    const defs = [['FL', DIMS.frontZ, -1, true], ['FR', DIMS.frontZ, 1, true], ['RL', DIMS.rearZ, -1, false], ['RR', DIMS.rearZ, 1, false]];
    for (const [id, z, side, front] of defs) {
      const pivot = new THREE.Group(); pivot.name = 'wheel_' + id; pivot.position.set(side * DIMS.halfTrack, R, z);
      const inner = new THREE.Group(); inner.name = 'inner_' + id; inner.rotation.y = side < 0 ? Math.PI : 0;
      const spin = new THREE.Group(); spin.name = 'spin_' + id;
      const t = new THREE.Mesh(tire, M.rubber); t.name = 'tire_' + id; const r = new THREE.Mesh(rim, M.rim); r.name = 'rim_' + id;
      const d = new THREE.Mesh(disc, M.disc); d.name = 'disc_' + id; const c = new THREE.Mesh(cal, M.caliper); c.name = 'caliper_' + id;
      c.position.set(0.04, -0.03, 0.14 * side);
      spin.add(t, r, d); inner.add(spin, c); pivot.add(inner); this.group.add(pivot);
      this.wheels.push({ id, side, front, pivot, inner, spin, tire: t, rim: r, disc: d, caliper: c });
    }
  }

  /** Nyalakan/matikan lampu depan. */
  setHeadlights(on) { this.mat.head.emissiveIntensity = on ? 2.2 : 0.05; }
  /** Lampu rem (terang saat mengerem). */
  setBrakeLights(on) { this.mat.tail.emissiveIntensity = on ? 3.2 : 0.9; }
  /** Lampu mundur. */
  setReverse(on) { this.mat.reverse.emissiveIntensity = on ? 2.5 : 0; }
  /** Nyala knalpot nitro, 0..1 (dengan kedip). */
  setNitro(level) {
    for (const f of this.flames) { f.visible = level > 0.02; if (f.visible) f.scale.set(1, 1, 0.5 + level * (1.3 + Math.random() * 0.7)); }
  }
  /** Panas disc rem 0..1 (disc membara). */
  setBrakeHeat(h) { this.mat.disc.emissiveIntensity = h * 1.8; }
  /** Warna cat (hex). */
  setPaint(hex) { this.mat.paint.color.set(hex); }

  /** Bebaskan geometri/material/tekstur. */
  dispose() {
    this.owned.forEach((o) => o.dispose && o.dispose());
    Object.values(this.mat).forEach((m) => { if (m.map && m.map.isCanvasTexture) m.map.dispose(); });
    this.group.removeFromParent();
  }
}
