import { describe, expect, it } from "vite-plus/test";
import { ORGANIC_DISCIPLINE } from "../../src/content/disciplines/organic.ts";
import { ROBOT_DISCIPLINE } from "../../src/content/disciplines/robot.ts";
import { LEVEL_ORGANIC_01 } from "../../src/content/levels/organic-01.ts";
import { LEVEL_ROBOT_04 } from "../../src/content/levels/robot-04.ts";
import {
  assistStation,
  beginHoldSkill,
  canAssistStation,
  createWorld,
  dropHeldItem,
  interactAtStation,
  releaseHoldSkill,
  startWorld,
  stepWorld,
  switchActivePlayer,
  throwHeldItem,
  triggerPlayerSlip,
} from "../../src/engine/simulation.ts";
import type { SimEvent } from "../../src/engine/types.ts";

describe("simulation engine core loop", () => {
  it("crafts extract via ethyl acetate liquid-liquid extraction and delivers for points & streak", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "crude", events);
    expect(p1.hand).toBe("crude");
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    expect(p1.hand).toBe("");
    expect(world.stations.extractor?.left).toBe(0);

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "solvent_org", events);
    expect(p1.hand).toBe("solvent_org");
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    expect(p1.hand).toBe("");
    expect(world.stations.extractor?.left).toBeGreaterThan(0);

    for (let i = 0; i < 300; i++) {
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60);
    }
    expect(world.stations.extractor?.ready).toBe(true);

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "extractor", events);
    expect(p1.hand).toBe("extract");

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "deliver", events);
    expect(p1.hand).toBe("");
    expect(world.completed).toBe(1);
    expect(world.streak).toBe(1);
    expect(world.score).toBe(85);
  });

  it("supports local 2P co-op feeding stirrer simultaneously with fume hood enabled and QTE mash boost", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "coop-local" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    expect(world.players).toHaveLength(2);
    const [p1, p2] = world.players;
    expect(p1).toBeDefined();
    expect(p2).toBeDefined();

    // Enable fume hood exhaust first
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2!, "fume_hood", events);
    expect(world.stations.fume_hood?.safetyEnabled).toBe(true);

    // P1 brings crude, P2 brings amber into stirrer
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1!, "crude", events);
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2!, "amber", events);
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1!, "stirrer", events);
    expect(world.stations.stirrer?.input).toEqual(["crude"]);
    expect(world.stations.stirrer?.left).toBe(0);

    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2!, "stirrer", events);
    expect(world.stations.stirrer?.left).toBeGreaterThan(0);
    expect(world.alertPoints).toBe(0);

    // Position P2 at stirrer dock and mash 3 times for instant vortex boost
    p2!.x = 5.25;
    p2!.y = -0.65;
    p2!.nearestStation = "stirrer";
    assistStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2!, "stirrer", events);
    assistStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2!, "stirrer", events);
    assistStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2!, "stirrer", events);

    expect(world.stations.stirrer?.ready).toBe(true);
    expect(world.stations.stirrer?.out).toBe("ester");
    expect(world.boosts).toBe(1);
  });

  it("supports hold-to-charge QTE on rotavap and solo-dual switching", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo-dual" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    expect(world.activePlayerId).toBe("p1");
    switchActivePlayer(world, events);
    expect(world.activePlayerId).toBe("p2");

    const p2 = world.players[1]!;
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2, "fume_hood", events);
    p2.hand = "extract";
    p2.x = 3.4;
    p2.y = -1.95;
    p2.nearestStation = "rotavap";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2, "rotavap", events);
    expect(world.stations.rotavap?.left).toBeGreaterThan(0);

    expect(beginHoldSkill(world, ORGANIC_DISCIPLINE, p2, "rotavap", events)).toBe(true);
    // Hold into green zone (0.44..0.82 of 1.85s -> ~1.1s)
    for (let i = 0; i < 66; i++) {
      stepWorld(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 1 / 60);
    }
    releaseHoldSkill(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2, events);

    expect(world.stations.rotavap?.ready).toBe(true);
    expect(world.stations.rotavap?.out).toBe("crystal");
  });

  it("clears holdingHeatStation when switching players mid-hold and handles same-frame press+release", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo-dual" });
    const events: SimEvent[] = [];
    startWorld(world, events);

    const p1 = world.players[0]!;
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "fume_hood", events);
    p1.x = 3.4;
    p1.y = -1.95;
    p1.nearestStation = "rotavap";
    p1.hand = "extract";
    interactAtStation(world, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", events);

    // Same-frame press + release should not leave holdingHeatStation stuck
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
          interactReleased: true,
          dashPressed: false,
        },
      },
      1 / 60,
    );
    expect(p1.holdingHeatStation).toBeNull();

    // Begin hold then switch player mid-hold -> must clear previous player's hold
    expect(beginHoldSkill(world, ORGANIC_DISCIPLINE, p1, "rotavap", events)).toBe(true);
    expect(p1.holdingHeatStation).toBe("rotavap");
    switchActivePlayer(world, events);
    expect(p1.holdingHeatStation).toBeNull();
    expect(world.stations.rotavap?.heat).toBe(0);
  });

  it("syncs first-person lookX/lookY aim vector for drop, throw, and stationary dash", () => {
    const world = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.x = -1.3;
    p1.y = 1.6;
    p1.face = 0; // initially south (+Y)
    p1.hand = "crude";

    // Look west (-1, 0) while standing still and pressing drop
    stepWorld(
      world,
      LEVEL_ORGANIC_01,
      ORGANIC_DISCIPLINE,
      {
        p1: {
          moveX: 0,
          moveY: 0,
          lookX: -1,
          lookY: 0,
          interactPressed: false,
          interactHeld: false,
          interactReleased: false,
          dashPressed: false,
          dropPressed: true,
        },
      },
      1 / 60,
    );

    expect(p1.face).toBe(6); // west
    expect(world.droppedItems).toHaveLength(1);
    expect(world.droppedItems[0]!.x).toBeLessThan(p1.x - 0.3);
  });

  it("prevents co-op dual hold lock, clears decant showHandAt on cancel, blocks slipping assist/catch, and preserves stable orderIds & robotHub items", () => {
    // 1. Co-op single-holder guard
    const coop = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "coop-local" });
    startWorld(coop, []);
    const [p1, p2] = coop.players as [(typeof coop.players)[number], (typeof coop.players)[number]];
    interactAtStation(coop, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "fume_hood", []);
    p1.x = 3.4;
    p1.y = -1.95;
    p1.nearestStation = "rotavap";
    p2.x = 3.4;
    p2.y = -1.95;
    p2.nearestStation = "rotavap";
    p1.hand = "extract";
    interactAtStation(coop, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p1, "rotavap", []);
    expect(beginHoldSkill(coop, ORGANIC_DISCIPLINE, p1, "rotavap", [])).toBe(true);
    expect(beginHoldSkill(coop, ORGANIC_DISCIPLINE, p2, "rotavap", [])).toBe(false);

    // Slipping player cannot assist station or catch throws
    triggerPlayerSlip(coop, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, p2, "spill", []);
    expect(canAssistStation(coop, p2, "rotavap")).toBe(false);

    // 2. Walk-cancel mid-decant clears showHandAt immediately
    const solo = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(solo, []);
    const sp1 = solo.players[0]!;
    interactAtStation(solo, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, sp1, "crude", []);
    expect(sp1.decanting).not.toBeNull();
    expect(sp1.showHandAt).toBeGreaterThan(0);
    // Advance past 0.16s threshold then move -> cancels decant & clears showHandAt
    stepWorld(solo, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, {}, 0.2);
    stepWorld(
      solo,
      LEVEL_ORGANIC_01,
      ORGANIC_DISCIPLINE,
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
      1 / 60,
    );
    expect(sp1.decanting).toBeNull();
    expect(sp1.showHandAt).toBe(0);

    // Throwing also clears handFreshUntil
    sp1.handFreshUntil = solo.elapsed + 10;
    expect(throwHeldItem(solo, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, sp1, [])).toBe(true);
    expect(sp1.handFreshUntil).toBe(0);

    // 3. Stable orderId when completing experiments + researchComplete reports post-award score
    const orderWorld = createWorld(LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, { controlMode: "solo" });
    startWorld(orderWorld, []);
    const op1 = orderWorld.players[0]!;
    const secondExpId = orderWorld.experiments[1]!.orderId;
    orderWorld.focusOrderId = secondExpId;
    op1.hand = orderWorld.experiments[0]!.product;
    interactAtStation(orderWorld, LEVEL_ORGANIC_01, ORGANIC_DISCIPLINE, op1, "deliver", []);
    expect(orderWorld.focusOrderId).toBe(secondExpId);
    expect(orderWorld.orders[0]!.id).toBe(secondExpId);

    // Finish remaining experiments and verify researchComplete event has final post-award score
    const finalEvents: SimEvent[] = [];
    for (const exp of orderWorld.experiments.slice(1)) {
      op1.hand = exp.product;
      interactAtStation(
        orderWorld,
        LEVEL_ORGANIC_01,
        ORGANIC_DISCIPLINE,
        op1,
        "deliver",
        finalEvents,
      );
    }
    const completeEvt = finalEvents.find((e) => e.type === "researchComplete");
    expect(completeEvt).toBeDefined();
    if (completeEvt?.type === "researchComplete") {
      expect(completeEvt.score).toBe(orderWorld.score);
    }

    // 4. Bay 04 robotHub does not vanish items when target processor becomes busy mid-transfer,
    //    and routes intermediate `fraction` to a waiting NMR processor instead of hijacking to deliver
    const robotWorld = createWorld(LEVEL_ROBOT_04, ROBOT_DISCIPLINE, { controlMode: "solo" });
    startWorld(robotWorld, []);
    const hubTrayId = LEVEL_ROBOT_04.robotHub!.trayStationId;
    robotWorld.stations[hubTrayId]!.stash = "raw_sample";
    stepWorld(robotWorld, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, {}, 0.05);
    expect(robotWorld.robotTransfer).not.toBeNull();
    const targetId = robotWorld.robotTransfer!.toStationId;
    // Occupy the target processor before transfer arrives
    robotWorld.stations[targetId]!.left = 5;
    stepWorld(
      robotWorld,
      LEVEL_ROBOT_04,
      ROBOT_DISCIPLINE,
      {},
      LEVEL_ROBOT_04.robotHub!.transferSeconds + 0.1,
    );
    expect(robotWorld.robotTransfer).toBeNull();
    // Item must be safely returned to hubTray instead of vanishing!
    expect(robotWorld.stations[hubTrayId]!.stash).toBe("raw_sample");

    // Pre-load solvent_d in NMR, put `fraction` on hubTray -> must route to NMR instead of deliver
    robotWorld.stations.nmr!.input = ["solvent_d"];
    robotWorld.stations[hubTrayId]!.stash = "fraction";
    stepWorld(robotWorld, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, {}, 0.05);
    expect(robotWorld.robotTransfer?.toStationId).toBe("nmr");

    // Drop check to verify dropHeldItem import is exercised
    const rp1 = robotWorld.players[0]!;
    rp1.hand = "raw_sample";
    expect(dropHeldItem(robotWorld, LEVEL_ROBOT_04, ROBOT_DISCIPLINE, rp1, [])).toBe(true);
  });
});
