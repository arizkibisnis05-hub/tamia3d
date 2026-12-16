import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { smoothstep, lerp, mulberry32 } from '../utils/MathUtils.js';
import { fbm, vnoise, chunkedInstances, ROAD } from './TrackBuilder.js';

/** Batas terrain (pusat, setengah ukuran) dan resolusi grid (m). */
export const TERRAIN = { cx: -70, cz: -285, hx: 490, hz: 615, res: 6 };

const SKY_VS = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position = p.xyww; }`;
const SKY_FS = `varying vec3 vDir; uniform vec3 uSun, uTop, uHor; uniform float uTime;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fb(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p*=2.03; a*=.5; } return s; }
void main(){
  vec3 d = normalize(vDir); float h = clamp(d.y, 0., 1.);
  vec3 col = mix(uHor, uTop, pow(h, .5));
  float sd = max(dot(d, uSun), 0.);
  col += vec3(1., .86, .62) * (pow(sd, 1500.) * 9. + pow(sd, 28.) * .32 + pow(sd, 6.) * .06);
  vec2 p = d.xz / (d.y + .22) * 1.3 + vec2(uTime * .006, 0.);
  float n = fb(p), cl = smoothstep(.48, .86, n) * smoothstep(.02, .22, d.y);
  col = mix(col, vec3(1., .99, .97), cl * .85);
  col = mix(col, uHor, smoothstep(0., -.25, d.y));
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * Lingkungan pegunungan: terrain displacement (splat rumput/batu), kubah langit gradien + awan + matahari,
 * cincin pegunungan jauh, sprite kabut lembah, hutan pinus InstancedMesh ber-chunk (frustum culling).
 */
export class MountainEnvironment {
  /** @param flatten fungsi (x,z)→0..1 untuk meratakan terrain di area garasi. */
  constructor(engine, tx, track, { flatten = () => 0, flatY = 0, garageBox = null } = {}) {
    this.engine = engine; this.tx = tx; this.track = track; this.flatten = flatten; this.flatY = flatY; this.garageBox = garageBox;
    this.group = new THREE.Group(); this.group.name = 'Mountain'; this.forest = []; this.sunDir = engine.sunOffset.clone().normalize(); this.time = 0;
  }

  build() { this._terrain(); this._sky(); this._ring(); this._mist(); this._forest(); this._lighting(); return this; }

  /** Fungsi ketinggian analitik (m). */
  _h(x, z) {
    const T = this.track, q = T.query(x, z), E = ROAD.edge, B = TERRAIN, qd = q ? q.d : 999;
    const rim = 150 * smoothstep(0.62, 1, Math.max(Math.abs((x - B.cx) / B.hx), Math.abs((z - B.cz) / B.hz))) * (0.7 + 0.6 * vnoise(x * 0.01, z * 0.01));
    const far = T.smoothY(x, z) - 2.2 + 70 * Math.pow(Math.max(0, 1 - Math.abs(2 * fbm(x * 0.0032 + 7, z * 0.0032 + 3, 4) - 1)), 1.7) * smoothstep(60, 220, qd) + 14 * fbm(x * 0.02, z * 0.02, 3) * smoothstep(E + 8, E + 40, qd) + rim;
    let h = far;
    if (q) {
      const s = q.s, near = q.y - 2.2 + (s > 0 ? (12.4 * q.c + 2.2) * smoothstep(E + 8.5, E + 15, s) : -16 * smoothstep(7, 45, -s)) + 3 * fbm(x * 0.05, z * 0.05, 2) * smoothstep(E + 8, E + 30, q.d);
      h = lerp(near, far, smoothstep(E + 8, E + 42, q.d));
    }
    const f = this.flatten(x, z); return f > 0 ? lerp(h, this.flatY - 0.35, f) : h;
  }

  /** Tinggi terrain (bilinear dari grid). */
  heightAt(x, z) {
    const B = TERRAIN, fx = (x - (B.cx - B.hx)) / B.res, fz = (z - (B.cz - B.hz)) / B.res;
    const ix = Math.max(0, Math.min(this.nx - 2, Math.floor(fx))), iz = Math.max(0, Math.min(this.nz - 2, Math.floor(fz))), u = Math.min(1, Math.max(0, fx - ix)), v = Math.min(1, Math.max(0, fz - iz)), g = this.heights, nx = this.nx;
    return lerp(lerp(g[iz * nx + ix], g[iz * nx + ix + 1], u), lerp(g[(iz + 1) * nx + ix], g[(iz + 1) * nx + ix + 1], u), v);
  }

  _terrain() {
    const B = TERRAIN, nx = this.nx = Math.round(2 * B.hx / B.res) + 1, nz = this.nz = Math.round(2 * B.hz / B.res) + 1, n = nx * nz;
    const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), heights = this.heights = new Float32Array(n), idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const i = iz * nx + ix, x = B.cx - B.hx + ix * B.res, z = B.cz - B.hz + iz * B.res, h = heights[i] = this._h(x, z);
      pos[i * 3] = x; pos[i * 3 + 1] = h; pos[i * 3 + 2] = z; uv[i * 2] = x * 0.12; uv[i * 2 + 1] = z * 0.12;
    }
    let t = 0; for (let iz = 0; iz < nz - 1; iz++) for (let ix = 0; ix < nx - 1; ix++) { const a = iz * nx + ix, b = a + 1, c = a + nx, d = c + 1; idx[t++] = a; idx[t++] = c; idx[t++] = b; idx[t++] = b; idx[t++] = c; idx[t++] = d; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
    const nrm = g.attributes.normal, rock = new Float32Array(n), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const ny = nrm.getY(i), alt = heights[i], k = 0.78 + 0.22 * vnoise(pos[i * 3] * 0.05, pos[i * 3 + 2] * 0.05);
      rock[i] = Math.min(1, smoothstep(0.2, 0.5, 1 - ny) + smoothstep(120, 200, alt) * 0.5); const sh = k * (0.9 - 0.25 * smoothstep(5, 90, alt) + 0.2 * smoothstep(120, 220, alt));
      col[i * 3] = sh; col[i * 3 + 1] = sh; col[i * 3 + 2] = sh * 0.97;
    }
    g.setAttribute('aRock', new THREE.BufferAttribute(rock, 1)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeBoundingSphere();
    const gs = this.tx.get('grass'), rk = this.tx.get('cliffRock').map;
    const mat = new THREE.MeshStandardMaterial({ map: gs.map, normalMap: gs.normalMap, roughness: 1, metalness: 0, vertexColors: true, envMapIntensity: 0.25 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uRock = { value: rk };
      sh.vertexShader = 'attribute float aRock; varying float vRock;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRock = aRock;');
      sh.fragmentShader = 'uniform sampler2D uRock; varying float vRock;\n' + sh.fragmentShader.replace('#include <map_fragment>', 'vec4 gT = texture2D(map, vMapUv); vec4 rT = texture2D(uRock, vMapUv * 0.6); diffuseColor *= mix(gT, rT, vRock);');
    };
    this.terrain = new THREE.Mesh(g, mat); this.terrain.receiveShadow = true; this.terrain.name = 'Terrain'; this.group.add(this.terrain);
  }

  _sky() {
    const u = { uSun: { value: this.sunDir.clone() }, uTop: { value: new THREE.Color(0x2a66c8) }, uHor: { value: new THREE.Color(0xb9d6f0) }, uTime: { value: 0 } };
    const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat); this.sky.frustumCulled = false; this.sky.renderOrder = -10; this.skyU = u; this.group.add(this.sky);
    // Environment map PBR dari langit (menggantikan RoomEnvironment).
    const e = this.engine, sc = new THREE.Scene(), m2 = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat.clone()); sc.add(m2);
    const pm = new THREE.PMREMGenerator(e.renderer); const old = e.scene.environment; e.scene.environment = pm.fromScene(sc, 0.02).texture; pm.dispose(); if (old) old.dispose();
    e.scene.background = new THREE.Color(0xb9d6f0); e.scene.fog = new THREE.FogExp2(0xb7d2ec, 0.0019);
  }

  _ring() {
    const SEG = 160, rows = [[900, -80, 0.55], [870, 0.5, 0.8], [830, 1, 1]], pos = [], col = [], idx = [], c1 = new THREE.Color(0x8fa9c4), c2 = new THREE.Color(0x5f7f9a), c3 = new THREE.Color(0x4a6a66), c = new THREE.Color();
    for (let i = 0; i <= SEG; i++) {
      const a = i / SEG * Math.PI * 2, H = 170 + 190 * fbm(Math.cos(a) * 1.6 + 5, Math.sin(a) * 1.6 + 5, 4);
      rows.forEach(([r, hy, f], j) => { pos.push(Math.cos(a) * r, hy < 0 ? hy : hy * H, Math.sin(a) * r); c.copy(j === 0 ? c1 : j === 1 ? c2 : c3).lerp(c1, 0.15); col.push(c.r, c.g, c.b); });
    }
    for (let i = 0; i < SEG; i++) for (let j = 0; j < 2; j++) { const a = i * 3 + j, b = a + 3; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    this.ring = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: true, side: THREE.DoubleSide })); this.ring.frustumCulled = false; this.group.add(this.ring);
  }

  _mist() {
    const r = mulberry32(808), mat = new THREE.SpriteMaterial({ map: this.tx.get('mist').map, transparent: true, opacity: 0.32, depthWrite: false, color: 0xffffff }); this.mist = [];
    for (let i = 0; i < 26; i++) {
      const x = TERRAIN.cx + (r() - 0.5) * TERRAIN.hx * 1.5, z = TERRAIN.cz + (r() - 0.5) * TERRAIN.hz * 1.6, s = new THREE.Sprite(mat);
      s.position.set(x, this.heightAt(x, z) + 10 + r() * 28, z); s.scale.setScalar(110 + r() * 130); s.scale.y *= 0.45; s.userData = { ox: x, ph: r() * 6.28, sp: 0.03 + r() * 0.05 }; this.group.add(s); this.mist.push(s);
    }
  }

  _forest() {
    const r = mulberry32(1234), T = this.track, E = ROAD.edge, B = TERRAIN, trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 6, 5).translate(0, 3, 0), cones = [], col = new THREE.Color();
    [[2.6, 2.5, 4.4], [4.9, 2.1, 3.9], [7.0, 1.6, 3.4], [8.9, 1.05, 3.0]].forEach(([y, rad, h]) => {
      const c = new THREE.ConeGeometry(rad, h, 7, 1, true).translate(0, y + h / 2 - 0.4, 0), p = c.attributes.position, cc = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const t = (p.getY(i) - (y - 0.4)) / h, sh = 0.5 + 0.5 * t; cc[i * 3] = 0.1 * sh + 0.04; cc[i * 3 + 1] = 0.3 * sh + 0.05; cc[i * 3 + 2] = 0.12 * sh + 0.03; }
      c.setAttribute('color', new THREE.BufferAttribute(cc, 3)); cones.push(c);
    });
    const leafGeo = mergeGeometries(cones), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), mats = [], cols = [], want = 3200, M = T.samples.length;
    for (let tries = 0; tries < want * 4 && mats.length < want; tries++) {
      let x, z;
      if (r() < 0.6) { const P = T.samples[r() * M | 0], s = (r() < 0.5 ? -1 : 1) * (10 + r() * 70); x = P.x + P.lx * s; z = P.z + P.lz * s; } else { x = B.cx + (r() - 0.5) * B.hx * 1.9; z = B.cz + (r() - 0.5) * B.hz * 1.9; }
      if (Math.abs(x - B.cx) > B.hx - 8 || Math.abs(z - B.cz) > B.hz - 8 || this.flatten(x, z) > 0.01) continue;
      const q0 = T.query(x, z); if (q0 && (q0.d < 9 || (q0.s > 0 && q0.s < E + 10.5) || (q0.s < 0 && -q0.s < 9))) continue;
      const h = this.heightAt(x, z), sl = Math.hypot(this.heightAt(x + 3, z) - h, this.heightAt(x, z + 3) - h) / 3; if (sl > 0.85 || h > 190) continue;
      const sc = 0.75 + r() * 0.9; q.setFromAxisAngle(up, r() * 6.28);
      mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.3, z), q.clone(), new THREE.Vector3(sc, sc * (0.9 + r() * 0.35), sc)));
      cols.push(new THREE.Color().setHSL(0.27 + r() * 0.06, 0.45, 0.8 + r() * 0.4 > 1 ? 0.55 : 0.5 + r() * 0.15));
    }
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, flatShading: true, side: THREE.DoubleSide, envMapIntensity: 0.3 }), trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3526, roughness: 1 });
    const white = mats.map(() => col.set(0xffffff).clone());
    const leaves = chunkedInstances(this.group, leafGeo, leafMat, mats, { cell: 160, colors: cols }), trunks = chunkedInstances(this.group, trunkGeo, trunkMat, mats, { cell: 160, colors: white });
    this.forest = [...leaves, ...trunks]; this.treeCount = mats.length;
  }

  /** Atur matahari/lampu engine agar cocok dengan langit siang pegunungan. */
  _lighting() {
    const e = this.engine; e.sunOffset.set(70, 110, 50); e.sun.color.set(0xfff0d8); e.sun.intensity = 3.4;
    const sc = e.sun.shadow.camera; sc.left = sc.bottom = -70; sc.right = sc.top = 70; sc.far = 400; sc.updateProjectionMatrix(); e.sun.shadow.normalBias = 0.06;
    e.scene.traverse((o) => { if (o.isHemisphereLight) { o.color.set(0x9cc4ff); o.groundColor.set(0x4a5a3a); o.intensity = 0.9; } else if (o.isDirectionalLight && o !== e.sun) { o.color.set(0xbcd4ff); o.intensity = 0.25; } });
    e.renderer.toneMappingExposure = 1.0;
  }

  /** Kerapatan pohon 0..1 (kualitas) dan bayangan pohon. */
  setDetail(density, shadows) { this.forest.forEach((m) => { m.count = Math.max(1, Math.floor(m.userData.total * density)); m.castShadow = shadows; }); }

  /** Dipanggil tiap frame render: kubah langit/cincin mengikuti kamera, kabut bergerak pelan. */
  update(dt, cam) {
    this.time += dt; this.skyU.uTime.value = this.time; this.sky.position.copy(cam.position); this.ring.position.set(cam.position.x, 0, cam.position.z);
    for (const s of this.mist) s.position.x = s.userData.ox + Math.sin(this.time * s.userData.sp + s.userData.ph) * 40;
  }
}
