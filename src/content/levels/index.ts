import type { LevelDefinition } from "../../engine/types.ts";
import { LEVEL_CHEM_1_1 } from "./chem-1-1.ts";
import { LEVEL_CHEM_1_2 } from "./chem-1-2.ts";

export const LEVELS: LevelDefinition[] = [LEVEL_CHEM_1_1, LEVEL_CHEM_1_2];

export function getLevel(id: string): LevelDefinition | undefined {
  return LEVELS.find((l) => l.id === id);
}
