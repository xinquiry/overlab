import type { ControlMode, PlayerId } from "../engine/types.ts";

export const SAVE_STORAGE_KEY = "overlab-save-v1";
const LEGACY_HIGH_SCORE_KEY = "cloudcat-v1";

export interface LevelProgress {
  bestScore: number;
  stars: number;
  bestStreak: number;
  plays: number;
}

export interface SaveDataV1 {
  version: 1;
  muted: boolean;
  controlMode: ControlMode;
  characters: Record<PlayerId, string>;
  levels: Record<string, LevelProgress>;
  discoveredAccidents: string[];
  lastLevelId: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function createDefaultSave(): SaveDataV1 {
  return {
    version: 1,
    muted: false,
    controlMode: "solo",
    characters: { p1: "cat", p2: "calico" },
    levels: {},
    discoveredAccidents: [],
    lastLevelId: "chem-1-1",
  };
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function migrateSaveData(raw: unknown): SaveDataV1 {
  const base = createDefaultSave();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Partial<SaveDataV1>;

  const controlMode: ControlMode =
    obj.controlMode === "solo" ||
    obj.controlMode === "solo-dual" ||
    obj.controlMode === "coop-local"
      ? obj.controlMode
      : base.controlMode;

  const levels: Record<string, LevelProgress> = {};
  if (obj.levels && typeof obj.levels === "object") {
    for (const [id, entry] of Object.entries(obj.levels)) {
      if (!entry || typeof entry !== "object") continue;
      levels[id] = {
        bestScore: Math.max(0, Number(entry.bestScore) || 0),
        stars: Math.max(0, Math.min(3, Number(entry.stars) || 0)),
        bestStreak: Math.max(0, Number(entry.bestStreak) || 0),
        plays: Math.max(0, Number(entry.plays) || 0),
      };
    }
  }

  return {
    version: 1,
    muted: Boolean(obj.muted),
    controlMode,
    characters: {
      p1: typeof obj.characters?.p1 === "string" ? obj.characters.p1 : base.characters.p1,
      p2: typeof obj.characters?.p2 === "string" ? obj.characters.p2 : base.characters.p2,
    },
    levels,
    discoveredAccidents: Array.isArray(obj.discoveredAccidents)
      ? obj.discoveredAccidents.filter((x): x is string => typeof x === "string")
      : [],
    lastLevelId: typeof obj.lastLevelId === "string" ? obj.lastLevelId : base.lastLevelId,
  };
}

export function loadSave(storage: StorageLike | null = defaultStorage()): SaveDataV1 {
  if (!storage) return createDefaultSave();
  try {
    const text = storage.getItem(SAVE_STORAGE_KEY);
    if (text) {
      return migrateSaveData(JSON.parse(text));
    }
    // Migrate legacy single-file high score if present.
    const legacy = Number(storage.getItem(LEGACY_HIGH_SCORE_KEY)) || 0;
    const fresh = createDefaultSave();
    if (legacy > 0) {
      const stars = legacy >= 900 ? 3 : legacy >= 540 ? 2 : legacy >= 240 ? 1 : 0;
      fresh.levels["chem-1-1"] = { bestScore: legacy, stars, bestStreak: 0, plays: 1 };
    }
    return fresh;
  } catch {
    return createDefaultSave();
  }
}

export function persistSave(
  save: SaveDataV1,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore quota/private-mode errors cleanly.
  }
}

export function totalStars(save: SaveDataV1): number {
  let sum = 0;
  for (const progress of Object.values(save.levels)) {
    sum += progress.stars;
  }
  return sum;
}

export function recordLevelResult(
  save: SaveDataV1,
  levelId: string,
  score: number,
  stars: number,
  bestStreak: number,
  accidents: readonly string[],
): SaveDataV1 {
  const prev = save.levels[levelId] ?? { bestScore: 0, stars: 0, bestStreak: 0, plays: 0 };
  const mergedAccidents = Array.from(new Set([...save.discoveredAccidents, ...accidents]));
  return {
    ...save,
    lastLevelId: levelId,
    discoveredAccidents: mergedAccidents,
    levels: {
      ...save.levels,
      [levelId]: {
        bestScore: Math.max(prev.bestScore, score),
        stars: Math.max(prev.stars, stars),
        bestStreak: Math.max(prev.bestStreak, bestStreak),
        plays: prev.plays + 1,
      },
    },
  };
}

export function exportSaveCode(save: SaveDataV1): string {
  const json = JSON.stringify(save);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function importSaveCode(code: string): SaveDataV1 | null {
  try {
    const trimmed = code.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("{")) {
      return migrateSaveData(JSON.parse(trimmed));
    }
    const binary = atob(trimmed);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const json = new TextDecoder().decode(bytes);
    return migrateSaveData(JSON.parse(json));
  } catch {
    return null;
  }
}

export function isUnlockAllEnabled(): boolean {
  try {
    if (typeof location === "undefined") return false;
    return new URLSearchParams(location.search).get("unlockAll") === "1";
  } catch {
    return false;
  }
}
