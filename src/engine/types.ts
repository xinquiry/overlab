export type PlayerId = "p1" | "p2";
export type ControlMode = "solo" | "solo-dual" | "coop-local";
export type StationKind =
  | "source"
  | "processor"
  | "deliver"
  | "bin"
  | "tray"
  | "extinguisher"
  | "breaker";
export type HazardKind = "explosion" | "fire" | "spill" | "foam";
export type MessageTone = "" | "good" | "warn" | "danger";

export interface Vec2 {
  x: number;
  y: number;
}

export interface ObstacleRect {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface FloorZoneRect {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface RoomBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export type SkillConfig =
  | {
      kind: "window";
      verb: string;
      hint: string;
      low: number;
      high: number;
      cycleSeconds: number;
    }
  | {
      kind: "mash";
      verb: string;
      hint: string;
      taps: number;
    }
  | {
      kind: "hold";
      verb: string;
      hint: string;
      low: number;
      high: number;
      chargeSeconds: number;
    };

export interface ItemDefinition {
  id: string;
  name: string;
  icon: string;
  pourColor?: string;
  /** Optional contextual hint when brought to deliver or another station while no matching order is active */
  altDeliverHint?: string;
}

export interface RecipeDefinition {
  id: string;
  output: string;
  stationType: string;
  inputs: string[];
  ordered?: boolean;
  duration: number;
  value: number;
  color: string;
  chain: string[];
  how: string;
  why: string;
  extraOrderLife?: number;
  volatile?: boolean;
}

export type HazardTrigger =
  | {
      kind: "wrong_input";
      stationType?: string;
      item?: string;
      withExistingInput?: string;
    }
  | {
      kind: "overheat";
      stationType: string;
    }
  | {
      kind: "burnout";
      stationType: string;
    };

export interface HazardReactionDefinition {
  id: string;
  name: string;
  description: string;
  scienceNote: string;
  trigger: HazardTrigger;
  effect: HazardKind;
  stunSeconds: number;
  knockbackRadius: number;
  startsFire: boolean;
  createsSpill?: boolean;
  scorePenalty: number;
}

export interface DisciplineDefinition {
  id: string;
  name: string;
  tagline: string;
  accentColor: string;
  safetySummary?: string;
  items: Record<string, ItemDefinition>;
  stationSkills: Record<string, SkillConfig>;
  recipes: Record<string, RecipeDefinition>;
  hazards: HazardReactionDefinition[];
}

export interface LevelStationSpec {
  id: string;
  kind: StationKind;
  label: string;
  stationType?: string;
  providesItem?: string;
  /** Screen-space [centerX, topY, width, height] in 1600x1000 reference coordinates */
  hitbox: [number, number, number, number];
  /** Screen-space [x, y] visual anchor */
  anchor: [number, number];
  /** Floor-space interaction dock points */
  docks: [number, number][];
  /** Default facing index (0..7) when interacting; omit to face station center */
  face?: number;
  sign?: string;
  tint?: string;
}

export interface LevelVisualTheme {
  kind: "procedural";
  skyColor: string;
  floorPrimary: string;
  floorSecondary: string;
  wallColor: string;
  benchColor: string;
  accentColor: string;
}

export type BayPresetId = "organic" | "inorganic" | "bio" | "robot";

export interface LevelDefinition {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  showcaseDescription?: string;
  showcaseTags?: string;
  disciplineId: string;
  requiredStars: number;
  duration: number;
  goals: [number, number, number];
  /** 3D floor plan and the x/z coordinates of its instruments. */
  lab?: {
    layout: "scifi";
    bayPreset?: BayPresetId;
    positions: Record<string, [number, number]>;
  };
  theme: LevelVisualTheme;
  bounds: RoomBounds;
  obstacles: ObstacleRect[];
  spawns: Record<PlayerId, Vec2>;
  stations: LevelStationSpec[];
  products: string[];
  initialOrders: { product: string; life: number }[];
  finale: {
    seconds: number;
    bonus: number;
    products: string[];
  };
  hazardsEnabled: boolean;
  /** If true, inserting incompatible reagents into an active/empty processor triggers a hazard */
  wrongInputTriggersHazard: boolean;
  /** Seconds a volatile ready machine can sit on heat before catching fire (0 = disabled) */
  burnoutSeconds: number;
  /** Bay 02: Cryogenic frost floor zones with low-friction ice-drift skating physics */
  iceZones?: FloorZoneRect[];
  /** Bay 02: Delivering a glowing hot intermediate to its quenching station before it cools */
  hotQuenchBonus?: {
    hotItem: string;
    targetStationType: string;
    windowSeconds: number;
    bonusScore: number;
    speedMultiplier: number;
  };
  /** Bay 03: Cleanroom air-shower gates granting a sterile speed boost on entry */
  airShowers?: FloorZoneRect[];
  /** Bay 03: Bonus score for delivering living bio-samples while cold-chain fresh */
  freshnessBonus?: {
    items: string[];
    windowSeconds: number;
    bonusScore: number;
  };
  /** Bay 04: Central collaborative robot arm auto-transfer from a staging hub pad */
  robotHub?: {
    trayStationId: string;
    transferSeconds: number;
    bonusScore: number;
  };
  /** Bay 04: Periodic power-overload surge resettable at a breaker station for overclock */
  powerSurge?: {
    firstDelaySeconds: number;
    intervalSeconds: number;
    slowdownFactor: number;
    overclockSeconds: number;
    overclockMultiplier: number;
    resetBonus: number;
  };
}

export interface CharacterDefinition {
  id: string;
  name: string;
  roleTitle: string;
  bio: string;
  accentColor: string;
}

export interface PlayerState {
  id: PlayerId;
  characterId: string;
  x: number;
  y: number;
  face: number;
  walk: number;
  dash: number;
  dashCd: number;
  bump: number;
  reach: number;
  showHandAt: number;
  stun: number;
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  onIce: boolean;
  hasteUntil: number;
  lastAirShowerId: string;
  handFreshUntil: number;
  hand: string;
  route: Vec2[];
  destination: string;
  nearestStation: string;
  holdingHeatStation: string | null;
}

export interface StationState {
  id: string;
  kind: StationKind;
  stationType?: string;
  input: string[];
  activeRecipeId: string | null;
  out: string;
  duration: number;
  left: number;
  ready: boolean;
  taps: number;
  heat: number;
  flashUntil: number;
  stash: string;
  onFire: boolean;
  burnTimer: number;
}

export interface FloorSpill {
  stationId: string;
  id: number;
  x: number;
  y: number;
  radius: number;
  color: string;
  remaining: number;
}

export interface OrderState {
  id: number;
  product: string;
  life: number;
  left: number;
}

export interface GuidanceState {
  targetStationId: string;
  text: string;
  iconKey: string;
}

export interface ThrownItemState {
  id: number;
  playerId: PlayerId;
  item: string;
  from: Vec2;
  to: Vec2;
  targetStationId?: string;
  elapsed: number;
  duration: number;
  color: string;
}

export interface PlayerInputFrame {
  moveX: number;
  moveY: number;
  interactPressed: boolean;
  interactHeld: boolean;
  interactReleased: boolean;
  dashPressed: boolean;
  throwPressed?: boolean;
}

export type SoundEffectId =
  | "pour"
  | "boost"
  | "bell"
  | "stir"
  | "stir2"
  | "tap"
  | "pop"
  | "put"
  | "ding"
  | "ok"
  | "bad"
  | "dash"
  | "tick"
  | "end"
  | "begin"
  | "explosion"
  | "fire"
  | "extinguish"
  | "switch"
  | "throw"
  | "shatter"
  | "laser"
  | "servo"
  | "foam"
  | "airshower"
  | "quench"
  | "overload"
  | "overclock";

export type SimEvent =
  | { type: "sound"; sfx: SoundEffectId }
  | { type: "burst"; x: number; y: number; color: string; count: number }
  | { type: "floatText"; x: number; y: number; text: string; color?: string }
  | {
      type: "transfer";
      playerId: PlayerId;
      item: string;
      stationId: string;
      picking: boolean;
      pouring: boolean;
      duration: number;
    }
  | { type: "message"; text: string; tone: MessageTone; duration: number }
  | { type: "confetti" }
  | { type: "shake"; intensity: number; duration: number }
  | { type: "finaleStart" }
  | {
      type: "hazardTriggered";
      hazardId: string;
      stationId: string;
      kind: HazardKind;
      color?: string;
    }
  | { type: "hazardCleared"; stationId: string }
  | { type: "spillCleared"; x: number; y: number; playerId: PlayerId }
  | { type: "starEarned"; stars: number }
  | { type: "roundEnd"; score: number; stars: number }
  | { type: "foamEruption"; x: number; y: number; color: string }
  | { type: "robotDeliver"; item: string }
  | { type: "throwLanded"; x: number; y: number; hit: boolean; color: string }
  | {
      type: "stationAssist";
      playerId: PlayerId;
      stationId: string;
      kind: SkillConfig["kind"];
      color?: string;
    }
  | { type: "airShower"; playerId: PlayerId; x: number; y: number }
  | { type: "thermalQuench"; stationId: string; bonus: number }
  | { type: "powerOverload"; active: boolean }
  | { type: "powerReset"; playerId: PlayerId; stationId: string; bonus: number }
  | {
      type: "robotHubTransfer";
      item: string;
      fromStationId: string;
      toStationId: string;
      duration: number;
    };

export interface RobotTransferState {
  item: string;
  fromStationId: string;
  toStationId: string;
  elapsed: number;
  duration: number;
}

export interface WorldState {
  levelId: string;
  disciplineId: string;
  controlMode: ControlMode;
  activePlayerId: PlayerId;
  mode: "ready" | "running" | "ended";
  elapsed: number;
  remaining: number;
  duration: number;
  score: number;
  streak: number;
  bestStreak: number;
  completed: number;
  missed: number;
  boosts: number;
  throwsLanded: number;
  throwSeq: number;
  thrownItems: ThrownItemState[];
  robotDeliverUntil: number;
  powerOverload: boolean;
  powerSurgeIn: number;
  overclockUntil: number;
  robotTransfer: RobotTransferState | null;
  hazardsTriggered: number;
  hazardsCleared: number;
  discoveredAccidents: string[];
  orderSeq: number;
  spillSeq: number;
  focusOrderId: number | null;
  orders: OrderState[];
  players: PlayerState[];
  stations: Record<string, StationState>;
  spills: FloorSpill[];
  finale: {
    active: boolean;
    seconds: number;
    bonus: number;
    products: string[];
    delivered: string[];
  };
  message: {
    text: string;
    tone: MessageTone;
    until: number;
  };
  guidance: GuidanceState;
}
