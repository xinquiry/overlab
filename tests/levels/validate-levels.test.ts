import { describe, expect, it } from "vite-plus/test";
import { getDiscipline } from "../../src/content/disciplines/index.ts";
import { LEVELS } from "../../src/content/levels/index.ts";
import {
  commandGoToStation,
  computeStars,
  createWorld,
  startWorld,
  stepWorld,
} from "../../src/engine/simulation.ts";
import { validateLevel } from "../../src/engine/validation.ts";
import type { SimEvent } from "../../src/engine/types.ts";

describe("content & level integrity checks", () => {
  for (const level of LEVELS) {
    it(`level "${level.id}" passes all structural, crafting, and reachability invariants`, () => {
      const discipline = getDiscipline(level.disciplineId);
      const issues = validateLevel(level, discipline);
      const errors = issues.filter((i) => i.severity === "error");
      expect(errors, JSON.stringify(errors, null, 2)).toEqual([]);
    });

    it(`level "${level.id}" is completable by a headless guidance bot`, () => {
      const discipline = getDiscipline(level.disciplineId)!;
      const world = createWorld(level, discipline, { controlMode: "solo" });
      const bootEvents: SimEvent[] = [];
      startWorld(world, bootEvents);

      // Run a full simulated round at 30 Hz where the bot simply follows world.guidance
      const dt = 1 / 30;
      const maxSteps = Math.ceil((level.duration + 2) / dt);
      let thinkCooldown = 0;

      for (let step = 0; step < maxSteps && world.mode === "running"; step++) {
        const p1 = world.players[0]!;
        thinkCooldown -= dt;
        if (thinkCooldown <= 0 && p1.route.length === 0 && world.guidance.targetStationId) {
          const targetId = world.guidance.targetStationId;
          const targetStation = world.stations[targetId];
          // Wait passively if the guided machine is still processing and we don't need to pick up yet
          if (!(targetStation?.kind === "processor" && targetStation.left > 0)) {
            const cmdEvents: SimEvent[] = [];
            commandGoToStation(world, level, discipline, "p1", targetId, cmdEvents);
          }
          thinkCooldown = 0.25;
        }
        stepWorld(world, level, discipline, {}, dt);
      }

      expect(world.mode).toBe("ended");
      expect(world.completed).toBeGreaterThanOrEqual(4);
      expect(computeStars(world.score, level.goals)).toBeGreaterThanOrEqual(1);
    });
  }
});
