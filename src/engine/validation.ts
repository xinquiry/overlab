import { findPath, isBlocked } from "./navigation.ts";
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
    }
  }

  const rails = level.stations.filter((s) => s.stationType === "rail");
  const receivers = level.stations.filter((s) => s.kind === "receiver");
  if (rails.length !== receivers.length || rails.length > 1) {
    push("error", "INVALID_RAIL", "A magnetic rail requires one inlet and one pickup point.");
  }

  if (!hasDeliver) {
    push("error", "MISSING_DELIVER", "Level must have at least one deliver station.");
  }

  // 3. Fire-hazard safety invariant: if hazards can ignite fires, provide an extinguisher
  const canStartFire =
    level.hazardsEnabled &&
    discipline.hazards.some(
      (h) =>
        (h.startsFire || h.effect === "fire") &&
        ((h.trigger.kind === "wrong_input" && level.wrongInputTriggersHazard) ||
          h.trigger.kind === "overheat" ||
          (h.trigger.kind === "burnout" && level.burnoutSeconds > 0)),
    );
  if (canStartFire && !hasExtinguisher) {
    push(
      "error",
      "MISSING_EXTINGUISHER",
      "Level can trigger fires but has no extinguisher station.",
    );
  }

  // 4. Crafting solvability for all orderable & finale products
  if (level.products.length === 0) {
    push("error", "NO_PRODUCTS", "Level must define at least one orderable product.");
  }
  for (const productId of new Set([
    ...level.products,
    ...level.initialOrders.map((o) => o.product),
    ...level.finale.products,
  ])) {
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
  const spawns = Object.entries(level.spawns);
  for (const [playerId, spawn] of spawns) {
    if (!isInBounds(spawn, level)) {
      push(
        "error",
        "SPAWN_OUT_OF_BOUNDS",
        `Spawn "${playerId}" (${spawn.x}, ${spawn.y}) is outside room bounds.`,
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
      if (isBlocked(dx, dy, level.obstacles)) {
        push(
          "error",
          "DOCK_BLOCKED",
          `Dock (${dx}, ${dy}) on station "${st.id}" is inside an obstacle.`,
        );
        continue;
      }
      for (const [, spawn] of spawns) {
        const path = findPath(spawn, dockPos, level.bounds, level.obstacles);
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
