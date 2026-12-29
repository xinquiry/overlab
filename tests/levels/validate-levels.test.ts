import { describe, expect, it } from "vite-plus/test";
import { getDiscipline } from "../../src/content/disciplines/index.ts";
import { LEVELS } from "../../src/content/levels/index.ts";
import {
  commandGoToStation,
  computeStars,
  createWorld,
  finishSession,
  startWorld,
  stepWorld,
} from "../../src/engine/simulation.ts";
import type { SimEvent } from "../../src/engine/types.ts";
import { validateLevel } from "../../src/engine/validation.ts";

describe("content & level integrity checks", () => {
  for (const level of LEVELS) {
    it(`level "${level.id}" passes all structural, multi-room, crafting, and reachability invariants`, () => {
      const discipline = getDiscipline(level.disciplineId)!;
      const issues = validateLevel(level, discipline);
      const errors = issues.filter((i) => i.severity === "error");
      expect(errors, JSON.stringify(errors, null, 2)).toEqual([]);
      expect(level.experiments).toHaveLength(5);
      expect(level.lab?.architecture).toBeTruthy();
      expect(level.lab?.rooms?.length).toBeGreaterThanOrEqual(2);
      expect(level.lab?.portals?.length).toBeGreaterThanOrEqual(1);
      expect(level.lab?.partitions?.length).toBeGreaterThanOrEqual(2);
      expect(level.lab?.benches?.length).toBeGreaterThanOrEqual(5);

      // Every station must have a 3D coordinate and zero legacy RMB assetValue/damageCost fields
      const positions = level.lab!.positions;
      expect(Object.keys(positions).sort()).toEqual(level.stations.map((s) => s.id).sort());
      for (const st of level.stations) {
        expect(st.assetValue).toBeUndefined();
      }
      for (const hz of discipline.hazards) {
        expect(hz.damageCost).toBeUndefined();
      }
    });

    it(`level "${level.id}" completes all 5 curated sandbox experiments cleanly via headless guidance bot`, () => {
      const discipline = getDiscipline(level.disciplineId)!;
      const world = createWorld(level, discipline, { controlMode: "solo" });
      const bootEvents: SimEvent[] = [];
      startWorld(world, bootEvents);

      const dt = 1 / 30;
      const maxSteps = Math.ceil(180 / dt);
      let thinkCooldown = 0;

      for (let step = 0; step < maxSteps && !world.researchCompleted; step++) {
        const p1 = world.players[0]!;
        thinkCooldown -= dt;
        if (thinkCooldown <= 0 && p1.route.length === 0 && world.guidance.targetStationId) {
          const targetId = world.guidance.targetStationId;
          const targetStation = world.stations[targetId];
          if (!(targetStation?.kind === "processor" && targetStation.left > 0)) {
            commandGoToStation(world, level, discipline, "p1", targetId, []);
          }
          thinkCooldown = 0.2;
        }
        stepWorld(world, level, discipline, {}, dt);
      }

      expect(world.researchCompleted).toBe(true);
      expect(world.completed).toBeGreaterThanOrEqual(5);
      expect(world.alertPoints).toBe(0);
      expect(world.damageCost).toBe(0);
      expect(world.mode).toBe("running"); // Sandbox stays open for continued exploration/chaos!
      expect(computeStars(world.score, level.goals)).toBeGreaterThanOrEqual(1);

      const endEvents: SimEvent[] = [];
      finishSession(world, level, endEvents);
      expect(world.mode).toBe("ended");
      expect(endEvents.some((e) => e.type === "roundEnd")).toBe(true);
    });
  }
});
