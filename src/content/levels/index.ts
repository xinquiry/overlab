import type { LevelDefinition } from "../../engine/types.ts";
import { LEVEL_ORGANIC_01 } from "./organic-01.ts";

export const LEVELS: LevelDefinition[] = [LEVEL_ORGANIC_01];

export function getLevel(id: string): LevelDefinition | undefined {
  return LEVELS.find((l) => l.id === id);
}
