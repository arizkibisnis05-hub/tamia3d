# Handoff Akun 4 → Akun 5 (Garasi & Upgrade)

## File
Baru: `src/garage/{SaveSystem,UpgradeSystem,PartVisualUpdater,GarageUI}.js`. Diubah: `main.js`, `styles.css`, `CarController._apply` (rideOffset), `GarageMontage._lift` (`liftCar`). `index.html` tidak perlu diubah.

## Skema save (localStorage `tamia3d.save.v1`)
`{ v:1, credits:50000, paint:'#9da2ab', levels:{turbo,intercooler,ecu,exhaust,intake,piston,gearbox,tire,suspension,brake,nitro,bodykit : 1..5} }`

## API UpgradeSystem
`credits, paint, levels, level(id), cost(id) (null bila max), upgrade(id) → 'ok'|'max'|'poor', getStats(levels?) → {hp,torque,top,accel,grip,brake}, getParams(), applyTo(car), addCredits(n), setPaint(hex), reset(), onChange(fn)`.
Biaya naik level = biaya dasar × level sekarang. `paramsFor`/`statsFor` adalah fungsi murni.

## Integrasi race
- `window.__tamia.upgrades`; dalam `boot()` variabel `upgrades`.
- Parameter sudah tertulis ke `car.physics.p`, jadi balapan otomatis memakai upgrade.
- Hadiah finish: `upgrades.addCredits(reward)` (HUD/menu diperbarui lewat onChange).
- Lawan AI: `new CarPhysics(world, paramsFor(levelsAI))`.
- Sumber kredit satu-satunya harus ditambahkan di Part 5 (lap, checkpoint, hadiah).

## Catatan
Angka stat adalah estimasi arcade, bukan hasil pengukuran. Level awal semua 1. Tampilan belum diuji di browser (CDN diblokir di sandbox).
