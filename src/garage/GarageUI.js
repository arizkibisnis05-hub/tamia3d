import { PARTS, MAX_LEVEL } from './UpgradeSystem.js';

const STATS = [['hp', 'HP', '', 1000], ['torque', 'Torsi', ' Nm', 1000], ['top', 'Top speed', ' km/h', 420], ['accel', 'Akselerasi', ' s', 4.5], ['grip', 'Grip', ' G', 1.5], ['brake', 'Pengereman', ' m', 55]];
const PAINTS = ['#9da2ab', '#f2f4f6', '#0c0d10', '#c8101c', '#1747c9', '#ff7a00', '#f5c400', '#0f7a4a', '#6a2bbd'];
const VIEWS = [['showroom', 'Showroom'], ['engine', 'Mesin'], ['lift', 'Lift']];
const rp = (n) => 'Rp ' + n.toLocaleString('id-ID');

/** Overlay Garasi Montage: daftar part, stat bar, upgrade, cat, kamera yang bisa diputar. */
export class GarageUI {
  constructor({ ui, engine, world, car, upgrades, visuals }) {
    Object.assign(this, { ui, engine, world, car, upgrades, visuals });
    this.sel = 'turbo'; this.view = 'showroom'; this.open = false; this.msg = ''; this.confirmReset = false;
    const el = this.el = ui.screens.garage; el.className = 'screen garage';
    el.innerHTML = `<div class="g-drag"></div>
      <header class="g-head"><button data-act="back" aria-label="Kembali">‹</button><h2>GARAGE MONTAGE<small>TAMIA RACING</small></h2><b class="g-credit"></b><button class="g-race" data-act="play">Balap</button></header>
      <nav class="g-parts"></nav>
      <div class="g-tools"><div class="g-views">${VIEWS.map(([v, n]) => `<button data-view="${v}">${n}</button>`).join('')}</div>
        <div class="g-paint">${PAINTS.map((c) => `<button data-paint="${c}" style="background:${c}" aria-label="Cat ${c}"></button>`).join('')}</div></div>
      <section class="g-stats"></section>
      <div class="g-buy"><p class="g-msg" role="status"></p><button class="g-up" data-up></button><button class="g-reset" data-reset></button></div>`;
    el.addEventListener('click', (e) => this._click(e));
    const drag = el.querySelector('.g-drag'); let last = null;
    drag.addEventListener('pointerdown', (e) => { last = e.clientX; drag.setPointerCapture(e.pointerId); engine.orbit.speed = 0; });
    drag.addEventListener('pointermove', (e) => { if (last === null) return; engine.orbitAngle += (e.clientX - last) * 0.01; last = e.clientX; });
    for (const n of ['pointerup', 'pointercancel']) drag.addEventListener(n, () => { last = null; });
    drag.addEventListener('wheel', (e) => { const o = engine.orbit; o.radius = Math.min(9, Math.max(2, o.radius + Math.sign(e.deltaY) * 0.4)); }, { passive: true });
    window.addEventListener('resize', () => this.open && this._camera());
    ui.on('screen', (name) => { if (name === 'garage') this.enter(); else if (this.open) this.leave(); });
    upgrades.onChange(() => this._sync()); this._sync();
  }

  enter() { this.open = true; this.msg = ''; this.confirmReset = false; this.orbit0 = { ...this.engine.orbit }; this.setView('showroom'); }
  leave() {
    this.open = false; this.visuals.setHoodOpen(false); this._lift(false);
    Object.assign(this.engine.orbit, this.orbit0); this.engine.camera.clearViewOffset();
    const s = this.world.spawns.garage; this.car.reset(s); this.engine.setOrbitCenter(s.position.x, 0.5, s.position.z);
  }

  _lift(on) {
    const g = this.world.garage;
    if (g.liftCar) g.liftCar.visible = !on;
    this.car.reset(this.world.spawns.garage);
    if (on) this.car.group.position.set(g.lift.x, 1.95, g.lift.z);
  }

  setView(v) {
    this.view = v; this._lift(v === 'lift'); this.visuals.setHoodOpen(v === 'engine'); this._camera(); this._sync();
  }

  _camera() {
    const e = this.engine, p = this.car.group.position, w = window.innerWidth, h = window.innerHeight, tall = h > w, k = tall ? 1.35 : 1;
    // hadap mobil = -X (yaw +90°)
    if (this.view === 'engine') { e.setOrbitCenter(p.x - 1.35, 0, p.z); Object.assign(e.orbit, { radius: 1.9 * k, height: 2.5 * k, speed: 0 }); e.orbitAngle = Math.PI; }
    else if (this.view === 'lift') { e.setOrbitCenter(p.x, p.y - 0.4, p.z); Object.assign(e.orbit, { radius: 6 * k, height: 0.2, speed: 0 }); e.orbitAngle = 0.95; }
    else { e.setOrbitCenter(p.x, 0, p.z); Object.assign(e.orbit, { radius: 5.8 * k, height: 2, speed: 0.15 }); e.orbitAngle = 2.4; }
    // geser gambar agar mobil berada di area yang tidak tertutup panel
    e.camera.setViewOffset(w, h, tall ? 0 : -Math.min(130, w * 0.09), tall ? h * 0.24 : h * 0.08, w, h);
  }

  _click(e) {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset; if (!('reset' in d)) this.confirmReset = false;
    if (d.part) { this.sel = d.part; this.msg = ''; }
    else if (d.view) return this.setView(d.view);
    else if (d.paint) return this.upgrades.setPaint(d.paint);
    else if ('up' in d) {
      const r = this.upgrades.upgrade(this.sel);
      this.msg = r === 'ok' ? 'Upgrade terpasang' : r === 'poor' ? `Kredit kurang ${rp(this.upgrades.cost(this.sel) - this.upgrades.credits)}` : 'Sudah level maksimal';
    } else if ('reset' in d) {
      if (this.confirmReset) { this.confirmReset = false; this.msg = 'Progres direset'; return this.upgrades.reset(); }
      this.confirmReset = true;
    }
    this._sync();
  }

  _sync() {
    const u = this.upgrades, q = (s) => this.el.querySelector(s), lv = u.levels, cost = u.cost(this.sel), part = PARTS.find((p) => p.id === this.sel);
    q('.g-credit').textContent = rp(u.credits);
    q('.g-parts').innerHTML = PARTS.map((p) => `<button data-part="${p.id}" class="${p.id === this.sel ? 'on' : ''}"><span>${p.name}</span><i>Lv. ${lv[p.id]}</i></button>`).join('');
    const now = u.getStats(), next = cost === null ? now : u.getStats({ ...lv, [this.sel]: lv[this.sel] + 1 });
    q('.g-stats').innerHTML = STATS.map(([k, n, unit, max]) => `<div><span>${n}</span><em><s style="width:${Math.min(100, Math.max(now[k], next[k]) / max * 100)}%"></s><i style="width:${Math.min(100, Math.min(now[k], next[k]) / max * 100)}%"></i></em><b>${now[k]}${unit}${next[k] !== now[k] ? `<u>${next[k]}</u>` : ''}</b></div>`).join('');
    q('.g-up').textContent = cost === null ? `${part.name} maksimal (Lv. ${MAX_LEVEL})` : `Upgrade ${part.name} · ${rp(cost)}`;
    q('.g-up').disabled = cost === null;
    q('.g-msg').textContent = this.msg || part.desc;
    q('.g-reset').textContent = this.confirmReset ? 'Ketuk lagi untuk menghapus progres' : 'Reset progres';
    this.el.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === this.view));
    this.el.querySelectorAll('[data-paint]').forEach((b) => b.classList.toggle('on', b.dataset.paint === u.paint));
  }
}
