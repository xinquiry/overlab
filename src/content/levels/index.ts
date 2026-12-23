import type { LevelDefinition } from "../../engine/types.ts";
import { LEVEL_CHEM_1_1 } from "./chem-1-1.ts";
import { LEVEL_CHEM_1_2 } from "./chem-1-2.ts";
import { LEVEL_CHEM_1_3 } from "./chem-1-3.ts";
import { PHYS_2_1 } from "./phys-2-1.ts";
import { PHYS_2_2 } from "./phys-2-2.ts";
import { PHYS_2_3 } from "./phys-2-3.ts";
import { BIO_3_1 } from "./bio-3-1.ts";
import { BIO_3_2 } from "./bio-3-2.ts";

export const LEVELS: LevelDefinition[] = [
  LEVEL_CHEM_1_1,
  LEVEL_CHEM_1_2,
  LEVEL_CHEM_1_3,
  PHYS_2_1,
  PHYS_2_2,
  PHYS_2_3,
  BIO_3_1,
  BIO_3_2,
];

export function getLevel(id: string): LevelDefinition | undefined {
  return LEVELS.find((l) => l.id === id);
}
