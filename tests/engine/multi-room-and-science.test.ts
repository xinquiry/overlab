import { describe, expect, it } from "vite-plus/test";
import { getDiscipline } from "../../src/content/disciplines/index.ts";
import { LEVELS } from "../../src/content/levels/index.ts";
import {
  ALERT_THRESHOLDS,
  computeAlertLevel,
  recordAlertIncident,
} from "../../src/engine/hazards.ts";
import {
  EXTINGUISHER_ITEM_ID,
  SAND_ITEM_ID,
  commandGoToStation,
  computeGuidance,
  createWorld,
  dropHeldItem,
  emptyInput,
  interactAtStation,
  pickupNearbyDroppedItem,
  rinseAtSink,
  startWorld,
  stepWorld,
  throwHeldItem,
  useHeldTool,
} from "../../src/engine/simulation.ts";
import type {
  DisciplineDefinition,
  LevelDefinition,
  PortalKind,
  SimEvent,
  SoundEffectId,
} from "../../src/engine/types.ts";
import { validateLevel } from "../../src/engine/validation.ts";

function createScienceTestDiscipline(): DisciplineDefinition {
  return {
    id: "test-science",
    name: "测试综合实验",
    tagline: "Multi-room & scientific mechanics fixture",
    accentColor: "#0ea5e9",
    items: {
      sample: { id: "sample", name: "原始样品", icon: "sample", pourColor: "#38bdf8" },
      spun: { id: "spun", name: "离心澄清液", icon: "spun", pourColor: "#22d3ee" },
      spectrum: { id: "spectrum", name: "红外谱图", icon: "spectrum" },
      pcr_product: {
        id: "pcr_product",
        name: "扩增产物",
        icon: "pcr_product",
        pourColor: "#a3e635",
      },
      sodium: { id: "sodium", name: "金属钠块", icon: "sodium" },
    },
    stationSkills: {},
    recipes: {
      spun: {
        id: "spun",
        output: "spun",
        stationType: "centrifuge",
        inputs: ["sample"],
        duration: 1.5,
        value: 50,
        color: "#22d3ee",
        chain: ["sample", "spun"],
        how: "对称配平后高速离心",
        why: "离心机必须对称配平",
        requiresBalance: true,
      },
      spectrum: {
        id: "spectrum",
        output: "spectrum",
        stationType: "ftir",
        inputs: ["spun"],
        duration: 1.2,
        value: 90,
        color: "#6366f1",
        chain: ["sample", "spun", "spectrum"],
        how: "在开启排风后进行红外表征并现场签发",
        why: "分析仪器直接出谱图报告",
        mode: "analysis",
        requiresSafetyStation: "fume_switch",
        resultSummary: "C=O 1735 cm⁻¹ / O-H 3380 cm⁻¹ 确认",
      },
    },
    hazards: [
      {
        id: "test-metal-fire",
        name: "活泼金属钠起火",
        description: "金属钠遇水剧烈放热燃烧，CO₂ 无法扑灭！",
        scienceNote: "活泼金属可与 CO₂ 反应，须用干燥黄沙覆盖隔绝氧气。",
        trigger: { kind: "wrong_input", stationType: "ftir", item: "sodium" },
        effect: "fire",
        fireKind: "metal",
        severity: 45,
        stunSeconds: 0.5,
        knockbackRadius: 1.2,
        startsFire: true,
        scorePenalty: 0,
      },
    ],
  };
}

function createMultiRoomAnalysisLevel(): LevelDefinition {
  return {
    id: "test-multi-room",
    code: "T-01",
    title: "多房间分析测试舱",
    subtitle: "L-shaped multi-room + analysis + safety + balance + sand + spatial hazards",
    disciplineId: "test-science",
    requiredStars: 0,
    duration: 180,
    goals: [60, 120, 200],
    lab: {
      layout: "scifi",
      architecture: "cleanroom-suite",
      rooms: [
        {
          id: "prep-room",
          name: "前处理室",
          minX: -6,
          maxX: 0,
          minZ: -4,
          maxZ: 4,
          height: 3.8,
          role: "prep",
          lighting: "daylight",
          hasNorthWindow: true,
        },
        {
          id: "analysis-room",
          name: "仪器分析室",
          minX: 0,
          maxX: 6,
          minZ: 0,
          maxZ: 4,
          height: 4.0,
          role: "nmr-shield",
          lighting: "sterile-cool",
          ambientHazard: "magnetic",
        },
      ],
      portals: [
        {
          id: "door-prep-analysis",
          x: 0,
          z: 2.0,
          orientation: "z",
          width: 1.6,
          kind: "mag-shield",
          fromRoom: "prep-room",
          toRoom: "analysis-room",
        },
        {
          id: "pass-window",
          x: 0,
          z: 0.8,
          orientation: "z",
          width: 0.9,
          kind: "pass-through",
          fromRoom: "prep-room",
          toRoom: "analysis-room",
        },
      ],
      benches: [],
      partitions: [],
      positions: {
        src_sample: [-4.0, -2.0],
        fume_switch: [-4.0, 0.5],
        centrifuge: [-2.0, 2.0],
        ftir: [3.2, 2.0],
        nmr: [4.5, 2.8],
        extinguisher: [-4.5, 2.5],
        sand_bucket: [-2.5, -2.0],
      },
    },
    theme: {
      kind: "procedural",
      skyColor: "#e2e8f0",
      floorPrimary: "#f8fafc",
      floorSecondary: "#e2e8f0",
      wallColor: "#cbd5e1",
      benchColor: "#94a3b8",
      accentColor: "#0ea5e9",
    },
    bounds: { minX: -5.8, maxX: 5.8, minY: -3.8, maxY: 3.8 },
    obstacles: [],
    spawns: {
      p1: { x: -3.0, y: 0.5 },
      p2: { x: -2.0, y: 0.5 },
    },
    stations: [
      {
        id: "src_sample",
        kind: "source",
        label: "原始样品台",
        providesItem: "sample",
        hitbox: [0, 0, 100, 100],
        anchor: [400, 400],
        docks: [[-3.5, -2.0]],
      },
      {
        id: "fume_switch",
        kind: "safety_control",
        label: "通风橱排风阀",
        safetyLabel: "通风橱排风",
        initialSafetyEnabled: false,
        hitbox: [0, 0, 100, 100],
        anchor: [400, 500],
        docks: [[-3.5, 0.5]],
      },
      {
        id: "centrifuge",
        kind: "processor",
        label: "高速离心机",
        stationType: "centrifuge",
        hitbox: [0, 0, 100, 100],
        anchor: [600, 600],
        docks: [[-2.0, 1.5]],
      },
      {
        id: "ftir",
        kind: "processor",
        label: "傅里叶红外仪",
        stationType: "ftir",
        hitbox: [0, 0, 100, 100],
        anchor: [1100, 600],
        docks: [[2.8, 2.0]],
      },
      {
        id: "nmr",
        kind: "tray",
        label: "600MHz 核磁超导磁体",
        hitbox: [0, 0, 100, 100],
        anchor: [1250, 650],
        docks: [[3.8, 2.8]],
      },
      {
        id: "extinguisher",
        kind: "extinguisher",
        label: "CO₂ 灭火器柜",
        hitbox: [0, 0, 100, 100],
        anchor: [300, 700],
        docks: [[-4.0, 2.5]],
      },
      {
        id: "sand_bucket",
        kind: "sand_bucket",
        label: "消防黄沙桶",
        hitbox: [0, 0, 100, 100],
        anchor: [500, 300],
        docks: [[-2.5, -1.5]],
      },
    ],
    products: ["spectrum"],
    experiments: [
      {
        id: "exp-ftir",
        product: "spectrum",
        title: "01 · 离心澄清与红外表征",
        subtitle: "配平离心 + 开启排风 + 红外现场签发",
      },
    ],
    initialOrders: [{ product: "spectrum", life: 999 }],
    finale: { seconds: 30, bonus: 40, products: ["spectrum"] },
    hazardsEnabled: true,
    wrongInputTriggersHazard: true,
    burnoutSeconds: 0,
    reverseContamination: {
      blockedItems: ["pcr_product"],
      forbiddenRooms: ["prep-room"],
      title: "PCR 扩增产物逆流污染",
      detail: "严禁将扩增产物带回前处理洁净区，可能导致气溶胶假阳性污染！",
      severity: 35,
    },
    magneticHazard: {
      roomId: "analysis-room",
      metalItems: [EXTINGUISHER_ITEM_ID],
      targetStationId: "nmr",
      title: "核磁强磁场金属吸附失超",
      detail: "铁磁性 CO₂ 钢瓶被 600MHz 超导磁体猛烈吸入，触发紧急失超警报！",
      severity: 75,
    },
  };
}

describe("Phase 1: multi-room spatial architecture, science mechanics & alert-only telemetry", () => {
  it("tracks currentRoomId, blocks L-shaped exterior voids, smoothly animates walkable doorOpen, and validates rooms/portals/analysis-only levels", () => {
    const discipline = createScienceTestDiscipline();
    const level = createMultiRoomAnalysisLevel();

    // Analysis-only level without a `deliver` station must pass validation cleanly!
    const issues = validateLevel(level, discipline);
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);

    // Broken rooms/portals must be caught by validation
    const brokenLevel: LevelDefinition = {
      ...level,
      lab: {
        ...level.lab!,
        rooms: [{ id: "r1", name: "空房间", minX: 2, maxX: 1, minZ: 0, maxZ: 2, role: "prep" }],
        portals: [
          {
            id: "bad-door",
            x: 0,
            z: 0,
            orientation: "z",
            width: 0,
            kind: "sliding-glass",
            fromRoom: "r1",
            toRoom: "missing-room",
          },
        ],
      },
    };
    const brokenCodes = validateLevel(brokenLevel, discipline).map((i) => i.code);
    expect(brokenCodes).toContain("INVALID_ROOM_BOUNDS");
    expect(brokenCodes).toContain("INVALID_PORTAL_WIDTH");
    expect(brokenCodes).toContain("INVALID_PORTAL_ROOM_REF");

    const world = createWorld(level, discipline, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;

    // Initial room tracking & walkable portal state (pass-through excluded)
    expect(p1.currentRoomId).toBe("prep-room");
    expect(world.doorOpen["door-prep-analysis"]).toBe(0);
    expect(world.doorOpen["pass-window"]).toBeUndefined();

    // Attempting to walk east from (-0.4, -2.0) into the L-notch (x > 0, z < 0) must stay blocked inside prep-room
    p1.x = -0.4;
    p1.y = -2.0;
    for (let i = 0; i < 30; i++) {
      stepWorld(world, level, discipline, { p1: { ...emptyInput(), moveX: 1 } }, 1 / 60);
    }
    expect(p1.x).toBeLessThanOrEqual(-0.27);
    expect(p1.currentRoomId).toBe("prep-room");

    // Walk toward door-prep-analysis at (0, 2.0) -> door opens smoothly to 1 and player crosses into analysis-room
    p1.x = -1.2;
    p1.y = 2.0;
    for (let i = 0; i < 25; i++) {
      stepWorld(world, level, discipline, { p1: { ...emptyInput(), moveX: 1 } }, 1 / 60);
    }
    expect(world.doorOpen["door-prep-analysis"]).toBe(1);
    expect(p1.x).toBeGreaterThan(0.5);
    expect(p1.currentRoomId).toBe("analysis-room");

    // Move well past 1.85m away from the portal -> door smoothly closes back to 0
    p1.x = 4.5;
    p1.y = 2.0;
    for (let i = 0; i < 40; i++) {
      stepWorld(world, level, discipline, {}, 1 / 60);
    }
    expect(world.doorOpen["door-prep-analysis"]).toBe(0);
  });

  it("supports safety_control toggle, requiresBalance centrifuge pause, analysis sign-off, and full guidance-bot completion", () => {
    const discipline = createScienceTestDiscipline();
    const level = createMultiRoomAnalysisLevel();
    const world = createWorld(level, discipline, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;

    // 1. Guidance guides to safety_control FIRST because spectrum requires fume_switch ON
    expect(world.stations.fume_switch!.safetyEnabled).toBe(false);
    expect(computeGuidance(world, level, discipline).targetStationId).toBe("fume_switch");

    // Toggle safety_control ON even while holding an item -> frictionless!
    p1.hand = "sample";
    const toggleEvents: SimEvent[] = [];
    interactAtStation(world, level, discipline, p1, "fume_switch", toggleEvents);
    expect(world.stations.fume_switch!.safetyEnabled).toBe(true);
    expect(toggleEvents.some((e) => e.type === "sound" && e.sfx === "safety_on")).toBe(true);

    // Toggle safety_control OFF and back ON to verify safety_off + safety_on cues
    const offEvents: SimEvent[] = [];
    interactAtStation(world, level, discipline, p1, "fume_switch", offEvents);
    expect(world.stations.fume_switch!.safetyEnabled).toBe(false);
    expect(offEvents.some((e) => e.type === "sound" && e.sfx === "safety_off")).toBe(true);
    interactAtStation(world, level, discipline, p1, "fume_switch", []);
    expect(world.stations.fume_switch!.safetyEnabled).toBe(true);

    // 2. Load sample into requiresBalance centrifuge -> pauses in needsBalance = true
    const loadEvents: SimEvent[] = [];
    interactAtStation(world, level, discipline, p1, "centrifuge", loadEvents);
    expect(p1.hand).toBe("");
    expect(world.stations.centrifuge!.needsBalance).toBe(true);
    expect(world.stations.centrifuge!.left).toBe(0);
    expect(world.stations.centrifuge!.out).toBe("spun");
    expect(computeGuidance(world, level, discipline).targetStationId).toBe("centrifuge");

    // Empty-handed interact inserts counterbalance tube and starts timer with balance_lock SFX
    const balEvents: SimEvent[] = [];
    interactAtStation(world, level, discipline, p1, "centrifuge", balEvents);
    expect(world.stations.centrifuge!.needsBalance).toBe(false);
    expect(world.stations.centrifuge!.left).toBeCloseTo(1.5, 4);
    expect(world.message.text).toBe("已放入对称配平管并合盖启动！");
    expect(balEvents.some((e) => e.type === "sound" && e.sfx === "balance_lock")).toBe(true);

    // Finish centrifuge and collect `spun`
    for (let i = 0; i < 110; i++) {
      stepWorld(world, level, discipline, {}, 1 / 60);
    }
    expect(world.stations.centrifuge!.ready).toBe(true);
    interactAtStation(world, level, discipline, p1, "centrifuge", []);
    expect(p1.hand).toBe("spun");

    // 3. Load `spun` into analysis FTIR (with fume_switch ON -> zero safety incidents)
    const ftirLoadEvents: SimEvent[] = [];
    interactAtStation(world, level, discipline, p1, "ftir", ftirLoadEvents);
    expect(world.alertPoints).toBe(0);
    expect(world.stations.ftir!.left).toBeGreaterThan(0);

    for (let i = 0; i < 90; i++) {
      stepWorld(world, level, discipline, {}, 1 / 60);
    }
    expect(world.stations.ftir!.ready).toBe(true);
    expect(computeGuidance(world, level, discipline).targetStationId).toBe("ftir");

    // Interact empty-handed at ready analysis FTIR -> signs off directly without putting fake item in hand!
    const signOffEvents: SimEvent[] = [];
    interactAtStation(world, level, discipline, p1, "ftir", signOffEvents);
    expect(p1.hand).toBe("");
    expect(world.stations.ftir!.ready).toBe(false);
    expect(world.completed).toBe(1);
    expect(world.researchCompleted).toBe(true);
    expect(
      signOffEvents.some(
        (e) =>
          e.type === "analysisSignedOff" &&
          e.stationId === "ftir" &&
          e.product === "spectrum" &&
          e.summary.includes("1735"),
      ),
    ).toBe(true);
    expect(signOffEvents.some((e) => e.type === "sound" && e.sfx === "analysis_report")).toBe(true);
    expect(signOffEvents.some((e) => e.type === "experimentCompleted")).toBe(true);
    expect(signOffEvents.some((e) => e.type === "researchComplete")).toBe(true);

    // 4. Verify headless guidance bot completes the whole multi-room safety+balance+analysis workflow automatically
    const botWorld = createWorld(level, discipline, { controlMode: "solo" });
    startWorld(botWorld, []);
    const dt = 1 / 30;
    let thinkCooldown = 0;
    for (let step = 0; step < Math.ceil(60 / dt) && !botWorld.researchCompleted; step++) {
      const bp = botWorld.players[0]!;
      thinkCooldown -= dt;
      if (thinkCooldown <= 0 && bp.route.length === 0 && botWorld.guidance.targetStationId) {
        const targetId = botWorld.guidance.targetStationId;
        const targetSt = botWorld.stations[targetId];
        if (!(targetSt?.kind === "processor" && targetSt.left > 0)) {
          commandGoToStation(botWorld, level, discipline, "p1", targetId, []);
        }
        thinkCooldown = 0.15;
      }
      stepWorld(botWorld, level, discipline, {}, dt);
    }
    expect(botWorld.researchCompleted).toBe(true);
    expect(botWorld.alertPoints).toBe(0);
  });

  it("triggers safety alert when starting requiresSafetyStation recipe with safety OFF, while allowing recovery", () => {
    const discipline = createScienceTestDiscipline();
    const level = createMultiRoomAnalysisLevel();
    const world = createWorld(level, discipline, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;
    p1.x = 2.8;
    p1.y = 2.0;
    p1.hand = "spun";

    expect(world.stations.fume_switch!.safetyEnabled).toBe(false);
    const events: SimEvent[] = [];
    interactAtStation(world, level, discipline, p1, "ftir", events);

    expect(world.alertPoints).toBe(25);
    expect(world.alertLevel).toBe(1);
    expect(world.hazardsTriggered).toBe(1);
    expect(events.some((e) => e.type === "hazardTriggered")).toBe(true);
    expect(world.stations.ftir!.left).toBeGreaterThan(0);

    // Player can still toggle safety control ON afterwards
    interactAtStation(world, level, discipline, p1, "fume_switch", []);
    expect(world.stations.fume_switch!.safetyEnabled).toBe(true);
  });

  it("rejects CO2 extinguisher on metal fires and extinguishes both metal & chemical fires with sand_bucket fire_sand", () => {
    const discipline = createScienceTestDiscipline();
    const level = createMultiRoomAnalysisLevel();
    const world = createWorld(level, discipline, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;

    // Trigger metal fire on FTIR via sodium wrong_input
    p1.x = 2.8;
    p1.y = 2.0;
    p1.hand = "sodium";
    interactAtStation(world, level, discipline, p1, "ftir", []);
    expect(world.stations.ftir!.onFire).toBe(true);
    expect(world.stations.ftir!.fireKind).toBe("metal");
    expect(world.alertPoints).toBe(45);
    expect(world.alertLevel).toBe(2);

    // Guidance points to sand_bucket for metal fire
    p1.stun = 0;
    expect(computeGuidance(world, level, discipline).targetStationId).toBe("sand_bucket");

    // Trying CO2 extinguisher via E and via Q/useHeldTool fails and warns!
    p1.hand = EXTINGUISHER_ITEM_ID;
    p1.nearestStation = "ftir";
    const co2Events: SimEvent[] = [];
    interactAtStation(world, level, discipline, p1, "ftir", co2Events);
    expect(world.stations.ftir!.onFire).toBe(true);
    expect(world.message.text).toContain("消防黄沙");

    const toolCo2Events: SimEvent[] = [];
    useHeldTool(world, level, discipline, p1, toolCo2Events);
    expect(world.stations.ftir!.onFire).toBe(true);
    expect(world.sprayedCount).toBe(0);

    // Scoop fire_sand from sand_bucket and extinguish the metal fire cleanly
    p1.hand = "";
    const scoopEvents: SimEvent[] = [];
    interactAtStation(world, level, discipline, p1, "sand_bucket", scoopEvents);
    expect(p1.hand).toBe(SAND_ITEM_ID);
    expect(world.stations.sand_bucket!.stock).toBe(5);
    expect(scoopEvents.some((e) => e.type === "sound" && e.sfx === "sand_scoop")).toBe(true);

    const sandEvents: SimEvent[] = [];
    expect(useHeldTool(world, level, discipline, p1, sandEvents)).toBe(true);
    expect(world.stations.ftir!.onFire).toBe(false);
    expect(world.stations.ftir!.fireKind).toBeUndefined();
    expect(sandEvents.some((e) => e.type === "hazardCleared" && e.stationId === "ftir")).toBe(true);
    expect(sandEvents.some((e) => e.type === "sound" && e.sfx === "sand_douse")).toBe(true);

    // fire_sand also extinguishes ordinary chemical fires via E with sand_douse SFX
    world.stations.ftir!.onFire = true;
    world.stations.ftir!.fireKind = "chemical";
    const chemSandEvents: SimEvent[] = [];
    interactAtStation(world, level, discipline, p1, "ftir", chemSandEvents);
    expect(world.stations.ftir!.onFire).toBe(false);
    expect(chemSandEvents.some((e) => e.type === "sound" && e.sfx === "sand_douse")).toBe(true);

    // Return fire_sand to sand_bucket restores stock
    interactAtStation(world, level, discipline, p1, "sand_bucket", []);
    expect(p1.hand).toBe("");
    expect(world.stations.sand_bucket!.stock).toBe(6);
  });

  it("enforces one-shot reverseContamination per room entry and yanks ferromagnetic items in magneticHazard rooms", () => {
    const discipline = createScienceTestDiscipline();
    const level = createMultiRoomAnalysisLevel();
    const world = createWorld(level, discipline, { controlMode: "solo" });
    startWorld(world, []);
    const p1 = world.players[0]!;

    // Start in analysis-room carrying blocked pcr_product, then walk into forbidden prep-room
    p1.x = 1.5;
    p1.y = 2.0;
    p1.hand = "pcr_product";
    stepWorld(world, level, discipline, {}, 1 / 60);
    expect(p1.currentRoomId).toBe("analysis-room");
    expect(world.alertPoints).toBe(0);

    p1.x = -1.5;
    p1.y = 2.0;
    const enterEvents = stepWorld(world, level, discipline, {}, 1 / 60);
    expect(p1.currentRoomId).toBe("prep-room");
    expect(world.alertPoints).toBe(35);
    expect(world.integrity).toBe(92);
    expect(enterEvents.some((e) => e.type === "hazardTriggered")).toBe(true);
    expect(world.incidents[world.incidents.length - 1]?.kind).toBe("contamination");

    // Staying in prep-room does NOT re-trigger
    stepWorld(world, level, discipline, {}, 1 / 60);
    stepWorld(world, level, discipline, {}, 1 / 60);
    expect(world.alertPoints).toBe(35);

    // Leaving and re-entering triggers once more
    p1.x = 1.5;
    stepWorld(world, level, discipline, {}, 1 / 60);
    p1.x = -1.5;
    stepWorld(world, level, discipline, {}, 1 / 60);
    expect(world.alertPoints).toBe(70);

    // Magnetic hazard: carry CO2 extinguisher into NMR shield room (`analysis-room`)
    p1.hand = EXTINGUISHER_ITEM_ID;
    p1.x = 1.5;
    p1.y = 2.0;
    const magEvents = stepWorld(world, level, discipline, {}, 1 / 60);
    expect(p1.hand).toBe("");
    expect(p1.stun).toBeCloseTo(0.8, 2);
    expect(world.stations.nmr!.charred).toBe(true);
    expect(world.stations.nmr!.damageCount).toBe(1);
    expect(world.droppedItems.some((d) => d.item === EXTINGUISHER_ITEM_ID)).toBe(true);
    expect(magEvents.some((e) => e.type === "itemDropped" && e.isExtinguisher)).toBe(true);
    expect(magEvents.some((e) => e.type === "blastImpulse")).toBe(true);
    expect(magEvents.some((e) => e.type === "sound" && e.sfx === "mag_pull")).toBe(true);
    expect(magEvents.some((e) => e.type === "shake")).toBe(true);
    expect(world.incidents[world.incidents.length - 1]?.kind).toBe("magnetic");
    expect(world.incidents[world.incidents.length - 1]?.severity).toBe(75);
    expect(world.alertPoints).toBe(145);
  });

  it("computes 0-5★ alertLevel strictly from severity alertPoints thresholds [15, 45, 90, 150, 220] with zero RMB cost", () => {
    expect(ALERT_THRESHOLDS).toEqual([15, 45, 90, 150, 220]);
    expect(computeAlertLevel(0)).toBe(0);
    expect(computeAlertLevel(14)).toBe(0);
    expect(computeAlertLevel(15)).toBe(1);
    expect(computeAlertLevel(44)).toBe(1);
    expect(computeAlertLevel(45)).toBe(2);
    expect(computeAlertLevel(90)).toBe(3);
    expect(computeAlertLevel(150)).toBe(4);
    expect(computeAlertLevel(219)).toBe(4);
    expect(computeAlertLevel(220)).toBe(5);

    const discipline = createScienceTestDiscipline();
    const level = createMultiRoomAnalysisLevel();
    const world = createWorld(level, discipline, { controlMode: "solo" });
    startWorld(world, []);

    const events: SimEvent[] = [];
    recordAlertIncident(world, 15, 2, "hazard", "轻微溢洒", "测试", { x: 0, y: 0 }, events);
    expect(world.alertLevel).toBe(1);
    expect(world.damageCost).toBe(0);
    expect(world.incidents[0]?.cost).toBe(0);
    expect(world.incidents[0]?.severity).toBe(15);

    recordAlertIncident(world, 205, 10, "magnetic", "极高危事故", "测试", { x: 0, y: 0 }, events);
    expect(world.alertPoints).toBe(220);
    expect(world.alertLevel).toBe(5);
    expect(world.lockdownTriggered).toBe(true);
    expect(world.damageCost).toBe(0);
    expect(events.some((e) => e.type === "lockdownTriggered" && e.alertPoints === 220)).toBe(true);
  });

  it("emits portal-kind-matched door open/close SFX once per transition with hysteresis, no spam, both orientations, and P1/P2 co-op support", () => {
    const discipline = createScienceTestDiscipline();
    const baseLevel = createMultiRoomAnalysisLevel();
    const cases: {
      kind: PortalKind;
      orientation: "x" | "z";
      openSfx: SoundEffectId;
      closeSfx: SoundEffectId;
    }[] = [
      {
        kind: "sliding-glass",
        orientation: "z",
        openSfx: "door_glass_open",
        closeSfx: "door_glass_close",
      },
      {
        kind: "fire-door",
        orientation: "z",
        openSfx: "door_fire_open",
        closeSfx: "door_fire_close",
      },
      {
        kind: "airlock",
        orientation: "x",
        openSfx: "door_airlock_open",
        closeSfx: "door_airlock_close",
      },
      {
        kind: "mag-shield",
        orientation: "x",
        openSfx: "door_mag_open",
        closeSfx: "door_mag_close",
      },
    ];

    for (const tc of cases) {
      const level: LevelDefinition = {
        ...baseLevel,
        lab: {
          ...baseLevel.lab!,
          rooms: [
            {
              id: "prep-room",
              name: "前处理室",
              minX: -6,
              maxX: 6,
              minZ: -4,
              maxZ: 4,
              height: 3.8,
              role: "prep",
            },
          ],
          portals: [
            {
              id: `portal-${tc.kind}`,
              x: 0,
              z: 0,
              orientation: tc.orientation,
              width: 1.8,
              kind: tc.kind,
              fromRoom: "prep-room",
              toRoom: "prep-room",
              walkable: true,
            },
            {
              id: "hatch-nonwalkable",
              x: 0,
              z: 0,
              orientation: tc.orientation,
              width: 1.0,
              kind: "pass-through",
              fromRoom: "prep-room",
              toRoom: "prep-room",
              walkable: false,
            },
          ],
        },
      };

      const world = createWorld(level, discipline, { controlMode: "coop-local" });
      const portalId = `portal-${tc.kind}`;
      expect(world.doorOpen[portalId]).toBe(0);
      expect(world.doorDesiredOpen[portalId]).toBe(false);
      expect(world.doorOpen["hatch-nonwalkable"]).toBeUndefined();
      expect(world.doorDesiredOpen["hatch-nonwalkable"]).toBeUndefined();

      // While mode === "ready", stepping emits zero door sounds even if standing at the portal
      const [p1, p2] = world.players;
      p1!.x = 0;
      p1!.y = 0;
      expect(stepWorld(world, level, discipline, {}, 1 / 60)).toEqual([]);
      expect(world.doorOpen[portalId]).toBe(0);

      // Start world with both players well outside the 2.15m close threshold -> zero sounds
      p1!.x = -4;
      p1!.y = 0;
      p2!.x = 4;
      p2!.y = 0;
      startWorld(world, []);
      expect(stepWorld(world, level, discipline, {}, 1 / 60)).toEqual([]);

      // Approach from negative side along portal normal -> opens ONCE (< 1.85m)
      if (tc.orientation === "z") {
        p1!.x = -1.5;
        p1!.y = 0;
      } else {
        p1!.x = 0;
        p1!.y = -1.5;
      }
      const openEvents: SimEvent[] = [];
      for (let i = 0; i < 20; i++) {
        openEvents.push(...stepWorld(world, level, discipline, {}, 1 / 60));
      }
      expect(openEvents.filter((e) => e.type === "sound" && e.sfx === tc.openSfx)).toHaveLength(1);
      expect(openEvents.some((e) => e.type === "sound" && e.sfx === tc.closeSfx)).toBe(false);
      expect(world.doorOpen[portalId]).toBe(1);

      // Hover inside hysteresis deadband (2.0m, between 1.85m and 2.15m) -> stays open, ZERO spam!
      if (tc.orientation === "z") {
        p1!.x = -2.0;
        p1!.y = 0;
      } else {
        p1!.x = 0;
        p1!.y = -2.0;
      }
      const deadbandEvents: SimEvent[] = [];
      for (let i = 0; i < 15; i++) {
        deadbandEvents.push(...stepWorld(world, level, discipline, {}, 1 / 60));
      }
      expect(deadbandEvents.filter((e) => e.type === "sound")).toEqual([]);
      expect(world.doorOpen[portalId]).toBe(1);

      // Move beyond 2.15m -> closes ONCE and reaches 0 cleanly (never stuck half-open)
      if (tc.orientation === "z") {
        p1!.x = -3.0;
        p1!.y = 0;
      } else {
        p1!.x = 0;
        p1!.y = -3.0;
      }
      const closeEvents: SimEvent[] = [];
      for (let i = 0; i < 30; i++) {
        closeEvents.push(...stepWorld(world, level, discipline, {}, 1 / 60));
      }
      expect(closeEvents.filter((e) => e.type === "sound" && e.sfx === tc.closeSfx)).toHaveLength(
        1,
      );
      expect(world.doorOpen[portalId]).toBe(0);

      // Now P2 approaches from the opposite (+positive) side -> opens ONCE for P2!
      if (tc.orientation === "z") {
        p2!.x = 1.4;
        p2!.y = 0;
      } else {
        p2!.x = 0;
        p2!.y = 1.4;
      }
      const p2OpenEvents: SimEvent[] = [];
      for (let i = 0; i < 20; i++) {
        p2OpenEvents.push(...stepWorld(world, level, discipline, {}, 1 / 60));
      }
      expect(p2OpenEvents.filter((e) => e.type === "sound" && e.sfx === tc.openSfx)).toHaveLength(
        1,
      );
      expect(world.doorOpen[portalId]).toBe(1);
    }
  });

  it("supports full fire_sand lifecycle (drop, pickup, throw, empty-bucket guidance), analysis sign-off while holding a reagent, multi-room void drop rejection, and sink rinse", () => {
    const discipline = createScienceTestDiscipline();
    const level = createMultiRoomAnalysisLevel();
    const world = createWorld(level, discipline, { controlMode: "coop-local" });
    startWorld(world, []);
    const [p1, p2] = world.players;

    // 1. Full fire_sand lifecycle: scoop -> drop (G) -> pickup -> throw (F) -> pickup -> return
    p1!.x = -2.5;
    p1!.y = -1.5;
    interactAtStation(world, level, discipline, p1!, "sand_bucket", []);
    expect(p1!.hand).toBe(SAND_ITEM_ID);

    // Drop fire_sand with G -> lands as droppedItem with sand color
    expect(dropHeldItem(world, level, discipline, p1!, [], false)).toBe(true);
    expect(p1!.hand).toBe("");
    const droppedSand = world.droppedItems.find((d) => d.item === SAND_ITEM_ID);
    expect(droppedSand).toBeDefined();
    expect(droppedSand?.color).toBe("#d9b775");

    // Empty sand bucket + metal fire -> guidance directs player to pick up dropped fire_sand
    world.stations.sand_bucket!.stock = 0;
    world.stations.ftir!.onFire = true;
    world.stations.ftir!.fireKind = "metal";
    expect(computeGuidance(world, level, discipline).text).toContain("捡回场内的消防黄沙");

    // Pick up dropped fire_sand -> teammate guidance recognizes sand possession
    expect(pickupNearbyDroppedItem(world, discipline, p1!, [])).toBe(true);
    expect(p1!.hand).toBe(SAND_ITEM_ID);
    world.activePlayerId = "p2";
    expect(computeGuidance(world, level, discipline).text).toContain("队友");
    world.activePlayerId = "p1";

    // Throw fire_sand with F -> delegates to physical drop, then pick back up and extinguish
    expect(throwHeldItem(world, level, discipline, p1!, [])).toBe(true);
    expect(p1!.hand).toBe("");
    expect(world.droppedItems.some((d) => d.item === SAND_ITEM_ID)).toBe(true);
    expect(pickupNearbyDroppedItem(world, discipline, p1!, [])).toBe(true);
    expect(p1!.hand).toBe(SAND_ITEM_ID);

    p1!.x = 2.8;
    p1!.y = 2.0;
    p1!.nearestStation = "ftir";
    const douseEvents: SimEvent[] = [];
    expect(useHeldTool(world, level, discipline, p1!, douseEvents)).toBe(true);
    expect(world.stations.ftir!.onFire).toBe(false);
    expect(douseEvents.some((e) => e.type === "sound" && e.sfx === "sand_douse")).toBe(true);

    // Return fire_sand to sand_bucket
    interactAtStation(world, level, discipline, p1!, "sand_bucket", []);
    expect(p1!.hand).toBe("");
    expect(world.stations.sand_bucket!.stock).toBe(1);

    // 2. Analysis sign-off succeeds even while player holds a non-tool reagent (without discarding hand)
    p1!.hand = "sample";
    world.stations.ftir!.ready = true;
    world.stations.ftir!.activeRecipeId = "spectrum";
    world.stations.ftir!.out = "spectrum";
    const analysisEvents: SimEvent[] = [];
    interactAtStation(world, level, discipline, p1!, "ftir", analysisEvents);
    expect(p1!.hand).toBe("sample");
    expect(world.stations.ftir!.ready).toBe(false);
    expect(analysisEvents.some((e) => e.type === "analysisSignedOff")).toBe(true);
    expect(analysisEvents.some((e) => e.type === "sound" && e.sfx === "analysis_report")).toBe(
      true,
    );

    // 3. Precision drop into the L-shaped exterior void (x > 0, z < 0) is rejected cleanly
    p1!.x = -0.5;
    p1!.y = -2.0;
    const voidDropOk = dropHeldItem(world, level, discipline, p1!, [], false, {
      x: 1.0,
      y: -2.0,
      z: 0,
      onBench: false,
    });
    expect(voidDropOk).toBe(false);
    expect(p1!.hand).toBe("sample");

    // 4. Emergency sink rinsing heals burn/toxic and emits airshower rinse SFX
    p2!.hp = 45;
    p2!.burnTimer = 2.0;
    p2!.toxicTimer = 1.5;
    const rinseEvents: SimEvent[] = [];
    expect(rinseAtSink(world, p2!, rinseEvents)).toBe(true);
    expect(p2!.hp).toBe(p2!.maxHp);
    expect(p2!.burnTimer).toBe(0);
    expect(p2!.toxicTimer).toBe(0);
    expect(rinseEvents.some((e) => e.type === "sound" && e.sfx === "airshower")).toBe(true);
  });

  it("distinguishes powder, solid shards, frost, and liquid spills on the floor", () => {
    const inorgLevel = LEVELS.find((l) => l.id === "inorganic-02")!;
    const inorgDisc = getDiscipline("inorganic")!;
    const world = createWorld(inorgLevel, inorgDisc);
    startWorld(world, []);
    const p1 = world.players[0]!;

    // 1. Throwing dry ceramic precursor powder creates a matte powder pile (not a slippery liquid puddle)
    p1.x = -5.5;
    p1.y = -0.5;
    p1.face = 2; // east
    p1.hand = "precursor";
    throwHeldItem(world, inorgLevel, inorgDisc, p1, []);
    for (let i = 0; i < 20; i++) stepWorld(world, inorgLevel, inorgDisc, {}, 0.05);
    const powderSpill = world.spills.find((s) => s.matter === "powder");
    expect(powderSpill).toBeDefined();
    expect(powderSpill?.toxic).toBe(false);

    // Dashing across dry non-toxic powder does NOT cause wet slip or toxic exposure
    p1.x = powderSpill!.x;
    p1.y = powderSpill!.y;
    stepWorld(world, inorgLevel, inorgDisc, { p1: { ...emptyInput(), dashPressed: true } }, 0.05);
    expect(p1.slipTimer).toBe(0);
    expect(p1.toxicTimer).toBe(0);

    // Cleaning powder reports dry sweeping (not liquid blotting)
    const cleanPowderEvents: SimEvent[] = [];
    interactAtStation(world, inorgLevel, inorgDisc, p1, "", cleanPowderEvents);
    expect(world.spills).toHaveLength(0);
    expect(cleanPowderEvents.some((e) => e.type === "message" && e.text.includes("散落粉末"))).toBe(
      true,
    );

    // 2. Throwing solid ceramic billet creates solid shards (not liquid)
    p1.x = -5.5;
    p1.y = -0.5;
    p1.hand = "ceramic";
    throwHeldItem(world, inorgLevel, inorgDisc, p1, []);
    for (let i = 0; i < 20; i++) stepWorld(world, inorgLevel, inorgDisc, {}, 0.05);
    const shardSpill = world.spills.find((s) => s.matter === "shards");
    expect(shardSpill).toBeDefined();
    expect(shardSpill?.toxic).toBe(false);

    // 3. Throwing LN2 creates cryogenic frost patch (slippery like ice)
    world.spills = [];
    p1.x = -5.5;
    p1.y = -0.5;
    p1.hand = "ln2";
    throwHeldItem(world, inorgLevel, inorgDisc, p1, []);
    for (let i = 0; i < 20; i++) stepWorld(world, inorgLevel, inorgDisc, {}, 0.05);
    const frostSpill = world.spills.find((s) => s.matter === "frost");
    expect(frostSpill).toBeDefined();
  });
});
