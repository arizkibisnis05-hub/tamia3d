# TAMIA 3D: Mountain & Tuner Legends

## Menjalankan
Perlu internet (Three.js dimuat dari jsDelivr) dan server lokal; membuka `index.html` langsung tidak bisa.

- `cd tamia && npx serve .` lalu buka alamat yang ditampilkan.
- Atau VS Code: klik kanan `index.html` → Open with Live Server.

## Alur
Menu → Garasi (upgrade, cat) → Balap (countdown, 3 lap, 3 lawan) → Hasil (kredit tersimpan) → Garasi.

## Kontrol
W/A/S/D atau panah · Space rem tangan (drift) · Shift nitro · R kembali ke checkpoint · M bisu · Esc jeda · E (Jelajah Bebas) garasi/lintasan. Layar sentuh memakai joystick dan tombol.

## Aturan
- Checkpoint harus dilewati berurutan; memotong jalan tidak menghitung lap.
- Kredit finis: 15.000 / 10.000 / 8.000 / 6.000. Drift menambah kredit (skor ÷ 10); tabrakan membatalkan combo.
- Simpanan: `tamia3d.save.v1`, `tamia3d.records.v1`, `tamia3d.settings.v1` (localStorage).

## Unduh Proyek
Tombol "Unduh Proyek (.zip)" di menu. Daftar file ada di `src/utils/ProjectExporter.js`; tambahkan file baru ke sana.
