import { clamp, distance } from "./navigation.ts";
import {
  EXTINGUISHER_ITEM_ID,
  SAND_ITEM_ID,
  canOccupy,
  getElevatedWalkBounds,
  pushDroppedItem,
  say,
  surfaceHeightAt,
} from "./playerActions.ts";
import type {
  DisciplineDefinition,
  HazardReactionDefinition,
  IncidentKind,
  LevelDefinition,
  LevelStationSpec,
  PlayerState,
  SimEvent,
  StationState,
  WorldState,
} from "./types.ts";

export const ALERT_THRESHOLDS: readonly [number, number, number, number, number] = [
  15, 45, 90, 150, 220,
];

export function computeAlertLevel(alertPoints: number): 0 | 1 | 2 | 3 | 4 | 5 {
  let level = 0;
  for (const threshold of ALERT_THRESHOLDS) {
    if (alertPoints >= threshold) level++;
  }
  return level as 0 | 1 | 2 | 3 | 4 | 5;
}

export function recordAlertIncident(
  world: WorldState,
  severity: number,
  integrityLoss: number,
  kind: IncidentKind,
  title: string,
  detail: string,
  pos: { x: number; y: number },
  events: SimEvent[],
  stationId?: string,
): void {
  const safeSeverity = Math.max(0, Math.round(severity));
  const prevAlert = world.alertLevel;
  world.alertPoints += safeSeverity;
  world.damageCost = 0;
  world.integrity = Math.max(0, Math.round((world.integrity - integrityLoss) * 10) / 10);
  world.alertLevel = computeAlertLevel(world.alertPoints);

  world.incidents.push({
    id: ++world.incidentSeq,
    time: world.elapsed,
    title,
    detail,
    severity: safeSeverity,
    cost: 0,
    kind,
    stationId,
  });
  if (world.incidents.length > 60) {
    world.incidents.shift();
  }

  events.push({
    type: "damageAdded",
    cost: 0,
    totalCost: 0,
    severity: safeSeverity,
    totalAlertPoints: world.alertPoints,
    alertLevel: world.alertLevel,
    label: title,
    kind,
    x: pos.x,
    y: pos.y,
  });

  if (world.alertLevel > prevAlert) {
    events.push({
      type: "alertLevelChanged",
      level: world.alertLevel,
      totalCost: 0,
      totalAlertPoints: world.alertPoints,
    });
    if (world.alertLevel >= 3) {
      events.push({ type: "sound", sfx: "alarm" });
    }
    if (world.alertLevel === 5 && !world.lockdownTriggered) {
      world.lockdownTriggered = true;
      events.push({
        type: "lockdownTriggered",
        damageCost: 0,
        alertPoints: world.alertPoints,
      });
    }
  }
}

/** @deprecated Delegates to recordAlertIncident; kept temporarily for backward compatibility. */
export function recordDestruction(
  world: WorldState,
  severity: number,
  integrityLoss: number,
  kind: IncidentKind,
  title: string,
  detail: string,
  pos: { x: number; y: number },
  events: SimEvent[],
  stationId?: string,
): void {
  recordAlertIncident(world, severity, integrityLoss, kind, title, detail, pos, events, stationId);
}

export function findWrongInputHazard(
  discipline: DisciplineDefinition,
  stationType: string | undefined,
  item: string,
  existingInputs: readonly string[],
): HazardReactionDefinition | undefined {
  // Prefer specific trigger matches (stationType + item) before generic fallbacks.
  let fallback: HazardReactionDefinition | undefined;
  for (const h of discipline.hazards) {
    if (h.trigger.kind !== "wrong_input") continue;
    if (h.trigger.stationType && h.trigger.stationType !== stationType) continue;
    if (h.trigger.item && h.trigger.item !== item) continue;
    if (h.trigger.withExistingInput && !existingInputs.includes(h.trigger.withExistingInput)) {
      continue;
    }
    if (h.trigger.item || h.trigger.withExistingInput) return h;
    fallback ??= h;
  }
  return fallback;
}

export function findStationHazardByTrigger(
  discipline: DisciplineDefinition,
  kind: "overheat" | "burnout",
  stationType: string | undefined,
): HazardReactionDefinition | undefined {
  if (!stationType) return undefined;
  return discipline.hazards.find(
    (h) => h.trigger.kind === kind && h.trigger.stationType === stationType,
  );
}

function estimateHazardSeverity(hazard: HazardReactionDefinition): number {
  if (hazard.severity !== undefined) return hazard.severity;
  if (hazard.effect === "explosion") return 65;
  if (hazard.effect === "fire" || hazard.startsFire) return 45;
  if (hazard.effect === "foam") return 25;
  return 15;
}

const TREATMENT_DURATION = 2.8;

export function damagePlayer(
  world: WorldState,
  level: LevelDefinition,
  player: PlayerState,
  amount: number,
  kind: "burn" | "toxic",
  reason: string,
  events: SimEvent[],
  opts?: { applyBurnSeconds?: number; applyToxicSeconds?: number },
): void {
  if (player.recoveringTimer > 0) return;
  const safeAmount = Math.max(0, amount);
  if (safeAmount > 0) {
    player.hp = Math.max(0, Math.round((player.hp - safeAmount) * 10) / 10);
  }
  if (opts?.applyBurnSeconds && opts.applyBurnSeconds > 0) {
    player.burnTimer = Math.max(player.burnTimer, opts.applyBurnSeconds);
  }
  if (opts?.applyToxicSeconds && opts.applyToxicSeconds > 0) {
    player.toxicTimer = Math.max(player.toxicTimer, opts.applyToxicSeconds);
  }
  player.damageFlash = 0.45;
  player.lastDamageKind = kind;
  player.safeRegenDelay = 5.0;

  events.push({
    type: "playerDamaged",
    playerId: player.id,
    amount: safeAmount,
    hp: player.hp,
    maxHp: player.maxHp,
    kind,
    reason,
    x: player.x,
    y: player.y,
  });

  if (player.hp <= 0) {
    const downX = player.x;
    const downY = player.y;
    world.injuryCount++;
    player.hp = 0;
    player.recoveringTimer = TREATMENT_DURATION;
    player.recoveringDuration = TREATMENT_DURATION;
    player.recoveringReason = kind;
    player.burnTimer = 0;
    player.toxicTimer = 0;
    player.dotAccum = 0;
    player.toxicHoldSeconds = 0;
    player.safeRegenDelay = 0;

    if (player.hand) {
      const droppedItem = player.hand;
      const isExtinguisher = droppedItem === EXTINGUISHER_ITEM_ID;
      const room = getElevatedWalkBounds(level);
      const x = clamp(downX, room.minX, room.maxX);
      const y = clamp(downY, room.minY, room.maxY);
      const surface = surfaceHeightAt(level, x, y);
      const z = surface + 0.12;
      const dropId = ++world.droppedSeq;
      const dropColor = isExtinguisher
        ? "#c4382f"
        : droppedItem === SAND_ITEM_ID
          ? "#d9b775"
          : "#8fd5e8";
      pushDroppedItem(world, {
        id: dropId,
        item: droppedItem,
        x,
        y,
        z,
        yaw: 0,
        onBench: surface > 0,
        color: dropColor,
        isExtinguisher,
      });
      events.push({
        type: "itemDropped",
        id: dropId,
        playerId: player.id,
        item: droppedItem,
        x,
        y,
        z,
        vx: 0,
        vy: 0,
        vz: 0.15,
        thrown: false,
        isExtinguisher,
        color: dropColor,
      });
      player.hand = "";
      player.handFreshUntil = 0;
    }

    player.decanting = null;
    player.showHandAt = 0;
    player.walk = 0;
    player.stun = 0;
    player.vz = 0;
    player.vx = 0;
    player.vy = 0;
    player.route = [];
    player.destination = "";
    player.dash = 0;
    player.holdingHeatStation = null;
    player.slipTimer = 0;
    player.slipVx = 0;
    player.slipVy = 0;
    player.slipReason = "";
    player.climbing = 0;
    player.climbFrom = null;
    player.climbTo = null;
    player.climbDuration = 0;

    const injuryTitle = kind === "burn" ? "人员严重烧伤" : "人员化学中毒";
    const injuryDetail =
      kind === "burn"
        ? "实验员因高温灼伤倒地，启动紧急救治。"
        : "实验员因有毒物质侵蚀倒地，启动紧急洗消救治。";
    recordAlertIncident(
      world,
      25,
      6,
      "hazard",
      injuryTitle,
      injuryDetail,
      { x: downX, y: downY },
      events,
    );

    events.push(
      { type: "playerDowned", playerId: player.id, kind, x: downX, y: downY },
      { type: "sound", sfx: "alarm" },
      { type: "shake", intensity: 10, duration: 0.32 },
    );

    say(world, "🏥 生命耗尽！正在进行紧急救治，请稍候...", "danger", TREATMENT_DURATION, events);
  }
}

export function decontaminatePlayer(
  world: WorldState,
  player: PlayerState,
  reason: string,
  events: SimEvent[],
): boolean {
  if (player.recoveringTimer > 0) return false;
  if (player.hp >= player.maxHp && player.burnTimer <= 0 && player.toxicTimer <= 0) {
    return false;
  }
  const healed = Math.max(0, Math.round((player.maxHp - player.hp) * 10) / 10);
  player.burnTimer = 0;
  player.toxicTimer = 0;
  player.dotAccum = 0;
  player.toxicHoldSeconds = 0;
  player.safeRegenDelay = 0;
  player.damageFlash = 0;
  player.hp = player.maxHp;

  events.push(
    {
      type: "playerHealed",
      playerId: player.id,
      amount: healed,
      hp: player.hp,
      maxHp: player.maxHp,
      reason,
    },
    { type: "sound", sfx: "airshower" },
  );

  const msg = "💧 已紧急冲洗！灼烧/中毒已清除，生命恢复 100%";
  world.message = { text: msg, tone: "good", until: world.elapsed + 2.2 };
  events.push({ type: "message", text: msg, tone: "good", duration: 2.2 });
  return true;
}

export function triggerHazard(
  world: WorldState,
  level: LevelDefinition,
  station: StationState,
  spec: LevelStationSpec,
  hazard: HazardReactionDefinition,
  events: SimEvent[],
  chemicalColor?: string,
): void {
  world.hazardsTriggered++;
  station.damageCount++;
  if (!world.discoveredAccidents.includes(hazard.id)) {
    world.discoveredAccidents.push(hazard.id);
  }

  // Clear spoiled station contents and reset progress.
  station.input = [];
  station.activeRecipeId = null;
  station.out = "";
  station.left = 0;
  station.ready = false;
  station.needsBalance = false;
  station.taps = 0;
  station.heat = 0;
  station.burnTimer = 0;

  if (hazard.startsFire || hazard.effect === "fire") {
    station.onFire = true;
    station.fireKind = hazard.fireKind ?? "chemical";
    station.charred = true;
  }
  if (hazard.effect === "explosion") {
    station.charred = true;
  }

  if (hazard.scorePenalty > 0) {
    world.score = Math.max(0, world.score - hazard.scorePenalty);
    world.streak = 0;
  }

  const resolvedColor =
    chemicalColor ??
    spec.tint ??
    (hazard.effect === "foam" ? "#247a8c" : hazard.effect === "spill" ? "#19a88e" : "#d96b27");

  const dockPoints = spec.docks.map(([x, y]) => ({ x, y }));
  const epicentre =
    dockPoints.length > 0
      ? {
          x: dockPoints.reduce((sum, pt) => sum + pt.x, 0) / dockPoints.length,
          y: dockPoints.reduce((sum, pt) => sum + pt.y, 0) / dockPoints.length,
        }
      : { x: 0, y: 0 };
  const spillSpot = dockPoints[0] ?? epicentre;

  if (hazard.createsSpill || hazard.effect === "spill" || hazard.effect === "foam") {
    const spillMatter = hazard.spillMatter ?? "liquid";
    world.spills.push({
      id: ++world.spillSeq,
      stationId: station.id,
      x: spillSpot.x,
      y: spillSpot.y,
      radius: hazard.effect === "foam" ? 1.2 : 0.98,
      color: resolvedColor,
      remaining: 180,
      matter: spillMatter,
      toxic: spillMatter === "liquid" || spillMatter === "powder",
    });
  }

  const severity = estimateHazardSeverity(hazard);
  const integrityLoss =
    hazard.effect === "explosion" ? 14 : hazard.startsFire || hazard.effect === "fire" ? 10 : 7;
  recordAlertIncident(
    world,
    severity,
    integrityLoss,
    hazard.effect === "fire" ? "fire" : "hazard",
    hazard.name,
    hazard.description,
    epicentre,
    events,
    station.id,
  );

  // Unconditionally clear any player holding heat on this station so co-op holders never get stuck
  for (const player of world.players) {
    if (player.holdingHeatStation === station.id) {
      player.holdingHeatStation = null;
    }
  }

  // Knockback & briefly stun researchers near any dock of the affected station.
  if (hazard.knockbackRadius > 0 && hazard.stunSeconds > 0) {
    for (const player of world.players) {
      if (player.recoveringTimer > 0) continue;
      let closestDock = epicentre;
      let minDist = distance(player, epicentre);
      for (const dock of dockPoints) {
        const dDock = distance(player, dock);
        if (dDock < minDist) {
          minDist = dDock;
          closestDock = dock;
        }
      }
      if (minDist <= hazard.knockbackRadius) {
        player.stun = Math.max(player.stun, hazard.stunSeconds);
        player.vx = 0;
        player.vy = 0;
        player.route = [];
        player.destination = "";
        player.dash = 0;
        player.holdingHeatStation = null;
        player.decanting = null;
        player.showHandAt = 0;
        const dx = player.x - epicentre.x;
        const dy = player.y - epicentre.y;
        const centerDist = Math.hypot(dx, dy);
        const angle =
          centerDist > 0.01
            ? Math.atan2(dy, dx)
            : minDist > 0.01
              ? Math.atan2(player.y - closestDock.y, player.x - closestDock.x)
              : 0;
        // Keep a vault on its validated arc. Sweep other impacts to the first obstruction.
        if (player.climbing > 0) continue;
        const room = getElevatedWalkBounds(level);
        const stepX = Math.cos(angle) * 0.12;
        const stepY = Math.sin(angle) * 0.12;
        for (let i = 0; i < 6; i++) {
          const nx = clamp(player.x + stepX, room.minX, room.maxX);
          const ny = clamp(player.y + stepY, room.minY, room.maxY);
          if (!canOccupy(level, player, nx, ny)) break;
          player.x = nx;
          player.y = ny;
        }
      }
    }
  }

  const [ax, ay] = spec.anchor;
  events.push({
    type: "hazardTriggered",
    hazardId: hazard.id,
    stationId: station.id,
    kind: hazard.effect,
    color: resolvedColor,
    damageCost: 0,
  });
  events.push({
    type: "sound",
    sfx: hazard.effect === "explosion" ? "explosion" : hazard.effect === "foam" ? "foam" : "fire",
  });
  events.push({
    type: "burst",
    x: ax,
    y: ay,
    color: resolvedColor,
    count: hazard.effect === "explosion" || hazard.effect === "foam" ? 42 : 24,
  });
  if (hazard.effect === "foam") {
    events.push({ type: "foamEruption", x: spillSpot.x, y: spillSpot.y, color: resolvedColor });
    events.push({
      type: "blastImpulse",
      x: epicentre.x,
      y: epicentre.y,
      z: 1.05,
      radius: 3.6,
      strength: 5.5,
    });
    events.push({ type: "shake", intensity: 11, duration: 0.36 });
  }
  if (hazard.effect === "explosion") {
    events.push({
      type: "blastImpulse",
      x: epicentre.x,
      y: epicentre.y,
      z: 1.05,
      radius: 4.8,
      strength: 12.5,
    });
    events.push({ type: "shake", intensity: 16, duration: 0.48 });
  }
  if (hazard.effect === "fire") {
    events.push({ type: "shake", intensity: 7, duration: 0.24 });
  }
  events.push({
    type: "floatText",
    x: ax,
    y: ay - 24,
    text: `⚠ ${hazard.name}`,
    color: "#dc2626",
  });

  const fireTip = station.onFire
    ? station.fireKind === "metal"
      ? " · 金属/高温火情！请取消防黄沙覆盖扑灭"
      : " · 可取 CO₂ 灭火器或消防黄沙扑灭"
    : "";
  const msg = `${hazard.name}！安全警戒 +${severity}${fireTip}`;
  world.message = { text: msg, tone: "danger", until: world.elapsed + 3.0 };
  events.push({ type: "message", text: msg, tone: "danger", duration: 3.0 });

  // Apply immediate HP damage + burn/toxic status to researchers caught near the hazard.
  const damageRadius = Math.max(hazard.knockbackRadius, 1.45);
  for (const player of world.players) {
    let minDist = distance(player, epicentre);
    for (const dock of dockPoints) {
      const dDock = distance(player, dock);
      if (dDock < minDist) minDist = dDock;
    }
    if (minDist <= damageRadius) {
      if (hazard.effect === "explosion") {
        damagePlayer(world, level, player, 26, "burn", hazard.name, events, {
          applyBurnSeconds: 3.5,
        });
      } else if (hazard.effect === "fire" || hazard.startsFire) {
        damagePlayer(world, level, player, 16, "burn", hazard.name, events, {
          applyBurnSeconds: 3.0,
        });
      } else {
        damagePlayer(world, level, player, 14, "toxic", hazard.name, events, {
          applyToxicSeconds: 3.5,
        });
      }
    }
  }
}

export function clearHazardWithExtinguisher(
  world: WorldState,
  player: PlayerState,
  station: StationState,
  spec: LevelStationSpec,
  events: SimEvent[],
): boolean {
  if (player.recoveringTimer > 0 || !station.onFire) return false;
  if (station.fireKind === "metal") {
    events.push({ type: "sound", sfx: "bad" }, { type: "shake", intensity: 5, duration: 0.18 });
    const msg = "CO₂ 灭火器对活泼金属/高温火无效！请改用消防黄沙覆盖扑灭！";
    world.message = { text: msg, tone: "danger", until: world.elapsed + 2.4 };
    events.push({ type: "message", text: msg, tone: "danger", duration: 2.4 });
    return false;
  }
  station.onFire = false;
  station.fireKind = undefined;
  station.fireBurnAccum = 0;
  station.flashUntil = world.elapsed + 0.55;
  world.hazardsCleared++;
  world.integrity = Math.min(100, Math.round((world.integrity + 3) * 10) / 10);
  player.bump = 0.22;

  const [ax, ay] = spec.anchor;
  events.push({ type: "hazardCleared", stationId: station.id });
  events.push({ type: "sound", sfx: "extinguish" });
  events.push({ type: "burst", x: ax, y: ay, color: "#d7f6ff", count: 24 });
  const msg = `火势已扑灭，${spec.label}已恢复可用`;
  world.message = { text: msg, tone: "good", until: world.elapsed + 1.8 };
  events.push({ type: "message", text: msg, tone: "good", duration: 1.8 });
  return true;
}

export function clearHazardWithSand(
  world: WorldState,
  player: PlayerState,
  station: StationState,
  spec: LevelStationSpec,
  events: SimEvent[],
): boolean {
  if (player.recoveringTimer > 0 || !station.onFire) return false;
  const wasMetal = station.fireKind === "metal";
  station.onFire = false;
  station.fireKind = undefined;
  station.fireBurnAccum = 0;
  station.flashUntil = world.elapsed + 0.55;
  world.hazardsCleared++;
  world.integrity = Math.min(100, Math.round((world.integrity + 3.5) * 10) / 10);
  player.bump = 0.22;

  const [ax, ay] = spec.anchor;
  events.push({ type: "hazardCleared", stationId: station.id });
  events.push({ type: "sound", sfx: "sand_douse" });
  events.push({ type: "burst", x: ax, y: ay, color: "#e5c17b", count: 26 });
  const msg = wasMetal
    ? `消防黄沙有效隔绝氧气，${spec.label}金属火已扑灭`
    : `消防黄沙已覆盖扑灭火势，${spec.label}已恢复可用`;
  world.message = { text: msg, tone: "good", until: world.elapsed + 1.9 };
  events.push({ type: "message", text: msg, tone: "good", duration: 1.9 });
  return true;
}

export function clearNearbySpills(
  world: WorldState,
  player: PlayerState,
  events: SimEvent[],
): boolean {
  if (player.recoveringTimer > 0) return false;
  const cleaned = world.spills.filter((spill) => distance(player, spill) <= spill.radius + 0.75);
  if (cleaned.length === 0) return false;
  world.spills = world.spills.filter((spill) => distance(player, spill) > spill.radius + 0.75);
  world.hazardsCleared += cleaned.length;
  world.integrity = Math.min(100, Math.round((world.integrity + cleaned.length * 2.5) * 10) / 10);
  player.bump = 0.24;
  player.reach = world.elapsed + 0.28;
  const primary = cleaned[0]!;
  events.push({ type: "spillCleared", x: primary.x, y: primary.y, playerId: player.id });
  events.push({ type: "sound", sfx: "put" });
  const matters = new Set(cleaned.map((s) => s.matter ?? "liquid"));
  const msg =
    matters.size > 1
      ? "已清理干净地面残液与散落碎屑"
      : matters.has("powder")
        ? "已清扫干净地面散落粉末"
        : matters.has("shards")
          ? "已清理干净地面固体碎块"
          : matters.has("frost")
            ? "已清理地面低温凝霜"
            : "已用吸附棉吸净地面残液";
  world.message = { text: msg, tone: "good", until: world.elapsed + 1.5 };
  events.push({ type: "message", text: msg, tone: "good", duration: 1.5 });
  return true;
}
