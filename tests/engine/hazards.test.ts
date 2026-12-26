import { describe, expect, it } from "vite-plus/test";
import { ORGANIC_DISCIPLINE } from "../../src/content/disciplines/organic.ts";
import { LEVEL_ORGANIC_01 } from "../../src/content/levels/organic-01.ts";
import {
  EXTINGUISHER_ITEM_ID,
  beginHoldSkill,
  createWorld,
  interactAtStation,
  startWorld,
  stepWorld,
  throwHeldItem,
} from "../../src/engine/simulation.ts";
import type { SimEvent } from "../../src/engine/types.ts";

describe("Stage 01 scientific hazards, spill protocol, and firefighting safety", () => {
  it("ignites flammable amber alcohol in rotavap, enforces CO2 for fire only, and cleans spills empty-handed", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    world.score = 100;
    p1.x = -2.0;
    p1.y = 0.8;
    p1.hand = "amber";

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", events);

    expect(world.hazardsTriggered).toBe(1);
    expect(world.stations.rotavap?.onFire).toBe(true);
    expect(world.spills).toHaveLength(1);
    expect(world.spills[0]?.color).toBe(ORGANIC_DISCIPLINE.items.amber!.pourColor);
    expect(p1.stun).toBeGreaterThan(0);
    expect(world.score).toBe(75);
    expect(world.discoveredAccidents).toContain("organic-amber-ignition");

    // Wait out stun, pick up CO2 extinguisher, and extinguish the fire
    for (let i = 0; i < 90; i++) {
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60);
    }
    expect(p1.stun).toBe(0);

    const clearEvents: SimEvent[] = [];
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extinguisher", clearEvents);
    expect(p1.hand).toBe(EXTINGUISHER_ITEM_ID);

    // Reject stashing heavy CO2 extinguisher onto the glassware staging tray
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "tray", clearEvents);
    expect(p1.hand).toBe(EXTINGUISHER_ITEM_ID);
    expect(world.stations.tray?.stash).toBe("");

    // Extinguish the burning rotavap
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", clearEvents);
    expect(world.stations.rotavap?.onFire).toBe(false);
    expect(clearEvents.some((e) => e.type === "hazardCleared" && e.stationId === "rotavap")).toBe(
      true,
    );

    // Scientifically refuse spraying a floor solvent spill with a high-pressure CO2 extinguisher
    p1.x = world.spills[0]!.x;
    p1.y = world.spills[0]!.y;
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", clearEvents);
    expect(world.spills).toHaveLength(1);

    // Guidance tells player to return the extinguisher first
    stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60);
    expect(world.guidance.targetStationId).toBe("extinguisher");

    // Return extinguisher to cabinet, then blot the spill empty-handed with absorbent pads
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extinguisher", clearEvents);
    expect(p1.hand).toBe("");

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "", clearEvents);
    expect(world.spills).toHaveLength(0);
    expect(clearEvents.some((e) => e.type === "spillCleared" && e.playerId === "p1")).toBe(true);
  });

  it("matches foam eruption and floor spill colors to each incompatible reagent, while rejecting benign mismatches safely", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    // Benign mismatch: already-purified extract into extractor should NOT explode!
    p1.hand = "extract";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    expect(world.hazardsTriggered).toBe(0);
    expect(p1.hand).toBe("extract");

    // Benign mismatch: finished solid crystals into extractor should NOT explode!
    p1.hand = "crystal";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    expect(world.hazardsTriggered).toBe(0);
    expect(p1.hand).toBe("crystal");

    // Duplicate valid reagent: loading crude twice into stirrer should NOT trigger boilover!
    p1.hand = "crude";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "stirrer", events);
    expect(world.stations.stirrer?.input).toEqual(["crude"]);
    p1.hand = "crude";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "stirrer", events);
    expect(world.hazardsTriggered).toBe(0);
    expect(p1.hand).toBe("crude");

    // True incompatibility #1: violet catalyst into extractor -> violet catalytic decomposition foam
    p1.hand = "catalyst";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    const firstSpill = world.spills[0]!;
    expect(firstSpill.color).toBe(ORGANIC_DISCIPLINE.items.catalyst!.pourColor);
    expect(world.discoveredAccidents).toContain("organic-catalyst-runaway");

    p1.stun = 0;
    // True incompatibility #2: amber alcohol into extractor -> amber miscible foaming
    p1.hand = "amber";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    const secondSpill = world.spills[1]!;
    expect(secondSpill.color).toBe(ORGANIC_DISCIPLINE.items.amber!.pourColor);
    expect(secondSpill.color).not.toBe(firstSpill.color);
  });

  it("ignites burnout fire on both rotavap (crystal) and stirrer (ester) when left unattended on heat", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    p1.hand = "extract";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", events);
    p1.hand = "crude";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "stirrer", events);
    p1.hand = "amber";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "stirrer", events);

    const stepEvents: SimEvent[] = [];
    for (let i = 0; i < 20 * 60; i++) {
      stepEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60));
    }

    expect(world.stations.rotavap?.onFire).toBe(true);
    expect(world.stations.stirrer?.onFire).toBe(true);
    expect(world.discoveredAccidents).toContain("organic-crystal-burnout");
    expect(world.discoveredAccidents).toContain("organic-stirrer-burnout");
    expect(
      stepEvents.some(
        (e) => e.type === "hazardTriggered" && e.hazardId === "organic-stirrer-burnout",
      ),
    ).toBe(true);
  });

  it("causes realistic vacuum bumping on rotavap over-hold and dry glass shatter (no puddle) when solid crystals drop", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    p1.x = -2.0;
    p1.y = 0.8;
    p1.nearestStation = "rotavap";
    p1.hand = "extract";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", events);
    expect(beginHoldSkill(world, ORGANIC_DISCIPLINE, p1, "rotavap", events)).toBe(true);

    const holdEvents: SimEvent[] = [];
    for (let i = 0; i < 150; i++) {
      holdEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60));
    }
    expect(world.discoveredAccidents).toContain("organic-rotavap-bump");
    expect(world.stations.rotavap?.onFire).toBe(false);
    expect(world.spills).toHaveLength(1);
    expect(world.spills[0]?.color).toBe(ORGANIC_DISCIPLINE.items.extract!.pourColor);
    expect(p1.holdingHeatStation).toBeNull();
    expect(p1.stun).toBeGreaterThan(0);

    // Dropping solid recrystallized dish shatters glass without creating a liquid solvent puddle
    p1.stun = 0;
    p1.hand = "crystal";
    p1.x = 0;
    p1.y = 1.3;
    p1.face = 4;
    const spillsBefore = world.spills.length;
    expect(throwHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, events)).toBe(true);
    const shatterEvents: SimEvent[] = [];
    for (let i = 0; i < 30; i++) {
      shatterEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 30));
    }
    expect(shatterEvents.some((e) => e.type === "sound" && e.sfx === "shatter")).toBe(true);
    expect(world.spills).toHaveLength(spillsBefore);
  });
});
