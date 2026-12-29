import { describe, expect, it } from "vite-plus/test";
import { ORGANIC_DISCIPLINE } from "../../src/content/disciplines/organic.ts";
import { LEVEL_ORGANIC_01 } from "../../src/content/levels/organic-01.ts";
import {
  commandGoToStation,
  commandThrowToStation,
  computeStars,
  createWorld,
  interactAtStation,
  startWorld,
  stepWorld,
  throwHeldItem,
} from "../../src/engine/simulation.ts";
import type { SimEvent } from "../../src/engine/types.ts";
import { validateLevel } from "../../src/engine/validation.ts";

describe("Stage 01 Organic Synthesis vertical slice", () => {
  it("passes all structural, multi-room, crafting, reachability, and 3D coordinate invariants", () => {
    const issues = validateLevel(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE);
    const errors = issues.filter((i) => i.severity === "error");
    expect(errors, JSON.stringify(errors, null, 2)).toEqual([]);

    const positions = LEVEL_ORGANIC_01.lab!.positions;
    expect(Object.keys(positions).sort()).toEqual(
      LEVEL_ORGANIC_01.stations.map((s) => s.id).sort(),
    );
    expect(LEVEL_ORGANIC_01.lab?.rooms?.map((r) => r.id)).toEqual(["prep", "synthesis"]);
  });

  it("completes all 5 curated experiments cleanly across both rooms via headless guidance bot", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const dt = 1 / 30;
    const maxSteps = Math.ceil(180 / dt);
    let thinkCooldown = 0;

    for (let step = 0; step < maxSteps && !world.researchCompleted; step++) {
      const p1 = world.players[0]!;
      thinkCooldown -= dt;
      if (thinkCooldown <= 0 && p1.route.length === 0 && world.guidance.targetStationId) {
        const targetId = world.guidance.targetStationId;
        const targetStation = world.stations[targetId];
        if (!(targetStation?.kind === "processor" && targetStation.left > 0)) {
          commandGoToStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, "p1", targetId, []);
        }
        thinkCooldown = 0.2;
      }
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, dt);
    }

    expect(world.researchCompleted).toBe(true);
    expect(world.completed).toBeGreaterThanOrEqual(5);
    expect(world.alertPoints).toBe(0);
    expect(world.stations.fume_hood?.safetyEnabled).toBe(true);
    expect(computeStars(world.score, LEVEL_ORGANIC_01.goals)).toBeGreaterThanOrEqual(1);
  });

  it("supports precision throwing, color-matched foam eruptions, robot slam-dunk delivery, and floor shatter", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    // Load solvent_org and throw crude directly into extractor to start liquid-liquid extraction
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "solvent_org", events);
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "crude", events);
    expect(p1.hand).toBe("crude");
    p1.x = -4.6;
    p1.y = -1.2;
    commandThrowToStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, "p1", "extractor", events);
    expect(p1.hand).toBe("");
    expect(world.thrownItems).toHaveLength(1);

    for (let i = 0; i < 30; i++) {
      events.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 30));
    }
    expect(world.thrownItems).toHaveLength(0);
    expect(world.throwsLanded).toBe(1);
    expect(world.score).toBe(10);
    expect(world.stations.extractor?.left).toBeGreaterThan(0);

    // Wait for extractor to finish and pick up extract
    for (let i = 0; i < 150; i++) {
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 30);
    }
    expect(world.stations.extractor?.ready).toBe(true);
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    expect(p1.hand).toBe("extract");

    // Slam-dunk throw extract directly to deliver -> triggers robot arm
    p1.x = -2.8;
    p1.y = 1.6;
    commandThrowToStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, "p1", "deliver", events);
    const deliverEvents: SimEvent[] = [];
    for (let i = 0; i < 30; i++) {
      deliverEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 30));
    }
    expect(world.completed).toBe(1);
    expect(world.throwsLanded).toBe(2);
    expect(deliverEvents.some((e) => e.type === "robotDeliver")).toBe(true);

    // Wrong throw of amber into extractor -> amber-colored foam eruption!
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "amber", events);
    p1.x = -4.6;
    p1.y = -1.2;
    commandThrowToStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, "p1", "extractor", events);
    const foamEvents: SimEvent[] = [];
    for (let i = 0; i < 45; i++) {
      foamEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 30));
    }
    expect(
      foamEvents.some(
        (e) => e.type === "foamEruption" && e.color === ORGANIC_DISCIPLINE.items.amber!.pourColor,
      ),
    ).toBe(true);
    expect(world.spills[0]?.color).toBe(ORGANIC_DISCIPLINE.items.amber!.pourColor);

    // Wait out stun and throw catalyst into open prep floor aisle -> shatters into a violet spill
    expect(p1.stun).toBe(0);
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "catalyst", events);
    const prevSpills = world.spills.length;
    p1.x = 1.5;
    p1.y = 0.8;
    p1.face = 0; // south toward empty synthesis south floor (no stations)
    expect(throwHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, events)).toBe(true);
    const shatterEvents: SimEvent[] = [];
    for (let i = 0; i < 30; i++) {
      shatterEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 30));
    }
    expect(shatterEvents.some((e) => e.type === "sound" && e.sfx === "shatter")).toBe(true);
    expect(world.spills.length).toBeGreaterThan(prevSpills);
    expect(world.spills[world.spills.length - 1]?.color).toBe(
      ORGANIC_DISCIPLINE.items.catalyst!.pourColor,
    );
  });

  it("aim-assists throws to empty-handed teammates and emits starEarned on +10 precision load", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "coop-local" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const [p1, p2] = world.players;

    // P1 faces east toward empty-handed P2 across the open prep aisle and presses F
    p1!.x = -4.2;
    p1!.y = 1.6;
    p1!.face = 2; // east (+X)
    p1!.hand = "crude";
    p2!.x = -1.2;
    p2!.y = 1.6;
    p2!.hand = "";

    expect(throwHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1!, events)).toBe(true);
    for (let i = 0; i < 30; i++) {
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 30);
    }
    expect(p2!.hand).toBe("crude");

    // Precision throw +10 crossing 1-star threshold (220) emits starEarned
    world.score = 215;
    p1!.hand = "crude";
    p1!.x = -4.8;
    p1!.y = -1.2;
    commandThrowToStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, "p1", "extractor", events);
    const loadEvents: SimEvent[] = [];
    for (let i = 0; i < 30; i++) {
      loadEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 30));
    }
    expect(world.score).toBe(225);
    expect(loadEvents.some((e) => e.type === "starEarned" && e.stars === 1)).toBe(true);
  });
});
