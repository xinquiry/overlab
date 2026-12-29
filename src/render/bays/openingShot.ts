import type { LevelDefinition } from "../../engine/types.ts";

import { roomSize } from "../labRoom.ts";

// Start alongside the researcher, then reveal the bench and its east-wall
// telemetry. Reserve the lower left for the launch card throughout the move.
export function openingShot(level: LevelDefinition, aspect = 1.6) {
  const spawn = level.spawns.p1;
  const shot = {
    x: spawn.x - 0.48,
    y: 1.13,
    z: spawn.y - 0.93,
    yaw: -0.44,
    pitch: 0.21,
    distance: 6,
    endX: spawn.x + 0.63,
    endY: 1.18,
    endZ: 0.55,
    endYaw: -0.54,
    endPitch: 0.36,
    endDistance: 10.8,
  };
  if (level.lab?.rooms?.length) {
    const { x, z } = roomSize(level);
    const endYaw = -0.15,
      endPitch = 0.63,
      endY = 1.25;
    // Project the corners into the final camera basis, including the gentle
    // idle pan. Near corners need more clearance than the centre of the slab.
    let endDistance = 0;
    const tangent = Math.tan((19 * Math.PI) / 180) * 0.955;
    for (const yaw of [endYaw - 0.04, endYaw + 0.04]) {
      for (const room of level.lab.rooms) {
        for (const cx of [room.minX, room.maxX])
          for (const cz of [room.minZ, room.maxZ]) {
            const side = (cx - x) * Math.cos(yaw) - (cz - z) * Math.sin(yaw);
            const depth = (cx - x) * Math.sin(yaw) + (cz - z) * Math.cos(yaw);
            for (const y of [-0.22, room.height ?? 4]) {
              const vertical = (y - endY) * Math.cos(endPitch) - depth * Math.sin(endPitch);
              const near = (y - endY) * Math.sin(endPitch) + depth * Math.cos(endPitch);
              endDistance = Math.max(
                endDistance,
                near + Math.max(Math.abs(side) / aspect, Math.abs(vertical)) / tangent,
              );
            }
          }
      }
    }
    return {
      ...shot,
      yaw: -0.16,
      pitch: 0.36,
      distance: 6.8,
      endX: x,
      endZ: z,
      endY,
      endYaw,
      endPitch,
      endDistance,
    };
  }
  switch (level.lab?.architecture) {
    case "split-kiln":
      return { ...shot, yaw: -0.62, endYaw: -0.59 };
    case "cleanroom-suite":
      return { ...shot, yaw: -0.34, endYaw: -0.49, endDistance: 10.55 };
    case "radial-hub":
      return {
        ...shot,
        yaw: -0.52,
        distance: 7.3,
        endYaw: -0.61,
        endPitch: 0.395,
        endDistance: 11.9,
      };
    default:
      return {
        ...shot,
        x: spawn.x - 1.26,
        yaw: 0.24,
        distance: 5.4,
        endX: spawn.x - 0.99,
        endYaw: -0.44,
        endPitch: 0.32,
        endDistance: 9.35,
      };
  }
}
