import type { LevelDefinition } from "../engine/types.ts";
export const counterHeight = 0.97;
export function roomSize(level: LevelDefinition) {
  const room = level.lab?.roomSize;
  return { width: room?.width ?? 15.2, depth: room?.depth ?? 10.6, height: room?.height ?? 4.1 };
}

export function benchAt(level: LevelDefinition, x: number, z: number) {
  const benches = level.lab?.benches;
  if (!benches) return;
  for (const bench of benches) {
    const a = bench.angle ?? 0,
      dx = x - bench.x,
      dz = z - bench.z;
    const c = Math.cos(a),
      s = Math.sin(a);
    if (Math.abs(dx * c - dz * s) <= bench.w / 2 && Math.abs(dx * s + dz * c) <= bench.d / 2)
      return bench;
  }
}
