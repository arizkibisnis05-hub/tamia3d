import * as THREE from 'three';
import { mulberry32 } from '../utils/MathUtils.js';

/** Buat canvas 2D [canvas, ctx]. */
function makeCanvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }

/** Penggambar ikon UI (64x64, putih) per nama. */
const ICONS = {
  race(g) {
    for (const dx of [0, 20]) {
      g.beginPath(); g.moveTo(8 + dx, 12); g.lineTo(26 + dx, 32); g.lineTo(8 + dx, 52);
      g.lineTo(20 + dx, 52); g.lineTo(38 + dx, 32); g.lineTo(20 + dx, 12); g.closePath(); g.fill();
    }
  },
  garage(g) {
    g.beginPath(); g.moveTo(5, 42); g.lineTo(5, 33); g.lineTo(16, 29); g.lineTo(24, 16); g.lineTo(42, 16);
    g.lineTo(50, 29); g.lineTo(59, 33); g.lineTo(59, 42); g.closePath(); g.fill();
    g.fillStyle = '#0a1118'; for (const x of [18, 46]) { g.beginPath(); g.arc(x, 43, 8, 0, 7); g.fill(); }
    g.fillStyle = '#fff'; for (const x of [18, 46]) { g.beginPath(); g.arc(x, 43, 5, 0, 7); g.fill(); }
  },
  gear(g) {
    g.translate(32, 32);
    for (let i = 0; i < 8; i++) { g.rotate(Math.PI / 4); g.fillRect(-4.5, -27, 9, 13); }
    g.beginPath(); g.arc(0, 0, 20, 0, 7); g.fill();
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill();
  },
  trophy(g) {
    g.beginPath(); g.moveTo(16, 8); g.lineTo(48, 8); g.lineTo(45, 30); g.quadraticCurveTo(32, 46, 19, 30); g.closePath(); g.fill();
    g.lineWidth = 4; g.strokeStyle = '#fff';
    g.beginPath(); g.arc(14, 20, 8, Math.PI * 0.5, Math.PI * 1.5); g.stroke();
    g.beginPath(); g.arc(50, 20, 8, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
    g.fillRect(29, 40, 6, 10); g.fillRect(19, 50, 26, 6);
  },
  coin(g) {
    const gr = g.createRadialGradient(26, 24, 4, 32, 32, 28); gr.addColorStop(0, '#ffe27a'); gr.addColorStop(1, '#e08a00');
    g.fillStyle = gr; g.beginPath(); g.arc(32, 32, 28, 0, 7); g.fill();
    g.strokeStyle = '#fff0a8'; g.lineWidth = 4; g.beginPath(); g.arc(32, 32, 20, 0, 7); g.stroke();
    g.fillStyle = '#fff0a8'; g.fillRect(29, 20, 6, 24);
  },
  crown(g) {
    g.beginPath(); g.moveTo(8, 48); g.lineTo(4, 18); g.lineTo(20, 32); g.lineTo(32, 10); g.lineTo(44, 32);
    g.lineTo(60, 18); g.lineTo(56, 48); g.closePath(); g.fill(); g.fillRect(8, 52, 48, 6);
  },
  user(g) { g.beginPath(); g.arc(32, 22, 12, 0, 7); g.fill(); g.beginPath(); g.arc(32, 62, 26, Math.PI, 0); g.fill(); },
};

/**
 * Generator aset prosedural: tekstur (aspal, rumput, batu, metal, karbon)
 * dan ikon UI via Canvas 2D, tanpa file eksternal.
 */
export class AssetManager {
  constructor() { this.textures = new Map(); this.icons = new Map(); this.maxAniso = 4; }

  /** Atur anisotropy tekstur (panggil sebelum loadAll). */
  setAnisotropy(n) { this.maxAniso = Math.max(1, Math.min(n, 8)); }

  /** Hasilkan semua aset bertahap; onProgress(p 0..1, label). */
  async loadAll(onProgress = () => {}) {
    const jobs = [
      ['Aspal', () => this._asphalt()], ['Rumput', () => this._grass()], ['Batu', () => this._rock()],
      ['Metal', () => this._metal()], ['Serat karbon', () => this._carbon()], ['Ikon UI', () => this._icons()],
    ];
    for (let i = 0; i < jobs.length; i++) {
      onProgress(i / jobs.length, `Membuat ${jobs[i][0]}...`);
      await new Promise((r) => setTimeout(r, 30));
      jobs[i][1]();
    }
    onProgress(1, 'Siap!');
  }

  _register(name, canvas) {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.maxAniso;
    this.textures.set(name, t);
  }

  /** Ambil tekstur; repeat ≠ 1 mengembalikan klon dengan repeat sendiri. */
  getTexture(name, rx = 1, ry = rx) {
    const base = this.textures.get(name);
    if (!base) throw new Error('Tekstur tidak ditemukan: ' + name);
    if (rx === 1 && ry === 1) return base;
    const t = base.clone(); t.repeat.set(rx, ry); t.needsUpdate = true; return t;
  }

  /** Material PBR siap pakai: asphalt | grass | rock | metal | carbon. */
  getMaterial(name, { repeat = 1, color = 0xffffff } = {}) {
    const base = { map: this.getTexture(name, repeat), color, envMapIntensity: 0.5 };
    switch (name) {
      case 'metal': return new THREE.MeshStandardMaterial({ ...base, metalness: 0.95, roughness: 0.28 });
      case 'carbon': return new THREE.MeshPhysicalMaterial({ ...base, metalness: 0.5, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.08 });
      case 'grass': return new THREE.MeshStandardMaterial({ ...base, roughness: 0.95, metalness: 0 });
      case 'rock': return new THREE.MeshStandardMaterial({ ...base, roughness: 0.9, metalness: 0 });
      default: return new THREE.MeshStandardMaterial({ ...base, roughness: 0.92, metalness: 0 });
    }
  }

  /** Ikon UI (data URL PNG): race, garage, gear, trophy, coin, crown, user. */
  getIcon(name) { return this.icons.get(name) || ''; }

  _asphalt() {
    const [c, g] = makeCanvas(512), r = mulberry32(11);
    g.fillStyle = '#2b2d31'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 30000; i++) {
      const v = 30 + r() * 90 | 0;
      g.fillStyle = `rgba(${v},${v},${v + 4},${0.15 + r() * 0.4})`;
      g.fillRect(r() * 512, r() * 512, 1 + r() * 1.6, 1 + r() * 1.6);
    }
    g.strokeStyle = 'rgba(8,8,9,.55)';
    for (let k = 0; k < 7; k++) {
      let x = r() * 512, y = r() * 512; g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 12; s++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; g.lineTo(x, y); }
      g.stroke();
    }
    this._register('asphalt', c);
  }

  _grass() {
    const [c, g] = makeCanvas(512), r = mulberry32(22);
    g.fillStyle = '#2d6428'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 11000; i++) {
      const x = r() * 512, y = r() * 512, a = -Math.PI / 2 + (r() - 0.5) * 0.9, l = 4 + r() * 8;
      g.strokeStyle = `hsl(${95 + r() * 25},${45 + r() * 15}%,${20 + r() * 18}%)`;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    this._register('grass', c);
  }

  _rock() {
    const [c, g] = makeCanvas(512), r = mulberry32(33);
    g.fillStyle = '#6b6a68'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 420; i++) {
      const v = 60 + r() * 90 | 0;
      g.fillStyle = `rgba(${v},${v - 2},${v - 6},.12)`;
      g.beginPath(); g.arc(r() * 512, r() * 512, 10 + r() * 50, 0, 7); g.fill();
    }
    g.strokeStyle = 'rgba(20,20,22,.55)';
    for (let k = 0; k < 70; k++) {
      let x = r() * 512, y = r() * 512; g.lineWidth = 0.6 + r() * 1.6; g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 6; s++) { x += (r() - 0.5) * 50; y += r() * 30; g.lineTo(x, y); }
      g.stroke();
    }
    for (let i = 0; i < 9000; i++) { g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.07)'; g.fillRect(r() * 512, r() * 512, 2, 2); }
    this._register('rock', c);
  }

  _metal() {
    const [c, g] = makeCanvas(512), r = mulberry32(44);
    const gr = g.createLinearGradient(0, 0, 512, 0);
    gr.addColorStop(0, '#9aa0a8'); gr.addColorStop(0.5, '#d4d9df'); gr.addColorStop(1, '#9aa0a8');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 3500; i++) {
      const y = r() * 512;
      g.strokeStyle = r() < 0.5 ? `rgba(255,255,255,${r() * 0.25})` : `rgba(0,0,0,${r() * 0.2})`;
      g.beginPath(); g.moveTo(0, y); g.lineTo(512, y + (r() - 0.5) * 2); g.stroke();
    }
    this._register('metal', c);
  }

  _carbon() {
    const [c, g] = makeCanvas(256), cell = 16;
    g.fillStyle = '#08090a'; g.fillRect(0, 0, 256, 256);
    for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
      const x = i * cell, y = j * cell;
      const gr = (i + j) % 2 === 0 ? g.createLinearGradient(x, y, x + cell, y) : g.createLinearGradient(x, y, x, y + cell);
      gr.addColorStop(0, '#0b0c0d'); gr.addColorStop(0.5, '#33353a'); gr.addColorStop(1, '#0b0c0d');
      g.fillStyle = gr; g.fillRect(x + 1, y + 1, cell - 2, cell - 2);
    }
    this._register('carbon', c);
  }

  _icons() {
    for (const [name, draw] of Object.entries(ICONS)) {
      const [c, g] = makeCanvas(64); g.fillStyle = '#ffffff'; draw(g);
      this.icons.set(name, c.toDataURL('image/png'));
    }
  }
}
