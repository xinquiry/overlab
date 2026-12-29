import { describe, expect, it } from "vite-plus/test";
import { INORGANIC_DISCIPLINE } from "../../src/content/disciplines/inorganic.ts";
import { ORGANIC_DISCIPLINE as discipline } from "../../src/content/disciplines/organic.ts";
import { LEVEL_INORGANIC_02 } from "../../src/content/levels/inorganic-02.ts";
import { LEVEL_ORGANIC_01 as level } from "../../src/content/levels/organic-01.ts";
import { damagePlayer } from "../../src/engine/hazards.ts";
import {
  EXTINGUISHER_ITEM_ID,
  beginHoldSkill,
  computeGuidance,
  createWorld,
  dropHeldItem,
  emptyInput,
  interactAtStation,
  startWorld,
  stepWorld,
  triggerJumpOrClimb,
  useHeldTool,
} from "../../src/engine/simulation.ts";
import type { PlayerInputFrame, SimEvent } from "../../src/engine/types.ts";

function holdingExtinguisher(x: number, y: number) {
  const world = createWorld(level, discipline, { controlMode: "solo" });
  startWorld(world, []);
  const player = world.players[0]!;
  interactAtStation(world, level, discipline, player, "extinguisher", []);
  const cabinet = world.stations.extinguisher!;
  expect(cabinet.stock).toBe(0);
  player.x = x;
  player.y = y;
  const step = (input: Partial<PlayerInputFrame>) =>
    stepWorld(world, level, discipline, { p1: { ...emptyInput(), ...input } }, 1 / 60);
  return { world, player, cabinet, step };
}

describe("CO₂ tool use and station interaction", () => {
  it("sprays on demand at the cabinet without returning the extinguisher", () => {
    const { world, player, cabinet } = holdingExtinguisher(5.25, 1.05);
    player.nearestStation = cabinet.id;
    const events: SimEvent[] = [];
    expect(useHeldTool(world, level, discipline, player, events)).toBe(true);
    expect(events).toContainEqual(expect.objectContaining({ type: "extinguisherSpray" }));
    expect(world.sprayedCount).toBe(1);
    expect(world.alertPoints).toBe(5);
    expect(world.damageCost).toBe(0);
    expect(cabinet.stock).toBe(0);
    expect(player.hand).toBe(EXTINGUISHER_ITEM_ID);
  });

  it("extinguishes an aimed fire 2.6 m away without a fine", () => {
    // rotavap is at (3.4, -0.8); standing at (0.8, -0.8) aiming east (+1, 0) is 2.6m away
    const { world, player } = holdingExtinguisher(0.8, -0.8);
    world.stations.rotavap!.onFire = true;
    player.aimX = 1;
    player.aimY = 0;
    const events: SimEvent[] = [];
    expect(useHeldTool(world, level, discipline, player, events)).toBe(true);
    expect(events).toContainEqual({ type: "hazardCleared", stationId: "rotavap" });
    expect(world.stations.rotavap!.onFire).toBe(false);
    expect(world.damageCost).toBe(0);
    expect(world.sprayedCount).toBe(0);
    expect(player.hand).toBe(EXTINGUISHER_ITEM_ID);
  });

  it.each([
    { x: 0.8, lookX: -1, reason: "behind the player" },
    { x: 0.7, lookX: 1, reason: "beyond 2.65 m" },
  ])("does not target an undocked fire $reason", ({ x, lookX }) => {
    const { world, step } = holdingExtinguisher(x, -0.8);
    world.stations.rotavap!.onFire = true;
    step({ useToolPressed: true, lookX, lookY: 0 });
    expect(world.stations.rotavap!.onFire).toBe(true);
    expect(world.sprayedCount).toBe(1);
  });

  it("can use the tool at a burning dock while facing away", () => {
    const { world, step } = holdingExtinguisher(2.2, -0.8);
    world.stations.rotavap!.onFire = true;
    step({ useToolPressed: true, lookX: -1, lookY: 0 });
    expect(world.stations.rotavap!.onFire).toBe(false);
    expect(world.damageCost).toBe(0);
  });

  it("gives explicit tool use priority when both actions arrive on the same frame", () => {
    const { world, player, cabinet, step } = holdingExtinguisher(5.25, 1.05);
    step({ useToolPressed: true, interactPressed: true });
    expect(world.sprayedCount).toBe(1);
    expect(player.hand).toBe(EXTINGUISHER_ITEM_ID);
    expect(cabinet.stock).toBe(0);
  });

  it.each([1.5, 1.85])(
    "returns at %s m from the cabinet dock even beside another station",
    (offset) => {
      // extinguisher dock (5.25, 1.05), stirrer dock (5.25, -0.65)
      const { world, player, cabinet, step } = holdingExtinguisher(5.25, 1.05 - offset);
      const events = step({ interactPressed: true });
      expect(player.nearestStation).toBe("stirrer");
      expect(cabinet.stock).toBe(1);
      expect(player.hand).toBe("");
      expect(events.some((e) => e.type === "extinguisherSpray")).toBe(false);
      expect(world.sprayedCount).toBe(0);
      expect(world.damageCost).toBe(0);
    },
  );

  it("accepts a return beside the physical cabinet when standing on the bench outside dock range", () => {
    // extinguisher physical pos (6.35, 1.05) on synth-east bench
    const { world, player, cabinet, step } = holdingExtinguisher(6.4, 0.25);
    player.z = 0.97;
    step({ interactPressed: true });
    expect(cabinet.stock).toBe(1);
    expect(player.hand).toBe("");
    expect(world.damageCost).toBe(0);
  });

  it("prioritizes a burning nearest station over a nearby cabinet", () => {
    const { world, player, cabinet, step } = holdingExtinguisher(5.25, -0.3);
    world.stations.stirrer!.onFire = true;
    step({ interactPressed: true });
    expect(world.stations.stirrer!.onFire).toBe(false);
    expect(player.hand).toBe(EXTINGUISHER_ITEM_ID);
    expect(cabinet.stock).toBe(0);
    expect(world.damageCost).toBe(0);
  });

  it("returns on a direct empty-station interaction inside the cabinet safety radius", () => {
    const { world, player, cabinet } = holdingExtinguisher(5.25, -0.3);
    interactAtStation(world, level, discipline, player, "", []);
    expect(cabinet.stock).toBe(1);
    expect(player.hand).toBe("");
    expect(world.damageCost).toBe(0);
  });

  it("shows controls in open space and only sprays on explicit tool use", () => {
    const { world, player, step } = holdingExtinguisher(-1.3, 1.6);
    const events = step({ interactPressed: true });
    expect(player.nearestStation).toBe("");
    expect(player.hand).toBe(EXTINGUISHER_ITEM_ID);
    expect(world.message.text).toContain("按 Q 喷射 CO₂");
    expect(events.some((e) => e.type === "extinguisherSpray")).toBe(false);
    expect(world.sprayedCount).toBe(0);
    expect(world.damageCost).toBe(0);
    const spray = step({ useToolPressed: true, lookX: -1, lookY: 0 });
    expect(spray).toContainEqual(
      expect.objectContaining({ type: "extinguisherSpray", targetX: expect.closeTo(-3.4, 5) }),
    );
    expect(world.sprayedCount).toBe(1);
    expect(world.alertPoints).toBe(5);
    expect(world.damageCost).toBe(0);
  });

  it("ignores tool use once the session ends", () => {
    const { world, player } = holdingExtinguisher(-1.3, 1.6);
    world.mode = "ended";
    expect(useHeldTool(world, level, discipline, player, [])).toBe(false);
    expect(world.sprayedCount).toBe(0);
  });

  it.each([{ stun: 1 }, { slipTimer: 1 }, { recoveringTimer: 1 }, { hand: "crude" }, { hand: "" }])(
    "ignores tool use with player state %o",
    (state) => {
      const { world, player } = holdingExtinguisher(-1.3, 1.6);
      Object.assign(player, state);
      const events: SimEvent[] = [];
      expect(useHeldTool(world, level, discipline, player, events)).toBe(false);
      expect(events).toEqual([]);
      expect(world.damageCost).toBe(0);
    },
  );

  it("only jumps on jumpPressed when interacting in open space", () => {
    const world = createWorld(level, discipline);
    startWorld(world, []);
    const player = world.players[0]!;
    player.x = -1.3;
    player.y = 1.6;
    stepWorld(world, level, discipline, { p1: { ...emptyInput(), interactPressed: true } }, 1 / 60);
    expect(player).toMatchObject({ nearestStation: "", z: 0, vz: 0, climbing: 0 });
    stepWorld(world, level, discipline, { p1: { ...emptyInput(), jumpPressed: true } }, 1 / 60);
    expect(player.vz).toBeGreaterThan(0);
    expect(player.z).toBeGreaterThan(0);
  });

  it("prevents climbing into a solid partition in Bay 02 when probe clears the thin baffle", () => {
    const world = createWorld(LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    // Stand just west of west-wall-north refractory partition at x = -2.4, facing east
    p1.x = -2.81;
    p1.y = -2.0;
    const rad = (5 * Math.PI) / 180;
    p1.aimX = Math.cos(rad);
    p1.aimY = Math.sin(rad);

    // Must fall back to a vertical jump instead of embedding inside west-wall-north at x=-2.4
    expect(triggerJumpOrClimb(world, LEVEL_INORGANIC_02, p1, [])).toBe(true);
    expect(p1.climbing).toBe(0);
    expect(p1.vz).toBe(6.3);
    expect(p1.x).toBeCloseTo(-2.81, 4);
    expect(p1.y).toBeCloseTo(-2.0, 4);
  });

  it("applies consistent toxic DoT tick counts across 60 Hz and 144 Hz frame rates", () => {
    const runAtHz = (hz: number) => {
      const world = createWorld(level, discipline, { controlMode: "solo" });
      startWorld(world, []);
      const p1 = world.players[0]!;
      p1.toxicTimer = 3.5;
      let ticks = 0;
      const dt = 1 / hz;
      for (let i = 0; i < Math.ceil(4 * hz); i++) {
        const ev = stepWorld(world, level, discipline, {}, dt);
        ticks += ev.filter((e) => e.type === "playerDamaged" && e.kind === "toxic").length;
      }
      return ticks;
    };
    expect(runAtHz(60)).toBe(7);
    expect(runAtHz(144)).toBe(7);
  });

  it("recognizes teammate extinguisher possession in guidance instead of pointing to empty cabinet", () => {
    const world = createWorld(level, discipline, { controlMode: "coop-local" });
    startWorld(world, []);
    const [p1, p2] = world.players;
    world.stations.rotavap!.onFire = true;
    interactAtStation(world, level, discipline, p2!, "extinguisher", []);
    expect(world.stations.extinguisher!.stock).toBe(0);
    expect(p1!.hand).toBe("");

    const guidance = computeGuidance(world, level, discipline);
    expect(guidance.targetStationId).toBe("rotavap");
    expect(guidance.text).toContain("队友");
  });

  it("cancels active hold-skill when jumping or vaulting so releasing mid-vault never auto-overheats", () => {
    const world = createWorld(level, discipline, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.x = 3.4;
    p1.y = -1.95;
    p1.nearestStation = "rotavap";
    const st = world.stations.rotavap!;
    st.input = ["extract"];
    st.activeRecipeId = "crystal";
    st.out = "crystal";
    st.duration = 5.5;
    st.left = 5.5;

    expect(beginHoldSkill(world, discipline, p1, "rotavap", [])).toBe(true);
    expect(p1.holdingHeatStation).toBe("rotavap");

    // Step ~1.0s then vault south toward synth-island bench
    for (let i = 0; i < 60; i++) {
      stepWorld(world, level, discipline, {}, 1 / 60);
    }
    p1.face = 0; // south toward synth-island bench
    expect(triggerJumpOrClimb(world, level, p1, [])).toBe(true);
    expect(p1.holdingHeatStation).toBeNull();
    expect(st.heat).toBe(0);

    // Stepping another 2s must NOT trigger overheat hazard
    for (let i = 0; i < 120; i++) {
      stepWorld(world, level, discipline, {}, 1 / 60);
    }
    expect(world.hazardsTriggered).toBe(0);
  });

  it("revives away from active spills even when the default spawn overlaps the spill", () => {
    const world = createWorld(LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    const spawn = LEVEL_INORGANIC_02.spawns.p1;
    // Place a spill covering both the collapse point AND default spawn
    world.spills.push({
      id: ++world.spillSeq,
      stationId: "furnace",
      x: spawn.x,
      y: spawn.y,
      radius: 1.2,
      color: "#38bdf8",
      remaining: 180,
    });
    p1.x = spawn.x;
    p1.y = spawn.y;
    damagePlayer(world, LEVEL_INORGANIC_02, p1, 200, "burn", "炉膛爆裂", []);
    expect(p1.recoveringTimer).toBeGreaterThan(0);

    for (let i = 0; i < 180; i++) {
      stepWorld(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, {}, 1 / 60);
    }
    expect(p1.recoveringTimer).toBe(0);
    expect(p1.hp).toBe(100);
    // Step 0.6s after revive — player must NOT be inside the spill taking immediate damage
    for (let i = 0; i < 36; i++) {
      stepWorld(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, {}, 1 / 60);
    }
    expect(p1.hp).toBe(100);
    expect(p1.toxicTimer).toBe(0);
  });

  it("keeps edge-corridor spray and fallback drop inside the edge corridor instead of snapping to inner bounds", () => {
    const world = createWorld(level, discipline, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    // Behind prep-north bench (bench north edge -4.5, room wall -5.2)
    p1.x = -3.8;
    p1.y = -4.85;
    p1.aimX = 0;
    p1.aimY = -1; // facing north toward wall
    p1.hand = EXTINGUISHER_ITEM_ID;

    const sprayEvents: SimEvent[] = [];
    expect(useHeldTool(world, level, discipline, p1, sprayEvents)).toBe(true);
    const spray = sprayEvents.find((e) => e.type === "extinguisherSpray");
    expect(spray?.type).toBe("extinguisherSpray");
    if (spray?.type === "extinguisherSpray") {
      expect(spray.targetY).toBeLessThan(-4.5);
    }

    p1.aimX = 1;
    p1.aimY = 0; // facing east along corridor
    p1.hand = "crude";
    expect(dropHeldItem(world, level, discipline, p1, [], false)).toBe(true);
    expect(world.droppedItems[0]?.y).toBeCloseTo(-4.85, 2);
  });

  it("prevents snapping back up onto a benchtop after falling past its edge", () => {
    const world = createWorld(level, discipline, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    // Standing on prep-north bench (north edge -4.5)
    p1.x = -3.8;
    p1.y = -4.25;
    p1.z = 0.97;

    // Walk north off the bench for 10 frames so player drops below countertop rim
    for (let i = 0; i < 10; i++) {
      stepWorld(world, level, discipline, { p1: { ...emptyInput(), moveY: -1 } }, 1 / 60);
    }
    const zAfterStepOff = p1.z;
    expect(zAfterStepOff).toBeLessThan(0.93);

    // Walking back south mid-fall must NOT instantaneously snap z back up to 0.97
    let maxZ = zAfterStepOff;
    for (let i = 0; i < 6; i++) {
      stepWorld(world, level, discipline, { p1: { ...emptyInput(), moveY: 1 } }, 1 / 60);
      maxZ = Math.max(maxZ, p1.z);
    }
    expect(maxZ).toBeLessThanOrEqual(zAfterStepOff + 0.01);
  });
});
