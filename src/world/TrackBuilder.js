import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { splinePoint, smoothstep, mulberry32 } from '../utils/MathUtils.js';

/** Dimensi jalan (meter): setengah lebar aspal, bahu, tepi total, offset guardrail, jarak antar sampel. */
export const ROAD = { half: 4.5, shoulder: 2, edge: 6.5, rail: 6.0, step: 2.5 };

/** Titik kontrol loop (x,y,z): garis start di (0,0,0) menghadap -Z; tanjakan ±10%, S-curve, hairpin kiri di puncak, turunan di sisi barat. */
export const CONTROL = [
  [0, 0, 0], [10, 2, -90], [50, 6, -170], [10, 12, -250], [-35, 18, -330], [10, 26, -410], [20, 34, -440],
  [45, 40, -490], [20, 46, -540], [-30, 50, -545], [-60, 52, -505], [-90, 50, -470], [-170, 44, -420], [-140, 38, -340],
  [-200, 30, -270], [-150, 22, -200], [-210, 14, -130], [-160, 8, -50], [-120, 4, 30], [-50, 1, 75], [5, 0.2, 45],
].map(([x, y, z]) => ({ x, y, z }));

const h2 = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
/** Value noise 2D 0..1. */
export function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return h2(ix, iy) * (1 - u) * (1 - v) + h2(ix + 1, iy) * u * (1 - v) + h2(ix, iy + 1) * (1 - u) * v + h2(ix + 1, iy + 1) * u * v;
}
/** fBm 0..~1. */
export const fbm = (x, y, o = 4) => { let a = 0.5, s = 0, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2; a *= 0.5; } return s; };

/** Buat InstancedMesh per sel grid (frustum culling efektif). Mengembalikan array mesh (userData.total = jumlah). */
export function chunkedInstances(parent, geo, mat, matrices, { cell = 150, colors = null, cast = true, receive = true } = {}) {
  const groups = new Map(), out = [];
  matrices.forEach((m, i) => { const k = Math.floor(m.elements[12] / cell) + ',' + Math.floor(m.elements[14] / cell); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
  for (const idx of groups.values()) {
    const im = new THREE.InstancedMesh(geo, mat, idx.length);
    idx.forEach((mi, j) => { im.setMatrixAt(j, matrices[mi]); if (colors) im.setColorAt(j, colors[mi]); });
    im.instanceMatrix.setUsage(THREE.StaticDrawUsage); im.castShadow = cast; im.receiveShadow = receive; im.userData.total = idx.length;
    im.computeBoundingSphere(); parent.add(im); out.push(im);
  }
  return out;
}

/**
 * Jalur gunung: spline loop → sampel merata → mesh aspal (UV 9 m), bahu, tanggul, tebing batu (kiri),
 * guardrail + tiang (kanan), rambu chevron, semak, garis start. Juga query spasial (nearest sample).
 */
export class TrackBuilder {
  constructor(tx, { quality = 'high' } = {}) { this.tx = tx; this.quality = quality; this.group = new THREE.Group(); this.group.name = 'Track'; this.samples = []; this.checkpoints = []; this.instanced = []; }

  /** Bangun seluruh jalur; mengembalikan this. */
  build() { this._sample(); this._index(); this._meshes(); this._checkpoints(); return this; }

  _sample() {
    const N = 4000, dense = []; for (let i = 0; i < N; i++) dense.push(splinePoint(CONTROL, i / N, true)); dense.push(dense[0]);
    const cum = [0]; for (let i = 1; i <= N; i++) cum[i] = cum[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].z - dense[i - 1].z);
    const L = this.length = cum[N], M = Math.round(L / ROAD.step), step = this.step = L / M; let j = 0;
    for (let m = 0; m < M; m++) {
      const d = m * step; while (cum[j + 1] < d) j++;
      const u = (d - cum[j]) / (cum[j + 1] - cum[j]), a = dense[j], b = dense[j + 1];
      this.samples.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u, dist: d });
    }
    const S = this.samples;
    for (let pass = 0; pass < 4; pass++) { // haluskan profil tinggi (batasi kemiringan puncak)
      const ys = S.map((p) => p.y), w = 7;
      S.forEach((p, i) => { let a = 0; for (let k = -w; k <= w; k++) a += ys[(i + k + M) % M]; p.y = a / (2 * w + 1); });
    }
    S.forEach((p, i) => {
      const n = S[(i + 1) % M], q = S[(i - 1 + M) % M], dx = n.x - q.x, dz = n.z - q.z, l = Math.hypot(dx, dz);
      p.tx = dx / l; p.tz = dz / l; p.lx = p.tz; p.lz = -p.tx; p.yaw = Math.atan2(-p.tx, -p.tz); p.t = i / M;
      p.c = smoothstep(0.1, 0.45, 0.5 + 0.5 * Math.sin(p.t * Math.PI * 7 + 0.6)) * smoothstep(0.03, 0.08, Math.min(p.t, 1 - p.t));
    });
    S.forEach((p, i) => { const n = S[(i + 1) % M], cr = p.tx * n.tz - p.tz * n.tx; p.turn = cr / step; });
    S.forEach((p, i) => { let k = 0; for (let j = -4; j <= 4; j++) k += S[(i + j + M) % M].turn; p.c *= 1 - smoothstep(0.018, 0.035, -k / 9); }); // tebing hilang di sisi dalam tikungan kiri tajam
  }

  _index() {
    this.grid = new Map(); this.coarse = new Map(); let sy = 0;
    this.samples.forEach((p, i) => {
      sy += p.y; const k = Math.floor(p.x / 30) + ',' + Math.floor(p.z / 30); if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(i);
      if (i % 5 === 0) { const kc = Math.floor(p.x / 60) + ',' + Math.floor(p.z / 60); if (!this.coarse.has(kc)) this.coarse.set(kc, []); this.coarse.get(kc).push(i); }
    });
    this.meanY = sy / this.samples.length;
  }

  /** Sampel terdekat → {i,d,s,along,y,c,yaw}; s>0 = kiri jalur. null bila > 180 m. */
  query(x, z) {
    const cx = Math.floor(x / 30), cz = Math.floor(z / 30); let best = -1, bd = 1e12;
    for (const r of [1, 2, 4, 6]) {
      for (let a = cx - r; a <= cx + r; a++) for (let b = cz - r; b <= cz + r; b++) {
        const l = this.grid.get(a + ',' + b); if (!l) continue;
        for (const i of l) { const p = this.samples[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } }
      }
      if (best >= 0 && Math.sqrt(bd) <= r * 30) break;
    }
    if (best < 0) return null;
    const P = this.samples[best], vx = x - P.x, vz = z - P.z, along = vx * P.tx + vz * P.tz, s = vx * P.lx + vz * P.lz, M = this.samples.length;
    const Q = this.samples[(best + (along > 0 ? 1 : M - 1)) % M], f = Math.min(1, Math.abs(along) / this.step);
    return { i: best, d: Math.hypot(s, along), s, along, y: P.y + (Q.y - P.y) * f, c: P.c, yaw: P.yaw };
  }

  /** Tinggi jalur yang dihaluskan (gaussian tergeser) → dasar pegunungan yang kontinu. */
  smoothY(x, z) {
    const cx = Math.floor(x / 60), cz = Math.floor(z / 60), R2 = 140 * 140, s2 = 60 * 60, e0 = Math.exp(-R2 / s2); let sw = 0.05, sy = 0.05 * this.meanY;
    for (let a = cx - 3; a <= cx + 3; a++) for (let b = cz - 3; b <= cz + 3; b++) {
      const l = this.coarse.get(a + ',' + b); if (!l) continue;
      for (const i of l) { const p = this.samples[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d >= R2) continue; const w = Math.exp(-d / s2) - e0; sw += w; sy += w * p.y; }
    }
    return sy / sw;
  }

  /** Ribbon: prof = [[s,dy],...] (s naik ke kiri); uv(s,k,dist) → [u,v]; scale(P) mengalikan dy; hook(s,dy,P,k,dist) → [s,dy]. */
  _ribbon(prof, uv, { scale = null, hook = null } = {}) {
    const M = this.samples.length, K = prof.length, pos = new Float32Array((M + 1) * K * 3), uvs = new Float32Array((M + 1) * K * 2), idx = [];
    for (let i = 0; i <= M; i++) {
      const P = this.samples[i % M], dist = i * this.step, sc = scale ? scale(P) : 1;
      for (let k = 0; k < K; k++) {
        let s = prof[k][0], dy = prof[k][1] * sc; if (hook) [s, dy] = hook(s, dy, P, k, dist);
        const o = (i * K + k) * 3; pos[o] = P.x + P.lx * s; pos[o + 1] = P.y + dy; pos[o + 2] = P.z + P.lz * s;
        const [u, v] = uv(s, k, dist); uvs[(i * K + k) * 2] = u; uvs[(i * K + k) * 2 + 1] = v;
        if (i < M && k < K - 1) { const a = i * K + k, b = a + K; idx.push(a, b, a + 1, a + 1, b, b + 1); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }

  _meshes() {
    const tx = this.tx, E = ROAD.edge, H = ROAD.half, add = (geo, mat, cast = false, name = '') => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.castShadow = cast; m.name = name; this.group.add(m); return m; };
    // Aspal: U melintang 0..1 (9 m), V = jarak/9 (tekstur 512 px = 9 m).
    add(this._ribbon([[-H, 0], [0, 0.0], [H, 0]], (s, k, d) => [(s + H) / (2 * H), d / 9]), tx.material('roadLane', { envMapIntensity: 0.35 }), false, 'Road');
    // Bahu kerikil/tanah kedua sisi.
    const shL = this._ribbon([[H, -0.03], [E, -0.05]], (s, k, d) => [s * 0.35, d / 3.5]), shR = this._ribbon([[-E, -0.05], [-H, -0.03]], (s, k, d) => [s * 0.35, d / 3.5]);
    add(mergeGeometries([shL, shR]), tx.material('dirt', { envMapIntensity: 0.2 }), false, 'Shoulders');
    // Tanggul rumput (menutup celah ke terrain).
    const emL = this._ribbon([[E, -0.05], [13, -3.2]], (s, k, d) => [d / 7, (s - E) / 7]), emR = this._ribbon([[-13, -3.2], [-E, -0.05]], (s, k, d) => [d / 7, (s + 13) / 7]);
    add(mergeGeometries([emL, emR]), tx.material('grass', { envMapIntensity: 0.2 }), false, 'Embankment');
    // Tebing batu kiri: profil bertingkat, tinggi ∝ c, displacement noise.
    const prof = [[E + 0.2, -0.4], [E + 0.9, 1.5], [E + 2.2, 5], [E + 3.6, 9], [E + 5.0, 12], [E + 8, 12.4], [E + 8.5, -3]], vk = [0]; for (let k = 1; k < prof.length; k++) vk[k] = vk[k - 1] + Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]);
    const cliff = this._ribbon(prof, (s, k, d) => [d / 7, vk[k] / 7], {
      scale: (P) => P.c,
      hook: (s, dy, P, k, d) => { if (k === 0 || k === 6) return [s, dy]; const n = vnoise(d * 0.3, k * 1.9) - 0.5, n2 = vnoise(d * 0.9 + 9, k * 3.1) - 0.5; return [s + n * 1.6 * P.c, dy + n2 * 1.4 * P.c]; },
    });
    add(cliff, tx.material('cliffRock', { envMapIntensity: 0.3, side: THREE.DoubleSide }), true, 'Cliff');
    // Guardrail W-beam (kanan) + tiang instanced.
    const rail = this._ribbon([[-ROAD.rail, 0.42], [-ROAD.rail, 0.76]], (s, k, d) => [d / 4, k]);
    add(rail, tx.material('guardrail', { metalness: 0.85, roughness: 0.8, envMapIntensity: 1, side: THREE.DoubleSide }), true, 'Guardrail');
    const postGeo = new THREE.BoxGeometry(0.12, 0.95, 0.12).translate(0, 0.42, 0), pm = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    this.samples.forEach((P, i) => { if (i % 2) return; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), P.yaw); pm.push(m4.clone().compose(new THREE.Vector3(P.x - P.lx * (ROAD.rail + 0.12), P.y - 0.05, P.z - P.lz * (ROAD.rail + 0.12)), q.clone(), one)); });
    this.instanced.push(...chunkedInstances(this.group, postGeo, tx.material('guardrail', { metalness: 0.7, roughness: 0.9 }), pm, { cell: 120 }));
    // Rambu chevron di tikungan tajam (luar tikungan).
    const sg = new THREE.PlaneGeometry(1.1, 1.1).translate(0, 1.9, 0), pg = new THREE.CylinderGeometry(0.04, 0.04, 1.6, 6).translate(0, 0.8, 0), sm = [], pmx = [];
    let last = -99;
    this.samples.forEach((P, i) => {
      if (Math.abs(P.turn) < 0.012 || i - last < 6) return; last = i; const left = P.turn < 0, side = left ? -1 : 1, off = left ? ROAD.rail + 0.5 : E + 0.4;
      const pos = new THREE.Vector3(P.x + P.lx * side * off, P.y, P.z + P.lz * side * off); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), P.yaw);
      sm.push(m4.clone().compose(pos, q.clone(), new THREE.Vector3(left ? 1 : -1, 1, 1))); pmx.push(m4.clone().compose(pos, q.clone(), one));
    });
    this.instanced.push(...chunkedInstances(this.group, sg, new THREE.MeshStandardMaterial({ map: tx.get('chevron').map, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.1 }), sm, { cell: 400, receive: false }));
    this.instanced.push(...chunkedInstances(this.group, pg, new THREE.MeshStandardMaterial({ color: 0x7d838a, metalness: 0.8, roughness: 0.5 }), pmx, { cell: 400, receive: false }));
    // Semak tepi jalan (ikosahedron rendah, warna per instance).
    const r = mulberry32(404), shrubGeo = new THREE.IcosahedronGeometry(0.7, 0), sh = [], cols = [];
    this.samples.forEach((P, i) => {
      if (i % 2 || r() < 0.3) return; const right = r() < 0.55 || P.c < 0.3, s = right ? -(E + 0.5 + r() * 4.5) : E + 0.5 + r() * 0.8, sc = 0.6 + r() * 1.1;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28); sh.push(m4.clone().compose(new THREE.Vector3(P.x + P.lx * s, P.y - (right ? 0.1 + Math.max(0, -s - E) * 0.4 : 0.1), P.z + P.lz * s), q.clone(), new THREE.Vector3(sc * 1.3, sc * 0.8, sc * 1.3)));
      cols.push(new THREE.Color().setHSL(0.24 + r() * 0.08, 0.5, 0.18 + r() * 0.12));
    });
    this.instanced.push(...chunkedInstances(this.group, shrubGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), sh, { cell: 120, colors: cols }));
    // Garis start/finish.
    const S0 = this.samples[0], line = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 1.4).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tx.get('checker').map, roughness: 0.7 }));
    line.position.set(S0.x, S0.y + 0.015, S0.z); line.rotation.y = S0.yaw; line.receiveShadow = true; this.group.add(line);
  }

  _checkpoints() {
    const M = this.samples.length, K = 12;
    for (let k = 0; k < K; k++) {
      const i = Math.round(k / K * M) % M, P = this.samples[i];
      this.checkpoints.push({ id: k, name: k === 0 ? 'Start/Finish' : 'CP' + k, index: i, t: i / M, dist: P.dist, position: { x: P.x, y: P.y, z: P.z }, yaw: P.yaw, width: 2 * ROAD.edge, radius: 14 });
    }
    const P = this.samples[0];
    this.gridSlots = Array.from({ length: 8 }, (_, k) => {
      const back = 8 + 7 * Math.floor(k / 2), lat = k % 2 ? 2.2 : -2.2;
      return { position: { x: P.x - P.tx * back + P.lx * lat, y: P.y, z: P.z - P.tz * back + P.lz * lat }, yaw: P.yaw };
    });
  }

  /** Info posisi pada jalur: t (0..1), jarak sepanjang jalur, offset lateral, apakah di aspal, yaw jalur. */
  getInfo(x, z) {
    const q = this.query(x, z); if (!q) return null;
    return { t: q.i / this.samples.length, distance: this.samples[q.i].dist, lateral: q.s, onRoad: Math.abs(q.s) <= ROAD.half, y: q.y, yaw: q.yaw };
  }
}
