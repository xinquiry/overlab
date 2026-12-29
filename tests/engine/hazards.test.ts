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

describe("Stage 01 scientific hazards, GTA-style destruction, and CO2 sandbox mischief", () => {
  it("ignites flammable amber alcohol in rotavap, logs alert severity, allows free CO2 spray, and cleans spills empty-handed", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    world.score = 100;
    p1.x = -1.85;
    p1.y = -1.32;
    p1.hand = "amber";

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", events);

    expect(world.hazardsTriggered).toBe(1);
    expect(world.stations.rotavap?.onFire).toBe(true);
    expect(world.stations.rotavap?.charred).toBe(true);
    expect(world.spills).toHaveLength(1);
    expect(world.spills[0]?.color).toBe(ORGANIC_DISCIPLINE.items.amber!.pourColor);
    expect(p1.stun).toBeGreaterThan(0);
    expect(world.damageCost).toBe(0);
    expect(world.alertPoints).toBeGreaterThanOrEqual(45);
    expect(world.alertLevel).toBeGreaterThanOrEqual(2);
    expect(world.integrity).toBeLessThan(100);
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

    // Sandbox mischief: pressing Space with CO2 extinguisher when there is no fire sprays frost mist & raises alert severity!
    const pointsBeforeSpray = world.alertPoints;
    p1.x = world.spills[0]!.x;
    p1.y = world.spills[0]!.y;
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "", clearEvents);
    expect(world.spills).toHaveLength(1); // CO2 still does NOT clean chemical spills!
    expect(world.sprayedCount).toBe(1);
    expect(world.alertPoints).toBeGreaterThan(pointsBeforeSpray);
    expect(clearEvents.some((e) => e.type === "extinguisherSpray")).toBe(true);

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

  it("ignites burnout fire and escalates passive damage while left burning", () => {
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
    for (let i = 0; i < 24 * 60; i++) {
      stepEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60));
    }

    expect(world.stations.rotavap?.onFire).toBe(true);
    expect(world.stations.stirrer?.onFire).toBe(true);
    expect(world.firesActive).toBe(2);
    expect(world.alertPoints).toBeGreaterThanOrEqual(90);
    expect(world.alertLevel).toBeGreaterThanOrEqual(3);
    expect(world.discoveredAccidents).toContain("organic-crystal-burnout");
    expect(world.discoveredAccidents).toContain("organic-stirrer-burnout");
  });

  it("causes realistic vacuum bumping on rotavap over-hold and dry glass shatter with damage cost", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    p1.x = -1.85;
    p1.y = -1.32;
    p1.nearestStation = "rotavap";
    p1.hand = "extract";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", events);
    expect(beginHoldSkill(world, ORGANIC_DISCIPLINE, p1, "rotavap", events)).toBe(true);

    for (let i = 0; i < 150; i++) {
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60);
    }
    expect(world.discoveredAccidents).toContain("organic-rotavap-bump");
    expect(world.stations.rotavap?.onFire).toBe(false);
    expect(world.spills).toHaveLength(1);
    expect(world.spills[0]?.color).toBe(ORGANIC_DISCIPLINE.items.extract!.pourColor);
    expect(p1.holdingHeatStation).toBeNull();
    expect(p1.stun).toBeGreaterThan(0);

    // Dropping solid recrystallized dish shatters glass, logs alert severity, without creating a liquid puddle
    p1.stun = 0;
    p1.hand = "crystal";
    p1.x = 0.2;
    p1.y = 1.4;
    p1.face = 4;
    const spillsBefore = world.spills.length;
    const pointsBefore = world.alertPoints;
    expect(throwHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, events)).toBe(true);
    const shatterEvents: SimEvent[] = [];
    for (let i = 0; i < 30; i++) {
      shatterEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 30));
    }
    expect(shatterEvents.some((e) => e.type === "glassShatter")).toBe(true);
    expect(world.shatteredCount).toBe(1);
    expect(world.alertPoints).toBeGreaterThan(pointsBefore);
    expect(world.spills).toHaveLength(spillsBefore);
  });

  it("allows picking up a dropped CO2 extinguisher next to a burning station and cleans spills near bin/deliver/tray", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    // Ignite rotavap and drop an extinguisher right at the rotavap dock
    world.stations.rotavap!.onFire = true;
    world.droppedItems.push({
      id: ++world.droppedSeq,
      item: EXTINGUISHER_ITEM_ID,
      x: -1.85,
      y: -1.32,
      z: 0.12,
      yaw: 0,
      onBench: false,
      color: "#c4382f",
      isExtinguisher: true,
    });
    p1.x = -1.85;
    p1.y = -1.32;
    p1.nearestStation = "rotavap";

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", events);
    expect(p1.hand).toBe(EXTINGUISHER_ITEM_ID);

    // Put out the fire and drop hand
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", events);
    expect(world.stations.rotavap!.onFire).toBe(false);
    p1.hand = "";

    // Empty-handed spill cleaning works right next to bin, deliver, and empty tray
    for (const stationId of ["bin", "deliver", "tray"] as const) {
      const spec = LEVEL_ORGANIC_01.stations.find((s) => s.id === stationId)!;
      const [dx, dy] = spec.docks[0]!;
      p1.x = dx;
      p1.y = dy;
      world.spills = [
        {
          id: ++world.spillSeq,
          stationId,
          x: dx,
          y: dy,
          radius: 0.9,
          color: "#d98218",
          remaining: 120,
        },
      ];
      interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, stationId, events);
      expect(world.spills).toHaveLength(0);
    }
  });
});
