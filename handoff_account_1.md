# Handoff Akun 1 → Akun 2 (Map & Tekstur)

## File
index.html, styles.css, README.md, handoff_account_1.md, src/main.js, src/core/Engine.js, src/core/Input.js,
src/core/AssetManager.js, src/utils/MathUtils.js, src/ui/UIBase.js

## Konvensi
Meter · "maju" = -Z · yaw = rotation.y (positif = kiri/CCW dari atas) · fixed step 1/60 dtk · tekstur warna sRGB.
Three.js 0.160.0 via importmap (`three`, `three/addons/`). Semua modul runnable, tanpa TODO.

## API publik
**Engine** (`new Engine(container)`)
- Properti: `renderer, scene, camera, sun, fps, mode, paused, orbit{radius,height,speed,lambda}, chase{distance,height,lookAhead,posLambda,yawLambda,fovBoost}`
- `Engine.isWebGLAvailable()` · `start()` · `stop()` · `dispose()`
- `addUpdate(fn(dt))` / `addRender(fn(alpha,frameDt))` → fungsi pelepas
- `setPaused(bool)` · `setMode('orbit'|'chase')` · `setChaseTarget(Object3D)` · `setOrbitCenter(x,y,z)` · `setSpeedFactor(0..1)`
- `setQuality('low'|'medium'|'high')` · `setShadows(bool)`
- `scene.environment` = RoomEnvironment (PBR); atur `material.envMapIntensity`.

**Input** (`new Input(touchRootEl)`)
- `state {steer -1..1, throttle 0..1, brake 0..1, handbrake, nitro}` · `update(dt)` (panggil di fixed update)
- `on('reset'|'interact'|'pause', fn)` · `isHeld(action)` · `setTouchVisible(bool)` · `enabled` · `isTouch`

**AssetManager** (`new AssetManager()`)
- `setAnisotropy(n)` · `await loadAll(onProgress(p,label))`
- `getTexture(name, rx, ry)` · `getMaterial(name, {repeat,color})` · `getIcon(name)` (data URL)
- Tekstur: asphalt, grass, rock, metal, carbon (tambah via `_register(name, canvas)` + job di `loadAll`)

**MathUtils**: `lerp, clamp, inverseLerp, remap, smoothstep, damp, wrapAngle, dampAngle, mulberry32(seed), catmullRom, splinePoint(points,t,closed), sampleSpline(points,n,closed)` (titik `{x,y,z}`)

**UIBase** (`new UIBase(rootEl)`, lalu `buildScreens(assets)`)
- `show(name)` (loading|menu|hud|pause|garage|settings|credits) · `goBack()` · `on('play'|'resume'|'quit'|'settings'|'screen', fn)`
- `setLoading(p,text)` · `setHUD({kmh,gear,nitro})` · `setCoins(n)` · `setFPS(n)` · `settings {quality,shadows,showFps}` (localStorage)
- Slot HUD kosong: `#hud-slots` (lap/posisi/timer).

## Alur main.js
boot → cek WebGL → Engine → AssetManager.loadAll → UIBase.buildScreens → Input → `buildTestScene` + `buildTestRig`
→ state machine `menu|play|pause` → `engine.start()`.

## Instruksi untuk Akun 2 (Map & Tekstur)
1. Buat modul di `src/world/` (mis. `MapBuilder.js`, `TrackSpline.js`) yang menambah objek ke `engine.scene`; jangan ubah API modul inti.
2. Ganti `buildTestScene` di `main.js` dengan `MapBuilder.build(engine, assets)`; pertahankan `buildTestRig` sampai mobil Part 2 selesai.
3. Perluas tekstur di `AssetManager` (marka jalan, guardrail, tanah, sakura, normal/roughness map) dengan pola `_register` + job di `loadAll`.
4. Pakai `splinePoint/sampleSpline` untuk jalur gunung; sediakan `getGroundHeight(x,z)` dan titik spawn untuk Part 2.
5. Sesuaikan `scene.fog/background` dan area bayangan `engine.sun.shadow.camera` dengan ukuran map; hormati `setQuality` (instancing untuk objek berulang, target 60 FPS mobile).
6. Ekspor `{ spawn:{position,yaw}, checkpoints[], bounds }` untuk balapan di Part 3.
