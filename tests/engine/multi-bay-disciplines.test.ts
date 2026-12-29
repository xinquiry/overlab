import { describe, expect, it } from "vite-plus/test";
import { BIO_DISCIPLINE } from "../../src/content/disciplines/bio.ts";
import { INORGANIC_DISCIPLINE } from "../../src/content/disciplines/inorganic.ts";
import { ROBOT_DISCIPLINE } from "../../src/content/disciplines/robot.ts";
import { LEVEL_BIO_03 } from "../../src/content/levels/bio-03.ts";
import { LEVEL_INORGANIC_02 } from "../../src/content/levels/inorganic-02.ts";
import { LEVEL_ROBOT_04 } from "../../src/content/levels/robot-04.ts";
import {
  createWorld,
  interactAtStation,
  startWorld,
  stepWorld,
} from "../../src/engine/simulation.ts";
import type { SimEvent } from "../../src/engine/types.ts";

describe("multi-bay discipline recipes & scientific hazards (Bays 02–04)", () => {
  it("Bay 02 (inorganic-02): pouring liquid nitrogen into the hot furnace triggers thermal-shock explosion & fire", () => {
    const world = createWorld(LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;
    p1.hand = "ln2";
    interactAtStation(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, p1, "furnace", events);

    expect(world.stations.furnace?.onFire).toBe(true);
    expect(world.hazardsTriggered).toBe(1);
    expect(world.discoveredAccidents).toContain("inorganic-ln2-furnace-shock");
    expect(world.spills.length).toBeGreaterThanOrEqual(1);
  });

  it("Bay 03 (bio-03): loading raw cell_stock directly into qPCR triggers aerosol foam spill", () => {
    const world = createWorld(LEVEL_BIO_03, BIO_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;
    p1.hand = "cell_stock";
    interactAtStation(world, LEVEL_BIO_03, BIO_DISCIPLINE, p1, "qpcr", events);

    expect(world.hazardsTriggered).toBe(1);
    expect(world.discoveredAccidents).toContain("bio-cell-qpcr-aerosol");
    expect(world.spills.length).toBeGreaterThanOrEqual(1);
  });

  it("Bay 04 (robot-04): loading unpurified raw_sample into NMR triggers quench overload fire", () => {
    const world = createWorld(LEVEL_ROBOT_04, ROBOT_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;
    p1.hand = "raw_sample";
    interactAtStation(world, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, p1, "nmr", events);

    expect(world.stations.nmr?.onFire).toBe(true);
    expect(world.hazardsTriggered).toBe(1);
    expect(world.discoveredAccidents).toContain("robot-raw-nmr-quench");
  });

  it("Benign duplicate product rejection works generically across all bays", () => {
    const world = createWorld(LEVEL_ROBOT_04, ROBOT_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;
    p1.hand = "fraction";
    interactAtStation(world, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, p1, "hplc", events);

    expect(world.hazardsTriggered).toBe(0);
    expect(p1.hand).toBe("fraction");
    expect(world.message.text).toContain("无需重复放入");
  });

  it("Bay 02 (inorganic-02): cryo ice-drift momentum and red-hot thermal quench bonus", () => {
    const world = createWorld(LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    // Place player on east cryo ice zone and accelerate east, then release keys -> glides with inertia
    p1.x = 1.0;
    p1.y = 1.6;
    for (let i = 0; i < 6; i++) {
      stepWorld(
        world,
        LEVEL_INORGANIC_02,
        INORGANIC_DISCIPLINE,
        {
          p1: {
            moveX: 1,
            moveY: 0,
            interactPressed: false,
            interactHeld: false,
            interactReleased: false,
            dashPressed: false,
          },
        },
        1 / 30,
      );
    }
    expect(p1.onIce).toBe(true);
    const posAfterAccel = p1.x;
    stepWorld(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, {}, 1 / 30);
    expect(p1.x).toBeGreaterThan(posAfterAccel + 0.05);

    // Hot ceramic quench bonus inside cryo_dewar
    world.stations.furnace!.ready = true;
    world.stations.furnace!.out = "ceramic";
    p1.hand = "";
    interactAtStation(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, p1, "furnace", events);
    expect(p1.hand).toBe("ceramic");
    expect(p1.handFreshUntil).toBeGreaterThan(world.elapsed);

    const quenchEvents: SimEvent[] = [];
    const scoreBefore = world.score;
    interactAtStation(
      world,
      LEVEL_INORGANIC_02,
      INORGANIC_DISCIPLINE,
      p1,
      "cryo_dewar",
      quenchEvents,
    );
    expect(world.score).toBe(scoreBefore + (LEVEL_INORGANIC_02.hotQuenchBonus?.bonusScore ?? 0));
    expect(quenchEvents.some((e) => e.type === "thermalQuench")).toBe(true);
  });

  it("Bay 03 (bio-03): central air-shower gate triggers sterile haste boost", () => {
    const world = createWorld(LEVEL_BIO_03, BIO_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.x = -1.2;
    p1.y = 0.25;

    let sawAirShower = false;
    for (let i = 0; i < 16; i++) {
      const evs = stepWorld(
        world,
        LEVEL_BIO_03,
        BIO_DISCIPLINE,
        {
          p1: {
            moveX: 1,
            moveY: 0,
            interactPressed: false,
            interactHeld: false,
            interactReleased: false,
            dashPressed: false,
          },
        },
        1 / 30,
      );
      if (evs.some((e) => e.type === "airShower")) sawAirShower = true;
    }
    expect(sawAirShower).toBe(true);
    expect(p1.hasteUntil).toBeGreaterThan(world.elapsed);
  });

  it("Bay 04 (robot-04): central robot hub auto-delivers and breaker clears power overload with overclock", () => {
    const world = createWorld(LEVEL_ROBOT_04, ROBOT_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;

    // Stashing an ordered product on central robot hub tray triggers auto-delivery
    const ordered = world.orders[0]!.product;
    p1.hand = ordered;
    const scoreBefore = world.score;
    interactAtStation(world, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, p1, "tray", []);
    let sawTransfer = false;
    for (let i = 0; i < 60; i++) {
      const evs = stepWorld(world, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, {}, 1 / 30);
      if (evs.some((e) => e.type === "robotHubTransfer")) sawTransfer = true;
    }
    expect(sawTransfer).toBe(true);
    expect(world.completed).toBeGreaterThanOrEqual(1);
    expect(world.score).toBeGreaterThan(scoreBefore);

    // Power surge triggers and breaker resets it with overclock + bonus
    world.powerSurgeIn = 0.01;
    const surgeEvents = stepWorld(world, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, {}, 1 / 30);
    expect(world.powerOverload).toBe(true);
    expect(surgeEvents.some((e) => e.type === "powerOverload" && e.active)).toBe(true);

    const resetEvents: SimEvent[] = [];
    interactAtStation(world, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, p1, "breaker", resetEvents);
    expect(world.powerOverload).toBe(false);
    expect(world.overclockUntil).toBeGreaterThan(world.elapsed);
    expect(resetEvents.some((e) => e.type === "powerReset")).toBe(true);
  });
});
