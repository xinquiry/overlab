import { describe, expect, it } from "vite-plus/test";
import { ORGANIC_DISCIPLINE } from "../../src/content/disciplines/organic.ts";
import { LEVEL_INORGANIC_02 } from "../../src/content/levels/inorganic-02.ts";
import { LEVEL_ORGANIC_01 } from "../../src/content/levels/organic-01.ts";
import {
  EXTINGUISHER_ITEM_ID,
  createWorld,
  dropHeldItem,
  interactAtStation,
  startWorld,
  stepWorld,
  throwHeldItem,
} from "../../src/engine/simulation.ts";
import type { SimEvent } from "../../src/engine/types.ts";
import { LabPhysicsWorld } from "../../src/physics/labPhysics.ts";

describe("LabPhysicsWorld (cannon-es) & new sandbox freedom mechanics", () => {
  it("slides a thrown bottle along the north counter past the aisle and rebounds at the room wall", () => {
    const level = LEVEL_ORGANIC_01;
    const physics = new LabPhysicsWorld(level);
    const bench = level.lab!.benches!.find((b) => b.id === "synth-north")!;
    const synthRoom = level.lab!.rooms!.find((r) => r.id === "synthesis")!;
    physics.spawnDroppedBody(1, {
      x: 4.8,
      y: 0.97,
      z: bench.z,
      vx: 2.5,
      isExtinguisher: false,
      thrown: true,
    });

    let bottle = physics.getDroppedTransform(1)!;
    for (let frame = 0; frame < 30; frame++) {
      const previousX = bottle.x;
      physics.step(1 / 60);
      bottle = physics.getDroppedTransform(1)!;
      expect(bottle.x).toBeGreaterThan(previousX);
      expect(Math.abs(bottle.z - bench.z)).toBeLessThan(0.2);
      expect(Math.abs(bottle.y - 0.97)).toBeLessThan(0.08);
    }
    expect(bottle.x).toBeGreaterThan(5.2);

    // Blow the same bottle off the end of the counter toward the east wall of synthesis room.
    physics.applyDirectionalJet(bottle.x - 0.5, bottle.centerY, bottle.z, 1, 0, 0, 3, 6);
    let furthestX = bottle.x;
    for (let frame = 0; frame < 45; frame++) {
      physics.step(1 / 60);
      bottle = physics.getDroppedTransform(1)!;
      expect(bottle.x).toBeLessThanOrEqual(synthRoom.maxX - 0.14 + 0.01);
      expect(bottle.z).toBeGreaterThanOrEqual(synthRoom.minZ + 0.14 - 0.01);
      furthestX = Math.max(furthestX, bottle.x);
    }
    expect(furthestX).toBeCloseTo(synthRoom.maxX - 0.14);
    expect(bottle.x).toBeLessThan(furthestX);
    physics.dispose();
  });

  it.each([
    { x: -1.3, y: 0, z: 1.4 },
    { x: -3.2, y: 0.97, z: -3.85 },
  ])(
    "keeps gentle placements at their exact pose on a surface at $y until disturbed",
    ({ x, y, z }) => {
      const physics = new LabPhysicsWorld(LEVEL_ORGANIC_01);
      physics.spawnDroppedBody(1, {
        x,
        y,
        z,
        height: 0.22,
        yaw: 0.84,
        isExtinguisher: false,
        thrown: false,
        vx: 0.45,
        vy: 0.15,
        vz: -0.2,
      });
      const placed = physics.getDroppedTransform(1)!;
      expect(placed).toMatchObject({ x, z, speed: 0, sleeping: true, qx: 0, qz: 0 });
      expect(placed.qy).toBeCloseTo(Math.sin(0.42));
      expect(placed.y).toBeCloseTo(y + 0.002, 6);
      for (let i = 0; i < 120; i++) physics.step(1 / 60);
      expect(physics.getDroppedTransform(1)).toEqual(placed);
      physics.applyDirectionalJet(x - 0.6, placed.centerY, z, 1, 0, 0, 2, 1);
      physics.step(1 / 60);
      const moved = physics.getDroppedTransform(1)!;
      expect(moved.sleeping).toBe(false);
      expect(moved.x).toBeGreaterThan(x);
      expect(moved.z).toBeCloseTo(z, 4);
      physics.dispose();
    },
  );

  it("moves the player collider with the feet and leaves props below a jump asleep", () => {
    const physics = new LabPhysicsWorld(LEVEL_ORGANIC_01);
    const pose = { x: -1.0, y: 0, z: 1.5, isExtinguisher: false };
    physics.spawnDroppedBody(1, pose);
    physics.spawnPropBody("floor", { kind: "bottle", x: -1.6, y: 0, z: 1.5 });
    physics.updatePlayerCollider("p1", -1.3, 1.5, 0, 0);

    // The upper bottle is above a floor player's head, in the jumper's path.
    physics.spawnDroppedBody(2, { ...pose, y: 1.6 });
    physics.updatePlayerCollider("p1", -1.3, 1.5, 1, 0, true, 0.97);
    physics.step(1 / 60);
    expect(physics.getDroppedTransform(1)?.sleeping).toBe(true);
    expect(physics.getPropTransform("floor")?.sleeping).toBe(true);
    expect(physics.getDroppedTransform(2)!.x).toBeGreaterThan(pose.x);

    physics.updatePlayerCollider("p1", -1.3, 1.5, 1, 0);
    expect(physics.getDroppedTransform(1)?.sleeping).toBe(false);
    expect(physics.getPropTransform("floor")?.sleeping).toBe(false);
    physics.dispose();
  });

  it("wakes a placed item when brushed or blasted, but leaves it still when walking past", () => {
    const physics = new LabPhysicsWorld(LEVEL_ORGANIC_01);
    const pose = { x: -1.3, y: 0, z: 1.5, isExtinguisher: false };
    physics.spawnDroppedBody(1, pose);
    physics.updatePlayerCollider("p1", -1.9, 1.5, 1, 0);
    physics.step(1 / 60);
    expect(physics.getDroppedTransform(1)?.sleeping).toBe(true);
    physics.updatePlayerCollider("p1", -1.67, 1.5, 1, 0);
    expect(physics.getDroppedTransform(1)?.sleeping).toBe(false);

    physics.spawnDroppedBody(2, { ...pose, x: -0.4 });
    physics.applyRadialImpulse(-1.0, 0.1, 1.5, 2, 2);
    expect(physics.getDroppedTransform(2)?.sleeping).toBe(false);
    expect(physics.getDroppedTransform(2)!.speed).toBeGreaterThan(0);
    physics.dispose();
  });

  it("simulates gravity, floor landing, explosion radial impulse, and clean reset for dropped CO2 extinguisher and knockable lab props", () => {
    const physics = new LabPhysicsWorld(LEVEL_ORGANIC_01);

    // Place stool & dropped extinguisher in open prep-room floor away from partition walls
    physics.spawnPropBody("stool-1", { kind: "stool", x: -1.0, y: 0, z: 1.4 });
    physics.spawnDroppedBody(1, {
      x: -2.0,
      y: 1.1,
      z: 1.4,
      vx: 2.0,
      vy: 1.8,
      vz: 0.2,
      isExtinguisher: true,
      thrown: true,
    });

    for (let i = 0; i < 90; i++) {
      physics.step(1 / 60);
    }

    const landed = physics.getDroppedTransform(1);
    expect(landed).not.toBeNull();
    expect(landed!.x).toBeGreaterThan(-1.5);
    expect(landed!.y).toBeLessThan(0.35); // Settled down onto floor!

    // Explosion blast near the stool wakes & launches it outward
    const stoolBefore = physics.getPropTransform("stool-1")!;
    physics.applyRadialImpulse(-1.4, 0.5, 1.4, 4.0, 12.0);
    for (let i = 0; i < 30; i++) {
      physics.step(1 / 60);
    }
    const stoolAfter = physics.getPropTransform("stool-1")!;
    expect(Math.hypot(stoolAfter.x - stoolBefore.x, stoolAfter.z - stoolBefore.z)).toBeGreaterThan(
      0.2,
    );

    // Reset restores props to rest pose and clears dropped bodies
    physics.reset();
    expect(physics.getDroppedIds()).toHaveLength(0);
    const stoolReset = physics.getPropTransform("stool-1")!;
    expect(stoolReset.x).toBeCloseTo(-1.0, 2);
    expect(stoolReset.z).toBeCloseTo(1.4, 2);
    physics.dispose();
  });

  it("supports source decanting animation event, freely placing/heaving CO2 extinguisher anywhere, and picking it back up", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;

    // 1. Source reagent decanting
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "crude", events);
    expect(p1.hand).toBe("crude");
    expect(p1.decanting).not.toBeNull();
    expect(events.some((e) => e.type === "sourceDecant" && e.item === "crude")).toBe(true);

    // Drop crude gently anywhere on the floor
    expect(dropHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, events, false)).toBe(true);
    expect(p1.hand).toBe("");
    expect(world.droppedItems).toHaveLength(1);
    expect(world.droppedItems[0]?.item).toBe("crude");

    // Pick up CO2 extinguisher and heave it via F (throwHeldItem)
    p1.x = 5.25;
    p1.y = 1.05;
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extinguisher", events);
    expect(p1.hand).toBe(EXTINGUISHER_ITEM_ID);

    p1.x = -1.3;
    p1.y = 1.6;
    p1.face = 6; // west
    expect(throwHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, events)).toBe(true);
    expect(p1.hand).toBe("");
    const extDropped = world.droppedItems.find((d) => d.isExtinguisher);
    expect(extDropped).toBeDefined();
    expect(events.some((e) => e.type === "itemDropped" && e.isExtinguisher && e.thrown)).toBe(true);

    // Walk next to dropped extinguisher and pick it right back up with interact
    p1.x = extDropped!.x;
    p1.y = extDropped!.y;
    const pickupEvents: SimEvent[] = [];
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "", pickupEvents);
    expect(p1.hand).toBe(EXTINGUISHER_ITEM_ID);
    expect(
      pickupEvents.some((e) => e.type === "itemPickedUp" && e.item === EXTINGUISHER_ITEM_ID),
    ).toBe(true);
  });

  it("makes researchers slip & fall when dashing across wet spills or cryo ice, flinging held glassware", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.hand = "amber";
    p1.x = -1.3;
    p1.y = 1.6;
    world.spills.push({
      id: ++world.spillSeq,
      stationId: "rotavap",
      x: -1.3,
      y: 1.6,
      radius: 1.0,
      color: "#d98218",
      remaining: 180,
    });

    // Dash over the wet spill -> slips, falls, and flings held flask!
    const slipEvents = stepWorld(
      world,
      LEVEL_ORGANIC_01,
      ORGANIC_DISCIPLINE,
      {
        p1: {
          moveX: -1,
          moveY: 0,
          interactPressed: false,
          interactHeld: false,
          interactReleased: false,
          dashPressed: true,
        },
      },
      1 / 60,
    );

    expect(p1.slipTimer).toBeGreaterThan(0.8);
    expect(p1.hand).toBe(""); // Flung out of hand!
    expect(world.thrownItems.length).toBeGreaterThanOrEqual(1);
    expect(world.slipCount).toBe(1);
    expect(slipEvents.some((e) => e.type === "playerSlipped" && e.reason === "spill")).toBe(true);

    // Also verify cryo ice slip in Bay 02 cryo_lab on dash
    const iceWorld = createWorld(LEVEL_INORGANIC_02, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(iceWorld, []);
    const ip1 = iceWorld.players[0]!;
    ip1.x = 4.5;
    ip1.y = 1.0;
    const iceEvents = stepWorld(
      iceWorld,
      LEVEL_INORGANIC_02,
      ORGANIC_DISCIPLINE,
      {
        p1: {
          moveX: 1,
          moveY: 0,
          interactPressed: false,
          interactHeld: false,
          interactReleased: false,
          dashPressed: true,
        },
      },
      1 / 60,
    );
    expect(ip1.slipTimer).toBeGreaterThan(0.8);
    expect(iceEvents.some((e) => e.type === "playerSlipped" && e.reason === "ice")).toBe(true);
  });

  it("ignores non-finite dt/impulses and never lets dropped items sink below the floor or drop inside solid partitions", () => {
    const physics = new LabPhysicsWorld(LEVEL_INORGANIC_02);
    physics.spawnDroppedBody(10, {
      x: 0.4,
      y: 0.6,
      z: 0.8,
      isExtinguisher: true,
    });
    // Non-finite inputs must not corrupt accumulator or produce NaN positions
    physics.step(Number.NaN);
    physics.step(-0.5);
    physics.applyRadialImpulse(0.4, 0.5, 0.8, 0, 12);
    physics.applyRadialImpulse(0.4, 0.5, 0.8, -2, Number.NaN);
    physics.applyDirectionalJet(0, 0.5, 0, 1, 0, 0, 0, 10);

    for (let i = 0; i < 60; i++) {
      physics.step(1 / 60);
    }
    const tf = physics.getDroppedTransform(10);
    expect(tf).not.toBeNull();
    expect(Number.isFinite(tf!.x)).toBe(true);
    expect(Number.isFinite(tf!.centerY)).toBe(true);
    expect(tf!.centerY).toBeGreaterThanOrEqual(0.25);
    physics.dispose();

    // Dropping right against Bay 02's solid west-wall-south partition wall (x = -2.4, z = 3.05) must NOT put item inside partition or on phantom bench
    const world = createWorld(LEVEL_INORGANIC_02, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.x = -3.05;
    p1.y = 3.05;
    p1.face = 2; // east toward solid west-wall-south partition wall at x = -2.4
    p1.hand = EXTINGUISHER_ITEM_ID;
    const dropEvents: SimEvent[] = [];
    expect(dropHeldItem(world, LEVEL_INORGANIC_02, ORGANIC_DISCIPLINE, p1, dropEvents, false)).toBe(
      true,
    );
    const dropped = world.droppedItems[0]!;
    expect(dropped.onBench).toBe(false);
    expect(dropped.z).toBeLessThan(0.5);
    expect(dropped.x).toBeLessThan(-2.55);
  });

  it("enforces L-shaped multi-room outer bounds, void colliders, and extended partition kinds/heights in LabPhysicsWorld", () => {
    const multiRoomLevel = {
      ...LEVEL_ORGANIC_01,
      id: "multi-room-physics",
      lab: {
        layout: "scifi" as const,
        rooms: [
          {
            id: "west-prep",
            name: "前处理室",
            minX: -6,
            maxX: 0,
            minZ: -4,
            maxZ: 4,
            height: 3.8,
            role: "prep" as const,
          },
          {
            id: "east-wing",
            name: "东翼分析室",
            minX: 0,
            maxX: 6,
            minZ: 0,
            maxZ: 4,
            height: 4.5,
            role: "nmr-shield" as const,
          },
        ],
        portals: [
          {
            id: "door-main",
            x: 0,
            z: 2,
            orientation: "z" as const,
            width: 1.6,
            kind: "mag-shield" as const,
            fromRoom: "west-prep",
            toRoom: "east-wing",
          },
        ],
        partitions: [
          {
            id: "shield-wall",
            x: 2.5,
            z: 2,
            w: 0.24,
            d: 2.4,
            kind: "shielded" as const,
            height: 3.6,
          },
        ],
        benches: [],
        positions: {},
      },
    };

    const physics = new LabPhysicsWorld(multiRoomLevel);
    // Throw an item from east-wing north toward the exterior L-notch (x=3, z<0) -> must bounce back into z>=0!
    physics.spawnDroppedBody(1, {
      x: 3.0,
      y: 0.5,
      z: 0.8,
      vx: 0,
      vy: 0.4,
      vz: -5.5,
      isExtinguisher: false,
      thrown: true,
    });
    for (let i = 0; i < 45; i++) {
      physics.step(1 / 60);
    }
    const afterNotch = physics.getDroppedTransform(1)!;
    expect(afterNotch.z).toBeGreaterThanOrEqual(-0.08);

    // Throw an item east into the shielded partition at x=2.5 -> must stay on west side of x=2.5
    physics.spawnDroppedBody(2, {
      x: 1.6,
      y: 0.8,
      z: 2.0,
      vx: 5.0,
      vy: 0.5,
      vz: 0,
      isExtinguisher: false,
      thrown: true,
    });
    for (let i = 0; i < 45; i++) {
      physics.step(1 / 60);
    }
    const afterShield = physics.getDroppedTransform(2)!;
    expect(afterShield.x).toBeLessThan(2.5);
    physics.dispose();
  });
});
