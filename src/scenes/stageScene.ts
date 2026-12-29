import type { SoundEngine } from "../audio/soundEngine.ts";
import { CHARACTERS, getCharacter } from "../content/characters/index.ts";
import { DISCIPLINES } from "../content/disciplines/index.ts";
import { LEVELS } from "../content/levels/index.ts";
import { isBlocked } from "../engine/navigation.ts";
import {
  assistStation,
  beginHoldSkill,
  canAssistStation,
  commandGoToStation,
  commandThrowToStation,
  commandWalkToFloor,
  computeSkillValue,
  createWorld,
  dropHeldItem,
  EXTINGUISHER_ITEM_ID,
  finishSession,
  interactAtStation,
  isInsideRoomUnion,
  isInSkillZone,
  pickupDroppedItemById,
  pickupNearbyDroppedItem,
  releaseHoldSkill,
  restockSourceStation,
  rinseAtSink,
  SAND_ITEM_ID,
  startWorld,
  stepWorld,
  switchActivePlayer,
  throwHeldItem,
  toggleFocusOrder,
} from "../engine/simulation.ts";
import type {
  ControlMode,
  DisciplineDefinition,
  IncidentKind,
  LevelDefinition,
  LevelStationSpec,
  PlayerId,
  SimEvent,
  SkillConfig,
  StationState,
  Vec2,
  WorldState,
} from "../engine/types.ts";
import type { InputManager } from "../input/inputManager.ts";
import {
  StageRenderer,
  type PickResult3D,
  type PlacementPreview3D,
} from "../render/stageRenderer.ts";
import {
  exportSaveCode,
  importSaveCode,
  recordLevelResult,
  type SaveDataV1,
} from "../storage/save.ts";
import { renderEndReportHtml } from "../ui/endReport.ts";
import { InstrumentManualController } from "../ui/manualCard.ts";
import {
  alertStarsHtml,
  cameraIcon,
  chevronIcon,
  escapeHtml,
  eyeIcon,
  eyeOffIcon,
  formatAlertSeverity,
  formatTime,
  itemImg,
  svgIcon,
} from "../ui/markup.ts";
import {
  routeLockedFirstPersonClick,
  routeOrbitClick,
  routeShowcaseClick,
  routeUnlockedFirstPersonClick,
  type InteractionMode,
} from "./interactionRouter.ts";

type PlayCameraMode = "first-person" | "orbit";

interface SpotDom {
  spec: LevelStationSpec;
  el: HTMLElement;
  label: HTMLButtonElement;
  restockBtn: HTMLButtonElement;
  infoBtn: HTMLButtonElement;
  lastFlag: string;
  lastX: number;
  lastY: number;
  lastHidden: boolean;
}

interface IncidentToastItem {
  el: HTMLElement;
  timer: number;
}

export interface StageSceneHooks {
  autoStart?: boolean;
  onLoadProgress?: (progress: number, statusText: string) => void;
  onSaveUpdated: (next: SaveDataV1) => void;
  onSelectLevel: (levelId: string, autoStart?: boolean) => void;
  onLevelComplete: (result: {
    levelId: string;
    score: number;
    stars: number;
    bestStreak: number;
    accidents: string[];
    alertLevel: number;
    researchCompleted: boolean;
  }) => void;
}

export class StageScene {
  private readonly root: HTMLElement;
  private readonly level: LevelDefinition;
  private readonly discipline: DisciplineDefinition;
  private readonly sound: SoundEngine;
  private readonly input: InputManager;
  private readonly renderer: StageRenderer;
  private readonly hooks: StageSceneHooks;
  private readonly listenerController = new AbortController();
  private save: SaveDataV1;

  private world: WorldState;
  private modal: "" | "help" | "pause" | "end" | "progress" = "";
  private spots = new Map<string, SpotDom>();
  private droppedSpotEl: HTMLButtonElement | null = null;
  private droppedSpotLabelEl: HTMLElement | null = null;
  private lastDroppedKey = "";
  private lastDroppedX = Number.NaN;
  private lastDroppedY = Number.NaN;
  private lastDroppedHidden = true;
  private pointerHoldId: number | null = null;
  private pointerHoldPlayerId: PlayerId | null = null;
  private fpMouseHoldPlayerId: PlayerId | null = null;
  private wasPointerLocked = false;
  private lastPointerUnlockAt = 0;
  private selectedBayLive = true;
  private initialConfigureDone = false;
  private baySwitchDisabled = false;
  private syncShowcaseUi?: () => void;
  private resetShowcaseBay?: () => void;

  // Sandbox HUD state
  private checklistCollapsed = true;
  private lastChecklistSignature = "";
  private hudHidden = false;
  private pendingScreenshot = false;
  private photoPillTimer: number | null = null;
  private photoToastTimer: number | null = null;
  private lastAlertLevel = -1;
  private lastIncidentCount = -1;
  private lastRoomId = "__init__";
  private lastIntegrity = -1;
  private lastHpInt = -1;
  private lastHpStatus = "";
  private damageFlashTimer: number | null = null;
  private damageFlashRafId: number | null = null;
  private slipFlashTimer: number | null = null;
  private slipFlashRafId: number | null = null;
  private hpFlashTimer: number | null = null;
  private hpFlashRafId: number | null = null;
  private toasts: IncidentToastItem[] = [];

  // Instrument manual, interaction mode & precision placement/pickup state
  private readonly manualCard: InstrumentManualController;
  private interactionMode: InteractionMode = "play";
  private pendingUseTool = false;
  private manualDragStart: { x: number; y: number } | null = null;
  private pendingSinkRinsePos: { x: number; y: number } | null = null;
  private placementYawOffset = 0;
  private lastActiveHand = "";
  private lastPointerX = 0;
  private lastPointerY = 0;
  private hasPointerPos = false;
  private lastAimPick: PickResult3D = null;
  private lastPlacementPreview: PlacementPreview3D | null = null;
  private pendingPickupDroppedId: number | null = null;

  private readonly interactionsEl: HTMLElement;
  private readonly alertVignetteEl: HTMLElement;
  private readonly slipFlashEl: HTMLElement | null;
  private readonly damageFlashEl: HTMLElement | null;
  private readonly fpReticleEl: HTMLElement | null;
  private readonly fpCaptionEl: HTMLElement | null;
  private readonly inspectToggleBtn: HTMLButtonElement | null;
  private readonly inspectBannerEl: HTMLElement | null;
  private readonly inspectExitBtn: HTMLButtonElement | null;
  private readonly checklistEl: HTMLElement;
  private readonly roomPillEl: HTMLElement | null;
  private readonly alertBoxEl: HTMLElement;
  private readonly alertLabelEl: HTMLElement;
  private readonly alertIncidentsEl: HTMLElement;
  private readonly alertStarsEl: HTMLElement;
  private readonly integrityBoxEl: HTMLElement;
  private readonly integrityLabelEl: HTMLElement;
  private readonly integrityValueEl: HTMLElement;
  private readonly integrityFillEl: HTMLElement;
  private readonly hpBoxEl: HTMLElement | null;
  private readonly hpValueEl: HTMLElement | null;
  private readonly hpFillEl: HTMLElement | null;
  private readonly hpStatusEl: HTMLElement | null;
  private readonly finishSessionBtn: HTMLButtonElement;
  private readonly resetLabBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly soundBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly camToggleBtn: HTMLButtonElement;
  private readonly captureShotBtn: HTMLButtonElement | null;
  private readonly hudToggleBtn: HTMLButtonElement | null;
  private readonly helpBtn: HTMLButtonElement;
  private readonly photoHudEl: HTMLElement | null;
  private readonly photoPillEl: HTMLElement | null;
  private readonly photoCaptureBtn: HTMLButtonElement | null;
  private readonly photoExitBtn: HTMLButtonElement | null;
  private readonly photoToastEl: HTMLElement | null;
  private readonly tipEl: HTMLElement;
  private readonly bayStatusEl: HTMLElement;
  private readonly recoveryOverlayEl: HTMLElement | null;
  private recoveryTitleEl: HTMLElement | null = null;
  private recoveryTimerEl: HTMLElement | null = null;
  private recoveryPctEl: HTMLElement | null = null;
  private recoveryFillEl: HTMLElement | null = null;
  private recoveryHpEl: HTMLElement | null = null;
  private recoveryVisible = false;
  private lastRecoveryReason = "";
  private readonly incidentFeedEl: HTMLElement;
  private readonly milestoneBannerEl: HTMLElement;
  private readonly shadeEl: HTMLElement;
  private readonly panelEl: HTMLElement;
  private readonly showcaseEl: HTMLElement;

  constructor(
    root: HTMLElement,
    level: LevelDefinition,
    discipline: DisciplineDefinition,
    save: SaveDataV1,
    sound: SoundEngine,
    input: InputManager,
    hooks: StageSceneHooks,
  ) {
    this.root = root;
    this.level = level;
    this.discipline = discipline;
    this.save = save;
    this.sound = sound;
    this.input = input;
    this.hooks = hooks;
    this.renderer = new StageRenderer(root);

    this.interactionsEl = root.querySelector("#interactions")!;
    this.alertVignetteEl = root.querySelector("#alert-vignette")!;
    this.slipFlashEl = root.querySelector("#slip-flash");
    this.damageFlashEl = root.querySelector("#damage-flash");
    this.fpReticleEl = root.querySelector("#fp-reticle");
    this.fpCaptionEl = root.querySelector("#fp-caption");
    this.inspectToggleBtn = root.querySelector("#inspect-toggle");
    this.inspectBannerEl = root.querySelector("#inspect-banner");
    this.inspectExitBtn = root.querySelector("#inspect-exit");
    this.manualCard = new InstrumentManualController(root.querySelector("#instrument-manual"), {
      onGoToStation: (stationId) => {
        if (this.world.mode !== "running") return;
        const events: SimEvent[] = [];
        commandGoToStation(
          this.world,
          this.level,
          this.discipline,
          this.world.activePlayerId,
          stationId,
          events,
        );
        this.handleEvents(events);
      },
      onRestockSource: (stationId) => {
        if (this.world.mode !== "running") return;
        const activePlayer = this.world.players.find((p) => p.id === this.world.activePlayerId);
        if (activePlayer && activePlayer.recoveringTimer > 0) return;
        const events: SimEvent[] = [];
        if (restockSourceStation(this.world, this.level, this.discipline, stationId, events)) {
          this.handleEvents(events);
          this.openStationManual(stationId, false);
        }
      },
      onRinseSink: (anchor) => {
        this.performSinkRinse(anchor);
      },
      onPlayPop: () => {
        this.sound.play("pop");
      },
    });
    this.checklistEl = root.querySelector("#checklist")!;
    this.roomPillEl = root.querySelector("#room-pill");
    this.alertBoxEl = root.querySelector("#alert-box")!;
    this.alertLabelEl = root.querySelector("#alert-label")!;
    this.alertIncidentsEl = root.querySelector("#alert-incidents")!;
    this.alertStarsEl = root.querySelector("#alert-stars")!;
    this.integrityBoxEl = root.querySelector("#integrity-box")!;
    this.integrityLabelEl = root.querySelector("#integrity-label")!;
    this.integrityValueEl = root.querySelector("#integrity-value")!;
    this.integrityFillEl = root.querySelector("#integrity-fill")!;
    this.hpBoxEl = root.querySelector("#hp-box");
    this.hpValueEl = root.querySelector("#hp-value");
    this.hpFillEl = root.querySelector("#hp-fill");
    this.hpStatusEl = root.querySelector("#hp-status");
    this.finishSessionBtn = root.querySelector("#finish-session")!;
    this.resetLabBtn = root.querySelector("#reset-lab")!;
    this.pauseBtn = root.querySelector("#pause")!;
    this.soundBtn = root.querySelector("#sound")!;
    this.backBtn = root.querySelector("#back-showcase")!;
    this.camToggleBtn = root.querySelector("#cam-toggle")!;
    this.captureShotBtn = root.querySelector("#capture-shot");
    this.hudToggleBtn = root.querySelector("#hud-toggle");
    this.helpBtn = root.querySelector("#help")!;
    this.photoHudEl = root.querySelector("#photo-hud");
    this.photoPillEl = root.querySelector("#photo-pill");
    this.photoCaptureBtn = root.querySelector("#photo-capture");
    this.photoExitBtn = root.querySelector("#photo-exit");
    this.photoToastEl = root.querySelector("#photo-toast");
    this.tipEl = root.querySelector("#tip")!;
    this.bayStatusEl = root.querySelector("#bay-status")!;
    this.recoveryOverlayEl = root.querySelector("#recovery-overlay");
    this.incidentFeedEl = root.querySelector("#incident-feed")!;
    this.milestoneBannerEl = root.querySelector("#milestone-banner")!;
    this.shadeEl = root.querySelector("#shade")!;
    this.panelEl = root.querySelector("#panel")!;
    this.showcaseEl = root.querySelector("#scifi-showcase")!;

    this.world = createWorld(level, discipline, {
      controlMode: save.controlMode,
      characters: save.characters,
    });

    this.mountStaticUi();
    this.buildStationButtons();
    this.resetRound();

    if (
      hooks.autoStart ||
      (typeof location !== "undefined" &&
        new URLSearchParams(location.search).get("autostart") === "1")
    ) {
      this.beginPlaying();
    }
  }

  whenReady(): Promise<void> {
    return this.renderer.whenReady();
  }

  isShowcaseIdle(): boolean {
    return this.world.mode === "ready" && !this.modal;
  }

  setBaySwitchDisabled(disabled: boolean): void {
    this.baySwitchDisabled = disabled;
    const baysNav = this.showcaseEl.querySelector<HTMLElement>("#sf-bays");
    if (baysNav) {
      for (const btn of Array.from(baysNav.querySelectorAll<HTMLButtonElement>(".sf-bay"))) {
        btn.disabled = disabled;
      }
    }
    const nextBayBtn = this.panelEl.querySelector<HTMLButtonElement>("#next-bay");
    if (nextBayBtn) nextBayBtn.disabled = disabled;
    for (const btn of Array.from(
      this.panelEl.querySelectorAll<HTMLButtonElement>("[data-jump-bay]"),
    )) {
      btn.disabled = disabled;
    }
  }

  private blurActiveElement(): void {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  private exitPointerLock(): void {
    this.wasPointerLocked = false;
    if (typeof document !== "undefined" && document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore browser exitPointerLock errors when not locked
      }
    }
    this.root.classList.remove("pointer-locked");
  }

  private setPlayCameraMode(mode: PlayCameraMode): void {
    if (mode !== "first-person") {
      this.exitPointerLock();
    }
    this.renderer.setCameraMode(mode);
    this.syncCamToggleLabel();
    this.syncFpReticle();
  }

  private cyclePlayCamera(): void {
    const next: PlayCameraMode =
      this.renderer.getViewMode() === "first-person" ? "orbit" : "first-person";
    this.setPlayCameraMode(next);
  }

  private hitsSolidPartition(x: number, y: number): boolean {
    return Boolean(
      this.level.lab?.partitions?.some((part) => {
        if (part.passThroughZ !== undefined) return false;
        const pad = 0.1;
        return Math.abs(x - part.x) <= part.w / 2 + pad && Math.abs(y - part.z) <= part.d / 2 + pad;
      }),
    );
  }

  private computePlacementPreview(
    player: WorldState["players"][number] | undefined,
    pick: PickResult3D,
  ): PlacementPreview3D | null {
    if (this.world.mode !== "running" || this.modal || !player?.hand) return null;
    if (!pick || pick.kind !== "surface") return null;

    const dist = Math.hypot(pick.x - player.x, pick.y - player.y);
    let inRoom: boolean;
    if (this.level.lab?.rooms && this.level.lab.rooms.length > 0) {
      inRoom = isInsideRoomUnion(this.level, pick.x, pick.y, 0.05);
    } else {
      const halfW = this.level.lab?.roomSize
        ? this.level.lab.roomSize.width / 2 - 0.25
        : this.level.bounds.maxX + 1.6;
      const halfD = this.level.lab?.roomSize
        ? this.level.lab.roomSize.depth / 2 - 0.25
        : this.level.bounds.maxY + 1.6;
      inRoom =
        pick.x >= Math.min(this.level.bounds.minX - 0.8, -halfW) &&
        pick.x <= Math.max(this.level.bounds.maxX + 0.8, halfW) &&
        pick.y >= Math.min(this.level.bounds.minY - 0.8, -halfD) &&
        pick.y <= Math.max(this.level.bounds.maxY + 0.8, halfD);
    }
    const surfaceValid =
      inRoom &&
      !this.hitsSolidPartition(pick.x, pick.y) &&
      (pick.onBench || !isBlocked(pick.x, pick.y, this.level.obstacles));
    const valid = dist <= 2.35 && surfaceValid;

    let baseYaw: number;
    if (this.renderer.getViewMode() === "first-person") {
      const yaw = this.renderer.getCameraYaw();
      baseYaw = Math.atan2(-Math.sin(yaw), -Math.cos(yaw));
    } else {
      baseYaw = Math.atan2(pick.x - player.x, pick.y - player.y);
    }

    return {
      x: pick.x,
      y: pick.y,
      z: pick.z,
      yaw: baseYaw + this.placementYawOffset,
      valid,
      onBench: pick.onBench,
    };
  }

  private isPointerLockedOnCanvas(): boolean {
    const labCanvas = this.root.querySelector<HTMLCanvasElement>("#lab-3d");
    return Boolean(
      labCanvas && typeof document !== "undefined" && document.pointerLockElement === labCanvas,
    );
  }

  private requestCanvasPointerLock(): void {
    const labCanvas = this.root.querySelector<HTMLCanvasElement>("#lab-3d");
    if (!labCanvas) return;
    try {
      void Promise.resolve(labCanvas.requestPointerLock?.()).catch(() => {});
    } catch {
      // Pointer lock unavailable; drag-to-look remains active
    }
  }

  private syncInspectUi(): void {
    const isInspect = this.interactionMode === "inspect" && this.world.mode === "running";
    this.root.classList.toggle("inspect-mode", isInspect);
    if (this.inspectToggleBtn) {
      this.inspectToggleBtn.setAttribute("aria-pressed", String(isInspect));
      this.inspectToggleBtn.classList.toggle("active", isInspect);
    }
    if (this.inspectBannerEl) {
      this.inspectBannerEl.hidden = !(isInspect && !this.modal);
    }
  }

  private setInteractionMode(mode: InteractionMode): void {
    this.interactionMode = mode;
    if (mode === "play") {
      this.manualCard.close();
    } else {
      this.exitPointerLock();
      this.pendingPickupDroppedId = null;
      this.pendingSinkRinsePos = null;
      this.lastPlacementPreview = null;
      this.renderer.setPlacementPreview(null);
    }
    this.syncInspectUi();
    this.syncFpReticle();
  }

  private performSinkRinse(anchor: Vec2 | null): void {
    if (this.world.mode !== "running") return;
    const activePlayer = this.world.players.find((p) => p.id === this.world.activePlayerId);
    if (!activePlayer || activePlayer.recoveringTimer > 0) return;
    const dist = anchor ? Math.hypot(anchor.x - activePlayer.x, anchor.y - activePlayer.y) : 0;
    if (!anchor || dist <= 2.4) {
      const events: SimEvent[] = [];
      if (!rinseAtSink(this.world, activePlayer, events)) {
        this.world.message = {
          text: "生命值已满，当前无灼烧或中毒状态",
          tone: "",
          until: this.world.elapsed + 1.6,
        };
        this.sound.play("tap");
      } else {
        this.handleEvents(events);
      }
      return;
    }
    this.pendingSinkRinsePos = { x: anchor.x, y: anchor.y };
    commandWalkToFloor(this.world, this.level, activePlayer.id, anchor);
    this.sound.play("pop");
  }

  private openStationManual(stationId: string, animate = true): void {
    const spec = this.level.stations.find((s) => s.id === stationId);
    if (!spec) return;
    const st = this.world.stations[stationId];
    const activePlayer =
      this.world.players.find((p) => p.id === this.world.activePlayerId) ?? this.world.players[0];
    const pos = this.level.lab?.positions[stationId];
    this.manualCard.openStation(spec, this.discipline, st, {
      isRunning: this.world.mode === "running",
      playerPos: activePlayer ? { x: activePlayer.x, y: activePlayer.y } : null,
      anchor: pos ? { x: pos[0], y: pos[1] } : null,
      animate,
    });
  }

  private toggleStationManual(stationId: string): void {
    if (this.manualCard.getOpenKey() === `station:${stationId}`) {
      this.sound.play("pop");
      this.manualCard.close();
    } else {
      this.openStationManual(stationId);
    }
  }

  private openPropManual(manualId: string, fallbackLabel?: string, anchor?: Vec2): void {
    const activePlayer =
      this.world.players.find((p) => p.id === this.world.activePlayerId) ?? this.world.players[0];
    this.manualCard.openProp(manualId, {
      fallbackLabel,
      isRunning: this.world.mode === "running",
      playerPos: activePlayer ? { x: activePlayer.x, y: activePlayer.y } : null,
      anchor: anchor ?? null,
      animate: true,
    });
  }

  private togglePropManual(manualId: string, fallbackLabel: string, anchor: Vec2): void {
    if (this.manualCard.getOpenKey() === `prop:${manualId}`) {
      this.sound.play("pop");
      this.manualCard.close();
    } else {
      this.openPropManual(manualId, fallbackLabel, anchor);
    }
  }

  private openHoveredOrNearestManual(toggleIfSame: boolean): boolean {
    const activePlayer =
      this.world.players.find((p) => p.id === this.world.activePlayerId) ?? this.world.players[0];

    const pick =
      this.world.mode === "running" && this.renderer.getViewMode() === "first-person"
        ? this.renderer.pickCenterScreen()
        : this.hasPointerPos
          ? this.renderer.pickAtClientPoint(this.lastPointerX, this.lastPointerY)
          : null;

    if (pick?.kind === "station") {
      if (toggleIfSame) this.toggleStationManual(pick.stationId);
      else this.openStationManual(pick.stationId);
      return true;
    }

    if (pick?.kind === "prop") {
      const anchor = { x: pick.point.x, y: pick.point.y };
      if (toggleIfSame) this.togglePropManual(pick.manualId, pick.label, anchor);
      else this.openPropManual(pick.manualId, pick.label, anchor);
      return true;
    }

    if (this.world.mode === "running" && activePlayer?.nearestStation) {
      if (toggleIfSame) this.toggleStationManual(activePlayer.nearestStation);
      else this.openStationManual(activePlayer.nearestStation);
      return true;
    }

    return false;
  }

  private toggleInspectModeOrTarget(): void {
    if (this.modal) return;

    // Showcase mode: toggle Quick-Spec Card directly for hovered target or first processor
    if (this.world.mode === "ready") {
      if (this.openHoveredOrNearestManual(true)) return;
      if (this.manualCard.isOpen()) {
        this.sound.play("pop");
        this.manualCard.close();
        return;
      }
      const firstProc = this.level.stations.find((s) => s.kind === "processor");
      if (firstProc) this.openStationManual(firstProc.id);
      return;
    }

    if (this.world.mode !== "running") return;

    // Locked First-Person: toggle HUD Quick-Spec Card without breaking pointer lock or stealing clicks
    if (this.renderer.getViewMode() === "first-person" && this.isPointerLockedOnCanvas()) {
      if (this.openHoveredOrNearestManual(true)) return;
      if (this.manualCard.isOpen()) {
        this.sound.play("pop");
        this.manualCard.close();
      } else {
        this.world.message = {
          text: "将准星对准或走近任意仪器/设施，按 I 即可弹出使用说明书",
          tone: "",
          until: this.world.elapsed + 1.8,
        };
        this.sound.play("tap");
      }
      return;
    }

    // Unlocked First-Person & Orbit: toggle dedicated Inspect Mode
    if (this.interactionMode === "inspect") {
      this.setInteractionMode("play");
      this.sound.play("pop");
    } else {
      this.setInteractionMode("inspect");
      if (!this.openHoveredOrNearestManual(false)) {
        this.sound.play("pop");
      }
    }
  }

  private handleRotateOrRestockKey(): void {
    if (this.modal || this.world.mode !== "running") return;
    const activePlayer =
      this.world.players.find((p) => p.id === this.world.activePlayerId) ?? this.world.players[0];
    if (!activePlayer || activePlayer.recoveringTimer > 0) return;

    if (activePlayer.hand) {
      this.placementYawOffset = (this.placementYawOffset + Math.PI / 6) % (Math.PI * 2);
      this.sound.play("tap");
      return;
    }

    // Empty-handed: try to restock aimed, nearby, or currently inspected source station
    const aimedId = this.lastAimPick?.kind === "station" ? this.lastAimPick.stationId : "";
    const candidateIds = [
      aimedId,
      activePlayer.nearestStation,
      this.manualCard.getOpenStationId() ?? "",
    ];
    for (const id of candidateIds) {
      if (!id) continue;
      const st = this.world.stations[id];
      if (st?.kind === "source" && st.stock < st.maxStock) {
        const events: SimEvent[] = [];
        if (restockSourceStation(this.world, this.level, this.discipline, id, events)) {
          this.handleEvents(events);
          if (this.manualCard.getOpenStationId() === id) {
            this.openStationManual(id, false);
          }
          return;
        }
      }
    }
  }

  private handlePickupDroppedById(droppedId: number, point: Vec2): void {
    const activePlayer = this.world.players.find((p) => p.id === this.world.activePlayerId);
    if (!activePlayer || activePlayer.hand) return;
    const events: SimEvent[] = [];
    if (pickupDroppedItemById(this.world, this.discipline, activePlayer, droppedId, events)) {
      this.pendingPickupDroppedId = null;
      this.handleEvents(events);
      return;
    }
    this.pendingPickupDroppedId = droppedId;
    commandWalkToFloor(this.world, this.level, activePlayer.id, point);
    this.sound.play("tap");
  }

  private handleInteractStation(stationId: string, isNear: boolean): void {
    const activePlayer = this.world.players.find((p) => p.id === this.world.activePlayerId);
    if (!activePlayer) return;
    const events: SimEvent[] = [];
    const startedHold = beginHoldSkill(
      this.world,
      this.discipline,
      activePlayer,
      stationId,
      events,
    );
    if (startedHold) {
      this.fpMouseHoldPlayerId = activePlayer.id;
    } else if (isNear) {
      interactAtStation(this.world, this.level, this.discipline, activePlayer, stationId, events);
    } else {
      commandGoToStation(
        this.world,
        this.level,
        this.discipline,
        activePlayer.id,
        stationId,
        events,
      );
    }
    this.handleEvents(events);
  }

  private handleFirstPersonLockedClick(button: number): void {
    const activePlayer = this.world.players.find((p) => p.id === this.world.activePlayerId);
    if (!activePlayer || activePlayer.recoveringTimer > 0) return;
    const centerPick = this.renderer.pickCenterScreen();
    const needsRinse =
      activePlayer.hp < activePlayer.maxHp ||
      activePlayer.burnTimer > 0 ||
      activePlayer.toxicTimer > 0;

    routeLockedFirstPersonClick(
      button,
      centerPick,
      {
        activePlayer,
        stations: this.world.stations,
        isHoldingExtinguisher:
          activePlayer.hand === EXTINGUISHER_ITEM_ID || activePlayer.hand === SAND_ITEM_ID,
        needsRinse,
        isManualOpen: this.manualCard.isOpen(),
      },
      {
        onUseHeldTool: () => {
          this.pendingUseTool = true;
        },
        onRinseSink: (anchor) => {
          this.performSinkRinse(anchor);
        },
        onPickupDroppedById: (droppedId, point) => {
          this.handlePickupDroppedById(droppedId, point);
        },
        onPickupNearbyDropped: () => {
          const events: SimEvent[] = [];
          const ok = pickupNearbyDroppedItem(this.world, this.discipline, activePlayer, events);
          if (ok) this.handleEvents(events);
          return ok;
        },
        onInteractStation: (stationId, isNear) => {
          this.handleInteractStation(stationId, isNear);
        },
        onThrowToStation: (stationId) => {
          const events: SimEvent[] = [];
          commandThrowToStation(
            this.world,
            this.level,
            this.discipline,
            activePlayer.id,
            stationId,
            events,
          );
          this.handleEvents(events);
        },
        onThrowHeld: (throwTarget) => {
          const events: SimEvent[] = [];
          throwHeldItem(
            this.world,
            this.level,
            this.discipline,
            activePlayer,
            events,
            undefined,
            throwTarget,
          );
          this.handleEvents(events);
        },
        onCloseManual: () => {
          this.manualCard.close();
        },
      },
    );
  }

  private mountStaticUi(): void {
    const signal = this.listenerController.signal;
    this.helpBtn.innerHTML = `${svgIcon("book")}手册 <kbd>H</kbd>`;
    this.backBtn.innerHTML = `${svgIcon("redo")}返回展厅`;
    this.pauseBtn.innerHTML = svgIcon("pause");
    if (this.inspectToggleBtn) {
      this.inspectToggleBtn.innerHTML = `🔍 检视 <kbd>I</kbd>`;
      this.inspectToggleBtn.onclick = () => {
        this.blurActiveElement();
        if (this.modal || this.world.mode !== "running") return;
        if (this.interactionMode === "inspect") {
          this.setInteractionMode("play");
          this.sound.play("pop");
        } else {
          this.setInteractionMode("inspect");
          if (!this.openHoveredOrNearestManual(false)) {
            this.sound.play("pop");
          }
        }
      };
    }
    if (this.inspectExitBtn) {
      this.inspectExitBtn.onclick = () => {
        this.blurActiveElement();
        if (this.interactionMode === "inspect") {
          this.setInteractionMode("play");
          this.sound.play("pop");
        }
      };
    }
    if (this.captureShotBtn) {
      this.captureShotBtn.innerHTML = cameraIcon();
      this.captureShotBtn.onclick = () => {
        this.blurActiveElement();
        this.requestCleanScreenshot();
      };
    }
    if (this.hudToggleBtn) {
      this.hudToggleBtn.innerHTML = `${eyeOffIcon()}纯净 <kbd>P</kbd>`;
      this.hudToggleBtn.setAttribute("aria-pressed", "false");
      this.hudToggleBtn.onclick = () => {
        this.blurActiveElement();
        this.toggleHudHidden();
      };
    }
    if (this.photoCaptureBtn) {
      this.photoCaptureBtn.innerHTML = cameraIcon();
      this.photoCaptureBtn.onclick = () => {
        this.blurActiveElement();
        this.requestCleanScreenshot();
      };
    }
    if (this.photoExitBtn) {
      this.photoExitBtn.innerHTML = eyeIcon();
      this.photoExitBtn.onclick = () => {
        this.blurActiveElement();
        this.setHudHidden(false);
        this.sound.play("pop");
      };
    }
    this.integrityLabelEl.textContent = this.level.disciplineId === "bio" ? "洁净" : "完好";
    this.updateSoundButton();

    window.addEventListener(
      "keydown",
      (e) => {
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
        if (this.modal || this.baySwitchDisabled) return;
        const target = e.target;
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
        const loadingEl = document.getElementById("loading");
        const transitionEl = document.getElementById("bay-transition");
        if ((loadingEl && !loadingEl.hidden) || (transitionEl && !transitionEl.hidden)) return;

        if (e.code === "KeyP") {
          e.preventDefault();
          this.toggleHudHidden();
        } else if (e.code === "KeyC" && this.hudHidden) {
          e.preventDefault();
          this.requestCleanScreenshot();
        }
      },
      { signal },
    );

    this.finishSessionBtn.onclick = () => {
      if (this.world.mode !== "running" || this.modal) return;
      const events: SimEvent[] = [];
      finishSession(this.world, this.level, events);
      this.handleEvents(events);
    };

    this.resetLabBtn.onclick = () => {
      if (this.modal) return;
      this.sound.play("pop");
      this.resetRound();
      this.beginPlaying();
    };

    this.pauseBtn.onclick = () => this.showPanel("pause");
    this.helpBtn.onclick = () => this.showPanel("help");
    this.backBtn.onclick = () => this.resetRound();
    this.camToggleBtn.onclick = () => {
      if (this.world.mode !== "running") return;
      this.cyclePlayCamera();
      this.sound.play("pop");
    };
    this.syncCamToggleLabel();
    this.mountShowcase();

    this.soundBtn.onclick = () => {
      const muted = this.sound.toggleMuted();
      this.save = { ...this.save, muted };
      this.hooks.onSaveUpdated(this.save);
      this.updateSoundButton();
      this.syncShowcaseUi?.();
    };
    this.shadeEl.onclick = (e) => {
      if (e.target === this.shadeEl && this.modal !== "end") {
        this.closePanel();
      }
    };

    const labCanvas = this.root.querySelector<HTMLCanvasElement>("#lab-3d");
    if (labCanvas) {
      document.addEventListener(
        "mousemove",
        (e) => {
          if (
            document.pointerLockElement === labCanvas &&
            !this.modal &&
            this.world.mode === "running" &&
            this.renderer.getViewMode() === "first-person"
          ) {
            this.renderer.adjustLookDelta(e.movementX, e.movementY);
          }
        },
        { signal },
      );

      document.addEventListener(
        "pointerlockchange",
        () => {
          const locked = document.pointerLockElement === labCanvas;
          if (locked) {
            if (
              this.modal !== "" ||
              this.world.mode !== "running" ||
              this.renderer.getViewMode() !== "first-person"
            ) {
              this.exitPointerLock();
              return;
            }
            if (this.interactionMode === "inspect") {
              this.setInteractionMode("play");
            }
            this.wasPointerLocked = true;
            this.root.classList.add("pointer-locked");
          } else {
            if (this.wasPointerLocked) {
              this.wasPointerLocked = false;
              this.lastPointerUnlockAt = performance.now();
            }
            this.root.classList.remove("pointer-locked");
            if (this.fpMouseHoldPlayerId) {
              const player = this.world.players.find((p) => p.id === this.fpMouseHoldPlayerId);
              this.fpMouseHoldPlayerId = null;
              if (player) player.holdingHeatStation = null;
            }
          }
        },
        { signal },
      );

      document.addEventListener(
        "mousedown",
        (e) => {
          if (
            document.pointerLockElement === labCanvas &&
            !this.modal &&
            this.world.mode === "running" &&
            this.renderer.getViewMode() === "first-person"
          ) {
            if (e.button === 0 || e.button === 2) {
              e.preventDefault();
              this.handleFirstPersonLockedClick(e.button);
            }
          }
        },
        { signal },
      );

      document.addEventListener(
        "mouseup",
        (e) => {
          if (e.button === 0 && this.fpMouseHoldPlayerId) {
            const heldId = this.fpMouseHoldPlayerId;
            this.fpMouseHoldPlayerId = null;
            const player = this.world.players.find((p) => p.id === heldId);
            if (player) {
              const events: SimEvent[] = [];
              releaseHoldSkill(this.world, this.level, this.discipline, player, events);
              this.handleEvents(events);
            }
          }
        },
        { signal },
      );

      labCanvas.addEventListener(
        "pointerdown",
        (e) => {
          this.manualDragStart = { x: e.clientX, y: e.clientY };
        },
        { signal },
      );

      labCanvas.addEventListener(
        "pointermove",
        (e) => {
          this.lastPointerX = e.clientX;
          this.lastPointerY = e.clientY;
          this.hasPointerPos = true;
          if (this.manualDragStart && this.manualCard.isOpen() && e.buttons !== 0) {
            const dragDist = Math.hypot(
              e.clientX - this.manualDragStart.x,
              e.clientY - this.manualDragStart.y,
            );
            if (dragDist > 6) {
              this.manualCard.close();
            }
          }
        },
        { signal },
      );

      labCanvas.addEventListener(
        "pointerup",
        () => {
          this.manualDragStart = null;
        },
        { signal },
      );

      labCanvas.addEventListener(
        "pointerleave",
        () => {
          this.hasPointerPos = false;
          this.manualDragStart = null;
        },
        { signal },
      );

      labCanvas.addEventListener(
        "click",
        (e) => {
          if (this.modal) return;
          if (document.pointerLockElement === labCanvas) return;
          if (this.renderer.wasLastPointerDrag()) return;

          const pick = this.renderer.pickAtClientPoint(e.clientX, e.clientY);

          if (this.world.mode === "ready") {
            routeShowcaseClick(pick, {
              onToggleStationManual: (stationId) => this.toggleStationManual(stationId),
              onTogglePropManual: (manualId, label, anchor) =>
                this.togglePropManual(manualId, label, anchor),
              onCloseManual: () => {
                if (this.manualCard.isOpen()) this.manualCard.close();
              },
            });
            return;
          }

          if (this.world.mode !== "running") return;

          if (this.renderer.getViewMode() === "first-person") {
            routeUnlockedFirstPersonClick(
              pick,
              this.interactionMode,
              { isManualOpen: this.manualCard.isOpen() },
              {
                onToggleStationManual: (stationId) => this.toggleStationManual(stationId),
                onTogglePropManual: (manualId, label, anchor) =>
                  this.togglePropManual(manualId, label, anchor),
                onCloseManual: () => this.manualCard.close(),
                onRequestPointerLock: () => this.requestCanvasPointerLock(),
              },
            );
            return;
          }

          const activePlayer = this.world.players.find((p) => p.id === this.world.activePlayerId);
          const needsRinse = Boolean(
            activePlayer &&
            (activePlayer.hp < activePlayer.maxHp ||
              activePlayer.burnTimer > 0 ||
              activePlayer.toxicTimer > 0),
          );

          routeOrbitClick(
            pick,
            this.interactionMode,
            {
              hasHand: Boolean(activePlayer?.hand),
              needsRinse,
              isManualOpen: this.manualCard.isOpen(),
            },
            {
              onToggleStationManual: (stationId) => this.toggleStationManual(stationId),
              onTogglePropManual: (manualId, label, anchor) =>
                this.togglePropManual(manualId, label, anchor),
              onCloseManual: () => this.manualCard.close(),
              onRinseSink: (anchor) => this.performSinkRinse(anchor),
              onPickupDroppedById: (droppedId, point) =>
                this.handlePickupDroppedById(droppedId, point),
              onCommandGoToStation: (stationId) => {
                this.pendingPickupDroppedId = null;
                const events: SimEvent[] = [];
                commandGoToStation(
                  this.world,
                  this.level,
                  this.discipline,
                  this.world.activePlayerId,
                  stationId,
                  events,
                );
                this.handleEvents(events);
              },
              onPlaceOnBench: (surfacePick) => {
                if (!activePlayer) return false;
                const preview = this.computePlacementPreview(activePlayer, surfacePick);
                if (!preview?.valid) return false;
                const events: SimEvent[] = [];
                const ok = dropHeldItem(
                  this.world,
                  this.level,
                  this.discipline,
                  activePlayer,
                  events,
                  false,
                  {
                    x: preview.x,
                    y: preview.y,
                    z: preview.z,
                    onBench: true,
                    yaw: preview.yaw,
                  },
                );
                if (ok) this.handleEvents(events);
                return ok;
              },
              onWalkToFloor: (point) => {
                this.pendingPickupDroppedId = null;
                commandWalkToFloor(this.world, this.level, this.world.activePlayerId, point);
              },
            },
          );
        },
        { signal },
      );
      labCanvas.addEventListener(
        "contextmenu",
        (e) => {
          e.preventDefault();
          if (this.manualCard.isOpen()) {
            this.manualCard.close();
          }
          if (this.interactionMode === "inspect") {
            this.setInteractionMode("play");
            return;
          }
          if (this.modal || this.world.mode !== "running") return;
          if (document.pointerLockElement === labCanvas) return;
          const pick = this.renderer.pickAtClientPoint(e.clientX, e.clientY);
          const events: SimEvent[] = [];
          if (pick?.kind === "station") {
            commandThrowToStation(
              this.world,
              this.level,
              this.discipline,
              this.world.activePlayerId,
              pick.stationId,
              events,
            );
          } else {
            const activePlayer = this.world.players.find((p) => p.id === this.world.activePlayerId);
            if (activePlayer) {
              const throwTarget =
                pick?.kind === "surface" && pick.onBench
                  ? { x: pick.x, y: pick.y, z: pick.z, onBench: true }
                  : undefined;
              if (throwTarget || this.renderer.getViewMode() === "first-person") {
                throwHeldItem(
                  this.world,
                  this.level,
                  this.discipline,
                  activePlayer,
                  events,
                  undefined,
                  throwTarget,
                );
              }
            }
          }
          this.handleEvents(events);
        },
        { signal },
      );
    }
  }

  private completedBayCount(): number {
    return LEVELS.filter((lvl) => Boolean(this.save.levels[lvl.id]?.researchCompleted)).length;
  }

  private mountShowcase(): void {
    const modeLabels: Record<ControlMode, string> = {
      solo: "单人模式",
      "solo-dual": "单人双控",
      "coop-local": "本地双人",
    };
    const modeOrder: ControlMode[] = ["solo", "solo-dual", "coop-local"];
    const archiveBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-stars");
    const suitBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-suit")!;
    const modeBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-mode")!;
    const cleanViewBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-clean-view");
    const soundBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-sound")!;
    const launchBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-launch")!;
    const manualBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-manual");
    const pillEl = this.showcaseEl.querySelector<HTMLElement>("#sf-hero-pill");
    const bestEl = this.showcaseEl.querySelector<HTMLElement>("#sf-hero-best");
    const descEl = this.showcaseEl.querySelector<HTMLElement>("#sf-stage-desc")!;
    const baysNav = this.showcaseEl.querySelector<HTMLElement>("#sf-bays")!;

    if (cleanViewBtn) {
      cleanViewBtn.innerHTML = eyeOffIcon();
      cleanViewBtn.setAttribute("aria-pressed", String(this.hudHidden));
      cleanViewBtn.onclick = () => {
        this.blurActiveElement();
        this.toggleHudHidden();
      };
    }

    if (manualBtn) {
      manualBtn.innerHTML = `${svgIcon("book")}手册 <kbd>H</kbd>`;
      manualBtn.onclick = () => {
        this.blurActiveElement();
        this.sound.play("pop");
        this.showPanel("help");
      };
    }

    const renderBayCards = () => {
      const doneBays = this.completedBayCount();
      const allHazardsCount = Object.values(DISCIPLINES).reduce(
        (sum, d) => sum + d.hazards.length,
        0,
      );
      const discoveredCount = this.save.discoveredAccidents.length;
      if (archiveBtn) {
        archiveBtn.innerHTML = `${svgIcon("book")}${doneBays}/${LEVELS.length} 结题 · ${discoveredCount}/${allHazardsCount} 事故`;
      }

      const progress = this.save.levels[this.level.id];
      if (pillEl) {
        pillEl.textContent = `BAY ${this.level.code} · ${this.level.title}`;
        pillEl.style.background = this.level.theme.accentColor;
      }
      if (bestEl) {
        const parts: string[] = [];
        if (progress?.researchCompleted) parts.push("✓ 已结题");
        if ((progress?.maxAlertLevel ?? 0) > 0) {
          parts.push(`最高警戒 ${progress!.maxAlertLevel}★`);
        }
        bestEl.textContent = parts.length > 0 ? parts.join(" · ") : "5项实验 / 自由沙盒";
      }

      descEl.textContent =
        this.level.showcaseDescription ??
        this.level.subtitle ??
        "老实做完 5 项精密实验，或彻底放飞探索实验室的科学边界。";

      baysNav.innerHTML = LEVELS.map((lvl) => {
        const active = lvl.id === this.level.id;
        const p = this.save.levels[lvl.id];
        const done = Boolean(p?.researchCompleted);
        const maxAlert = p?.maxAlertLevel ?? 0;

        const badges: string[] = [];
        if (done) badges.push('<span class="sf-badge sf-badge-done">✓ 已结题</span>');
        if (maxAlert > 0) {
          const alertCls = maxAlert >= 3 ? "sf-badge-alert-high" : "sf-badge-alert";
          badges.push(`<span class="sf-badge ${alertCls}">最高警戒 ${maxAlert}★</span>`);
        }
        if (badges.length === 0) {
          badges.push('<span class="sf-badge sf-badge-idle">自由沙盒</span>');
        }

        return (
          `<button class="sf-bay${active ? " active" : ""}" data-bay="${lvl.id}" style="--bay-accent:${lvl.theme.accentColor}">` +
          `<div class="sf-bay-head"><em>BAY ${lvl.code}</em><div class="sf-bay-badges">${badges.join("")}</div></div>` +
          `<strong>${escapeHtml(lvl.title)}</strong>` +
          `<small>${escapeHtml(lvl.showcaseTags ?? lvl.subtitle)}</small>` +
          `</button>`
        );
      }).join("");

      for (const btn of Array.from(baysNav.querySelectorAll<HTMLButtonElement>(".sf-bay"))) {
        btn.disabled = this.baySwitchDisabled;
        btn.onclick = () => {
          if (this.baySwitchDisabled) return;
          const bayId = btn.dataset.bay;
          if (!bayId || bayId === this.level.id) return;
          this.setBaySwitchDisabled(true);
          this.sound.play("pop");
          this.hooks.onSelectLevel(bayId, false);
        };
      }
    };

    const syncShowcaseButtons = () => {
      const char = getCharacter(this.save.characters.p1);
      suitBtn.innerHTML = `<i class="sf-swatch" style="background:${char.accentColor}"></i>${char.name}`;
      modeBtn.innerHTML = `${svgIcon("users")}${modeLabels[this.save.controlMode]}`;
      soundBtn.innerHTML = svgIcon(this.sound.isMuted() ? "mute" : "sound");
      this.selectedBayLive = true;
      launchBtn.disabled = false;
      launchBtn.innerHTML = `${svgIcon("play")}进入实验室 <kbd>空格</kbd>`;
      renderBayCards();
    };
    this.syncShowcaseUi = syncShowcaseButtons;
    this.resetShowcaseBay = renderBayCards;
    syncShowcaseButtons();

    if (archiveBtn) {
      archiveBtn.onclick = () => {
        this.sound.play("pop");
        this.showPanel("progress");
      };
    }

    suitBtn.onclick = () => {
      const idx = CHARACTERS.findIndex((c) => c.id === this.save.characters.p1);
      const next = CHARACTERS[(idx + 1) % CHARACTERS.length]!;
      const p2Next = CHARACTERS[(idx + 2) % CHARACTERS.length]!;
      this.save = {
        ...this.save,
        characters: { p1: next.id, p2: p2Next.id },
      };
      this.hooks.onSaveUpdated(this.save);
      this.sound.play("pop");
      syncShowcaseButtons();
      this.resetRound();
    };

    modeBtn.onclick = () => {
      const idx = modeOrder.indexOf(this.save.controlMode);
      const nextMode = modeOrder[(idx + 1) % modeOrder.length]!;
      this.save = { ...this.save, controlMode: nextMode };
      this.hooks.onSaveUpdated(this.save);
      this.sound.play("pop");
      syncShowcaseButtons();
      this.resetRound();
    };

    soundBtn.onclick = () => {
      const muted = this.sound.toggleMuted();
      this.save = { ...this.save, muted };
      this.hooks.onSaveUpdated(this.save);
      this.updateSoundButton();
      syncShowcaseButtons();
    };

    launchBtn.onclick = () => {
      if (this.selectedBayLive) this.beginPlaying();
    };
  }

  private syncCamToggleLabel(): void {
    const mode = this.renderer.getViewMode();
    if (mode === "first-person") {
      this.camToggleBtn.innerHTML = `第一人称 <kbd>V</kbd>`;
    } else {
      this.camToggleBtn.innerHTML = `全局俯视 <kbd>V</kbd>`;
    }
  }

  private setHudHidden(hidden: boolean): void {
    if (this.hudHidden === hidden) return;
    this.hudHidden = hidden;
    this.root.classList.toggle("hud-hidden", hidden);
    this.hudToggleBtn?.setAttribute("aria-pressed", String(hidden));
    this.showcaseEl
      .querySelector<HTMLButtonElement>("#sf-clean-view")
      ?.setAttribute("aria-pressed", String(hidden));

    if (this.photoPillTimer !== null) {
      window.clearTimeout(this.photoPillTimer);
      this.photoPillTimer = null;
    }

    if (this.photoHudEl && this.photoPillEl) {
      if (hidden) {
        this.photoHudEl.hidden = false;
        this.photoPillEl.classList.add("visible");
        this.photoPillTimer = window.setTimeout(() => {
          this.photoPillEl?.classList.remove("visible");
          this.photoPillTimer = null;
        }, 2500);
      } else {
        this.photoPillEl.classList.remove("visible");
        this.photoHudEl.hidden = true;
      }
    }
  }

  private toggleHudHidden(): void {
    this.setHudHidden(!this.hudHidden);
    this.sound.play("pop");
  }

  private requestCleanScreenshot(): void {
    if (this.modal || !this.renderer.isReady()) return;
    this.pendingScreenshot = true;
  }

  private showPhotoToast(message: string): void {
    if (!this.photoToastEl) return;
    if (this.photoToastTimer !== null) {
      window.clearTimeout(this.photoToastTimer);
      this.photoToastTimer = null;
    }
    this.photoToastEl.textContent = message;
    this.photoToastEl.hidden = false;
    this.photoToastTimer = window.setTimeout(() => {
      if (this.photoToastEl) this.photoToastEl.hidden = true;
      this.photoToastTimer = null;
    }, 1800);
  }

  private captureCanvasPng(): void {
    const canvas = this.root.querySelector<HTMLCanvasElement>("#lab-3d");
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL("image/png");
      if (!dataUrl || dataUrl === "data:,") return;
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const stamp =
        `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
        `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const filename = `overlab-bay${this.level.code.toLowerCase()}-${stamp}.png`;

      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();

      this.sound.play("pop");
      this.showPhotoToast(`已保存截图 · ${filename}`);
    } catch (err) {
      console.error("截图导出失败", err);
      this.showPhotoToast("截图导出失败");
    }
  }

  private updateSoundButton(): void {
    const muted = this.sound.isMuted();
    this.soundBtn.innerHTML = svgIcon(muted ? "mute" : "sound");
    this.soundBtn.title = muted ? "开启音效" : "关闭音效";
    this.soundBtn.setAttribute("aria-pressed", String(!muted));
  }

  private buildStationButtons(): void {
    this.interactionsEl.replaceChildren();
    this.spots.clear();

    for (const spec of this.level.stations) {
      const el = document.createElement("div");
      el.id = `spot-${spec.id}`;
      el.dataset.stationId = spec.id;
      el.className = `spot${spec.sign ? " tools" : ""}`;
      el.setAttribute("role", "group");
      el.style.cssText = `left:0;top:0;--dot:${spec.tint ?? "#5ec7b5"}`;
      el.hidden = true;

      const label = document.createElement("button");
      label.type = "button";
      label.className = "label";
      label.title = spec.label;

      const restockBtn = document.createElement("button");
      restockBtn.type = "button";
      restockBtn.className = "spot-action spot-restock";
      restockBtn.textContent = "补领";
      restockBtn.title = "补领试剂至满额 (R)";
      restockBtn.hidden = true;
      restockBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.modal || this.world.mode !== "running") return;
        const activePlayer = this.world.players.find((p) => p.id === this.world.activePlayerId);
        if (activePlayer && activePlayer.recoveringTimer > 0) return;
        const events: SimEvent[] = [];
        if (restockSourceStation(this.world, this.level, this.discipline, spec.id, events)) {
          this.handleEvents(events);
          if (this.manualCard.getOpenStationId() === spec.id) {
            this.openStationManual(spec.id, false);
          }
        }
      });

      const infoBtn = document.createElement("button");
      infoBtn.type = "button";
      infoBtn.className = "spot-action spot-info";
      infoBtn.textContent = "ℹ";
      infoBtn.title = `查看${spec.label}使用说明书 (I)`;
      infoBtn.setAttribute("aria-label", `查看${spec.label}使用说明书`);
      infoBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.modal) return;
        this.openStationManual(spec.id);
      });

      el.append(label, restockBtn, infoBtn);

      let caughtPointer: number | null = null;
      if (spec.kind === "processor") {
        label.addEventListener("pointerdown", (e) => {
          if (!e.isPrimary || e.button !== 0 || this.modal || this.interactionMode === "inspect")
            return;
          caughtPointer = null;
          const player = this.world.players.find((p) => canAssistStation(this.world, p, spec.id));
          if (!player) return;
          const skill = spec.stationType
            ? this.discipline.stationSkills[spec.stationType]
            : undefined;
          const events: SimEvent[] = [];
          if (skill?.kind === "hold") {
            if (!beginHoldSkill(this.world, this.discipline, player, spec.id, events)) return;
            this.pointerHoldId = e.pointerId;
            this.pointerHoldPlayerId = player.id;
            label.setPointerCapture(e.pointerId);
          } else {
            player.bump = 0.2;
            this.world.message.until = 0;
            assistStation(this.world, this.level, this.discipline, player, spec.id, events);
          }
          player.route = [];
          player.destination = "";
          player.dash = 0;
          caughtPointer = e.pointerId;
          this.handleEvents(events);
        });
        label.addEventListener("pointerup", (e) => {
          if (this.pointerHoldId !== e.pointerId) return;
          const heldId = this.pointerHoldPlayerId;
          this.pointerHoldId = null;
          this.pointerHoldPlayerId = null;
          const player = this.world.players.find((p) => p.id === heldId);
          if (!player) return;
          const events: SimEvent[] = [];
          releaseHoldSkill(this.world, this.level, this.discipline, player, events);
          this.handleEvents(events);
        });
        label.addEventListener("pointercancel", (e) => {
          if (this.pointerHoldId === e.pointerId) {
            const heldId = this.pointerHoldPlayerId;
            this.pointerHoldId = null;
            this.pointerHoldPlayerId = null;
            const player = this.world.players.find((p) => p.id === heldId);
            if (player) player.holdingHeatStation = null;
          }
          caughtPointer = null;
        });
      }

      label.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        if (this.interactionMode === "inspect") {
          this.setInteractionMode("play");
          return;
        }
        if (this.modal || this.world.mode !== "running") return;
        const events: SimEvent[] = [];
        commandThrowToStation(
          this.world,
          this.level,
          this.discipline,
          this.world.activePlayerId,
          spec.id,
          events,
        );
        this.handleEvents(events);
      });

      label.onclick = (e) => {
        if (caughtPointer !== null && e.detail !== 0) {
          caughtPointer = null;
          return;
        }
        caughtPointer = null;
        if (this.modal) return;
        if (this.interactionMode === "inspect") {
          this.openStationManual(spec.id);
          return;
        }
        const events: SimEvent[] = [];
        commandGoToStation(
          this.world,
          this.level,
          this.discipline,
          this.world.activePlayerId,
          spec.id,
          events,
        );
        this.handleEvents(events);
        this.syncStartVisibility();
      };

      this.interactionsEl.append(el);
      this.spots.set(spec.id, {
        spec,
        el,
        label,
        restockBtn,
        infoBtn,
        lastFlag: "",
        lastX: Number.NaN,
        lastY: Number.NaN,
        lastHidden: true,
      });
    }

    const droppedEl = document.createElement("button");
    droppedEl.id = "spot-dropped";
    droppedEl.className = "spot dropped-spot";
    droppedEl.style.cssText = "left:0;top:0";
    droppedEl.hidden = true;
    droppedEl.innerHTML = `<span class="label"></span>`;
    droppedEl.onclick = () => {
      if (this.modal || this.world.mode !== "running" || this.interactionMode === "inspect") return;
      const activePlayer = this.world.players.find((p) => p.id === this.world.activePlayerId);
      if (!activePlayer || activePlayer.hand || activePlayer.nearestDroppedId === null) return;
      const targetItem = this.world.droppedItems.find(
        (d) => d.id === activePlayer.nearestDroppedId,
      );
      const events: SimEvent[] = [];
      if (
        !pickupNearbyDroppedItem(this.world, this.discipline, activePlayer, events) &&
        targetItem
      ) {
        commandWalkToFloor(this.world, this.level, activePlayer.id, {
          x: targetItem.x,
          y: targetItem.y,
        });
      }
      this.handleEvents(events);
    };
    this.interactionsEl.append(droppedEl);
    this.droppedSpotEl = droppedEl;
    this.droppedSpotLabelEl = droppedEl.firstElementChild as HTMLElement;
    this.lastDroppedKey = "";
    this.lastDroppedX = Number.NaN;
    this.lastDroppedY = Number.NaN;
    this.lastDroppedHidden = true;
  }

  private bindInput(): void {
    this.input.configure(this.save.controlMode, this.world.activePlayerId, {
      onEscape: () => {
        if (typeof document !== "undefined" && document.pointerLockElement) {
          this.lastPointerUnlockAt = performance.now();
          this.exitPointerLock();
          return;
        }
        if (performance.now() - this.lastPointerUnlockAt <= 140) {
          return;
        }
        if (this.interactionMode === "inspect" && !this.modal) {
          this.setInteractionMode("play");
          this.sound.play("pop");
          return;
        }
        if (this.manualCard.isOpen() && !this.modal) {
          this.sound.play("pop");
          this.manualCard.close();
          return;
        }
        if (this.hudHidden && !this.modal) {
          this.setHudHidden(false);
          this.sound.play("pop");
          return;
        }
        if (!this.modal) this.showPanel("pause");
        else if (this.modal !== "end") this.closePanel();
      },
      onHelp: () => {
        if (!this.modal) this.showPanel("help");
      },
      onInspect: () => {
        this.toggleInspectModeOrTarget();
      },
      onRotatePlacement: () => {
        this.handleRotateOrRestockKey();
      },
      onToggleCamera: () => {
        if (this.modal || this.world.mode !== "running") return;
        this.cyclePlayCamera();
        this.sound.play("pop");
      },
      onSwitchPlayer: () => {
        if (this.modal || this.world.mode !== "running") return;
        const events: SimEvent[] = [];
        switchActivePlayer(this.world, events);
        this.input.setActivePlayer(this.world.activePlayerId);
        this.handleEvents(events);
      },
      onAnyStartKey: () => {
        if (!this.modal && this.world.mode === "ready" && this.selectedBayLive) {
          this.beginPlaying();
          return true;
        }
        return false;
      },
    });
    this.input.setEnabled(!this.modal);
  }

  private clearToasts(): void {
    for (const item of this.toasts) {
      window.clearTimeout(item.timer);
      item.el.remove();
    }
    this.toasts = [];
    this.incidentFeedEl.replaceChildren();
  }

  private clearMilestoneBanner(): void {
    this.milestoneBannerEl.hidden = true;
    this.milestoneBannerEl.className = "";
    this.milestoneBannerEl.replaceChildren();
  }

  private hideRecoveryOverlay(): void {
    if (!this.recoveryOverlayEl) return;
    if (this.recoveryVisible || !this.recoveryOverlayEl.hidden) {
      this.recoveryOverlayEl.hidden = true;
      this.recoveryOverlayEl.classList.remove("reason-burn", "reason-toxic");
      this.recoveryVisible = false;
      this.lastRecoveryReason = "";
    }
  }

  private clearFlashesAndHolds(): void {
    if (this.damageFlashRafId !== null) {
      cancelAnimationFrame(this.damageFlashRafId);
      this.damageFlashRafId = null;
    }
    if (this.slipFlashRafId !== null) {
      cancelAnimationFrame(this.slipFlashRafId);
      this.slipFlashRafId = null;
    }
    if (this.hpFlashRafId !== null) {
      cancelAnimationFrame(this.hpFlashRafId);
      this.hpFlashRafId = null;
    }
    if (this.damageFlashTimer !== null) {
      window.clearTimeout(this.damageFlashTimer);
      this.damageFlashTimer = null;
    }
    if (this.slipFlashTimer !== null) {
      window.clearTimeout(this.slipFlashTimer);
      this.slipFlashTimer = null;
    }
    if (this.hpFlashTimer !== null) {
      window.clearTimeout(this.hpFlashTimer);
      this.hpFlashTimer = null;
    }
    this.alertBoxEl.classList.remove("alert-flash", "alert-lockdown", "alert-high", "alert-mid");
    if (this.slipFlashEl) this.slipFlashEl.className = "";
    if (this.damageFlashEl) this.damageFlashEl.className = "";
    this.fpMouseHoldPlayerId = null;
    this.pointerHoldId = null;
    this.pointerHoldPlayerId = null;
  }

  dispose(): void {
    this.exitPointerLock();
    this.setInteractionMode("play");
    this.pendingUseTool = false;
    this.renderer.setPlacementPreview(null);
    this.setHudHidden(false);
    this.pendingScreenshot = false;
    if (this.photoToastTimer !== null) {
      window.clearTimeout(this.photoToastTimer);
      this.photoToastTimer = null;
    }
    if (this.photoToastEl) this.photoToastEl.hidden = true;
    this.sound.setPaused(false);
    this.hideRecoveryOverlay();
    this.clearToasts();
    this.clearFlashesAndHolds();
    this.listenerController.abort();
    this.renderer.dispose();
  }

  private resetRound(): void {
    this.exitPointerLock();
    this.setInteractionMode("play");
    this.pendingUseTool = false;
    this.renderer.setPlacementPreview(null);
    this.placementYawOffset = 0;
    this.lastActiveHand = "";
    this.lastAimPick = null;
    this.lastPlacementPreview = null;
    this.pendingPickupDroppedId = null;
    this.pendingSinkRinsePos = null;
    this.lastPointerUnlockAt = 0;
    this.blurActiveElement();
    this.sound.setPaused(false);
    this.closePanel();
    this.hideRecoveryOverlay();
    this.clearToasts();
    this.clearMilestoneBanner();
    this.clearFlashesAndHolds();
    this.root.classList.remove("playing", "sunset");
    this.alertVignetteEl.className = "";
    if (this.fpReticleEl) {
      this.fpReticleEl.hidden = true;
      this.fpReticleEl.classList.remove("target-active");
    }
    if (this.droppedSpotEl) {
      this.droppedSpotEl.hidden = true;
      this.lastDroppedHidden = true;
    }
    this.world = createWorld(this.level, this.discipline, {
      controlMode: this.save.controlMode,
      characters: this.save.characters,
    });
    this.lastAlertLevel = -1;
    this.lastIncidentCount = -1;
    this.lastRoomId = "__init__";
    if (this.roomPillEl) {
      this.roomPillEl.hidden = true;
      this.roomPillEl.className = "";
      this.roomPillEl.textContent = "";
    }
    this.lastIntegrity = -1;
    this.lastHpInt = -1;
    this.lastHpStatus = "__reset__";
    if (this.hpStatusEl) {
      this.hpStatusEl.hidden = true;
      this.hpStatusEl.className = "hp-status";
      this.hpStatusEl.textContent = "";
    }
    this.lastChecklistSignature = "";
    this.bindInput();
    this.resetShowcaseBay?.();

    const loadCb = this.initialConfigureDone ? undefined : this.hooks.onLoadProgress;
    this.initialConfigureDone = true;
    const hasWebGL = this.renderer.configureLevel(this.level, this.world, loadCb);
    if (!hasWebGL && !this.root.querySelector(".webgl-fallback")) {
      const notice = document.createElement("div");
      notice.className = "webgl-fallback";
      notice.textContent = "当前浏览器未开启 WebGL2，无法渲染 3D 实验室画面。";
      this.root.prepend(notice);
    }
    this.renderer.setCameraMode("showcase");
    this.syncCamToggleLabel();
    this.sound.resetMusic();

    this.tipEl.hidden = true;
    this.showcaseEl.hidden = false;
    this.root.classList.add("showcase-open");
    this.pauseBtn.disabled = true;
    this.pauseBtn.style.opacity = "0.55";
    this.syncChecklist();
    this.syncHud(0);
    this.syncStations();
    if (this.renderer.isReady()) {
      this.renderer.render(this.world, 0);
    }
  }

  private beginPlaying(): void {
    if (this.world.mode !== "ready") return;
    this.input.clear();
    this.setInteractionMode("play");
    this.pendingUseTool = false;
    this.blurActiveElement();
    this.renderer.reset(this.world);
    const events: SimEvent[] = [];
    startWorld(this.world, events);
    const camParam =
      typeof location !== "undefined" ? new URLSearchParams(location.search).get("cam") : null;
    const defaultCam: PlayCameraMode =
      this.save.controlMode === "coop-local" ? "orbit" : "first-person";
    const resolvedCam: PlayCameraMode =
      camParam === "first-person" || camParam === "orbit" ? camParam : defaultCam;
    this.setPlayCameraMode(resolvedCam);
    this.showcaseEl.hidden = true;
    this.root.classList.remove("showcase-open");
    this.sound.resetMusic();
    this.handleEvents(events);
    this.syncStartVisibility();
  }

  private syncStartVisibility(): void {
    if (this.world.mode === "running") {
      this.root.classList.add("playing");
      this.tipEl.hidden = false;
      this.pauseBtn.disabled = false;
      this.pauseBtn.style.opacity = "1";
    }
  }

  autoPause(): void {
    this.input.clear();
    if (this.world.mode === "running" && !this.modal) {
      this.showPanel("pause");
    }
  }

  update(dt: number): void {
    if (!this.renderer.isReady()) return;
    if (this.modal) return;

    if (this.world.mode === "running") {
      const inputs = this.input.sample();
      const activePlayer =
        this.world.players.find((p) => p.id === this.world.activePlayerId) ?? this.world.players[0];

      // Reset placement yaw offset whenever held item changes
      const curHand = activePlayer?.hand ?? "";
      if (curHand !== this.lastActiveHand) {
        this.lastActiveHand = curHand;
        this.placementYawOffset = 0;
      }

      // Compute single-frame 3D aim pick & precision placement preview
      const viewMode = this.renderer.getViewMode();
      const aimPick: PickResult3D =
        viewMode === "first-person"
          ? this.renderer.pickCenterScreen()
          : this.hasPointerPos
            ? this.renderer.pickAtClientPoint(this.lastPointerX, this.lastPointerY)
            : null;
      this.lastAimPick = aimPick;

      const preview =
        this.interactionMode === "inspect"
          ? null
          : this.computePlacementPreview(activePlayer, aimPick);
      this.lastPlacementPreview = preview;
      this.renderer.setPlacementPreview(preview);

      const yaw = this.renderer.getCameraYaw();
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      for (const id of ["p1", "p2"] as const) {
        const inp = inputs[id];
        if (this.fpMouseHoldPlayerId === id || this.pointerHoldPlayerId === id) {
          inp.interactReleased = false;
        }
        if (Math.abs(inp.moveX) > 0.001 || Math.abs(inp.moveY) > 0.001) {
          const wx = inp.moveX * cos + inp.moveY * sin;
          const wy = -inp.moveX * sin + inp.moveY * cos;
          inp.moveX = wx;
          inp.moveY = wy;
        }
      }
      const activeInp = inputs[this.world.activePlayerId];
      if (this.pendingUseTool) {
        activeInp.useToolPressed = true;
        this.pendingUseTool = false;
      }
      if (viewMode === "first-person") {
        activeInp.lookX = -sin;
        activeInp.lookY = -cos;
      }
      if (preview?.valid) {
        activeInp.dropTarget = {
          x: preview.x,
          y: preview.y,
          z: preview.z,
          onBench: preview.onBench,
          yaw: preview.yaw,
        };
      }
      if (curHand && aimPick?.kind === "surface" && aimPick.onBench) {
        activeInp.throwTarget = {
          x: aimPick.x,
          y: aimPick.y,
          z: aimPick.z,
          onBench: true,
        };
      }
      if (!curHand && aimPick?.kind === "dropped") {
        activeInp.pickupDroppedId = aimPick.droppedId;
      }

      // First-person E rinse when looking directly at the doorway lab_sink
      if (
        viewMode === "first-person" &&
        activeInp.interactPressed &&
        activePlayer &&
        aimPick?.kind === "prop" &&
        aimPick.manualId === "lab_sink" &&
        Math.hypot(aimPick.point.x - activePlayer.x, aimPick.point.y - activePlayer.y) <= 2.4
      ) {
        const rinseEvents: SimEvent[] = [];
        if (rinseAtSink(this.world, activePlayer, rinseEvents)) {
          this.handleEvents(rinseEvents);
          activeInp.interactPressed = false;
        }
      }

      let firstSubstep = true;
      for (let left = dt; left > 0 && !this.modal; left -= 1 / 60) {
        const stepDt = Math.min(1 / 60, left);
        const frameInputs = firstSubstep
          ? inputs
          : {
              p1: {
                ...inputs.p1,
                interactPressed: false,
                interactReleased: false,
                useToolPressed: false,
                dashPressed: false,
                throwPressed: false,
                dropPressed: false,
                jumpPressed: false,
              },
              p2: {
                ...inputs.p2,
                interactPressed: false,
                interactReleased: false,
                useToolPressed: false,
                dashPressed: false,
                throwPressed: false,
                dropPressed: false,
                jumpPressed: false,
              },
            };
        firstSubstep = false;
        const events = stepWorld(this.world, this.level, this.discipline, frameInputs, stepDt);
        this.handleEvents(events);
      }

      // Seamless auto-dismiss of open Quick-Spec Card on sustained walking or moving away
      this.manualCard.tickAutoDismiss(
        dt,
        activePlayer ? { x: activePlayer.x, y: activePlayer.y } : null,
        Math.hypot(activeInp.moveX, activeInp.moveY),
      );

      // Complete queued walk-to-sink rinse
      if (this.pendingSinkRinsePos && activePlayer) {
        const dist = Math.hypot(
          activePlayer.x - this.pendingSinkRinsePos.x,
          activePlayer.y - this.pendingSinkRinsePos.y,
        );
        if (dist <= 2.4) {
          this.pendingSinkRinsePos = null;
          activePlayer.route = [];
          const rinseEvents: SimEvent[] = [];
          if (rinseAtSink(this.world, activePlayer, rinseEvents)) {
            this.handleEvents(rinseEvents);
          }
        } else if (activePlayer.route.length === 0) {
          this.pendingSinkRinsePos = null;
        }
      }

      // Complete queued walk-to-pickup for targeted dropped item
      if (this.pendingPickupDroppedId !== null && activePlayer) {
        if (activePlayer.hand) {
          this.pendingPickupDroppedId = null;
        } else {
          const exists = this.world.droppedItems.some((d) => d.id === this.pendingPickupDroppedId);
          if (!exists) {
            this.pendingPickupDroppedId = null;
          } else {
            const pickEvents: SimEvent[] = [];
            if (
              pickupDroppedItemById(
                this.world,
                this.discipline,
                activePlayer,
                this.pendingPickupDroppedId,
                pickEvents,
              )
            ) {
              this.pendingPickupDroppedId = null;
              activePlayer.route = [];
              this.handleEvents(pickEvents);
            } else if (activePlayer.route.length === 0) {
              this.pendingPickupDroppedId = null;
            }
          }
        }
      }

      // Keep open source / extinguisher manual's live stock counter synchronized
      this.manualCard.syncStock(this.level, this.discipline, this.world.stations, true);

      const hasFire = Object.values(this.world.stations).some((s) => s.onFire);
      this.sound.tickMusic(this.world.alertLevel, hasFire);
    } else {
      if (this.lastPlacementPreview !== null) {
        this.lastPlacementPreview = null;
        this.renderer.setPlacementPreview(null);
      }
      this.lastAimPick = null;
    }

    this.renderer.render(this.world, dt);
    if (this.pendingScreenshot) {
      this.pendingScreenshot = false;
      this.captureCanvasPng();
    }
    this.syncChecklist();
    this.syncStations();
    this.syncHud(dt);
  }

  private pushIncidentToast(severity: number, label: string, kind: IncidentKind): void {
    while (this.toasts.length >= 3) {
      const oldest = this.toasts.shift()!;
      window.clearTimeout(oldest.timer);
      oldest.el.remove();
    }

    const icon =
      kind === "magnetic"
        ? "🧲"
        : kind === "contamination"
          ? "☣"
          : kind === "fire"
            ? "🔥"
            : kind === "overload"
              ? "⚡"
              : kind === "shatter"
                ? "💥"
                : kind === "spray"
                  ? "❄"
                  : "⚠️";
    const badgeText =
      kind === "magnetic"
        ? severity > 0
          ? `${icon} 强磁警报 ${formatAlertSeverity(severity)}`
          : `${icon} 强磁警报`
        : severity > 0
          ? `${icon} ${formatAlertSeverity(severity)}`
          : `${icon} 安全警告`;

    const el = document.createElement("div");
    el.className = `incident-toast kind-${kind}`;
    el.innerHTML = `<span class="toast-alert">${badgeText}</span><span class="toast-sep">·</span><span class="toast-label">${escapeHtml(label)}</span>`;
    this.incidentFeedEl.append(el);

    const timer = window.setTimeout(() => {
      el.classList.add("leaving");
      window.setTimeout(() => {
        el.remove();
        this.toasts = this.toasts.filter((t) => t.el !== el);
      }, 240);
    }, 3000);

    this.toasts.push({ el, timer });
  }

  private pushAnalysisToast(summary: string): void {
    while (this.toasts.length >= 3) {
      const oldest = this.toasts.shift()!;
      window.clearTimeout(oldest.timer);
      oldest.el.remove();
    }

    const el = document.createElement("div");
    el.className = "incident-toast kind-analysis";
    el.innerHTML = `<span class="toast-badge">✓ 数据签收</span><span class="toast-sep">·</span><span class="toast-label">${escapeHtml(summary)}</span>`;
    this.incidentFeedEl.append(el);

    const timer = window.setTimeout(() => {
      el.classList.add("leaving");
      window.setTimeout(() => {
        el.remove();
        this.toasts = this.toasts.filter((t) => t.el !== el);
      }, 240);
    }, 3800);

    this.toasts.push({ el, timer });
  }

  private pushSlipToast(reason: "spill" | "ice", droppedItem?: string): void {
    while (this.toasts.length >= 3) {
      const oldest = this.toasts.shift()!;
      window.clearTimeout(oldest.timer);
      oldest.el.remove();
    }

    const badge = reason === "ice" ? "❄ 冰面翻车" : "💦 湿滑名场面";
    const copy =
      reason === "ice"
        ? droppedItem
          ? "液氮冰面劈叉滑倒，手中器皿直接起飞！"
          : "在液氮冰面原地转体三周半摔了个大跟头！"
        : droppedItem
          ? "踩中地面残液四脚朝天，器皿脱手飞出！"
          : "踩到化学残液脚底打滑，当场表演平地摔！";

    const el = document.createElement("div");
    el.className = "incident-toast kind-slip";
    el.innerHTML = `<span class="toast-badge">${badge}</span><span class="toast-sep">·</span><span class="toast-label">${escapeHtml(copy)}</span>`;
    this.incidentFeedEl.append(el);

    const timer = window.setTimeout(() => {
      el.classList.add("leaving");
      window.setTimeout(() => {
        el.remove();
        this.toasts = this.toasts.filter((t) => t.el !== el);
      }, 240);
    }, 2800);

    this.toasts.push({ el, timer });
  }

  private triggerSlipFlash(reason: "spill" | "ice"): void {
    if (!this.slipFlashEl) return;
    const cls = reason === "ice" ? "slip-ice" : "slip-spill";
    this.slipFlashEl.className = "";
    if (this.slipFlashRafId !== null) {
      cancelAnimationFrame(this.slipFlashRafId);
      this.slipFlashRafId = null;
    }
    if (this.slipFlashTimer !== null) {
      window.clearTimeout(this.slipFlashTimer);
      this.slipFlashTimer = null;
    }
    this.slipFlashRafId = requestAnimationFrame(() => {
      this.slipFlashRafId = null;
      if (!this.slipFlashEl) return;
      this.slipFlashEl.className = cls;
      this.slipFlashTimer = window.setTimeout(() => {
        if (this.slipFlashEl) this.slipFlashEl.className = "";
        this.slipFlashTimer = null;
      }, 620);
    });
  }

  private triggerAlertFlash(): void {
    this.alertBoxEl.classList.remove("alert-flash");
    if (this.damageFlashRafId !== null) {
      cancelAnimationFrame(this.damageFlashRafId);
      this.damageFlashRafId = null;
    }
    if (this.damageFlashTimer !== null) {
      window.clearTimeout(this.damageFlashTimer);
      this.damageFlashTimer = null;
    }
    this.damageFlashRafId = requestAnimationFrame(() => {
      this.damageFlashRafId = null;
      this.alertBoxEl.classList.add("alert-flash");
      this.damageFlashTimer = window.setTimeout(() => {
        this.alertBoxEl.classList.remove("alert-flash");
        this.damageFlashTimer = null;
      }, 450);
    });
  }

  private showMilestoneBanner(kind: "research" | "lockdown"): void {
    const isResearch = kind === "research";
    const integrityName = this.level.disciplineId === "bio" ? "洁净度" : "完好度";
    this.milestoneBannerEl.hidden = false;
    this.milestoneBannerEl.className = isResearch ? "milestone-research" : "milestone-lockdown";
    const title = isResearch
      ? `✓ 全部 ${this.world.experiments.length} 项精密实验已完成！`
      : `⚠ 五星警戒 · 全舱安全封锁已触发！`;
    const sub = isResearch
      ? `用时 ${formatTime(this.world.elapsed)} · 当前警戒 ${this.world.alertLevel}★ · ${integrityName} ${Math.round(this.world.integrity)}% · 可查看报告单或继续自由探索`
      : `警戒积分 ${this.world.alertPoints} · 异常事件 ${this.world.incidents.length} 起 · 随时可生成安全警戒档案或继续探索`;

    this.milestoneBannerEl.innerHTML =
      `<div class="mb-copy"><strong>${title}</strong><small>${sub}</small></div>` +
      `<div class="mb-actions">` +
      `<button class="mb-btn mb-primary" id="mb-report">查看报告单</button>` +
      `<button class="mb-btn mb-ghost" id="mb-continue">继续玩</button>` +
      `</div>`;

    this.milestoneBannerEl
      .querySelector<HTMLButtonElement>("#mb-report")
      ?.addEventListener("click", () => {
        this.clearMilestoneBanner();
        const events: SimEvent[] = [];
        finishSession(this.world, this.level, events);
        this.handleEvents(events);
      });
    this.milestoneBannerEl
      .querySelector<HTMLButtonElement>("#mb-continue")
      ?.addEventListener("click", () => {
        this.sound.play("pop");
        this.clearMilestoneBanner();
      });
  }

  private triggerHpDamageFlash(kind: "burn" | "toxic"): void {
    if (!this.damageFlashEl) return;
    const cls = kind === "burn" ? "burn-hit" : "toxic-hit";
    this.damageFlashEl.className = "";
    if (this.hpFlashRafId !== null) {
      cancelAnimationFrame(this.hpFlashRafId);
      this.hpFlashRafId = null;
    }
    if (this.hpFlashTimer !== null) {
      window.clearTimeout(this.hpFlashTimer);
      this.hpFlashTimer = null;
    }
    this.hpFlashRafId = requestAnimationFrame(() => {
      this.hpFlashRafId = null;
      if (!this.damageFlashEl) return;
      this.damageFlashEl.className = cls;
      this.hpFlashTimer = window.setTimeout(() => {
        if (this.damageFlashEl) this.damageFlashEl.className = "";
        this.hpFlashTimer = null;
      }, 420);
    });
  }

  private handleEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) return;
    this.renderer.consumeEvents(events, this.level);

    for (const ev of events) {
      if (ev.type === "sound") {
        this.sound.play(ev.sfx);
      } else if (ev.type === "starEarned") {
        this.sound.play("bell");
      } else if (ev.type === "damageAdded") {
        this.triggerAlertFlash();
        this.pushIncidentToast(ev.severity ?? 0, ev.label, ev.kind);
      } else if (ev.type === "analysisSignedOff") {
        this.pushAnalysisToast(ev.summary);
      } else if (ev.type === "playerSlipped") {
        this.triggerSlipFlash(ev.reason);
        this.pushSlipToast(ev.reason, ev.droppedItem);
      } else if (ev.type === "playerDamaged") {
        if (ev.playerId === this.world.activePlayerId) {
          this.triggerHpDamageFlash(ev.kind);
        }
      } else if (ev.type === "playerDowned") {
        this.triggerHpDamageFlash(ev.kind);
      } else if (ev.type === "researchComplete") {
        this.showMilestoneBanner("research");
      } else if (ev.type === "lockdownTriggered") {
        this.showMilestoneBanner("lockdown");
      } else if (ev.type === "roundEnd") {
        this.clearMilestoneBanner();
        this.save = recordLevelResult(
          this.save,
          this.level.id,
          ev.score,
          ev.stars,
          this.world.bestStreak,
          this.world.discoveredAccidents,
          {
            alertLevel: ev.alertLevel,
            researchCompleted: this.world.researchCompleted,
          },
        );
        this.hooks.onLevelComplete({
          levelId: this.level.id,
          score: ev.score,
          stars: ev.stars,
          bestStreak: this.world.bestStreak,
          accidents: [...this.world.discoveredAccidents],
          alertLevel: ev.alertLevel,
          researchCompleted: this.world.researchCompleted,
        });
        this.showPanel("end");
      }
    }
  }

  private focusChecklistExperiment(expIndex: number): void {
    const exp = this.world.experiments[expIndex];
    if (!exp || exp.completed) return;
    if (this.world.mode === "ready") this.beginPlaying();

    // Find matching active order or mount a focus order entry so guidance tracks any of the 5 tasks
    const existing = this.world.orders.find((o) => o.product === exp.product);
    let targetOrderId: number;
    if (existing) {
      targetOrderId = existing.id;
    } else {
      this.world.orders = this.world.orders.filter((o) => o.id < 100);
      targetOrderId = 100 + expIndex;
      this.world.orders.push({
        id: targetOrderId,
        product: exp.product,
        life: 999,
        left: 999,
      });
    }

    const events: SimEvent[] = [];
    toggleFocusOrder(this.world, targetOrderId, events);
    this.handleEvents(events);
    this.lastChecklistSignature = "";
    this.syncChecklist();
  }

  private syncChecklist(): void {
    const focusedOrder = this.world.orders.find((o) => o.id === this.world.focusOrderId);
    const focusedProduct = focusedOrder?.product ?? "";
    const sig =
      `${this.checklistCollapsed ? "c" : "e"}|` +
      `${focusedProduct}|` +
      this.world.experiments.map((e) => (e.completed ? "1" : "0")).join("");

    if (sig === this.lastChecklistSignature) return;
    this.lastChecklistSignature = sig;

    const doneCount = this.world.experiments.filter((e) => e.completed).length;
    const totalCount = this.world.experiments.length;
    const allDone = doneCount === totalCount && totalCount > 0;
    const activeExp =
      this.world.experiments.find((e) => !e.completed && e.product === focusedProduct) ??
      this.world.experiments.find((e) => !e.completed);
    const activeTitle = activeExp ? activeExp.title.replace(/^\d+\s*·\s*/, "") : "";

    let focusedRowHighlighted = false;
    const rowsHtml = this.world.experiments
      .map((exp, idx) => {
        const cleanTitle = exp.title.replace(/^\d+\s*·\s*/, "");
        const isFocused =
          !exp.completed && !focusedRowHighlighted && focusedProduct === exp.product;
        if (isFocused) focusedRowHighlighted = true;
        return (
          `<button class="cl-item${exp.completed ? " done" : ""}${isFocused ? " focused" : ""}" ` +
          `data-exp-idx="${idx}" ${exp.completed ? "disabled" : ""} ` +
          `title="${exp.completed ? "已完成" : "点击聚焦引导此实验"}">` +
          `<span class="cl-index">${exp.completed ? svgIcon("check") : idx + 1}</span>` +
          `${itemImg(exp.product, "cl-thumb")}` +
          `<span class="cl-body">` +
          `<strong>${escapeHtml(cleanTitle)}</strong>` +
          `<small>${escapeHtml(exp.subtitle)}</small>` +
          `</span>` +
          `</button>`
        );
      })
      .join("");

    const headInnerHtml = this.checklistCollapsed
      ? `<button class="cl-pill-main" id="cl-pill-expand" type="button" aria-expanded="false" title="点击展开全部实验步骤">` +
        `<span class="cl-count">${allDone ? `✓ 实验 ${doneCount}/${totalCount}` : `实验 ${doneCount}/${totalCount}`}</span>` +
        `<span class="cl-active-sep" aria-hidden="true">·</span>` +
        `<span class="cl-active-text">${
          allDone ? "全部已结题" : `当前：${escapeHtml(activeTitle)}`
        }</span>` +
        `</button>` +
        `<button class="cl-toggle" id="cl-toggle-btn" type="button" aria-expanded="false" title="展开实验清单">展开${chevronIcon()}</button>`
      : `<div class="cl-title-wrap">` +
        `<span class="cl-title">实验清单</span>` +
        `<span class="cl-count">${allDone ? `✓ ${doneCount}/${totalCount}` : `${doneCount}/${totalCount}`}</span>` +
        `</div>` +
        `<button class="cl-toggle" id="cl-toggle-btn" type="button" aria-expanded="true" title="收起实验清单">收起${chevronIcon()}</button>`;

    this.checklistEl.classList.toggle("collapsed", this.checklistCollapsed);
    this.checklistEl.classList.toggle("all-done", allDone);
    this.checklistEl.innerHTML =
      `<div class="cl-head">${headInnerHtml}</div>` + `<div class="cl-list">${rowsHtml}</div>`;

    const toggleChecklist = () => {
      this.checklistCollapsed = !this.checklistCollapsed;
      this.sound.play("pop");
      this.blurActiveElement();
      this.lastChecklistSignature = "";
      this.syncChecklist();
    };

    this.checklistEl
      .querySelector<HTMLButtonElement>("#cl-toggle-btn")
      ?.addEventListener("click", toggleChecklist);
    this.checklistEl
      .querySelector<HTMLButtonElement>("#cl-pill-expand")
      ?.addEventListener("click", toggleChecklist);

    for (const btn of Array.from(
      this.checklistEl.querySelectorAll<HTMLButtonElement>(".cl-item:not(:disabled)"),
    )) {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.expIdx);
        if (!Number.isNaN(idx)) this.focusChecklistExperiment(idx);
      });
    }
  }

  private skillMarkup(skill: SkillConfig): string {
    if (skill.kind === "mash") {
      const dots = "<i></i>".repeat(skill.taps);
      return `<b>${skill.verb}</b><span class="taps">${dots}</span>`;
    }
    return `<b>${skill.verb}</b><span class="dial"><i style="left:${100 * skill.low}%;width:${
      100 * (skill.high - skill.low)
    }%"></i><u></u></span>`;
  }

  private updateSkillDom(st: StationState, skill: SkillConfig, label: HTMLElement): void {
    const t = `${Math.ceil(st.left)}s`;
    if (label.lastElementChild && label.lastElementChild.textContent !== t) {
      label.lastElementChild.textContent = t;
    }
    if (skill.kind === "mash") {
      if (label.dataset.step !== String(st.taps)) {
        label.querySelectorAll(".taps i").forEach((el, i) => {
          el.classList.toggle("on", i < st.taps);
        });
        label.dataset.step = String(st.taps);
      }
    } else {
      const value = computeSkillValue(st, skill);
      const needle = label.querySelector("u");
      if (needle) needle.style.left = `${100 * value}%`;
      label.classList.toggle("green", isInSkillZone(value, skill));
    }
  }

  private isAnalysisReady(st: StationState): boolean {
    if (!st.ready) return false;
    const rec =
      (st.activeRecipeId ? this.discipline.recipes[st.activeRecipeId] : undefined) ??
      this.discipline.recipes[st.out];
    return rec?.mode === "analysis";
  }

  private getContextualHint(st: StationState, hand: string): string {
    const spec = this.level.stations.find((s) => s.id === st.id);
    if (st.onFire) {
      if (st.fireKind === "metal") {
        return hand === SAND_ITEM_ID ? "[左键/Q/E] 撒沙灭火" : "金属火！需消防黄沙";
      }
      if (hand === EXTINGUISHER_ITEM_ID) return "[左键/Q] 喷射灭火";
      if (hand === SAND_ITEM_ID) return "[左键/Q/E] 撒沙灭火";
      return "需 CO₂ 灭火器或消防砂";
    }
    if (st.kind === "safety_control") {
      const safetyName = spec?.safetyLabel ?? spec?.label ?? "安全装置";
      return st.safetyEnabled ? `按 E 关闭${safetyName}` : `按 E 开启${safetyName}`;
    }
    if (st.kind === "sand_bucket") {
      if (hand === SAND_ITEM_ID) return "按 E 归位消防砂 · [左键/Q] 撒沙";
      if (st.stock <= 0) return "消防沙桶已空";
      return !hand ? "按 E 取用消防砂" : "需空手取用";
    }
    if (st.kind === "breaker") {
      if (this.world.powerOverload) return "[E] 复位超频";
      return hand ? "[F] 短路电网" : "电网正常";
    }
    if (st.kind === "source") {
      if (st.stock <= 0) return "[R] 补领试剂";
      if (hand && spec?.providesItem === hand) {
        return st.stock < st.maxStock ? "[E] 放回退库" : "货架已满";
      }
      return !hand ? "[E] 倒液取用" : "[F] 砸碎/抛投";
    }
    if (st.kind === "extinguisher") {
      if (hand === EXTINGUISHER_ITEM_ID) return "[E] 放回归位 · [左键/Q] 喷射";
      if (st.stock <= 0) return "已空 · 找回灭火器";
      return !hand ? "[E] 取灭火器" : "需空手取用";
    }
    if (st.kind === "deliver") {
      if (!hand) return "样品交付台";
      return this.level.products.includes(hand) ? "[E] 交付" : "[F] 乱扔";
    }
    if (st.kind === "bin") {
      return hand ? "[E] 弃置" : "废液回收";
    }
    if (st.kind === "tray") {
      if (st.stash) return !hand ? "[E] 取回" : "已有暂存";
      return hand ? "[E] 暂存" : "暂存台";
    }
    if (st.kind === "processor") {
      if (st.needsBalance) {
        return !hand ? "按 E 放入配平管并启动" : "需空手放入配平管";
      }
      if (st.ready) {
        return this.isAnalysisReady(st) ? "按 E 签收实验数据报告" : "[E] 取走样品";
      }
      if (st.input.length > 0) {
        const first = st.input[0] ?? "";
        const rec = Object.values(this.discipline.recipes).find(
          (r) => r.stationType === st.stationType && r.inputs.includes(first),
        );
        const missing = rec?.inputs.find((i) => !st.input.includes(i));
        const missingName = missing ? (this.discipline.items[missing]?.name ?? missing) : "";
        return hand ? "[E] 投入" : missingName ? `待加 ${missingName}` : "待投料";
      }
      return hand ? "[E] 投入" : "待投料";
    }
    return "";
  }

  private syncFpReticle(): void {
    if (!this.fpReticleEl) return;
    const show =
      this.world.mode === "running" &&
      this.renderer.getViewMode() === "first-person" &&
      !this.modal;
    this.fpReticleEl.hidden = !show;
    if (!show) {
      this.fpReticleEl.classList.remove("target-active");
      if (this.fpCaptionEl) this.fpCaptionEl.hidden = true;
      return;
    }
    const activePlayer =
      this.world.players.find((p) => p.id === this.world.activePlayerId) ?? this.world.players[0];
    const hand = activePlayer?.hand ?? "";
    const holdingExt = hand === EXTINGUISHER_ITEM_ID;
    const holdingSand = hand === SAND_ITEM_ID;
    const nearExtCabinet = Boolean(
      activePlayer?.nearestStation &&
      this.world.stations[activePlayer.nearestStation]?.kind === "extinguisher",
    );
    const nearSandBucket = Boolean(
      activePlayer?.nearestStation &&
      this.world.stations[activePlayer.nearestStation]?.kind === "sand_bucket",
    );
    const centerPick = this.lastAimPick ?? this.renderer.pickCenterScreen();
    const targetActive = Boolean(
      centerPick?.kind === "station" ||
      centerPick?.kind === "dropped" ||
      centerPick?.kind === "prop" ||
      this.lastPlacementPreview?.valid ||
      activePlayer?.nearestStation ||
      activePlayer?.nearestDroppedId !== null,
    );
    this.fpReticleEl.classList.toggle("target-active", targetActive);

    if (!this.fpCaptionEl) return;
    let caption = "";
    let toneClass = "";

    if (this.interactionMode === "inspect") {
      if (centerPick?.kind === "station") {
        const spec = this.level.stations.find((s) => s.id === centerPick.stationId);
        if (spec) {
          caption = `${spec.label} · [点击] 查看说明书`;
          toneClass = "caption-ok";
        }
      } else if (centerPick?.kind === "prop") {
        caption = `${centerPick.label} · [点击] 查看说明书`;
        toneClass = "caption-ok";
      }
    } else if (holdingExt) {
      const aimedStation =
        centerPick?.kind === "station" ? this.world.stations[centerPick.stationId] : undefined;
      const aimedSpec =
        centerPick?.kind === "station"
          ? this.level.stations.find((s) => s.id === centerPick.stationId)
          : undefined;
      if (aimedStation?.onFire && aimedSpec) {
        caption =
          aimedStation.fireKind === "metal"
            ? `${aimedSpec.label} 金属火 · CO₂ 无效！请换取消防黄沙`
            : `${aimedSpec.label} 着火中 · [左键/Q] 喷射灭火`;
        toneClass = "caption-warn";
      } else if (aimedStation?.kind === "extinguisher" || nearExtCabinet) {
        caption = "CO₂ 灭火器柜 · [E] 放回归位 · [左键/Q] 喷射";
        toneClass = "caption-ok";
      } else {
        caption = "[左键/Q] 喷射灭火/干冰 · [G] 放下 · [F] 抛掷";
        toneClass = this.lastPlacementPreview?.valid ? "caption-ok" : "";
      }
    } else if (holdingSand) {
      const aimedStation =
        centerPick?.kind === "station" ? this.world.stations[centerPick.stationId] : undefined;
      const aimedSpec =
        centerPick?.kind === "station"
          ? this.level.stations.find((s) => s.id === centerPick.stationId)
          : undefined;
      if (aimedStation?.onFire && aimedSpec) {
        caption = `${aimedSpec.label} 着火中 · [左键/Q/E] 撒沙覆盖灭火`;
        toneClass = "caption-warn";
      } else if (aimedStation?.kind === "sand_bucket" || nearSandBucket) {
        caption = "消防沙桶 · 按 E 归位消防砂 · [左键/Q] 撒沙";
        toneClass = "caption-ok";
      } else {
        caption = "消防黄沙 · [左键/Q] 覆盖灭火 · [G] 放下 · [F] 抛掷";
        toneClass = this.lastPlacementPreview?.valid ? "caption-ok" : "";
      }
    } else if (centerPick?.kind === "station") {
      const spec = this.level.stations.find((s) => s.id === centerPick.stationId);
      const st = this.world.stations[centerPick.stationId];
      if (spec && st) {
        if (st.onFire) {
          caption =
            st.fireKind === "metal"
              ? `${spec.label} 金属火 · 需消防黄沙覆盖灭火`
              : `${spec.label} 着火中 · 需 CO₂ 灭火器或消防黄沙`;
          toneClass = "caption-warn";
        } else if (st.kind === "safety_control") {
          const safetyName = spec.safetyLabel ?? spec.label;
          caption = `${safetyName} (${st.safetyEnabled ? "已开启" : "未开启"}) · 按 E ${st.safetyEnabled ? "关闭" : "开启"} · [I] 速查卡`;
          toneClass = st.safetyEnabled ? "caption-ok" : "caption-warn";
        } else if (st.kind === "sand_bucket") {
          const sandStatus =
            st.stock > 0 ? `余 ${st.stock}/${st.maxStock}` : `已空 0/${st.maxStock}`;
          const sandAction = st.stock > 0 ? "按 E 取用消防砂" : "沙桶已空";
          caption = `${spec.label} (${sandStatus}) · ${sandAction} · [I] 速查卡`;
          if (st.stock <= 0) toneClass = "caption-warn";
        } else if (st.kind === "source") {
          const stockLabel = st.stock <= 0 ? "已用完" : `余 ${st.stock}/${st.maxStock}`;
          const actionLabel =
            st.stock <= 0
              ? "[R] 补领"
              : hand && hand === spec.providesItem
                ? "[左键/E] 放回"
                : "[左键/E] 取用";
          caption = `${spec.label} (${stockLabel}) · ${actionLabel} · [I] 说明书`;
          if (st.stock <= 0) toneClass = "caption-warn";
        } else if (st.kind === "extinguisher") {
          const extStatus =
            st.stock > 0 ? `在柜 ${st.stock}/${st.maxStock}` : `已空 0/${st.maxStock}`;
          const extAction = st.stock > 0 ? "[左键/E] 取用" : "需找回场内灭火器";
          caption = `${spec.label} (${extStatus}) · ${extAction} · [I] 速查卡`;
          if (st.stock <= 0) toneClass = "caption-warn";
        } else if (st.kind === "processor" && st.needsBalance) {
          caption = `${spec.label} 待配平 · 按 E 放入配平管并启动`;
          toneClass = "caption-warn";
        } else if (st.kind === "processor" && st.ready) {
          caption = this.isAnalysisReady(st)
            ? `${spec.label} 检测完成 · 按 E 签收实验数据报告`
            : `${spec.label} 已完成 · [左键/E] 取走`;
          toneClass = "caption-ok";
        } else if (st.kind === "processor" && st.left > 0) {
          const skill = st.stationType ? this.discipline.stationSkills[st.stationType] : undefined;
          caption = `${spec.label} · ${skill ? `[左键/E] ${skill.verb}` : `处理中 ${Math.ceil(st.left)}s`} · [I] 速查卡`;
        } else if (st.kind === "processor" && !hand) {
          caption = `${spec.label} · [I] 速查卡`;
        } else {
          caption = `${spec.label} · [左键/E] 操作 · [I] 速查卡`;
        }
      }
    } else if (centerPick?.kind === "dropped") {
      const entry = this.world.droppedItems.find((d) => d.id === centerPick.droppedId);
      if (entry) {
        const name = entry.isExtinguisher
          ? "CO₂ 灭火器"
          : entry.item === SAND_ITEM_ID
            ? "消防黄沙"
            : (this.discipline.items[entry.item]?.name ?? entry.item);
        caption = `${name} · [左键/E] 拾取`;
        toneClass = "caption-ok";
      }
    } else if (centerPick?.kind === "prop") {
      const needsRinse =
        centerPick.manualId === "lab_sink" &&
        activePlayer &&
        (activePlayer.hp < activePlayer.maxHp ||
          activePlayer.burnTimer > 0 ||
          activePlayer.toxicTimer > 0);
      if (needsRinse) {
        caption = `${centerPick.label} · [左键/E] 立即冲洗解毒/回血 · [I] 速查卡`;
        toneClass = "caption-ok";
      } else {
        caption = `${centerPick.label} · [I] 速查卡`;
      }
    } else if (centerPick?.kind === "surface" && hand) {
      if (this.lastPlacementPreview?.valid) {
        caption = `${centerPick.onBench ? "台面放置/滑掷" : "地面精准放置"} · [G] 放置 · [F] 抛掷 · [R] 旋转`;
        toneClass = "caption-ok";
      } else {
        caption = centerPick.onBench
          ? "瞄准台面 · [F] 滑掷过桌 · 走近可 [G] 放置"
          : "走近一点可放置 (地面)";
        toneClass = "caption-warn";
      }
    }

    this.fpCaptionEl.hidden = !caption;
    if (caption) {
      if (this.fpCaptionEl.textContent !== caption) {
        this.fpCaptionEl.textContent = caption;
      }
      this.fpCaptionEl.className = toneClass ? `fp-caption ${toneClass}` : "fp-caption";
    }
  }

  private syncStations(): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const activePlayer =
      this.world.players.find((p) => p.id === this.world.activePlayerId) ?? this.world.players[0];
    const activeHand = activePlayer?.hand ?? "";

    for (const spot of this.spots.values()) {
      const { spec, el, label, restockBtn } = spot;
      const st = this.world.stations[spec.id];
      if (!st) continue;

      const isNearAny = this.world.players.some((p) => p.nearestStation === spec.id);
      const isOverloadedBreaker = st.kind === "breaker" && this.world.powerOverload;
      const isActiveOrReady = st.left > 0 || st.ready || st.needsBalance;
      const isDepletedSource = st.kind === "source" && st.stock <= 0;
      const shouldShow =
        this.world.mode === "running" &&
        (isNearAny || st.onFire || isActiveOrReady || isOverloadedBreaker || isDepletedSource);

      if (!shouldShow) {
        if (!spot.lastHidden) {
          el.hidden = true;
          spot.lastHidden = true;
        }
        continue;
      }

      restockBtn.hidden = !isDepletedSource;

      const skill = st.stationType ? this.discipline.stationSkills[st.stationType] : undefined;
      const assistPlayer = this.world.players.find((p) => canAssistStation(this.world, p, spec.id));
      const showSkill = Boolean(skill && assistPlayer);

      el.classList.toggle("near", isNearAny);
      el.classList.toggle("skill", showSkill);
      el.classList.toggle("fire", st.onFire);
      el.classList.toggle("overload", isOverloadedBreaker);
      el.classList.toggle("flash", st.flashUntil > this.world.elapsed);
      el.classList.toggle("busy", st.left > 0 && !showSkill);
      el.classList.toggle("ready", st.ready);
      el.classList.toggle("needs-balance", st.needsBalance);

      const pos = this.level.lab?.positions[spec.id];
      const height = spec.kind === "processor" ? 2.15 : spec.kind === "extinguisher" ? 2.05 : 1.75;
      const projected = pos ? this.renderer.projectWorldToScreen(pos[0], height, pos[1]) : null;
      const inSafeFrame =
        projected !== null &&
        projected.visible &&
        projected.x >= 56 &&
        projected.x <= vw - 56 &&
        projected.y >= 88 &&
        projected.y <= vh - 72;

      if (projected && inSafeFrame) {
        const minTop = projected.x < 340 ? 116 : 90;
        const sx = Math.round(projected.x);
        const sy = Math.round(Math.max(projected.y, minTop));
        if (spot.lastHidden) {
          el.hidden = false;
          spot.lastHidden = false;
        }
        if (sx !== spot.lastX || sy !== spot.lastY) {
          el.style.transform = `translate3d(${sx}px,${sy}px,0) translate(-50%,-100%)`;
          spot.lastX = sx;
          spot.lastY = sy;
        }
      } else if (!spot.lastHidden) {
        el.hidden = true;
        spot.lastHidden = true;
      }

      const safetySeconds =
        st.ready && this.level.burnoutSeconds && this.discipline.recipes[st.out]?.volatile
          ? Math.ceil(this.level.burnoutSeconds - st.burnTimer)
          : 0;
      el.classList.toggle("burn-warning", safetySeconds > 0 && safetySeconds <= 5);

      const contextHint = isNearAny ? this.getContextualHint(st, activeHand) : "";
      const stockKey =
        st.kind === "source" || st.kind === "sand_bucket" ? `${st.stock}/${st.maxStock}` : "";
      const analysisReady = this.isAnalysisReady(st);
      const flag = st.onFire
        ? `fire:${st.fireKind ?? "chemical"}:${isNearAny ? contextHint : ""}`
        : isOverloadedBreaker
          ? "overload"
          : showSkill
            ? "skill"
            : st.needsBalance
              ? `balance:${!activeHand ? "empty" : "busy"}`
              : st.left > 0
                ? "busy"
                : st.ready
                  ? `ready:${st.out}:${analysisReady ? "analysis" : "synth"}:${safetySeconds}`
                  : st.kind === "safety_control"
                    ? `safety:${st.safetyEnabled ? "on" : "off"}:${contextHint}`
                    : st.kind === "sand_bucket"
                      ? `sand:${stockKey}:${contextHint}`
                      : st.kind === "source"
                        ? `source:${stockKey}:${contextHint}`
                        : st.kind === "processor" && st.input.length > 0
                          ? `in:${st.input.join(",")}:${contextHint}`
                          : st.kind === "tray" && st.stash
                            ? `stash:${st.stash}:${contextHint}`
                            : `near:${contextHint}`;

      if (flag !== spot.lastFlag) {
        spot.lastFlag = flag;
        if (st.onFire) {
          const fireLabel = st.fireKind === "metal" ? "金属火情" : "着火中";
          label.innerHTML =
            `${svgIcon("flame")}<span>${fireLabel}</span>` +
            (isNearAny ? `<span class="spot-hint">${escapeHtml(contextHint)}</span>` : "");
        } else if (isOverloadedBreaker) {
          label.innerHTML = `${svgIcon("warning")}<span>电网过载</span><span class="spot-hint">[E] 复位</span>`;
        } else if (showSkill && skill) {
          label.innerHTML = `${this.skillMarkup(skill)}<small></small>`;
          label.dataset.step = "";
        } else if (st.needsBalance) {
          label.innerHTML =
            `<span class="spot-name">${escapeHtml(spec.label)}</span>` +
            `<span class="spot-hint">${!activeHand ? "按 E 放入配平管并启动" : "需空手配平"}</span>`;
        } else if (st.left > 0) {
          label.innerHTML = `<span class="spot-name">${escapeHtml(spec.label)}</span><span class="meter"><i></i></span><small></small>`;
        } else if (st.ready) {
          label.innerHTML = analysisReady
            ? `${itemImg(st.out, "mini")}<span>按 E 签收实验数据报告</span>`
            : `${itemImg(st.out, "mini")}<span>${
                safetySeconds ? `过热前 ${safetySeconds}s · 取走` : "完成 · 取走"
              }</span>`;
        } else if (st.kind === "safety_control") {
          const safetyName = spec.safetyLabel ?? spec.label;
          label.innerHTML =
            `<span class="spot-dot"></span><span>${escapeHtml(safetyName)}</span>` +
            `<span class="spot-safety ${st.safetyEnabled ? "on" : "off"}">${st.safetyEnabled ? "已开启" : "未开启"}</span>` +
            (contextHint ? `<span class="spot-hint">${escapeHtml(contextHint)}</span>` : "");
        } else if (st.kind === "sand_bucket") {
          const stockCls = st.stock <= 0 ? " empty" : st.stock <= 1 ? " low" : "";
          const stockText =
            st.stock <= 0 ? `已空 0/${st.maxStock}` : `余 ${st.stock}/${st.maxStock}`;
          label.innerHTML =
            `<span class="spot-dot"></span><span>${escapeHtml(spec.label)}</span>` +
            `<span class="spot-stock${stockCls}">${stockText}</span>` +
            (contextHint ? `<span class="spot-hint">${escapeHtml(contextHint)}</span>` : "");
        } else if (st.kind === "source") {
          const stockCls = st.stock <= 0 ? " empty" : st.stock <= 1 ? " low" : "";
          const stockText =
            st.stock <= 0 ? `已用完 0/${st.maxStock}` : `余 ${st.stock}/${st.maxStock}`;
          label.innerHTML =
            `<span class="spot-dot"></span><span>${escapeHtml(spec.label)}</span>` +
            `<span class="spot-stock${stockCls}">${stockText}</span>` +
            (contextHint ? `<span class="spot-hint">${escapeHtml(contextHint)}</span>` : "");
        } else if (st.kind === "processor" && st.input.length > 0) {
          const first = st.input[0] ?? "";
          label.innerHTML =
            `${itemImg(first, "mini")}<span>${escapeHtml(spec.label)}</span>` +
            (contextHint ? `<span class="spot-hint">${escapeHtml(contextHint)}</span>` : "");
        } else if (st.kind === "tray" && st.stash) {
          label.innerHTML =
            `${itemImg(st.stash, "mini")}<span>${escapeHtml(spec.label)}</span>` +
            (contextHint ? `<span class="spot-hint">${escapeHtml(contextHint)}</span>` : "");
        } else {
          label.innerHTML =
            `<span class="spot-dot"></span><span>${escapeHtml(spec.label)}</span>` +
            (contextHint ? `<span class="spot-hint">${escapeHtml(contextHint)}</span>` : "");
        }
      }

      if (!showSkill) label.classList.remove("green");
      if (showSkill && skill) {
        this.updateSkillDom(st, skill, label);
      } else if (st.left > 0 && st.duration > 0) {
        const fill = label.querySelector("i");
        if (fill) {
          const pct = Math.max(0, Math.min(1, 1 - st.left / st.duration));
          fill.style.transform = `scaleX(${pct.toFixed(3)})`;
        }
        const txt = `${Math.ceil(st.left)}s`;
        if (label.lastElementChild && label.lastElementChild.textContent !== txt) {
          label.lastElementChild.textContent = txt;
        }
      }
    }

    // Floating dark-graphite proximity pill above the nearest dropped item when empty-handed
    if (this.droppedSpotEl && this.droppedSpotLabelEl) {
      const nearestDropped =
        this.world.mode === "running" &&
        activePlayer &&
        !activePlayer.hand &&
        activePlayer.nearestDroppedId !== null
          ? this.world.droppedItems.find((d) => d.id === activePlayer.nearestDroppedId)
          : undefined;

      if (!nearestDropped) {
        if (!this.lastDroppedHidden) {
          this.droppedSpotEl.hidden = true;
          this.lastDroppedHidden = true;
        }
      } else {
        const projected = this.renderer.projectWorldToScreen(
          nearestDropped.x,
          nearestDropped.z + 0.55,
          nearestDropped.y,
        );
        const inSafeFrame =
          projected !== null &&
          projected.visible &&
          projected.x >= 56 &&
          projected.x <= vw - 56 &&
          projected.y >= 88 &&
          projected.y <= vh - 72;

        if (projected && inSafeFrame) {
          const sx = Math.round(projected.x);
          const sy = Math.round(Math.max(projected.y, 90));
          const itemLabel = nearestDropped.isExtinguisher
            ? "CO₂ 灭火器"
            : nearestDropped.item === SAND_ITEM_ID
              ? "消防黄沙"
              : (this.discipline.items[nearestDropped.item]?.name ?? nearestDropped.item);
          const dropKey = `${nearestDropped.id}:${nearestDropped.item}`;
          if (dropKey !== this.lastDroppedKey) {
            this.lastDroppedKey = dropKey;
            const iconHtml = nearestDropped.isExtinguisher
              ? svgIcon("extinguisher")
              : itemImg(nearestDropped.item, "mini");
            this.droppedSpotLabelEl.innerHTML =
              `${iconHtml}<span>${escapeHtml(itemLabel)}</span>` +
              `<span class="spot-hint">[E] 拾取</span>`;
          }
          if (this.lastDroppedHidden) {
            this.droppedSpotEl.hidden = false;
            this.lastDroppedHidden = false;
          }
          if (sx !== this.lastDroppedX || sy !== this.lastDroppedY) {
            this.droppedSpotEl.style.transform = `translate3d(${sx}px,${sy}px,0) translate(-50%,-100%)`;
            this.lastDroppedX = sx;
            this.lastDroppedY = sy;
          }
        } else if (!this.lastDroppedHidden) {
          this.droppedSpotEl.hidden = true;
          this.lastDroppedHidden = true;
        }
      }
    }

    this.syncFpReticle();
  }

  private syncHud(_dt: number): void {
    // 0-5★ Safety Alert HUD & Incident Counter
    const incidentCount = this.world.incidents.length;
    if (this.lastIncidentCount !== incidentCount) {
      this.lastIncidentCount = incidentCount;
      this.alertIncidentsEl.textContent = `${incidentCount} 起`;
    }

    if (this.lastAlertLevel !== this.world.alertLevel) {
      this.lastAlertLevel = this.world.alertLevel;
      this.alertStarsEl.innerHTML = alertStarsHtml(this.world.alertLevel);
      this.alertStarsEl.setAttribute("aria-label", `警戒等级 ${this.world.alertLevel} 星`);
      this.alertLabelEl.textContent =
        this.world.alertLevel >= 5
          ? "全舱封锁"
          : this.world.alertLevel >= 3
            ? "高危警报"
            : this.world.alertLevel >= 2
              ? "安全警告"
              : "警报";
      this.alertBoxEl.classList.toggle(
        "alert-mid",
        this.world.alertLevel >= 1 && this.world.alertLevel <= 2,
      );
      this.alertBoxEl.classList.toggle(
        "alert-high",
        this.world.alertLevel >= 3 && this.world.alertLevel < 5,
      );
      this.alertBoxEl.classList.toggle("alert-lockdown", this.world.alertLevel >= 5);
      this.alertVignetteEl.classList.toggle("alert-high", this.world.alertLevel >= 3);
      this.alertVignetteEl.classList.toggle("alert-lockdown", this.world.alertLevel >= 5);
    }

    // Current Room Indicator Pill (gracefully hides if level.lab?.rooms is absent)
    const activePlayer =
      this.world.players.find((p) => p.id === this.world.activePlayerId) ?? this.world.players[0];
    if (this.roomPillEl) {
      const rooms = this.level.lab?.rooms;
      const roomKey =
        this.world.mode === "running" && rooms && rooms.length > 0
          ? (activePlayer?.currentRoomId ?? "")
          : "";
      if (this.lastRoomId !== roomKey) {
        this.lastRoomId = roomKey;
        const room = roomKey && rooms ? rooms.find((r) => r.id === roomKey) : undefined;
        if (room) {
          this.roomPillEl.textContent = `📍 ${room.name}`;
          this.roomPillEl.className = room.ambientHazard ? `room-hazard-${room.ambientHazard}` : "";
          this.roomPillEl.hidden = false;
        } else {
          this.roomPillEl.hidden = true;
          this.roomPillEl.className = "";
          this.roomPillEl.textContent = "";
        }
      }
    }

    // Integrity / Cleanliness meter
    const integrityInt = Math.max(0, Math.min(100, Math.round(this.world.integrity)));
    if (this.lastIntegrity !== integrityInt) {
      this.lastIntegrity = integrityInt;
      this.integrityValueEl.textContent = `${integrityInt}%`;
      this.integrityFillEl.style.transform = `scaleX(${(integrityInt / 100).toFixed(3)})`;
      this.integrityBoxEl.classList.toggle("warn", integrityInt < 70 && integrityInt >= 35);
      this.integrityBoxEl.classList.toggle("danger", integrityInt < 35);
    }

    // Player HP + Burn/Toxic Status HUD
    if (activePlayer && this.hpBoxEl && this.hpValueEl && this.hpFillEl && this.hpStatusEl) {
      const hpInt = Math.max(0, Math.min(activePlayer.maxHp, Math.ceil(activePlayer.hp)));
      if (this.lastHpInt !== hpInt) {
        this.lastHpInt = hpInt;
        this.hpValueEl.textContent = String(hpInt);
        const ratio = activePlayer.maxHp > 0 ? hpInt / activePlayer.maxHp : 1;
        this.hpFillEl.style.transform = `scaleX(${ratio.toFixed(3)})`;
        this.hpBoxEl.classList.toggle("warn", hpInt < 60 && hpInt >= 30);
        this.hpBoxEl.classList.toggle("danger", hpInt < 30);
      }
      const statusKey =
        activePlayer.burnTimer > 0 && activePlayer.toxicTimer > 0
          ? "both"
          : activePlayer.burnTimer > 0
            ? "burn"
            : activePlayer.toxicTimer > 0
              ? "toxic"
              : "";
      if (this.lastHpStatus !== statusKey) {
        this.lastHpStatus = statusKey;
        if (!statusKey) {
          this.hpStatusEl.hidden = true;
          this.hpStatusEl.className = "hp-status";
          this.hpStatusEl.textContent = "";
        } else {
          this.hpStatusEl.hidden = false;
          this.hpStatusEl.className = statusKey === "toxic" ? "hp-status toxic" : "hp-status burn";
          this.hpStatusEl.textContent =
            statusKey === "both" ? "🔥☣ 灼烧/中毒" : statusKey === "burn" ? "🔥 灼烧" : "☣ 中毒";
        }
      }
    }

    // Bay-specific status pill
    let statusText = "";
    let statusClass = "";
    if (this.world.mode === "running") {
      if (this.world.powerOverload) {
        statusText = "⚡ 电网过载 · 仪器降速 50% · 可按中控电闸复位";
        statusClass = "overload";
      } else if (this.world.overclockUntil > this.world.elapsed) {
        const left = Math.ceil(this.world.overclockUntil - this.world.elapsed);
        statusText = `⚡ 全舱超频 1.5x · ${left}s`;
        statusClass = "overclock";
      } else if (this.world.robotTransfer) {
        statusText = "🤖 中央机械臂正在协同传料...";
        statusClass = "overclock";
      } else if (
        activePlayer &&
        this.level.hotQuenchBonus &&
        activePlayer.hand === this.level.hotQuenchBonus.hotItem &&
        activePlayer.handFreshUntil > this.world.elapsed
      ) {
        const left = Math.ceil(activePlayer.handFreshUntil - this.world.elapsed);
        statusText = `🔥 陶瓷红温 ${left}s · 急冷入杜瓦可触发快速结晶`;
        statusClass = "hot";
      } else if (activePlayer && activePlayer.hasteUntil > this.world.elapsed) {
        const left = Math.ceil(activePlayer.hasteUntil - this.world.elapsed);
        statusText = `💨 无菌风淋加速 · ${left}s`;
        statusClass = "haste";
      } else if (
        activePlayer &&
        this.level.freshnessBonus &&
        activePlayer.handFreshUntil > this.world.elapsed &&
        this.level.freshnessBonus.items.includes(activePlayer.hand)
      ) {
        const left = Math.ceil(activePlayer.handFreshUntil - this.world.elapsed);
        statusText = `🧬 活体冷链保鲜 ${left}s`;
        statusClass = "haste";
      } else if (activePlayer?.onIce) {
        statusText = "❄ 液氮冰面漂移区";
        statusClass = "ice";
      }
    }
    this.bayStatusEl.hidden = !statusText;
    if (statusText) {
      if (this.bayStatusEl.textContent !== statusText) this.bayStatusEl.textContent = statusText;
      this.bayStatusEl.className = statusClass;
    }

    // Medical Treatment Recovery Overlay (supports active player or downed P2 in co-op)
    const recoveringPlayer =
      activePlayer && activePlayer.recoveringTimer > 0
        ? activePlayer
        : this.world.players.find((p) => p.recoveringTimer > 0);
    if (this.recoveryOverlayEl && this.world.mode === "running" && recoveringPlayer) {
      if (!this.recoveryTitleEl) {
        this.recoveryOverlayEl.innerHTML =
          `<div class="ro-head">` +
          `<span class="ro-kicker">EMERGENCY MEDICAL TREATMENT</span>` +
          `<span class="ro-timer"></span>` +
          `</div>` +
          `<div class="ro-title"></div>` +
          `<div class="ro-track"><i class="ro-fill"></i></div>` +
          `<div class="ro-foot">` +
          `<span class="ro-hp"></span>` +
          `<span class="ro-pct"></span>` +
          `</div>`;
        this.recoveryTitleEl = this.recoveryOverlayEl.querySelector(".ro-title");
        this.recoveryTimerEl = this.recoveryOverlayEl.querySelector(".ro-timer");
        this.recoveryPctEl = this.recoveryOverlayEl.querySelector(".ro-pct");
        this.recoveryFillEl = this.recoveryOverlayEl.querySelector(".ro-fill");
        this.recoveryHpEl = this.recoveryOverlayEl.querySelector(".ro-hp");
      }

      const reason = recoveringPlayer.recoveringReason === "toxic" ? "toxic" : "burn";
      const playerTag =
        this.world.players.length > 1 ? `${recoveringPlayer.id.toUpperCase()} · ` : "";
      const titleKey = `${playerTag}${reason}`;
      if (this.lastRecoveryReason !== titleKey) {
        this.lastRecoveryReason = titleKey;
        this.recoveryOverlayEl.classList.toggle("reason-burn", reason === "burn");
        this.recoveryOverlayEl.classList.toggle("reason-toxic", reason === "toxic");
        if (this.recoveryTitleEl) {
          this.recoveryTitleEl.textContent =
            reason === "toxic"
              ? `🏥 ${playerTag}化学中毒 · 紧急救治中`
              : `🏥 ${playerTag}严重烧伤 · 紧急救治中`;
        }
      }

      const duration =
        recoveringPlayer.recoveringDuration > 0 ? recoveringPlayer.recoveringDuration : 2.8;
      const progress = Math.max(0, Math.min(1, 1 - recoveringPlayer.recoveringTimer / duration));
      const timerText = `${Math.max(0, recoveringPlayer.recoveringTimer).toFixed(1)}s`;
      const pctText = `${Math.round(progress * 100)}%`;
      const hpText = `生命恢复中 ${Math.max(0, Math.min(recoveringPlayer.maxHp, Math.round(recoveringPlayer.hp)))}/${recoveringPlayer.maxHp}`;

      if (this.recoveryTimerEl && this.recoveryTimerEl.textContent !== timerText) {
        this.recoveryTimerEl.textContent = timerText;
      }
      if (this.recoveryPctEl && this.recoveryPctEl.textContent !== pctText) {
        this.recoveryPctEl.textContent = pctText;
      }
      if (this.recoveryHpEl && this.recoveryHpEl.textContent !== hpText) {
        this.recoveryHpEl.textContent = hpText;
      }
      if (this.recoveryFillEl) {
        this.recoveryFillEl.style.transform = `scaleX(${progress.toFixed(4)})`;
      }
      if (!this.recoveryVisible) {
        this.recoveryOverlayEl.hidden = false;
        this.recoveryVisible = true;
      }
    } else {
      this.hideRecoveryOverlay();
    }

    // Concise bottom contextual tip pill
    const showMsg = this.world.message.until > this.world.elapsed;
    const nearestDropped =
      activePlayer && !activePlayer.hand && activePlayer.nearestDroppedId !== null
        ? this.world.droppedItems.find((d) => d.id === activePlayer.nearestDroppedId)
        : undefined;
    const holdingHand = activePlayer?.hand ?? "";
    const holdingExt = holdingHand === EXTINGUISHER_ITEM_ID;
    const holdingSand = holdingHand === SAND_ITEM_ID;
    const nearExtCabinet = Boolean(
      activePlayer?.nearestStation &&
      this.world.stations[activePlayer.nearestStation]?.kind === "extinguisher",
    );
    const nearSandBucket = Boolean(
      activePlayer?.nearestStation &&
      this.world.stations[activePlayer.nearestStation]?.kind === "sand_bucket",
    );

    let tipKey: string;
    let tipHtml: string;
    if (showMsg) {
      tipKey = `msg:${this.world.message.text}`;
      tipHtml = escapeHtml(this.world.message.text);
    } else if (holdingExt && nearExtCabinet) {
      tipKey = "ext:cabinet";
      tipHtml =
        `${svgIcon("extinguisher")}CO₂ 灭火器柜 · ` +
        `<kbd>E</kbd> 放回归位 · <kbd>左键</kbd>/<kbd>Q</kbd> 喷射`;
    } else if (holdingSand && nearSandBucket) {
      tipKey = "sand:bucket";
      tipHtml = `消防沙桶 · <kbd>E</kbd> 归位消防砂 · <kbd>左键</kbd>/<kbd>Q</kbd> 撒沙灭火`;
    } else if (nearestDropped) {
      const dropName = nearestDropped.isExtinguisher
        ? "CO₂ 灭火器"
        : nearestDropped.item === SAND_ITEM_ID
          ? "消防黄沙"
          : (this.discipline.items[nearestDropped.item]?.name ?? nearestDropped.item);
      const surface = nearestDropped.onBench ? "台面上的" : "地上的";
      const iconHtml = nearestDropped.isExtinguisher
        ? svgIcon("extinguisher")
        : itemImg(nearestDropped.item);
      tipKey = `drop:${nearestDropped.id}:${nearestDropped.onBench ? "b" : "f"}`;
      tipHtml = `${iconHtml}按 <kbd>E</kbd> 拾取${surface} ${escapeHtml(dropName)}`;
    } else {
      const guideText =
        this.world.guidance.text ||
        (this.world.researchCompleted
          ? "全部实验已完成 · 按 F 抛掷砸瓶、G 随地放下或取灭火器自由探索，随时点「结算报告」"
          : "自由探索中 · 按 E 互动、空格跳跃攀爬、G 精准放置、F 抛掷");
      const handHintsHtml = holdingHand
        ? holdingExt
          ? `<span class="tip-keys"><kbd>左键/Q</kbd> 喷射灭火/干冰 · <kbd>G</kbd> 放下 · <kbd>F</kbd> 抛掷</span>`
          : holdingSand
            ? `<span class="tip-keys"><kbd>左键/Q</kbd> 撒沙覆盖灭火 · <kbd>G</kbd> 放下 · <kbd>F</kbd> 抛掷</span>`
            : `<span class="tip-keys"><kbd>E</kbd> 互动 · <kbd>G</kbd> 精准放置 · <kbd>R</kbd> 旋转 · <kbd>F</kbd> 抛掷</span>`
        : "";
      tipKey = `guide:${this.world.guidance.iconKey}:${holdingHand}:${guideText}`;
      tipHtml =
        `${this.world.guidance.iconKey ? itemImg(this.world.guidance.iconKey) : ""}` +
        `${escapeHtml(guideText)}${handHintsHtml}`;
    }

    if (this.tipEl.dataset.info !== tipKey) {
      this.tipEl.dataset.info = tipKey;
      this.tipEl.innerHTML = tipHtml;
    }
    this.tipEl.className = showMsg ? this.world.message.tone : "";
  }

  private showPanel(
    type: "help" | "pause" | "end" | "progress",
    options?: { saveStatusText?: string; saveStatusError?: boolean },
  ): void {
    if (type === "pause" && this.world.mode !== "running") return;
    this.exitPointerLock();
    this.setInteractionMode("play");
    this.pendingUseTool = false;
    this.renderer.setPlacementPreview(null);
    this.setHudHidden(false);
    this.hideRecoveryOverlay();
    this.modal = type;
    this.sound.setPaused(type === "pause");
    this.syncFpReticle();
    this.input.setEnabled(false);
    this.pointerHoldId = null;
    this.pointerHoldPlayerId = null;
    this.fpMouseHoldPlayerId = null;
    for (const p of this.world.players) p.holdingHeatStation = null;

    this.panelEl.classList.toggle("manual", type === "help" || type === "progress");
    this.panelEl.classList.toggle("end-panel", type === "end");
    this.shadeEl.hidden = false;

    const closeBtn = `<button class="round close" aria-label="关闭" id="close">${svgIcon("close")}</button>`;
    let html = "";

    if (type === "progress") {
      const allHazards = Object.values(DISCIPLINES).flatMap((d) => d.hazards);
      const discoveredSet = new Set([
        ...this.save.discoveredAccidents,
        ...this.world.discoveredAccidents,
      ]);
      const completedBays = this.completedBayCount();
      const highestAlert = LEVELS.reduce(
        (max, lvl) => Math.max(max, this.save.levels[lvl.id]?.maxAlertLevel ?? 0),
        0,
      );

      const cards = LEVELS.map((lvl) => {
        const p = this.save.levels[lvl.id];
        const done = Boolean(p?.researchCompleted);
        const maxAlert = p?.maxAlertLevel ?? 0;
        return (
          `<button class="sf-progress-card" data-jump-bay="${lvl.id}">` +
          `<div class="sf-bay-head"><em>BAY ${lvl.code}</em><span class="sf-badge ${
            done ? "sf-badge-done" : "sf-badge-idle"
          }">${done ? "✓ 已结题" : "未结题"}</span></div>` +
          `<strong>${escapeHtml(lvl.title)}</strong>` +
          `<small>${done ? "科研已结题" : "待结题"} · 最高警戒 ${maxAlert}★</small>` +
          `</button>`
        );
      }).join("");

      const hazardPills = allHazards
        .map((h) => {
          const seen = discoveredSet.has(h.id);
          return `<span class="sf-hazard-pill${seen ? " seen" : ""}" title="${escapeHtml(
            seen ? `${h.name}：${h.scienceNote}` : "尚未触发的科学事故（试试投错试剂或过热！）",
          )}">${seen ? escapeHtml(h.name) : "？？？"}</span>`;
        })
        .join("");

      html =
        `<div class="panel-header">` +
        `${closeBtn}<div class="sf-verdict-eyebrow">CAMPAIGN ARCHIVE · 4 BAYS</div>` +
        `<h2>实验舱档案与事故图鉴</h2>` +
        `</div>` +
        `<div class="panel-body">` +
        `<div class="archive-kpis">` +
        `<div class="archive-kpi"><small>科研结题状态</small><b>${completedBays}/${LEVELS.length} 舱结题</b></div>` +
        `<div class="archive-kpi alert"><small>最高警戒纪录</small><b>${highestAlert}★</b></div>` +
        `<div class="archive-kpi"><small>已发现科学事故</small><b>${discoveredSet.size}/${allHazards.length} 项</b></div>` +
        `</div>` +
        `<div class="sf-progress-grid">${cards}</div>` +
        `<div class="sf-safety-box"><strong>已解锁科学事故图鉴（悬停查看原理）</strong><div class="sf-hazard-pills">${hazardPills}</div></div>` +
        `<div class="sf-save-io">` +
        `<strong>存档迁移（导出 / 导入 Base64 存档码）</strong>` +
        `<textarea id="save-code-box" placeholder="点击「导出存档码」生成，或粘贴已有存档码后点击「导入存档」"></textarea>` +
        `<div class="sf-save-io-row">` +
        `<button class="secondary" id="export-save">导出存档码</button>` +
        `<button class="secondary" id="import-save">导入存档</button>` +
        `<span class="sf-save-status" id="save-io-status"></span>` +
        `</div></div>` +
        `</div>` +
        `<div class="panel-footer"><div class="panel-actions"><button class="primary" id="return">${svgIcon("check")}关闭</button></div></div>`;
    } else if (type === "help") {
      const discovered = new Set([
        ...this.save.discoveredAccidents,
        ...this.world.discoveredAccidents,
      ]);
      const safetyList = this.discipline.hazards
        .map((h) => {
          const seen = discovered.has(h.id);
          return `<span class="sf-hazard-pill${seen ? " seen" : ""}" title="${escapeHtml(h.scienceNote)}">${escapeHtml(h.name)}</span>`;
        })
        .join("");

      const safetyDesc =
        this.discipline.safetySummary ??
        "按实验清单完成 5 项精密合成，或故意错投试剂、拉爆温压、按 F 砸碎器皿、拿 CO₂ 灭火器乱喷制造实验室灾难！";

      html =
        `<div class="panel-header">` +
        `${closeBtn}<div class="sf-verdict-eyebrow">LAB MANUAL · BAY ${this.level.code}</div>` +
        `<h2>${escapeHtml(this.level.title)} · 自由沙盒手册</h2>` +
        `</div>` +
        `<div class="panel-body">` +
        `<p class="manual-lead">第一人称沉浸沙盒，无倒计时压迫：从容完成 <b>5 项精密实验</b>，或随时放飞把实验室掀翻。</p>` +
        `<div class="manual-controls-grid">` +
        `<div class="manual-key-item span-2"><kbd>左键</kbd><span>锁定鼠标环顾与互动（持灭火器时直接喷射，不误放回），右键抛掷，<kbd>Esc</kbd> 解锁</span></div>` +
        `<div class="manual-key-item"><kbd>空格</kbd><span>跳跃与攀爬实验台</span></div>` +
        `<div class="manual-key-item"><kbd>E</kbd><span>交互 / 开关安全阀 / 离心配平 / 签收数据 / 拾取</span></div>` +
        `<div class="manual-key-item"><kbd>左键 / Q</kbd><span>使用手持工具（喷射 CO₂ 灭火器或撒消防黄沙）</span></div>` +
        `<div class="manual-key-item"><kbd>WASD / Shift</kbd><span>自由移动 / 冲刺</span></div>` +
        `<div class="manual-key-item"><kbd>G / R</kbd><span>精准放置与旋转角度 / 补领耗尽试剂</span></div>` +
        `<div class="manual-key-item"><kbd>F / 右键</kbd><span>抛掷与桌面滑行（瞄准台面划过桌面）</span></div>` +
        `<div class="manual-key-item"><kbd>I</kbd><span>切换检视模式 / 查看仪器速查卡</span></div>` +
        `<div class="manual-key-item"><kbd>V</kbd><span>切换第一人称 / 全局俯视</span></div>` +
        `<div class="manual-key-item"><kbd>水槽</kbd><span>灼烧/中毒时靠近点击或按 E 冲洗回血</span></div>` +
        `<div class="manual-key-item"><kbd>P / C</kbd><span>纯净视角隐藏界面 / 截取纯净 PNG</span></div>` +
        `</div>` +
        `<p class="manual-lead"><b>限量配给与生命值：</b>试剂台初始 6 瓶，全舱仅配 1 支 CO₂ 灭火器（空柜须先找回场内灭火器）；靠近火源会灼烧、踩入毒液或久持毒物会中毒扣血，可前往门口水槽冲洗恢复。</p>` +
        `<div class="sf-manual-list">` +
        this.level.products
          .map((p) => {
            const r = this.discipline.recipes[p];
            const name = this.discipline.items[p]?.name ?? p;
            return `<div class="entry" style="--tint:${r?.color ?? "#157a6c"}">${itemImg(p)}<div><h3>${escapeHtml(name)}</h3><p>${escapeHtml(
              r?.how ?? "",
            )}</p><small>${escapeHtml(r?.why ?? "")}</small></div></div>`;
          })
          .join("") +
        `</div>` +
        `<div class="sf-safety-box"><strong>科学事故与破坏机制（悬停查看原理）</strong><p>${escapeHtml(safetyDesc)}</p><div class="sf-hazard-pills">${safetyList}</div></div>` +
        `</div>` +
        `<div class="panel-footer"><div class="panel-actions"><button class="primary" id="return">${svgIcon("check")}知道了</button></div></div>`;
    } else if (type === "pause") {
      const doneCount = this.world.experiments.filter((e) => e.completed).length;
      const integrityName = this.level.disciplineId === "bio" ? "洁净度" : "完好度";
      html =
        `${closeBtn}<div class="sf-verdict-eyebrow">SESSION PAUSED · BAY ${this.level.code}</div>` +
        `<h2>实验暂停</h2>` +
        `<p>${escapeHtml(this.level.title)} · 已完成 <b>${doneCount}/${this.world.experiments.length}</b> 项实验 · 当前警戒 <b>${this.world.alertLevel}★</b>（${integrityName} ${Math.round(this.world.integrity)}%） · 用时 ${formatTime(this.world.elapsed)}</p>` +
        `<div class="panel-actions">` +
        `<button class="primary" id="return">${svgIcon("play")}继续游玩</button>` +
        `<button class="secondary" id="pause-report">查看结算报告</button>` +
        `<button class="secondary" id="replay">${svgIcon("redo")}重置实验舱</button>` +
        `<button class="secondary" id="to-showcase">返回 3D 展厅</button>` +
        `</div>`;
    } else {
      html = renderEndReportHtml(this.world, this.level, this.discipline);
    }

    this.panelEl.innerHTML = html;
    this.panelEl
      .querySelector<HTMLButtonElement>("#return")
      ?.addEventListener("click", () => this.closePanel());
    this.panelEl
      .querySelector<HTMLButtonElement>("#close")
      ?.addEventListener("click", () => this.closePanel());
    this.panelEl
      .querySelector<HTMLButtonElement>("#pause-report")
      ?.addEventListener("click", () => {
        this.closePanel();
        const events: SimEvent[] = [];
        finishSession(this.world, this.level, events);
        this.handleEvents(events);
      });
    this.panelEl.querySelector<HTMLButtonElement>("#replay")?.addEventListener("click", () => {
      this.resetRound();
      this.beginPlaying();
    });
    this.panelEl.querySelector<HTMLButtonElement>("#to-showcase")?.addEventListener("click", () => {
      this.resetRound();
    });
    const nextBayBtn = this.panelEl.querySelector<HTMLButtonElement>("#next-bay");
    if (nextBayBtn) {
      nextBayBtn.disabled = this.baySwitchDisabled;
      nextBayBtn.addEventListener("click", () => {
        if (this.baySwitchDisabled) return;
        const currentIdx = LEVELS.findIndex((l) => l.id === this.level.id);
        const nextLevel = LEVELS[(currentIdx + 1) % LEVELS.length];
        if (nextLevel) {
          this.setBaySwitchDisabled(true);
          this.sound.play("pop");
          this.hooks.onSelectLevel(nextLevel.id, false);
        }
      });
    }
    for (const card of Array.from(
      this.panelEl.querySelectorAll<HTMLButtonElement>("[data-jump-bay]"),
    )) {
      card.disabled = this.baySwitchDisabled;
      card.addEventListener("click", () => {
        const bayId = card.dataset.jumpBay;
        if (!bayId) return;
        if (bayId === this.level.id) {
          this.sound.play("pop");
          this.closePanel();
          return;
        }
        if (this.baySwitchDisabled) return;
        this.setBaySwitchDisabled(true);
        this.sound.play("pop");
        this.hooks.onSelectLevel(bayId, false);
      });
    }
    const saveBox = this.panelEl.querySelector<HTMLTextAreaElement>("#save-code-box");
    const saveStatus = this.panelEl.querySelector<HTMLElement>("#save-io-status");
    if (saveStatus && options?.saveStatusText) {
      saveStatus.textContent = options.saveStatusText;
      saveStatus.classList.toggle("error", Boolean(options.saveStatusError));
    }
    this.panelEl.querySelector<HTMLButtonElement>("#export-save")?.addEventListener("click", () => {
      if (!saveBox) return;
      const code = exportSaveCode(this.save);
      saveBox.value = code;
      saveBox.select();
      void navigator.clipboard?.writeText(code).catch(() => {});
      if (saveStatus) {
        saveStatus.classList.remove("error");
        saveStatus.textContent = "已生成存档码（已尝试复制到剪贴板）";
      }
    });
    this.panelEl.querySelector<HTMLButtonElement>("#import-save")?.addEventListener("click", () => {
      if (!saveBox) return;
      const parsed = importSaveCode(saveBox.value);
      if (!parsed) {
        if (saveStatus) {
          saveStatus.classList.add("error");
          saveStatus.textContent = "存档码格式无效，请检查后重试";
        }
        this.sound.play("bad");
        return;
      }
      this.save = parsed;
      this.hooks.onSaveUpdated(parsed);
      this.sound.setMuted(parsed.muted);
      this.updateSoundButton();
      this.input.setControlMode(parsed.controlMode);
      if (this.world.mode === "ready") {
        this.resetRound();
      }
      this.syncShowcaseUi?.();
      this.showPanel("progress", {
        saveStatusText: "存档已导入，档案与设置已同步！",
        saveStatusError: false,
      });
      this.sound.play("ok");
    });
  }

  private closePanel(): void {
    this.modal = "";
    this.sound.setPaused(false);
    this.shadeEl.hidden = true;
    this.panelEl.classList.remove("end-panel", "manual");
    this.panelEl.replaceChildren();
    this.blurActiveElement();
    this.input.setEnabled(true);
    this.syncFpReticle();
  }
}
