import {
  clearHazardWithExtinguisher,
  clearHazardWithSand,
  clearNearbySpills,
  damagePlayer,
  findStationHazardByTrigger,
  findWrongInputHazard,
  recordAlertIncident,
  triggerHazard,
} from "./hazards.ts";
import {
  boundedPosition,
  clamp,
  computeRoomVoidObstacles,
  distance,
  findRoomAt,
  floorToStage,
  isPortalWalkable,
} from "./navigation.ts";
import type {
  ControlMode,
  DisciplineDefinition,
  LevelDefinition,
  LevelStationSpec,
  OrderState,
  PlacementTarget,
  PlayerId,
  PlayerInputFrame,
  PlayerState,
  PortalKind,
  RecipeDefinition,
  SimEvent,
  SoundEffectId,
  StationState,
  ThrownItemState,
  Vec2,
  WorldState,
} from "./types.ts";
import {
  canAcceptInput,
  canAssistStation,
  computeGuidance,
  computeSkillValue,
  getRecipesForStation,
  isInSkillZone,
} from "./guidance.ts";
import {
  EXTINGUISHER_ITEM_ID,
  SAND_ITEM_ID,
  advancePlayerMotion,
  canAct,
  clearDecanting,
  createPlayer,
  dropHeldItem,
  emitTransfer,
  emptyInput,
  faceVector,
  findNearestStation,
  findPlayerPath,
  getAimVector,
  getItemMatter,
  getItemName,
  getStationSpec,
  isInsideRoomUnion,
  pickupDroppedItemById,
  pickupNearbyDroppedItem,
  pushDroppedItem,
  roomInteriorBounds,
  say,
  stationFloorPos,
  toSpillMatter,
  triggerJumpOrClimb,
  updatePlayerHealth,
  updatePlayerVertical,
  useHeldTool,
} from "./playerActions.ts";

export { canAssistStation, computeGuidance, computeSkillValue, isInSkillZone } from "./guidance.ts";
export {
  COUNTER_HEIGHT,
  EXTINGUISHER_ITEM_ID,
  SAND_ITEM_ID,
  clearDecanting,
  dropHeldItem,
  emptyInput,
  findNearestDroppedItem,
  findNearestStation,
  getAimVector,
  hitsBenchCabinet,
  hitsSolidPartition,
  isInsideRoomUnion,
  pickupDroppedItemById,
  pickupNearbyDroppedItem,
  rinseAtSink,
  roomInteriorBounds,
  surfaceHeightAt,
  syncDroppedItemPosition,
  triggerJumpOrClimb,
  triggerPlayerSlip,
  useHeldTool,
} from "./playerActions.ts";

export interface CreateWorldOptions {
  controlMode?: ControlMode;
  characters?: Partial<Record<PlayerId, string>>;
}

export function computeStars(score: number, goals: readonly [number, number, number]): number {
  let stars = 0;
  for (const g of goals) {
    if (score >= g) stars++;
  }
  return stars;
}

function getChemicalColor(
  discipline: DisciplineDefinition,
  itemId: string | undefined,
  fallback?: string,
): string | undefined {
  if (itemId) {
    const color = discipline.items[itemId]?.pourColor ?? discipline.recipes[itemId]?.color;
    if (color) return color;
  }
  return fallback;
}

function findCompletedRecipe(
  matchingRecipes: readonly RecipeDefinition[],
  inputs: readonly string[],
): RecipeDefinition | undefined {
  return matchingRecipes.find((r) => r.inputs.length === inputs.length);
}

function remainingNeededItems(
  candidateRecipes: readonly RecipeDefinition[],
  existingInputs: readonly string[],
): string[] {
  const needed = new Set<string>();
  for (const recipe of candidateRecipes) {
    const remaining = [...recipe.inputs];
    let valid = true;
    for (const item of existingInputs) {
      const idx = remaining.indexOf(item);
      if (idx < 0) {
        valid = false;
        break;
      }
      remaining.splice(idx, 1);
    }
    if (valid) {
      if (recipe.ordered && remaining[0]) needed.add(remaining[0]);
      else for (const item of remaining) needed.add(item);
    }
  }
  return [...needed];
}

function doorSoundForPortal(kind: PortalKind, opening: boolean): SoundEffectId {
  switch (kind) {
    case "fire-door":
      return opening ? "door_fire_open" : "door_fire_close";
    case "airlock":
      return opening ? "door_airlock_open" : "door_airlock_close";
    case "mag-shield":
      return opening ? "door_mag_open" : "door_mag_close";
    case "sliding-glass":
    default:
      return opening ? "door_glass_open" : "door_glass_close";
  }
}

export function createWorld(
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  options: CreateWorldOptions = {},
): WorldState {
  const controlMode: ControlMode = options.controlMode ?? "solo";
  const p1Char = options.characters?.p1 ?? "cat";
  const p2Char = options.characters?.p2 ?? "calico";

  const players: PlayerState[] = [createPlayer("p1", p1Char, level.spawns.p1)];
  if (controlMode !== "solo") {
    players.push(createPlayer("p2", p2Char, level.spawns.p2));
  }

  const stations: Record<string, StationState> = {};
  for (const spec of level.stations) {
    const initialStock =
      spec.kind === "source"
        ? (spec.initialStock ?? 6)
        : spec.kind === "extinguisher"
          ? (spec.initialStock ?? 1)
          : spec.kind === "sand_bucket"
            ? (spec.initialStock ?? 6)
            : 0;
    stations[spec.id] = {
      id: spec.id,
      kind: spec.kind,
      stationType: spec.stationType,
      input: [],
      activeRecipeId: null,
      out: "",
      duration: 0,
      left: 0,
      ready: false,
      taps: 0,
      heat: 0,
      flashUntil: 0,
      stash: "",
      onFire: false,
      fireKind: undefined,
      burnTimer: 0,
      fireBurnAccum: 0,
      charred: false,
      damageCount: 0,
      stock: initialStock,
      maxStock: initialStock,
      safetyEnabled: spec.kind === "safety_control" ? (spec.initialSafetyEnabled ?? false) : false,
      needsBalance: false,
    };
  }

  const doorOpen: Record<string, number> = {};
  const doorDesiredOpen: Record<string, boolean> = {};
  for (const portal of level.lab?.portals ?? []) {
    if (isPortalWalkable(portal)) {
      doorOpen[portal.id] = 0;
      doorDesiredOpen[portal.id] = false;
    }
  }

  const experiments = (
    level.experiments.length > 0
      ? level.experiments
      : level.products.map((product, idx) => ({
          id: `exp-${idx + 1}`,
          product,
          title: `0${idx + 1} · ${discipline.items[product]?.name ?? product}`,
          subtitle: discipline.recipes[product]?.how ?? "",
        }))
  ).map((spec, idx) => ({
    ...spec,
    orderId: idx + 1,
    completed: false,
    completedAt: null,
  }));

  const orderSeq = experiments.length;
  const orders: OrderState[] = experiments.slice(0, 3).map((exp) => ({
    id: exp.orderId,
    product: exp.product,
    life: 999,
    left: 999,
  }));

  const world: WorldState = {
    levelId: level.id,
    disciplineId: discipline.id,
    controlMode,
    activePlayerId: "p1",
    mode: "ready",
    elapsed: 0,
    remaining: level.duration,
    duration: level.duration,
    score: 0,
    streak: 0,
    bestStreak: 0,
    completed: 0,
    missed: 0,
    boosts: 0,
    throwsLanded: 0,
    throwSeq: 0,
    thrownItems: [],
    robotDeliverUntil: 0,
    powerOverload: false,
    powerSurgeIn: level.powerSurge?.firstDelaySeconds ?? 0,
    overclockUntil: 0,
    robotTransfer: null,
    hazardsTriggered: 0,
    hazardsCleared: 0,
    discoveredAccidents: [],
    orderSeq,
    spillSeq: 0,
    incidentSeq: 0,
    droppedSeq: 0,
    focusOrderId: null,
    experiments,
    researchCompleted: false,
    alertPoints: 0,
    damageCost: 0,
    alertLevel: 0,
    integrity: 100,
    shatteredCount: 0,
    sprayedCount: 0,
    slipCount: 0,
    injuryCount: 0,
    firesActive: 0,
    lockdownTriggered: false,
    incidents: [],
    doorOpen,
    doorDesiredOpen,
    droppedItems: [],
    orders,
    players,
    stations,
    spills: [],
    finale: {
      active: false,
      seconds: level.finale.seconds,
      bonus: level.finale.bonus,
      products: [...level.finale.products],
      delivered: [],
    },
    message: {
      text: "",
      tone: "",
      until: 0,
    },
    guidance: {
      targetStationId: "",
      text: "",
      iconKey: "",
    },
  };

  for (const p of world.players) {
    p.nearestStation = findNearestStation(p, level);
    p.currentRoomId = findRoomAt(level.lab?.rooms, p.x, p.y)?.id ?? "";
  }
  world.guidance = computeGuidance(world, level, discipline);
  return world;
}

export function startWorld(world: WorldState, events: SimEvent[]): void {
  if (world.mode !== "ready") return;
  world.mode = "running";
  events.push({ type: "sound", sfx: "begin" });
}

export function finishSession(world: WorldState, level: LevelDefinition, events: SimEvent[]): void {
  if (world.mode === "ended") return;
  world.mode = "ended";
  const stars = computeStars(world.score, level.goals);
  events.push({ type: "sound", sfx: "end" });
  events.push({
    type: "roundEnd",
    score: world.score,
    stars,
    damageCost: world.damageCost,
    alertLevel: world.alertLevel,
  });
}

export function switchActivePlayer(world: WorldState, events: SimEvent[]): void {
  if (world.controlMode !== "solo-dual" || world.players.length < 2) return;
  const prevPlayer = world.players.find((p) => p.id === world.activePlayerId);
  if (prevPlayer && prevPlayer.holdingHeatStation) {
    const heldStation = world.stations[prevPlayer.holdingHeatStation];
    if (heldStation) heldStation.heat = 0;
    prevPlayer.holdingHeatStation = null;
  }
  world.activePlayerId = world.activePlayerId === "p1" ? "p2" : "p1";
  events.push({ type: "sound", sfx: "switch" });
}

export function toggleFocusOrder(world: WorldState, orderId: number, events: SimEvent[]): void {
  world.focusOrderId = world.focusOrderId === orderId ? null : orderId;
  world.message.until = 0;
  events.push({ type: "sound", sfx: "pop" });
}

export function restockSourceStation(
  world: WorldState,
  level: LevelDefinition,
  _discipline: DisciplineDefinition,
  stationId: string,
  events: SimEvent[],
): boolean {
  if (world.mode !== "running") return false;
  const spec = getStationSpec(level, stationId);
  const station = world.stations[stationId];
  if (!spec || !station || station.kind !== "source") return false;
  if (station.maxStock <= 0 || station.stock >= station.maxStock) return false;

  station.stock = station.maxStock;
  events.push(
    {
      type: "sourceRestocked",
      stationId: station.id,
      stock: station.stock,
      maxStock: station.maxStock,
    },
    { type: "sound", sfx: "ok" },
  );
  say(world, `已补领${spec.label} (${station.stock}/${station.maxStock})`, "good", 1.6, events);
  return true;
}

function finishProcessor(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  station: StationState,
  manual: boolean,
  actingPlayer: PlayerState | undefined,
  events: SimEvent[],
): void {
  station.left = 0;
  station.ready = true;
  station.burnTimer = 0;
  station.flashUntil = world.elapsed + 0.65;

  for (const p of world.players) {
    if (p.holdingHeatStation === station.id) {
      p.holdingHeatStation = null;
    }
  }

  const spec = getStationSpec(level, station.id);
  const [ax, ay] = spec?.anchor ?? [800, 400];
  events.push({
    type: "burst",
    x: ax,
    y: ay + 32,
    color: manual ? "#ffcf57" : "#a9ec74",
    count: manual ? 22 : 12,
  });
  events.push({ type: "sound", sfx: manual ? "boost" : "ding" });

  const skill = station.stationType ? discipline.stationSkills[station.stationType] : undefined;
  const activeRecipe =
    (station.activeRecipeId ? discipline.recipes[station.activeRecipeId] : undefined) ??
    discipline.recipes[station.out];
  const isAnalysis = activeRecipe?.mode === "analysis";
  if (manual) {
    world.boosts++;
    if (actingPlayer) actingPlayer.bump = 0.22;
    say(
      world,
      isAnalysis
        ? `${skill?.verb ?? "加速"}成功！按 E 签发检测报告`
        : `${skill?.verb ?? "加速"}成功！再按一次取走`,
      "good",
      1.3,
      events,
    );
  } else if (actingPlayer && !actingPlayer.hand && actingPlayer.nearestStation === station.id) {
    say(
      world,
      isAnalysis
        ? `${spec?.label ?? ""}检测完成，按 E 签发${getItemName(discipline, station.out)}报告`
        : `${getItemName(discipline, station.out)}好了，点${spec?.label ?? ""}或按 E 取走`,
      "good",
      1.35,
      events,
    );
  }
}

function checkSafetyRequirement(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  station: StationState,
  spec: LevelStationSpec,
  recipe: RecipeDefinition,
  events: SimEvent[],
): void {
  if (!recipe.requiresSafetyStation || !level.hazardsEnabled) return;
  const safetySt = world.stations[recipe.requiresSafetyStation];
  if (!safetySt || safetySt.safetyEnabled) return;

  const safetySpec = getStationSpec(level, recipe.requiresSafetyStation);
  const safetyName = safetySpec?.safetyLabel ?? safetySpec?.label ?? "安全防护开关";
  const title = `未开启${safetyName}`;
  const detail = `在未开启${safetyName}的情况下启动了${getItemName(discipline, recipe.output)}工艺，引发挥发暴露/氧化警报！`;
  const pos = stationFloorPos(level, spec);
  world.hazardsTriggered++;
  recordAlertIncident(world, 25, 6, "hazard", title, detail, pos, events, station.id);
  events.push(
    {
      type: "hazardTriggered",
      hazardId: `safety-bypass-${recipe.id}`,
      stationId: station.id,
      kind: "spill",
      color: recipe.color,
      damageCost: 0,
    },
    { type: "sound", sfx: "alarm" },
    { type: "shake", intensity: 7, duration: 0.24 },
  );
  for (const p of world.players) {
    if (distance(p, pos) <= 2.2) {
      damagePlayer(world, level, p, 10, "toxic", title, events, { applyToxicSeconds: 2.5 });
    }
  }
  say(world, `⚠ 未开启${safetyName}！请立即开启防护装置（安全警戒 +25）`, "danger", 2.8, events);
}

function startLoadedRecipe(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  station: StationState,
  spec: LevelStationSpec,
  doneRecipe: RecipeDefinition,
  speedMul: number,
  events: SimEvent[],
): void {
  const dur = doneRecipe.duration / Math.max(1, speedMul);
  station.activeRecipeId = doneRecipe.id;
  station.out = doneRecipe.output;
  station.duration = dur;
  station.taps = 0;
  station.heat = 0;
  if (doneRecipe.requiresBalance) {
    station.needsBalance = true;
    station.left = 0;
    say(world, "样品已装入，空手按 E 放入对称配平管并合盖启动！", "warn", 2.0, events);
  } else {
    station.needsBalance = false;
    station.left = dur;
    checkSafetyRequirement(world, level, discipline, station, spec, doneRecipe, events);
  }
}

export function assistStation(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  stationId: string,
  events: SimEvent[],
): void {
  if (!canAct(player)) return;
  const station = world.stations[stationId];
  if (!station || !station.stationType || station.left <= 0 || station.onFire) return;
  const skill = discipline.stationSkills[station.stationType];
  if (!skill) return;

  if (skill.kind === "window") {
    const value = computeSkillValue(station, skill);
    if (isInSkillZone(value, skill)) {
      const spec = getStationSpec(level, stationId);
      events.push({
        type: "stationAssist",
        playerId: player.id,
        stationId,
        kind: "window",
        color: spec?.tint,
      });
      finishProcessor(world, level, discipline, station, true, player, events);
    } else {
      say(world, "等白色指针进入绿区再按", "warn", 0.6, events);
      events.push({ type: "sound", sfx: "tap" });
    }
  } else if (skill.kind === "mash") {
    const isPhotonOrRf =
      station.stationType === "photoreactor" ||
      station.stationType === "plasma" ||
      station.stationType === "ftir";
    const isServo = station.stationType === "pipettor" || station.stationType === "glovebox";
    const spec = getStationSpec(level, stationId);
    station.taps++;
    events.push({
      type: "stationAssist",
      playerId: player.id,
      stationId,
      kind: "mash",
      color: spec?.tint,
    });
    if (station.taps >= skill.taps) {
      if (isPhotonOrRf) events.push({ type: "sound", sfx: "laser" });
      else if (isServo) events.push({ type: "sound", sfx: "servo" });
      finishProcessor(world, level, discipline, station, true, player, events);
    } else {
      const [ax, ay] = spec?.anchor ?? [800, 400];
      events.push({
        type: "sound",
        sfx: isPhotonOrRf ? "laser" : isServo ? "servo" : station.taps === 1 ? "stir" : "stir2",
      });
      events.push({
        type: "burst",
        x: ax,
        y: ay + 36,
        color: spec?.tint ?? (isPhotonOrRf ? "#d57dff" : "#ffbff3"),
        count: 9,
      });
    }
  } else {
    say(world, skill.hint, "", 1.1, events);
  }
}

export function beginHoldSkill(
  world: WorldState,
  discipline: DisciplineDefinition,
  player: PlayerState,
  stationId: string,
  events: SimEvent[],
): boolean {
  if (!canAct(player) || player.holdingHeatStation !== null) return false;
  if (world.players.some((p) => p.holdingHeatStation === stationId)) return false;
  if (!canAssistStation(world, player, stationId)) return false;
  const station = world.stations[stationId];
  if (!station?.stationType) return false;
  const skill = discipline.stationSkills[station.stationType];
  if (!skill || skill.kind !== "hold") return false;

  player.holdingHeatStation = stationId;
  player.bump = 0.2;
  station.heat = 0;
  world.message.until = 0;
  events.push({ type: "sound", sfx: "stir" });
  return true;
}

export function releaseHoldSkill(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  events: SimEvent[],
): void {
  const stationId = player.holdingHeatStation;
  if (!stationId) return;
  player.holdingHeatStation = null;

  const station = world.stations[stationId];
  if (!station?.stationType || !canAssistStation(world, player, stationId)) return;
  const skill = discipline.stationSkills[station.stationType];
  if (!skill || skill.kind !== "hold") return;

  if (isInSkillZone(station.heat, skill)) {
    const spec = getStationSpec(level, stationId);
    events.push({
      type: "stationAssist",
      playerId: player.id,
      stationId,
      kind: "hold",
      color: spec?.tint,
    });
    finishProcessor(world, level, discipline, station, true, player, events);
  } else if (station.heat > skill.high && level.hazardsEnabled) {
    const spec = getStationSpec(level, stationId);
    const hazard = findStationHazardByTrigger(discipline, "overheat", station.stationType);
    if (spec && hazard) {
      const chemColor = getChemicalColor(
        discipline,
        station.input[station.input.length - 1] || station.out,
        spec.tint,
      );
      triggerHazard(world, level, station, spec, hazard, events, chemColor);
      return;
    }
    say(world, "温度偏高，重新按住试试", "warn", 1.0, events);
    events.push({ type: "sound", sfx: "tap" });
  } else {
    say(
      world,
      station.heat < skill.low ? "松得太早了，等进绿区再松手" : "温度偏高，重新按住试试",
      "warn",
      1.0,
      events,
    );
    events.push({ type: "sound", sfx: "tap" });
  }
  station.heat = 0;
}

function syncOrdersFromExperiments(world: WorldState): void {
  const remaining = world.experiments.filter((exp) => !exp.completed);
  world.orders = remaining.slice(0, 3).map((exp) => ({
    id: exp.orderId,
    product: exp.product,
    life: 999,
    left: 999,
  }));
  if (world.focusOrderId !== null && !world.orders.some((o) => o.id === world.focusOrderId)) {
    world.focusOrderId = null;
  }
}

function awardScore(
  world: WorldState,
  level: LevelDefinition,
  amount: number,
  events: SimEvent[],
): number {
  const prevScore = world.score;
  world.score += amount;
  const milestoneIdx = level.goals.findIndex((g) => prevScore < g && world.score >= g);
  if (milestoneIdx >= 0) {
    events.push({ type: "starEarned", stars: milestoneIdx + 1 });
  }
  return milestoneIdx;
}

function deliverOrder(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  spec: LevelStationSpec,
  item: string,
  _targetOrder: OrderState | undefined,
  throwBonus: number,
  events: SimEvent[],
  analysisSummary?: string,
): number {
  world.streak++;
  world.bestStreak = Math.max(world.bestStreak, world.streak);
  world.completed++;

  if (analysisSummary !== undefined) {
    events.push({
      type: "analysisSignedOff",
      stationId: spec.id,
      product: item,
      summary: analysisSummary,
    });
  }

  const matchedExp = world.experiments.find((e) => !e.completed && e.product === item);
  let checklistJustFinished = false;
  if (matchedExp) {
    matchedExp.completed = true;
    matchedExp.completedAt = world.elapsed;
    const doneCount = world.experiments.filter((e) => e.completed).length;
    events.push({
      type: "experimentCompleted",
      taskId: matchedExp.id,
      product: item,
      completedCount: doneCount,
      totalCount: world.experiments.length,
    });
    if (doneCount === world.experiments.length && !world.researchCompleted) {
      world.researchCompleted = true;
      checklistJustFinished = true;
    }
  }

  const baseValue = discipline.recipes[item]?.value ?? 60;
  const completionBonus = checklistJustFinished ? level.finale.bonus : 0;
  const earned = baseValue + throwBonus + completionBonus;
  const milestoneIdx = awardScore(world, level, earned, events);

  if (checklistJustFinished) {
    events.push(
      { type: "confetti" },
      { type: "sound", sfx: "bell" },
      {
        type: "researchComplete",
        elapsed: world.elapsed,
        score: world.score,
        damageCost: world.damageCost,
      },
    );
  }

  const itemName = getItemName(discipline, item);
  const doneCount = world.experiments.filter((e) => e.completed).length;
  const labelText = checklistJustFinished
    ? analysisSummary
      ? `检测签发（${analysisSummary}）· 全部 ${world.experiments.length} 项实验达成！`
      : `全部 ${world.experiments.length} 项实验达成！可查看结题报告，或留下来继续探索`
    : analysisSummary
      ? `检测签发 (${doneCount}/${world.experiments.length}) · ${analysisSummary} +${earned}`
      : matchedExp
        ? `实验完成 (${doneCount}/${world.experiments.length}) · ${itemName} +${earned}`
        : throwBonus > 0
          ? `精准凌空投递 · ${itemName} +${earned}`
          : `额外样品入库 · ${itemName} +${earned}${milestoneIdx >= 0 ? ` · ${milestoneIdx + 1}★` : ""}`;
  say(world, labelText, "good", checklistJustFinished ? 3.8 : 2.1, events);

  const [ax, ay] = spec.anchor;
  events.push(
    { type: "burst", x: ax, y: ay + 4, color: throwBonus > 0 ? "#19a88e" : "#e59a1a", count: 24 },
    {
      type: "floatText",
      x: ax + (throwBonus > 0 || analysisSummary ? 0 : 107),
      y: ay - 32,
      text: checklistJustFinished
        ? "全套实验达成！"
        : analysisSummary
          ? `签发报告 +${earned}`
          : throwBonus > 0
            ? `凌空投递 +${earned}`
            : `+${earned}`,
      color: throwBonus > 0 || analysisSummary ? "#19a88e" : undefined,
    },
    { type: "sound", sfx: analysisSummary !== undefined ? "analysis_report" : "ok" },
  );
  if (analysisSummary === undefined && level.lab?.layout === "scifi") {
    world.robotDeliverUntil = world.elapsed + 1.35;
    events.push({ type: "robotDeliver", item }, { type: "sound", sfx: "servo" });
  }
  syncOrdersFromExperiments(world);
  return earned;
}

const EXTINGUISHER_HINT = "左键或按 Q 喷射 CO₂ · 靠近灭火器柜按 E 归位 · 按 G 放下";
const SAND_HINT = "靠近起火点按 E 或左键/Q 撒沙覆盖灭火 · 靠近消防沙桶按 E 归位 · 按 G 放下";

function nearbyCabinet(level: LevelDefinition, player: PlayerState, radius: number): string {
  return (
    level.stations.find((spec) => {
      if (spec.kind !== "extinguisher") return false;
      const position = level.lab?.positions[spec.id];
      return (
        (position && Math.hypot(player.x - position[0], player.y - position[1]) <= radius) ||
        spec.docks.some(([x, y]) => Math.hypot(player.x - x, player.y - y) <= radius)
      );
    })?.id ?? ""
  );
}

function nearbySandBucket(level: LevelDefinition, player: PlayerState, radius: number): string {
  return (
    level.stations.find((spec) => {
      if (spec.kind !== "sand_bucket") return false;
      const position = level.lab?.positions[spec.id];
      return (
        (position && Math.hypot(player.x - position[0], player.y - position[1]) <= radius) ||
        spec.docks.some(([x, y]) => Math.hypot(player.x - x, player.y - y) <= radius)
      );
    })?.id ?? ""
  );
}

export function interactAtStation(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  stationId: string,
  events: SimEvent[],
): void {
  if (!canAct(player)) return;

  // Empty-handed players standing right next to a dropped item pick it up cleanly (unless station is ready/processing/awaiting balance)
  if (!player.hand) {
    const stCheck = stationId ? world.stations[stationId] : undefined;
    const stationUrgent = Boolean(
      stCheck && (stCheck.ready || stCheck.left > 0 || stCheck.needsBalance),
    );
    if (!stationUrgent && pickupNearbyDroppedItem(world, discipline, player, events)) {
      return;
    }
  }

  // Legacy direct calls with no target use the tool outside the cabinet's return radius.
  // Keyboard interaction resolves a concrete target before reaching this path.
  if (player.hand === EXTINGUISHER_ITEM_ID && !stationId) {
    stationId = nearbyCabinet(level, player, 1.85);
    if (!stationId) {
      useHeldTool(world, level, discipline, player, events);
      return;
    }
  }
  if (player.hand === SAND_ITEM_ID && !stationId) {
    stationId = nearbySandBucket(level, player, 1.85);
    if (!stationId) {
      useHeldTool(world, level, discipline, player, events);
      return;
    }
  }

  if (!stationId) {
    if (!player.hand && clearNearbySpills(world, player, events)) return;
    say(world, "走近工位按 E，或直接点击工位", "warn", 1.7, events);
    return;
  }

  const spec = getStationSpec(level, stationId);
  const station = world.stations[stationId];
  if (!spec || !station) return;

  if (spec.face !== undefined) {
    player.face = spec.face;
  } else {
    const [cx, cy] = level.lab?.positions[stationId] ?? [0, -0.2];
    faceVector(player, cx - player.x, cy - player.y);
  }
  player.bump = 0.24;
  world.message.until = 0;

  // Handle station on fire first.
  if (station.onFire) {
    if (player.hand === SAND_ITEM_ID) {
      clearHazardWithSand(world, player, station, spec, events);
    } else if (player.hand === EXTINGUISHER_ITEM_ID) {
      clearHazardWithExtinguisher(world, player, station, spec, events);
    } else {
      say(
        world,
        station.fireKind === "metal"
          ? `${spec.label}发生金属/高温火情！CO₂ 无效，快去取消防黄沙覆盖扑灭！`
          : `${spec.label}着火了！快去拿灭火器扑灭！`,
        "danger",
        1.8,
        events,
      );
      events.push({ type: "sound", sfx: "bad" });
    }
    return;
  }

  // Safety control toggles work frictionlessly whether empty-handed or holding any item/tool
  if (station.kind === "safety_control") {
    station.safetyEnabled = !station.safetyEnabled;
    const label = spec.safetyLabel ?? spec.label;
    events.push({ type: "sound", sfx: station.safetyEnabled ? "safety_on" : "safety_off" });
    say(
      world,
      station.safetyEnabled ? `已开启${label}` : `已关闭${label}`,
      station.safetyEnabled ? "good" : "warn",
      1.8,
      events,
    );
    return;
  }

  if (player.hand === EXTINGUISHER_ITEM_ID && station.kind !== "extinguisher") {
    say(world, EXTINGUISHER_HINT, "warn", 2.5, events);
    return;
  }

  if (player.hand === SAND_ITEM_ID && station.kind !== "sand_bucket") {
    say(world, SAND_HINT, "warn", 2.2, events);
    return;
  }

  if (station.kind === "sand_bucket") {
    if (!player.hand) {
      if (station.stock <= 0) {
        events.push({ type: "sound", sfx: "bad" });
        say(world, `${spec.label}已空 (0/${station.maxStock})`, "warn", 1.8, events);
        return;
      }
      station.stock--;
      player.hand = SAND_ITEM_ID;
      player.handFreshUntil = 0;
      clearDecanting(player);
      emitTransfer(world, discipline, player, SAND_ITEM_ID, station.id, true, station.kind, events);
      events.push({ type: "sound", sfx: "sand_scoop" });
      say(world, "已舀取消防黄沙！靠近金属火或化学火按 E / 左键 / Q 覆盖扑灭", "good", 1.8, events);
    } else if (player.hand === SAND_ITEM_ID) {
      station.stock = Math.min(Math.max(6, station.maxStock), station.stock + 1);
      emitTransfer(world, discipline, player, player.hand, station.id, false, station.kind, events);
      player.hand = "";
      player.handFreshUntil = 0;
      clearDecanting(player);
      events.push({ type: "sound", sfx: "put" });
      say(world, "消防黄沙已放回沙桶", "good", 1.4, events);
    } else {
      say(world, "先放下手里的样品，才能舀取消防黄沙", "warn", 1.5, events);
      events.push({ type: "sound", sfx: "bad" });
    }
    return;
  }

  if (station.kind === "breaker") {
    if (world.powerOverload && level.powerSurge) {
      world.powerOverload = false;
      world.powerSurgeIn = level.powerSurge.intervalSeconds;
      world.overclockUntil = world.elapsed + level.powerSurge.overclockSeconds;
      const bonus = level.powerSurge.resetBonus;
      awardScore(world, level, bonus, events);
      const [ax, ay] = spec.anchor;
      events.push(
        { type: "powerReset", playerId: player.id, stationId: station.id, bonus },
        { type: "powerOverload", active: false },
        { type: "sound", sfx: "overclock" },
        { type: "burst", x: ax, y: ay, color: "#38bdf8", count: 26 },
        { type: "floatText", x: ax, y: ay - 22, text: `+${bonus} 超频抢修！`, color: "#38bdf8" },
      );
      say(
        world,
        `⚡ 电网抢修完成！+${bonus} 分，全舱超频 ${level.powerSurge.overclockSeconds} 秒！`,
        "good",
        2.2,
        events,
      );
    } else {
      if (!player.hand && clearNearbySpills(world, player, events)) return;
      say(world, "当前电网稳态运行；发生过载警报时按此台一键复位并触发超频", "", 1.7, events);
      events.push({ type: "sound", sfx: "tap" });
    }
    return;
  }

  if (station.kind === "extinguisher") {
    if (!player.hand) {
      if (station.stock <= 0) {
        events.push({ type: "sound", sfx: "bad" });
        const emptyMsg = world.players.some((p) => p.hand === EXTINGUISHER_ITEM_ID)
          ? "灭火器柜已空，CO₂ 灭火器正在队友手中"
          : world.droppedItems.some((d) => d.isExtinguisher)
            ? "灭火器柜已空，请先找回场内的 CO₂ 灭火器"
            : "灭火器柜已空 (0/1)";
        say(world, emptyMsg, "warn", 2.0, events);
        return;
      }
      station.stock--;
      player.hand = EXTINGUISHER_ITEM_ID;
      player.handFreshUntil = 0;
      clearDecanting(player);
      emitTransfer(
        world,
        discipline,
        player,
        EXTINGUISHER_ITEM_ID,
        station.id,
        true,
        station.kind,
        events,
      );
      events.push({ type: "sound", sfx: "pop" });
      say(
        world,
        "已取用 CO₂ 灭火器！左键或按 Q 喷射，靠近起火仪器按 E 或左键扑救",
        "good",
        1.6,
        events,
      );
    } else if (player.hand === EXTINGUISHER_ITEM_ID) {
      station.stock = Math.min(Math.max(1, station.maxStock), station.stock + 1);
      emitTransfer(world, discipline, player, player.hand, station.id, false, station.kind, events);
      player.hand = "";
      player.handFreshUntil = 0;
      clearDecanting(player);
      events.push({ type: "sound", sfx: "put" });
      say(world, "CO₂ 灭火器已归位", "good", 1.4, events);
    } else {
      say(world, "先放下手里的样品，才能拿灭火器", "warn", 1.5, events);
      events.push({ type: "sound", sfx: "bad" });
    }
    return;
  }

  if (station.kind === "processor") {
    const candidates = getRecipesForStation(discipline, station.stationType);
    if (station.ready) {
      const produced = station.out;
      const activeRecipe =
        (station.activeRecipeId ? discipline.recipes[station.activeRecipeId] : undefined) ??
        discipline.recipes[produced];
      if (player.hand && activeRecipe?.mode !== "analysis") {
        say(world, "先腾出手，可以把样品放到暂存台", "warn", 1.7, events);
        events.push({ type: "sound", sfx: "bad" });
        return;
      }
      station.ready = false;
      station.needsBalance = false;
      station.input = [];
      station.activeRecipeId = null;
      station.out = "";
      station.taps = 0;
      station.heat = 0;
      station.burnTimer = 0;
      station.flashUntil = 0;

      if (activeRecipe?.mode === "analysis") {
        const matchingOrders = world.orders.filter((o) => o.product === produced);
        const targetOrder =
          matchingOrders.find((o) => o.id === world.focusOrderId) ?? matchingOrders[0];
        const summary =
          activeRecipe.resultSummary ?? `${getItemName(discipline, produced)} 检测确认`;
        deliverOrder(world, level, discipline, spec, produced, targetOrder, 0, events, summary);
        return;
      }

      emitTransfer(world, discipline, player, produced, station.id, true, station.kind, events);
      player.hand = produced;
      player.handFreshUntil = 0;
      if (level.hotQuenchBonus && produced === level.hotQuenchBonus.hotItem) {
        player.handFreshUntil = world.elapsed + level.hotQuenchBonus.windowSeconds;
        say(
          world,
          `🔥 ${getItemName(discipline, produced)}正处红温！${level.hotQuenchBonus.windowSeconds} 秒内入杜瓦急冷额外 +${level.hotQuenchBonus.bonusScore} 分！`,
          "good",
          1.9,
          events,
        );
      } else if (level.freshnessBonus && level.freshnessBonus.items.includes(produced)) {
        player.handFreshUntil = world.elapsed + level.freshnessBonus.windowSeconds;
      }
      events.push({ type: "sound", sfx: "pop" });
      return;
    }

    if (station.needsBalance) {
      if (player.hand) {
        say(world, "请先腾出手，空手按 E 放入对称配平管并合盖启动", "warn", 1.7, events);
        events.push({ type: "sound", sfx: "bad" });
        return;
      }
      const pendingRecipe =
        (station.activeRecipeId ? discipline.recipes[station.activeRecipeId] : undefined) ??
        discipline.recipes[station.out];
      const dur = station.duration > 0 ? station.duration : (pendingRecipe?.duration ?? 4);
      station.needsBalance = false;
      station.duration = dur;
      station.left = dur;
      station.taps = 0;
      station.heat = 0;
      events.push({ type: "sound", sfx: "balance_lock" });
      say(world, "已放入对称配平管并合盖启动！", "good", 1.8, events);
      if (pendingRecipe) {
        checkSafetyRequirement(world, level, discipline, station, spec, pendingRecipe, events);
      }
      return;
    }

    if (station.left > 0) {
      if (!player.hand) {
        assistStation(world, level, discipline, player, station.id, events);
      } else {
        say(world, `还需 ${Math.ceil(station.left)} 秒，可以先准备别的实验`, "", 1.4, events);
      }
      return;
    }

    if (!player.hand) {
      if (clearNearbySpills(world, player, events)) return;
      const needed = remainingNeededItems(candidates, station.input);
      say(
        world,
        `这里需要${needed.map((k) => getItemName(discipline, k)).join("和")}`,
        "warn",
        1.7,
        events,
      );
      events.push({ type: "sound", sfx: "bad" });
      return;
    }

    const matching = canAcceptInput(candidates, station.input, player.hand);
    if (matching.length === 0) {
      const isDuplicateValidInput = candidates.some((r) => r.inputs.includes(player.hand));
      if (!isDuplicateValidInput && level.hazardsEnabled && level.wrongInputTriggersHazard) {
        const hazard = findWrongInputHazard(
          discipline,
          station.stationType,
          player.hand,
          station.input,
        );
        if (hazard) {
          const item = player.hand;
          const chemColor = getChemicalColor(discipline, item, spec.tint);
          clearDecanting(player);
          emitTransfer(world, discipline, player, item, station.id, false, station.kind, events);
          player.hand = "";
          player.handFreshUntil = 0;
          triggerHazard(world, level, station, spec, hazard, events, chemColor);
          return;
        }
      }
      const needed = remainingNeededItems(candidates, station.input);
      const altHint = discipline.items[player.hand]?.altDeliverHint;
      const benignTip = isDuplicateValidInput
        ? `釜内已加入${getItemName(discipline, player.hand)}，还需要${needed
            .map((k) => getItemName(discipline, k))
            .join("或")}`
        : discipline.recipes[player.hand]?.stationType === station.stationType
          ? `${getItemName(discipline, player.hand)}已在此工位完成加工，无需重复放入`
          : altHint
            ? altHint
            : level.products.includes(player.hand)
              ? `${getItemName(discipline, player.hand)}已是成品，请送至机械臂交付`
              : `这里需要${needed.map((k) => getItemName(discipline, k)).join("或")}`;
      say(world, benignTip, "warn", 1.7, events);
      events.push({ type: "sound", sfx: "bad" });
      return;
    }

    const item = player.hand;
    const wasHotQuench = Boolean(
      level.hotQuenchBonus &&
      item === level.hotQuenchBonus.hotItem &&
      station.stationType === level.hotQuenchBonus.targetStationType &&
      player.handFreshUntil > world.elapsed,
    );
    clearDecanting(player);
    emitTransfer(world, discipline, player, item, station.id, false, station.kind, events);
    station.input.push(item);
    player.hand = "";
    player.handFreshUntil = 0;
    events.push({ type: "sound", sfx: wasHotQuench ? "quench" : "put" });

    if (wasHotQuench && level.hotQuenchBonus) {
      const qBonus = level.hotQuenchBonus.bonusScore;
      awardScore(world, level, qBonus, events);
      const [ax, ay] = spec.anchor;
      events.push(
        { type: "thermalQuench", stationId: station.id, bonus: qBonus },
        { type: "burst", x: ax, y: ay, color: "#7dd3fc", count: 28 },
        { type: "floatText", x: ax, y: ay - 22, text: `+${qBonus} 炽热急冷！`, color: "#38bdf8" },
      );
      say(world, `🔥❄ 炽热急冷成功！+${qBonus} 分且淬冷提速！`, "good", 1.8, events);
    }

    const doneRecipe = findCompletedRecipe(matching, station.input);
    if (doneRecipe) {
      const speedMul =
        wasHotQuench && level.hotQuenchBonus ? level.hotQuenchBonus.speedMultiplier : 1;
      startLoadedRecipe(world, level, discipline, station, spec, doneRecipe, speedMul, events);
    } else {
      const nextNeeded = remainingNeededItems(matching, station.input);
      if (nextNeeded.length > 0) {
        say(
          world,
          `再加入${nextNeeded.map((k) => getItemName(discipline, k)).join("或")}`,
          "good",
          1.1,
          events,
        );
      }
    }
    return;
  }

  if (station.kind === "bin") {
    if (!player.hand) {
      if (clearNearbySpills(world, player, events)) return;
      say(world, "把不需要的试剂或样品带到这里回收", "", 1.5, events);
      return;
    }
    clearDecanting(player);
    emitTransfer(world, discipline, player, player.hand, station.id, false, station.kind, events);
    player.hand = "";
    player.handFreshUntil = 0;
    events.push({ type: "sound", sfx: "put" });
    return;
  }

  if (station.kind === "tray") {
    if (!station.stash && !player.hand) {
      if (clearNearbySpills(world, player, events)) return;
      say(world, "这里可以暂存或传递一件物品", "", 1.5, events);
      return;
    }
    const prevHand = player.hand;
    const prevStash = station.stash;
    clearDecanting(player);
    if (prevHand) {
      emitTransfer(world, discipline, player, prevHand, station.id, false, station.kind, events);
    }
    player.hand = prevStash;
    player.handFreshUntil = 0;
    if (prevStash) {
      emitTransfer(world, discipline, player, prevStash, station.id, true, station.kind, events);
    }
    station.stash = prevHand;
    events.push({ type: "sound", sfx: "put" });
    return;
  }

  if (station.kind === "deliver") {
    const isFinishedProduct = level.products.includes(player.hand);
    if (!isFinishedProduct) {
      if (!player.hand && clearNearbySpills(world, player, events)) return;
      const altHint = discipline.items[player.hand]?.altDeliverHint;
      const msg = !player.hand
        ? "带上做好的实验样品到这里交付，或随便拿试剂去搞点破坏"
        : altHint
          ? altHint
          : "这里接收成品，先按实验清单加工原料";
      say(world, msg, "warn", 1.7, events);
      events.push({ type: "sound", sfx: "bad" });
      return;
    }

    const matchingOrders = world.orders.filter((o) => o.product === player.hand);
    const targetOrder =
      matchingOrders.find((o) => o.id === world.focusOrderId) ?? matchingOrders[0];

    const item = player.hand;
    const isFreshDelivery = Boolean(
      level.freshnessBonus &&
      level.freshnessBonus.items.includes(item) &&
      player.handFreshUntil > world.elapsed,
    );
    const freshExtra =
      isFreshDelivery && level.freshnessBonus ? level.freshnessBonus.bonusScore : 0;
    clearDecanting(player);
    emitTransfer(world, discipline, player, item, station.id, false, station.kind, events);
    player.hand = "";
    player.handFreshUntil = 0;
    deliverOrder(world, level, discipline, spec, item, targetOrder, freshExtra, events);
    if (freshExtra > 0) {
      const [ax, ay] = spec.anchor;
      events.push({
        type: "floatText",
        x: ax,
        y: ay - 44,
        text: `+${freshExtra} 活体保鲜！`,
        color: "#34d399",
      });
    }
    return;
  }

  if (station.kind === "source" && spec.providesItem) {
    if (player.hand === spec.providesItem) {
      if (station.stock < station.maxStock) {
        const returned = player.hand;
        station.stock++;
        clearDecanting(player);
        emitTransfer(world, discipline, player, returned, station.id, false, station.kind, events);
        player.hand = "";
        player.handFreshUntil = 0;
        events.push({ type: "sound", sfx: "put" });
        say(
          world,
          `已将${getItemName(discipline, returned)}放回试剂台 (${station.stock}/${station.maxStock})`,
          "good",
          1.5,
          events,
        );
      } else {
        say(
          world,
          `${spec.label}货架已满 (${station.stock}/${station.maxStock})，可按 G 放置或送往危废桶`,
          "warn",
          1.6,
          events,
        );
        events.push({ type: "sound", sfx: "bad" });
      }
      return;
    }
    if (player.hand) {
      say(
        world,
        `手里已有${getItemName(discipline, player.hand)}，可按 G 放下或暂存`,
        "warn",
        1.7,
        events,
      );
      events.push({ type: "sound", sfx: "bad" });
      return;
    }
    if (station.stock <= 0) {
      events.push({ type: "sound", sfx: "bad" });
      say(
        world,
        `${spec.label}已用完 (0/${station.maxStock})，请拾取场内剩余试剂瓶，或按 R / 点击「补领试剂」申请补货`,
        "warn",
        2.4,
        events,
      );
      return;
    }
    station.stock--;
    const itemId = spec.providesItem;
    const color = discipline.items[itemId]?.pourColor ?? spec.tint ?? "#4aa8b8";
    const decantDuration = 0.68;
    player.hand = itemId;
    player.handFreshUntil = 0;
    player.decanting = {
      stationId: station.id,
      item: itemId,
      color,
      elapsed: 0,
      duration: decantDuration,
    };
    player.showHandAt = world.elapsed + decantDuration;
    player.reach = world.elapsed + decantDuration;
    events.push(
      {
        type: "sourceDecant",
        playerId: player.id,
        stationId: station.id,
        item: itemId,
        color,
        duration: decantDuration,
      },
      { type: "sound", sfx: "decant" },
    );
    if (station.stock === 1) {
      say(world, `${spec.label}仅剩 1 瓶 (1/${station.maxStock})`, "warn", 1.5, events);
    } else if (station.stock === 0) {
      say(
        world,
        `${spec.label}最后一瓶已取走 (0/${station.maxStock})，用完后可按 R 补领`,
        "warn",
        1.9,
        events,
      );
    }
  }
}

export function commandGoToStation(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  playerId: PlayerId,
  stationId: string,
  events: SimEvent[],
): void {
  if (world.mode === "ready") startWorld(world, events);
  if (world.mode !== "running") return;
  const player = world.players.find((p) => p.id === playerId);
  const spec = getStationSpec(level, stationId);
  if (!player || !spec || !canAct(player)) return;

  player.dash = 0;
  if (findNearestStation(player, level) === stationId) {
    player.route = [];
    player.destination = "";
    interactAtStation(world, level, discipline, player, stationId, events);
    return;
  }

  const paths = spec.docks
    .map(([x, y]) => findPlayerPath(level, player, { x, y }))
    .filter((p) => p.length > 0);
  if (paths.length === 0) return;

  const pathLen = (pts: Vec2[]): number =>
    pts.reduce(
      (sum, pt, idx) => sum + distance(pt, idx > 0 ? (pts[idx - 1] ?? player) : player),
      0,
    );
  paths.sort((a, b) => pathLen(a) - pathLen(b));
  player.route = paths[0] ?? [];
  player.destination = stationId;
}

export function commandWalkToFloor(
  world: WorldState,
  level: LevelDefinition,
  playerId: PlayerId,
  floorPos: Vec2,
): void {
  if (world.mode !== "running") return;
  const player = world.players.find((p) => p.id === playerId);
  if (!player || !canAct(player)) return;
  player.destination = "";
  player.route = findPlayerPath(level, player, floorPos);
}

export function throwHeldItem(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  events: SimEvent[],
  explicitStationId?: string,
  throwTarget?: PlacementTarget,
): boolean {
  if (world.mode !== "running" || !canAct(player)) return false;
  if (!player.hand) {
    say(world, "手里空空的，拿上试剂或灭火器再按 F 抛掷", "warn", 1.2, events);
    return false;
  }
  if (player.hand === EXTINGUISHER_ITEM_ID || player.hand === SAND_ITEM_ID) {
    return dropHeldItem(world, level, discipline, player, events, true, throwTarget);
  }
  if (!explicitStationId && (throwTarget?.onBench || player.z >= 0.7)) {
    return dropHeldItem(world, level, discipline, player, events, true, throwTarget);
  }

  let targetStationId: string | undefined;
  let to: Vec2;
  const maxRange = 5.8;

  if (explicitStationId) {
    const spec = getStationSpec(level, explicitStationId);
    if (!spec) return false;
    const sp = stationFloorPos(level, spec);
    const d = distance(player, sp);
    faceVector(player, sp.x - player.x, sp.y - player.y);
    if (d <= maxRange + 1.2) {
      targetStationId = spec.id;
      to = sp;
    } else {
      const ratio = maxRange / Math.max(0.01, d);
      to = {
        x: clamp(player.x + (sp.x - player.x) * ratio, level.bounds.minX, level.bounds.maxX),
        y: clamp(player.y + (sp.y - player.y) * ratio, level.bounds.minY, level.bounds.maxY),
      };
    }
  } else {
    const { fx, fy } = getAimVector(player);

    // Smart aim-assist: lock onto an eligible station or empty-handed teammate in forward cone
    let bestScore = Infinity;
    let bestPos: Vec2 | undefined;
    for (const mate of world.players) {
      if (mate.id === player.id || mate.hand || !canAct(mate)) continue;
      const dx = mate.x - player.x;
      const dy = mate.y - player.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.6 || d > maxRange) continue;
      const cos = (dx * fx + dy * fy) / d;
      if (cos < 0.68) continue;
      const score = d * (1.35 - cos * 0.45) - 1.4;
      if (score < bestScore) {
        bestScore = score;
        targetStationId = undefined;
        bestPos = { x: mate.x, y: mate.y };
      }
    }
    for (const spec of level.stations) {
      if (
        spec.kind !== "processor" &&
        spec.kind !== "tray" &&
        spec.kind !== "deliver" &&
        spec.kind !== "bin" &&
        spec.kind !== "breaker"
      ) {
        continue;
      }
      const sp = stationFloorPos(level, spec);
      const dx = sp.x - player.x;
      const dy = sp.y - player.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.4 || d > maxRange) continue;
      const cos = (dx * fx + dy * fy) / d;
      if (cos < 0.64) continue;
      const st = world.stations[spec.id];
      let priorityBias = 0;
      if (st?.kind === "processor" && !st.onFire && st.left <= 0 && !st.ready) {
        const recs = getRecipesForStation(discipline, st.stationType);
        if (canAcceptInput(recs, st.input, player.hand).length > 0) priorityBias = -1.6;
      } else if (st?.kind === "deliver" && world.orders.some((o) => o.product === player.hand)) {
        priorityBias = -1.8;
      } else if (st?.kind === "tray" && !st.stash) {
        priorityBias = -0.6;
      }
      const score = d * (1.35 - cos * 0.45) + priorityBias;
      if (score < bestScore) {
        bestScore = score;
        targetStationId = spec.id;
        bestPos = sp;
      }
    }

    if (bestPos) {
      to = bestPos;
    } else {
      to = {
        x: clamp(player.x + fx * 3.4, level.bounds.minX, level.bounds.maxX),
        y: clamp(player.y + fy * 3.4, level.bounds.minY, level.bounds.maxY),
      };
    }
  }

  const item = player.hand;
  const color = discipline.items[item]?.pourColor ?? discipline.recipes[item]?.color ?? "#00e5ff";
  const dist = distance(player, to);
  const duration = clamp(0.24 + dist * 0.045, 0.24, 0.46);
  const thrown: ThrownItemState = {
    id: ++world.throwSeq,
    playerId: player.id,
    item,
    from: { x: player.x, y: player.y },
    to,
    targetStationId,
    elapsed: 0,
    duration,
    color,
  };
  world.thrownItems.push(thrown);
  player.hand = "";
  player.handFreshUntil = 0;
  clearDecanting(player);
  player.route = [];
  player.destination = "";
  player.reach = world.elapsed + 0.22;
  player.bump = 0.2;
  events.push({ type: "sound", sfx: "throw" });
  return true;
}

export function commandThrowToStation(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  playerId: PlayerId,
  stationId: string,
  events: SimEvent[],
): void {
  if (world.mode === "ready") startWorld(world, events);
  if (world.mode !== "running") return;
  const player = world.players.find((p) => p.id === playerId);
  if (!player) return;
  throwHeldItem(world, level, discipline, player, events, stationId);
}

function resolveThrownLanding(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  thrown: ThrownItemState,
  events: SimEvent[],
): void {
  // 1. Check teammate catch
  const catcher = world.players.find(
    (p) => p.id !== thrown.playerId && !p.hand && canAct(p) && distance(p, thrown.to) <= 1.25,
  );
  if (catcher) {
    catcher.hand = thrown.item;
    catcher.handFreshUntil = 0;
    catcher.holdingHeatStation = null;
    clearDecanting(catcher);
    catcher.bump = 0.22;
    world.throwsLanded++;
    const pt = floorToStage(catcher);
    events.push(
      { type: "sound", sfx: "pop" },
      { type: "throwLanded", x: catcher.x, y: catcher.y, hit: true, color: thrown.color },
      { type: "floatText", x: pt.x, y: pt.y - 95, text: "接住了！", color: "#58ffd6" },
    );
    say(world, "漂亮传球！队友稳稳接住", "good", 1.3, events);
    return;
  }

  // 2. Check target station
  const spec = thrown.targetStationId ? getStationSpec(level, thrown.targetStationId) : undefined;
  const st = spec ? world.stations[spec.id] : undefined;
  if (spec && st) {
    if (st.kind === "breaker") {
      // Throwing liquid/glassware into the master power console shorts the entire grid!
      st.charred = true;
      st.damageCount++;
      world.powerOverload = true;
      world.shatteredCount++;
      const shortSeverity = 50;
      recordAlertIncident(
        world,
        shortSeverity,
        14,
        "overload",
        "主控电闸短路爆弧",
        "向高压主控电闸砸入试剂瓶，引发全舱短路跳闸与电弧四溅！",
        thrown.to,
        events,
        st.id,
      );
      events.push(
        { type: "powerOverload", active: true },
        { type: "sound", sfx: "explosion" },
        { type: "shake", intensity: 14, duration: 0.42 },
        {
          type: "glassShatter",
          x: thrown.to.x,
          y: thrown.to.y,
          color: thrown.color,
          isLiquid: true,
          cost: 0,
        },
        { type: "throwLanded", x: thrown.to.x, y: thrown.to.y, hit: false, color: thrown.color },
      );
      say(
        world,
        `⚡ 主控电闸被砸短路！全舱跳闸 · 安全警戒 +${shortSeverity}`,
        "danger",
        2.4,
        events,
      );
      return;
    }

    if (!st.onFire && st.kind === "processor" && st.left <= 0 && !st.ready && !st.needsBalance) {
      const candidates = getRecipesForStation(discipline, st.stationType);
      const matching = canAcceptInput(candidates, st.input, thrown.item);
      if (matching.length > 0) {
        st.input.push(thrown.item);
        world.throwsLanded++;
        awardScore(world, level, 10, events);
        const doneRecipe = findCompletedRecipe(matching, st.input);
        if (doneRecipe) {
          startLoadedRecipe(world, level, discipline, st, spec, doneRecipe, 1, events);
        }
        const [ax, ay] = spec.anchor;
        events.push(
          { type: "sound", sfx: "boost" },
          { type: "burst", x: ax, y: ay, color: "#19a88e", count: 18 },
          { type: "floatText", x: ax, y: ay - 36, text: "精准投料 +10", color: "#19a88e" },
          { type: "throwLanded", x: thrown.to.x, y: thrown.to.y, hit: true, color: thrown.color },
        );
        if (!doneRecipe?.requiresBalance) {
          say(world, `精准投进${spec.label}！+10`, "good", 1.3, events);
        }
        return;
      }
      const isDuplicateValidInput = candidates.some((r) => r.inputs.includes(thrown.item));
      if (!isDuplicateValidInput && level.hazardsEnabled && level.wrongInputTriggersHazard) {
        const hazard = findWrongInputHazard(discipline, st.stationType, thrown.item, st.input);
        if (hazard) {
          triggerHazard(world, level, st, spec, hazard, events, thrown.color);
          return;
        }
      }
    } else if (
      !st.onFire &&
      st.kind === "processor" &&
      (st.left > 0 || st.ready || st.needsBalance)
    ) {
      // Throwing glassware straight at a running or loaded precision instrument damages & disrupts it!
      st.charred = true;
      st.damageCount++;
      world.shatteredCount++;
      const sabotageSeverity = 22;
      recordAlertIncident(
        world,
        sabotageSeverity,
        8,
        "sabotage",
        `砸损${spec.label}`,
        `将器皿直接砸向运行中的${spec.label}，玻璃碎裂飞溅！`,
        thrown.to,
        events,
        st.id,
      );
      events.push(
        { type: "sound", sfx: "shatter" },
        { type: "shake", intensity: 9, duration: 0.26 },
        {
          type: "glassShatter",
          x: thrown.to.x,
          y: thrown.to.y,
          color: thrown.color,
          isLiquid: getItemMatter(discipline, thrown.item) === "liquid",
          matter: toSpillMatter(getItemMatter(discipline, thrown.item)),
          cost: 0,
        },
        { type: "throwLanded", x: thrown.to.x, y: thrown.to.y, hit: false, color: thrown.color },
      );
      say(world, `💥 直接砸中${spec.label}！安全警戒 +${sabotageSeverity}`, "danger", 2.0, events);
      return;
    } else if (!st.onFire && st.kind === "tray" && !st.stash) {
      st.stash = thrown.item;
      world.throwsLanded++;
      const [ax, ay] = spec.anchor;
      events.push(
        { type: "sound", sfx: "put" },
        { type: "floatText", x: ax, y: ay - 30, text: "稳稳上台！", color: "#19a88e" },
        { type: "throwLanded", x: thrown.to.x, y: thrown.to.y, hit: true, color: thrown.color },
      );
      return;
    } else if (!st.onFire && st.kind === "bin") {
      const [ax, ay] = spec.anchor;
      events.push(
        { type: "sound", sfx: "put" },
        { type: "floatText", x: ax, y: ay - 30, text: "空心入桶！", color: "#526070" },
        { type: "throwLanded", x: thrown.to.x, y: thrown.to.y, hit: true, color: thrown.color },
      );
      return;
    } else if (!st.onFire && st.kind === "deliver" && level.products.includes(thrown.item)) {
      const matchingOrders = world.orders.filter((o) => o.product === thrown.item);
      const targetOrder =
        matchingOrders.find((o) => o.id === world.focusOrderId) ?? matchingOrders[0];
      world.throwsLanded++;
      events.push({
        type: "throwLanded",
        x: thrown.to.x,
        y: thrown.to.y,
        hit: true,
        color: thrown.color,
      });
      deliverOrder(world, level, discipline, spec, thrown.item, targetOrder, 15, events);
      return;
    }
  }

  // 3. Missed or intentionally hurled at floor -> visceral borosilicate shatter + persistent mess + damage cost!
  const spillObstacles =
    level.lab?.rooms && level.lab.rooms.length > 0
      ? [...level.obstacles, ...computeRoomVoidObstacles(level.lab.rooms, level.lab.portals, 0.28)]
      : level.obstacles;
  let safeSpill = boundedPosition(
    clamp(thrown.to.x, level.bounds.minX + 0.3, level.bounds.maxX - 0.3),
    clamp(thrown.to.y, level.bounds.minY + 0.3, level.bounds.maxY - 0.3),
    level.bounds,
    spillObstacles,
  );
  if (
    level.lab?.rooms &&
    level.lab.rooms.length > 0 &&
    !isInsideRoomUnion(level, safeSpill.x, safeSpill.y, 0.28)
  ) {
    safeSpill = boundedPosition(thrown.from.x, thrown.from.y, level.bounds, spillObstacles);
  }
  const spillX = safeSpill.x;
  const spillY = safeSpill.y;
  const itemMatter = getItemMatter(discipline, thrown.item);
  const spillMatter = toSpillMatter(itemMatter);
  const isLiquid = spillMatter === "liquid";
  world.shatteredCount++;
  const shatterSeverity = isLiquid ? 10 : 12;
  world.spills.push({
    id: ++world.spillSeq,
    stationId: thrown.targetStationId ?? "bin",
    x: spillX,
    y: spillY,
    radius: spillMatter === "powder" ? 0.86 : spillMatter === "shards" ? 0.82 : 0.92,
    color: thrown.color,
    remaining: 180,
    matter: spillMatter,
    toxic: Boolean(discipline.items[thrown.item]?.toxic),
  });
  const itemName = getItemName(discipline, thrown.item);
  const detailText =
    spillMatter === "liquid"
      ? `${itemName}烧瓶砸碎在地，化学液体四处漫溢。`
      : spillMatter === "powder"
        ? `${itemName}摔落在地，干燥粉末散落一地。`
        : spillMatter === "frost"
          ? `${itemName}杜瓦摔裂在地，低温白霜瞬间铺满地面。`
          : `${itemName}摔碎在地，固体碎块散落一地。`;
  recordAlertIncident(
    world,
    shatterSeverity,
    3,
    "shatter",
    `摔碎${itemName}`,
    detailText,
    { x: spillX, y: spillY },
    events,
  );
  const pt = floorToStage({ x: spillX, y: spillY });
  events.push(
    { type: "sound", sfx: spillMatter === "powder" ? "sand_douse" : "shatter" },
    { type: "burst", x: pt.x, y: pt.y, color: thrown.color, count: 26 },
    {
      type: "floatText",
      x: pt.x,
      y: pt.y - 38,
      text:
        spillMatter === "powder" ? "粉末散落！" : spillMatter === "shards" ? "摔碎！" : "碎瓶！",
      color: "#dc2626",
    },
    { type: "shake", intensity: 7, duration: 0.2 },
    {
      type: "glassShatter",
      x: spillX,
      y: spillY,
      color: thrown.color,
      isLiquid,
      matter: spillMatter,
      cost: 0,
    },
    { type: "throwLanded", x: spillX, y: spillY, hit: false, color: thrown.color },
  );
  say(world, `💥 摔碎${itemName}！安全警戒 +${shatterSeverity}`, "warn", 1.6, events);
  if (
    (spillMatter === "liquid" || spillMatter === "powder") &&
    discipline.items[thrown.item]?.toxic
  ) {
    for (const p of world.players) {
      if (distance(p, { x: spillX, y: spillY }) <= 1.35) {
        damagePlayer(
          world,
          level,
          p,
          8,
          "toxic",
          spillMatter === "powder" ? "有毒粉尘扬散" : "有毒试剂飞溅",
          events,
          { applyToxicSeconds: 2.5 },
        );
      }
    }
  }
}

function interactNearby(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  input: PlayerInputFrame,
  events: SimEvent[],
): void {
  const nearId = player.nearestStation;
  if (player.hand === EXTINGUISHER_ITEM_ID) {
    const nearSt = world.stations[nearId];
    const target =
      nearSt?.onFire || nearSt?.kind === "safety_control"
        ? nearId
        : nearbyCabinet(level, player, 1.95);
    if (target) interactAtStation(world, level, discipline, player, target, events);
    else say(world, EXTINGUISHER_HINT, "", 2.5, events);
    return;
  }
  if (player.hand === SAND_ITEM_ID) {
    const nearSt = world.stations[nearId];
    const target =
      nearSt?.onFire || nearSt?.kind === "safety_control"
        ? nearId
        : nearbySandBucket(level, player, 1.95);
    if (target) interactAtStation(world, level, discipline, player, target, events);
    else say(world, SAND_HINT, "", 2.2, events);
    return;
  }

  if (
    !player.hand &&
    typeof input.pickupDroppedId === "number" &&
    pickupDroppedItemById(world, discipline, player, input.pickupDroppedId, events)
  ) {
    return;
  }
  if (nearId && beginHoldSkill(world, discipline, player, nearId, events)) return;

  interactAtStation(world, level, discipline, player, nearId, events);
}

function movePlayer(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  input: PlayerInputFrame,
  dt: number,
  events: SimEvent[],
): void {
  const arrivedAt = advancePlayerMotion(world, level, discipline, player, input, dt, events);
  if (arrivedAt === null) {
    if (input.interactReleased) {
      releaseHoldSkill(world, level, discipline, player, events);
    }
    return;
  }

  // A deliberate action overrides an automatic station interaction on the same frame.
  const usedTool = input.useToolPressed && useHeldTool(world, level, discipline, player, events);
  if (input.interactPressed || usedTool) {
    player.route = [];
    player.destination = "";
  } else if (arrivedAt) {
    interactAtStation(world, level, discipline, player, arrivedAt, events);
  }

  if (input.jumpPressed) {
    triggerJumpOrClimb(world, level, player, events);
  }
  if (input.dropPressed) {
    dropHeldItem(world, level, discipline, player, events, false, input.dropTarget);
  }
  if (input.throwPressed) {
    throwHeldItem(world, level, discipline, player, events, undefined, input.throwTarget);
  }

  if (input.interactPressed && !usedTool) {
    interactNearby(world, level, discipline, player, input, events);
  }
  if (input.interactReleased) {
    releaseHoldSkill(world, level, discipline, player, events);
  }

  if (player.recoveringTimer > 0) return;
  updatePlayerVertical(level, player, dt);
  updatePlayerHealth(world, level, discipline, player, dt, events);
}

export function stepWorld(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  inputs: Partial<Record<PlayerId, PlayerInputFrame>>,
  dt: number,
): SimEvent[] {
  const events: SimEvent[] = [];
  if (world.mode !== "running") return events;

  world.elapsed += dt;
  world.remaining = Math.max(0, world.duration - world.elapsed);

  // Update thrown projectiles in flight
  if (world.thrownItems.length > 0) {
    const stillFlying: ThrownItemState[] = [];
    for (const item of world.thrownItems) {
      item.elapsed += dt;
      if (item.elapsed >= item.duration) {
        resolveThrownLanding(world, level, discipline, item, events);
      } else {
        stillFlying.push(item);
      }
    }
    world.thrownItems = stillFlying;
  }

  // Update floor spills (long-lived in sandbox mode so destruction visibly accumulates)
  for (const spill of world.spills) {
    spill.remaining -= dt;
  }
  world.spills = world.spills.filter((s) => s.remaining > 0);

  // Bay 04: Periodic Power-Overload Surge & Breaker Overclock
  if (level.powerSurge && !world.powerOverload) {
    world.powerSurgeIn = Math.max(0, world.powerSurgeIn - dt);
    if (world.powerSurgeIn === 0) {
      world.powerOverload = true;
      events.push(
        { type: "powerOverload", active: true },
        { type: "sound", sfx: "overload" },
        { type: "shake", intensity: 7, duration: 0.25 },
      );
      say(world, "⚡ 电网过载！可前往主控电闸台复位超频，或放任不管", "danger", 2.8, events);
    }
  }

  // Bay 04: Interactive Central Robot Arm Hub Auto-Transfer & Auto-Deliver
  if (level.robotHub) {
    if (world.robotTransfer) {
      world.robotTransfer.elapsed += dt;
      if (world.robotTransfer.elapsed >= world.robotTransfer.duration) {
        const transfer = world.robotTransfer;
        world.robotTransfer = null;
        const targetSpec = getStationSpec(level, transfer.toStationId);
        const targetStation = world.stations[transfer.toStationId];
        let deliveredOrLoaded = false;
        if (targetSpec && targetStation) {
          if (targetSpec.kind === "deliver") {
            const targetOrder = world.orders.find((o) => o.product === transfer.item);
            deliverOrder(
              world,
              level,
              discipline,
              targetSpec,
              transfer.item,
              targetOrder,
              level.robotHub.bonusScore,
              events,
            );
            const [ax, ay] = targetSpec.anchor;
            events.push({
              type: "floatText",
              x: ax,
              y: ay - 44,
              text: `+${level.robotHub.bonusScore} 机械臂协同！`,
              color: "#38bdf8",
            });
            deliveredOrLoaded = true;
          } else if (
            targetSpec.kind === "processor" &&
            !targetStation.onFire &&
            !targetStation.ready &&
            !targetStation.needsBalance &&
            targetStation.left <= 0
          ) {
            const recs = getRecipesForStation(discipline, targetStation.stationType);
            const matching = canAcceptInput(recs, targetStation.input, transfer.item);
            if (matching.length > 0) {
              targetStation.input.push(transfer.item);
              events.push({ type: "sound", sfx: "servo" });
              const done = findCompletedRecipe(matching, targetStation.input);
              if (done) {
                startLoadedRecipe(
                  world,
                  level,
                  discipline,
                  targetStation,
                  targetSpec,
                  done,
                  1,
                  events,
                );
              }
              if (!done?.requiresBalance) {
                say(
                  world,
                  `机械臂已将${getItemName(discipline, transfer.item)}自动送入${targetSpec.label}`,
                  "good",
                  1.5,
                  events,
                );
              }
              deliveredOrLoaded = true;
            }
          }
        }
        if (!deliveredOrLoaded) {
          const hubTray = world.stations[transfer.fromStationId];
          if (hubTray && !hubTray.stash) {
            hubTray.stash = transfer.item;
          } else {
            const fallbackPos = level.lab?.positions[transfer.fromStationId] ?? [0, 0];
            const safePos = boundedPosition(
              fallbackPos[0],
              fallbackPos[1],
              level.bounds,
              level.obstacles,
            );
            const color =
              discipline.items[transfer.item]?.pourColor ??
              discipline.recipes[transfer.item]?.color ??
              "#8fd5e8";
            const dropId = ++world.droppedSeq;
            pushDroppedItem(world, {
              id: dropId,
              item: transfer.item,
              x: safePos.x,
              y: safePos.y,
              z: 0.12,
              yaw: 0,
              onBench: false,
              color,
              isExtinguisher: transfer.item === EXTINGUISHER_ITEM_ID,
            });
            events.push({
              type: "itemDropped",
              id: dropId,
              playerId: world.activePlayerId,
              item: transfer.item,
              x: safePos.x,
              y: safePos.y,
              z: 0.12,
              vx: 0,
              vy: 0,
              vz: 0.1,
              thrown: false,
              isExtinguisher: transfer.item === EXTINGUISHER_ITEM_ID,
              color,
            });
          }
          say(
            world,
            `目标工位正忙，机械臂已将${getItemName(discipline, transfer.item)}退回`,
            "warn",
            1.6,
            events,
          );
        }
      }
    } else {
      const hubTray = world.stations[level.robotHub.trayStationId];
      if (hubTray?.stash) {
        const item = hubTray.stash;
        const deliverSpec = level.stations.find((s) => s.kind === "deliver");
        const isFinished = level.products.includes(item);
        const eligibleProcs = level.stations.filter((s) => {
          if (s.kind !== "processor") return false;
          const st = world.stations[s.id];
          if (!st || st.onFire || st.ready || st.needsBalance || st.left > 0) return false;
          const recs = getRecipesForStation(discipline, s.stationType);
          return canAcceptInput(recs, st.input, item).length > 0;
        });
        const waitingProc = eligibleProcs.find(
          (s) => (world.stations[s.id]?.input.length ?? 0) > 0,
        );
        const anyProc = waitingProc ?? eligibleProcs[0];
        const neededForIncompleteExp = world.experiments.some(
          (e) => !e.completed && e.product === item,
        );

        let destId = "";
        if (waitingProc) {
          destId = waitingProc.id;
        } else if (isFinished && deliverSpec && neededForIncompleteExp) {
          destId = deliverSpec.id;
        } else if (anyProc) {
          destId = anyProc.id;
        } else if (isFinished && deliverSpec) {
          destId = deliverSpec.id;
        }
        if (destId) {
          hubTray.stash = "";
          world.robotTransfer = {
            item,
            fromStationId: hubTray.id,
            toStationId: destId,
            elapsed: 0,
            duration: level.robotHub.transferSeconds,
          };
          events.push(
            {
              type: "robotHubTransfer",
              item,
              fromStationId: hubTray.id,
              toStationId: destId,
              duration: level.robotHub.transferSeconds,
            },
            { type: "sound", sfx: "servo" },
          );
        }
      }
    }
  }

  // Update processors & ongoing fire escalation
  const procRate =
    world.powerOverload && level.powerSurge
      ? level.powerSurge.slowdownFactor
      : world.overclockUntil > world.elapsed && level.powerSurge
        ? level.powerSurge.overclockMultiplier
        : 1;
  let firesActive = 0;
  for (const spec of level.stations) {
    if (spec.kind !== "processor") continue;
    const station = world.stations[spec.id];
    if (!station) continue;

    if (station.onFire) {
      firesActive++;
      station.fireBurnAccum += dt;
      if (station.fireBurnAccum >= 3.5) {
        station.fireBurnAccum -= 3.5;
        const pos = level.lab?.positions[spec.id];
        recordAlertIncident(
          world,
          12,
          2,
          "fire",
          `${spec.label}持续焚毁`,
          `${spec.label}火势未扑灭，精密组件持续烧毁中。`,
          { x: pos?.[0] ?? 0, y: pos?.[1] ?? 0 },
          events,
          station.id,
        );
      }
      continue;
    }

    if (station.ready && level.hazardsEnabled && level.burnoutSeconds > 0) {
      const recipe = station.activeRecipeId
        ? discipline.recipes[station.activeRecipeId]
        : undefined;
      if (recipe?.volatile) {
        station.burnTimer += dt;
        if (station.burnTimer >= level.burnoutSeconds) {
          const hazard = findStationHazardByTrigger(discipline, "burnout", station.stationType);
          if (hazard) {
            const chemColor = getChemicalColor(discipline, station.out, spec.tint);
            triggerHazard(world, level, station, spec, hazard, events, chemColor);
          }
        }
      }
      continue;
    }

    if (station.left <= 0) continue;
    station.left = Math.max(0, station.left - dt * procRate);

    const skill = station.stationType ? discipline.stationSkills[station.stationType] : undefined;
    if (skill?.kind === "hold") {
      for (const p of world.players) {
        if (p.holdingHeatStation === station.id && !canAssistStation(world, p, station.id)) {
          p.holdingHeatStation = null;
        }
      }
      const activeHolder = world.players.find((p) => p.holdingHeatStation === station.id);
      const prevHeat = station.heat;
      station.heat = activeHolder ? Math.min(1, station.heat + dt / skill.chargeSeconds) : 0;
      if (prevHeat < skill.low && station.heat >= skill.low) {
        events.push({ type: "sound", sfx: "stir2" });
      }
      if (activeHolder && station.heat >= 1 && level.hazardsEnabled) {
        activeHolder.holdingHeatStation = null;
        const hazard = findStationHazardByTrigger(discipline, "overheat", station.stationType);
        if (hazard) {
          const chemColor = getChemicalColor(
            discipline,
            station.input[station.input.length - 1] || station.out,
            spec.tint,
          );
          triggerHazard(world, level, station, spec, hazard, events, chemColor);
          continue;
        }
      }
    }

    if (station.left === 0) {
      const nearby = world.players.find((p) => p.nearestStation === station.id);
      finishProcessor(world, level, discipline, station, false, nearby, events);
    }
  }
  world.firesActive = firesActive;

  // Move & interact players, then evaluate multi-room tracking & spatial hazards
  for (const player of world.players) {
    const input = inputs[player.id] ?? emptyInput();
    movePlayer(world, level, discipline, player, input, dt, events);

    const nextRoomId = findRoomAt(level.lab?.rooms, player.x, player.y)?.id ?? "";
    player.currentRoomId = nextRoomId;

    // Domain rule: reverse contamination (carrying blocked items into forbidden clean/pre-PCR rooms)
    const rc = level.reverseContamination;
    if (rc) {
      if (!nextRoomId || !rc.forbiddenRooms.includes(nextRoomId)) {
        player.lastContaminationRoomId = "";
      } else if (
        player.hand &&
        rc.blockedItems.includes(player.hand) &&
        player.lastContaminationRoomId !== nextRoomId
      ) {
        player.lastContaminationRoomId = nextRoomId;
        const severity = rc.severity ?? 30;
        world.hazardsTriggered++;
        recordAlertIncident(
          world,
          severity,
          8,
          "contamination",
          rc.title,
          rc.detail,
          { x: player.x, y: player.y },
          events,
        );
        events.push(
          {
            type: "hazardTriggered",
            hazardId: `reverse-contamination-${nextRoomId}`,
            stationId: nextRoomId,
            kind: "spill",
            color: "#84cc16",
            damageCost: 0,
          },
          { type: "sound", sfx: "alarm" },
          { type: "shake", intensity: 7, duration: 0.25 },
        );
        say(world, `☣ ${rc.title}：${rc.detail}`, "danger", 3.0, events);
      }
    }

    // Domain rule: ferromagnetic projectile / quench hazard inside NMR shield room
    const mh = level.magneticHazard;
    if (mh && nextRoomId === mh.roomId && player.hand && mh.metalItems.includes(player.hand)) {
      const yankedItem = player.hand;
      player.hand = "";
      player.handFreshUntil = 0;
      clearDecanting(player);
      player.stun = Math.max(player.stun, 0.8);
      player.vx = 0;
      player.vy = 0;
      player.route = [];
      player.destination = "";
      player.dash = 0;

      const targetSpec = getStationSpec(level, mh.targetStationId);
      const targetPos = targetSpec
        ? stationFloorPos(level, targetSpec)
        : { x: player.x, y: player.y };
      const targetSt = world.stations[mh.targetStationId];
      if (targetSt) {
        targetSt.charred = true;
        targetSt.damageCount++;
      }

      const dx = targetPos.x - player.x;
      const dy = targetPos.y - player.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;
      const fullRoom = roomInteriorBounds(level);
      const landSpot = targetSpec?.docks[0]
        ? { x: targetSpec.docks[0][0], y: targetSpec.docks[0][1] }
        : targetPos;
      const dropX = clamp(landSpot.x, fullRoom.minX, fullRoom.maxX);
      const dropY = clamp(landSpot.y, fullRoom.minY, fullRoom.maxY);
      const isExt = yankedItem === EXTINGUISHER_ITEM_ID;
      const color = isExt
        ? "#c4382f"
        : (discipline.items[yankedItem]?.pourColor ??
          discipline.recipes[yankedItem]?.color ??
          "#94a3b8");
      const dropId = ++world.droppedSeq;
      pushDroppedItem(world, {
        id: dropId,
        item: yankedItem,
        x: dropX,
        y: dropY,
        z: 0.95,
        yaw: Math.atan2(nx, ny),
        onBench: false,
        color,
        isExtinguisher: isExt,
      });

      const severity = mh.severity ?? 75;
      world.hazardsTriggered++;
      recordAlertIncident(
        world,
        severity,
        18,
        "magnetic",
        mh.title,
        mh.detail,
        targetPos,
        events,
        mh.targetStationId,
      );
      events.push(
        {
          type: "itemDropped",
          id: dropId,
          playerId: player.id,
          item: yankedItem,
          x: dropX,
          y: dropY,
          z: 0.95,
          vx: nx * 9.5,
          vy: ny * 9.5,
          vz: 1.4,
          thrown: true,
          isExtinguisher: isExt,
          color,
        },
        {
          type: "hazardTriggered",
          hazardId: `magnetic-quench-${mh.roomId}`,
          stationId: mh.targetStationId,
          kind: "explosion",
          color: "#38bdf8",
          damageCost: 0,
        },
        {
          type: "blastImpulse",
          x: targetPos.x,
          y: targetPos.y,
          z: 1.0,
          radius: 4.5,
          strength: 11.0,
        },
        { type: "sound", sfx: "mag_pull" },
        { type: "shake", intensity: 16, duration: 0.5 },
      );
      say(world, `🧲 ${mh.title}！${mh.detail}`, "danger", 3.2, events);
    }
  }

  // Smoothly open/close walkable door portals with hysteresis (open < 1.85m, close > 2.15m)
  if (level.lab?.portals) {
    for (const portal of level.lab.portals) {
      if (!isPortalWalkable(portal)) continue;
      let minDist = Number.POSITIVE_INFINITY;
      for (const p of world.players) {
        const d = Math.hypot(p.x - portal.x, p.y - portal.z);
        if (d < minDist) minDist = d;
      }
      const wasDesired = world.doorDesiredOpen[portal.id] ?? false;
      const nextDesired = wasDesired ? minDist <= 2.15 : minDist < 1.85;
      if (nextDesired !== wasDesired) {
        world.doorDesiredOpen[portal.id] = nextDesired;
        events.push({ type: "sound", sfx: doorSoundForPortal(portal.kind, nextDesired) });
      }
      const cur = world.doorOpen[portal.id] ?? 0;
      const next = nextDesired ? Math.min(1, cur + dt * 4.5) : Math.max(0, cur - dt * 3.2);
      world.doorOpen[portal.id] = Math.round(next * 10000) / 10000;
    }
  }

  world.guidance = computeGuidance(world, level, discipline);
  return events;
}
