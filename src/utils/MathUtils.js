/** Utilitas matematika umum untuk game. Semua fungsi murni. */

/** Interpolasi linear a→b pada t. */
export const lerp = (a, b, t) => a + (b - a) * t;
/** Batasi v ke rentang [min,max]. */
export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
/** Posisi v di antara a dan b (tanpa clamp). */
export const inverseLerp = (a, b, v) => (a === b ? 0 : (v - a) / (b - a));
/** Petakan v dari [a1,b1] ke [a2,b2]. */
export const remap = (v, a1, b1, a2, b2) => lerp(a2, b2, inverseLerp(a1, b1, v));
/** Smoothstep Hermite 0..1. */
export const smoothstep = (a, b, v) => { const t = clamp(inverseLerp(a, b, v), 0, 1); return t * t * (3 - 2 * t); };
/** Peredaman eksponensial independen frame-rate. */
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
/** Bungkus sudut (radian) ke [-PI, PI]. */
export const wrapAngle = (a) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };
/** damp untuk sudut lewat jalur terpendek. */
export const dampAngle = (a, b, lambda, dt) => a + wrapAngle(b - a) * (1 - Math.exp(-lambda * dt));

/** PRNG deterministik (mulberry32); mengembalikan fungsi 0..1. */
export function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Catmull-Rom skalar antara p1 dan p2 (t 0..1). */
export function catmullRom(p0, p1, p2, p3, t, tension = 0.5) {
  const t2 = t * t, t3 = t2 * t, m1 = (p2 - p0) * tension, m2 = (p3 - p1) * tension;
  return (2 * t3 - 3 * t2 + 1) * p1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2 + (t3 - t2) * m2;
}

/**
 * Titik pada spline Catmull-Rom melalui `points` ({x,y,z}).
 * @param {{x:number,y?:number,z:number}[]} points minimal 2 titik
 * @param {number} t 0..1 (closed: dibungkus)
 * @param {boolean} closed spline tertutup
 */
export function splinePoint(points, t, closed = false) {
  const n = points.length, seg = closed ? n : n - 1;
  t = closed ? t - Math.floor(t) : clamp(t, 0, 1);
  const f = t * seg;
  let i = Math.floor(f), u = f - i;
  if (i >= seg) { i = seg - 1; u = 1; }
  const at = (k) => points[closed ? ((k % n) + n) % n : clamp(k, 0, n - 1)];
  const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
  return {
    x: catmullRom(a.x, b.x, c.x, d.x, u),
    y: catmullRom(a.y ?? 0, b.y ?? 0, c.y ?? 0, d.y ?? 0, u),
    z: catmullRom(a.z, b.z, c.z, d.z, u),
  };
}

/** Ambil `samples` titik merata dari spline. */
export function sampleSpline(points, samples, closed = false) {
  const out = [], div = closed ? samples : samples - 1;
  for (let i = 0; i < samples; i++) out.push(splinePoint(points, i / div, closed));
  return out;
}
