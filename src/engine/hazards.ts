import { boundedPosition, distance } from "./navigation.ts";
import type {
  DisciplineDefinition,
  HazardReactionDefinition,
  LevelDefinition,
  LevelStationSpec,
  PlayerState,
  SimEvent,
  StationState,
  WorldState,
} from "./types.ts";

export function findWrongInputHazard(
  discipline: DisciplineDefinition,
  stationType: string | undefined,
  item: string,
  existingInputs: readonly string[],
): HazardReactionDefinition | undefined {
  // Prefer specific trigger matches before generic fallbacks.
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
  kind: "overheat" | "burnout" | "unbalanced",
  stationType: string | undefined,
): HazardReactionDefinition | undefined {
  if (!stationType) return undefined;
  return discipline.hazards.find(
    (h) => h.trigger.kind === kind && h.trigger.stationType === stationType,
  );
}

export function triggerHazard(
  world: WorldState,
  level: LevelDefinition,
  station: StationState,
  spec: LevelStationSpec,
  hazard: HazardReactionDefinition,
  events: SimEvent[],
): void {
  world.hazardsTriggered++;
  if (!world.discoveredAccidents.includes(hazard.id)) {
    world.discoveredAccidents.push(hazard.id);
  }

  // Clear spoiled station contents and reset progress.
  station.input = [];
  station.activeRecipeId = null;
  station.out = "";
  station.left = 0;
  station.ready = false;
  station.taps = 0;
  station.heat = 0;
  station.burnTimer = 0;

  if (hazard.startsFire || hazard.effect === "fire") {
    station.onFire = true;
  }

  if (hazard.scorePenalty > 0) {
    world.score = Math.max(0, world.score - hazard.scorePenalty);
    world.streak = 0;
  }

  const dockPoints = spec.docks.map(([x, y]) => ({ x, y }));
  const epicentre =
    dockPoints.length > 0
      ? {
          x: dockPoints.reduce((sum, pt) => sum + pt.x, 0) / dockPoints.length,
          y: dockPoints.reduce((sum, pt) => sum + pt.y, 0) / dockPoints.length,
        }
      : { x: 0, y: 0 };
  const spillSpot = dockPoints[0] ?? epicentre;

  if (hazard.createsSpill || hazard.effect === "spill") {
    world.spills.push({
      id: ++world.spillSeq,
      stationId: station.id,
      x: spillSpot.x,
      y: spillSpot.y,
      radius: 0.95,
      color: "#8ce646",
      remaining: 18,
    });
  }

  // Knockback & briefly stun researchers near any dock of the affected station.
  if (hazard.knockbackRadius > 0 && hazard.stunSeconds > 0) {
    for (const player of world.players) {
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
        player.route = [];
        player.destination = "";
        player.dash = 0;
        player.holdingHeatStation = null;
        const dx = player.x - epicentre.x;
        const dy = player.y - epicentre.y;
        const centerDist = Math.hypot(dx, dy);
        const angle =
          centerDist > 0.01
            ? Math.atan2(dy, dx)
            : minDist > 0.01
              ? Math.atan2(player.y - closestDock.y, player.x - closestDock.x)
              : 0;
        const pushed = boundedPosition(
          player.x + Math.cos(angle) * 0.72,
          player.y + Math.sin(angle) * 0.72,
          level.bounds,
          level.obstacles,
        );
        player.x = pushed.x;
        player.y = pushed.y;
      }
    }
  }

  const [ax, ay] = spec.anchor;
  events.push({
    type: "hazardTriggered",
    hazardId: hazard.id,
    stationId: station.id,
    kind: hazard.effect,
  });
  events.push({
    type: "sound",
    sfx: hazard.effect === "explosion" ? "explosion" : "fire",
  });
  events.push({
    type: "burst",
    x: ax,
    y: ay,
    color: hazard.effect === "spill" ? "#95f048" : "#ff6a2b",
    count: hazard.effect === "explosion" ? 32 : 20,
  });
  if (hazard.effect === "explosion") {
    events.push({ type: "shake", intensity: 14, duration: 0.42 });
  }
  if (hazard.scorePenalty > 0) {
    events.push({
      type: "floatText",
      x: ax,
      y: ay - 24,
      text: `-${hazard.scorePenalty}`,
      color: "#ff5d47",
    });
  }
  const msg = `${hazard.name}！${station.onFire ? "快拿灭火器扑救！" : hazard.description}`;
  world.message = { text: msg, tone: "danger", until: world.elapsed + 2.8 };
  events.push({ type: "message", text: msg, tone: "danger", duration: 2.8 });
}

export function clearHazardWithExtinguisher(
  world: WorldState,
  player: PlayerState,
  station: StationState,
  spec: LevelStationSpec,
  events: SimEvent[],
): boolean {
  if (!station.onFire) return false;
  station.onFire = false;
  station.flashUntil = world.elapsed + 0.55;
  world.hazardsCleared++;
  player.bump = 0.22;

  const [ax, ay] = spec.anchor;
  events.push({ type: "hazardCleared", stationId: station.id });
  events.push({ type: "sound", sfx: "extinguish" });
  events.push({ type: "burst", x: ax, y: ay, color: "#d7f6ff", count: 22 });
  const msg = `火势已扑灭！${spec.label}恢复工作`;
  world.message = { text: msg, tone: "good", until: world.elapsed + 1.8 };
  events.push({ type: "message", text: msg, tone: "good", duration: 1.8 });
  return true;
}

export function clearNearbySpills(
  world: WorldState,
  player: PlayerState,
  events: SimEvent[],
): boolean {
  const before = world.spills.length;
  world.spills = world.spills.filter((spill) => distance(player, spill) > spill.radius + 0.75);
  if (world.spills.length < before) {
    world.hazardsCleared += before - world.spills.length;
    events.push({ type: "sound", sfx: "extinguish" });
    const msg = "地面泼洒已清理干净！";
    world.message = { text: msg, tone: "good", until: world.elapsed + 1.4 };
    events.push({ type: "message", text: msg, tone: "good", duration: 1.4 });
    return true;
  }
  return false;
}
