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

describe("Stage 01 scientific hazards, alert severity telemetry, and CO2 sandbox mischief", () => {
  it("treats pure ethanol in rotavap as non-explosive evaporation warning, ignites ethanol in high-power photoreactor, allows free CO2 spray, and cleans spills empty-handed", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    world.score = 100;

    // 1. Scientific accuracy: pure anhydrous ethanol in rotavap does NOT explode or catch fire
    p1.x = 3.4;
    p1.y = -1.95;
    p1.hand = "amber";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", events);
    expect(world.stations.rotavap?.onFire).toBe(false);
    expect(world.discoveredAccidents).toContain("organic-rotavap-amber-evap");

    // 2. Flammable ethanol in hot high-power photoreactor chamber -> flash ignition fire!
    p1.stun = 0;
    p1.x = 5.25;
    p1.y = -2.35;
    p1.hand = "amber";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "photoreactor", events);

    expect(world.hazardsTriggered).toBe(2);
    expect(world.stations.photoreactor?.onFire).toBe(true);
    expect(world.stations.photoreactor?.charred).toBe(true);
    expect(world.spills.length).toBeGreaterThanOrEqual(2);
    expect(world.spills[world.spills.length - 1]?.color).toBe(
      ORGANIC_DISCIPLINE.items.amber!.pourColor,
    );
    expect(p1.stun).toBeGreaterThan(0);
    expect(world.damageCost).toBe(0);
    expect(world.alertPoints).toBeGreaterThanOrEqual(45);
    expect(world.alertLevel).toBeGreaterThanOrEqual(2);
    expect(world.integrity).toBeLessThan(100);
    expect(world.discoveredAccidents).toContain("organic-uv-ignition");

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

    // Extinguish the burning photoreactor
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "photoreactor", clearEvents);
    expect(world.stations.photoreactor?.onFire).toBe(false);
    expect(
      clearEvents.some((e) => e.type === "hazardCleared" && e.stationId === "photoreactor"),
    ).toBe(true);

    // Sandbox mischief: pressing interact with CO2 extinguisher over a spill sprays frost mist & raises alert severity!
    const pointsBeforeSpray = world.alertPoints;
    const spillsBeforeSpray = world.spills.length;
    const latestSpill = world.spills[world.spills.length - 1]!;
    p1.x = latestSpill.x;
    p1.y = latestSpill.y;
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "", clearEvents);
    expect(world.spills).toHaveLength(spillsBeforeSpray); // CO2 does NOT clean chemical spills!
    expect(world.sprayedCount).toBe(1);
    expect(world.alertPoints).toBeGreaterThan(pointsBeforeSpray);
    expect(clearEvents.some((e) => e.type === "extinguisherSpray")).toBe(true);

    // Return extinguisher to cabinet, then blot the spill empty-handed with absorbent pads
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extinguisher", clearEvents);
    expect(p1.hand).toBe("");

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "", clearEvents);
    expect(world.spills.length).toBeLessThan(spillsBeforeSpray);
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
    // True incompatibility #2: amber ethanol into extractor -> amber miscible foaming
    p1.hand = "amber";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    const secondSpill = world.spills[1]!;
    expect(secondSpill.color).toBe(ORGANIC_DISCIPLINE.items.amber!.pourColor);
    expect(secondSpill.color).not.toBe(firstSpill.color);
  });

  it("ignites burnout fire and escalates passive alert severity while left burning", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    // Enable fume hood first so alert escalation comes from burnout fires
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "fume_hood", events);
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

  it("causes realistic vacuum bumping on rotavap over-hold and dry glass shatter with alert severity", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "fume_hood", events);
    p1.x = 3.4;
    p1.y = -1.95;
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
    p1.x = 1.5;
    p1.y = 0.8;
    p1.face = 0; // south toward empty synthesis south floor (no stations)
    const liquidSpillsBefore = world.spills.filter(
      (s) => (s.matter ?? "liquid") === "liquid",
    ).length;
    const pointsBefore = world.alertPoints;
    expect(throwHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, events)).toBe(true);
    const shatterEvents: SimEvent[] = [];
    for (let i = 0; i < 30; i++) {
      shatterEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 30));
    }
    expect(shatterEvents.some((e) => e.type === "glassShatter" && !e.isLiquid)).toBe(true);
    expect(world.shatteredCount).toBe(1);
    expect(world.alertPoints).toBeGreaterThan(pointsBefore);
    expect(world.spills.filter((s) => (s.matter ?? "liquid") === "liquid")).toHaveLength(
      liquidSpillsBefore,
    );
    expect(world.spills.some((s) => s.matter === "shards")).toBe(true);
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
      x: 3.4,
      y: -1.95,
      z: 0.12,
      yaw: 0,
      onBench: false,
      color: "#c4382f",
      isExtinguisher: true,
    });
    p1.x = 3.4;
    p1.y = -1.95;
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
