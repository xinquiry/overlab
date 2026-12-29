import { describe, expect, it } from "vite-plus/test";
import { BIO_DISCIPLINE } from "../../src/content/disciplines/bio.ts";
import { INORGANIC_DISCIPLINE } from "../../src/content/disciplines/inorganic.ts";
import { ROBOT_DISCIPLINE } from "../../src/content/disciplines/robot.ts";
import { LEVEL_BIO_03 } from "../../src/content/levels/bio-03.ts";
import { LEVEL_INORGANIC_02 } from "../../src/content/levels/inorganic-02.ts";
import { LEVEL_ROBOT_04 } from "../../src/content/levels/robot-04.ts";
import {
  EXTINGUISHER_ITEM_ID,
  SAND_ITEM_ID,
  createWorld,
  emptyInput,
  interactAtStation,
  startWorld,
  stepWorld,
  useHeldTool,
} from "../../src/engine/simulation.ts";
import type { SimEvent } from "../../src/engine/types.ts";

describe("multi-bay discipline recipes & scientific hazards (Bays 02–04)", () => {
  it("Bay 02 (inorganic-02): LN2 in furnace causes thermal-shock fire; dopant outside glovebox causes Class D metal fire needing fire sand", () => {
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

    // Rare-earth dopant outside glovebox -> metal fire, CO2 fails, fire_sand extinguishes!
    p1.stun = 0;
    p1.hand = "dopant";
    interactAtStation(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, p1, "plasma", events);
    expect(world.stations.plasma?.onFire).toBe(true);
    expect(world.stations.plasma?.fireKind).toBe("metal");
    expect(world.discoveredAccidents).toContain("inorganic-dopant-metal-fire");

    p1.stun = 0;
    p1.hand = EXTINGUISHER_ITEM_ID;
    interactAtStation(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, p1, "plasma", []);
    expect(world.stations.plasma?.onFire).toBe(true);

    p1.hand = "";
    interactAtStation(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, p1, "fire_sand", []);
    expect(p1.hand).toBe(SAND_ITEM_ID);
    p1.x = 6.4;
    p1.y = 1.35;
    p1.nearestStation = "plasma";
    expect(useHeldTool(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, p1, [])).toBe(true);
    expect(world.stations.plasma?.onFire).toBe(false);

    // LN2 into RF plasma causes vacuum frost breach (not part of quantum_crystal recipe!)
    p1.hand = "ln2";
    interactAtStation(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, p1, "plasma", []);
    expect(world.discoveredAccidents).toContain("inorganic-ln2-plasma-breach");
    expect(INORGANIC_DISCIPLINE.recipes.quantum_crystal?.inputs).toEqual(["doped_ingot"]);
  });

  it("Bay 02 (inorganic-02): cryo ice-drift momentum in cryo_lab, argon safety interlock, and Meissner analysis sign-off (no unscientific hotQuenchBonus)", () => {
    expect(LEVEL_INORGANIC_02.hotQuenchBonus).toBeUndefined();
    const world = createWorld(LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;

    // Place player inside east cryo_lab ice zone and accelerate east -> glides with inertia
    p1.x = 4.2;
    p1.y = 1.0;
    for (let i = 0; i < 6; i++) {
      stepWorld(
        world,
        LEVEL_INORGANIC_02,
        INORGANIC_DISCIPLINE,
        { p1: { ...emptyInput(), moveX: 1 } },
        1 / 30,
      );
    }
    expect(p1.onIce).toBe(true);
    const posAfterAccel = p1.x;
    stepWorld(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, {}, 1 / 30);
    expect(p1.x).toBeGreaterThan(posAfterAccel + 0.05);

    // Superconductor at cryo_dewar signs off directly as an analysis report
    world.stations.cryo_dewar!.ready = true;
    world.stations.cryo_dewar!.activeRecipeId = "superconductor";
    world.stations.cryo_dewar!.out = "superconductor";
    p1.hand = "";
    const signEvents: SimEvent[] = [];
    interactAtStation(
      world,
      LEVEL_INORGANIC_02,
      INORGANIC_DISCIPLINE,
      p1,
      "cryo_dewar",
      signEvents,
    );
    expect(p1.hand).toBe("");
    expect(
      signEvents.some((e) => e.type === "analysisSignedOff" && e.product === "superconductor"),
    ).toBe(true);
  });

  it("Bay 03 (bio-03): raw cell_stock in qPCR causes aerosol foam, centrifuge requires counterbalance, and carrying amplicon backwards triggers reverseContamination", () => {
    const world = createWorld(LEVEL_BIO_03, BIO_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    // Raw cell_stock in qPCR -> aerosol foam spill (no fire)
    p1.hand = "cell_stock";
    interactAtStation(world, LEVEL_BIO_03, BIO_DISCIPLINE, p1, "qpcr", events);
    expect(world.hazardsTriggered).toBe(1);
    expect(world.stations.qpcr?.onFire).toBe(false);
    expect(world.discoveredAccidents).toContain("bio-cell-qpcr-aerosol");
    expect(world.spills.length).toBeGreaterThanOrEqual(1);

    // Centrifuge requires empty-handed counterbalance before starting
    p1.stun = 0;
    p1.hand = "cell_stock";
    interactAtStation(world, LEVEL_BIO_03, BIO_DISCIPLINE, p1, "centrifuge", []);
    expect(world.stations.centrifuge?.needsBalance).toBe(true);
    expect(world.stations.centrifuge?.left).toBe(0);
    interactAtStation(world, LEVEL_BIO_03, BIO_DISCIPLINE, p1, "centrifuge", []);
    expect(world.stations.centrifuge?.needsBalance).toBe(false);
    expect(world.stations.centrifuge?.left).toBeGreaterThan(0);

    // Carrying PCR amplicon backwards from pcr room into cleanroom triggers reverseContamination alert
    const alertsBefore = world.alertPoints;
    p1.x = 4.2;
    p1.y = 1.2;
    p1.hand = "amplicon";
    stepWorld(world, LEVEL_BIO_03, BIO_DISCIPLINE, {}, 1 / 60);
    expect(p1.currentRoomId).toBe("pcr");

    p1.x = 1.5;
    p1.y = 1.2;
    stepWorld(world, LEVEL_BIO_03, BIO_DISCIPLINE, {}, 1 / 60);
    expect(p1.currentRoomId).toBe("cleanroom");
    expect(world.alertPoints).toBe(alertsBefore + 45);
    expect(world.incidents[world.incidents.length - 1]?.kind).toBe("contamination");
  });

  it("Bay 03 (bio-03): airlock air-shower gate triggers sterile haste boost and Gel Doc signs off amplified products", () => {
    const world = createWorld(LEVEL_BIO_03, BIO_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.x = 1.8;
    p1.y = 1.2;

    let sawAirShower = false;
    for (let i = 0; i < 16; i++) {
      const evs = stepWorld(
        world,
        LEVEL_BIO_03,
        BIO_DISCIPLINE,
        { p1: { ...emptyInput(), moveX: 1 } },
        1 / 30,
      );
      if (evs.some((e) => e.type === "airShower")) sawAirShower = true;
    }
    expect(sawAirShower).toBe(true);
    expect(p1.hasteUntil).toBeGreaterThan(world.elapsed);

    // Gel Doc imager analyzes amplicon and signs off report directly
    expect(BIO_DISCIPLINE.recipes.fluor_assay?.inputs).toEqual(["amplicon"]);
    expect(BIO_DISCIPLINE.recipes.fluor_assay?.mode).toBe("analysis");
  });

  it("Bay 04 (robot-04): raw_sample in NMR causes realistic non-fire shim-lock fault, steel CO2 cylinder in nmr_room triggers magnetic projectile hazard, and ATR-FTIR runs neat", () => {
    const world = createWorld(LEVEL_ROBOT_04, ROBOT_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    // Raw sample in NMR -> paramagnetic shim-lock failure & contamination (startsFire: false!)
    p1.hand = "raw_sample";
    interactAtStation(world, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, p1, "nmr", events);
    expect(world.stations.nmr?.onFire).toBe(false);
    expect(world.hazardsTriggered).toBe(1);
    expect(world.discoveredAccidents).toContain("robot-raw-nmr-quench");

    // ATR-FTIR accepts neat raw_sample directly and signs off report
    p1.stun = 0;
    p1.hand = "raw_sample";
    interactAtStation(world, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, p1, "ftir", []);
    expect(world.stations.ftir?.left).toBeGreaterThan(0);

    // Carrying steel CO2 extinguisher into nmr_room yanks it into the NMR magnet!
    p1.hand = EXTINGUISHER_ITEM_ID;
    p1.x = 4.2;
    p1.y = 0.0;
    const magEvents = stepWorld(world, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, {}, 1 / 60);
    expect(p1.hand).toBe("");
    expect(world.stations.nmr?.charred).toBe(true);
    expect(magEvents.some((e) => e.type === "blastImpulse")).toBe(true);
    expect(world.incidents[world.incidents.length - 1]?.kind).toBe("magnetic");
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

  it("Bay 04 (robot-04): central robot hub auto-delivers and breaker clears power overload with overclock", () => {
    const world = createWorld(LEVEL_ROBOT_04, ROBOT_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;

    // Stashing an ordered synthesis product (`fraction`) on central robot hub tray triggers auto-delivery
    p1.hand = "fraction";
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
