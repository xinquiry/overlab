import { describe, expect, it } from "vite-plus/test";
import { BIO_DISCIPLINE } from "../../src/content/disciplines/bio.ts";
import { INORGANIC_DISCIPLINE } from "../../src/content/disciplines/inorganic.ts";
import { ROBOT_DISCIPLINE } from "../../src/content/disciplines/robot.ts";
import { LEVEL_BIO_03 } from "../../src/content/levels/bio-03.ts";
import { LEVEL_INORGANIC_02 } from "../../src/content/levels/inorganic-02.ts";
import { LEVEL_ROBOT_04 } from "../../src/content/levels/robot-04.ts";
import { createWorld, interactAtStation, startWorld } from "../../src/engine/simulation.ts";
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
});
