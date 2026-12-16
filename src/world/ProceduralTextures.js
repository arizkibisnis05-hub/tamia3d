import * as THREE from 'three';
import { mulberry32 } from '../utils/MathUtils.js';

const cv = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };
const fill = (g, c) => { g.fillStyle = c; g.fillRect(0, 0, g.canvas.width, g.canvas.height); };

/** Peta tinggi (grayscale) → normal map tileable via Sobel. */
function heightToNormal(src, k = 3) {
  const w = src.width, h = src.height, d = src.getContext('2d').getImageData(0, 0, w, h).data;
  const [c, g] = cv(w, h), out = g.createImageData(w, h), o = out.data;
  const H = (x, y) => d[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1);
    const dy = H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1);
    const l = Math.hypot(dx * k, dy * k, 1), i = (y * w + x) * 4;
    o[i] = (-dx * k / l * 0.5 + 0.5) * 255; o[i + 1] = (dy * k / l * 0.5 + 0.5) * 255; o[i + 2] = (0.5 / l + 0.5) * 255; o[i + 3] = 255;
  }
  g.putImageData(out, 0, 0); return c;
}

/**
 * Generator tekstur PBR prosedural: tiap set = map (albedo sRGB) + normalMap (dari height) + roughnessMap.
 * Set: roadLane, asphalt, grass, cliffRock, dirt, guardrail, wallPanel, epoxy, banner, neon, chevron, checker, mist.
 */
export class ProceduralTextures {
  constructor(maxAniso = 8) { this.aniso = Math.min(8, Math.max(1, maxAniso)); this.sets = new Map(); }

  /** Bangun semua tekstur bertahap; onProgress(p 0..1, label). */
  async build(onProgress = () => {}) {
    const names = ['roadLane', 'asphalt', 'grass', 'cliffRock', 'dirt', 'guardrail', 'wallPanel', 'epoxy', 'banner', 'neon', 'chevron', 'checker', 'mist'];
    for (let i = 0; i < names.length; i++) { onProgress(i / names.length, `Tekstur ${names[i]}...`); await new Promise((r) => setTimeout(r, 0)); this['_' + names[i]](); }
    onProgress(1, 'Tekstur siap');
  }

  _tex(cnv, srgb) {
    const t = new THREE.CanvasTexture(cnv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t;
  }
  _set(name, color, height, rough, k = 3) {
    const s = { map: this._tex(color, true) };
    if (height) s.normalMap = this._tex(heightToNormal(height, k));
    if (rough) s.roughnessMap = this._tex(rough);
    this.sets.set(name, s); return s;
  }
  /** Ambil set tekstur mentah. */
  get(name) { const s = this.sets.get(name); if (!s) throw new Error('Set tekstur tidak ada: ' + name); return s; }

  /** Material PBR dari set tekstur. opts: repeat [rx,ry], type 'physical', serta properti material lain. */
  material(name, { repeat = [1, 1], type = 'standard', ...props } = {}) {
    const s = this.get(name), t = {};
    for (const k of ['map', 'normalMap', 'roughnessMap']) {
      if (!s[k]) continue;
      if (repeat[0] === 1 && repeat[1] === 1) t[k] = s[k];
      else { t[k] = s[k].clone(); t[k].repeat.set(repeat[0], repeat[1]); t[k].needsUpdate = true; }
    }
    const M = type === 'physical' ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    return new M({ ...t, roughness: 1, metalness: 0, envMapIntensity: 0.6, ...props });
  }

  /** Aspal; lines=true → lajur jalan (garis tepi putih + tengah kuning, jejak ban). U melintang (9 m), V memanjang. */
  _asphaltTex(name, lines) {
    const S = 512, r = mulberry32(lines ? 5 : 6), [c, g] = cv(S), [h, gh] = cv(S), [q, gq] = cv(S);
    fill(g, '#36383c'); fill(gh, '#707070'); fill(gq, '#e2e2e2');
    for (let i = 0; i < 38000; i++) {
      const x = r() * S, y = r() * S, z = 1 + r() * 2, v = 25 + r() * 100 | 0, b = r() * 255 | 0;
      g.fillStyle = `rgba(${v},${v},${v + 3},${0.2 + r() * 0.45})`; g.fillRect(x, y, z, z);
      gh.fillStyle = `rgba(${b},${b},${b},.5)`; gh.fillRect(x, y, z, z);
    }
    g.lineWidth = 1.2; gh.lineWidth = 2; g.strokeStyle = 'rgba(8,8,9,.6)'; gh.strokeStyle = 'rgba(0,0,0,.9)';
    for (let k = 0; k < 8; k++) {
      let x = r() * S, y = r() * S; g.beginPath(); gh.beginPath(); g.moveTo(x, y); gh.moveTo(x, y);
      for (let s = 0; s < 14; s++) { x += (r() - 0.5) * 36; y += (r() - 0.2) * 30; g.lineTo(x, y); gh.lineTo(x, y); }
      g.stroke(); gh.stroke();
    }
    if (lines) {
      for (const cx of [S * 0.3, S * 0.7]) {
        const gr = gq.createLinearGradient(cx - 48, 0, cx + 48, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(120,120,120,.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        gq.fillStyle = gr; gq.fillRect(cx - 48, 0, 96, S);
        const gc = g.createLinearGradient(cx - 48, 0, cx + 48, 0); gc.addColorStop(0, 'rgba(0,0,0,0)'); gc.addColorStop(0.5, 'rgba(0,0,0,.22)'); gc.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gc; g.fillRect(cx - 48, 0, 96, S);
      }
      const w = S / 9 * 0.15;
      for (const [cx, col] of [[S * 0.05, '#e9e9e4'], [S * 0.95, '#e9e9e4'], [S * 0.5, '#e8b91c']]) {
        for (let y = 0; y < S; y += 2) {
          if (r() < 0.05) continue;
          g.globalAlpha = 0.72 + r() * 0.28; g.fillStyle = col; g.fillRect(cx - w / 2 + (r() - 0.5), y, w, 2);
          gh.fillStyle = '#a8a8a8'; gh.fillRect(cx - w / 2, y, w, 2); gq.fillStyle = '#b4b4b4'; gq.fillRect(cx - w / 2, y, w, 2);
        }
        g.globalAlpha = 1;
      }
    }
    const s = this._set(name, c, h, q, 2.5);
    if (lines) for (const t of Object.values(s)) t.wrapS = THREE.ClampToEdgeWrapping;
  }
  _roadLane() { this._asphaltTex('roadLane', true); }
  _asphalt() { this._asphaltTex('asphalt', false); }

  _grass() {
    const S = 512, r = mulberry32(22), [c, g] = cv(S), [h, gh] = cv(S), [q, gq] = cv(S);
    fill(g, '#2f6a2a'); fill(gh, '#505050'); fill(gq, '#f0f0f0');
    for (let i = 0; i < 16000; i++) {
      const x = r() * S, y = r() * S, a = -Math.PI / 2 + (r() - 0.5) * 1.0, l = 4 + r() * 9, ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l;
      g.strokeStyle = `hsl(${88 + r() * 32},${42 + r() * 22}%,${16 + r() * 24}%)`; gh.strokeStyle = `rgba(255,255,255,${0.2 + r() * 0.4})`;
      g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke(); gh.beginPath(); gh.moveTo(x, y); gh.lineTo(ex, ey); gh.stroke();
    }
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(90,70,40,${0.08 + r() * 0.1})`; g.beginPath(); g.arc(r() * S, r() * S, 8 + r() * 24, 0, 7); g.fill(); }
    this._set('grass', c, h, q, 2);
  }

  _cliffRock() {
    const S = 512, r = mulberry32(33), [c, g] = cv(S), [h, gh] = cv(S), [q, gq] = cv(S);
    fill(g, '#55524c'); fill(gh, '#555555'); fill(gq, '#e8e8e8');
    const poly = (ctx, cx, cy, rad, n, rot, jit) => { ctx.beginPath(); for (let i = 0; i < n; i++) { const a = rot + i / n * Math.PI * 2, rr = rad * (0.75 + jit[i] * 0.4); ctx[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.8); } ctx.closePath(); };
    for (let i = 0; i < 170; i++) {
      const cx = r() * S, cy = r() * S, rad = 20 + r() * 42, n = 5 + (r() * 3 | 0), rot = r() * 6, jit = Array.from({ length: n }, r), l = 28 + r() * 26 | 0, hv = 110 + r() * 110 | 0;
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        if (cx + dx < -70 || cx + dx > S + 70 || cy + dy < -70 || cy + dy > S + 70) continue;
        poly(g, cx + dx, cy + dy, rad, n, rot, jit); g.fillStyle = `hsl(${28 + r() * 14},${6 + r() * 8}%,${l}%)`; g.fill(); g.strokeStyle = 'rgba(12,12,12,.8)'; g.lineWidth = 3; g.stroke();
        poly(gh, cx + dx, cy + dy, rad, n, rot, jit); gh.fillStyle = `rgb(${hv},${hv},${hv})`; gh.fill(); gh.strokeStyle = '#101010'; gh.lineWidth = 5; gh.stroke();
      }
    }
    for (let i = 0; i < 14000; i++) { const x = r() * S, y = r() * S, v = r() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},.06)`; g.fillRect(x, y, 2, 2); gh.fillStyle = `rgba(${v},${v},${v},.15)`; gh.fillRect(x, y, 2, 2); }
    for (let i = 0; i < 110; i++) { const x = r() * S, y = r() * S, rr = 8 + r() * 26, gr = g.createRadialGradient(x, y, 1, x, y, rr); gr.addColorStop(0, `rgba(${55 + r() * 25 | 0},${95 + r() * 30 | 0},${30},.55)`); gr.addColorStop(1, 'rgba(60,100,30,0)'); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
    this._set('cliffRock', c, h, q, 4);
  }

  _dirt() {
    const S = 256, r = mulberry32(55), [c, g] = cv(S), [h, gh] = cv(S), [q, gq] = cv(S);
    fill(g, '#6d5b45'); fill(gh, '#606060'); fill(gq, '#dcdcdc');
    for (let i = 0; i < 9000; i++) { const x = r() * S, y = r() * S, z = 1 + r() * 3, v = 60 + r() * 90 | 0, b = r() * 255 | 0; g.fillStyle = `rgba(${v + 14},${v},${v - 20},.55)`; g.fillRect(x, y, z, z); gh.fillStyle = `rgba(${b},${b},${b},.6)`; gh.fillRect(x, y, z, z); }
    for (let i = 0; i < 150; i++) { const x = r() * S, y = r() * S, rr = 1.5 + r() * 3; g.fillStyle = `hsl(30,8%,${35 + r() * 30}%)`; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill(); gh.fillStyle = '#e0e0e0'; gh.beginPath(); gh.arc(x, y, rr, 0, 7); gh.fill(); }
    this._set('dirt', c, h, q, 3);
  }

  _guardrail() {
    const W = 512, H = 128, r = mulberry32(66), [c, g] = cv(W, H), [h, gh] = cv(W, H), [q, gq] = cv(W, H);
    for (let y = 0; y < H; y++) {
      const s = Math.sin(y / H * Math.PI * 4 - 0.6), l = 62 + s * 14 | 0;
      g.fillStyle = `rgb(${l + 30},${l + 34},${l + 38})`; g.fillRect(0, y, W, 1);
      gh.fillStyle = `rgb(${128 + s * 110 | 0},0,0)`; gh.fillRect(0, y, W, 1);
    }
    for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(${r() < 0.2 ? '120,70,40' : '255,255,255'},${r() * 0.08})`; g.fillRect(r() * W, r() * H, 2 + r() * 8, 1); }
    for (const x of [64, 192, 320, 448]) for (const y of [38, 90]) { g.fillStyle = '#58606a'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); gh.fillStyle = '#ffffff'; gh.beginPath(); gh.arc(x, y, 5, 0, 7); gh.fill(); }
    gh.fillStyle = '#808080'; const gd = gh.getImageData(0, 0, 1, 1); void gd;
    fill(gq, '#9c9c9c'); this._set('guardrail', c, this._redToGray(h), q, 2);
  }
  _redToGray(cnv) { const g = cnv.getContext('2d'), d = g.getImageData(0, 0, cnv.width, cnv.height); for (let i = 0; i < d.data.length; i += 4) { d.data[i + 1] = d.data[i + 2] = d.data[i]; } g.putImageData(d, 0, 0); return cnv; }

  _wallPanel() {
    const S = 256, r = mulberry32(77), [c, g] = cv(S), [h, gh] = cv(S), [q, gq] = cv(S);
    for (let x = 0; x < S; x++) { const s = Math.sin(x / 32 * Math.PI * 2); g.fillStyle = `rgb(${200 + s * 14 | 0},${204 + s * 14 | 0},${208 + s * 14 | 0})`; g.fillRect(x, 0, 1, S); gh.fillStyle = `rgb(${128 + s * 110 | 0},${128 + s * 110 | 0},${128 + s * 110 | 0})`; gh.fillRect(x, 0, 1, S); }
    const gr = g.createLinearGradient(0, 0, 0, S); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(30,26,20,.28)'); g.fillStyle = gr; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.05})`; g.fillRect(r() * S, r() * S, 1, 6 + r() * 20); }
    fill(gq, '#8c8c8c'); this._set('wallPanel', c, h, q, 2.5);
  }

  _epoxy() {
    const S = 512, r = mulberry32(88), [c, g] = cv(S), [h, gh] = cv(S), [q, gq] = cv(S);
    fill(g, '#7b848c'); fill(gh, '#808080'); fill(gq, '#2c2c2c');
    for (let i = 0; i < 70; i++) { const x = r() * S, y = r() * S, rr = 30 + r() * 80, gr = g.createRadialGradient(x, y, 1, x, y, rr), l = r() < 0.5 ? '255,255,255' : '20,28,40'; gr.addColorStop(0, `rgba(${l},.07)`); gr.addColorStop(1, `rgba(${l},0)`); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
    for (let i = 0; i < 9000; i++) { const x = r() * S, y = r() * S, v = r() < 0.5 ? 40 : 220; g.fillStyle = `rgba(${v},${v},${v},.16)`; g.fillRect(x, y, 1.5, 1.5); gh.fillStyle = `rgba(${v},${v},${v},.3)`; gh.fillRect(x, y, 1.5, 1.5); }
    gq.lineCap = 'round';
    for (let i = 0; i < 60; i++) { gq.strokeStyle = `rgba(150,150,150,${0.15 + r() * 0.35})`; gq.lineWidth = 2 + r() * 5; const x = r() * S, y = r() * S, a = r() * 6.28, l = 40 + r() * 120; gq.beginPath(); gq.moveTo(x, y); gq.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); gq.stroke(); }
    this._set('epoxy', c, h, q, 1.2);
  }

  _banner() {
    const W = 1024, H = 256, r = mulberry32(99), [c, g] = cv(W, H), [h, gh] = cv(W, H);
    fill(g, '#0d0e10'); fill(gh, '#707070');
    for (let y = 0; y < H; y += 3) { g.fillStyle = 'rgba(255,255,255,.04)'; g.fillRect(0, y, W, 1); gh.fillStyle = '#a0a0a0'; gh.fillRect(0, y, W, 1); }
    for (let x = 0; x < W; x += 3) { g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x, 0, 1, H); }
    g.save(); g.transform(1, 0, -0.22, 1, 60, 0); g.font = 'italic 900 150px Impact, Arial Black, sans-serif'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = '#8b9096'; g.strokeText('MONTAGE', 70, 100); g.fillStyle = '#f2f2f2'; g.fillText('MONTAGE', 70, 100);
    g.font = 'italic 700 34px Arial, sans-serif'; g.fillStyle = '#c9ced4'; g.fillText('TUNING  &  PERFORMANCE  GARAGE', 90, 205); g.restore();
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.2})`; g.fillRect(r() * W, r() * H, 4, 1); }
    this._set('banner', c, h, null, 1.5);
  }

  _neon() {
    const W = 1024, H = 512, [c, g] = cv(W, H);
    fill(g, '#08090d'); g.textAlign = 'center'; g.textBaseline = 'middle';
    const glow = (txt, x, y, font, col, glowCol) => {
      g.font = font; g.shadowColor = glowCol; g.shadowBlur = 40; g.fillStyle = glowCol; g.fillText(txt, x, y); g.shadowBlur = 18; g.fillText(txt, x, y);
      g.shadowBlur = 6; g.fillStyle = col; g.fillText(txt, x, y); g.shadowBlur = 0;
    };
    g.save(); g.transform(1, 0, -0.12, 1, 40, 0);
    glow('TAMIA', 500, 170, 'italic 900 220px Arial Black, Impact, sans-serif', '#dff1ff', '#1f6bff');
    glow('Racing', 590, 340, 'italic 700 170px "Brush Script MT", "Segoe Script", cursive', '#ffe1e1', '#ff2a3d');
    g.restore();
    const s = { map: this._tex(c, true) }; this.sets.set('neon', s);
  }

  _chevron() {
    const [c, g] = cv(128); fill(g, '#f2c200'); g.strokeStyle = '#111'; g.lineWidth = 8; g.strokeRect(5, 5, 118, 118);
    g.fillStyle = '#111'; g.beginPath(); g.moveTo(24, 64); g.lineTo(64, 24); g.lineTo(64, 46); g.lineTo(104, 46); g.lineTo(104, 82); g.lineTo(64, 82); g.lineTo(64, 104); g.closePath(); g.fill();
    this.sets.set('chevron', { map: this._tex(c, true) });
  }
  _checker() {
    const [c, g] = cv(256, 64); for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) { g.fillStyle = (x + y) % 2 ? '#f4f4f4' : '#111'; g.fillRect(x * 16, y * 16, 16, 16); }
    this.sets.set('checker', { map: this._tex(c, true) });
  }
  _mist() {
    const [c, g] = cv(256), gr = g.createRadialGradient(128, 128, 4, 128, 128, 128);
    gr.addColorStop(0, 'rgba(235,244,255,.9)'); gr.addColorStop(0.5, 'rgba(225,238,252,.35)'); gr.addColorStop(1, 'rgba(225,238,252,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256); this.sets.set('mist', { map: this._tex(c, true) });
  }
}
