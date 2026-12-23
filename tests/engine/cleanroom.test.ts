import { expect, it } from "vite-plus/test";
import { getLevel } from "../../src/content/levels/index.ts";
import { getDiscipline } from "../../src/content/disciplines/index.ts";
import {
  commandGoToStation,
  commandWalkToFloor,
  createWorld,
  emptyInput,
  interactAtStation,
  startWorld,
  stepWorld,
} from "../../src/engine/simulation.ts";
import type { ControlMode, PlayerId, PlayerInputFrame } from "../../src/engine/types.ts";

function cleanroom(controlMode: ControlMode = "solo") {
  const level = getLevel("bio-3-2")!;
  const discipline = getDiscipline(level.disciplineId)!;
  const world = createWorld(level, discipline, { controlMode });
  startWorld(world, []);
  const player = world.players[0]!;
  function advance(frames: number, p1: Partial<PlayerInputFrame> = {}) {
    const inputs = { p1: { ...emptyInput(), ...p1 } };
    for (let i = 0; i < frames; i++) stepWorld(world, level, discipline, inputs, 1 / 30);
  }
  function go(id: string, playerId: PlayerId = "p1") {
    commandGoToStation(world, level, discipline, playerId, id, []);
  }
  return { world, player, advance, go, level, discipline };
}

it("pauses an automatic crossing for 0.8 seconds before continuing to collect the leaf", () => {
  const { player, advance, go } = cleanroom();
  go("leaf");
  for (let frame = 0; frame < 90 && player.x < 0; frame++) advance(1);
  expect(player.x).toBe(0);
  const y = player.y;
  advance(24);
  expect([player.x, player.y]).toEqual([0, y]);
  advance(1);
  expect(player.x).toBeGreaterThan(0);
  advance(90);
  expect(player.hand).toBe("leaf");
});

it("spills dew at the start of a dash and lets a teammate follow the cleanup route", () => {
  const { world, player, advance, go } = cleanroom("coop-local");
  go("drop");
  go("extinguisher", "p2");
  advance(60);
  expect(player.hand).toBe("drop");
  const { x, y } = player;
  advance(1, { dashPressed: true, moveY: 1 });
  expect(player.hand).toBe("");
  expect(world.spills).toMatchObject([{ x, y }]);
  expect(world.hazardsTriggered).toBe(1);
  go("drop", "p2");
  advance(120);
  expect(world.spills).toHaveLength(0);
  expect(world.hazardsCleared).toBe(1);
});

it("keeps sliding briefly after releasing movement on wet floor", () => {
  const { player, advance, go } = cleanroom();
  go("drop");
  advance(60);
  advance(1, { dashPressed: true, moveY: -1 });
  advance(6);
  advance(4, { moveX: -1 });
  const release = player.x;
  advance(2);
  expect(player.x).toBeLessThan(release - 0.05);
  advance(30);
  const resting = player.x;
  advance(3);
  expect(player.x).toBe(resting);
});

it("blocks a direct station interaction while a researcher is in the shower", () => {
  const { world, player, advance, go, level, discipline } = cleanroom();
  go("leaf");
  advance(120);
  go("scanner");
  for (let frame = 0; frame < 90 && player.x > 0; frame++) advance(1);
  expect(player.shower).toBeGreaterThan(0);
  interactAtStation(world, level, discipline, player, "scanner", []);
  expect(player.hand).toBe("leaf");
  expect(world.stations.scanner!.left).toBe(0);
});

it("queues a click on the nearby scanner until the shower has finished", () => {
  const { world, player, advance, go } = cleanroom();
  go("leaf");
  advance(120);
  expect(player.hand).toBe("leaf");
  go("scanner");
  for (let frame = 0; frame < 90 && player.x > 0; frame++) advance(1);
  expect(player.x).toBe(0);
  expect(player.nearestStation).toBe("scanner");
  go("scanner");
  advance(24);
  expect(player.hand).toBe("leaf");
  advance(15);
  expect(player.hand).toBe("");
  expect(world.stations.scanner!.left).toBeGreaterThan(0);
});

it("prevents a manual handoff on the same frame as crossing the gate", () => {
  const { world, player, advance, go, level } = cleanroom();
  go("leaf");
  advance(120);
  commandWalkToFloor(world, level, "p1", { x: 0.1, y: 0 });
  advance(60);
  advance(1, { moveX: -1, interactPressed: true });
  expect(player.x).toBe(0);
  expect(player.hand).toBe("leaf");
  advance(24);
  advance(1, { moveX: -1, interactPressed: true });
  expect(world.stations.scanner!.left).toBeGreaterThan(0);
});
