import { describe, expect, it } from "vite-plus/test";
import {
  SAVE_STORAGE_KEY,
  createDefaultSave,
  exportSaveCode,
  importSaveCode,
  loadSave,
  migrateSaveData,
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
    expect(save.discoveredAccidents).toEqual([]);
  });

  it("persists maxAlertLevel, researchCompleted, discoveredAccidents, and roundtrips save codes", () => {
    const store = new MemoryStorage();
    let save = createDefaultSave();
    save = recordLevelResult(save, "organic-01", 620, 2, 4, ["organic-foam-boom"], {
      alertLevel: 4,
      researchCompleted: false,
    });
    save = recordLevelResult(save, "organic-01", 310, 1, 2, ["organic-amber-ignition"], {
      alertLevel: 2,
      researchCompleted: true,
    });
    save = recordLevelResult(save, "inorganic-02", 450, 3, 5, ["inorganic-cryo-crack"], {
      alertLevel: 5,
      researchCompleted: true,
    });

    persistSave(save, store);
    expect(store.getItem(SAVE_STORAGE_KEY)).toBeTruthy();

    const loaded = loadSave(store);
    expect(loaded.levels["organic-01"]?.bestScore).toBe(620);
    expect(loaded.levels["organic-01"]?.stars).toBe(2);
    expect(loaded.levels["organic-01"]?.plays).toBe(2);
    expect(loaded.levels["organic-01"]?.maxAlertLevel).toBe(4);
    expect(loaded.levels["organic-01"]?.researchCompleted).toBe(true);
    expect(loaded.levels["organic-01"]?.maxDamageCost).toBeUndefined();

    expect(loaded.levels["inorganic-02"]?.maxAlertLevel).toBe(5);
    expect(loaded.levels["inorganic-02"]?.researchCompleted).toBe(true);
    expect(totalStars(loaded)).toBe(5);
    expect(loaded.discoveredAccidents).toEqual([
      "organic-foam-boom",
      "organic-amber-ignition",
      "inorganic-cryo-crack",
    ]);

    const code = exportSaveCode(loaded);
    const restored = importSaveCode(code);
    expect(restored).toEqual(loaded);
    expect(importSaveCode("not-valid-base64!!!")).toBeNull();
  });

  it("migrates legacy saves cleanly without breaking maxAlertLevel, researchCompleted, or discoveredAccidents", () => {
    const store = new MemoryStorage();
    const legacyPayload = {
      version: 1,
      muted: true,
      controlMode: "solo-dual",
      characters: { p1: "cat", p2: "calico" },
      levels: {
        "organic-01": {
          bestScore: 540,
          stars: 3,
          bestStreak: 6,
          plays: 4,
          maxDamageCost: 120000,
        },
        "robot-04": {
          bestScore: 200,
          stars: 1,
          bestStreak: 2,
          plays: 1,
          maxAlertLevel: 9,
          researchCompleted: 1,
        },
      },
      discoveredAccidents: ["organic-foam-boom", "robot-nmr-quench"],
      lastLevelId: "robot-04",
    };

    store.setItem(SAVE_STORAGE_KEY, JSON.stringify(legacyPayload));
    const loaded = loadSave(store);
    expect(loaded.muted).toBe(true);
    expect(loaded.controlMode).toBe("solo-dual");
    expect(loaded.lastLevelId).toBe("robot-04");
    expect(loaded.levels["organic-01"]?.maxAlertLevel).toBe(0);
    expect(loaded.levels["organic-01"]?.researchCompleted).toBe(false);
    expect(loaded.levels["robot-04"]?.maxAlertLevel).toBe(5);
    expect(loaded.levels["robot-04"]?.researchCompleted).toBe(true);
    expect(loaded.discoveredAccidents).toEqual(["organic-foam-boom", "robot-nmr-quench"]);

    const directMigrated = migrateSaveData(legacyPayload);
    expect(directMigrated).toEqual(loaded);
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
      '{"version":1,"levels":{"organic-01":{"bestScore":null,"stars":99,"plays":-5,"bestStreak":12,"maxAlertLevel":99,"researchCompleted":true},"__proto__":{"bestScore":999999,"stars":3,"plays":1,"bestStreak":1}},"discoveredAccidents":["ok",123]}',
    );
    const imported = importSaveCode(encodeJson(malicious));
    expect(imported).not.toBeNull();
    expect(imported!.levels["organic-01"]?.bestScore).toBe(0);
    expect(imported!.levels["organic-01"]?.stars).toBe(3);
    expect(imported!.levels["organic-01"]?.plays).toBe(0);
    expect(imported!.levels["organic-01"]?.bestStreak).toBe(12);
    expect(imported!.levels["organic-01"]?.maxAlertLevel).toBe(5);
    expect(imported!.levels["organic-01"]?.researchCompleted).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(imported!.levels, "__proto__")).toBe(false);
    expect(imported!.discoveredAccidents).toEqual(["ok"]);

    // recordLevelResult guards non-finite inputs and clamps alertLevel to 0..5
    const base = createDefaultSave();
    const afterBad = recordLevelResult(
      base,
      "organic-01",
      Number.POSITIVE_INFINITY,
      Number.NaN,
      -4,
      [],
      { alertLevel: Number.POSITIVE_INFINITY, researchCompleted: false },
    );
    expect(afterBad.levels["organic-01"]?.bestScore).toBe(0);
    expect(afterBad.levels["organic-01"]?.stars).toBe(0);
    expect(afterBad.levels["organic-01"]?.bestStreak).toBe(0);
    expect(afterBad.levels["organic-01"]?.maxAlertLevel).toBe(0);
    expect(afterBad.levels["organic-01"]?.researchCompleted).toBe(false);
  });
});
