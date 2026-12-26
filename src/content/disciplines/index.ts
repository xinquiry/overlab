import type { DisciplineDefinition } from "../../engine/types.ts";
import { BIO_DISCIPLINE } from "./bio.ts";
import { INORGANIC_DISCIPLINE } from "./inorganic.ts";
import { ORGANIC_DISCIPLINE } from "./organic.ts";
import { ROBOT_DISCIPLINE } from "./robot.ts";

export const DISCIPLINES: Record<string, DisciplineDefinition> = {
  organic: ORGANIC_DISCIPLINE,
  inorganic: INORGANIC_DISCIPLINE,
  bio: BIO_DISCIPLINE,
  robot: ROBOT_DISCIPLINE,
};

export function getDiscipline(id: string): DisciplineDefinition | undefined {
  return DISCIPLINES[id];
}
