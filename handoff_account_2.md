# Handoff Akun 2 → Akun 3 (Mobil & Fisika / Balapan)

## File baru
src/world/{ProceduralTextures,TrackBuilder,MountainEnvironment,GarageMontage,WorldManager}.js · `main.js` & `README.md` diperbarui. Modul inti Part 1 tidak diubah.

## Konvensi tambahan
Meter · maju = -Z · yaw=rotation.y (+ = kiri) · kiri jalur = `(tz,-tx)` · `s>0` = kiri jalur · y-up.

## Koordinat penting (dunia)
- Garis start/finish: (0, ~0.1, 0) menghadap -Z (yaw 0). Grid start: `world.spawns.grid[0..7]` (di belakang garis, +Z, selang 7 m, lateral ±2.2).
- Bengkel: pusat (95, 0, 30), 48×36×9.5 m → x 71..119, z 12..48. Pintu barat (x=71, z=25..35, tinggi 5.5). Apron aspal x 5..71 @ z=30 (lebar 9) tersambung ke jalur sekitar (5, 0, 30–45).
- Spawn garasi: (87, 0, 31) yaw +π/2 (menghadap barat/pintu). Lift: (103, 0, 27); showcase (kamera menu) (103, 2.4, 27). Mobil merah dekor: (83, 0, 38).
- Puncak/hairpin: sekitar (-5, 50, -515) (kontrol (45,40,-490) → (20,46,-540) → (-30,50,-545) → (-60,52,-505)). Titik tertinggi ≈ 52 m; panjang jalur ≈ 1,6 km (`world.trackLength`).
- Lebar aspal 9 m (±4.5), bahu 2 m, guardrail kanan di s=-6.0, tebing kiri mulai s≈6.7 (hanya di segmen dengan `c>0`). Kemiringan maks ≈ 11%, radius tikungan min ≈ 14 m (hairpin).
- Checkpoint: `world.checkpoints[0..11]` → `{id,name,index,t,dist,position{x,y,z},yaw,width,radius}`; id 0 = start/finish, urut searah balapan (loop tertutup).
- Bounds: `world.bounds {minX,maxX,minZ,maxZ, track{...}}` (batas bermain = terrain dikurangi 40 m).

## API WorldManager (`window.__tamia.world`)
- `new WorldManager(engine)` → `await build(onProgress(p,label))` (dipanggil sebelum membuat mobil).
- `spawns {garage, track, grid[8]}` masing-masing `{position{x,y,z}, yaw}`.
- `getGroundHeight(x,z)` lantai bengkel / apron / aspal / terrain (bilinear). Untuk raycast roda cukup panggil per roda.
- `getTrackInfo(x,z)` → `{t 0..1, distance, lateral(+kiri), onRoad, y, yaw}` atau `null` (>180 m dari jalur) — pakai untuk lap/posisi/wrong-way.
- `collide(pos{x,z}, radius)` mendorong pos keluar dari: batas map, guardrail, tebing, dinding/rak/lift bengkel → `{hit,nx,nz,type:'bounds'|'guardrail'|'cliff'|'garage'}`. Gunakan (nx,nz) untuk memantulkan kecepatan.
- `update()` tiap fixed-step (toggle lampu bengkel) · `setQuality('low'|'medium'|'high')` · `dispose()`.
- Objek: `world.track` (samples[{x,y,z,tx,tz,lx,lz,yaw,t,dist,c,turn}], `query`, `getInfo`, `gridSlots`), `world.garage` (`contains`, `lift`, `showcase`, `colliders[]` AABB dunia, `makeDecorCar` diekspor dari GarageMontage.js), `world.env` (`heightAt`, `setDetail`), `world.tx` (ProceduralTextures: `material(name,{repeat,type,...})`, `get(name)`).

## Lingkungan & performa
Langit/kabut/matahari diatur oleh `MountainEnvironment` (siang; `engine.sun` 3.4, bayangan ±70 m). Environment map = PMREM dari langit. Semua pohon/tiang/semak/kabinet = InstancedMesh per-chunk dengan bounding sphere (frustum culling aktif). Kualitas low/medium/high mengatur kerapatan pohon 35/65/100% & bayangan pohon (hanya high). Lampu bengkel (3 spot + 3 point) otomatis mati bila kamera di luar bengkel.

## Catatan untuk Part 3
1. `buildTestRig` di main.js masih placeholder → ganti dengan mobil (physics) dan pakai `getGroundHeight` + `collide`.
2. Rig sementara: pitch dari selisih tinggi depan-belakang; ganti dengan suspensi per-roda.
3. Menu: kamera orbit mengelilingi lift di dalam bengkel (`engine.orbit.radius=11`).
4. Lap/HUD: gunakan `checkpoints` + slot `#hud-slots`.
