# Handoff Final (Part 5 dari 5)

## Baru
`src/race/{RaceManager,AICar}.js`, `src/ui/RaceHUD.js`, `src/fx/Effects.js`, `src/utils/ProjectExporter.js`.
## Diubah
`main.js` (alur dan state menu/play/pause/results), `UIBase.js` (tombol baru), `GarageUI.js` (tombol Balap), `index.html`, `styles.css`, `README.md`.

## Teruji (Node, lintasan lingkaran tiruan)
Countdown, 3 lap, urutan checkpoint, penolakan jalan pintas, hasil dan kredit, struktur ZIP exporter, cek sintaks semua modul.

## Belum teruji
Render, UI, kendali sentuh, dan FPS di browser (Three.js CDN tidak bisa diakses dari sandbox). Keseimbangan AI di lintasan asli juga belum.

## Penyetelan
Kesulitan: `skill` di `main.js`, `aLat`/`vmax` di `speedProfile`, rubber-band di `AICar.update`.
AI memakai model ringan (`makeDecorCar`) demi performa. Bila FPS rendah, pilih kualitas Sedang/Rendah.
