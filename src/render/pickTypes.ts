export interface WorldPoint3D {
  /** Simulation X / World X (east-west, metres) */
  x: number;
  /** Simulation Y / World Z (north-south, metres) */
  y: number;
  /** Elevation / World Y (metres: 0 = floor, ~0.97 = benchtop) */
  z: number;
}

export type PickResult3D =
  | { kind: "station"; stationId: string; point: WorldPoint3D }
  | { kind: "dropped"; droppedId: number; point: WorldPoint3D }
  | { kind: "prop"; propId: string; manualId: string; label: string; point: WorldPoint3D }
  | { kind: "surface"; x: number; y: number; z: number; onBench: boolean }
  | { kind: "floor"; x: number; y: number }
  | null;

export interface PlacementPreview3D {
  /** Simulation X / World X (metres) */
  x: number;
  /** Simulation Y / World Z (metres) */
  y: number;
  /** Elevation / World Y (metres) */
  z: number;
  /** Yaw orientation in radians */
  yaw: number;
  /** Whether the placement point is valid and within player reach */
  valid: boolean;
  /** Whether the target surface is a benchtop */
  onBench: boolean;
}
