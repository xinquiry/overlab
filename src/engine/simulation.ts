import { crossAirShower, updateCleanroomPlayer } from "./cleanroom.ts";
import {
  clearHazardWithExtinguisher,
  clearNearbySpills,
  findStationHazardByTrigger,
  findWrongInputHazard,
  triggerHazard,
} from "./hazards.ts";
import {
  clamp,
  distance,
  faceFromVector,
  findPath,
  floorToStage,
  isBlocked,
} from "./navigation.ts";
import type {
  ControlMode,
  DisciplineDefinition,
  GuidanceState,
  LevelDefinition,
  LevelStationSpec,
  MessageTone,
  OrderState,
  PlayerId,
  PlayerInputFrame,
  PlayerState,
  RecipeDefinition,
  SimEvent,
  SkillConfig,
  StationState,
  Vec2,
  WorldState,
} from "./types.ts";

export const EXTINGUISHER_ITEM_ID = "extinguisher";

export interface CreateWorldOptions {
  controlMode?: ControlMode;
  characters?: Partial<Record<PlayerId, string>>;
}

export function emptyInput(): PlayerInputFrame {
  return {
    moveX: 0,
    moveY: 0,
    interactPressed: false,
    interactHeld: false,
    interactReleased: false,
    dashPressed: false,
  };
}

export function computeStars(score: number, goals: readonly [number, number, number]): number {
  let stars = 0;
  for (const g of goals) {
    if (score >= g) stars++;
  }
  return stars;
}

export function computeSkillValue(station: StationState, skill: SkillConfig): number {
  if (skill.kind === "window") {
    const phase = (station.duration - station.left) % skill.cycleSeconds;
    const half = skill.cycleSeconds / 2;
    return 1 - Math.abs(phase / half - 1);
  }
  if (skill.kind === "hold") {
    return station.heat;
  }
  return station.taps / Math.max(1, skill.taps);
}

export function isInSkillZone(value: number, skill: SkillConfig): boolean {
  if (skill.kind === "window" || skill.kind === "hold") {
    return value >= skill.low && value <= skill.high;
  }
  return false;
}

function getStationSpec(level: LevelDefinition, stationId: string): LevelStationSpec | undefined {
  return level.stations.find((s) => s.id === stationId);
}

function getItemName(discipline: DisciplineDefinition, itemId: string): string {
  if (itemId === EXTINGUISHER_ITEM_ID) return "灭火器";
  return discipline.items[itemId]?.name ?? itemId;
}

function getRecipesForStation(
  discipline: DisciplineDefinition,
  stationType: string | undefined,
): RecipeDefinition[] {
  if (!stationType) return [];
  return Object.values(discipline.recipes).filter((r) => r.stationType === stationType);
}

function canAcceptInput(
  candidateRecipes: readonly RecipeDefinition[],
  existingInputs: readonly string[],
  nextItem: string,
): RecipeDefinition[] {
  const combined = [...existingInputs, nextItem];
  return candidateRecipes.filter((recipe) => {
    if (recipe.ordered) return combined.every((item, i) => recipe.inputs[i] === item);
    const remaining = [...recipe.inputs];
    for (const item of combined) {
      const idx = remaining.indexOf(item);
      if (idx < 0) return false;
      remaining.splice(idx, 1);
    }
    return true;
  });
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

function createPlayer(id: PlayerId, characterId: string, spawn: Vec2): PlayerState {
  return {
    id,
    characterId,
    x: spawn.x,
    y: spawn.y,
    face: 0,
    walk: 0,
    dash: 0,
    dashCd: 0,
    bump: 0,
    reach: 0,
    showHandAt: 0,
    stun: 0,
    dx: 0,
    dy: 0,
    hand: "",
    route: [],
    destination: "",
    nearestStation: "",
    holdingHeatStation: null,
  };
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
      burnTimer: 0,
    };
  }

  let orderSeq = 0;
  const orders: OrderState[] = level.initialOrders.map((init) => ({
    id: ++orderSeq,
    product: init.product,
    life: init.life,
    left: init.life,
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
    breakerId: level.stations.find((s) => s.kind === "breaker")?.id,
    receiverId: level.stations.find((s) => s.kind === "receiver")?.id,
    powerTripped: false,
    hazardsTriggered: 0,
    hazardsCleared: 0,
    discoveredAccidents: [],
    orderSeq,
    spillSeq: 0,
    focusOrderId: null,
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
  }
  world.guidance = computeGuidance(world, level, discipline);
  return world;
}

export function startWorld(world: WorldState, events: SimEvent[]): void {
  if (world.mode !== "ready") return;
  world.mode = "running";
  events.push({ type: "sound", sfx: "begin" });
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

export function findNearestStation(player: Vec2, level: LevelDefinition): string {
  let best = 1.38;
  let nearestId = "";
  for (const spec of level.stations) {
    let d = Math.min(...spec.docks.map(([dx, dy]) => distance({ x: dx, y: dy }, player)));
    if (spec.centralDockRangeX !== undefined) {
      const centralObs = level.obstacles[0];
      if (
        centralObs &&
        Math.abs(player.x) < spec.centralDockRangeX &&
        player.y >= centralObs.maxY
      ) {
        d = Math.abs(player.y - centralObs.maxY) + Math.abs(player.x) * 0.18;
      }
    }
    if (d < best) {
      best = d;
      nearestId = spec.id;
    }
  }
  return nearestId;
}

export function canAssistStation(
  world: WorldState,
  player: PlayerState,
  stationId: string,
): boolean {
  const st = world.stations[stationId];
  return (
    world.mode === "running" &&
    player.stun <= 0 &&
    !player.hand &&
    !!st &&
    !st.queued &&
    !world.powerTripped &&
    !st.onFire &&
    st.left > 0 &&
    player.nearestStation === stationId
  );
}

function say(
  world: WorldState,
  text: string,
  tone: MessageTone,
  duration: number,
  events: SimEvent[],
): void {
  world.message = { text, tone, until: world.elapsed + duration };
  events.push({ type: "message", text, tone, duration });
}

function faceVector(player: PlayerState, dx: number, dy: number): void {
  if (dx !== 0 || dy !== 0) {
    player.face = faceFromVector(dx, dy);
  }
}

function emitTransfer(
  world: WorldState,
  discipline: DisciplineDefinition,
  player: PlayerState,
  item: string,
  stationId: string,
  picking: boolean,
  stationKind: string,
  events: SimEvent[],
): void {
  if (!item) return;
  const pouring =
    !picking && stationKind === "processor" && Boolean(discipline.items[item]?.pourColor);
  const duration = picking ? 0.26 : pouring ? 0.46 : 0.35;
  if (picking) {
    player.showHandAt = world.elapsed + duration;
  }
  player.reach = world.elapsed + 0.24;
  events.push({
    type: "transfer",
    playerId: player.id,
    item,
    stationId,
    picking,
    pouring,
    duration,
  });
  if (pouring) events.push({ type: "sound", sfx: "pour" });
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
  if (station.stationType === "rail" && world.receiverId) {
    const exit = world.stations[world.receiverId]!;
    exit.stash = station.out;
    exit.pickupSeconds = 8;
    station.out = "";
    station.activeRecipeId = null;
    station.input = [];
    say(world, "模块到站！八秒内去右端取件", "good", 1.6, events);
    events.push({ type: "sound", sfx: "ding" });
    return;
  }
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
  if (manual) {
    world.boosts++;
    if (actingPlayer) actingPlayer.bump = 0.22;
    say(world, `${skill?.verb ?? "加速"}成功！再按一次取走`, "good", 1.3, events);
  } else if (actingPlayer && !actingPlayer.hand && actingPlayer.nearestStation === station.id) {
    say(
      world,
      `${getItemName(discipline, station.out)}好了，点${spec?.label ?? ""}或按空格取走`,
      "good",
      1.35,
      events,
    );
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
  const station = world.stations[stationId];
  if (
    !station ||
    !station.stationType ||
    station.left <= 0 ||
    station.onFire ||
    world.powerTripped ||
    station.queued
  )
    return;
  const skill = discipline.stationSkills[station.stationType];
  if (!skill) return;

  if (skill.kind === "window") {
    const value = computeSkillValue(station, skill);
    if (isInSkillZone(value, skill)) {
      finishProcessor(world, level, discipline, station, true, player, events);
    } else {
      say(world, "等白色指针进入绿区再按", "warn", 0.6, events);
      events.push({ type: "sound", sfx: "tap" });
    }
  } else if (skill.kind === "mash") {
    station.taps++;
    if (station.taps >= skill.taps) {
      finishProcessor(world, level, discipline, station, true, player, events);
    } else {
      const spec = getStationSpec(level, stationId);
      const [ax, ay] = spec?.anchor ?? [800, 400];
      events.push({ type: "sound", sfx: station.taps === 1 ? "stir" : "stir2" });
      events.push({ type: "burst", x: ax, y: ay + 36, color: "#ffbff3", count: 7 });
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
  if (player.holdingHeatStation !== null) return false;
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
    finishProcessor(world, level, discipline, station, true, player, events);
  } else if (station.heat > skill.high && level.hazardsEnabled) {
    const spec = getStationSpec(level, stationId);
    const hazard = findStationHazardByTrigger(discipline, "overheat", station.stationType);
    if (spec && hazard) {
      triggerHazard(world, level, station, spec, hazard, events);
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

function replaceOrder(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  order: OrderState,
): void {
  const idx = world.orders.indexOf(order);
  if (idx >= 0) world.orders.splice(idx, 1);
  if (order.id === world.focusOrderId) world.focusOrderId = null;

  const missing = level.products.filter((p) => !world.orders.some((o) => o.product === p));
  let product = missing[0] ?? level.products[world.orderSeq % level.products.length] ?? "";
  if (
    !world.finale.active &&
    world.remaining < 130 &&
    world.remaining > 75 &&
    missing.length === 1 &&
    world.orderSeq % 3 === 0 &&
    world.orders.length >= 2
  ) {
    product = world.orders[world.orderSeq % 2]?.product ?? product;
  }

  const baseLife = world.remaining < 60 ? 22 : world.remaining < 120 ? 31 : 46;
  const extraLife = discipline.recipes[product]?.extraOrderLife ?? 0;
  world.orders.push({
    id: ++world.orderSeq,
    product,
    life: baseLife + extraLife,
    left: baseLife + extraLife,
  });
}

export function interactAtStation(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  stationId: string,
  events: SimEvent[],
): void {
  if (player.stun > 0 || player.shower) return;

  // Allow extinguisher to put out burning stations or clean nearby floor spills
  // (unless the player is explicitly returning it to the extinguisher rack).
  if (player.hand === EXTINGUISHER_ITEM_ID) {
    const specForFire = stationId ? getStationSpec(level, stationId) : undefined;
    const stForFire = stationId ? world.stations[stationId] : undefined;
    if (stForFire && specForFire && stForFire.onFire) {
      clearHazardWithExtinguisher(world, player, stForFire, specForFire, events);
      return;
    }
    if (stForFire?.kind !== "extinguisher" && clearNearbySpills(world, player, events)) {
      return;
    }
  }

  if (!stationId) {
    say(world, "走近工位按空格，或直接点击工位", "warn", 1.7, events);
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
    if (player.hand === EXTINGUISHER_ITEM_ID) {
      clearHazardWithExtinguisher(world, player, station, spec, events);
    } else {
      say(world, `${spec.label}着火了！快去拿灭火器扑灭！`, "danger", 1.8, events);
      events.push({ type: "sound", sfx: "bad" });
    }
    return;
  }

  if (station.kind === "extinguisher") {
    if (!player.hand) {
      player.hand = EXTINGUISHER_ITEM_ID;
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
      say(world, "拿起灭火器！靠近起火仪器或泼洒区按互动", "good", 1.5, events);
    } else if (player.hand === EXTINGUISHER_ITEM_ID) {
      emitTransfer(world, discipline, player, player.hand, station.id, false, station.kind, events);
      player.hand = "";
      player.freshness = undefined;
      events.push({ type: "sound", sfx: "put" });
    } else {
      say(world, "先放下手里的样品，才能拿灭火器", "warn", 1.5, events);
      events.push({ type: "sound", sfx: "bad" });
    }
    return;
  }

  if (station.kind === "receiver") {
    if (player.hand || !station.stash) {
      say(world, player.hand ? "先腾出手再取件" : "从左端投放基板，右端取件", "warn", 1.5, events);
      return;
    }
    player.hand = station.stash;
    station.stash = "";
    station.pickupSeconds = undefined;
    emitTransfer(world, discipline, player, player.hand, station.id, true, station.kind, events);
    events.push({ type: "sound", sfx: "pop" });
    return;
  }
  if (
    station.stationType === "rail" &&
    world.receiverId &&
    world.stations[world.receiverId]?.stash
  ) {
    say(world, "先去右端取走上一个模块", "warn", 1.5, events);
    return;
  }
  if (station.kind === "breaker") {
    if (world.powerTripped) {
      world.powerTripped = false;
      world.hazardsCleared++;
      events.push({ type: "sound", sfx: "switch" });
      say(world, "已合闸，第三台设备排队启动", "good", 2, events);
    } else say(world, "最多同时运行两台仪器", "", 1.5, events);
    return;
  }
  if (station.kind === "processor") {
    if (world.powerTripped) {
      say(world, "已断电，请先合闸", "warn", 1.6, events);
      return;
    }
    const candidates = getRecipesForStation(discipline, station.stationType);
    if (station.ready) {
      if (player.hand) {
        say(world, "先腾出手，可以把样品放到暂存台", "warn", 1.7, events);
        events.push({ type: "sound", sfx: "bad" });
        return;
      }
      const produced = station.out;
      emitTransfer(world, discipline, player, produced, station.id, true, station.kind, events);
      player.hand = produced;
      player.freshness = discipline.items[produced]?.freshSeconds;
      station.ready = false;
      station.input = [];
      station.activeRecipeId = null;
      station.out = "";
      station.taps = 0;
      station.heat = 0;
      station.burnTimer = 0;
      station.flashUntil = 0;
      events.push({ type: "sound", sfx: "pop" });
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
      if (level.hazardsEnabled && station.input.length === 1) {
        const hazard = findStationHazardByTrigger(discipline, "unbalanced", station.stationType);
        if (hazard) {
          triggerHazard(world, level, station, spec, hazard, events);
          return;
        }
      }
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

    if (player.hand === EXTINGUISHER_ITEM_ID) {
      say(world, "仪器没有着火，先把灭火器放回安全架", "warn", 1.4, events);
      events.push({ type: "sound", sfx: "bad" });
      return;
    }

    const matching = canAcceptInput(candidates, station.input, player.hand);
    if (matching.length === 0) {
      if (level.hazardsEnabled && level.wrongInputTriggersHazard) {
        const hazard = findWrongInputHazard(
          discipline,
          station.stationType,
          player.hand,
          station.input,
        );
        if (hazard) {
          const item = player.hand;
          emitTransfer(world, discipline, player, item, station.id, false, station.kind, events);
          player.hand = "";
          player.freshness = undefined;
          triggerHazard(world, level, station, spec, hazard, events);
          return;
        }
      }
      const needed = remainingNeededItems(candidates, station.input);
      say(
        world,
        `这里需要${needed.map((k) => getItemName(discipline, k)).join("或")}`,
        "warn",
        1.7,
        events,
      );
      events.push({ type: "sound", sfx: "bad" });
      return;
    }

    const item = player.hand;
    emitTransfer(world, discipline, player, item, station.id, false, station.kind, events);
    station.input.push(item);
    player.hand = "";
    player.freshness = undefined;
    events.push({ type: "sound", sfx: "put" });

    const doneRecipe = findCompletedRecipe(matching, station.input);
    if (doneRecipe) {
      station.activeRecipeId = doneRecipe.id;
      station.out = doneRecipe.output;
      station.duration = doneRecipe.duration;
      station.left = doneRecipe.duration;
      if (world.breakerId && Object.values(world.stations).filter((s) => s.left > 0).length > 2) {
        station.queued = true;
        world.powerTripped = true;
        world.hazardsTriggered++;
        world.streak = 0;
        say(world, "过载跳闸！到右下角按总电闸恢复供电", "danger", 2.6, events);
        events.push(
          { type: "sound", sfx: "bad" },
          { type: "burst", x: spec.anchor[0], y: spec.anchor[1], color: "#ffdb54", count: 18 },
        );
      }
      station.taps = 0;
      station.heat = 0;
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
      say(world, "把拿错的物品带到这里回收", "", 1.5, events);
      return;
    }
    if (player.hand === EXTINGUISHER_ITEM_ID) {
      say(world, "灭火器不能丢进回收桶，请放回安全架", "warn", 1.5, events);
      events.push({ type: "sound", sfx: "bad" });
      return;
    }
    emitTransfer(world, discipline, player, player.hand, station.id, false, station.kind, events);
    player.hand = "";
    player.freshness = undefined;
    events.push({ type: "sound", sfx: "put" });
    return;
  }

  if (station.kind === "tray") {
    if (!station.stash && !player.hand) {
      say(world, "这里可以暂存或传递一件物品", "", 1.5, events);
      return;
    }
    const prevHand = player.hand;
    const prevStash = station.stash;
    if (prevHand) {
      emitTransfer(world, discipline, player, prevHand, station.id, false, station.kind, events);
    }
    player.hand = prevStash;
    if (prevStash) {
      emitTransfer(world, discipline, player, prevStash, station.id, true, station.kind, events);
    }
    station.stash = prevHand;
    [station.freshness, player.freshness] = [player.freshness, station.freshness];
    events.push({ type: "sound", sfx: "put" });
    return;
  }

  if (station.kind === "deliver") {
    const matchingOrders = world.orders.filter((o) => o.product === player.hand);
    const targetOrder =
      matchingOrders.find((o) => o.id === world.focusOrderId) ??
      [...matchingOrders].sort((a, b) => a.left - b.left)[0];

    if (!targetOrder) {
      const altHint = discipline.items[player.hand]?.altDeliverHint;
      const msg = !player.hand
        ? "带上做好的实验样品再提交"
        : altHint
          ? altHint
          : level.products.includes(player.hand)
            ? "目前没有这项订单，可以暂存样品"
            : "这里收成品，先按订单加工原料";
      say(world, msg, "warn", 1.7, events);
      events.push({ type: "sound", sfx: "bad" });
      return;
    }

    world.streak++;
    world.bestStreak = Math.max(world.bestStreak, world.streak);
    world.completed++;

    let finaleExtra = 0;
    if (
      world.finale.active &&
      world.finale.products.includes(player.hand) &&
      !world.finale.delivered.includes(player.hand)
    ) {
      world.finale.delivered.push(player.hand);
      if (world.finale.delivered.length === world.finale.products.length) {
        finaleExtra = world.finale.bonus;
        events.push({ type: "confetti" });
        events.push({ type: "sound", sfx: "bell" });
      }
    }

    const recipe = discipline.recipes[player.hand];
    const baseValue = recipe?.value ?? 60;
    const streakBonus = Math.min(5, world.streak - 1) * 10;
    const earned = baseValue + streakBonus + finaleExtra;
    const prevScore = world.score;
    world.score += earned;

    const item = player.hand;
    emitTransfer(world, discipline, player, item, station.id, false, station.kind, events);

    const milestoneIdx = level.goals.findIndex((g) => prevScore < g && world.score >= g);
    if (milestoneIdx >= 0) {
      events.push({ type: "starEarned", stars: milestoneIdx + 1 });
    }

    const itemName = getItemName(discipline, item);
    const labelText = finaleExtra
      ? `全套完成！本单 +${earned}（含挑战奖励 ${finaleExtra} 分）`
      : `${itemName}  +${earned}${
          milestoneIdx >= 0
            ? `　达成 ${milestoneIdx + 1} 星！`
            : streakBonus
              ? `　连单奖励 +${streakBonus}`
              : ""
        }`;
    say(world, labelText, "good", finaleExtra ? 3 : 1.8, events);

    const [ax, ay] = spec.anchor;
    events.push({ type: "burst", x: ax, y: ay + 4, color: "#ffcb26", count: 19 });
    events.push({ type: "floatText", x: ax + 107, y: ay - 30, text: `+${earned}` });
    player.hand = "";
    player.freshness = undefined;
    replaceOrder(world, level, discipline, targetOrder);
    events.push({ type: "sound", sfx: "ok" });
    return;
  }

  if (station.kind === "source" && spec.providesItem) {
    if (player.hand) {
      say(
        world,
        `手里已有${getItemName(discipline, player.hand)}，可暂存或回收`,
        "warn",
        1.7,
        events,
      );
      events.push({ type: "sound", sfx: "bad" });
      return;
    }
    player.hand = spec.providesItem;
    emitTransfer(
      world,
      discipline,
      player,
      spec.providesItem,
      station.id,
      true,
      station.kind,
      events,
    );
    events.push({ type: "sound", sfx: "pop" });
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
  if (!player || !spec || player.stun > 0) return;

  player.dash = 0;
  const cleanup =
    player.hand === EXTINGUISHER_ITEM_ID && !world.stations[stationId]?.onFire
      ? world.spills.find((spill) => spill.stationId === stationId)
      : undefined;
  if (
    !player.shower &&
    (cleanup
      ? distance(player, cleanup) <= cleanup.radius + 0.75
      : findNearestStation(player, level) === stationId)
  ) {
    player.route = [];
    player.destination = "";
    interactAtStation(world, level, discipline, player, stationId, events);
    return;
  }

  const docks: [number, number][] = cleanup ? [[cleanup.x, cleanup.y]] : spec.docks;
  const paths = docks
    .map(([x, y]) => findPath(player, { x, y }, level.bounds, level.obstacles))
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
  if (!player || player.stun > 0) return;
  player.destination = "";
  player.route = findPath(player, floorPos, level.bounds, level.obstacles);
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
  player.bump = Math.max(0, player.bump - dt);
  player.dashCd = Math.max(0, player.dashCd - dt);

  if (player.stun > 0) {
    player.stun = Math.max(0, player.stun - dt);
    player.walk = 0;
    player.nearestStation = findNearestStation(player, level);
    return;
  }

  if (level.id === "bio-3-2" && updateCleanroomPlayer(world, player, input, dt, events)) return;

  const hasManualMove = Math.abs(input.moveX) > 0.01 || Math.abs(input.moveY) > 0.01;
  if (hasManualMove) {
    player.route = [];
    player.destination = "";
  }

  if (input.dashPressed && player.dashCd <= 0) {
    let dx = input.moveX;
    let dy = input.moveY;
    const mag = Math.hypot(dx, dy);
    if (mag > 0.01) {
      dx /= mag;
      dy /= mag;
    } else {
      dx = Math.sin((player.face * Math.PI) / 4);
      dy = Math.cos((player.face * Math.PI) / 4);
    }
    player.dx = dx;
    player.dy = dy;
    player.dash = 0.155;
    player.dashCd = 1.12;
    player.route = [];
    events.push({ type: "sound", sfx: "dash" });
  }

  const inSpill = world.spills.some((s) => distance(player, s) <= s.radius);
  let speed = inSpill ? 2.55 : 4.52;
  let vx = player.slip?.x ?? input.moveX;
  let vy = player.slip?.y ?? input.moveY;
  const mag = Math.hypot(vx, vy);
  if (mag > 1) {
    vx /= mag;
    vy /= mag;
  }

  if (player.dash > 0) {
    vx = player.dx;
    vy = player.dy;
    speed = 11.8;
    player.dash = Math.max(0, player.dash - dt);
  }

  const prev = { x: player.x, y: player.y };
  if (player.route.length > 0) {
    const nextPt = player.route[0];
    if (nextPt) {
      const rx = nextPt.x - player.x;
      const ry = nextPt.y - player.y;
      const d = Math.hypot(rx, ry);
      faceVector(player, rx, ry);
      if (d <= speed * dt + 0.001) {
        player.x = nextPt.x;
        player.y = nextPt.y;
        player.route.shift();
        if (player.route.length === 0 && player.destination) {
          const destId = player.destination;
          player.destination = "";
          interactAtStation(world, level, discipline, player, destId, events);
        }
      } else {
        player.x += (rx / d) * speed * dt;
        player.y += (ry / d) * speed * dt;
      }
    }
  } else if (Math.abs(vx) > 0.01 || Math.abs(vy) > 0.01) {
    faceVector(player, vx, vy);
    const nx = clamp(player.x + vx * speed * dt, level.bounds.minX, level.bounds.maxX);
    const ny = clamp(player.y + vy * speed * dt, level.bounds.minY, level.bounds.maxY);
    if (!isBlocked(nx, player.y, level.obstacles)) player.x = nx;
    if (!isBlocked(player.x, ny, level.obstacles)) player.y = ny;
  }

  if (level.id === "bio-3-2") crossAirShower(player, prev, events);
  const moved = distance(prev, player) > 0.0001;
  player.walk = moved ? (player.walk + dt * (speed > 6 ? 23 : 13)) % 4 : 0;
  if (player.dash > 0 && moved) {
    const pt = floorToStage(player);
    events.push({
      type: "burst",
      x: pt.x,
      y: pt.y,
      color: "#ffffff",
      count: 1,
    });
  }

  player.nearestStation = findNearestStation(player, level);

  if (input.interactPressed && !player.shower) {
    player.route = [];
    player.destination = "";
    const nearId = player.nearestStation;
    const startedHold = Boolean(
      nearId && beginHoldSkill(world, discipline, player, nearId, events),
    );
    if (!startedHold) {
      interactAtStation(world, level, discipline, player, nearId, events);
    }
  }
  if (input.interactReleased) {
    releaseHoldSkill(world, level, discipline, player, events);
  }
}

export function computeGuidance(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
): GuidanceState {
  const player = world.players.find((p) => p.id === world.activePlayerId) ?? world.players[0];
  if (!player) return { targetStationId: "", text: "", iconKey: "" };

  if (world.powerTripped && world.breakerId)
    return {
      targetStationId: world.breakerId,
      text: "去右下角合闸恢复供电",
      iconKey: "breaker",
    };
  // Emergency priority: burning station!
  const burningStation = Object.values(world.stations).find((s) => s.onFire);
  if (burningStation) {
    if (player.hand === EXTINGUISHER_ITEM_ID) {
      const burnSpec = getStationSpec(level, burningStation.id);
      return {
        targetStationId: burningStation.id,
        text: `快去扑灭${burnSpec?.label ?? "起火点"}的火！`,
        iconKey: "",
      };
    }
    if (player.hand) {
      const freeTray = level.stations.find(
        (s) => s.kind === "tray" && !world.stations[s.id]?.stash,
      );
      const dropSpot = freeTray ?? level.stations.find((s) => s.kind === "bin");
      if (dropSpot) {
        return {
          targetStationId: dropSpot.id,
          text: `仪器着火了！先去${dropSpot.label}腾出手拿灭火器`,
          iconKey: player.hand,
        };
      }
    }
    const extSpec = level.stations.find((s) => s.kind === "extinguisher");
    if (extSpec) {
      return {
        targetStationId: extSpec.id,
        text: "仪器着火了！先去拿灭火器",
        iconKey: "",
      };
    }
  }

  if (player.hand === EXTINGUISHER_ITEM_ID) {
    const spill = world.spills[0];
    const station = spill && getStationSpec(level, spill.stationId);
    if (station)
      return {
        targetStationId: station.id,
        text: `再点${station.label}清理地面泼洒`,
        iconKey: player.hand,
      };
    return {
      targetStationId: level.stations.find((s) => s.kind === "extinguisher")?.id ?? "",
      text: "将灭火器归还安全架",
      iconKey: player.hand,
    };
  }
  if (!player.hand && world.receiverId && world.stations[world.receiverId]?.stash) {
    return { targetStationId: world.receiverId, text: "去右侧出料口取模块", iconKey: "module" };
  }
  const localId = player.nearestStation;
  if (localId && canAssistStation(world, player, localId)) {
    const st = world.stations[localId];
    const skill = st?.stationType ? discipline.stationSkills[st.stationType] : undefined;
    if (st && skill) {
      let text = skill.hint;
      if (skill.kind === "hold" && player.holdingHeatStation === localId) {
        text = isInSkillZone(st.heat, skill)
          ? "现在松开！"
          : st.heat > skill.high
            ? "过热了，松开再试"
            : "继续按住，进绿区松开";
      } else if (skill.kind === "mash") {
        text = `再点或按空格 ${Math.max(1, skill.taps - st.taps)} 次，加速${skill.verb}`;
      }
      return { targetStationId: localId, text, iconKey: "" };
    }
  }

  const activeOrder =
    world.orders.find((o) => o.id === world.focusOrderId) ??
    (!player.hand
      ? world.orders.find((o) =>
          Object.values(world.stations).some(
            (s) =>
              (s.kind === "tray" && s.stash === o.product) ||
              (s.kind === "processor" && s.ready && s.out === o.product),
          ),
        )
      : undefined) ??
    world.orders[0];

  if (!activeOrder) return { targetStationId: "", text: "", iconKey: "" };

  const traySpec = level.stations.find((s) => s.kind === "tray");
  const binSpec = level.stations.find((s) => s.kind === "bin");
  const deliverSpec = level.stations.find((s) => s.kind === "deliver");

  const findSourceFor = (itemId: string): string =>
    level.stations.find((s) => s.kind === "source" && s.providesItem === itemId)?.id ?? "";

  const findProcessorForRecipe = (recipe: RecipeDefinition): string =>
    level.stations.find((s) => s.kind === "processor" && s.stationType === recipe.stationType)
      ?.id ?? "";

  let targetId = "";

  if (player.hand) {
    if (world.orders.some((o) => o.product === player.hand) && deliverSpec) {
      const nextRecipeUsingHand = Object.values(discipline.recipes).find(
        (r) => r.output === activeOrder.product && r.inputs.includes(player.hand),
      );
      if (nextRecipeUsingHand) {
        const pId = findProcessorForRecipe(nextRecipeUsingHand);
        const pSt = pId ? world.stations[pId] : undefined;
        if (pSt && !pSt.ready && pSt.left <= 0 && !pSt.onFire) {
          targetId = pId;
        } else {
          targetId = deliverSpec.id;
        }
      } else {
        targetId = deliverSpec.id;
      }
    } else {
      // Find a processor that accepts this hand item
      const matchingProc = level.stations.find((s) => {
        if (s.kind !== "processor") return false;
        const st = world.stations[s.id];
        if (!st || st.onFire) return false;
        const recs = getRecipesForStation(discipline, s.stationType);
        return canAcceptInput(recs, st.input, player.hand).length > 0;
      });
      if (matchingProc) {
        const st = world.stations[matchingProc.id];
        if (st && (st.ready || st.left > 0)) {
          targetId =
            traySpec && !world.stations[traySpec.id]?.stash ? traySpec.id : (binSpec?.id ?? "");
        } else {
          targetId = matchingProc.id;
        }
      } else {
        targetId =
          traySpec && !world.stations[traySpec.id]?.stash ? traySpec.id : (binSpec?.id ?? "");
      }
    }
  } else {
    // Empty hand: trace backwards from activeOrder.product
    const resolveStep = (productId: string, depth = 0): string => {
      if (depth > 4) return "";
      // Check if stashed in any tray
      const trayWithItem = Object.values(world.stations).find(
        (s) => s.kind === "tray" && s.stash === productId,
      );
      if (trayWithItem) return trayWithItem.id;

      const recipe = discipline.recipes[productId];
      if (!recipe) return findSourceFor(productId);

      const procId = findProcessorForRecipe(recipe);
      const procSt = procId ? world.stations[procId] : undefined;
      if (procSt) {
        if (procSt.ready && procSt.out === productId) return procId;
        if (procSt.left > 0 && procSt.out === productId)
          return procSt.stationType === "rail" && world.receiverId ? world.receiverId : procId;
        const missingInput = recipe.inputs.find((inp) => !procSt.input.includes(inp));
        if (missingInput) return resolveStep(missingInput, depth + 1);
      }
      return findSourceFor(recipe.inputs[0] ?? productId);
    };

    targetId = resolveStep(activeOrder.product);
  }

  const targetSpec = getStationSpec(level, targetId);
  const targetState = targetId ? world.stations[targetId] : undefined;
  let text = "";

  if (targetState?.kind === "receiver") {
    text = "模块运输中，在右侧出料口等候";
  } else if (targetState?.kind === "tray") {
    text = player.hand
      ? `先把${getItemName(discipline, player.hand)}放到${targetSpec?.label}`
      : `去${targetSpec?.label}取走${getItemName(discipline, targetState.stash)}`;
  } else if (targetState?.kind === "bin") {
    text = "暂存台已满，可回收手中物品";
  } else if (targetState?.kind === "deliver") {
    text = `把${getItemName(discipline, player.hand)}送到提交传送带`;
  } else if (targetState?.kind === "processor") {
    if (targetState.ready) {
      text = `去${targetSpec?.label ?? ""}取走${getItemName(discipline, targetState.out)}`;
    } else if (targetState.left > 0) {
      text = `${targetSpec?.label ?? ""}还需 ${Math.ceil(targetState.left)} 秒，也可先做别单`;
    } else {
      text = `把${getItemName(discipline, player.hand)}送到${targetSpec?.label ?? ""}`;
    }
  } else if (targetSpec?.kind === "source") {
    text = `${world.completed === 0 && world.elapsed < 1 ? "点击或走到原料台，" : "去原料台"}拿${targetSpec.label}`;
  }

  return {
    targetStationId: targetId,
    text,
    iconKey: player.hand || targetSpec?.providesItem || "",
  };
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

  const beforeSec = Math.ceil(world.remaining);
  world.elapsed += dt;
  world.remaining = Math.max(0, world.duration - world.elapsed);
  const afterSec = Math.ceil(world.remaining);

  if (beforeSec !== afterSec) {
    if (beforeSec <= 11 && beforeSec > 1) {
      events.push({ type: "sound", sfx: "tick" });
    }
    if (beforeSec === 121) {
      say(world, "订单提速！记得让仪器同时工作", "warn", 2.6, events);
      events.push({ type: "sound", sfx: "begin" });
    }
    if (!world.finale.active && world.remaining <= world.finale.seconds) {
      world.finale.active = true;
      events.push({ type: "finaleStart" });
      events.push({ type: "sound", sfx: "bell" });
      say(world, `下课前各交一种样品，额外加 ${world.finale.bonus} 分！`, "good", 3, events);
    }
  }

  if (world.remaining <= 0) {
    world.mode = "ended";
    const stars = computeStars(world.score, level.goals);
    events.push({ type: "sound", sfx: "end" });
    events.push({ type: "roundEnd", score: world.score, stars });
    return events;
  }

  const exit = world.receiverId ? world.stations[world.receiverId] : undefined;
  if (exit?.stash && exit.pickupSeconds !== undefined && (exit.pickupSeconds -= dt) <= 1e-8) {
    exit.pickupSeconds = undefined;
    exit.stash = "";
    world.hazardsTriggered++;
    world.streak = 0;
    say(world, "超时未取，模块已回收", "warn", 1.8, events);
    events.push({ type: "sound", sfx: "bad" });
  }
  for (const p of world.players) {
    if (p.freshness === undefined) continue;
    p.freshness -= dt;
    if (p.freshness <= 1e-8) {
      p.freshness = undefined;
      p.hand = "";
      p.route = [];
      p.destination = "";
      world.hazardsTriggered++;
      world.streak = 0;
      const pos = floorToStage(p);
      events.push(
        { type: "burst", x: pos.x, y: pos.y - 88, color: "#71c86e", count: 20 },
        { type: "sound", sfx: "bad" },
      );
      say(world, "星光花已经枯萎，取花后十秒内提交", "warn", 2, events);
    }
  }
  // Update floor spills
  for (const spill of world.spills) {
    spill.remaining -= dt;
  }
  world.spills = world.spills.filter((s) => s.remaining > 0);

  // After resetting an overload the first two jobs resume, then the queued one.
  if (world.breakerId && !world.powerTripped) {
    const jobs = Object.values(world.stations).filter((s) => s.left > 0);
    if (jobs.length <= 2) for (const job of jobs) job.queued = false;
  }
  // Update processors
  for (const spec of level.stations) {
    if (spec.kind !== "processor") continue;
    const station = world.stations[spec.id];
    if (!station) continue;

    if (station.onFire) {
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
            triggerHazard(world, level, station, spec, hazard, events);
          }
        }
      }
      continue;
    }

    if (station.left <= 0 || world.powerTripped || station.queued) continue;
    station.left = Math.max(0, station.left - dt);

    const skill = station.stationType ? discipline.stationSkills[station.stationType] : undefined;
    if (skill?.kind === "hold") {
      const holder = world.players.find((p) => p.holdingHeatStation === station.id);
      if (holder && !canAssistStation(world, holder, station.id)) {
        holder.holdingHeatStation = null;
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
          triggerHazard(world, level, station, spec, hazard, events);
          continue;
        }
      }
    }

    if (station.left === 0) {
      const nearby = world.players.find((p) => p.nearestStation === station.id);
      finishProcessor(world, level, discipline, station, false, nearby, events);
    }
  }

  // Update orders (iterate snapshot since replaceOrder mutates orders)
  for (const order of Array.from(world.orders)) {
    order.left -= dt;
    if (order.left <= 0) {
      world.missed++;
      world.streak = 0;
      events.push({ type: "sound", sfx: "bad" });
      say(
        world,
        `${getItemName(discipline, order.product)}订单超时，已换新单`,
        "warn",
        1.7,
        events,
      );
      replaceOrder(world, level, discipline, order);
    }
  }

  // Move & interact players
  for (const player of world.players) {
    const input = inputs[player.id] ?? emptyInput();
    movePlayer(world, level, discipline, player, input, dt, events);
  }

  world.guidance = computeGuidance(world, level, discipline);
  return events;
}
