import { describe, expect, it } from "vite-plus/test";
import {
  SAVE_STORAGE_KEY,
  createDefaultSave,
  exportSaveCode,
  importSaveCode,
  loadSave,
  persistSave,
  recordLevelResult,
  totalStars,
  type StorageLike,
} from "../../src/storage/save.ts";

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

describe("web save storage & migration", () => {
  it("migrates legacy cloudcat-v1 high score into chem-1-1", () => {
    const store = new MemoryStorage();
    store.setItem("cloudcat-v1", "610");

    const save = loadSave(store);
    expect(save.levels["chem-1-1"]?.bestScore).toBe(610);
    expect(save.levels["chem-1-1"]?.stars).toBe(2);
    expect(totalStars(save)).toBe(2);
  });

  it("persists max score/stars, merges accident codex, and roundtrips save codes", () => {
    const store = new MemoryStorage();
    let save = createDefaultSave();
    save = recordLevelResult(save, "chem-1-1", 560, 2, 4, []);
    save = recordLevelResult(save, "chem-1-1", 310, 1, 2, ["chem-wrong-mix-boom"]);
    save = recordLevelResult(save, "chem-1-2", 950, 3, 6, ["chem-dry-burnout"]);

    persistSave(save, store);
    expect(store.getItem(SAVE_STORAGE_KEY)).toBeTruthy();

    const loaded = loadSave(store);
    expect(loaded.levels["chem-1-1"]?.bestScore).toBe(560);
    expect(loaded.levels["chem-1-1"]?.stars).toBe(2);
    expect(loaded.levels["chem-1-1"]?.plays).toBe(2);
    expect(totalStars(loaded)).toBe(5);
    expect(loaded.discoveredAccidents).toEqual(["chem-wrong-mix-boom", "chem-dry-burnout"]);

    const code = exportSaveCode(loaded);
    const restored = importSaveCode(code);
    expect(restored).toEqual(loaded);
    expect(importSaveCode("not-valid-base64!!!")).toBeNull();
  });
});
