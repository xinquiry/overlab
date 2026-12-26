import type { LevelDefinition } from "../../engine/types.ts";
import { LEVEL_BIO_03 } from "./bio-03.ts";
import { LEVEL_INORGANIC_02 } from "./inorganic-02.ts";
import { LEVEL_ORGANIC_01 } from "./organic-01.ts";
import { LEVEL_ROBOT_04 } from "./robot-04.ts";

export const LEVELS: LevelDefinition[] = [
  LEVEL_ORGANIC_01,
  LEVEL_INORGANIC_02,
  LEVEL_BIO_03,
  LEVEL_ROBOT_04,
];

export function getLevel(id: string): LevelDefinition | undefined {
  return LEVELS.find((l) => l.id === id);
}
