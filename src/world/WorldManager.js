import * as THREE from 'three';
import { smoothstep } from '../utils/MathUtils.js';
import { ProceduralTextures } from './ProceduralTextures.js';
import { TrackBuilder, ROAD } from './TrackBuilder.js';
import { MountainEnvironment, TERRAIN } from './MountainEnvironment.js';
import { GarageMontage } from './GarageMontage.js';

/** Level kualitas → kerapatan pohon & bayangan pohon. */
const DETAIL = { low: [0.35, false], medium: [0.65, false], high: [1, true] };

/**
 * Orkestrator dunia: tekstur → jalur → bengkel → gunung. Menyediakan spawn, checkpoint, bounds,
 * tinggi tanah, query jalur, dan collider sederhana (guardrail, tebing, dinding bengkel, batas map).
 */
export class WorldManager {
  constructor(engine) {
    this.engine = engine; this.group = new THREE.Group(); this.group.name = 'World'; this.built = false;
    this.garageBox = { x: 95, z: 30, w: 48, d: 36 };
  }

  /** Bangun dunia (async); onProgress(p 0..1, label). */
  async build(onProgress = () => {}) {
    const e = this.engine, gb = this.garageBox, pause = () => new Promise((r) => setTimeout(r, 16));
    this.tx = new ProceduralTextures(e.renderer.capabilities.getMaxAnisotropy());
    await this.tx.build((p, t) => onProgress(p * 0.35, t));
    onProgress(0.4, 'Membangun jalur gunung...'); await pause();
    this.track = new TrackBuilder(this.tx, { quality: e.quality }).build(); this.group.add(this.track.group);
    onProgress(0.5, 'Membangun garasi montage...'); await pause();
    this.garage = new GarageMontage(e, this.tx, { x: gb.x, z: gb.z, y: 0, width: gb.w, depth: gb.d, trackX: 5 }).build(); this.group.add(this.garage.group);
    onProgress(0.6, 'Membentuk pegunungan & hutan...'); await pause();
    const ap = this.garage.apron;
    const flatten = (x, z) => {
      const dx = Math.max(Math.abs(x - gb.x) - gb.w / 2, 0), dz = Math.max(Math.abs(z - gb.z) - gb.d / 2, 0), dg = Math.hypot(dx, dz);
      const ax = x < ap.x0 ? ap.x0 - x : x > ap.x1 ? x - ap.x1 : 0, da = Math.hypot(ax, z - ap.z);
      return Math.max(1 - smoothstep(6, 45, dg), 1 - smoothstep(10, 40, da));
    };
    this.env = new MountainEnvironment(e, this.tx, this.track, { flatten, flatY: 0, garageBox: gb }).build(); this.group.add(this.env.group);
    e.scene.add(this.group);
    // Ekspor data balapan.
    const S = this.track.samples; let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const p of S) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
    this.checkpoints = this.track.checkpoints; this.trackLength = this.track.length;
    this.spawns = { garage: this.garage.spawn, track: this.track.gridSlots[0], grid: this.track.gridSlots };
    this.bounds = { minX: TERRAIN.cx - TERRAIN.hx + 40, maxX: TERRAIN.cx + TERRAIN.hx - 40, minZ: TERRAIN.cz - TERRAIN.hz + 40, maxZ: TERRAIN.cz + TERRAIN.hz - 40, track: { minX, maxX, minZ, maxZ } };
    this.colliders = this.garage.colliders;
    this._offRender = e.addRender((a, dt) => this.env.update(dt, e.camera));
    this.setQuality(e.quality || 'high'); this.built = true; onProgress(1, 'Dunia siap');
    return this;
  }

  /** Kualitas: kerapatan pohon, bayangan pohon. */
  setQuality(level) { const [d, s] = DETAIL[level] || DETAIL.medium; this.env.setDetail(d, s); }

  /** Tinggi permukaan tempat berdiri di (x,z): lantai bengkel, apron, aspal/bahu, atau terrain. */
  getGroundHeight(x, z) {
    const g = this.garage, ap = g.apron;
    if (g.contains(x, z)) return g.y + 0.02;
    if (x >= ap.x0 && x <= ap.x1 && Math.abs(z - ap.z) <= ap.half) return g.y + 0.03;
    const q = this.track.query(x, z); if (q && Math.abs(q.s) <= ROAD.edge && Math.abs(q.along) < 4) return q.y;
    return this.env.heightAt(x, z);
  }

  /** Info jalur: {t, distance, lateral, onRoad, y, yaw} atau null bila jauh. */
  getTrackInfo(x, z) { return this.track.getInfo(x, z); }

  /**
   * Collider sederhana. Mendorong `pos` ({x,z}) keluar dari rintangan: batas map, guardrail (kanan), tebing (kiri, bila ada),
   * AABB bengkel. Mengembalikan {hit, nx, nz, type}.
   */
  collide(pos, radius = 1.1) {
    const b = this.bounds, res = { hit: false, nx: 0, nz: 0, type: '' }, hitAt = (nx, nz, type) => { res.hit = true; res.nx = nx; res.nz = nz; res.type = type; };
    if (pos.x < b.minX) { pos.x = b.minX; hitAt(1, 0, 'bounds'); } else if (pos.x > b.maxX) { pos.x = b.maxX; hitAt(-1, 0, 'bounds'); }
    if (pos.z < b.minZ) { pos.z = b.minZ; hitAt(0, 1, 'bounds'); } else if (pos.z > b.maxZ) { pos.z = b.maxZ; hitAt(0, -1, 'bounds'); }
    for (const c of this.colliders) {
      if (pos.x < c.minX - radius || pos.x > c.maxX + radius || pos.z < c.minZ - radius || pos.z > c.maxZ + radius) continue;
      const cx = Math.max(c.minX, Math.min(pos.x, c.maxX)), cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ)); let dx = pos.x - cx, dz = pos.z - cz, d = Math.hypot(dx, dz);
      if (d < 1e-4) { const l = pos.x - c.minX, r = c.maxX - pos.x, t = pos.z - c.minZ, bt = c.maxZ - pos.z, m = Math.min(l, r, t, bt); dx = m === l ? -1 : m === r ? 1 : 0; dz = m === t ? -1 : m === bt ? 1 : 0; d = 0; }
      else { dx /= d; dz /= d; }
      if (d < radius) { pos.x = cx + dx * radius; pos.z = cz + dz * radius; hitAt(dx, dz, 'garage'); }
    }
    if (!this.garage.contains(pos.x, pos.z, 2)) {
      const q = this.track.query(pos.x, pos.z);
      if (q && q.d < 30 && Math.abs(q.along) < 8) {
        const P = this.track.samples[q.i], lim = ROAD.rail - radius * 0.6;
        if (q.s < -lim) { const k = q.s + lim; pos.x -= P.lx * k; pos.z -= P.lz * k; hitAt(P.lx, P.lz, 'guardrail'); }
        else if (q.c > 0.35 && q.s > ROAD.edge + 0.6 - radius * 0.5) { const k = q.s - (ROAD.edge + 0.6 - radius * 0.5); pos.x -= P.lx * k; pos.z -= P.lz * k; hitAt(-P.lx, -P.lz, 'cliff'); }
      }
    }
    return res;
  }

  /** Per fixed-update: lampu bengkel aktif hanya bila kamera berada di sekitar bengkel. */
  update() {
    const on = this.garage.contains(this.engine.camera.position.x, this.engine.camera.position.z, 6) && this.engine.camera.position.y < 14;
    if (on !== this.garage.active) this.garage.setLightsActive(on);
  }

  /** Bersihkan resource. */
  dispose() {
    if (this._offRender) this._offRender();
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
    this.engine.scene.remove(this.group, this.garage.apronMesh); this.built = false;
  }
}
