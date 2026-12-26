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
  ThrownItemState,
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
    throwPressed: false,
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
    vx: 0,
    vy: 0,
    onIce: false,
    hasteUntil: 0,
    lastAirShowerId: "",
    handFreshUntil: 0,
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
    const d = Math.min(...spec.docks.map(([dx, dy]) => distance({ x: dx, y: dy }, player)));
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
  targetOrder: OrderState,
  throwBonus: number,
  events: SimEvent[],
): number {
  world.streak++;
  world.bestStreak = Math.max(world.bestStreak, world.streak);
  world.completed++;

  let finaleExtra = 0;
  if (
    world.finale.active &&
    world.finale.products.includes(item) &&
    !world.finale.delivered.includes(item)
  ) {
    world.finale.delivered.push(item);
    if (world.finale.delivered.length === world.finale.products.length) {
      finaleExtra = world.finale.bonus;
      events.push({ type: "confetti" }, { type: "sound", sfx: "bell" });
    }
  }

  const baseValue = discipline.recipes[item]?.value ?? 60;
  const streakBonus = Math.min(5, world.streak - 1) * 10;
  const earned = baseValue + streakBonus + throwBonus + finaleExtra;
  const milestoneIdx = awardScore(world, level, earned, events);

  const itemName = getItemName(discipline, item);
  const labelText = finaleExtra
    ? `全套收官达成！本单 +${earned}（含奖励 ${finaleExtra} 分）`
    : throwBonus > 0
      ? `凌空绝杀投递！+${earned}`
      : `${itemName}  +${earned}${
          milestoneIdx >= 0
            ? `　达成 ${milestoneIdx + 1} 星！`
            : streakBonus
              ? `　连单奖励 +${streakBonus}`
              : ""
        }`;
  say(world, labelText, "good", finaleExtra ? 3 : 1.8, events);

  const [ax, ay] = spec.anchor;
  events.push(
    { type: "burst", x: ax, y: ay + 4, color: throwBonus > 0 ? "#19a88e" : "#e59a1a", count: 24 },
    {
      type: "floatText",
      x: ax + (throwBonus > 0 ? 0 : 107),
      y: ay - 32,
      text: throwBonus > 0 ? `凌空投递 +${earned}` : `+${earned}`,
      color: throwBonus > 0 ? "#19a88e" : undefined,
    },
    { type: "sound", sfx: "ok" },
  );
  if (level.lab?.layout === "scifi") {
    world.robotDeliverUntil = world.elapsed + 1.35;
    events.push({ type: "robotDeliver", item }, { type: "sound", sfx: "servo" });
  }
  replaceOrder(world, level, discipline, targetOrder);
  return earned;
}

export function interactAtStation(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  stationId: string,
  events: SimEvent[],
): void {
  if (player.stun > 0) return;

  // CO2 fire extinguisher is strictly for fires — spraying a liquid spill disperses solvent!
  if (player.hand === EXTINGUISHER_ITEM_ID) {
    const specForFire = stationId ? getStationSpec(level, stationId) : undefined;
    const stForFire = stationId ? world.stations[stationId] : undefined;
    if (stForFire && specForFire && stForFire.onFire) {
      clearHazardWithExtinguisher(world, player, stForFire, specForFire, events);
      return;
    }
    const nearSpill = world.spills.some((s) => distance(player, s) <= s.radius + 0.75);
    if (stForFire?.kind !== "extinguisher" && nearSpill) {
      say(
        world,
        "高压 CO₂ 会吹散地面溶剂！先放回灭火器，空手按空格用吸附棉擦净",
        "warn",
        2.0,
        events,
      );
      events.push({ type: "sound", sfx: "bad" });
      return;
    }
  }

  // Empty-handed players can blot nearby floor chemical spills with absorbent pads.
  if (!player.hand && !stationId) {
    if (clearNearbySpills(world, player, events)) return;
    say(world, "走近工位按空格，或直接点击工位", "warn", 1.7, events);
    return;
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
      say(world, "当前电网稳态运行；发生过载警报时按此台一键复位并触发超频", "", 1.7, events);
      events.push({ type: "sound", sfx: "tap" });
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
      say(world, "已取用 CO₂ 灭火器！靠近起火仪器按空格扑救", "good", 1.6, events);
    } else if (player.hand === EXTINGUISHER_ITEM_ID) {
      emitTransfer(world, discipline, player, player.hand, station.id, false, station.kind, events);
      player.hand = "";
      events.push({ type: "sound", sfx: "put" });
    } else {
      say(world, "先放下手里的样品，才能拿灭火器", "warn", 1.5, events);
      events.push({ type: "sound", sfx: "bad" });
    }
    return;
  }

  if (station.kind === "processor") {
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

    if (player.hand === EXTINGUISHER_ITEM_ID) {
      say(world, "仪器没有着火，先把灭火器放回灭火器柜", "warn", 1.4, events);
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
          emitTransfer(world, discipline, player, item, station.id, false, station.kind, events);
          player.hand = "";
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
      const dur = doneRecipe.duration / Math.max(1, speedMul);
      station.activeRecipeId = doneRecipe.id;
      station.out = doneRecipe.output;
      station.duration = dur;
      station.left = dur;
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
      say(world, "把不需要的试剂或样品带到这里回收", "", 1.5, events);
      return;
    }
    if (player.hand === EXTINGUISHER_ITEM_ID) {
      say(world, "CO₂ 灭火器不能丢进危废桶，请放回灭火器柜", "warn", 1.5, events);
      events.push({ type: "sound", sfx: "bad" });
      return;
    }
    emitTransfer(world, discipline, player, player.hand, station.id, false, station.kind, events);
    player.hand = "";
    events.push({ type: "sound", sfx: "put" });
    return;
  }

  if (station.kind === "tray") {
    if (player.hand === EXTINGUISHER_ITEM_ID) {
      say(world, "CO₂ 灭火器请直接放回灭火器柜", "warn", 1.5, events);
      events.push({ type: "sound", sfx: "bad" });
      return;
    }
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

    const item = player.hand;
    const isFreshDelivery = Boolean(
      level.freshnessBonus &&
      level.freshnessBonus.items.includes(item) &&
      player.handFreshUntil > world.elapsed,
    );
    const freshExtra =
      isFreshDelivery && level.freshnessBonus ? level.freshnessBonus.bonusScore : 0;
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
  if (findNearestStation(player, level) === stationId) {
    player.route = [];
    player.destination = "";
    interactAtStation(world, level, discipline, player, stationId, events);
    return;
  }

  const paths = spec.docks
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

function stationFloorPos(level: LevelDefinition, spec: LevelStationSpec): Vec2 {
  const pos = level.lab?.positions[spec.id];
  if (pos) return { x: pos[0], y: pos[1] };
  const dock = spec.docks[0] ?? [0, 0];
  return { x: dock[0], y: dock[1] };
}

export function throwHeldItem(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  events: SimEvent[],
  explicitStationId?: string,
): boolean {
  if (world.mode !== "running" || player.stun > 0) return false;
  if (!player.hand) {
    say(world, "手里空空的，拿上试剂再按 F 或右键投掷", "warn", 1.2, events);
    return false;
  }
  if (player.hand === EXTINGUISHER_ITEM_ID) {
    say(world, "灭火器太重了，直接拎过去扑火！", "warn", 1.4, events);
    events.push({ type: "sound", sfx: "bad" });
    return false;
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
    const angle = (player.face * Math.PI) / 4;
    const fx = Math.sin(angle);
    const fy = Math.cos(angle);

    // Smart aim-assist: lock onto an eligible station or empty-handed teammate in forward cone
    let bestScore = Infinity;
    let bestPos: Vec2 | undefined;
    for (const mate of world.players) {
      if (mate.id === player.id || mate.hand || mate.stun > 0) continue;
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
        spec.kind !== "bin"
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
    (p) => p.id !== thrown.playerId && !p.hand && p.stun <= 0 && distance(p, thrown.to) <= 1.25,
  );
  if (catcher) {
    catcher.hand = thrown.item;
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
  if (spec && st && !st.onFire) {
    if (st.kind === "processor" && st.left <= 0 && !st.ready) {
      const candidates = getRecipesForStation(discipline, st.stationType);
      const matching = canAcceptInput(candidates, st.input, thrown.item);
      if (matching.length > 0) {
        st.input.push(thrown.item);
        world.throwsLanded++;
        awardScore(world, level, 10, events);
        const doneRecipe = findCompletedRecipe(matching, st.input);
        if (doneRecipe) {
          st.activeRecipeId = doneRecipe.id;
          st.out = doneRecipe.output;
          st.duration = doneRecipe.duration;
          st.left = doneRecipe.duration;
          st.taps = 0;
          st.heat = 0;
        }
        const [ax, ay] = spec.anchor;
        events.push(
          { type: "sound", sfx: "boost" },
          { type: "burst", x: ax, y: ay, color: "#19a88e", count: 18 },
          { type: "floatText", x: ax, y: ay - 36, text: "精准投料 +10", color: "#19a88e" },
          { type: "throwLanded", x: thrown.to.x, y: thrown.to.y, hit: true, color: thrown.color },
        );
        say(world, `精准投进${spec.label}！+10`, "good", 1.3, events);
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
    } else if (st.kind === "tray" && !st.stash) {
      st.stash = thrown.item;
      world.throwsLanded++;
      const [ax, ay] = spec.anchor;
      events.push(
        { type: "sound", sfx: "put" },
        { type: "floatText", x: ax, y: ay - 30, text: "稳稳上台！", color: "#19a88e" },
        { type: "throwLanded", x: thrown.to.x, y: thrown.to.y, hit: true, color: thrown.color },
      );
      return;
    } else if (st.kind === "bin") {
      const [ax, ay] = spec.anchor;
      events.push(
        { type: "sound", sfx: "put" },
        { type: "floatText", x: ax, y: ay - 30, text: "空心入桶！", color: "#526070" },
        { type: "throwLanded", x: thrown.to.x, y: thrown.to.y, hit: true, color: thrown.color },
      );
      return;
    } else if (st.kind === "deliver") {
      const matchingOrders = world.orders.filter((o) => o.product === thrown.item);
      const targetOrder =
        matchingOrders.find((o) => o.id === world.focusOrderId) ??
        [...matchingOrders].sort((a, b) => a.left - b.left)[0];
      if (targetOrder) {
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
  }

  // 3. Missed -> glass shatter (liquid reagents form a solvent puddle; solid crystals scatter dry shards)
  const spillX = clamp(thrown.to.x, level.bounds.minX + 0.3, level.bounds.maxX - 0.3);
  const spillY = clamp(thrown.to.y, level.bounds.minY + 0.3, level.bounds.maxY - 0.3);
  const isLiquid = Boolean(discipline.items[thrown.item]?.pourColor);
  if (isLiquid) {
    world.spills.push({
      id: ++world.spillSeq,
      stationId: thrown.targetStationId ?? "bin",
      x: spillX,
      y: spillY,
      radius: 0.88,
      color: thrown.color,
      remaining: 14,
    });
  }
  const pt = floorToStage({ x: spillX, y: spillY });
  events.push(
    { type: "sound", sfx: "shatter" },
    { type: "burst", x: pt.x, y: pt.y, color: thrown.color, count: 22 },
    {
      type: "floatText",
      x: pt.x,
      y: pt.y - 38,
      text: isLiquid ? "碎瓶泼洒！" : "器皿摔碎！",
      color: "#c4382f",
    },
    { type: "shake", intensity: 6, duration: 0.18 },
    { type: "throwLanded", x: spillX, y: spillY, hit: false, color: thrown.color },
  );
  say(
    world,
    isLiquid ? "烧瓶摔碎溅出残液！空手靠近按空格可用吸附棉擦净" : "培养皿摔碎，旋蒸结晶散落！",
    "warn",
    1.6,
    events,
  );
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
  if (inSpill && !player.hand && world.message.until <= world.elapsed) {
    say(world, "地面残液湿滑！空手按空格用吸附棉擦净", "warn", 1.2, events);
  }
  const onIce = Boolean(
    level.iceZones?.some(
      (z) => player.x >= z.minX && player.x <= z.maxX && player.y >= z.minY && player.y <= z.maxY,
    ),
  );
  player.onIce = onIce;
  const hasteMul = player.hasteUntil > world.elapsed ? 1.28 : 1;
  let speed = (inSpill ? 2.55 : onIce ? 5.35 : 4.52) * hasteMul;
  let vx = input.moveX;
  let vy = input.moveY;
  const mag = Math.hypot(vx, vy);
  if (mag > 1) {
    vx /= mag;
    vy /= mag;
  }

  if (player.dash > 0) {
    vx = player.dx;
    vy = player.dy;
    speed = 11.8 * hasteMul;
    player.dash = Math.max(0, player.dash - dt);
  }

  const prev = { x: player.x, y: player.y };
  if (player.route.length > 0) {
    player.vx = 0;
    player.vy = 0;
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
  } else if (onIce && player.dash <= 0) {
    // Low-friction liquid-nitrogen frost drift: momentum glide with responsive steering
    const targetVx = vx * speed;
    const targetVy = vy * speed;
    const rate = mag > 0.01 ? 6.4 : 2.35;
    const blend = 1 - Math.exp(-rate * dt);
    player.vx += (targetVx - player.vx) * blend;
    player.vy += (targetVy - player.vy) * blend;
    if (Math.hypot(player.vx, player.vy) < 0.04 && mag <= 0.01) {
      player.vx = 0;
      player.vy = 0;
    }
    if (mag > 0.01) faceVector(player, vx, vy);
    else if (Math.hypot(player.vx, player.vy) > 0.12) faceVector(player, player.vx, player.vy);
    const nx = clamp(player.x + player.vx * dt, level.bounds.minX, level.bounds.maxX);
    const ny = clamp(player.y + player.vy * dt, level.bounds.minY, level.bounds.maxY);
    if (!isBlocked(nx, player.y, level.obstacles)) player.x = nx;
    else player.vx = 0;
    if (!isBlocked(player.x, ny, level.obstacles)) player.y = ny;
    else player.vy = 0;
  } else if (Math.abs(vx) > 0.01 || Math.abs(vy) > 0.01) {
    player.vx = vx * speed;
    player.vy = vy * speed;
    faceVector(player, vx, vy);
    const nx = clamp(player.x + vx * speed * dt, level.bounds.minX, level.bounds.maxX);
    const ny = clamp(player.y + vy * speed * dt, level.bounds.minY, level.bounds.maxY);
    if (!isBlocked(nx, player.y, level.obstacles)) player.x = nx;
    if (!isBlocked(player.x, ny, level.obstacles)) player.y = ny;
  } else {
    player.vx = 0;
    player.vy = 0;
  }

  // Bay 03 Air-Shower Decontamination Gate trigger
  if (level.airShowers && level.airShowers.length > 0) {
    const inside = level.airShowers.find(
      (z) => player.x >= z.minX && player.x <= z.maxX && player.y >= z.minY && player.y <= z.maxY,
    );
    if (inside && player.lastAirShowerId !== inside.id) {
      player.lastAirShowerId = inside.id;
      player.hasteUntil = world.elapsed + 5.0;
      const pt = floorToStage(player);
      events.push(
        { type: "airShower", playerId: player.id, x: player.x, y: player.y },
        { type: "sound", sfx: "airshower" },
        { type: "floatText", x: pt.x, y: pt.y - 40, text: "无菌加速！", color: "#22d3ee" },
      );
    } else if (!inside) {
      player.lastAirShowerId = "";
    }
  }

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

  if (input.throwPressed) {
    throwHeldItem(world, level, discipline, player, events);
  }
  if (input.interactPressed) {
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
    return {
      targetStationId: level.stations.find((s) => s.kind === "extinguisher")?.id ?? "",
      text: "火势已灭，请将 CO₂ 灭火器放回灭火器柜",
      iconKey: player.hand,
    };
  }

  if (world.powerOverload) {
    const breakerSpec = level.stations.find((s) => s.kind === "breaker");
    if (breakerSpec) {
      return {
        targetStationId: breakerSpec.id,
        text: `⚡ 电网过载降速！快按${breakerSpec.label}抢修并触发超频`,
        iconKey: "",
      };
    }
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
            ? "真空拉升过急！即将暴沸"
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
        if (procSt.left > 0 && procSt.out === productId) return procId;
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

  if (targetState?.kind === "tray") {
    text = player.hand
      ? `先把${getItemName(discipline, player.hand)}放到${targetSpec?.label}`
      : `去${targetSpec?.label}取走${getItemName(discipline, targetState.stash)}`;
  } else if (targetState?.kind === "bin") {
    text = "暂存台已满，可回收手中物品";
  } else if (targetState?.kind === "deliver") {
    text = `把${getItemName(discipline, player.hand)}送到${targetSpec?.label ?? "机械臂交付"}`;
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
    if (beforeSec === 61) {
      say(world, "节奏提速！善用多台仪器并行与隔台抛投", "warn", 2.6, events);
      events.push({ type: "sound", sfx: "begin" });
    }
    if (!world.finale.active && world.remaining <= world.finale.seconds) {
      world.finale.active = true;
      events.push({ type: "finaleStart" });
      events.push({ type: "sound", sfx: "bell" });
      say(world, `终盘收官！各交一种样品，额外加 ${world.finale.bonus} 分！`, "good", 3, events);
    }
  }

  if (world.remaining <= 0) {
    world.mode = "ended";
    const stars = computeStars(world.score, level.goals);
    events.push({ type: "sound", sfx: "end" });
    events.push({ type: "roundEnd", score: world.score, stars });
    return events;
  }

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

  // Update floor spills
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
      say(world, "⚡ 电网过载！仪器降速 50%，快到中控急停复位台抢修超频！", "danger", 2.8, events);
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
        if (targetSpec && targetStation) {
          if (targetSpec.kind === "deliver") {
            const targetOrder = world.orders.find((o) => o.product === transfer.item);
            if (targetOrder) {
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
            }
          } else if (
            targetSpec.kind === "processor" &&
            !targetStation.onFire &&
            !targetStation.ready &&
            targetStation.left <= 0
          ) {
            const recs = getRecipesForStation(discipline, targetStation.stationType);
            const matching = canAcceptInput(recs, targetStation.input, transfer.item);
            if (matching.length > 0) {
              targetStation.input.push(transfer.item);
              events.push({ type: "sound", sfx: "servo" });
              const done = findCompletedRecipe(matching, targetStation.input);
              if (done) {
                targetStation.activeRecipeId = done.id;
                targetStation.out = done.output;
                targetStation.duration = done.duration;
                targetStation.left = done.duration;
                targetStation.taps = 0;
                targetStation.heat = 0;
              }
              say(
                world,
                `机械臂已将${getItemName(discipline, transfer.item)}自动送入${targetSpec.label}`,
                "good",
                1.5,
                events,
              );
            }
          }
        }
      }
    } else {
      const hubTray = world.stations[level.robotHub.trayStationId];
      if (hubTray?.stash) {
        const item = hubTray.stash;
        const deliverSpec = level.stations.find((s) => s.kind === "deliver");
        const matchesOrder = world.orders.some((o) => o.product === item);
        let destId = matchesOrder && deliverSpec ? deliverSpec.id : "";
        if (!destId) {
          const procSpec = level.stations.find((s) => {
            if (s.kind !== "processor") return false;
            const st = world.stations[s.id];
            if (!st || st.onFire || st.ready || st.left > 0) return false;
            const recs = getRecipesForStation(discipline, s.stationType);
            return canAcceptInput(recs, st.input, item).length > 0;
          });
          if (procSpec) destId = procSpec.id;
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

  // Update processors
  const procRate =
    world.powerOverload && level.powerSurge
      ? level.powerSurge.slowdownFactor
      : world.overclockUntil > world.elapsed && level.powerSurge
        ? level.powerSurge.overclockMultiplier
        : 1;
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
