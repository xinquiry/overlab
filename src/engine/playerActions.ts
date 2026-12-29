import {
  clearHazardWithExtinguisher,
  clearHazardWithSand,
  damagePlayer,
  decontaminatePlayer,
  recordAlertIncident,
} from "./hazards.ts";
import {
  boundedPosition,
  clamp,
  computeRoomVoidObstacles,
  computeRoomsBounds,
  distance,
  faceFromVector,
  findPath,
  floorToStage,
  hasLineOfSight,
  isBlocked,
  isPointInRoomUnion,
} from "./navigation.ts";
import type {
  DisciplineDefinition,
  ItemMatter,
  LevelDefinition,
  LevelStationSpec,
  MessageTone,
  ObstacleRect,
  PlacementTarget,
  PlayerId,
  PlayerInputFrame,
  PlayerState,
  RoomBounds,
  SimEvent,
  SpillMatter,
  Vec2,
  WorldState,
} from "./types.ts";

export const EXTINGUISHER_ITEM_ID = "extinguisher";
export const SAND_ITEM_ID = "fire_sand";

export const COUNTER_HEIGHT = 0.97;

export function emptyInput(): PlayerInputFrame {
  return {
    moveX: 0,
    moveY: 0,
    interactPressed: false,
    useToolPressed: false,
    interactHeld: false,
    interactReleased: false,
    dashPressed: false,
    throwPressed: false,
    dropPressed: false,
    jumpPressed: false,
  };
}

export function createPlayer(id: PlayerId, characterId: string, spawn: Vec2): PlayerState {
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
    nearestDroppedId: null,
    holdingHeatStation: null,
    slipTimer: 0,
    slipCooldown: 0,
    spillSlipRisk: 0,
    slipVx: 0,
    slipVy: 0,
    slipReason: "",
    decanting: null,
    hp: 100,
    maxHp: 100,
    burnTimer: 0,
    toxicTimer: 0,
    dotAccum: 0,
    toxicHoldSeconds: 0,
    safeRegenDelay: 0,
    damageFlash: 0,
    lastDamageKind: "",
    z: 0,
    vz: 0,
    climbing: 0,
    climbFrom: null,
    climbTo: null,
    climbDuration: 0,
    recoveringTimer: 0,
    recoveringDuration: 0,
    recoveringReason: "",
    currentRoomId: "",
    lastContaminationRoomId: "",
  };
}

export function getStationSpec(
  level: LevelDefinition,
  stationId: string,
): LevelStationSpec | undefined {
  return level.stations.find((s) => s.id === stationId);
}

export function getItemName(discipline: DisciplineDefinition, itemId: string): string {
  if (itemId === EXTINGUISHER_ITEM_ID) return "灭火器";
  if (itemId === SAND_ITEM_ID) return "消防黄沙";
  return discipline.items[itemId]?.name ?? itemId;
}

export function getItemMatter(discipline: DisciplineDefinition, itemId: string): ItemMatter {
  if (itemId === SAND_ITEM_ID) return "powder";
  const item = discipline.items[itemId];
  if (item?.matter) return item.matter;
  return item?.pourColor ? "liquid" : "solid";
}

export function toSpillMatter(matter: ItemMatter): SpillMatter {
  if (matter === "powder") return "powder";
  if (matter === "solid") return "shards";
  if (matter === "cryo") return "frost";
  return "liquid";
}

export function say(
  world: WorldState,
  text: string,
  tone: MessageTone,
  duration: number,
  events: SimEvent[],
): void {
  world.message = { text, tone, until: world.elapsed + duration };
  events.push({ type: "message", text, tone, duration });
}

export function faceVector(player: PlayerState, dx: number, dy: number): void {
  if (dx !== 0 || dy !== 0) {
    player.face = faceFromVector(dx, dy);
  }
}

export function stationFloorPos(level: LevelDefinition, spec: LevelStationSpec): Vec2 {
  const pos = level.lab?.positions[spec.id];
  if (pos) return { x: pos[0], y: pos[1] };
  const dock = spec.docks[0] ?? [0, 0];
  return { x: dock[0], y: dock[1] };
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

export function findNearestDroppedItem(player: Vec2, world: WorldState): number | null {
  let best = 1.48;
  let nearestId: number | null = null;
  for (const item of world.droppedItems) {
    const d = distance(player, item);
    if (d < best) {
      best = d;
      nearestId = item.id;
    }
  }
  return nearestId;
}

export function getAimVector(player: PlayerState): { fx: number; fy: number } {
  if (
    typeof player.aimX === "number" &&
    typeof player.aimY === "number" &&
    Number.isFinite(player.aimX) &&
    Number.isFinite(player.aimY)
  ) {
    const mag = Math.hypot(player.aimX, player.aimY);
    if (mag > 0.1) {
      return { fx: player.aimX / mag, fy: player.aimY / mag };
    }
  }
  const angle = (player.face * Math.PI) / 4;
  return { fx: Math.sin(angle), fy: Math.cos(angle) };
}

export function clearDecanting(player: PlayerState): void {
  if (player.decanting) {
    player.decanting = null;
    player.showHandAt = 0;
  }
}

const CABINET_PAD = 0.16;
const PARTITION_PAD = 0.18;

// Signed clearance along the nearest cabinet face, in the bench's local axes.
function benchClearance(level: LevelDefinition, x: number, y: number): number {
  let closest = Infinity;
  for (const bench of level.lab?.benches ?? []) {
    const dx = x - bench.x;
    const dz = y - bench.z;
    const a = bench.angle ?? 0;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    closest = Math.min(closest, Math.max(Math.abs(lx) - bench.w / 2, Math.abs(lz) - bench.d / 2));
  }
  return closest;
}

export function hitsBenchCabinet(
  level: LevelDefinition,
  x: number,
  y: number,
  pad = CABINET_PAD,
): boolean {
  return benchClearance(level, x, y) <= pad;
}

export function surfaceHeightAt(level: LevelDefinition, x: number, y: number): number {
  return hitsBenchCabinet(level, x, y, 0.06) ? COUNTER_HEIGHT : 0;
}

export function hitsSolidPartition(
  level: LevelDefinition,
  x: number,
  y: number,
  playerZ: number,
): boolean {
  return Boolean(
    level.lab?.partitions?.some((part) => {
      const lowWallClearZ = part.height !== undefined ? Math.max(0.4, part.height - 0.2) : 1.15;
      if (part.kind === "low-wall" && playerZ >= lowWallClearZ) return false;
      const pad = PARTITION_PAD;
      return Math.abs(x - part.x) <= part.w / 2 + pad && Math.abs(y - part.z) <= part.d / 2 + pad;
    }),
  );
}

function hitsSolidPartitionAt(level: LevelDefinition, x: number, y: number): boolean {
  return Boolean(
    level.lab?.partitions?.some((part) => {
      if (part.passThroughZ !== undefined) return false;
      const pad = 0.1;
      return Math.abs(x - part.x) <= part.w / 2 + pad && Math.abs(y - part.z) <= part.d / 2 + pad;
    }),
  );
}

function rawLabEnvelope(level: LevelDefinition): RoomBounds {
  const rooms = level.lab?.rooms;
  if (rooms && rooms.length > 0) {
    return computeRoomsBounds(rooms);
  }
  const halfW = (level.lab?.roomSize?.width ?? 15.2) / 2;
  const halfD = (level.lab?.roomSize?.depth ?? 10.6) / 2;
  return { minX: -halfW, maxX: halfW, minY: -halfD, maxY: halfD };
}

export function isInsideRoomUnion(
  level: LevelDefinition,
  x: number,
  y: number,
  pad = 0.28,
): boolean {
  return isPointInRoomUnion(level.lab?.rooms, level.lab?.portals, x, y, pad);
}

export function getElevatedWalkBounds(level: LevelDefinition): RoomBounds {
  const env = rawLabEnvelope(level);
  return {
    minX: env.minX + 0.35,
    maxX: env.maxX - 0.35,
    minY: env.minY + 0.35,
    maxY: env.maxY - 0.35,
  };
}

export function canOccupy(
  level: LevelDefinition,
  player: PlayerState,
  x: number,
  y: number,
): boolean {
  if (hitsSolidPartition(level, x, y, player.z)) return false;
  if (level.lab?.rooms && level.lab.rooms.length > 0) {
    if (!isInsideRoomUnion(level, x, y, 0.28)) {
      const curInside = isInsideRoomUnion(level, player.x, player.y, 0.28);
      if (curInside || !isInsideRoomUnion(level, x, y, 0)) return false;
    }
  }
  // Require near-countertop height (0.93m) to enter over a benchtop so a player
  // falling past the edge cannot re-enter mid-air and snap instantaneously up to 0.97m.
  if (player.z >= COUNTER_HEIGHT - 0.04) return true;
  if (isBlocked(x, y, level.obstacles)) return false;
  const clearance = benchClearance(level, x, y);
  // A player can land in the narrow band between the countertop and the padded cabinet.
  return clearance > CABINET_PAD || clearance > benchClearance(level, player.x, player.y);
}

function partitionRects(level: LevelDefinition): ObstacleRect[] {
  return (level.lab?.partitions ?? []).map(({ id, x, z, w, d }) => ({
    id,
    minX: x - w / 2 - PARTITION_PAD,
    maxX: x + w / 2 + PARTITION_PAD,
    minY: z - d / 2 - PARTITION_PAD,
    maxY: z + d / 2 + PARTITION_PAD,
  }));
}

export function findPlayerPath(level: LevelDefinition, player: PlayerState, target: Vec2): Vec2[] {
  // The visibility graph needs the cabinet footprints, partitions, and exterior room voids.
  const obstacles = [
    ...level.obstacles,
    ...partitionRects(level),
    ...computeRoomVoidObstacles(level.lab?.rooms, level.lab?.portals, 0.28),
  ];
  for (const { id, x, z, w, d, angle = 0 } of level.lab?.benches ?? []) {
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const halfW = (w / 2 + CABINET_PAD) * cos + (d / 2 + CABINET_PAD) * sin;
    const halfD = (w / 2 + CABINET_PAD) * sin + (d / 2 + CABINET_PAD) * cos;
    obstacles.push({ id, minX: x - halfW, maxX: x + halfW, minY: z - halfD, maxY: z + halfD });
  }
  // findPath allows points exactly on rectangle edges. Leave 1 mm for inclusive collisions.
  const routeObstacles = obstacles.map(({ id, minX, maxX, minY, maxY }) => ({
    id,
    minX: minX - 0.001,
    maxX: maxX + 0.001,
    minY: minY - 0.001,
    maxY: maxY + 0.001,
  }));
  return findPath(player, target, getElevatedWalkBounds(level), routeObstacles);
}

export function roomInteriorBounds(level: LevelDefinition): RoomBounds {
  const env = rawLabEnvelope(level);
  return {
    minX: Math.min(level.bounds.minX - 0.8, env.minX + 0.14),
    maxX: Math.max(level.bounds.maxX + 0.8, env.maxX - 0.14),
    minY: Math.min(level.bounds.minY - 0.8, env.minY + 0.14),
    maxY: Math.max(level.bounds.maxY + 0.8, env.maxY - 0.14),
  };
}

function getRoomClampBounds(level: LevelDefinition): RoomBounds {
  if (level.lab?.rooms?.length || level.lab?.roomSize) {
    const env = rawLabEnvelope(level);
    return {
      minX: Math.min(level.bounds.minX - 0.8, env.minX + 0.25),
      maxX: Math.max(level.bounds.maxX + 0.8, env.maxX - 0.25),
      minY: Math.min(level.bounds.minY - 0.8, env.minY + 0.25),
      maxY: Math.max(level.bounds.maxY + 0.8, env.maxY - 0.25),
    };
  }
  return {
    minX: level.bounds.minX - 1.6,
    maxX: level.bounds.maxX + 1.6,
    minY: level.bounds.minY - 1.6,
    maxY: level.bounds.maxY + 1.6,
  };
}

export function pushDroppedItem(
  world: WorldState,
  entry: WorldState["droppedItems"][number],
): void {
  world.droppedItems.push(entry);
  if (world.droppedItems.length > 24) {
    const evictIdx = world.droppedItems.findIndex((d) => !d.isExtinguisher);
    if (evictIdx >= 0) world.droppedItems.splice(evictIdx, 1);
  }
}

export function syncDroppedItemPosition(
  world: WorldState,
  level: LevelDefinition,
  id: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
): void {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(yaw)) {
    return;
  }
  const entry = world.droppedItems.find((d) => d.id === id);
  if (!entry) return;
  const room = roomInteriorBounds(level);
  entry.x = clamp(x, room.minX, room.maxX);
  entry.y = clamp(y, room.minY, room.maxY);
  entry.z = Math.max(0, z);
  entry.yaw = yaw;
  entry.onBench = entry.z > 0.65;
}

export function rinseAtSink(world: WorldState, player: PlayerState, events: SimEvent[]): boolean {
  return decontaminatePlayer(world, player, "实验水槽紧急冲洗", events);
}

export function canAct(player: PlayerState): boolean {
  return (
    player.stun <= 0 && player.slipTimer <= 0 && player.recoveringTimer <= 0 && player.climbing <= 0
  );
}

export function triggerJumpOrClimb(
  world: WorldState,
  level: LevelDefinition,
  player: PlayerState,
  events: SimEvent[],
): boolean {
  if (world.mode !== "running" || !canAct(player)) return false;

  const groundZ = surfaceHeightAt(level, player.x, player.y);
  const { fx, fy } = getAimVector(player);
  const elevBounds = getElevatedWalkBounds(level);

  // Mantle / climb onto an adjacent benchtop or lab island
  if (player.z <= groundZ + 0.12 && groundZ < 0.5) {
    const nudgeX = player.x + fx * 0.55;
    const nudgeY = player.y + fy * 0.55;
    const nearBench = surfaceHeightAt(level, nudgeX, nudgeY) === COUNTER_HEIGHT;
    const landX = nearBench ? nudgeX : player.x + fx * 0.72;
    const landY = nearBench ? nudgeY : player.y + fy * 0.72;
    if (
      landX >= elevBounds.minX &&
      landX <= elevBounds.maxX &&
      landY >= elevBounds.minY &&
      landY <= elevBounds.maxY &&
      surfaceHeightAt(level, landX, landY) === COUNTER_HEIGHT &&
      !hitsSolidPartition(level, landX, landY, COUNTER_HEIGHT) &&
      hasLineOfSight(player, { x: landX, y: landY }, partitionRects(level))
    ) {
      player.climbFrom = { x: player.x, y: player.y, z: player.z };
      player.climbTo = { x: landX, y: landY, z: COUNTER_HEIGHT };
      player.climbDuration = 0.22;
      player.climbing = player.climbDuration;
      if (player.holdingHeatStation) {
        const heldSt = world.stations[player.holdingHeatStation];
        if (heldSt) heldSt.heat = 0;
        player.holdingHeatStation = null;
      }
      player.vx = 0;
      player.vy = 0;
      player.vz = 0;
      player.walk = 0;
      player.dash = 0;
      player.route = [];
      player.destination = "";
      clearDecanting(player);
      events.push({ type: "sound", sfx: "dash" });
      return true;
    }
  }

  // Normal vertical jump from floor or benchtop
  if (player.z <= groundZ + 0.04) {
    if (player.holdingHeatStation) {
      const heldSt = world.stations[player.holdingHeatStation];
      if (heldSt) heldSt.heat = 0;
      player.holdingHeatStation = null;
    }
    player.vz = 6.3;
    player.route = [];
    player.destination = "";
    clearDecanting(player);
    events.push({ type: "sound", sfx: "pop" });
    return true;
  }

  return false;
}

export function emitTransfer(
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
  const matter = getItemMatter(discipline, item);
  const pouring =
    !picking &&
    stationKind === "processor" &&
    (matter === "liquid" || matter === "cryo") &&
    Boolean(discipline.items[item]?.pourColor);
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

export function dropHeldItem(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  events: SimEvent[],
  thrown = false,
  target?: PlacementTarget,
): boolean {
  if (world.mode !== "running" || !canAct(player)) return false;
  if (!player.hand) return false;

  const item = player.hand;
  const isExtinguisher = item === EXTINGUISHER_ITEM_ID;
  let { fx, fy } = getAimVector(player);
  if (thrown && target && Number.isFinite(target.x) && Number.isFinite(target.y)) {
    const tdx = target.x - player.x;
    const tdy = target.y - player.y;
    const tmag = Math.hypot(tdx, tdy);
    if (tmag > 0.15) {
      fx = tdx / tmag;
      fy = tdy / tmag;
      faceVector(player, fx, fy);
    }
  }
  const defaultAngle = Math.atan2(fx, fy);

  let placeX: number;
  let placeY: number;
  let placeZ: number;
  let placeYaw = defaultAngle;
  let benchHit = false;
  let slideBench = false;

  if (
    !thrown &&
    target &&
    Number.isFinite(target.x) &&
    Number.isFinite(target.y) &&
    Number.isFinite(target.z)
  ) {
    const reach = distance(player, target);
    if (reach > 2.45) {
      say(world, "目标点太远，走近一点再放置", "warn", 1.3, events);
      events.push({ type: "sound", sfx: "tap" });
      return false;
    }

    const room = getRoomClampBounds(level);
    const outOfRoom =
      target.x < room.minX ||
      target.x > room.maxX ||
      target.y < room.minY ||
      target.y > room.maxY ||
      (Boolean(level.lab?.rooms?.length) && !isInsideRoomUnion(level, target.x, target.y, 0.05));
    const hitPartition = hitsSolidPartitionAt(level, target.x, target.y);

    if (hitPartition || outOfRoom) {
      say(world, "此处无法放置，请调整准星到空旷台面或地面", "warn", 1.3, events);
      events.push({ type: "sound", sfx: "tap" });
      return false;
    }

    if (target.onBench) {
      placeX = target.x;
      placeY = target.y;
      placeZ = Math.max(0, target.z);
      benchHit = true;
    } else {
      const fullRoom = roomInteriorBounds(level);
      const clampedX = clamp(target.x, fullRoom.minX, fullRoom.maxX);
      const clampedY = clamp(target.y, fullRoom.minY, fullRoom.maxY);
      const blockedFloor =
        isBlocked(clampedX, clampedY, level.obstacles) ||
        surfaceHeightAt(level, clampedX, clampedY) >= 0.9;
      if (blockedFloor) {
        const safe = boundedPosition(clampedX, clampedY, fullRoom, level.obstacles);
        placeX = safe.x;
        placeY = safe.y;
      } else {
        placeX = clampedX;
        placeY = clampedY;
      }
      placeZ = Math.max(0, target.z);
      benchHit = false;
    }

    if (typeof target.yaw === "number" && Number.isFinite(target.yaw)) {
      placeYaw = target.yaw;
    }
  } else {
    const offset = thrown ? 0.55 : 0.62;
    const rawX = player.x + fx * offset;
    const rawY = player.y + fy * offset;
    const hitsSolidPartitionNow = hitsSolidPartitionAt(level, rawX, rawY);
    const onActualBench = !hitsSolidPartitionNow && surfaceHeightAt(level, rawX, rawY) >= 0.9;
    benchHit = onActualBench && !thrown;
    slideBench = Boolean(thrown && (target?.onBench || player.z >= 0.7 || onActualBench));

    if (thrown) {
      const fullRoom = roomInteriorBounds(level);
      if (hitsSolidPartitionNow) {
        placeX = clamp(player.x + fx * 0.25, fullRoom.minX, fullRoom.maxX);
        placeY = clamp(player.y + fy * 0.25, fullRoom.minY, fullRoom.maxY);
      } else {
        placeX = clamp(rawX, fullRoom.minX, fullRoom.maxX);
        placeY = clamp(rawY, fullRoom.minY, fullRoom.maxY);
      }
      placeZ = slideBench
        ? Math.max(COUNTER_HEIGHT + 0.06, player.z + 0.2)
        : Math.max(1.05, player.z + 0.85);
    } else {
      const fullRoom = roomInteriorBounds(level);
      placeX = clamp(rawX, fullRoom.minX, fullRoom.maxX);
      placeY = clamp(rawY, fullRoom.minY, fullRoom.maxY);
      if (hitsSolidPartitionNow) {
        placeX = clamp(player.x + fx * 0.25, fullRoom.minX, fullRoom.maxX);
        placeY = clamp(player.y + fy * 0.25, fullRoom.minY, fullRoom.maxY);
      } else if (!onActualBench && isBlocked(placeX, placeY, level.obstacles)) {
        const safe = boundedPosition(placeX, placeY, fullRoom, level.obstacles);
        placeX = safe.x;
        placeY = safe.y;
      }
      placeZ = onActualBench ? COUNTER_HEIGHT + 0.02 : 0.12;
    }
  }

  const vx = thrown ? fx * (slideBench ? 5.8 : isExtinguisher ? 4.4 : 4.2) : 0;
  const vy = thrown ? fy * (slideBench ? 5.8 : isExtinguisher ? 4.4 : 4.2) : 0;
  const vz = thrown ? (slideBench ? 0.95 : isExtinguisher ? 2.2 : 1.8) : 0;
  const color = isExtinguisher
    ? "#c4382f"
    : item === SAND_ITEM_ID
      ? "#d9b775"
      : (discipline.items[item]?.pourColor ?? discipline.recipes[item]?.color ?? "#8fd5e8");

  const id = ++world.droppedSeq;
  pushDroppedItem(world, {
    id,
    item,
    x: placeX,
    y: placeY,
    z: placeZ,
    yaw: placeYaw,
    onBench: benchHit || slideBench,
    color,
    isExtinguisher,
  });

  player.hand = "";
  player.handFreshUntil = 0;
  clearDecanting(player);
  player.bump = 0.22;
  player.reach = world.elapsed + 0.22;

  events.push(
    {
      type: "itemDropped",
      id,
      playerId: player.id,
      item,
      x: placeX,
      y: placeY,
      z: placeZ,
      vx,
      vy,
      vz,
      thrown,
      isExtinguisher,
      color,
    },
    { type: "sound", sfx: isExtinguisher ? "clatter" : thrown ? "throw" : "put" },
  );

  if (thrown && isExtinguisher) {
    events.push({ type: "shake", intensity: 5, duration: 0.16 });
    recordAlertIncident(
      world,
      10,
      2,
      "sabotage",
      "乱扔重型 CO₂ 灭火器",
      "将沉重的钢瓶直接甩了出去，砸得地面哐当作响！",
      { x: placeX, y: placeY },
      events,
    );
    say(world, "哐当！把 CO₂ 灭火器甩了出去，随时可走近重新捡起", "warn", 1.8, events);
  } else if (thrown) {
    const label = getItemName(discipline, item);
    say(world, `已将${label}沿桌面滑掷出去！`, "", 1.4, events);
  } else {
    const label = getItemName(discipline, item);
    say(
      world,
      benchHit
        ? `已将${label}精准放在台面上（走近按 E 可随时拾取）`
        : `已将${label}精准放在地上（走近按 E 可随时拾取）`,
      "",
      1.4,
      events,
    );
  }
  return true;
}

export function pickupDroppedItemById(
  world: WorldState,
  discipline: DisciplineDefinition,
  player: PlayerState,
  droppedId: number,
  events: SimEvent[],
): boolean {
  if (player.hand || !canAct(player)) return false;
  const idx = world.droppedItems.findIndex((d) => d.id === droppedId);
  if (idx < 0) return false;
  const entry = world.droppedItems[idx]!;
  if (distance(player, entry) > 1.85) return false;

  world.droppedItems.splice(idx, 1);

  player.hand = entry.item;
  player.handFreshUntil = 0;
  clearDecanting(player);
  player.bump = 0.22;
  player.reach = world.elapsed + 0.22;
  player.nearestDroppedId = findNearestDroppedItem(player, world);
  events.push(
    {
      type: "itemPickedUp",
      id: entry.id,
      playerId: player.id,
      item: entry.item,
      x: entry.x,
      y: entry.y,
    },
    { type: "sound", sfx: entry.isExtinguisher ? "clatter" : "pop" },
  );
  say(world, `拾起了${getItemName(discipline, entry.item)}`, "good", 1.2, events);
  return true;
}

export function pickupNearbyDroppedItem(
  world: WorldState,
  discipline: DisciplineDefinition,
  player: PlayerState,
  events: SimEvent[],
): boolean {
  if (player.hand || !canAct(player)) return false;
  const nearId = findNearestDroppedItem(player, world);
  if (nearId === null) return false;
  return pickupDroppedItemById(world, discipline, player, nearId, events);
}

export function triggerPlayerSlip(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  reason: "spill" | "ice",
  events: SimEvent[],
): boolean {
  if (!canAct(player) || player.slipCooldown > 0) return false;

  const angle = (player.face * Math.PI) / 4;
  const curSpeed = Math.hypot(player.vx, player.vy);
  const slideSpeed = clamp(curSpeed * 1.15, 3.4, 7.2);
  const dirX = curSpeed > 0.2 ? player.vx / curSpeed : Math.sin(angle);
  const dirY = curSpeed > 0.2 ? player.vy / curSpeed : Math.cos(angle);

  let droppedItemName: string | undefined;
  const heldBefore = player.hand;
  if (heldBefore === EXTINGUISHER_ITEM_ID || heldBefore === SAND_ITEM_ID) {
    droppedItemName = heldBefore;
    dropHeldItem(world, level, discipline, player, events, true);
  } else if (heldBefore) {
    droppedItemName = heldBefore;
    // Fling held glassware forward along slide momentum so it arcs and shatters!
    const flingDist = 2.1;
    const to = {
      x: clamp(player.x + dirX * flingDist, level.bounds.minX + 0.25, level.bounds.maxX - 0.25),
      y: clamp(player.y + dirY * flingDist, level.bounds.minY + 0.25, level.bounds.maxY - 0.25),
    };
    const color =
      discipline.items[heldBefore]?.pourColor ?? discipline.recipes[heldBefore]?.color ?? "#7dd3fc";
    world.thrownItems.push({
      id: ++world.throwSeq,
      playerId: player.id,
      item: heldBefore,
      from: { x: player.x, y: player.y },
      to,
      elapsed: 0,
      duration: 0.32,
      color,
    });
    player.hand = "";
    player.handFreshUntil = 0;
  }

  player.slipTimer = 1.05;
  player.slipCooldown = 2.8;
  player.spillSlipRisk = 0;
  player.slipVx = dirX * slideSpeed;
  player.slipVy = dirY * slideSpeed;
  player.slipReason = reason;
  player.dash = 0;
  player.route = [];
  player.destination = "";
  clearDecanting(player);
  player.holdingHeatStation = null;
  world.slipCount++;

  recordAlertIncident(
    world,
    6,
    1,
    "sabotage",
    reason === "ice" ? "液氮冰面重摔滑倒" : "踩中化学残液打滑摔倒",
    reason === "ice"
      ? "在 -196℃ 液氮霜面急转猛冲，整个人连滑带摔飞了出去！"
      : "踩到湿滑的地面化学残液瞬间四脚朝天！",
    { x: player.x, y: player.y },
    events,
  );

  events.push(
    {
      type: "playerSlipped",
      playerId: player.id,
      x: player.x,
      y: player.y,
      vx: player.slipVx,
      vy: player.slipVy,
      reason,
      droppedItem: droppedItemName,
    },
    { type: "sound", sfx: "slip" },
    { type: "shake", intensity: 8, duration: 0.26 },
  );
  say(
    world,
    reason === "ice"
      ? "❄ 哎哟！在液氮冰面上狠狠滑倒了！"
      : "💦 哎哟！踩到地面残液滑倒摔了个大跟头！",
    "warn",
    2.0,
    events,
  );
  return true;
}

export function useHeldTool(
  world: WorldState,
  level: LevelDefinition,
  _discipline: DisciplineDefinition,
  player: PlayerState,
  events: SimEvent[],
): boolean {
  if (world.mode !== "running" || !canAct(player)) return false;
  if (player.hand !== EXTINGUISHER_ITEM_ID && player.hand !== SAND_ITEM_ID) return false;

  const { fx, fy } = getAimVector(player);
  // A docked fire is reachable even when the camera is facing away.
  let target: LevelStationSpec | undefined;
  let closest = 2.65;
  for (const spec of level.stations) {
    if (!world.stations[spec.id]?.onFire) continue;
    if (spec.id === player.nearestStation) {
      target = spec;
      break;
    }
    const pos = stationFloorPos(level, spec);
    const dx = pos.x - player.x;
    const dy = pos.y - player.y;
    const range = Math.hypot(dx, dy);
    if (range <= closest && dx * fx + dy * fy > 0) {
      target = spec;
      closest = range;
    }
  }

  if (player.hand === SAND_ITEM_ID) {
    if (target) {
      return clearHazardWithSand(world, player, world.stations[target.id]!, target, events);
    }
    say(world, "靠近起火仪器按 E 或左键/Q 撒沙覆盖灭火 · 靠近消防沙桶按 E 归位", "", 1.8, events);
    events.push({ type: "sound", sfx: "tap" });
    return true;
  }

  if (target) {
    clearHazardWithExtinguisher(world, player, world.stations[target.id]!, target, events);
    return true;
  }

  const sprayBounds = roomInteriorBounds(level);
  const targetX = clamp(player.x + fx * 2.1, sprayBounds.minX, sprayBounds.maxX);
  const targetY = clamp(player.y + fy * 2.1, sprayBounds.minY, sprayBounds.maxY);
  const nearSpill = world.spills.some((s) => distance(player, s) <= s.radius + 0.85);
  world.sprayedCount++;
  player.bump = 0.24;
  events.push(
    {
      type: "extinguisherSpray",
      playerId: player.id,
      x: player.x,
      y: player.y,
      targetX,
      targetY,
    },
    { type: "sound", sfx: "extinguish" },
  );
  const spraySeverity = nearSpill ? 10 : 5;
  recordAlertIncident(
    world,
    spraySeverity,
    nearSpill ? 3 : 1.5,
    "spray",
    nearSpill ? "高压干冰吹散化学残液" : "违规乱喷 CO₂ 灭火剂",
    nearSpill
      ? "高压 CO₂ 将地面残液吹得到处飞溅，洁净度进一步下降！"
      : "在无火情状态下肆意喷射 CO₂ 干冰，整间实验室一片白雾。",
    { x: targetX, y: targetY },
    events,
  );
  say(
    world,
    nearSpill
      ? `高压 CO₂ 把残液吹散满地！安全警戒 +${spraySeverity}`
      : `白雾弥漫！违规乱喷 CO₂ 灭火器 · 安全警戒 +${spraySeverity}`,
    "warn",
    1.7,
    events,
  );
  return true;
}

export function updatePlayerVertical(
  level: LevelDefinition,
  player: PlayerState,
  dt: number,
): void {
  if (player.recoveringTimer > 0) return;
  const { climbFrom: from, climbTo: to } = player;
  if (player.climbing > 0 && from && to) {
    player.climbing = player.climbing <= dt + 1e-9 ? 0 : player.climbing - dt;
    const t = 1 - player.climbing / Math.max(0.01, player.climbDuration ?? 0.22);
    const ease = 1 - (1 - t) * (1 - t);
    player.x = from.x + (to.x - from.x) * ease;
    player.y = from.y + (to.y - from.y) * ease;
    player.z = from.z + (to.z - from.z) * ease + Math.sin(t * Math.PI) * 0.14;
    if (player.climbing === 0) {
      Object.assign(player, to);
      player.climbFrom = null;
      player.climbTo = null;
      player.climbDuration = 0;
      player.vz = 0;
    }
    return;
  }
  const groundZ = surfaceHeightAt(level, player.x, player.y);
  if (player.z > groundZ || player.vz !== 0) {
    player.vz -= 18.5 * dt;
    player.z += player.vz * dt;
    if (player.z <= groundZ && player.vz <= 0) {
      player.z = groundZ;
      player.vz = 0;
    }
  }
  if (player.z <= 0.15 && groundZ === 0 && isBlocked(player.x, player.y, level.obstacles)) {
    const safe = boundedPosition(player.x, player.y, getElevatedWalkBounds(level), level.obstacles);
    player.x = safe.x;
    player.y = safe.y;
  }
}

function nearBurningStation(
  world: WorldState,
  level: LevelDefinition,
  player: PlayerState,
  range: number,
): boolean {
  return level.stations.some(
    (spec) =>
      world.stations[spec.id]?.onFire && distance(player, stationFloorPos(level, spec)) <= range,
  );
}

export function updatePlayerHealth(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  dt: number,
  events: SimEvent[],
): void {
  player.damageFlash = Math.max(0, player.damageFlash - dt);
  player.safeRegenDelay = Math.max(0, player.safeRegenDelay - dt);

  if (player.recoveringTimer > 0) {
    player.recoveringTimer = player.recoveringTimer <= dt + 1e-9 ? 0 : player.recoveringTimer - dt;
    const progress = 1 - player.recoveringTimer / Math.max(0.01, player.recoveringDuration || 2.8);
    player.hp = Math.min(player.maxHp, Math.round(progress * player.maxHp));
    if (player.recoveringTimer > 0) return;

    player.hp = player.maxHp;
    player.recoveringReason = "";
    player.safeRegenDelay = 0;
    if (
      nearBurningStation(world, level, player, 1.65) ||
      world.spills.some((spill) => distance(player, spill) <= spill.radius + 0.25)
    ) {
      const isSpotSafe = (pt: Vec2): boolean =>
        pt.x >= level.bounds.minX &&
        pt.x <= level.bounds.maxX &&
        pt.y >= level.bounds.minY &&
        pt.y <= level.bounds.maxY &&
        isInsideRoomUnion(level, pt.x, pt.y, 0.28) &&
        !isBlocked(pt.x, pt.y, level.obstacles) &&
        !hitsSolidPartition(level, pt.x, pt.y, 0) &&
        !level.stations.some(
          (spec) =>
            world.stations[spec.id]?.onFire && distance(pt, stationFloorPos(level, spec)) <= 1.65,
        ) &&
        !world.spills.some((spill) => distance(pt, spill) <= spill.radius + 0.25);

      const candidates: Vec2[] = [
        level.spawns[player.id],
        level.spawns[player.id === "p1" ? "p2" : "p1"],
        { x: 0, y: 0 },
      ];
      for (let gx = level.bounds.minX + 0.4; gx <= level.bounds.maxX - 0.4; gx += 0.9) {
        for (let gy = level.bounds.minY + 0.4; gy <= level.bounds.maxY - 0.4; gy += 0.9) {
          candidates.push({ x: gx, y: gy });
        }
      }
      const chosen =
        candidates.find(isSpotSafe) ??
        boundedPosition(
          level.spawns[player.id].x,
          level.spawns[player.id].y,
          level.bounds,
          level.obstacles,
        );
      player.x = chosen.x;
      player.y = chosen.y;
      player.z = 0;
    } else {
      // An interrupted vault can leave the player partway through the countertop.
      player.z = Math.max(player.z, surfaceHeightAt(level, player.x, player.y));
    }
    events.push(
      {
        type: "playerHealed",
        playerId: player.id,
        amount: player.maxHp,
        hp: player.hp,
        maxHp: player.maxHp,
        reason: "紧急医疗救治完成",
      },
      { type: "sound", sfx: "ok" },
    );
    say(world, "✓ 紧急救治完成！生命已恢复 100%", "good", 2.2, events);
    return;
  }

  // Fire proximity burn
  if (nearBurningStation(world, level, player, 1.45)) {
    player.burnTimer = Math.max(player.burnTimer, 2.0);
  }

  // Chemical spill toxic exposure (standing on floor in toxic liquid or toxic powder)
  const inToxicSpill = world.spills.some(
    (s) =>
      distance(player, s) <= s.radius &&
      s.toxic !== false &&
      ((s.matter ?? "liquid") === "liquid" || s.matter === "powder"),
  );
  if (inToxicSpill && player.z < 0.35) {
    player.toxicTimer = Math.max(player.toxicTimer, 2.0);
  }

  // Holding toxic reagent for extended duration (>= 10s)
  if (player.hand && discipline.items[player.hand]?.toxic) {
    const prevHold = player.toxicHoldSeconds;
    player.toxicHoldSeconds += dt;
    if (player.toxicHoldSeconds >= 10) {
      if (prevHold < 10) {
        say(world, "☣ 长时间暴露在有毒试剂挥发气中！请尽快放入仪器或放下", "warn", 2.2, events);
      }
      player.toxicTimer = Math.max(player.toxicTimer, 1.5);
    }
  } else {
    player.toxicHoldSeconds = Math.max(0, player.toxicHoldSeconds - dt * 2.5);
  }

  // Burn & toxic DoT tick every 0.5s (epsilon-guarded for consistent ticks across 60/120/144 Hz)
  if (player.burnTimer > 0 || player.toxicTimer > 0) {
    const wasBurning = player.burnTimer > 0;
    const wasToxic = player.toxicTimer > 0;
    player.burnTimer = Math.max(0, player.burnTimer - dt);
    player.toxicTimer = Math.max(0, player.toxicTimer - dt);
    player.dotAccum += dt;
    while (player.dotAccum + 1e-6 >= 0.5) {
      player.dotAccum = Math.max(0, player.dotAccum - 0.5);
      const prevInjuries = world.injuryCount;
      if (wasBurning) {
        damagePlayer(world, level, player, 4, "burn", "火焰灼烧", events);
        if (world.injuryCount > prevInjuries) break;
      }
      if (wasToxic) {
        damagePlayer(world, level, player, 3.5, "toxic", "有毒物质侵蚀", events);
        if (world.injuryCount > prevInjuries) break;
      }
    }
  } else {
    player.dotAccum = 0;
    if (player.safeRegenDelay === 0 && player.hp < player.maxHp) {
      player.hp = Math.min(player.maxHp, player.hp + 4 * dt);
    }
  }
}

/** Returns the station reached this frame, "" for free movement, or null if unable to act. */
export function advancePlayerMotion(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  input: PlayerInputFrame,
  dt: number,
  events: SimEvent[],
): string | null {
  let arrivedAt = "";
  player.bump = Math.max(0, player.bump - dt);
  player.dashCd = Math.max(0, player.dashCd - dt);
  player.slipCooldown = Math.max(0, player.slipCooldown - dt);

  if (player.decanting) {
    player.decanting.elapsed += dt;
    if (player.decanting.elapsed >= player.decanting.duration) {
      player.decanting = null;
    }
  }

  if (player.recoveringTimer > 0 || player.climbing > 0 || player.stun > 0) {
    player.stun = Math.max(0, player.stun - dt);
    player.vx = 0;
    player.vy = 0;
    player.walk = 0;
    updatePlayerVertical(level, player, dt);
    updatePlayerHealth(world, level, discipline, player, dt, events);
    player.nearestStation = findNearestStation(player, level);
    player.nearestDroppedId = findNearestDroppedItem(player, world);
    return null;
  }

  const moveBounds = getElevatedWalkBounds(level);
  if (player.slipTimer > 0) {
    player.slipTimer = Math.max(0, player.slipTimer - dt);
    const slideDecay = Math.exp(-3.4 * dt);
    player.slipVx *= slideDecay;
    player.slipVy *= slideDecay;
    const nx = clamp(player.x + player.slipVx * dt, moveBounds.minX, moveBounds.maxX);
    const ny = clamp(player.y + player.slipVy * dt, moveBounds.minY, moveBounds.maxY);
    if (canOccupy(level, player, nx, player.y)) player.x = nx;
    else player.slipVx *= -0.25;
    if (canOccupy(level, player, player.x, ny)) player.y = ny;
    else player.slipVy *= -0.25;
    player.vx = player.slipVx;
    player.vy = player.slipVy;
    player.walk = 0;
    if (player.slipTimer === 0) {
      player.slipVx = 0;
      player.slipVy = 0;
      player.slipReason = "";
    }
    player.nearestStation = findNearestStation(player, level);
    player.nearestDroppedId = findNearestDroppedItem(player, world);
    updatePlayerVertical(level, player, dt);
    updatePlayerHealth(world, level, discipline, player, dt, events);
    return null;
  }

  let hasLook = false;
  if (
    typeof input.lookX === "number" &&
    typeof input.lookY === "number" &&
    Number.isFinite(input.lookX) &&
    Number.isFinite(input.lookY)
  ) {
    const lookMag = Math.hypot(input.lookX, input.lookY);
    if (lookMag > 0.1) {
      const ax = input.lookX / lookMag;
      const ay = input.lookY / lookMag;
      player.aimX = ax;
      player.aimY = ay;
      if (player.dash <= 0) {
        player.face = faceFromVector(ax, ay);
      }
      hasLook = true;
    }
  }
  if (!hasLook) {
    player.aimX = undefined;
    player.aimY = undefined;
  }

  const hasManualMove = Math.abs(input.moveX) > 0.01 || Math.abs(input.moveY) > 0.01;
  if (hasManualMove) {
    player.route = [];
    player.destination = "";
    if (player.decanting && player.decanting.elapsed > 0.16) {
      clearDecanting(player);
    }
  }

  if (input.dashPressed && player.dashCd <= 0) {
    let dx = input.moveX;
    let dy = input.moveY;
    const mag = Math.hypot(dx, dy);
    if (mag > 0.01) {
      dx /= mag;
      dy /= mag;
    } else {
      const aim = getAimVector(player);
      dx = aim.fx;
      dy = aim.fy;
    }
    clearDecanting(player);
    player.dx = dx;
    player.dy = dy;
    player.dash = 0.155;
    player.dashCd = 1.12;
    player.route = [];
    events.push({ type: "sound", sfx: "dash" });
  }

  const inWetSpill =
    player.z < 0.35 &&
    world.spills.some(
      (s) => (s.matter ?? "liquid") === "liquid" && distance(player, s) <= s.radius,
    );
  const inDryDebris =
    player.z < 0.35 &&
    world.spills.some(
      (s) => (s.matter === "powder" || s.matter === "shards") && distance(player, s) <= s.radius,
    );
  const onFrostSpill =
    player.z < 0.35 &&
    world.spills.some((s) => s.matter === "frost" && distance(player, s) <= s.radius);
  const onIce =
    onFrostSpill ||
    (player.z < 0.35 &&
      Boolean(
        level.iceZones?.some(
          (z) =>
            player.x >= z.minX && player.x <= z.maxX && player.y >= z.minY && player.y <= z.maxY,
        ),
      ));
  player.onIce = onIce;

  // Slipping & falling physics trigger: dashing or reckless fast running across wet spills / sharp reversal on cryo ice
  const prevSpeed = Math.hypot(player.vx, player.vy);
  if (inWetSpill) {
    if (player.dash > 0 && player.slipCooldown <= 0) {
      triggerPlayerSlip(world, level, discipline, player, "spill", events);
      return null;
    }
    if (hasManualMove && prevSpeed > 2.2) {
      player.spillSlipRisk += dt;
      if (player.spillSlipRisk >= 0.42 && player.slipCooldown <= 0) {
        triggerPlayerSlip(world, level, discipline, player, "spill", events);
        return null;
      }
    } else {
      player.spillSlipRisk = Math.max(0, player.spillSlipRisk - dt * 1.5);
    }
    if (!player.hand && world.message.until <= world.elapsed) {
      say(world, "地面残液极滑！冲刺容易摔倒，空手按 E 可用吸附棉擦净", "warn", 1.2, events);
    }
  } else {
    player.spillSlipRisk = Math.max(0, player.spillSlipRisk - dt * 2.0);
    if (inDryDebris && !player.hand && world.message.until <= world.elapsed) {
      say(world, "地面有散落粉末/固体碎块，空手按 E 可清扫干净", "", 1.2, events);
    }
  }

  if (onIce && player.slipCooldown <= 0) {
    const inputMag = Math.hypot(input.moveX, input.moveY);
    const sharpReversal =
      prevSpeed > 3.5 &&
      inputMag > 0.5 &&
      (player.vx * input.moveX + player.vy * input.moveY) / (prevSpeed * inputMag) < -0.58;
    if (player.dash > 0 || sharpReversal) {
      triggerPlayerSlip(world, level, discipline, player, "ice", events);
      return null;
    }
  }
  const hasteMul = player.hasteUntil > world.elapsed ? 1.28 : 1;
  let speed = (inWetSpill ? 2.55 : inDryDebris ? 3.85 : onIce ? 5.35 : 4.52) * hasteMul;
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
      const reached = d <= speed * dt + 0.001;
      const nx = clamp(
        reached ? nextPt.x : player.x + (rx / d) * speed * dt,
        moveBounds.minX,
        moveBounds.maxX,
      );
      const ny = clamp(
        reached ? nextPt.y : player.y + (ry / d) * speed * dt,
        moveBounds.minY,
        moveBounds.maxY,
      );
      if (!canOccupy(level, player, nx, ny)) {
        player.route = [];
        player.destination = "";
      } else {
        player.x = nx;
        player.y = ny;
      }
      if (reached && player.route.length > 0) {
        player.route.shift();
        if (player.route.length === 0 && player.destination) {
          arrivedAt = player.destination;
          player.destination = "";
        }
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
    if (!hasLook) {
      if (mag > 0.01) faceVector(player, vx, vy);
      else if (Math.hypot(player.vx, player.vy) > 0.12) faceVector(player, player.vx, player.vy);
    }
    const nx = clamp(player.x + player.vx * dt, moveBounds.minX, moveBounds.maxX);
    const ny = clamp(player.y + player.vy * dt, moveBounds.minY, moveBounds.maxY);
    if (canOccupy(level, player, nx, player.y)) player.x = nx;
    else player.vx = 0;
    if (canOccupy(level, player, player.x, ny)) player.y = ny;
    else player.vy = 0;
  } else if (Math.abs(vx) > 0.01 || Math.abs(vy) > 0.01) {
    player.vx = vx * speed;
    player.vy = vy * speed;
    if (!hasLook) faceVector(player, vx, vy);
    const nx = clamp(player.x + vx * speed * dt, moveBounds.minX, moveBounds.maxX);
    const ny = clamp(player.y + vy * speed * dt, moveBounds.minY, moveBounds.maxY);
    if (canOccupy(level, player, nx, player.y)) player.x = nx;
    if (canOccupy(level, player, player.x, ny)) player.y = ny;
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
      decontaminatePlayer(world, player, "洁净风淋室冲洗", events);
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
  player.nearestDroppedId = findNearestDroppedItem(player, world);

  return arrivedAt;
}
