const SETTINGS_KEY = 'tamia3d.settings.v1';

/**
 * Kerangka UI DOM: Loading, Menu Utama, HUD, Pause, Garasi (placeholder visual),
 * Pengaturan, Kredit. Event keluar: 'play', 'resume', 'quit', 'settings', 'screen'.
 */
export class UIBase {
  /** @param {HTMLElement} root #ui-root */
  constructor(root) {
    this.root = root; this.listeners = {}; this.screens = {}; this.cache = {};
    this.current = null; this.returnTo = 'menu';
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    this.settings = { quality: coarse ? 'medium' : 'high', shadows: true, showFps: true };
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch (e) { /* storage tidak tersedia */ }
    this._add('loading', '<div class="load-title">TAMIA <b>3D</b></div><div class="load-bar"><i id="load-fill"></i></div><div class="load-text" id="load-text">Memuat...</div>');
    this.fpsEl = document.createElement('div'); this.fpsEl.className = 'fps'; root.appendChild(this.fpsEl);
    root.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) this._act(b.dataset.act, b); });
  }

  /** Pasang listener event UI. */
  on(name, fn) { (this.listeners[name] ||= []).push(fn); }
  /** Picu event UI. */
  emit(name, data) { (this.listeners[name] || []).forEach((fn) => fn(data)); }

  _add(name, html, cls = '') {
    const el = document.createElement('div');
    el.className = 'screen ' + cls; el.id = 'screen-' + name; el.innerHTML = html;
    this.root.appendChild(el); this.screens[name] = el; return el;
  }

  /** Bangun layar utama setelah aset (ikon) siap. */
  buildScreens(assets) {
    const ic = (n) => `<img alt="" src="${assets.getIcon(n)}">`;
    const btn = (act, icon, label, cls = '') => `<button class="btn ${cls}" data-act="${act}">${ic(icon)}<span>${label}</span></button>`;
    const back = '<button class="btn" data-act="back"><span>Kembali</span></button>';
    this._add('menu', `
      <div class="topbar">
        <div class="chip">${ic('coin')}<b id="coin-val">0</b><button class="plus" data-act="garage" aria-label="Tambah">+</button></div>
        <div class="chip">${ic('crown')}</div><div class="chip">${ic('user')}</div>
      </div>
      <div class="menu-wrap">
        <h1 class="logo"><span class="logo-a">TAMIA</span><span class="logo-b">3D</span></h1>
        <div class="logo-sub">MOUNTAIN &amp; TUNER <em>LEGENDS</em></div>
        <nav class="menu-list">
          ${btn('play', 'race', 'Mulai Balap', 'btn-primary')}${btn('free', 'race', 'Jelajah Bebas')}${btn('garage', 'garage', 'Garasi &amp; Montage')}
          ${btn('settings', 'gear', 'Pengaturan')}${btn('credits', 'trophy', 'Kredit')}${btn('export', 'crown', 'Unduh Proyek (.zip)')}
        </nav>
      </div>
      <div class="tagline">RACE • TUNE • BE <em>LEGEND</em></div>
      <div class="esc-hint">Tekan <kbd>ESC</kbd> untuk jeda / kembali</div>`);
    this._add('hud', `
      <div id="hud-slots"></div>
      <div class="hud-hint">W/A/S/D · Space rem · Shift nitro · R reset · Esc jeda</div>
      <div class="hud-nitro"><label>NITRO</label><div class="bar"><i id="hud-nitro"></i></div></div>
      <div class="hud-speed"><b id="hud-kmh">0</b><small>KM/H</small><span id="hud-gear">N</span></div>`);
    this._add('pause', `<div class="panel"><h2>Jeda</h2><p>Balapan dihentikan sementara.</p>
      <button class="btn btn-primary" data-act="resume"><span>Lanjutkan</span></button>
      <button class="btn" data-act="settings"><span>Pengaturan</span></button>
      <button class="btn" data-act="retry"><span>Ulangi Balap</span></button>
      <button class="btn" data-act="quit"><span>Menu Utama</span></button></div>`, 'center');
    this._add('garage', `<div class="panel"><h2>Garasi &amp; Montage</h2>
      <p>Garasi tuning belum tersedia pada build ini. Pilihan mobil, upgrade, dan cat hadir di bagian berikutnya.</p>${back}</div>`, 'center');
    this._add('settings', `<div class="panel"><h2>Pengaturan</h2>
      <div class="row"><span>Kualitas grafis</span><div class="seg">
        <button data-act="quality" data-v="low">Rendah</button><button data-act="quality" data-v="medium">Sedang</button><button data-act="quality" data-v="high">Tinggi</button></div></div>
      <div class="row"><span>Bayangan</span><input type="checkbox" data-act="shadows" id="set-shadows"></div>
      <div class="row"><span>Tampilkan FPS</span><input type="checkbox" data-act="showFps" id="set-fps"></div>${back}</div>`, 'center');
    this._add('credits', `<div class="panel"><h2>Kredit</h2>
      <p>TAMIA 3D: Mountain &amp; Tuner Legends<br>Dibangun dengan Three.js, JavaScript, HTML5, dan CSS3.<br>Seluruh aset dibuat secara prosedural.</p>${back}</div>`, 'center');
    this._syncSettings();
  }

  /** Tampilkan satu layar, sembunyikan lainnya. */
  show(name) {
    for (const [n, el] of Object.entries(this.screens)) el.classList.toggle('active', n === name);
    this.current = name;
    if (name === 'settings') this._syncSettings();
    this.emit('screen', name);
  }

  /** Kembali dari sub-layar; true bila ditangani. */
  goBack() {
    if (['garage', 'settings', 'credits'].includes(this.current)) { this.show(this.returnTo || 'menu'); return true; }
    return false;
  }

  _act(act, el) {
    switch (act) {
      case 'play': case 'resume': case 'quit': this.emit(act); break;
      case 'garage': case 'settings': case 'credits': this.returnTo = this.current; this.show(act); break;
      case 'back': this.goBack(); break;
      case 'quality': this.settings.quality = el.dataset.v; this._commit(); break;
      case 'shadows': this.settings.shadows = el.checked; this._commit(); break;
      case 'showFps': this.settings.showFps = el.checked; this._commit(); break;
      default: this.emit(act); break;
    }
  }

  _commit() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch (e) { /* abaikan */ }
    this._syncSettings(); this.emit('settings', this.settings);
  }

  _syncSettings() {
    this.fpsEl.style.display = this.settings.showFps ? '' : 'none';
    const s = this.screens.settings; if (!s) return;
    s.querySelectorAll('[data-act=quality]').forEach((b) => b.classList.toggle('on', b.dataset.v === this.settings.quality));
    s.querySelector('#set-shadows').checked = this.settings.shadows;
    s.querySelector('#set-fps').checked = this.settings.showFps;
  }

  _set(id, text) {
    if (this.cache[id] === text) return;
    this.cache[id] = text;
    const el = document.getElementById(id); if (el) el.textContent = text;
  }

  /** Progres loading (0..1) + teks. */
  setLoading(p, text) {
    document.getElementById('load-fill').style.width = Math.round(p * 100) + '%';
    document.getElementById('load-text').textContent = text;
  }
  /** Perbarui HUD: {kmh, gear, nitro 0..100}. */
  setHUD({ kmh = 0, gear = 'N', nitro = 100 } = {}) {
    this._set('hud-kmh', String(Math.round(kmh))); this._set('hud-gear', String(gear));
    const w = Math.round(nitro) + '%', n = document.getElementById('hud-nitro');
    if (n && this.cache.nitro !== w) { this.cache.nitro = w; n.style.width = w; }
  }
  /** Jumlah koin di menu. */
  setCoins(n) { this._set('coin-val', String(n)); }
  /** Teks FPS. */
  setFPS(n) { const t = n + ' FPS'; if (this.cache.fps !== t) { this.cache.fps = t; this.fpsEl.textContent = t; } }
}
