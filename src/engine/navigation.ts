import type { DoorPortalSpec, ObstacleRect, RoomBounds, RoomZoneSpec, Vec2 } from "./types.ts";

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function isPointInObstacle(x: number, y: number, rect: ObstacleRect): boolean {
  return x > rect.minX && x < rect.maxX && y > rect.minY && y < rect.maxY;
}

export function isBlocked(x: number, y: number, obstacles: readonly ObstacleRect[]): boolean {
  for (const rect of obstacles) {
    if (isPointInObstacle(x, y, rect)) return true;
  }
  return false;
}

export function boundedPosition(
  x: number,
  y: number,
  bounds: RoomBounds,
  obstacles: readonly ObstacleRect[],
): Vec2 {
  let nx = clamp(x, bounds.minX, bounds.maxX);
  let ny = clamp(y, bounds.minY, bounds.maxY);
  for (const rect of obstacles) {
    if (isPointInObstacle(nx, ny, rect)) {
      const distLeft = nx - rect.minX;
      const distRight = rect.maxX - nx;
      const distTop = ny - rect.minY;
      const distBottom = rect.maxY - ny;
      const best = Math.min(distLeft, distRight, distTop, distBottom);
      if (best === distLeft) nx = rect.minX;
      else if (best === distRight) nx = rect.maxX;
      else if (best === distTop) ny = rect.minY;
      else ny = rect.maxY;
    }
  }
  return { x: clamp(nx, bounds.minX, bounds.maxX), y: clamp(ny, bounds.minY, bounds.maxY) };
}

function segmentClearsObstacle(a: Vec2, b: Vec2, rect: ObstacleRect): boolean {
  let lo = 0;
  let hi = 1;
  const axes: [number, number, number, number][] = [
    [a.x, b.x - a.x, rect.minX, rect.maxX],
    [a.y, b.y - a.y, rect.minY, rect.maxY],
  ];
  for (const [p, v, min, max] of axes) {
    if (Math.abs(v) < 1e-8) {
      if (p <= min || p >= max) return true;
      continue;
    }
    const t1 = (min - p) / v;
    const t2 = (max - p) / v;
    lo = Math.max(lo, Math.min(t1, t2));
    hi = Math.min(hi, Math.max(t1, t2));
  }
  return hi - lo < 1e-5;
}

export function hasLineOfSight(a: Vec2, b: Vec2, obstacles: readonly ObstacleRect[]): boolean {
  for (const rect of obstacles) {
    if (!segmentClearsObstacle(a, b, rect)) return false;
  }
  return true;
}

/**
 * Shortest obstacle-avoiding path in floor coordinates using a visibility graph
 * around all rectangular obstacles.
 */
export function findPath(
  from: Vec2,
  to: Vec2,
  bounds: RoomBounds,
  obstacles: readonly ObstacleRect[],
): Vec2[] {
  const safeFrom = boundedPosition(from.x, from.y, bounds, obstacles);
  const safeTo = boundedPosition(to.x, to.y, bounds, obstacles);

  if (hasLineOfSight(safeFrom, safeTo, obstacles)) {
    return [safeTo];
  }

  const margin = 0.04;
  const points: Vec2[] = [safeFrom, safeTo];
  for (const rect of obstacles) {
    const corners: Vec2[] = [
      { x: rect.minX - margin, y: rect.minY - margin },
      { x: rect.maxX + margin, y: rect.minY - margin },
      { x: rect.minX - margin, y: rect.maxY + margin },
      { x: rect.maxX + margin, y: rect.maxY + margin },
    ];
    for (const c of corners) {
      if (
        c.x >= bounds.minX &&
        c.x <= bounds.maxX &&
        c.y >= bounds.minY &&
        c.y <= bounds.maxY &&
        !isBlocked(c.x, c.y, obstacles)
      ) {
        points.push(c);
      }
    }
  }

  const best = points.map(() => Number.POSITIVE_INFINITY);
  const prev = Array.from({ length: points.length }, () => -1);
  const used = new Set<number>();
  best[0] = 0;

  for (let i = 0; i < points.length; i++) {
    let k = -1;
    for (let j = 0; j < points.length; j++) {
      if (!used.has(j) && (k < 0 || (best[j] ?? Infinity) < (best[k] ?? Infinity))) {
        k = j;
      }
    }
    if (k < 0 || !Number.isFinite(best[k])) break;
    if (k === 1) break;
    used.add(k);

    const pk = points[k];
    const bestK = best[k];
    if (!pk || bestK === undefined) continue;

    for (let j = 0; j < points.length; j++) {
      if (used.has(j)) continue;
      const pj = points[j];
      if (!pj) continue;
      const len = bestK + distance(pk, pj);
      if (len < (best[j] ?? Infinity) && hasLineOfSight(pk, pj, obstacles)) {
        best[j] = len;
        prev[j] = k;
      }
    }
  }

  if (!Number.isFinite(best[1])) {
    return [];
  }

  const path: Vec2[] = [];
  for (let cur = 1; cur > 0; cur = prev[cur] ?? -1) {
    const pt = points[cur];
    if (pt) path.unshift(pt);
    if (path.length > points.length) break;
  }
  return path;
}

export function floorToStage(pos: Vec2): Vec2 {
  const perspective = 1 / (1 - pos.y * 0.0151);
  return {
    x: 800 + pos.x * 100 * perspective,
    y: 510 + pos.y * 81.92 * perspective,
  };
}

export function stageToFloor(stageX: number, stageY: number): Vec2 {
  const y = (stageY - 510) / (81.92 + 0.0151 * (stageY - 510));
  const x = ((stageX - 800) * (1 - 0.0151 * y)) / 100;
  return { x, y };
}

export function faceFromVector(dx: number, dy: number): number {
  return (Math.round((Math.atan2(dx, dy) * 4) / Math.PI) + 8) % 8;
}

export function isPortalWalkable(portal: DoorPortalSpec): boolean {
  return portal.walkable ?? portal.kind !== "pass-through";
}

export function findRoomAt(
  rooms: readonly RoomZoneSpec[] | undefined,
  x: number,
  y: number,
): RoomZoneSpec | undefined {
  if (!rooms || rooms.length === 0) return undefined;
  for (const room of rooms) {
    if (x >= room.minX && x <= room.maxX && y >= room.minZ && y <= room.maxZ) {
      return room;
    }
  }
  return undefined;
}

export function computeRoomsBounds(rooms: readonly RoomZoneSpec[]): RoomBounds {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const r of rooms) {
    if (r.minX < minX) minX = r.minX;
    if (r.maxX > maxX) maxX = r.maxX;
    if (r.minZ < minY) minY = r.minZ;
    if (r.maxZ > maxY) maxY = r.maxZ;
  }
  return { minX, maxX, minY, maxY };
}

const PORTAL_BRIDGE_HALF_DEPTH = 0.45;

function isPointInRawUnion(
  rooms: readonly RoomZoneSpec[],
  portals: readonly DoorPortalSpec[] | undefined,
  px: number,
  py: number,
): boolean {
  for (const r of rooms) {
    if (px >= r.minX && px <= r.maxX && py >= r.minZ && py <= r.maxZ) {
      return true;
    }
  }
  if (portals) {
    for (const p of portals) {
      if (!isPortalWalkable(p)) continue;
      if (p.orientation === "z") {
        if (Math.abs(px - p.x) <= PORTAL_BRIDGE_HALF_DEPTH && Math.abs(py - p.z) <= p.width / 2) {
          return true;
        }
      } else if (
        Math.abs(py - p.z) <= PORTAL_BRIDGE_HALF_DEPTH &&
        Math.abs(px - p.x) <= p.width / 2
      ) {
        return true;
      }
    }
  }
  return false;
}

export function isPointInRoomUnion(
  rooms: readonly RoomZoneSpec[] | undefined,
  portals: readonly DoorPortalSpec[] | undefined,
  x: number,
  y: number,
  pad = 0,
): boolean {
  if (!rooms || rooms.length === 0) return true;
  if (!isPointInRawUnion(rooms, portals, x, y)) return false;
  if (pad <= 0) return true;
  const diag = pad * Math.SQRT1_2;
  const samples: readonly [number, number][] = [
    [x + pad, y],
    [x - pad, y],
    [x, y + pad],
    [x, y - pad],
    [x + diag, y + diag],
    [x + diag, y - diag],
    [x - diag, y + diag],
    [x - diag, y - diag],
  ];
  for (const [sx, sy] of samples) {
    if (!isPointInRawUnion(rooms, portals, sx, sy)) return false;
  }
  return true;
}

function dedupeSorted(values: number[]): number[] {
  values.sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of values) {
    if (out.length === 0 || Math.abs(v - out[out.length - 1]!) > 1e-4) {
      out.push(v);
    }
  }
  return out;
}

/**
 * Computes exterior void rectangles inside the outer bounding box of `rooms`
 * (regions not covered by any room or walkable portal bridge), optionally padded.
 */
export function computeRoomVoidObstacles(
  rooms: readonly RoomZoneSpec[] | undefined,
  portals: readonly DoorPortalSpec[] | undefined,
  pad = 0,
): ObstacleRect[] {
  if (!rooms || rooms.length === 0) return [];
  const env = computeRoomsBounds(rooms);
  const rawXs: number[] = [env.minX, env.maxX];
  const rawZs: number[] = [env.minY, env.maxY];
  for (const r of rooms) {
    rawXs.push(r.minX, r.maxX);
    rawZs.push(r.minZ, r.maxZ);
  }
  if (portals) {
    for (const p of portals) {
      if (!isPortalWalkable(p)) continue;
      if (p.orientation === "z") {
        rawXs.push(
          clamp(p.x - PORTAL_BRIDGE_HALF_DEPTH, env.minX, env.maxX),
          clamp(p.x + PORTAL_BRIDGE_HALF_DEPTH, env.minX, env.maxX),
        );
        rawZs.push(
          clamp(p.z - p.width / 2, env.minY, env.maxY),
          clamp(p.z + p.width / 2, env.minY, env.maxY),
        );
      } else {
        rawXs.push(
          clamp(p.x - p.width / 2, env.minX, env.maxX),
          clamp(p.x + p.width / 2, env.minX, env.maxX),
        );
        rawZs.push(
          clamp(p.z - PORTAL_BRIDGE_HALF_DEPTH, env.minY, env.maxY),
          clamp(p.z + PORTAL_BRIDGE_HALF_DEPTH, env.minY, env.maxY),
        );
      }
    }
  }
  const xs = dedupeSorted(rawXs);
  const zs = dedupeSorted(rawZs);
  const voids: ObstacleRect[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i]!;
    const x1 = xs[i + 1]!;
    if (x1 - x0 < 1e-3) continue;
    const mx = (x0 + x1) / 2;
    for (let j = 0; j < zs.length - 1; j++) {
      const z0 = zs[j]!;
      const z1 = zs[j + 1]!;
      if (z1 - z0 < 1e-3) continue;
      const mz = (z0 + z1) / 2;
      if (!isPointInRawUnion(rooms, portals, mx, mz)) {
        voids.push({
          id: `room-void-${i}-${j}`,
          minX: x0 - pad,
          maxX: x1 + pad,
          minY: z0 - pad,
          maxY: z1 + pad,
        });
      }
    }
  }
  return voids;
}
