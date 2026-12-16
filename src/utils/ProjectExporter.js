export const FILES = ["README.md", "handoff_account_1.md", "handoff_account_2.md", "handoff_account_3.md", "handoff_account_4.md", "handoff_final.md", "index.html", "src/audio/AudioEngine.js", "src/car/CarController.js", "src/car/CarPhysics.js", "src/car/SupraGTRModel.js", "src/core/AssetManager.js", "src/core/Engine.js", "src/core/Input.js", "src/fx/Effects.js", "src/garage/GarageUI.js", "src/garage/PartVisualUpdater.js", "src/garage/SaveSystem.js", "src/garage/UpgradeSystem.js", "src/main.js", "src/race/AICar.js", "src/race/RaceManager.js", "src/ui/RaceHUD.js", "src/ui/UIBase.js", "src/utils/MathUtils.js", "src/utils/ProjectExporter.js", "src/world/GarageMontage.js", "src/world/MountainEnvironment.js", "src/world/ProceduralTextures.js", "src/world/TrackBuilder.js", "src/world/WorldManager.js", "styles.css"];

const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (d) => { let c = 0xffffffff; for (const b of d) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const rec = (...fields) => { const out = []; for (const [v, n] of fields) for (let i = 0; i < n; i++) out.push((v >>> (8 * i)) & 255); return new Uint8Array(out); };

/** ZIP tanpa kompresi (metode STORE). @param {Array<[string, Uint8Array]>} entries */
export function makeZip(entries) {
  const parts = [], central = []; let offset = 0;
  for (const [name, data] of entries) {
    const nm = new TextEncoder().encode(name), crc = crc32(data), common = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x21, 2], [crc, 4], [data.length, 4], [data.length, 4], [nm.length, 2], [0, 2]];
    const local = rec([0x04034b50, 4], ...common);
    central.push(rec([0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), nm);
    parts.push(local, nm, data); offset += local.length + nm.length + data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  return [...parts, ...central, rec([0x06054b50, 4], [0, 2], [0, 2], [entries.length, 2], [entries.length, 2], [size, 4], [offset, 4], [0, 2])];
}

/** Ambil semua file proyek dari server lalu unduh sebagai tamia_3d_final.zip. */
export async function exportProject() {
  const entries = await Promise.all(FILES.map(async (f) => {
    const r = await fetch(new URL('../../' + f, import.meta.url));
    if (!r.ok) throw new Error(`Gagal membaca ${f} (${r.status})`);
    return ['tamia/' + f, new Uint8Array(await r.arrayBuffer())];
  }));
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(makeZip(entries), { type: 'application/zip' }));
  a.download = 'tamia_3d_final.zip'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
