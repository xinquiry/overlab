import type { LevelDefinition } from "../../engine/types.ts";

// Start alongside the researcher, then reveal the bench and its east-wall
// telemetry. Reserve the lower left for the launch card throughout the move.
export function openingShot(level: LevelDefinition) {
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
