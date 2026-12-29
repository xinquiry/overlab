import type {
  LevelDefinition,
  RoomZoneSpec,
  PartitionSpec,
  DoorPortalSpec,
} from "../engine/types.ts";
export const counterHeight = 0.97;
export function roomUnionBounds(level: LevelDefinition) {
  const rooms = level.lab?.rooms;
  if (rooms?.length)
    return {
      minX: Math.min(...rooms.map((r) => r.minX)),
      maxX: Math.max(...rooms.map((r) => r.maxX)),
      minZ: Math.min(...rooms.map((r) => r.minZ)),
      maxZ: Math.max(...rooms.map((r) => r.maxZ)),
      height: Math.max(...rooms.map((r) => r.height ?? 4)),
    };
  const { width = 15.2, depth = 10.6, height = 4.1 } = level.lab?.roomSize ?? {};
  return { minX: -width / 2, maxX: width / 2, minZ: -depth / 2, maxZ: depth / 2, height };
}

export function roomSize(level: LevelDefinition) {
  const { minX, maxX, minZ, maxZ, height } = roomUnionBounds(level);
  return {
    width: maxX - minX,
    depth: maxZ - minZ,
    height,
    x: (minX + maxX) / 2,
    z: (minZ + maxZ) / 2,
  };
}

export function roomAt(level: LevelDefinition, x: number, z: number) {
  return level.lab?.rooms?.find((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
}

export function ceilingAt(level: LevelDefinition, x: number, z: number) {
  return level.lab?.rooms?.length ? (roomAt(level, x, z)?.height ?? 4) : roomSize(level).height;
}

export function dockYaw(
  level: LevelDefinition,
  id: string,
  x: number,
  z: number,
  fallback: number,
) {
  const dock = level.stations.find((s) => s.id === id)?.docks[0];
  return level.lab?.rooms?.length && dock
    ? (Math.round(Math.atan2(dock[0] - x, dock[1] - z) / (Math.PI / 2)) * Math.PI) / 2
    : fallback;
}

type Span = { start: number; end: number };
function subtract(spans: Span[], lo: number, hi: number) {
  return spans
    .flatMap(({ start, end }) => [
      { start, end: Math.min(end, lo) },
      { start: Math.max(start, hi), end },
    ])
    .filter((s) => s.end - s.start > 0.001);
}

// Width runs along the portal's named axis, matching navigation.
export function portalCuts(
  portals: DoorPortalSpec[],
  alongZ: boolean,
  line: number,
  thickness: number,
  span: Span,
) {
  let spans = [span];
  for (const p of portals) {
    if (
      (p.orientation === "z") !== alongZ ||
      Math.abs((alongZ ? p.x : p.z) - line) > thickness / 2 + 0.001
    )
      continue;
    const center = alongZ ? p.z : p.x;
    spans = subtract(spans, center - p.width / 2, center + p.width / 2);
  }
  return spans;
}

// Split each edge at every partial overlap. The positive side owns the shared
// wall, including the step between unequal roofs. Authored partitions take
// precedence over infill, even when an entire edge has no explicit partition.
export function suiteWalls(level: LevelDefinition) {
  const rooms = level.lab?.rooms ?? [];
  const exterior: {
    room: RoomZoneSpec;
    x: number;
    z: number;
    nx: number;
    nz: number;
    length: number;
  }[] = [];
  const partitions: PartitionSpec[] = [...(level.lab?.partitions ?? [])];
  for (const room of rooms)
    for (const alongZ of [true, false])
      for (const sign of [-1, 1]) {
        const edge = (r: RoomZoneSpec, s: number) =>
          alongZ ? (s < 0 ? r.minX : r.maxX) : s < 0 ? r.minZ : r.maxZ;
        const span = (r: RoomZoneSpec) =>
          alongZ ? { start: r.minZ, end: r.maxZ } : { start: r.minX, end: r.maxX };
        const line = edge(room, sign);
        let exposed = [span(room)];
        for (const other of rooms) {
          if (other === room || Math.abs(edge(other, -sign) - line) > 0.001) continue;
          const lo = Math.max(span(room).start, span(other).start),
            hi = Math.min(span(room).end, span(other).end);
          if (hi - lo <= 0.001) continue;
          exposed = subtract(exposed, lo, hi);
          if (sign < 0) continue;
          let gaps = [{ start: lo, end: hi }];
          for (const p of level.lab?.partitions ?? []) {
            const across = alongZ ? p.w : p.d;
            if (Math.abs((alongZ ? p.x : p.z) - line) > across / 2 + 0.001 || p.d > p.w !== alongZ)
              continue;
            const center = alongZ ? p.z : p.x,
              half = (alongZ ? p.d : p.w) / 2;
            gaps = subtract(gaps, center - half, center + half);
          }
          const roles = [room.role, other.role];
          const kind = roles.includes("kiln")
            ? "refractory"
            : roles.includes("nmr-shield")
              ? "shielded"
              : roles.includes("cleanroom")
                ? "cleanroom"
                : "glass";
          for (const { start, end } of gaps) {
            const mid = (start + end) / 2;
            partitions.push({
              id: room.id + "-" + other.id + "-" + start,
              kind,
              x: alongZ ? line : mid,
              z: alongZ ? mid : line,
              w: alongZ ? 0.16 : end - start,
              d: alongZ ? end - start : 0.16,
              height: Math.max(room.height ?? 4, other.height ?? 4),
            });
          }
        }
        for (const { start, end } of exposed) {
          const mid = (start + end) / 2;
          exterior.push({
            room,
            x: alongZ ? line : mid,
            z: alongZ ? mid : line,
            nx: alongZ ? sign : 0,
            nz: alongZ ? 0 : sign,
            length: end - start,
          });
        }
      }
  return { exterior, partitions };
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

// Reserve the same bay for the slab cutout, eyewash and prop placement.
export function labSink(level: LevelDefinition) {
  const suite = level.lab?.rooms?.length;
  const sites: Record<string, [string, number]> = {
    "organic-01": ["prep-south", -5.22],
    "inorganic-02": ["glove-south", -3.83],
    "bio-03": ["bio-prep-south", -3.85],
    "robot-04": ["rob-prep-south", -4.03],
  };
  const [id, x] = suite
    ? (sites[level.id] ?? [])
    : (["south-wall", (level.lab?.positions.deliver?.[0] ?? 0) < 0 ? 2.05 : -1.85] as const);
  const bench = level.lab?.benches?.find((b) => b.id === id);
  if (!bench || x === undefined) return;
  return { id, x, z: bench.z - bench.d / 2 + 0.46 };
}
