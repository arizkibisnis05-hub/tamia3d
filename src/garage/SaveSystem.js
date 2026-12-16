const KEY = 'tamia3d.save.v1';
export const START_CREDITS = 50000;

/** Simpan/muat progres garasi di localStorage (aman bila storage diblokir). */
export class SaveSystem {
  constructor(ids, storage) {
    this.ids = ids;
    try { this.storage = storage || globalThis.localStorage; } catch (e) { this.storage = null; }
    this.data = this.load();
  }
  defaults() { return { v: 1, credits: START_CREDITS, paint: '#9da2ab', levels: Object.fromEntries(this.ids.map((id) => [id, 1])) }; }
  load() {
    const d = this.defaults();
    try {
      const s = JSON.parse(this.storage.getItem(KEY));
      if (s && s.v === 1) {
        if (Number.isFinite(s.credits) && s.credits >= 0) d.credits = Math.floor(s.credits);
        if (/^#[0-9a-f]{6}$/i.test(s.paint)) d.paint = s.paint;
        for (const id of this.ids) { const l = s.levels?.[id]; if (Number.isInteger(l)) d.levels[id] = Math.min(5, Math.max(1, l)); }
      }
    } catch (e) { /* data rusak atau storage tidak ada: pakai default */ }
    return d;
  }
  save() { try { this.storage.setItem(KEY, JSON.stringify(this.data)); return true; } catch (e) { return false; } }
  reset() { this.data = this.defaults(); this.save(); }
}
