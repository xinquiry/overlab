import type { DisciplineDefinition } from "../../engine/types.ts";
import { CHEMISTRY_DISCIPLINE } from "./chemistry.ts";

export const DISCIPLINES: Record<string, DisciplineDefinition> = {
  chemistry: CHEMISTRY_DISCIPLINE,
};

export function getDiscipline(id: string): DisciplineDefinition | undefined {
  return DISCIPLINES[id];
}
