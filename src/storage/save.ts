import type { ControlMode, PlayerId } from "../engine/types.ts";

export const SAVE_STORAGE_KEY = "overlab-save-v1";

export interface LevelProgress {
  bestScore: number;
  stars: number;
  bestStreak: number;
  plays: number;
  /** Highest safety alert level (0..5) reached in this bay */
  maxAlertLevel?: number;
  /** Whether the curated 5-experiment checklist was ever completed in this bay */
  researchCompleted?: boolean;
  /** @deprecated Legacy RMB field kept only for safe JSON migration */
  maxDamageCost?: number;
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
    lastLevelId: "organic-01",
  };
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function safeFiniteNonNeg(value: unknown, max = Number.MAX_SAFE_INTEGER): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(max, n));
}

export function migrateSaveData(raw: unknown): SaveDataV1 {
  const base = createDefaultSave();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const obj = raw as Partial<SaveDataV1>;

  const controlMode: ControlMode =
    obj.controlMode === "solo" ||
    obj.controlMode === "solo-dual" ||
    obj.controlMode === "coop-local"
      ? obj.controlMode
      : base.controlMode;

  const levels: Record<string, LevelProgress> = {};
  if (obj.levels && typeof obj.levels === "object" && !Array.isArray(obj.levels)) {
    for (const [id, entry] of Object.entries(obj.levels)) {
      if (UNSAFE_KEYS.has(id) || !entry || typeof entry !== "object" || Array.isArray(entry)) {
        continue;
      }
      const migrated: LevelProgress = {
        bestScore: safeFiniteNonNeg(entry.bestScore),
        stars: safeFiniteNonNeg(entry.stars, 3),
        bestStreak: safeFiniteNonNeg(entry.bestStreak),
        plays: safeFiniteNonNeg(entry.plays),
        maxAlertLevel: safeFiniteNonNeg(entry.maxAlertLevel, 5),
        researchCompleted: Boolean(entry.researchCompleted),
      };
      if (entry.maxDamageCost !== undefined) {
        migrated.maxDamageCost = safeFiniteNonNeg(entry.maxDamageCost);
      }
      levels[id] = migrated;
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
    return text ? migrateSaveData(JSON.parse(text)) : createDefaultSave();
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

/** @deprecated Kept temporarily for Phase 2 UI cleanup; alert telemetry uses maxAlertLevel. */
export function totalMaxDamage(save: SaveDataV1): number {
  let sum = 0;
  for (const progress of Object.values(save.levels)) {
    sum += progress.maxDamageCost ?? 0;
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
  sandboxStats?: {
    alertLevel?: number;
    researchCompleted?: boolean;
    /** @deprecated Legacy optional field kept only for temporary caller compatibility */
    damageCost?: number;
  },
): SaveDataV1 {
  const prev = save.levels[levelId] ?? {
    bestScore: 0,
    stars: 0,
    bestStreak: 0,
    plays: 0,
    maxAlertLevel: 0,
    researchCompleted: false,
  };
  const mergedAccidents = Array.from(new Set([...save.discoveredAccidents, ...accidents]));
  const safeScore = safeFiniteNonNeg(score);
  const safeStars = safeFiniteNonNeg(stars, 3);
  const safeStreak = safeFiniteNonNeg(bestStreak);
  const safeAlert = safeFiniteNonNeg(sandboxStats?.alertLevel, 5);
  const nextEntry: LevelProgress = {
    bestScore: Math.max(prev.bestScore, safeScore),
    stars: Math.max(prev.stars, safeStars),
    bestStreak: Math.max(prev.bestStreak, safeStreak),
    plays: prev.plays + 1,
    maxAlertLevel: Math.max(prev.maxAlertLevel ?? 0, safeAlert),
    researchCompleted: Boolean(prev.researchCompleted || sandboxStats?.researchCompleted),
  };
  const nextDamage = Math.max(prev.maxDamageCost ?? 0, safeFiniteNonNeg(sandboxStats?.damageCost));
  if (nextDamage > 0 || prev.maxDamageCost !== undefined) {
    nextEntry.maxDamageCost = nextDamage;
  }
  return {
    ...save,
    lastLevelId: levelId,
    discoveredAccidents: mergedAccidents,
    levels: {
      ...save.levels,
      [levelId]: nextEntry,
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

function isValidSavePayload(raw: unknown): raw is Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  if (obj.version === 1) {
    return (
      obj.levels === undefined ||
      (typeof obj.levels === "object" && obj.levels !== null && !Array.isArray(obj.levels))
    );
  }
  return (
    typeof obj.levels === "object" &&
    obj.levels !== null &&
    !Array.isArray(obj.levels) &&
    (typeof obj.controlMode === "string" || typeof obj.lastLevelId === "string")
  );
}

export function importSaveCode(code: string): SaveDataV1 | null {
  try {
    const trimmed = code.trim();
    if (!trimmed) return null;
    const json = trimmed.startsWith("{")
      ? trimmed
      : (() => {
          const binary = atob(trimmed);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          return new TextDecoder().decode(bytes);
        })();
    const parsed: unknown = JSON.parse(json);
    if (!isValidSavePayload(parsed)) return null;
    return migrateSaveData(parsed);
  } catch {
    return null;
  }
}
