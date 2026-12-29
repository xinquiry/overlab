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

  it("rejects empty/malformed save payloads and sanitizes Infinity/NaN and prototype pollution keys", () => {
    const encodeJson = (value: unknown): string => {
      const json = JSON.stringify(value);
      const bytes = new TextEncoder().encode(json);
      let bin = "";
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin);
    };

    // Primitives, arrays, and unrelated empty objects must fail import instead of wiping saves
    expect(importSaveCode(encodeJson({}))).toBeNull();
    expect(importSaveCode(encodeJson([]))).toBeNull();
    expect(importSaveCode(encodeJson(123))).toBeNull();
    expect(importSaveCode(encodeJson(null))).toBeNull();
    expect(importSaveCode(encodeJson("hello"))).toBeNull();

    // Non-finite numbers and unsafe prototype keys must be sanitized cleanly
    const malicious = JSON.parse(
      '{"version":1,"levels":{"organic-01":{"bestScore":null,"stars":99,"plays":-5,"bestStreak":12},"__proto__":{"bestScore":999999,"stars":3,"plays":1,"bestStreak":1}},"discoveredAccidents":["ok",123]}',
    );
    const imported = importSaveCode(encodeJson(malicious));
    expect(imported).not.toBeNull();
    expect(imported!.levels["organic-01"]?.bestScore).toBe(0);
    expect(imported!.levels["organic-01"]?.stars).toBe(3);
    expect(imported!.levels["organic-01"]?.plays).toBe(0);
    expect(imported!.levels["organic-01"]?.bestStreak).toBe(12);
    expect(Object.prototype.hasOwnProperty.call(imported!.levels, "__proto__")).toBe(false);
    expect(imported!.discoveredAccidents).toEqual(["ok"]);

    // recordLevelResult guards non-finite inputs and unsafe levelId
    const base = createDefaultSave();
    const afterBad = recordLevelResult(
      base,
      "organic-01",
      Number.POSITIVE_INFINITY,
      Number.NaN,
      -4,
      [],
    );
    expect(afterBad.levels["organic-01"]?.bestScore).toBe(0);
    expect(afterBad.levels["organic-01"]?.stars).toBe(0);
    expect(afterBad.levels["organic-01"]?.bestStreak).toBe(0);
  });
});
