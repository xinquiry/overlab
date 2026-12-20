import type { ObstacleRect, RoomBounds, Vec2 } from "./types.ts";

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
