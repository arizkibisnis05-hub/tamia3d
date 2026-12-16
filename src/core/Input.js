import { clamp, damp } from '../utils/MathUtils.js';

const KEYMAP = {
  KeyW: 'throttle', ArrowUp: 'throttle', KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'handbrake', ShiftLeft: 'nitro', ShiftRight: 'nitro',
  KeyR: 'reset', KeyE: 'interact', Escape: 'pause',
};
const EVENT_ACTIONS = new Set(['reset', 'interact', 'pause']);
const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/**
 * Input keyboard + touch (joystick virtual & tombol).
 * Panggil update(dt) tiap fixed step lalu baca `state`.
 * Event sekali-tekan: 'reset', 'interact', 'pause' via on().
 */
export class Input {
  /** @param {HTMLElement} touchRoot kontainer kontrol sentuh */
  constructor(touchRoot) {
    this.held = new Set(); this.virtual = { nitro: false, handbrake: false };
    this.listeners = {}; this.enabled = true;
    this.state = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false };
    this.joy = { x: 0, y: 0, id: null }; this._steerKb = 0; this.touchRoot = touchRoot;
    this.isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    window.addEventListener('keydown', (e) => this._onKey(e, true));
    window.addEventListener('keyup', (e) => this._onKey(e, false));
    window.addEventListener('blur', () => { this.held.clear(); this.virtual.nitro = this.virtual.handbrake = false; });
    if (this.isTouch) this._buildTouch();
  }

  /** Pasang listener ('reset' | 'interact' | 'pause'). */
  on(name, fn) { (this.listeners[name] ||= []).push(fn); }
  /** Picu event. */
  emit(name) { (this.listeners[name] || []).forEach((fn) => fn()); }
  /** Tampilkan/sembunyikan kontrol sentuh. */
  setTouchVisible(v) { if (this.isTouch) this.touchRoot.classList.toggle('hidden', !v); }
  /** Apakah ada tombol untuk aksi ini yang sedang ditekan. */
  isHeld(action) { for (const c of this.held) if (KEYMAP[c] === action) return true; return false; }

  _onKey(e, down) {
    const a = KEYMAP[e.code];
    if (!a) return;
    if (PREVENT.has(e.code)) e.preventDefault();
    if (down) {
      if (e.repeat) return;
      this.held.add(e.code);
      if (EVENT_ACTIONS.has(a)) this.emit(a);
    } else this.held.delete(e.code);
  }

  /** Bangun joystick virtual + tombol NITRO/REM/RESET/pause. */
  _buildTouch() {
    this.touchRoot.innerHTML =
      '<div class="joy-zone"><div class="joy-base"><div class="joy-knob"></div></div></div>' +
      '<div class="btn-cluster"><button data-act="nitro">NITRO</button><button data-act="handbrake">REM</button>' +
      '<button data-act="reset">RESET</button><button data-act="pause">II</button></div>';
    const zone = this.touchRoot.querySelector('.joy-zone');
    const base = this.touchRoot.querySelector('.joy-base');
    const knob = this.touchRoot.querySelector('.joy-knob');
    const R = 55;
    const move = (e) => {
      const b = base.getBoundingClientRect();
      let dx = e.clientX - (b.left + b.width / 2), dy = e.clientY - (b.top + b.height / 2);
      const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      knob.style.transform = `translate(${dx}px,${dy}px)`;
      this.joy.x = Math.abs(dx / R) < 0.12 ? 0 : dx / R;
      this.joy.y = Math.abs(dy / R) < 0.12 ? 0 : dy / R;
    };
    const end = (e) => {
      if (e.pointerId !== this.joy.id) return;
      this.joy.id = null; this.joy.x = this.joy.y = 0; knob.style.transform = '';
    };
    zone.addEventListener('pointerdown', (e) => {
      if (this.joy.id !== null) return;
      e.preventDefault(); zone.setPointerCapture(e.pointerId); this.joy.id = e.pointerId; move(e);
    });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === this.joy.id) move(e); });
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    this.touchRoot.querySelectorAll('button').forEach((btn) => {
      const act = btn.dataset.act, held = act in this.virtual;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault(); btn.setPointerCapture(e.pointerId);
        if (held) this.virtual[act] = true; else this.emit(act);
      });
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => btn.addEventListener(ev, () => { if (held) this.virtual[act] = false; }));
    });
  }

  /** Perbarui `state` (steer -1..1, throttle/brake 0..1, handbrake, nitro). */
  update(dt) {
    const s = this.state, h = (a) => (this.isHeld(a) ? 1 : 0);
    if (!this.enabled) { s.steer = s.throttle = s.brake = 0; s.handbrake = s.nitro = false; return; }
    const target = h('right') - h('left');
    this._steerKb = damp(this._steerKb, target, target === 0 ? 12 : 8, dt);
    let steer = this._steerKb, throttle = h('throttle'), brake = h('brake');
    if (this.joy.id !== null) {
      if (Math.abs(this.joy.x) > Math.abs(steer)) steer = this.joy.x;
      throttle = Math.max(throttle, Math.max(0, -this.joy.y));
      brake = Math.max(brake, Math.max(0, this.joy.y));
    }
    s.steer = clamp(steer, -1, 1); s.throttle = clamp(throttle, 0, 1); s.brake = clamp(brake, 0, 1);
    s.handbrake = this.isHeld('handbrake') || this.virtual.handbrake;
    s.nitro = this.isHeld('nitro') || this.virtual.nitro;
  }
}
