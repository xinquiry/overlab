import type { OverworldNode, Vec2 } from "./types.ts";

export const RUNWAY = {
  offset: -24,
  length: 222,
  width: 21,
  elevation: 9.4,
  gearHeight: 2.06,
  approach: -265,
  touchdown: -68,
  parking: 0,
  departure: 215,
};

export function runwayHeading(node: OverworldNode): number {
  return (
    ((node.runwayHeading > 180 ? node.runwayHeading - 360 : node.runwayHeading) * Math.PI) / 180
  );
}

export function runwayNumber(node: OverworldNode, reverse = false) {
  const n = (Math.round(node.runwayHeading / 10) + (reverse ? 18 : 0)) % 36 || 36;
  return String(n).padStart(2, "0");
}

// Signed metres along the centreline, positive in the landing direction.
export function runwayPoint(node: OverworldNode, along: number): Vec2 {
  const a = runwayHeading(node);
  return {
    x: node.x + Math.cos(a) * RUNWAY.offset + Math.sin(a) * along,
    y: node.y + Math.sin(a) * RUNWAY.offset - Math.cos(a) * along,
  };
}
