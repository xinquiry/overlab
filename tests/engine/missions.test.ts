import { expect, it } from "vite-plus/test";
import { getLevel } from "../../src/content/levels/index.ts";
import { getDiscipline } from "../../src/content/disciplines/index.ts";
import {
  createWorld,
  interactAtStation,
  startWorld,
  stepWorld,
} from "../../src/engine/simulation.ts";

function round(id: string) {
  const level = getLevel(id)!;
  const discipline = getDiscipline(level.disciplineId)!;
  const world = createWorld(level, discipline, { controlMode: "coop-local" });
  startWorld(world, []);
  const [one, two] = world.players;
  function use(station: string, player = one!) {
    const [x, y] = level.stations.find((s) => s.id === station)!.docks[0]!;
    Object.assign(player, { x, y });
    interactAtStation(world, level, discipline, player, station, []);
  }
  function advance(seconds: number) {
    for (let i = 0; i < seconds * 30; i++) stepWorld(world, level, discipline, {}, 1 / 30);
  }
  return { world, one: one!, two: two!, use, advance };
}

it("faces the right island when handing a sample to the tray from below", () => {
  const { one, use } = round("chem-1-2");
  use("purple");
  use("tray");
  expect(one.face).toBe(4);
});

it("requires water before acid and lets a teammate receive the buffer through the hatch", () => {
  const { use, world, two, advance } = round("chem-1-3");
  use("acid");
  use("diluter");
  expect(world.hazardsTriggered).toBe(1);
  expect(world.spills).toHaveLength(1);
  advance(2);
  use("water");
  use("diluter");
  use("acid");
  use("diluter");
  advance(6);
  use("diluter");
  use("hatch");
  use("hatch", two);
  expect(two.hand).toBe("buffer");
  use("deliver", two);
  expect(world.completed).toBe(1);
});

it("trips the third simultaneous load and resumes the same jobs after a reset", () => {
  const { world, use, advance } = round("phys-2-1");
  use("cell");
  use("charger");
  use("wire");
  use("magnet");
  use("lens");
  use("optics");
  const left = world.stations.charger!.left;
  expect(left).toBeGreaterThan(0);
  advance(2);
  expect(world.stations.charger!.left).toBe(left);
  expect(world.guidance.targetStationId).toBe("breaker");
  use("breaker");
  advance(9);
  expect(world.stations.charger!.ready).toBe(true);
  expect(world.stations.magnet!.ready).toBe(true);
  expect(world.stations.optics!.ready).toBe(false);
  advance(8);
  expect(world.stations.optics!.ready).toBe(true);
});

it("moves a board one way, allows pickup only at the exit and recycles a missed board", () => {
  const { world, use, one, two, advance } = round("phys-2-2");
  use("board");
  use("rail");
  use("receiver", two);
  expect(two.hand).toBe("");
  advance(4);
  use("rail");
  expect(one.hand).toBe("");
  use("receiver", two);
  expect(two.hand).toBe("module");
  use("board");
  use("rail");
  advance(13);
  use("receiver");
  expect(one.hand).toBe("");
  expect(world.hazardsTriggered).toBe(1);
});

it("pauses the sample lifetime in the fridge and preserves the remaining time across handoffs", () => {
  const { world, use, one, two, advance } = round("bio-3-1");
  use("bud");
  use("nursery");
  advance(7);
  use("nursery");
  expect(one.hand).toBe("bloom");
  advance(6);
  use("fridge");
  advance(15);
  use("fridge", two);
  expect(two.hand).toBe("bloom");
  advance(5);
  expect(two.hand).toBe("");
  expect(world.hazardsTriggered).toBe(1);
});

it("keeps the newest job in the queue even when it is the first station on the map", () => {
  const { world, use, advance } = round("phys-2-1");
  use("lens");
  use("optics");
  use("wire");
  use("magnet");
  use("cell");
  use("charger");
  use("breaker");
  advance(9);
  expect(world.stations.optics!.ready).toBe(true);
  expect(world.stations.charger!.ready).toBe(false);
});
