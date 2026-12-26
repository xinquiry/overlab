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

describe("web save storage & persistence", () => {
  it("initializes cleanly on empty storage with organic-01 as default bay", () => {
    const store = new MemoryStorage();
    const save = loadSave(store);
    expect(save.lastLevelId).toBe("organic-01");
    expect(save.controlMode).toBe("solo");
    expect(totalStars(save)).toBe(0);
  });

  it("persists max score/stars, merges discovered accidents, and roundtrips save codes", () => {
    const store = new MemoryStorage();
    let save = createDefaultSave();
    save = recordLevelResult(save, "organic-01", 620, 2, 4, ["organic-foam-boom"]);
    save = recordLevelResult(save, "organic-01", 310, 1, 2, ["organic-amber-ignition"]);

    persistSave(save, store);
    expect(store.getItem(SAVE_STORAGE_KEY)).toBeTruthy();

    const loaded = loadSave(store);
    expect(loaded.levels["organic-01"]?.bestScore).toBe(620);
    expect(loaded.levels["organic-01"]?.stars).toBe(2);
    expect(loaded.levels["organic-01"]?.plays).toBe(2);
    expect(totalStars(loaded)).toBe(2);
    expect(loaded.discoveredAccidents).toEqual(["organic-foam-boom", "organic-amber-ignition"]);

    const code = exportSaveCode(loaded);
    const restored = importSaveCode(code);
    expect(restored).toEqual(loaded);
    expect(importSaveCode("not-valid-base64!!!")).toBeNull();
  });
});
