import { describe, expect, it } from "vite-plus/test";
import { getDiscipline } from "../../src/content/disciplines/index.ts";
import { INORGANIC_DISCIPLINE } from "../../src/content/disciplines/inorganic.ts";
import { ORGANIC_DISCIPLINE } from "../../src/content/disciplines/organic.ts";
import { LEVELS } from "../../src/content/levels/index.ts";
import { LEVEL_INORGANIC_02 } from "../../src/content/levels/inorganic-02.ts";
import { LEVEL_ORGANIC_01 } from "../../src/content/levels/organic-01.ts";
import { getPropManual, getStationManual, PROP_MANUAL_IDS } from "../../src/content/manuals.ts";
import { damagePlayer, decontaminatePlayer, triggerHazard } from "../../src/engine/hazards.ts";
import {
  EXTINGUISHER_ITEM_ID,
  commandWalkToFloor,
  computeGuidance,
  createWorld,
  dropHeldItem,
  emptyInput,
  hitsBenchCabinet,
  interactAtStation,
  pickupDroppedItemById,
  restockSourceStation,
  rinseAtSink,
  startWorld,
  stepWorld,
  surfaceHeightAt,
  syncDroppedItemPosition,
  throwHeldItem,
  triggerJumpOrClimb,
} from "../../src/engine/simulation.ts";
import type { SimEvent } from "../../src/engine/types.ts";

describe("finite reagent stock mechanics", () => {
  it("decrements source stock on pickup, blocks at 0, supports return and explicit restock", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    const crudeStation = world.stations.crude!;
    expect(crudeStation.maxStock).toBe(6);
    expect(crudeStation.stock).toBe(6);

    // Take 1 bottle -> stock 5, then return unused bottle -> stock 6
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "crude", events);
    expect(p1.hand).toBe("crude");
    expect(crudeStation.stock).toBe(5);

    const returnEvents: SimEvent[] = [];
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "crude", returnEvents);
    expect(p1.hand).toBe("");
    expect(crudeStation.stock).toBe(6);
    expect(returnEvents.some((e) => e.type === "sound" && e.sfx === "put")).toBe(true);

    // Drain all 6 bottles
    for (let remaining = 5; remaining >= 0; remaining--) {
      interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "crude", events);
      expect(p1.hand).toBe("crude");
      expect(crudeStation.stock).toBe(remaining);
      // Dispose into bin so hand is empty for next bottle
      interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "bin", events);
      expect(p1.hand).toBe("");
    }

    // Attempt to pick up at 0 stock -> refused, no item dispensed
    const depletedEvents: SimEvent[] = [];
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "crude", depletedEvents);
    expect(p1.hand).toBe("");
    expect(crudeStation.stock).toBe(0);
    expect(depletedEvents.some((e) => e.type === "sound" && e.sfx === "bad")).toBe(true);
    expect(
      depletedEvents.some(
        (e) => e.type === "message" && e.text.includes("已用完") && e.text.includes("补领"),
      ),
    ).toBe(true);

    // Restock explicitly back to maxStock
    const restockEvents: SimEvent[] = [];
    expect(
      restockSourceStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, "crude", restockEvents),
    ).toBe(true);
    expect(crudeStation.stock).toBe(6);
    expect(
      restockEvents.some(
        (e) => e.type === "sourceRestocked" && e.stationId === "crude" && e.stock === 6,
      ),
    ).toBe(true);

    // Restocking when already full or on a non-source station returns false
    expect(restockSourceStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, "crude", [])).toBe(
      false,
    );
    expect(restockSourceStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, "rotavap", [])).toBe(
      false,
    );
  });
});

describe("precision targeted placement and pickup", () => {
  it("places held item at exact PlacementTarget coordinates with zero gentle velocity", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.x = -3.8;
    p1.y = -2.85;
    p1.hand = "amber";

    // Target a perimeter prep-north benchtop spot
    const target = {
      x: -3.2,
      y: -3.55,
      z: 0.97,
      onBench: true,
      yaw: 1.25,
    };
    const events: SimEvent[] = [];
    expect(
      dropHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, events, false, target),
    ).toBe(true);

    expect(p1.hand).toBe("");
    expect(world.droppedItems).toHaveLength(1);
    const placed = world.droppedItems[0]!;
    expect(placed.x).toBeCloseTo(target.x, 5);
    expect(placed.y).toBeCloseTo(target.y, 5);
    expect(placed.z).toBeCloseTo(target.z, 5);
    expect(placed.yaw).toBeCloseTo(target.yaw, 5);
    expect(placed.onBench).toBe(true);

    const dropEvt = events.find((e) => e.type === "itemDropped");
    expect(dropEvt).toBeDefined();
    if (dropEvt?.type === "itemDropped") {
      expect(dropEvt.vx).toBe(0);
      expect(dropEvt.vy).toBe(0);
      expect(dropEvt.vz).toBe(0);
      expect(dropEvt.thrown).toBe(false);
    }

    // Out-of-reach target (> 2.45m) is rejected without consuming hand
    p1.hand = "catalyst";
    const farEvents: SimEvent[] = [];
    expect(
      dropHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, farEvents, false, {
        x: 3.5,
        y: 1.0,
        z: 0.12,
        onBench: false,
      }),
    ).toBe(false);
    expect(p1.hand).toBe("catalyst");

    // Fallback gentle placement without explicit target also emits zero velocity
    const fallbackEvents: SimEvent[] = [];
    expect(
      dropHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, fallbackEvents, false),
    ).toBe(true);
    const fbEvt = fallbackEvents.find((e) => e.type === "itemDropped");
    expect(fbEvt?.type).toBe("itemDropped");
    if (fbEvt?.type === "itemDropped") {
      expect(fbEvt.vx).toBe(0);
      expect(fbEvt.vy).toBe(0);
      expect(fbEvt.vz).toBe(0);
    }
  });

  it("rejects placement inside solid partitions in split-kiln bay", () => {
    const world = createWorld(LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.x = -3.2;
    p1.y = 3.05;
    p1.hand = "precursor";

    // west-wall-south is solid refractory at x=-2.4, z=3.05
    expect(
      dropHeldItem(world, LEVEL_INORGANIC_02, INORGANIC_DISCIPLINE, p1, [], false, {
        x: -2.4,
        y: 3.05,
        z: 0.97,
        onBench: true,
      }),
    ).toBe(false);
    expect(p1.hand).toBe("precursor");
  });

  it("picks up the exact targeted item among multiple closely spaced bench items via pickupDroppedItemById and stepWorld", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.x = -3.8;
    p1.y = -2.85;

    // Place 3 different items tightly spaced along the prep-north benchtop
    p1.hand = "crude";
    expect(
      dropHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, [], false, {
        x: -4.02,
        y: -3.55,
        z: 0.97,
        onBench: true,
      }),
    ).toBe(true);
    p1.hand = "catalyst";
    expect(
      dropHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, [], false, {
        x: -3.8,
        y: -3.55,
        z: 0.97,
        onBench: true,
      }),
    ).toBe(true);
    p1.hand = "amber";
    expect(
      dropHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, [], false, {
        x: -3.56,
        y: -3.55,
        z: 0.97,
        onBench: true,
      }),
    ).toBe(true);

    expect(world.droppedItems).toHaveLength(3);
    const amberEntry = world.droppedItems.find((d) => d.item === "amber")!;
    const crudeEntry = world.droppedItems.find((d) => d.item === "crude")!;

    // Even though catalyst is directly centered in front of player (closest), targeting amber picks up amber!
    const pickEvents: SimEvent[] = [];
    expect(pickupDroppedItemById(world, ORGANIC_DISCIPLINE, p1, amberEntry.id, pickEvents)).toBe(
      true,
    );
    expect(p1.hand).toBe("amber");
    expect(world.droppedItems.map((d) => d.item)).toEqual(["crude", "catalyst"]);

    // Put amber back via stepWorld with dropTarget, then target crude via stepWorld pickupDroppedId
    stepWorld(
      world,
      LEVEL_ORGANIC_01,
      ORGANIC_DISCIPLINE,
      {
        p1: {
          moveX: 0,
          moveY: 0,
          interactPressed: false,
          interactHeld: false,
          interactReleased: false,
          dashPressed: false,
          dropPressed: true,
          dropTarget: { x: -3.3, y: -3.55, z: 0.97, onBench: true, yaw: 0.5 },
        },
      },
      1 / 60,
    );
    expect(p1.hand).toBe("");
    const placedViaStep = world.droppedItems.find((d) => d.item === "amber")!;
    expect(placedViaStep.x).toBeCloseTo(-3.3, 5);
    expect(placedViaStep.yaw).toBeCloseTo(0.5, 5);

    stepWorld(
      world,
      LEVEL_ORGANIC_01,
      ORGANIC_DISCIPLINE,
      {
        p1: {
          moveX: 0,
          moveY: 0,
          interactPressed: true,
          interactHeld: false,
          interactReleased: false,
          dashPressed: false,
          pickupDroppedId: crudeEntry.id,
        },
      },
      1 / 60,
    );
    expect(p1.hand).toBe("crude");

    // Out-of-reach targeted pickup (> 1.85m) returns false
    p1.hand = "";
    p1.x = -1.3;
    p1.y = 1.6;
    const catalystEntry = world.droppedItems.find((d) => d.item === "catalyst")!;
    expect(pickupDroppedItemById(world, ORGANIC_DISCIPLINE, p1, catalystEntry.id, [])).toBe(false);
  });
});

describe("instrument manual catalog", () => {
  it("provides accurate, non-empty manuals for every station across all 4 levels with zero RMB assetValue", () => {
    for (const level of LEVELS) {
      const discipline = getDiscipline(level.disciplineId)!;
      const world = createWorld(level, discipline);

      for (const spec of level.stations) {
        const stationState = world.stations[spec.id];
        const manual = getStationManual(spec, discipline, stationState);
        expect(manual.id).toBe(`station:${spec.id}`);
        expect(manual.title.length).toBeGreaterThan(0);
        expect(manual.subtitle.length).toBeGreaterThan(0);
        expect(manual.category.length).toBeGreaterThan(0);
        expect(manual.summary.length).toBeGreaterThan(10);
        expect(manual.steps.length).toBeGreaterThanOrEqual(2);
        expect(manual.assetValue).toBeUndefined();

        if (spec.kind === "processor") {
          expect(manual.category).toBe("精密处理仪器");
          expect(manual.recipes?.length ?? 0).toBeGreaterThanOrEqual(1);
          expect(manual.hazards?.length ?? 0).toBeGreaterThanOrEqual(1);
          const expectedStationHazards = discipline.hazards.filter(
            (h) => h.trigger.stationType === spec.stationType,
          );
          for (const h of expectedStationHazards) {
            expect(manual.hazards?.some((mh) => mh.name === h.name)).toBe(true);
          }
        } else if (spec.kind === "source") {
          expect(manual.category).toBe("试剂耗材台");
          expect(manual.stockInfo).toEqual({
            stock: stationState?.stock,
            maxStock: stationState?.maxStock,
          });
        } else if (spec.kind === "extinguisher") {
          expect(manual.stockInfo).toEqual({ stock: 1, maxStock: 1 });
        } else if (spec.kind === "sand_bucket") {
          expect(manual.stockInfo).toEqual({
            stock: stationState?.stock,
            maxStock: stationState?.maxStock,
          });
        } else if (spec.kind === "safety_control") {
          expect(manual.category).toBe("安全设施");
        }

        // Compact UI-first fields present on every station manual
        expect(manual.brief.length).toBeGreaterThan(0);
        expect(manual.brief.length).toBeLessThanOrEqual(22);
        expect(manual.actionBadge.key.length).toBeGreaterThan(0);
        expect(manual.actionBadge.text.length).toBeGreaterThan(0);
        if (spec.kind === "processor") {
          expect(manual.ioFlows?.length ?? 0).toBeGreaterThanOrEqual(1);
          expect(manual.warnings?.length ?? 0).toBeGreaterThanOrEqual(1);
        }
      }
    }
  });

  it("provides complete manuals for all 10 room prop IDs and graceful fallback for unknown IDs", () => {
    const requiredPropIds = [
      "lab_sink",
      "analytical_balance",
      "fume_hood",
      "refrigerator",
      "ult_freezer",
      "biosafety_cabinet",
      "co2_incubator",
      "plate_hotel",
      "gas_cylinder",
      "fire_sand_bucket",
    ];

    for (const propId of requiredPropIds) {
      expect(PROP_MANUAL_IDS).toContain(propId);
      const manual = getPropManual(propId);
      expect(manual.id).toBe(`prop:${propId}`);
      expect(manual.title.length).toBeGreaterThan(0);
      expect(manual.brief.length).toBeGreaterThan(0);
      expect(manual.brief.length).toBeLessThanOrEqual(22);
      expect(manual.actionBadge.key.length).toBeGreaterThan(0);
      expect(manual.summary.length).toBeGreaterThan(15);
      expect(manual.steps.length).toBeGreaterThanOrEqual(3);
      expect(manual.assetValue).toBeUndefined();
    }

    const sinkManual = getPropManual("lab_sink");
    expect(sinkManual.title).toContain("水槽");
    expect(sinkManual.summary).toContain("门口");
    expect(sinkManual.canRinse).toBe(true);

    const fallback = getPropManual("custom_device", "自定义测试仪");
    expect(fallback.title).toBe("自定义测试仪");
    expect(fallback.brief.length).toBeGreaterThan(0);
    expect(fallback.steps.length).toBeGreaterThanOrEqual(1);
  });
});

describe("finite single fire extinguisher", () => {
  it("starts at 1/1, refuses empty cabinet, guides to dropped extinguisher, never evicts it, and restores 1/1 on return", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "coop-local" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const [p1, p2] = world.players as [
      (typeof world.players)[number],
      (typeof world.players)[number],
    ];
    const extStation = world.stations.extinguisher!;
    expect(extStation.maxStock).toBe(1);
    expect(extStation.stock).toBe(1);

    // P1 takes the single extinguisher -> stock drops to 0/1
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extinguisher", events);
    expect(p1.hand).toBe(EXTINGUISHER_ITEM_ID);
    expect(extStation.stock).toBe(0);

    // P2 tries to take from empty cabinet while P1 holds it -> refused with teammate message
    const p2Events: SimEvent[] = [];
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2, "extinguisher", p2Events);
    expect(p2.hand).toBe("");
    expect(extStation.stock).toBe(0);
    expect(p2Events.some((e) => e.type === "sound" && e.sfx === "bad")).toBe(true);
    expect(p2Events.some((e) => e.type === "message" && e.text.includes("队友手中"))).toBe(true);

    // P1 walks away and drops extinguisher in open floor -> cabinet stays 0/1
    p1.x = -1.5;
    p1.y = 1.2;
    expect(dropHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, events, false)).toBe(true);
    expect(extStation.stock).toBe(0);
    expect(world.droppedItems.some((d) => d.isExtinguisher)).toBe(true);

    // Walking back to the empty cabinet now tells player to retrieve dropped extinguisher
    p1.x = 5.25;
    p1.y = 1.05;
    const droppedRefuseEvents: SimEvent[] = [];
    interactAtStation(
      world,
      LEVEL_ORGANIC_01,
      ORGANIC_DISCIPLINE,
      p1,
      "extinguisher",
      droppedRefuseEvents,
    );
    expect(p1.hand).toBe("");
    expect(
      droppedRefuseEvents.some((e) => e.type === "message" && e.text.includes("场内的 CO₂ 灭火器")),
    ).toBe(true);

    // When a fire is active and cabinet is empty while extinguisher is on the ground, guidance directs retrieval
    world.stations.rotavap!.onFire = true;
    const guide = computeGuidance(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE);
    expect(guide.text).toContain("灭火器柜已空");
    expect(guide.text).toContain("捡回");
    world.stations.rotavap!.onFire = false;

    // Dropping 26 other items (exceeding 24-item cap) must NEVER evict the dropped extinguisher
    for (let i = 0; i < 26; i++) {
      p1.hand = "crude";
      dropHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, [], false);
    }
    expect(world.droppedItems.length).toBeLessThanOrEqual(24);
    const extDropped = world.droppedItems.find((d) => d.isExtinguisher);
    expect(extDropped).toBeDefined();

    // Pick up dropped extinguisher and return it to cabinet -> stock restored to 1/1
    p1.x = extDropped!.x;
    p1.y = extDropped!.y;
    expect(pickupDroppedItemById(world, ORGANIC_DISCIPLINE, p1, extDropped!.id, [])).toBe(true);
    expect(p1.hand).toBe(EXTINGUISHER_ITEM_ID);

    const retEvents: SimEvent[] = [];
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extinguisher", retEvents);
    expect(p1.hand).toBe("");
    expect(extStation.stock).toBe(1);
    expect(retEvents.some((e) => e.type === "message" && e.text.includes("已归位"))).toBe(true);

    // Manual stockInfo reflects live stock
    const extSpec = LEVEL_ORGANIC_01.stations.find((s) => s.id === "extinguisher")!;
    expect(getStationManual(extSpec, ORGANIC_DISCIPLINE, extStation).stockInfo).toEqual({
      stock: 1,
      maxStock: 1,
    });
  });
});

describe("player HP, burn/toxic damage, rinse healing, and emergency revive", () => {
  it("applies burn HP damage on fire, toxic damage on spill/long hold, clears via rinseAtSink, and revives cleanly at 0 HP", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);
    const p1 = world.players[0]!;
    expect(p1.hp).toBe(100);
    expect(p1.maxHp).toBe(100);

    // Flash fire at photoreactor inflicts immediate burn HP damage + burnTimer DoT
    p1.x = 5.25;
    p1.y = -2.35;
    p1.hand = "amber";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "photoreactor", events);
    expect(p1.hp).toBeLessThan(100);
    expect(p1.hp).toBe(84);
    expect(p1.burnTimer).toBeGreaterThanOrEqual(3.0);
    expect(events.some((e) => e.type === "playerDamaged" && e.kind === "burn")).toBe(true);

    // Step 1.1s -> burn DoT ticks reduce HP further
    const hpAfterFire = p1.hp;
    for (let i = 0; i < 66; i++) {
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60);
    }
    expect(p1.hp).toBeLessThan(hpAfterFire);

    // Rinsing at sink clears burn/toxic and heals back to 100%
    const healEvents: SimEvent[] = [];
    expect(rinseAtSink(world, p1, healEvents)).toBe(true);
    expect(p1.hp).toBe(100);
    expect(p1.burnTimer).toBe(0);
    expect(p1.toxicTimer).toBe(0);
    expect(healEvents.some((e) => e.type === "playerHealed")).toBe(true);
    // Rinsing when already healthy returns false
    expect(decontaminatePlayer(world, p1, "noop", [])).toBe(false);

    // Standing in a floor spill applies toxic status & toxic DoT
    world.stations.photoreactor!.onFire = false;
    p1.stun = 0;
    const spill = world.spills[0]!;
    p1.x = spill.x;
    p1.y = spill.y;
    const spillEvents: SimEvent[] = [];
    for (let i = 0; i < 45; i++) {
      spillEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60));
    }
    expect(p1.toxicTimer).toBeGreaterThan(0);
    expect(p1.hp).toBeLessThan(100);
    expect(spillEvents.some((e) => e.type === "playerDamaged" && e.kind === "toxic")).toBe(true);

    // Move away from spill, heal, then hold a toxic reagent for > 10s -> triggers fume toxic damage
    p1.x = -1.3;
    p1.y = 1.6;
    rinseAtSink(world, p1, []);
    p1.hand = "crude"; // toxic: true
    const holdEvents: SimEvent[] = [];
    for (let i = 0; i < 11 * 60; i++) {
      holdEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60));
    }
    expect(p1.toxicHoldSeconds).toBeGreaterThanOrEqual(10);
    expect(p1.hp).toBeLessThan(100);
    expect(holdEvents.some((e) => e.type === "message" && e.text.includes("有毒试剂挥发气"))).toBe(
      true,
    );

    // Treatment immobilizes the player and drops the extinguisher at the injury site.
    p1.hand = EXTINGUISHER_ITEM_ID;
    p1.x = -1.3;
    p1.y = 1.6;
    p1.z = 0.97;
    const downEvents: SimEvent[] = [];
    const pointsBefore = world.alertPoints;
    damagePlayer(world, LEVEL_ORGANIC_01, p1, 200, "burn", "测试致死灼烧", downEvents);
    expect(world.injuryCount).toBe(1);
    expect(world.alertPoints).toBe(pointsBefore + 25);
    expect(world.damageCost).toBe(0);
    expect(p1).toMatchObject({
      hp: 0,
      recoveringTimer: 2.8,
      recoveringReason: "burn",
      hand: "",
      x: -1.3,
      y: 1.6,
      z: 0.97,
      vz: 0,
    });
    expect(world.droppedItems.some((d) => d.isExtinguisher)).toBe(true);
    expect(downEvents.some((e) => e.type === "playerDowned" && e.kind === "burn")).toBe(true);
    const input = { p1: { ...emptyInput(), moveX: 1, interactPressed: true, jumpPressed: true } };
    for (let i = 0; i < 84; i++) {
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, input, 1 / 60);
    }
    damagePlayer(world, LEVEL_ORGANIC_01, p1, 200, "toxic", "重复受伤", downEvents);
    expect(rinseAtSink(world, p1, [])).toBe(false);
    expect(triggerJumpOrClimb(world, LEVEL_ORGANIC_01, p1, [])).toBe(false);
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "crude", []);
    expect(p1).toMatchObject({ hp: 50, hand: "", x: -1.3, y: 1.6, z: 0.97, vz: 0, walk: 0 });
    expect(world.injuryCount).toBe(1);
    for (let i = 84; i < 174; i++) {
      downEvents.push(...stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60));
    }
    expect(p1).toMatchObject({
      hp: 100,
      recoveringTimer: 0,
      recoveringReason: "",
      x: -1.3,
      y: 1.6,
    });
    expect(downEvents.filter((e) => e.type === "playerHealed")).toMatchObject([
      { reason: "紧急医疗救治完成", hp: 100 },
    ]);
  });

  it("cancels a vault on injury and finishes treatment on the surface directly underneath", () => {
    const level = LEVEL_ORGANIC_01;
    const world = createWorld(level, ORGANIC_DISCIPLINE);
    startWorld(world, []);
    const player = world.players[0]!;
    // Facing north toward prep-north bench (south edge -3.2)
    Object.assign(player, { x: -3.8, y: -2.95, face: 4 });
    expect(triggerJumpOrClimb(world, level, player, [])).toBe(true);
    stepWorld(world, level, ORGANIC_DISCIPLINE, {}, 0.05);
    const { x, y, z } = player;
    expect(z).toBeGreaterThan(0);
    expect(z).toBeLessThan(0.97);
    damagePlayer(world, level, player, 100, "burn", "测试", []);
    stepWorld(world, level, ORGANIC_DISCIPLINE, {}, 1.4);
    expect(player).toMatchObject({ x, y, z, hp: 50, climbing: 0, climbFrom: null, climbTo: null });
    stepWorld(world, level, ORGANIC_DISCIPLINE, {}, 1.4);
    expect(player).toMatchObject({ x, y, z: 0.97, hp: 100, recoveringTimer: 0 });
  });

  it.each(["fire", "spill"])("moves to spawn only at the end of treatment near a %s", (kind) => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE);
    startWorld(world, []);
    const player = world.players[0]!;
    player.x = 3.4;
    player.y = -2.0;
    if (kind === "fire") world.stations.rotavap!.onFire = true;
    else
      world.spills.push({
        id: 1,
        stationId: "rotavap",
        x: 3.4,
        y: -1.6,
        radius: 0.8,
        color: "#abc",
        remaining: 10,
      });
    damagePlayer(world, LEVEL_ORGANIC_01, player, 100, "toxic", "测试", []);
    stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 2.7);
    expect(player.y).toBe(-2.0);
    stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 0.11);
    expect(player).toMatchObject({ ...LEVEL_ORGANIC_01.spawns.p1, z: 0, hp: 100 });
  });
});

describe("player jump, bench climbing, and benchtop-sliding throws", () => {
  it("jumps vertically with gravity landing and climbs onto adjacent 0.97m benchtops to walk across them", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.x = -1.3;
    p1.y = 1.6;
    p1.face = 0; // open floor ahead

    // Normal vertical jump on open floor
    const jumpEvents: SimEvent[] = [];
    expect(triggerJumpOrClimb(world, LEVEL_ORGANIC_01, p1, jumpEvents)).toBe(true);
    expect(p1.vz).toBeGreaterThan(5);
    let maxZ = 0;
    for (let i = 0; i < 60; i++) {
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60);
      maxZ = Math.max(maxZ, p1.z);
    }
    expect(maxZ).toBeGreaterThan(0.95);
    expect(p1.z).toBe(0);
    expect(p1.vz).toBe(0);

    // Mantle/climb onto prep-north bench (south edge at z = -3.85 + 0.65 = -3.2)
    p1.x = -4.2;
    p1.y = -2.85;
    p1.face = 4; // north (-Y)
    const climbEvents: SimEvent[] = [];
    expect(triggerJumpOrClimb(world, LEVEL_ORGANIC_01, p1, climbEvents)).toBe(true);
    expect(p1).toMatchObject({ climbing: 0.22, y: -2.85, z: 0, vz: 0 });
    const opposite = { p1: { ...emptyInput(), moveY: 1, dashPressed: true } };
    stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, opposite, 0.11);
    expect(p1.y).toBeCloseTo(-2.85 - 0.55 * 0.75);
    expect(p1.z).toBeCloseTo(0.97 * 0.75 + 0.14);
    expect(p1.z).toBeGreaterThan(0);
    expect(p1.z).toBeLessThan(0.97);
    stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, opposite, 0.11);
    expect(p1).toMatchObject({
      climbing: 0,
      climbFrom: null,
      climbTo: null,
      climbDuration: 0,
      z: 0.97,
      vz: 0,
    });
    expect(p1.y).toBeCloseTo(-3.4);
    expect(surfaceHeightAt(LEVEL_ORGANIC_01, p1.x, p1.y)).toBeCloseTo(0.97, 2);

    // Walk east along prep-north benchtop staying elevated on 0.97m counter
    for (let i = 0; i < 30; i++) {
      stepWorld(
        world,
        LEVEL_ORGANIC_01,
        ORGANIC_DISCIPLINE,
        { p1: { ...emptyInput(), moveX: 1 } },
        1 / 60,
      );
    }
    expect(p1.z).toBeCloseTo(0.97, 2);
    expect(p1.x).toBeGreaterThan(-2.5);
  });

  it("keeps all station docks clear of padded cabinets, including rotated benches", () => {
    for (const level of LEVELS) {
      for (const station of level.stations) {
        for (const [x, y] of station.docks) {
          expect(hitsBenchCabinet(level, x, y), level.id + "/" + station.id).toBe(false);
        }
      }
    }
    // Rotated prep-west bench sits at x=-6.55, z=-0.1, w=5.0, d=1.3 -> Z=[-2.6, 2.4]
    expect(hitsBenchCabinet(LEVEL_ORGANIC_01, -6.55, 1.5)).toBe(true);
  });

  it("jumps in place when facing the corner walls", () => {
    const level = LEVEL_ORGANIC_01;
    const world = createWorld(level, ORGANIC_DISCIPLINE);
    startWorld(world, []);
    const player = world.players[0]!;
    Object.assign(player, { x: -7.25, y: -4.85, face: 5 });
    expect(triggerJumpOrClimb(world, level, player, [])).toBe(true);
    expect(player).toMatchObject({ x: -7.25, y: -4.85, z: 0, vz: 6.3, climbing: 0 });
  });

  it("keeps blast victims and their dropped gear on their side of a perimeter cabinet", () => {
    const level = LEVEL_ORGANIC_01;
    const world = createWorld(level, ORGANIC_DISCIPLINE, { controlMode: "coop-local" });
    startWorld(world, []);
    const outside = world.players[0]!;
    const inside = world.players[1]!;
    // prep-north bench spans Z=[-4.5, -3.2], crude dock at (-5.1, -2.85), room north wall -5.2
    Object.assign(outside, { x: -5.1, y: -4.72, hp: 1, hand: EXTINGUISHER_ITEM_ID });
    Object.assign(inside, { x: -5.1, y: -2.75 });
    const source = level.stations.find((s) => s.id === "crude")!;
    const blast = {
      ...ORGANIC_DISCIPLINE.hazards.find((h) => h.startsFire)!,
      effect: "explosion" as const,
      knockbackRadius: 3,
      stunSeconds: 0.9,
    };
    triggerHazard(world, level, world.stations.crude!, source, blast, []);
    expect(outside.y).toBeCloseTo(-4.85);
    expect(outside.hp).toBe(0);
    expect(world.droppedItems).toMatchObject([{ y: outside.y, isExtinguisher: true }]);
    expect(inside.y).toBeGreaterThan(-3.04);
    expect(hitsBenchCabinet(level, inside.x, inside.y)).toBe(false);
  });

  it("lands, walks, slides and follows floor clicks in the corridor behind the north bench", () => {
    const level = LEVEL_ORGANIC_01;
    const world = createWorld(level, ORGANIC_DISCIPLINE);
    startWorld(world, []);
    const player = world.players[0]!;
    // Start on prep-north bench (Z=[-4.5, -3.2]) and jump north into behind-bench corridor (Z=[-4.85, -4.66])
    Object.assign(player, { x: -3.8, y: -3.6, z: 0.97, face: 4 });
    expect(triggerJumpOrClimb(world, level, player, [])).toBe(true);
    const step = (moveX = 0, moveY = 0) =>
      stepWorld(
        world,
        level,
        ORGANIC_DISCIPLINE,
        { p1: { ...emptyInput(), moveX, moveY } },
        1 / 60,
      );
    for (let i = 0; i < 60; i++) step(0, -1);
    const wall = -5.2 + 0.35;
    expect(player.y).toBeCloseTo(wall);
    expect(player.z).toBe(0);
    step(1);
    expect(player.x).toBeGreaterThan(-3.8);
    expect(player.y).toBeLessThan(-4.66);
    player.slipTimer = 0.05;
    player.slipVy = 2;
    for (let i = 0; i < 6; i++) step();
    expect(player.y).toBeGreaterThan(wall);
    expect(player.y).toBeLessThan(-4.66);
    commandWalkToFloor(world, level, player.id, { x: -2.8, y: -4.8 });
    for (let i = 0; i < 25; i++) step();
    expect(player).toMatchObject({ x: -2.8, y: -4.8, z: 0 });
    for (let i = 0; i < 20; i++) step(0, 1);
    expect(player.y).toBeLessThan(-4.66);
    player.y = -4.58; // Just off the top, still within cabinet padding (-4.66..-4.5).
    step(0, 1);
    expect(player.y).toBe(-4.58);
    step(0, -1);
    expect(player.y).toBeCloseTo(-4.58 - 4.52 / 60);
  });

  it("launches benchtop-sliding throws as physical rigid bodies and allows syncDroppedItemPosition out to room walls", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.x = -5.0;
    p1.y = -2.85;
    p1.hand = "amber";

    // Aim across the prep-north benchtop and throw -> spawns physical droppedItem with high horizontal slide speed
    const throwEvents: SimEvent[] = [];
    expect(
      throwHeldItem(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, throwEvents, undefined, {
        x: -1.5,
        y: -3.85,
        z: 0.97,
        onBench: true,
      }),
    ).toBe(true);

    expect(p1.hand).toBe("");
    expect(world.thrownItems).toHaveLength(0); // launched as real 3D physical prop, not instant-shatter arc
    expect(world.droppedItems).toHaveLength(1);
    const dropEvt = throwEvents.find((e) => e.type === "itemDropped");
    expect(dropEvt).toBeDefined();
    if (dropEvt?.type === "itemDropped") {
      expect(dropEvt.thrown).toBe(true);
      expect(Math.hypot(dropEvt.vx, dropEvt.vy)).toBeGreaterThan(5.0);
      expect(dropEvt.z).toBeGreaterThanOrEqual(0.97);
    }

    // syncDroppedItemPosition allows sliding all the way onto outer perimeter benches up to room walls
    const entry = world.droppedItems[0]!;
    syncDroppedItemPosition(world, LEVEL_ORGANIC_01, entry.id, 6.2, -3.85, 0.97, 0.4);
    expect(entry.x).toBeCloseTo(6.2, 4);
    expect(entry.y).toBeCloseTo(-3.85, 4);
    expect(entry.onBench).toBe(true);
  });
});
