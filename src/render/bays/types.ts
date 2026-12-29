import type * as T from "three";
import type {
  BayPresetId,
  DisciplineDefinition,
  LevelDefinition,
  LevelStationSpec,
  StationState,
  WorldState,
} from "../../engine/types.ts";
import type { LabModels } from "../labModels.ts";
import type { RealisticVfxSystem } from "../realisticVfx.ts";

/** Local-space joint. Angular values are radians, linear values use GLB units. */
export interface JointRig {
  node: T.Object3D;
  restPos: T.Vector3;
  restQuat: T.Quaternion;
  axis: T.Vector3;
  type: "revolute" | "continuous" | "prismatic";
  current: number;
}

/** Optional overrides of the level palette and daylight rig. Floor, counter
 * tints multiply the baked textures. Window tint colors the courtyard sky. */
export interface BayRoomTheme {
  sunColor?: string;
  sunIntensity?: number;
  fillColor?: string;
  fillIntensity?: number;
  hemiColor?: string;
  groundColor?: string;
  hemiIntensity?: number;
  bounceColor?: string;
  bounceIntensity?: number;
  skyColor?: string;
  fogColor?: string;
  windowTint?: string;
  wallColor?: string;
  floorTint?: string;
  counterTint?: string;
  cabinetColor?: string;
  trimColor?: string;
  guideColor?: string;
}

/** Created once per room. Keep mutable animation state inside mount/build
 * closures, never on a shared plugin. Coordinates are metres, time is seconds. */
export interface BayRenderContext {
  readonly scene: T.Scene;
  /** Attach props against the south wall here so they follow camera cutaways. */
  readonly southWall: T.Group;
  readonly ceiling: T.Group;
  readonly models: LabModels;
  readonly vfx: RealisticVfxSystem;
  readonly level: LevelDefinition;
  readonly discipline: DisciplineDefinition;
  /** File relative to public/models. Null height preserves the exported transform.
   * Clones share geometry and materials. Clone a finish before animating it. */
  loadGlbInto(
    this: void,
    parent: T.Group,
    file: string,
    targetHeight: number | null,
    rotY?: number,
    onLoaded?: (root: T.Group) => void,
    yOffset?: number,
    contactShadow?: boolean,
  ): void;
  captureJoint(
    this: void,
    root: T.Object3D,
    name: string,
    axis: [number, number, number],
    type: JointRig["type"],
  ): JointRig | undefined;
  setJointValue(
    this: void,
    rig: JointRig | undefined,
    value: number,
    dt?: number,
    smooth?: number,
  ): void;
  createSpillTray(
    this: void,
    parent: T.Group,
    width: number,
    depth: number,
    accentHex: string,
  ): void;
  registerModelPickBox(this: void, stationId: string, ...parts: T.Object3D[]): T.Box3;
  addPropPickBox(
    this: void,
    propId: string,
    manualId: string,
    label: string,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
  ): void;
  registerUpdate(this: void, fn: (world: WorldState, dt: number, t: number) => void): void;
  /** Live, renderer-owned values. Read without mutating, including the world anchor. */
  getStationImpulse(
    this: void,
    stationId: string,
  ): { insert: number; assist: number; quench: number };
  getStationAnchor(this: void, stationId: string): T.Vector3 | undefined;
  /** May become available after the station GLB loads. Sample its world position each tick. */
  getStationInlet(this: void, stationId: string): T.Object3D | undefined;
  registerHandTarget(this: void, stationId: string, node: T.Object3D): void;
  registerInlet(this: void, stationId: string, node: T.Object3D): void;
  /** Register resources that can be detached from the scene before teardown. */
  registerDisposableGeo(this: void, geo: T.BufferGeometry): void;
  registerDisposableMat(this: void, mat: T.Material): void;
  /** Charge in [0, 1], including partial pours and the showcase preview. */
  computeCharge(
    this: void,
    world: WorldState,
    station: StationState,
    spec: LevelStationSpec,
  ): number;
  tintMixtureFluid(
    this: void,
    fluid: ReturnType<LabModels["fluid"]>,
    station: StationState,
    preview: boolean,
    product: string,
  ): void;
  buildAuxiliaryPanels(
    this: void,
    base: T.Group,
    spec: LevelStationSpec,
    stationPos: [number, number],
    style?: "dial" | "keys",
  ): void;
}

export interface BayRenderPlugin {
  readonly id: BayPresetId;
  readonly roomTheme: BayRoomTheme;
  mountWall(
    run: T.Group,
    m: LabModels,
    side: number,
  ): ((world: WorldState, t: number) => void) | undefined;
  mountRoomProps(ctx: BayRenderContext): void;
  /** Bench bases include tray, pick box and LED. Floor equipment registers its
   * own model bounds and uses the supplied LED finish on the instrument.
   * Anchor and pos are adjusted world coordinates. Return false for fallback.
   * When handled, call updateCommon once per tick even while a model loads. */
  buildProcessorStation(
    ctx: BayRenderContext,
    spec: LevelStationSpec,
    base: T.Group,
    anchor: T.Vector3,
    pos: [number, number],
    updateCommon: (st: StationState, dt: number, t: number) => void,
    statusLed: T.MeshStandardMaterial,
  ): boolean;
  /** Called after the shared conveyor and delivery arm are mounted. */
  mountExtraChoreography?(ctx: BayRenderContext): void;
}
