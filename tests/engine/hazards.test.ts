import { describe, expect, it } from "vite-plus/test";
import { CHEMISTRY_DISCIPLINE } from "../../src/content/disciplines/chemistry.ts";
import { LEVEL_CHEM_1_2 } from "../../src/content/levels/chem-1-2.ts";
import {
  EXTINGUISHER_ITEM_ID,
  createWorld,
  interactAtStation,
  startWorld,
  stepWorld,
} from "../../src/engine/simulation.ts";
import type { SimEvent } from "../../src/engine/types.ts";

describe("laboratory hazards and safety recovery", () => {
  it("triggers explosion, fire, spill, stun, and accident discovery on wrong reagent input", () => {
    const world = createWorld(LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    world.score = 100;
    // Place player right at filter dock with incompatible reagent (lemon)
    p1.x = -3.75;
    p1.y = -0.15;
    p1.hand = "lemon";

    interactAtStation(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, p1, "filter", events);

    expect(world.hazardsTriggered).toBe(1);
    expect(world.stations.filter?.onFire).toBe(true);
    expect(world.spills.length).toBeGreaterThan(0);
    expect(p1.stun).toBeGreaterThan(0);
    expect(world.score).toBe(75);
    expect(world.discoveredAccidents).toContain("chem-wrong-mix-boom");
    expect(events.some((e) => e.type === "hazardTriggered" && e.kind === "explosion")).toBe(true);

    // Wait out stun, then pick up extinguisher and put out the fire
    for (let i = 0; i < 120; i++) {
      stepWorld(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, {}, 1 / 60);
    }
    expect(p1.stun).toBe(0);

    const clearEvents: SimEvent[] = [];
    interactAtStation(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, p1, "extinguisher", clearEvents);
    expect(p1.hand).toBe(EXTINGUISHER_ITEM_ID);

    interactAtStation(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, p1, "filter", clearEvents);
    expect(world.stations.filter?.onFire).toBe(false);
    expect(world.hazardsCleared).toBeGreaterThanOrEqual(1);
    expect(clearEvents.some((e) => e.type === "hazardCleared" && e.stationId === "filter")).toBe(
      true,
    );

    stepWorld(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, {}, 1 / 60);
    expect(world.guidance.targetStationId).toBe("filter");
    interactAtStation(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, p1, "filter", clearEvents);
    expect(world.spills).toHaveLength(0);
    stepWorld(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, {}, 1 / 60);
    expect(world.guidance.targetStationId).toBe("extinguisher");
    // Return extinguisher to rack
    interactAtStation(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, p1, "extinguisher", clearEvents);
    expect(p1.hand).toBe("");
  });

  it("catches fire if volatile salt crystals are left unattended past burnout threshold", () => {
    const world = createWorld(LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    p1.hand = "clear";
    interactAtStation(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, p1, "stove", events);
    expect(world.stations.stove?.left).toBeGreaterThan(0);

    // Advance past stove processing (6s) + burnoutSeconds (12s) = 20s total
    const stepEvents: SimEvent[] = [];
    for (let i = 0; i < 20 * 60; i++) {
      stepEvents.push(...stepWorld(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, {}, 1 / 60));
    }

    expect(world.stations.stove?.onFire).toBe(true);
    expect(world.discoveredAccidents).toContain("chem-dry-burnout");
    expect(
      stepEvents.some((e) => e.type === "hazardTriggered" && e.hazardId === "chem-dry-burnout"),
    ).toBe(true);
  });

  it("stuns and knocks back a player overheating stove from its top dock and guides hands-full players to drop first", () => {
    const world = createWorld(LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    // Stand at the top dock of 1-2 stove (furthest from docks[0])
    const stove = LEVEL_CHEM_1_2.stations.find((station) => station.id === "stove")!;
    [p1.x, p1.y] = stove.docks[1]!;
    p1.nearestStation = "stove";
    p1.hand = "lemon";

    interactAtStation(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, p1, "stove", events);
    expect(world.stations.stove?.onFire).toBe(true);
    expect(p1.stun).toBeGreaterThan(0);

    // If player is holding an item during a fire, guidance directs them to stash/drop before extinguisher
    p1.stun = 0;
    p1.hand = "mud";
    stepWorld(world, LEVEL_CHEM_1_2, CHEMISTRY_DISCIPLINE, {}, 1 / 60);
    expect(world.guidance.targetStationId).toBe("tray");
  });
});
