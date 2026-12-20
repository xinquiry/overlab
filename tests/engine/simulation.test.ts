import { describe, expect, it } from "vite-plus/test";
import { CHEMISTRY_DISCIPLINE } from "../../src/content/disciplines/chemistry.ts";
import { LEVEL_CHEM_1_1 } from "../../src/content/levels/chem-1-1.ts";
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
  it("crafts clear water via filter and delivers for points & streak", () => {
    const world = createWorld(LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    interactAtStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p1, "mud", events);
    expect(p1.hand).toBe("mud");

    interactAtStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p1, "filter", events);
    expect(p1.hand).toBe("");
    expect(world.stations.filter?.left).toBeGreaterThan(0);

    // Advance until filter finishes automatically
    for (let i = 0; i < 300; i++) {
      stepWorld(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, {}, 1 / 60);
    }
    expect(world.stations.filter?.ready).toBe(true);

    interactAtStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p1, "filter", events);
    expect(p1.hand).toBe("clear");

    interactAtStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p1, "deliver", events);
    expect(p1.hand).toBe("");
    expect(world.completed).toBe(1);
    expect(world.streak).toBe(1);
    expect(world.score).toBe(60);
  });

  it("supports local 2P co-op feeding mixer simultaneously and QTE mash boost", () => {
    const world = createWorld(LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, { controlMode: "coop-local" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    expect(world.players).toHaveLength(2);
    const [p1, p2] = world.players;
    expect(p1).toBeDefined();
    expect(p2).toBeDefined();

    // P1 brings purple, P2 brings lemon
    interactAtStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p1!, "purple", events);
    interactAtStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p2!, "lemon", events);
    interactAtStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p1!, "mixer", events);
    expect(world.stations.mixer?.input).toEqual(["purple"]);
    expect(world.stations.mixer?.left).toBe(0);

    interactAtStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p2!, "mixer", events);
    expect(world.stations.mixer?.left).toBeGreaterThan(0);

    // Position P2 at mixer dock and mash 3 times for instant boost
    p2!.x = 3.8;
    p2!.y = 0;
    p2!.nearestStation = "mixer";
    assistStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p2!, "mixer", events);
    assistStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p2!, "mixer", events);
    assistStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p2!, "mixer", events);

    expect(world.stations.mixer?.ready).toBe(true);
    expect(world.boosts).toBe(1);
  });

  it("supports hold-to-heat QTE on stove and solo-dual switching", () => {
    const world = createWorld(LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, { controlMode: "solo-dual" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    expect(world.activePlayerId).toBe("p1");
    switchActivePlayer(world, events);
    expect(world.activePlayerId).toBe("p2");

    const p2 = world.players[1]!;
    p2.hand = "clear";
    p2.x = 0;
    p2.y = 1.16;
    p2.nearestStation = "stove";
    interactAtStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p2, "stove", events);
    expect(world.stations.stove?.left).toBeGreaterThan(0);

    expect(beginHoldSkill(world, CHEMISTRY_DISCIPLINE, p2, "stove", events)).toBe(true);
    // Hold into green zone (~0.44..0.84 of 1.95s -> ~1.15s)
    for (let i = 0; i < 70; i++) {
      stepWorld(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, {}, 1 / 60);
    }
    releaseHoldSkill(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p2, events);

    expect(world.stations.stove?.ready).toBe(true);
    expect(world.stations.stove?.out).toBe("salt");
  });

  it("clears holdingHeatStation when switching players mid-hold and handles same-frame press+release", () => {
    const world = createWorld(LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, { controlMode: "solo-dual" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    p1.x = 0;
    p1.y = 1.16;
    p1.nearestStation = "stove";
    p1.hand = "clear";
    interactAtStation(world, LEVEL_CHEM_1_1, CHEMISTRY_DISCIPLINE, p1, "stove", events);

    // Same-frame press + release should not leave holdingHeatStation stuck
    stepWorld(
      world,
      LEVEL_CHEM_1_1,
      CHEMISTRY_DISCIPLINE,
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
    expect(beginHoldSkill(world, CHEMISTRY_DISCIPLINE, p1, "stove", events)).toBe(true);
    expect(p1.holdingHeatStation).toBe("stove");
    switchActivePlayer(world, events);
    expect(p1.holdingHeatStation).toBeNull();
    expect(world.stations.stove?.heat).toBe(0);
  });
});
