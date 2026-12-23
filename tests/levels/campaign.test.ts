import { validateLevel } from "../../src/engine/validation.ts";
import { expect, it } from "vite-plus/test";
import { LEVELS } from "../../src/content/levels/index.ts";
import { getDiscipline } from "../../src/content/disciplines/index.ts";
import { OVERWORLD_NODES } from "../../src/content/overworld.ts";
import {
  commandGoToStation,
  createWorld,
  stepWorld,
  startWorld,
  toggleFocusOrder,
} from "../../src/engine/simulation.ts";

it("allows progression by collecting one star per mission", () => {
  for (const [i, level] of LEVELS.entries()) {
    const island = OVERWORLD_NODES.find((node) => node.levelId === level.id);
    expect(island?.requiredStars, level.id).toBeLessThanOrEqual(i);
  }
});

for (const level of LEVELS) {
  for (const initial of level.initialOrders) {
    it(`${level.code} can deliver a focused ${initial.product} first using the controls`, () => {
      const discipline = getDiscipline(level.disciplineId)!;
      const world = createWorld(level, discipline);
      startWorld(world, []);
      const order = world.orders.find((o) => o.product === initial.product)!;
      toggleFocusOrder(world, order.id, []);
      const p = world.players[0]!;
      for (let frame = 1; frame < initial.life * 30 && world.completed === 0; frame++) {
        stepWorld(world, level, discipline, {}, 1 / 30);
        const target = world.guidance.targetStationId;
        if (frame % 9 === 0 && !p.route.length && target && !world.stations[target]?.left) {
          commandGoToStation(world, level, discipline, p.id, target, []);
        }
      }
      expect(world.completed, world.guidance.text).toBe(1);
      expect(world.score).toBe(discipline.recipes[order.product]!.value);
      expect(world.orders).not.toContain(order);
      expect(world.hazardsTriggered).toBe(0);
    });
  }
}

it("rejects a conveyor with no pickup point before starting a mission", () => {
  const level = LEVELS.find((l) => l.id === "phys-2-2")!;
  const incomplete = { ...level, stations: level.stations.filter((s) => s.kind !== "receiver") };
  expect(validateLevel(incomplete, getDiscipline(level.disciplineId))).toContainEqual(
    expect.objectContaining({ code: "INVALID_RAIL", severity: "error" }),
  );
});
