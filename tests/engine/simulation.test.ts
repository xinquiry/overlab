import { describe, expect, it } from "vite-plus/test";
import { ORGANIC_DISCIPLINE } from "../../src/content/disciplines/organic.ts";
import { LEVEL_ORGANIC_01 } from "../../src/content/levels/organic-01.ts";
import {
  assistStation,
  beginHoldSkill,
  createWorld,
  interactAtStation,
  releaseHoldSkill,
  startWorld,
  stepWorld,
  switchActivePlayer,
} from "../../src/engine/simulation.ts";
import type { SimEvent } from "../../src/engine/types.ts";

describe("simulation engine core loop", () => {
  it("crafts extract via separatory funnel and delivers for points & streak", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "crude", events);
    expect(p1.hand).toBe("crude");

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    expect(p1.hand).toBe("");
    expect(world.stations.extractor?.left).toBeGreaterThan(0);

    for (let i = 0; i < 300; i++) {
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60);
    }
    expect(world.stations.extractor?.ready).toBe(true);

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    expect(p1.hand).toBe("extract");

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "deliver", events);
    expect(p1.hand).toBe("");
    expect(world.completed).toBe(1);
    expect(world.streak).toBe(1);
    expect(world.score).toBe(75);
  });

  it("supports local 2P co-op feeding stirrer simultaneously and QTE mash boost", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "coop-local" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    expect(world.players).toHaveLength(2);
    const [p1, p2] = world.players;
    expect(p1).toBeDefined();
    expect(p2).toBeDefined();

    // P1 brings crude, P2 brings amber into stirrer
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1!, "crude", events);
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2!, "amber", events);
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1!, "stirrer", events);
    expect(world.stations.stirrer?.input).toEqual(["crude"]);
    expect(world.stations.stirrer?.left).toBe(0);

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2!, "stirrer", events);
    expect(world.stations.stirrer?.left).toBeGreaterThan(0);

    // Position P2 at stirrer dock and mash 3 times for instant vortex boost
    p2!.x = 3.75;
    p2!.y = -0.15;
    p2!.nearestStation = "stirrer";
    assistStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2!, "stirrer", events);
    assistStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2!, "stirrer", events);
    assistStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2!, "stirrer", events);

    expect(world.stations.stirrer?.ready).toBe(true);
    expect(world.stations.stirrer?.out).toBe("ester");
    expect(world.boosts).toBe(1);
  });

  it("supports hold-to-charge QTE on rotavap and solo-dual switching", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo-dual" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    expect(world.activePlayerId).toBe("p1");
    switchActivePlayer(world, events);
    expect(world.activePlayerId).toBe("p2");

    const p2 = world.players[1]!;
    p2.hand = "extract";
    p2.x = -2.0;
    p2.y = 0.8;
    p2.nearestStation = "rotavap";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2, "rotavap", events);
    expect(world.stations.rotavap?.left).toBeGreaterThan(0);

    expect(beginHoldSkill(world, ORGANIC_DISCIPLINE, p2, "rotavap", events)).toBe(true);
    // Hold into green zone (0.44..0.82 of 1.85s -> ~1.1s)
    for (let i = 0; i < 66; i++) {
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60);
    }
    releaseHoldSkill(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2, events);

    expect(world.stations.rotavap?.ready).toBe(true);
    expect(world.stations.rotavap?.out).toBe("crystal");
  });

  it("clears holdingHeatStation when switching players mid-hold and handles same-frame press+release", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo-dual" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    p1.x = -2.0;
    p1.y = 0.8;
    p1.nearestStation = "rotavap";
    p1.hand = "extract";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", events);

    // Same-frame press + release should not leave holdingHeatStation stuck
    stepWorld(
      world,
      LEVEL_ORGANIC_01,
      ORGANIC_DISCIPLINE,
      {
        p1: {
          moveX: 0,
          moveY: 0,
          interactPressed: true,
          interactHeld: false,
          interactReleased: true,
          dashPressed: false,
        },
      },
      1 / 60,
    );
    expect(p1.holdingHeatStation).toBeNull();

    // Begin hold then switch player mid-hold -> must clear previous player's hold
    expect(beginHoldSkill(world, ORGANIC_DISCIPLINE, p1, "rotavap", events)).toBe(true);
    expect(p1.holdingHeatStation).toBe("rotavap");
    switchActivePlayer(world, events);
    expect(p1.holdingHeatStation).toBeNull();
    expect(world.stations.rotavap?.heat).toBe(0);
  });
});
