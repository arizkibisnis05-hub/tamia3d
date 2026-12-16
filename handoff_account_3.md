# Handoff Akun 3 → Akun 4 (Mobil, Fisika, Audio)

## File baru / berubah
`src/car/{SupraGTRModel,CarPhysics,CarController}.js` · `src/audio/AudioEngine.js` · `src/main.js` (diganti: rig uji dihapus) · `README.md`. Modul Part 1–2 tidak diubah.

## Alur main.js
boot → Engine → Assets → UI → Input → `WorldManager.build` → `new AudioEngine()` → `new CarController({scene, world, assets, audio})`.
- Menu: mobil di `spawns.garage` (87,0,31 yaw π/2), mesin mati, kamera orbit (radius 6.5) mengelilingi mobil.
- Play: `car.update(dt, input.state)` tiap fixed step; kamera chase memakai `car.chaseTarget` (anchor, yaw = campuran arah mobil & arah gerak).
- **E** = garasi ↔ garis start/track · **R** = reset spawn terakhir · **M** = mute · audio aktif hanya saat `state==='play'`.
- Debug: `window.__tamia.car`, `.audio`.

## API
**CarController**: `group` (root), `chaseTarget`, `model`, `physics`, `hud {kmh,gear,nitro,rpm}`, `reset({position,yaw})`, `update(dt, {steer,throttle,brake,handbrake,nitro})`, `dispose()`.

**CarPhysics** (tanpa THREE; `new CarPhysics(world, overrides)`): `step(dt, inp)`, `reset(spawn)`, `torque(rpm)`, `p` (parameter).
State: `pos{x,y,z} yaw vLong vLat yawRate vVert rpm gear(-1=R) steerAngle nitro nitroActive hb(0..1) thr brk air`.
Keluaran: `kmh gearLabel drifting driftAngle smoke squeal spinRatio slipF slipR lockup braking limiter shiftEvent(+1/-1) impact impactPoint{x,z} surface('road'|'apron'|'garage'|'grass')`, `wheels[i]{omega,dev}` (0 FL,1 FR,2 RL,3 RR), `visual{pitch,roll,heave}`.

**SupraGTRModel** (`new SupraGTRModel(assets?)`): `group`, `body`, `wheels[]{id,side(-1 kiri,+1 kanan),front,pivot,inner,spin,tire,rim,disc,caliper}`, `mat` (paint, carbon, glass, black, interior, rubber, rim, caliper, disc, chrome, head, lens, tail, reverse, flame, plateFront, plateRear, banner), `setHeadlights/setBrakeLights/setReverse/setNitro(0..1)/setBrakeHeat(0..1)/setPaint(hex)/dispose()`. Ekspor `DIMS`.

**AudioEngine**: `setActive(bool)`, `setMuted`, `setVolume(0..1)`, `update({rpm,throttle,speed,squeal,nitro,limiter})`, `blowOff()`, `shift(dir)`, `impact(speed)`, `dispose()`. AudioContext dibuat/di-resume pada gesture pertama.

## Nama node (untuk upgrade/garasi)
`car_root` → `car_body` (rotasi pitch/roll + heave; anak: `shell` cat, `glass`, `roof`, `hood`, sayap GT, splitter, diffuser, lampu, knalpot, flare fender) dan `wheel_FL|FR|RL|RR` (pivot: posisi y = suspensi, rotation.y = setir) → `inner_*` (rotasi π untuk sisi kiri) → `spin_*` (rotation.x = putaran; berisi `tire_*`, `rim_*`, `disc_*`); `caliper_*` anak `inner_*` (tidak berputar).
Upgrade velg: ganti `geometry`/`material` pada `rim_*` (sumbu roda = +X lokal ke luar, radius 0.34, lebar ±0.15). Ganti cat: `model.setPaint(hex)` atau `mat.paint`. Bodykit baru: tambahkan ke `car_body` (koordinat relatif root: y dunia = y lokal − 0.35 karena body dioffset `DIMS.bodyPivotY`).

## Konvensi & dimensi
Maju −Z · kanan +X · yaw + = kiri · `vLat` + = kiri · root di tanah, tengah wheelbase. Sumbu depan z = −1.25, belakang z = +1.30, track ±0.90, radius roda 0.34, panjang ≈ 4.65 m, lebar ≈ 2.0 m.

## Parameter fisika (`CAR_PARAMS`, bisa di-override)
massa 1400 kg · inersia 1900 · a/b 1.25/1.30 · wheelbase 2.55 · μ 1.4 · downforce 1.1 N/(m/s)² · cdA 1.0 · rolling 0.016 · rem 19 kN (bias depan 62%, ABS 85%) · handbrake 11 kN (grip belakang → 28%) · torsi puncak 790 Nm · idle 950 / redline 7300 rpm · shift naik 6900 / turun 3300 · rasio [3.6, 2.19, 1.54, 1.19, 1.0, 0.84], mundur 3.3, final 3.4 · nitro +6500 N, habis 30/dtk, isi 8/dtk (aktif bila speed>4 m/s & gas) · steer maks 0.62 rad (menyempit ke kecepatan) · tabrakan 2 lingkaran r=0.95 @ ±1.45 m, restitusi 0.22.
Hasil uji Node (dunia datar): 0–100 km/j ≈ 4.4 dtk, top speed ≈ 307 km/j, lateral ≈ 1.3 g, rem 258 m dari top speed.
Model: sepeda (slip angle, friction circle, transfer bobot), gas membuka wheelspin → oversteer; handbrake/ban belakang melepas → drift; counter-steer assist otomatis.

## Detail penting
- Permukaan: `road` (getTrackInfo.onRoad) μ 1.0 · `garage`/`apron` (apron di x 3..73, |z−30|<5.5) · `grass` μ 0.72 + hambatan ×5.
- Ikut tanah: `getGroundHeight` di 4 roda (y rata-rata, pitch/roll tanah); lompatan balistik di puncak tanjakan, y tidak pernah < tanah. Splitter dijaga lewat lift body ∝ |pitch|,|roll|.
- Tabrakan: `world.collide` untuk lingkaran depan/belakang → pantulan + torsi yaw + `impact` (memicu audio & percikan). Mobil otomatis reset jika NaN atau y < −40.
- Partikel (1 Points draw-call, 260 partikel): asap (wheelspin/drift/handbrake/lockup), nitro, percikan.
- Bayangan: semua mesh mobil castShadow kecuali kaca & api nitro.

## Batasan yang diketahui / saran Part 4
1. Render belum diuji di browser pada sesi ini (CDN diblokir di sandbox); fisika diuji di Node. Bila bentuk body perlu dipoles, ubah tabel `BODY`/`CABIN`/`ROOF` di SupraGTRModel.js ([z, halfWidth, yBawah, yAtas, eksponen]).
2. Belum ada: lap/checkpoint/HUD slot (`checkpoints`, `getTrackInfo(x,z).t`, `#hud-slots`), lawan AI (`spawns.grid`), garasi/upgrade (hubungkan ke `CAR_PARAMS`, `setPaint`, rim), tire marks.
3. Menu orbit memakai mobil pemain di garasi; mobil dekor merah/lift dari Part 2 tetap ada.
