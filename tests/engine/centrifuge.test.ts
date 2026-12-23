import { expect, it } from "vite-plus/test";
import { getLevel } from "../../src/content/levels/index.ts";
import { getDiscipline } from "../../src/content/disciplines/index.ts";
import {
  createWorld,
  interactAtStation,
  startWorld,
  stepWorld,
} from "../../src/engine/simulation.ts";
import type { ControlMode } from "../../src/engine/types.ts";

function round(controlMode: ControlMode = "solo") {
  const level = getLevel("phys-2-3")!;
  expect(level).toBeDefined();
  const discipline = getDiscipline(level.disciplineId)!;
  const world = createWorld(level, discipline, { controlMode });
  startWorld(world, []);
  const [one, two] = world.players;
  function use(station: string, player = one!) {
    const docks = level.stations.find((s) => s.id === station)!.docks;
    const [x, y] = (player === two ? docks[1] : undefined) ?? docks[0]!;
    Object.assign(player, { x, y });
    interactAtStation(world, level, discipline, player, station, []);
  }
  function advance(seconds: number) {
    for (let i = 0; i < seconds * 30; i++) stepWorld(world, level, discipline, {}, 1 / 30);
  }
  return { level, world, one: one!, two: two!, use, advance };
}

it("lets a solo researcher fetch the matching tube without a timeout", () => {
  const { level, world, use, advance, one } = round();
  expect(level.requiredStars).toBe(5);
  use("sample");
  use("centrifuge");
  advance(10);
  expect(world.guidance.targetStationId).toBe("balance");
  use("balance");
  use("centrifuge");
  advance(6);
  use("centrifuge");
  expect(one.hand).toBe("fraction");
  use("deliver");
  expect(world.completed).toBe(1);
  expect(world.hazardsTriggered).toBe(0);
});

it("throws nearby researchers apart on a one-tube start, then accepts a balanced retry", () => {
  const { world, use, advance, one, two } = round("coop-local");
  use("centrifuge");
  expect(world.hazardsTriggered).toBe(0);
  const leftDock = one.x;
  use("sample", two);
  use("centrifuge", two);
  const rightDock = two.x;
  use("centrifuge");
  expect(world.hazardsTriggered).toBe(1);
  expect(one.stun).toBeGreaterThan(0);
  expect(two.stun).toBeGreaterThan(0);
  expect(one.x).toBeLessThan(leftDock);
  expect(two.x).toBeGreaterThan(rightDock);
  advance(2);
  use("balance", two);
  use("centrifuge", two);
  use("sample");
  use("centrifuge");
  advance(6);
  use("centrifuge", two);
  expect(two.hand).toBe("fraction");
  use("spectrometer", two);
  advance(7);
  use("spectrometer", two);
  expect(two.hand).toBe("spectrum");
  use("deliver", two);
  expect(world.completed).toBe(1);
  expect(world.hazardsTriggered).toBe(1);
});
