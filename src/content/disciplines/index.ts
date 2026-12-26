import type { DisciplineDefinition } from "../../engine/types.ts";
import { ORGANIC_DISCIPLINE } from "./organic.ts";

export const DISCIPLINES: Record<string, DisciplineDefinition> = {
  organic: ORGANIC_DISCIPLINE,
};

export function getDiscipline(id: string): DisciplineDefinition | undefined {
  return DISCIPLINES[id];
}
