import { computeRoomVoidObstacles, findPath, isBlocked, isPointInRoomUnion } from "./navigation.ts";
import type { DisciplineDefinition, LevelDefinition, Vec2 } from "./types.ts";

export interface ValidationIssue {
  levelId: string;
  severity: "error" | "warning";
  code: string;
  message: string;
}

function canCraftProduct(
  productId: string,
  availableSources: ReadonlySet<string>,
  availableStationTypes: ReadonlySet<string>,
  discipline: DisciplineDefinition,
  visiting: Set<string> = new Set(),
): boolean {
  if (availableSources.has(productId)) return true;
  if (visiting.has(productId)) return false;
  const recipe = discipline.recipes[productId];
  if (!recipe) return false;
  if (!availableStationTypes.has(recipe.stationType)) return false;

  visiting.add(productId);
  const ok = recipe.inputs.every((inp) =>
    canCraftProduct(inp, availableSources, availableStationTypes, discipline, visiting),
  );
  visiting.delete(productId);
  return ok;
}

function isInBounds(pos: Vec2, level: LevelDefinition): boolean {
  return (
    pos.x >= level.bounds.minX &&
    pos.x <= level.bounds.maxX &&
    pos.y >= level.bounds.minY &&
    pos.y <= level.bounds.maxY
  );
}

/**
 * Validates every structural, crafting, and spatial invariant of a level.
 * Used directly by Vitest so broken AI-generated levels fail CI immediately.
 */
export function validateLevel(
  level: LevelDefinition,
  discipline: DisciplineDefinition | undefined,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const push = (severity: "error" | "warning", code: string, message: string): void => {
    issues.push({ levelId: level.id, severity, code, message });
  };

  if (!discipline) {
    push("error", "MISSING_DISCIPLINE", `Discipline "${level.disciplineId}" does not exist.`);
    return issues;
  }

  // 1. Star goals & duration sanity
  if (level.duration < 30) {
    push("error", "SHORT_DURATION", `Duration ${level.duration}s is too short.`);
  }
  const [g1, g2, g3] = level.goals;
  if (!(g1 > 0 && g2 > g1 && g3 > g2)) {
    push(
      "error",
      "INVALID_GOALS",
      `Star goals must be strictly ascending positive numbers: [${level.goals.join(", ")}].`,
    );
  }

  // 2. Duplicate station IDs & required station kinds
  const seenStationIds = new Set<string>();
  const sources = new Set<string>();
  const stationTypes = new Set<string>();
  let hasDeliver = false;
  let hasExtinguisher = false;
  let hasSandBucket = false;

  for (const st of level.stations) {
    if (seenStationIds.has(st.id)) {
      push("error", "DUPLICATE_STATION_ID", `Duplicate station id "${st.id}".`);
    }
    seenStationIds.add(st.id);

    if (st.docks.length === 0) {
      push("error", "NO_DOCKS", `Station "${st.id}" must have at least one dock.`);
    }

    if (st.kind === "source") {
      if (!st.providesItem || !discipline.items[st.providesItem]) {
        push(
          "error",
          "UNKNOWN_SOURCE_ITEM",
          `Source station "${st.id}" provides unknown item "${st.providesItem ?? ""}".`,
        );
      } else {
        sources.add(st.providesItem);
      }
    } else if (st.kind === "processor") {
      if (!st.stationType) {
        push("error", "MISSING_STATION_TYPE", `Processor "${st.id}" is missing stationType.`);
      } else {
        stationTypes.add(st.stationType);
      }
    } else if (st.kind === "deliver") {
      hasDeliver = true;
    } else if (st.kind === "extinguisher") {
      hasExtinguisher = true;
    } else if (st.kind === "sand_bucket") {
      hasSandBucket = true;
    }
  }

  const allProductIds = new Set([
    ...level.products,
    ...(level.experiments ?? []).map((e) => e.product),
    ...level.initialOrders.map((o) => o.product),
    ...level.finale.products,
  ]);
  const requiresDeliverStation = Array.from(allProductIds).some((productId) => {
    const recipe = discipline.recipes[productId];
    return !recipe || (recipe.mode ?? "synthesis") !== "analysis";
  });
  if (requiresDeliverStation && !hasDeliver) {
    push(
      "error",
      "MISSING_DELIVER",
      "Level has synthesis products and must have at least one deliver station.",
    );
  }

  // 2b. Multi-room zones & door portals validation (when defined)
  const rooms = level.lab?.rooms;
  const portals = level.lab?.portals;
  const seenRoomIds = new Set<string>();
  if (rooms) {
    for (const room of rooms) {
      if (seenRoomIds.has(room.id)) {
        push("error", "DUPLICATE_ROOM_ID", `Duplicate room id "${room.id}".`);
      }
      seenRoomIds.add(room.id);
      if (!(room.maxX > room.minX && room.maxZ > room.minZ)) {
        push(
          "error",
          "INVALID_ROOM_BOUNDS",
          `Room "${room.id}" must have non-empty bounds (minX < maxX and minZ < maxZ).`,
        );
      }
      if (room.height !== undefined && !(room.height > 0)) {
        push("error", "INVALID_ROOM_HEIGHT", `Room "${room.id}" height must be positive.`);
      }
    }
  }
  if (portals) {
    const seenPortalIds = new Set<string>();
    for (const portal of portals) {
      if (seenPortalIds.has(portal.id)) {
        push("error", "DUPLICATE_PORTAL_ID", `Duplicate portal id "${portal.id}".`);
      }
      seenPortalIds.add(portal.id);
      if (!(portal.width > 0)) {
        push("error", "INVALID_PORTAL_WIDTH", `Portal "${portal.id}" width must be positive.`);
      }
      if (!seenRoomIds.has(portal.fromRoom)) {
        push(
          "error",
          "INVALID_PORTAL_ROOM_REF",
          `Portal "${portal.id}" references unknown fromRoom "${portal.fromRoom}".`,
        );
      }
      if (!seenRoomIds.has(portal.toRoom)) {
        push(
          "error",
          "INVALID_PORTAL_ROOM_REF",
          `Portal "${portal.id}" references unknown toRoom "${portal.toRoom}".`,
        );
      }
      if (portal.fromRoom === portal.toRoom) {
        push(
          "error",
          "SELF_PORTAL",
          `Portal "${portal.id}" connects room "${portal.fromRoom}" to itself.`,
        );
      }
    }
  }

  // 3. Fire-hazard safety invariant: if hazards can ignite fires, provide appropriate extinguisher/sand
  const activeFireHazards = level.hazardsEnabled
    ? discipline.hazards.filter(
        (h) =>
          (h.startsFire || h.effect === "fire") &&
          ((h.trigger.kind === "wrong_input" && level.wrongInputTriggersHazard) ||
            h.trigger.kind === "overheat" ||
            (h.trigger.kind === "burnout" && level.burnoutSeconds > 0)),
      )
    : [];
  const canStartFire = activeFireHazards.length > 0;
  const canStartMetalFire = activeFireHazards.some((h) => h.fireKind === "metal");
  if (canStartFire && !hasExtinguisher && !hasSandBucket) {
    push(
      "error",
      "MISSING_EXTINGUISHER",
      "Level can trigger fires but has no extinguisher or sand_bucket station.",
    );
  }
  if (canStartMetalFire && !hasSandBucket) {
    push(
      "error",
      "MISSING_SAND_BUCKET",
      "Level can trigger metal fires but has no sand_bucket station.",
    );
  }

  // 4. Crafting solvability for all orderable, curated experiment, & finale products
  if (level.products.length === 0) {
    push("error", "NO_PRODUCTS", "Level must define at least one orderable product.");
  }
  if (!level.experiments || level.experiments.length === 0) {
    push("error", "NO_EXPERIMENTS", "Level must define curated sandbox experiments.");
  }
  for (const productId of allProductIds) {
    if (!discipline.recipes[productId]) {
      push(
        "error",
        "UNKNOWN_RECIPE",
        `Product "${productId}" has no recipe in discipline "${discipline.id}".`,
      );
    } else if (!canCraftProduct(productId, sources, stationTypes, discipline)) {
      push(
        "error",
        "UNSOLVABLE_PRODUCT",
        `Product "${productId}" cannot be crafted from the sources and processors in level "${level.id}".`,
      );
    }
  }

  // 5. Spawn validity & spatial reachability
  const pathObstacles =
    rooms && rooms.length > 0
      ? [...level.obstacles, ...computeRoomVoidObstacles(rooms, portals, 0.2)]
      : level.obstacles;
  const spawns = Object.entries(level.spawns);
  for (const [playerId, spawn] of spawns) {
    if (!isInBounds(spawn, level)) {
      push(
        "error",
        "SPAWN_OUT_OF_BOUNDS",
        `Spawn "${playerId}" (${spawn.x}, ${spawn.y}) is outside room bounds.`,
      );
    }
    if (rooms && rooms.length > 0 && !isPointInRoomUnion(rooms, portals, spawn.x, spawn.y, 0)) {
      push(
        "error",
        "SPAWN_OUTSIDE_ROOMS",
        `Spawn "${playerId}" (${spawn.x}, ${spawn.y}) is outside all defined rooms.`,
      );
    }
    if (isBlocked(spawn.x, spawn.y, level.obstacles)) {
      push(
        "error",
        "SPAWN_BLOCKED",
        `Spawn "${playerId}" (${spawn.x}, ${spawn.y}) is inside an obstacle.`,
      );
    }
  }

  // Every station must be reachable by at least one player (supports divided co-op rooms too!).
  for (const st of level.stations) {
    let anyDockReachable = false;
    for (const [dx, dy] of st.docks) {
      const dockPos = { x: dx, y: dy };
      if (!isInBounds(dockPos, level)) {
        push(
          "error",
          "DOCK_OUT_OF_BOUNDS",
          `Dock (${dx}, ${dy}) on station "${st.id}" is out of bounds.`,
        );
        continue;
      }
      if (rooms && rooms.length > 0 && !isPointInRoomUnion(rooms, portals, dx, dy, 0)) {
        push(
          "error",
          "DOCK_OUTSIDE_ROOMS",
          `Dock (${dx}, ${dy}) on station "${st.id}" is outside all defined rooms.`,
        );
        continue;
      }
      if (isBlocked(dx, dy, level.obstacles)) {
        push(
          "error",
          "DOCK_BLOCKED",
          `Dock (${dx}, ${dy}) on station "${st.id}" is inside an obstacle.`,
        );
        continue;
      }
      for (const [, spawn] of spawns) {
        const path = findPath(spawn, dockPos, level.bounds, pathObstacles);
        if (path.length > 0) {
          anyDockReachable = true;
        }
      }
    }
    if (!anyDockReachable) {
      push(
        "error",
        "UNREACHABLE_STATION",
        `Station "${st.id}" cannot be reached from any spawn point.`,
      );
    }
  }

  return issues;
}
