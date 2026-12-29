export type PlayerId = "p1" | "p2";
export type ControlMode = "solo" | "solo-dual" | "coop-local";
export type StationKind =
  | "source"
  | "processor"
  | "deliver"
  | "bin"
  | "tray"
  | "extinguisher"
  | "breaker"
  | "safety_control"
  | "sand_bucket";
export type HazardKind = "explosion" | "fire" | "spill" | "foam";
export type ItemMatter = "liquid" | "powder" | "solid" | "cryo";
export type SpillMatter = "liquid" | "powder" | "shards" | "frost";
export type MessageTone = "" | "good" | "warn" | "danger";
export type IncidentKind =
  | "shatter"
  | "hazard"
  | "fire"
  | "spray"
  | "sabotage"
  | "overload"
  | "contamination"
  | "magnetic";
export type RoomArchitecturePreset = "atrium" | "split-kiln" | "cleanroom-suite" | "radial-hub";
export type RoomRole =
  | "prep"
  | "synthesis"
  | "kiln"
  | "cryo"
  | "cleanroom"
  | "pcr"
  | "corridor"
  | "nmr-shield"
  | "airlock";
export type RoomLightingPreset =
  | "daylight"
  | "warm-industrial"
  | "sterile-cool"
  | "darkroom"
  | "night-hub";
export type PortalKind = "sliding-glass" | "fire-door" | "airlock" | "pass-through" | "mag-shield";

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

export interface BenchSpec {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  bays: number;
  angle?: number;
}

export interface RoomZoneSpec {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height?: number;
  role: RoomRole;
  lighting?: RoomLightingPreset;
  floorColor?: string;
  wallColor?: string;
  ambientHazard?: "magnetic" | "sterile-only" | "fume-zone";
  hasNorthWindow?: boolean;
}

export interface DoorPortalSpec {
  id: string;
  x: number;
  z: number;
  orientation: "x" | "z";
  width: number;
  kind: PortalKind;
  fromRoom: string;
  toRoom: string;
  walkable?: boolean;
}

export interface PartitionSpec {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  kind: "glass" | "refractory" | "low-wall" | "cleanroom" | "shielded" | "drywall";
  height?: number;
  passThroughZ?: number;
}

export interface ExperimentTaskSpec {
  id: string;
  product: string;
  title: string;
  subtitle: string;
}

export interface ExperimentTaskState {
  id: string;
  orderId: number;
  product: string;
  title: string;
  subtitle: string;
  completed: boolean;
  completedAt: number | null;
}

export interface IncidentEntry {
  id: number;
  time: number;
  title: string;
  detail: string;
  severity: number;
  /** @deprecated Kept as 0 during Phase 2 UI cleanup */
  cost: number;
  kind: IncidentKind;
  stationId?: string;
}

export interface DecantState {
  stationId: string;
  item: string;
  color: string;
  elapsed: number;
  duration: number;
}

export interface DroppedItemState {
  id: number;
  item: string;
  x: number;
  y: number;
  /** Vertical elevation in meters (0 = floor, ~0.97 = benchtop) */
  z: number;
  yaw: number;
  onBench: boolean;
  color: string;
  isExtinguisher: boolean;
}

export interface PlacementTarget {
  /** Simulation X / World X */
  x: number;
  /** Simulation Y / World Z */
  y: number;
  /** Elevation / World Y (0 = floor, ~0.97 = benchtop) */
  z: number;
  onBench: boolean;
  yaw?: number;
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
  /** Physical state of the item (drives floor mess visuals, pour streams, and slip physics) */
  matter?: ItemMatter;
  /** Optional contextual hint when brought to deliver or another station */
  altDeliverHint?: string;
  /** True for toxic/biohazardous reagents that cause chemical poisoning if mishandled */
  toxic?: boolean;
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
  mode?: "synthesis" | "analysis";
  requiresSafetyStation?: string;
  requiresBalance?: boolean;
  resultSummary?: string;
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
  /** Alert severity points (defaults: explosion=65, fire=45, foam=25, spill=15) */
  severity?: number;
  /** Fire classification (metal fires resist CO2 and require fire_sand) */
  fireKind?: "chemical" | "metal";
  /** Physical state of any floor residue left by this hazard (defaults to "liquid") */
  spillMatter?: SpillMatter;
  /** @deprecated Legacy RMB field kept only for temporary content compatibility */
  damageCost?: number;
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
  /** @deprecated Legacy RMB field kept only for temporary content compatibility */
  assetValue?: number;
  /** Initial finite bottle/dose stock for source stations (defaults to 6) */
  initialStock?: number;
  /** Initial enabled state for safety_control stations (defaults to false) */
  initialSafetyEnabled?: boolean;
  /** Display label for safety_control toggles (e.g. "通风橱排风") */
  safetyLabel?: string;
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
  /** Reference benchmark duration in seconds (sandbox sessions do not force-fail on timeout) */
  duration: number;
  goals: [number, number, number];
  /** 3D architectural layout and station coordinates */
  lab?: {
    layout: "scifi";
    bayPreset?: BayPresetId;
    architecture?: RoomArchitecturePreset;
    roomSize?: { width: number; depth: number; height?: number };
    rooms?: RoomZoneSpec[];
    portals?: DoorPortalSpec[];
    benches?: BenchSpec[];
    partitions?: PartitionSpec[];
    positions: Record<string, [number, number]>;
  };
  theme: LevelVisualTheme;
  bounds: RoomBounds;
  obstacles: ObstacleRect[];
  spawns: Record<PlayerId, Vec2>;
  stations: LevelStationSpec[];
  products: string[];
  /** Curated 5-experiment sandbox checklist for this lab bay */
  experiments: ExperimentTaskSpec[];
  initialOrders: { product: string; life: number }[];
  finale: {
    seconds: number;
    bonus: number;
    products: string[];
  };
  hazardsEnabled: boolean;
  /** If true, inserting incompatible reagents into a processor triggers a scientific hazard */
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
  /** Bay 04: Power-overload surge resettable at a breaker station for overclock */
  powerSurge?: {
    firstDelaySeconds: number;
    intervalSeconds: number;
    slowdownFactor: number;
    overclockSeconds: number;
    overclockMultiplier: number;
    resetBonus: number;
  };
  /** Domain rule: carrying blocked items into forbidden rooms triggers a one-shot contamination alert */
  reverseContamination?: {
    blockedItems: string[];
    forbiddenRooms: string[];
    title: string;
    detail: string;
    severity?: number;
  };
  /** Domain rule: carrying ferromagnetic metal items into an NMR shield room yanks them to the magnet */
  magneticHazard?: {
    roomId: string;
    metalItems: string[];
    targetStationId: string;
    title: string;
    detail: string;
    severity?: number;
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
  nearestDroppedId: number | null;
  holdingHeatStation: string | null;
  /** Remaining seconds of slip-and-fall tumble + get-up recovery */
  slipTimer: number;
  /** Cooldown before this player can slip again */
  slipCooldown: number;
  /** Accumulated unsafe sprint time on wet spill */
  spillSlipRisk: number;
  slipVx: number;
  slipVy: number;
  slipReason: "" | "spill" | "ice";
  /** Optional continuous aim unit vector (used in first-person for pixel-accurate drop/throw/spray/dash) */
  aimX?: number;
  aimY?: number;
  /** Active source-bottle decanting pour into receiving flask */
  decanting: DecantState | null;
  /** Current researcher health points (0..maxHp) */
  hp: number;
  /** Maximum researcher health points */
  maxHp: number;
  /** Remaining burning status-effect duration in seconds */
  burnTimer: number;
  /** Remaining toxic exposure status-effect duration in seconds */
  toxicTimer: number;
  /** Accumulator for discrete burn/toxic DoT damage ticks */
  dotAccum: number;
  /** Continuous duration holding a toxic reagent (triggers fume warning & DoT if held too long) */
  toxicHoldSeconds: number;
  /** Delay before safe passive health regeneration begins */
  safeRegenDelay: number;
  /** Brief hit-flash timer for UI feedback */
  damageFlash: number;
  /** Last damage source type for visual vignette feedback */
  lastDamageKind: "" | "burn" | "toxic";
  /** Vertical feet elevation in metres (0 = floor, ~0.97 = benchtop) */
  z: number;
  /** Vertical velocity in m/s for jumping and falling */
  vz: number;
  /** Remaining vault/climb animation timer in seconds */
  climbing: number;
  /** Active smooth climb trajectory (prevents instant 1-frame teleporting onto benches) */
  climbFrom?: { x: number; y: number; z: number } | null;
  climbTo?: { x: number; y: number; z: number } | null;
  climbDuration?: number;
  /** Remaining emergency medical treatment duration in seconds after reaching 0 HP */
  recoveringTimer: number;
  /** Total duration of current treatment cycle for UI progress calculation */
  recoveringDuration: number;
  /** Cause of current emergency treatment */
  recoveringReason: "" | "burn" | "toxic";
  /** ID of the RoomZoneSpec currently containing the player (or "" if none) */
  currentRoomId: string;
  /** Tracks the last forbidden room that triggered a reverse-contamination alert until exited */
  lastContaminationRoomId: string;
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
  fireKind?: "chemical" | "metal";
  burnTimer: number;
  /** Ongoing fire tick accumulator for passive burn damage escalation */
  fireBurnAccum: number;
  /** Persistent charred/damaged visual state after explosions, fires, or sabotage */
  charred: boolean;
  /** Count of destructive events suffered by this station */
  damageCount: number;
  /** Remaining finite reagent stock for source/tool stations (0 when depleted or non-stock) */
  stock: number;
  /** Maximum reagent capacity for source/tool stations (0 for non-stock) */
  maxStock: number;
  /** Whether a safety_control station is currently enabled */
  safetyEnabled: boolean;
  /** Whether a processor with requiresBalance is awaiting empty-handed counterbalance */
  needsBalance: boolean;
}

export interface FloorSpill {
  stationId: string;
  id: number;
  x: number;
  y: number;
  radius: number;
  color: string;
  remaining: number;
  /** Physical residue type on the floor (defaults to "liquid") */
  matter?: SpillMatter;
  /** Whether standing in this residue causes toxic exposure */
  toxic?: boolean;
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
  /** Dedicated tool-use action (e.g., spray CO2 extinguisher without conflicting with returning it) */
  useToolPressed?: boolean;
  dashPressed: boolean;
  throwPressed?: boolean;
  dropPressed?: boolean;
  /** Jump or climb onto adjacent bench/island */
  jumpPressed?: boolean;
  /** Optional horizontal camera forward vector (x, y) in first-person mode */
  lookX?: number;
  lookY?: number;
  /** Optional precision 3D placement target aimed by crosshair or cursor */
  dropTarget?: PlacementTarget;
  /** Optional aimed benchtop/surface target for bench-sliding throws */
  throwTarget?: PlacementTarget;
  /** Optional specific dropped item ID targeted by crosshair or cursor for pickup */
  pickupDroppedId?: number | null;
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
  | "overclock"
  | "alarm"
  | "slip"
  | "clatter"
  | "decant"
  | "door_glass_open"
  | "door_glass_close"
  | "door_fire_open"
  | "door_fire_close"
  | "door_airlock_open"
  | "door_airlock_close"
  | "door_mag_open"
  | "door_mag_close"
  | "safety_on"
  | "safety_off"
  | "sand_scoop"
  | "sand_douse"
  | "balance_lock"
  | "analysis_report"
  | "mag_pull";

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
      damageCost?: number;
    }
  | { type: "hazardCleared"; stationId: string }
  | { type: "spillCleared"; x: number; y: number; playerId: PlayerId }
  | { type: "starEarned"; stars: number }
  | { type: "roundEnd"; score: number; stars: number; damageCost: number; alertLevel: number }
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
    }
  | {
      type: "experimentCompleted";
      taskId: string;
      product: string;
      completedCount: number;
      totalCount: number;
    }
  | {
      type: "researchComplete";
      elapsed: number;
      score: number;
      damageCost: number;
    }
  | {
      type: "analysisSignedOff";
      stationId: string;
      product: string;
      summary: string;
    }
  | {
      type: "damageAdded";
      cost: number;
      totalCost: number;
      severity?: number;
      totalAlertPoints?: number;
      alertLevel: 0 | 1 | 2 | 3 | 4 | 5;
      label: string;
      kind: IncidentKind;
      x: number;
      y: number;
    }
  | {
      type: "alertLevelChanged";
      level: 0 | 1 | 2 | 3 | 4 | 5;
      totalCost: number;
      totalAlertPoints?: number;
    }
  | {
      type: "lockdownTriggered";
      damageCost: number;
      alertPoints?: number;
    }
  | {
      type: "extinguisherSpray";
      playerId: PlayerId;
      x: number;
      y: number;
      targetX: number;
      targetY: number;
    }
  | {
      type: "glassShatter";
      x: number;
      y: number;
      color: string;
      isLiquid: boolean;
      matter?: SpillMatter;
      cost: number;
    }
  | {
      type: "sourceDecant";
      playerId: PlayerId;
      stationId: string;
      item: string;
      color: string;
      duration: number;
    }
  | {
      type: "playerSlipped";
      playerId: PlayerId;
      x: number;
      y: number;
      vx: number;
      vy: number;
      reason: "spill" | "ice";
      droppedItem?: string;
    }
  | {
      type: "itemDropped";
      id: number;
      playerId: PlayerId;
      item: string;
      x: number;
      y: number;
      z: number;
      vx: number;
      vy: number;
      vz: number;
      thrown: boolean;
      isExtinguisher: boolean;
      color: string;
    }
  | {
      type: "itemPickedUp";
      id: number;
      playerId: PlayerId;
      item: string;
      x: number;
      y: number;
    }
  | {
      type: "blastImpulse";
      x: number;
      y: number;
      z: number;
      radius: number;
      strength: number;
    }
  | {
      type: "sourceRestocked";
      stationId: string;
      stock: number;
      maxStock: number;
    }
  | {
      type: "playerDamaged";
      playerId: PlayerId;
      amount: number;
      hp: number;
      maxHp: number;
      kind: "burn" | "toxic";
      reason: string;
      x: number;
      y: number;
    }
  | {
      type: "playerHealed";
      playerId: PlayerId;
      amount: number;
      hp: number;
      maxHp: number;
      reason: string;
    }
  | {
      type: "playerDowned";
      playerId: PlayerId;
      kind: "burn" | "toxic";
      x: number;
      y: number;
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
  incidentSeq: number;
  droppedSeq: number;
  focusOrderId: number | null;
  /** Curated 5-experiment sandbox checklist */
  experiments: ExperimentTaskState[];
  researchCompleted: boolean;
  /** Alert-only safety & incident telemetry */
  alertPoints: number;
  /** @deprecated Kept as 0 during Phase 2 UI cleanup */
  damageCost: number;
  alertLevel: 0 | 1 | 2 | 3 | 4 | 5;
  integrity: number;
  shatteredCount: number;
  sprayedCount: number;
  slipCount: number;
  injuryCount: number;
  firesActive: number;
  lockdownTriggered: boolean;
  incidents: IncidentEntry[];
  /** Walkable door portal open fraction (0 = closed, 1 = open) */
  doorOpen: Record<string, number>;
  /** Hysteresis latch tracking whether each walkable portal is currently commanded open */
  doorDesiredOpen: Record<string, boolean>;
  /** Physical items dropped or placed freely anywhere in the laboratory */
  droppedItems: DroppedItemState[];
  /** Active order projections synchronized with incomplete checklist experiments */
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
