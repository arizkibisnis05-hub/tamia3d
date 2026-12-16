import { Engine } from './core/Engine.js';
import { Input } from './core/Input.js';
import { AssetManager } from './core/AssetManager.js';
import { UIBase } from './ui/UIBase.js';
import { WorldManager } from './world/WorldManager.js';
import { CarController } from './car/CarController.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { SaveSystem } from './garage/SaveSystem.js';
import { UpgradeSystem, PARTS } from './garage/UpgradeSystem.js';
import { PartVisualUpdater } from './garage/PartVisualUpdater.js';
import { GarageUI } from './garage/GarageUI.js';
import { makeDecorCar } from './world/GarageMontage.js';
import { RaceManager, fmt } from './race/RaceManager.js';
import { AICar, speedProfile } from './race/AICar.js';
import { RaceHUD } from './ui/RaceHUD.js';
import { Effects } from './fx/Effects.js';
import { exportProject } from './utils/ProjectExporter.js';
import { clamp } from './utils/MathUtils.js';

const gameRoot = document.getElementById('game-root');
const errorBox = document.getElementById('error-box');

/** Tampilkan layar error fatal. */
function fatal(msg) {
  errorBox.innerHTML = `<h2>Tidak dapat memulai game</h2><p>${msg}</p>`;
  errorBox.classList.remove('hidden');
}

/** Inisialisasi dan jalankan game. */
async function boot() {
  if (!Engine.isWebGLAvailable()) return fatal('Browser atau perangkat Anda tidak mendukung WebGL. Perbarui browser atau aktifkan akselerasi perangkat keras.');
  const ui = new UIBase(document.getElementById('ui-root'));
  ui.show('loading');
  let engine;
  try { engine = new Engine(gameRoot); } catch (e) { return fatal('Gagal membuat renderer WebGL: ' + e.message); }
  engine.renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fatal('Konteks WebGL hilang. Muat ulang halaman.'); });

  const assets = new AssetManager();
  assets.setAnisotropy(engine.renderer.capabilities.getMaxAnisotropy());
  await assets.loadAll((p, t) => ui.setLoading(p, t));
  ui.buildScreens(assets);

  const input = new Input(document.getElementById('touch-root'));
  ui.setLoading(0, 'Membangun dunia...');
  const world = new WorldManager(engine);
  await world.build((p, t) => ui.setLoading(p, t));
  ui.setLoading(0.97, 'Merakit Supra GTR...');
  const audio = new AudioEngine();
  const car = new CarController({ scene: engine.scene, world, assets, audio });

  // kamera: menu = orbit mengelilingi mobil di garasi; main = chase dengan anchor mobil
  engine.orbit.radius = 6.5; engine.orbit.height = 1.7; engine.orbit.speed = 0.25;
  Object.assign(engine.chase, { distance: 7.4, height: 2.6, lookAhead: 5, yawLambda: 4.5, fovBoost: 18 });

  const upgrades = new UpgradeSystem(new SaveSystem(PARTS.map((p) => p.id)));
  const visuals = new PartVisualUpdater(car.model);
  const applyUpgrades = () => { upgrades.applyTo(car); visuals.update(upgrades.levels); ui.setCoins(upgrades.credits.toLocaleString('id-ID')); };
  upgrades.onChange(applyUpgrades); applyUpgrades();
  new GarageUI({ ui, engine, world, car, upgrades, visuals });

  const T = world.track, profile = speedProfile(T.samples, T.step), grid = world.spawns.grid;
  const ais = [['Ryo', 1.0, 2.2, 0xc8101c], ['Kenji', 0.96, -2.2, 0x1747c9], ['Daichi', 0.93, 0.4, 0x15161a]].map(([name, skill, lane, color]) => {
    const mesh = makeDecorCar(color); mesh.visible = false; engine.scene.add(mesh); return new AICar(T, profile, { name, skill, lane }, mesh);
  });
  const race = new RaceManager({ track: T, ais });
  const hud = new RaceHUD(ui.screens.hud, T.samples);
  const fx = new Effects(engine.scene, car);
  const results = ui._add('results', '', 'center');

  let state = 'menu', mode = 'free', spawnKey = 'garage';
  const applySettings = (s) => { engine.setQuality(s.quality); engine.setShadows(s.shadows); world.setQuality(s.quality); };
  ui.on('settings', applySettings); applySettings(ui.settings);

  const place = (sp) => {
    car.reset(sp); fx.prev = [null, null];
    engine.setOrbitCenter(sp.position.x, 0.5, sp.position.z);
    engine.setChaseTarget(car.chaseTarget);
  };
  const showAI = (v) => ais.forEach((a) => { a.mesh.visible = v; });
  const toMenu = () => { state = 'menu'; spawnKey = 'garage'; race.stop(); showAI(false); fx.clear(); audio.setActive(false); engine.setPaused(false); engine.setMode('orbit'); input.setTouchVisible(false); place(world.spawns.garage); ui.show('menu'); };
  const drive = () => { state = 'play'; audio.setActive(true); engine.setPaused(false); engine.setMode('chase'); input.setTouchVisible(true); ui.show('hud'); };
  const startRace = () => { mode = 'race'; drive(); fx.clear(); race.start(grid.map((g) => g.position)); showAI(true); hud.setMode(true); place(grid[3]); };
  const startFree = () => { mode = 'free'; spawnKey = 'garage'; race.stop(); showAI(false); drive(); fx.clear(); hud.setMode(false); place(world.spawns.garage); };
  const pause = () => { state = 'pause'; audio.setActive(false); engine.setPaused(true); input.setTouchVisible(false); ui.show('pause'); };

  const showResults = (r) => {
    state = 'results'; upgrades.addCredits(r.reward); input.setTouchVisible(false); audio.setActive(false);
    results.innerHTML = `<div class="panel res"><h2>Race Results <small>Mountain Touge</small></h2>
      <p class="res-title ${r.win ? 'win' : ''}">${r.win ? 'Menang! Juara 1' : `Kalah. Posisi ${r.position} dari 4`}</p>
      <table><tr><th>Pos</th><th>Driver</th><th>Lap</th><th>Time</th><th>Best</th><th>Credits</th></tr>${r.rows.map((x, i) => `<tr class="${x.player ? 'me' : ''}"><td>${i + 1}</td><td>${x.name}</td><td>${x.lap}/3</td><td>${fmt(x.time)}</td><td>${fmt(x.best)}</td><td>${x.player ? '+' : ''}${x.credits.toLocaleString('id-ID')}</td></tr>`).join('')}</table>
      <p>Waktu Anda <b>${fmt(r.time)}</b> · Best lap <b>${fmt(r.best)}</b>${r.newLap ? ' (rekor baru)' : ''}<br>Kredit +${r.reward.toLocaleString('id-ID')} tersimpan.</p>
      <button class="btn btn-primary" data-act="continue"><span>Lanjut ke Garasi</span></button>
      <button class="btn" data-act="retry"><span>Balap Lagi</span></button><button class="btn" data-act="quit"><span>Menu Utama</span></button></div>`;
    ui.show('results');
  };

  ui.on('play', startRace); ui.on('retry', startRace); ui.on('free', startFree); ui.on('quit', toMenu);
  ui.on('resume', drive);
  ui.on('continue', () => { toMenu(); ui.returnTo = 'menu'; ui.show('garage'); });
  ui.on('export', () => exportProject().catch((e) => alert(e.message)));
  input.on('reset', () => { if (state === 'play') place(mode === 'race' ? race.respawn(grid) : world.spawns[spawnKey]); });
  input.on('interact', () => { if (state === 'play' && mode === 'free') { spawnKey = spawnKey === 'garage' ? 'track' : 'garage'; place(world.spawns[spawnKey]); } });
  input.on('pause', () => {
    if (state === 'play') pause();
    else if (state === 'pause') { if (!ui.goBack()) drive(); }
    else ui.goBack();
  });
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyM' && !e.repeat) audio.setMuted(!audio.muted); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') pause(); });

  const collideAI = () => {
    const ph = car.physics;
    for (const a of ais) {
      const dx = ph.pos.x - a.x, dz = ph.pos.z - a.z, d = Math.hypot(dx, dz);
      if (d > 0.01 && d < 2.3) { const k = (2.3 - d) / d; ph.pos.x += dx * k; ph.pos.z += dz * k; ph.vLong *= 0.99; a.v *= 0.99; }
    }
  };

  engine.addUpdate((dt) => {
    input.update(dt); world.update();
    if (state !== 'play' && state !== 'results') return;
    const ph = car.physics;
    if (race.state !== 'countdown') {
      car.update(dt, state === 'play' ? input.state : { steer: 0, throttle: 0, brake: ph.vLong > 2 ? 1 : 0, handbrake: true, nitro: false });
      if (mode === 'race') collideAI();
    }
    const drift = fx.update(dt);
    if (drift && state === 'play') { hud.drift(drift); hud.driftT = 2; upgrades.addCredits(Math.round(drift / 10)); }
    if (mode !== 'race') return;
    const q = T.query(ph.pos.x, ph.pos.z);
    for (const e of race.update(dt, { index: q ? q.i : null, lateral: q ? q.s : 99, yaw: ph.yaw, speed: Math.abs(ph.vLong) })) {
      if (e.type === 'go') { hud.go(); audio.blowOff(); }
      else if (e.type === 'cp') hud.note(`Checkpoint ${e.id}`, 1.2);
      else if (e.type === 'lap') hud.note(`${e.lap === 3 ? 'Lap terakhir' : 'Lap ' + e.lap} · ${fmt(e.time)}`, 3);
      else if (e.type === 'missed') hud.note('Checkpoint terlewat. Tekan R / RESET', 3);
      else if (e.type === 'wrong') hud.note('Arah salah', 2);
      else showResults(e.results);
    }
  });

  engine.addRender((alpha, frame) => {
    engine.setSpeedFactor(state === 'play' ? clamp(car.physics.kmh / 220, 0, 1) : 0);
    ui.setFPS(engine.fps);
    if (state === 'play') hud.update(frame, car, race, fx.idle < 0.1 ? fx.points : 0);
  });

  window.__tamia = { engine, assets, input, ui, world, car, audio, upgrades, race };
  engine.start();
  toMenu();
}

boot().catch((e) => { console.error(e); fatal(e.message); });
