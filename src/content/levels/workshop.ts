import type { LevelDefinition, LevelStationSpec, StationKind } from "../../engine/types.ts";

type Point = [number, number];
type Placement = { position: Point; docks: Point[]; face?: number };
const sites = {
  upperLeft: { position: [-0.89, -3.52], docks: [[-1.12, -2.25]], face: 4 },
  northwest: { position: [-3.57, -3.52], docks: [[-3.4, -2.25]], face: 4 },
  north: { position: [0, -3.52], docks: [[0, -2.25]], face: 4 },
  northeast: { position: [3.57, -3.52], docks: [[3.4, -2.25]], face: 4 },
  west: { position: [-5.29, -0.29], docks: [[-3.75, -0.15]], face: 6 },
  east: { position: [5.29, -0.29], docks: [[3.75, -0.15]], face: 2 },
  southwest: { position: [-3.87, 3.49], docks: [[-3.6, 2.25]], face: 0 },
  south: { position: [0, 3.49], docks: [[0, 2.27]], face: 0 },
  southeast: { position: [3.83, 3.49], docks: [[3.6, 2.25]], face: 0 },
  railStart: {
    position: [-1.98, -0.085],
    docks: [
      [-2, 0.8],
      [-2, -0.96],
      [-3.04, 0],
    ],
  },
  railEnd: {
    position: [1.98, -0.085],
    docks: [
      [2, 0.8],
      [2, -0.96],
      [3.04, 0],
    ],
  },
  left: {
    position: [-1.98, -0.085],
    docks: [
      [-2, 0.8],
      [-2, -0.96],
      [-0.99, 0],
    ],
  },
  right: {
    position: [1.98, -0.085],
    docks: [
      [2, 0.8],
      [2, -0.96],
      [0.99, 0],
    ],
  },
  middle: {
    position: [0, -0.085],
    docks: [
      [-1.05, 0],
      [1.05, 0],
    ],
  },
} satisfies Record<string, Placement>;

type Fixture = [keyof typeof sites, StationKind, string, string, string?];
type Mission = Pick<
  LevelDefinition,
  | "id"
  | "code"
  | "title"
  | "subtitle"
  | "disciplineId"
  | "requiredStars"
  | "goals"
  | "products"
  | "obstacles"
> & {
  fixtures: Fixture[];
  accent: string;
};

export function workshop({ fixtures, accent, ...mission }: Mission): LevelDefinition {
  const positions: Record<string, Point> = {};
  const stations = fixtures.map(([slot, kind, id, label, tint]): LevelStationSpec => {
    const { position, docks, face }: Placement = sites[slot];
    positions[id] = position;
    const [x, z] = position;
    const cx = Math.round(800 + x * (z < -2 ? 98 : z > 2 ? 108 : 103));
    const cy = z < -2 ? 183 : z > 2 ? 765 : Math.round(421 + z * 83);
    const h = kind === "processor" ? 216 : 164;
    return {
      id,
      kind,
      label,
      face,
      docks,
      providesItem: kind === "source" ? id : undefined,
      stationType: kind === "processor" ? id : undefined,
      hitbox: [cx, cy - h / 2, kind === "deliver" ? 220 : 166, h],
      anchor: [cx, cy - 14],
      tint: tint ?? (kind === "bin" ? "#d64b58" : kind === "deliver" ? "#1dab7d" : accent),
      sign:
        kind === "deliver"
          ? "check"
          : kind === "bin"
            ? "trash"
            : kind === "tray"
              ? "tray"
              : undefined,
    };
  });
  return {
    ...mission,
    stations,
    lab: { layout: "workshop", positions },
    bounds: { minX: -3.8, maxX: 3.8, minY: -2.4, maxY: 2.35 },
    spawns: { p1: { x: -3.2, y: 1.4 }, p2: { x: 3.2, y: 1.4 } },
    duration: 180,
    initialOrders: mission.products.map((product, i) => ({ product, life: 55 + 16 * i })),
    finale: { seconds: 60, bonus: 180, products: mission.products },
    hazardsEnabled: false,
    wrongInputTriggersHazard: false,
    burnoutSeconds: 0,
    theme: {
      kind: "procedural",
      skyColor: "#182f42",
      floorPrimary: "#c9dbda",
      floorSecondary: "#bed1cf",
      benchColor: "#365166",
      wallColor: "#527889",
      accentColor: accent,
    },
  };
}

export const twinBenches = [
  { id: "left-island", minX: -2.86, maxX: -1.1, minY: -0.85, maxY: 0.68 },
  { id: "right-island", minX: 1.1, maxX: 2.86, minY: -0.85, maxY: 0.68 },
];
