import type { DisciplineDefinition } from "../../engine/types.ts";
import { CHEMISTRY_DISCIPLINE } from "./chemistry.ts";
import { PHYSICS } from "./physics.ts";
import { BIOLOGY } from "./biology.ts";

export const DISCIPLINES: Record<string, DisciplineDefinition> = {
  chemistry: CHEMISTRY_DISCIPLINE,
  physics: PHYSICS,
  biology: BIOLOGY,
};

export function getDiscipline(id: string): DisciplineDefinition | undefined {
  return DISCIPLINES[id];
}
