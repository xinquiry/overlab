import type { PlacementTarget, PlayerState, StationState, Vec2 } from "../engine/types.ts";
import type { PickResult3D } from "../render/pickTypes.ts";

export type InteractionMode = "play" | "inspect";

export interface ShowcaseClickCallbacks {
  onToggleStationManual: (stationId: string) => void;
  onTogglePropManual: (manualId: string, label: string, anchor: Vec2) => void;
  onCloseManual: () => void;
}

export interface OrbitClickContext {
  hasHand: boolean;
  needsRinse: boolean;
  isManualOpen: boolean;
}

export interface OrbitClickCallbacks {
  onToggleStationManual: (stationId: string) => void;
  onTogglePropManual: (manualId: string, label: string, anchor: Vec2) => void;
  onCloseManual: () => void;
  onRinseSink: (anchor: Vec2) => void;
  onPickupDroppedById: (droppedId: number, point: Vec2) => void;
  onCommandGoToStation: (stationId: string) => void;
  /** Returns true when placement succeeded and consumed the click */
  onPlaceOnBench: (pick: Extract<NonNullable<PickResult3D>, { kind: "surface" }>) => boolean;
  onWalkToFloor: (point: Vec2) => void;
}

export interface UnlockedFpClickContext {
  isManualOpen: boolean;
}

export interface UnlockedFpClickCallbacks {
  onToggleStationManual: (stationId: string) => void;
  onTogglePropManual: (manualId: string, label: string, anchor: Vec2) => void;
  onCloseManual: () => void;
  onRequestPointerLock: () => void;
}

export interface LockedFpClickContext {
  activePlayer: PlayerState;
  stations: Record<string, StationState>;
  isHoldingExtinguisher: boolean;
  needsRinse: boolean;
  isManualOpen: boolean;
}

export interface LockedFpClickCallbacks {
  onUseHeldTool: () => void;
  onRinseSink: (anchor: Vec2) => void;
  onPickupDroppedById: (droppedId: number, point: Vec2) => void;
  /** Returns true if a nearby dropped item was picked up immediately */
  onPickupNearbyDropped: () => boolean;
  onInteractStation: (stationId: string, isNear: boolean) => void;
  onThrowToStation: (stationId: string) => void;
  onThrowHeld: (throwTarget?: PlacementTarget) => void;
  onCloseManual: () => void;
}

/**
 * Showcase (3D 展厅): clicking any station or room prop toggles its Quick-Spec Card;
 * clicking empty space closes an open card.
 */
export function routeShowcaseClick(pick: PickResult3D, callbacks: ShowcaseClickCallbacks): void {
  if (pick?.kind === "station") {
    callbacks.onToggleStationManual(pick.stationId);
  } else if (pick?.kind === "prop") {
    callbacks.onTogglePropManual(pick.manualId, pick.label, {
      x: pick.point.x,
      y: pick.point.y,
    });
  } else {
    callbacks.onCloseManual();
  }
}

/**
 * Orbit Mode:
 * - Inspect Mode: clicking ANY station or prop opens its Quick-Spec Card (never walks/interacts).
 * - Play Mode: clicking a station ALWAYS walks/interacts (never hijacked into a manual!);
 *   clicking a dropped item picks it up; clicking a reachable benchtop while holding an item places it;
 *   clicking floor walks.
 */
export function routeOrbitClick(
  pick: PickResult3D,
  mode: InteractionMode,
  context: OrbitClickContext,
  callbacks: OrbitClickCallbacks,
): void {
  if (mode === "inspect") {
    if (pick?.kind === "station") {
      callbacks.onToggleStationManual(pick.stationId);
    } else if (pick?.kind === "prop") {
      callbacks.onTogglePropManual(pick.manualId, pick.label, {
        x: pick.point.x,
        y: pick.point.y,
      });
    } else if (context.isManualOpen) {
      callbacks.onCloseManual();
    }
    return;
  }

  if (!pick) {
    if (context.isManualOpen) callbacks.onCloseManual();
    return;
  }

  if (pick.kind === "prop") {
    if (pick.manualId === "lab_sink" && context.needsRinse) {
      if (context.isManualOpen) callbacks.onCloseManual();
      callbacks.onRinseSink({ x: pick.point.x, y: pick.point.y });
      return;
    }
    if (context.isManualOpen) callbacks.onCloseManual();
    return;
  }

  if (pick.kind === "dropped" && !context.hasHand) {
    if (context.isManualOpen) callbacks.onCloseManual();
    callbacks.onPickupDroppedById(pick.droppedId, { x: pick.point.x, y: pick.point.y });
    return;
  }

  if (pick.kind === "station") {
    if (context.isManualOpen) callbacks.onCloseManual();
    callbacks.onCommandGoToStation(pick.stationId);
    return;
  }

  if (context.isManualOpen) {
    callbacks.onCloseManual();
    return;
  }

  if (pick.kind === "surface" && pick.onBench && context.hasHand) {
    if (callbacks.onPlaceOnBench(pick)) {
      return;
    }
  }

  if (pick.kind === "floor" || pick.kind === "surface") {
    callbacks.onWalkToFloor({ x: pick.x, y: pick.y });
  }
}

/**
 * First-Person Unlocked Mode:
 * - Play Mode (default): closes an open manual first if one is open, otherwise ALWAYS locks pointer cleanly.
 * - Inspect Mode: clicking ANY station or prop toggles its Quick-Spec Card; empty space closes the card.
 */
export function routeUnlockedFirstPersonClick(
  pick: PickResult3D,
  mode: InteractionMode,
  context: UnlockedFpClickContext,
  callbacks: UnlockedFpClickCallbacks,
): void {
  if (mode === "inspect") {
    if (pick?.kind === "station") {
      callbacks.onToggleStationManual(pick.stationId);
    } else if (pick?.kind === "prop") {
      callbacks.onTogglePropManual(pick.manualId, pick.label, {
        x: pick.point.x,
        y: pick.point.y,
      });
    } else if (context.isManualOpen) {
      callbacks.onCloseManual();
    }
    return;
  }

  if (context.isManualOpen) {
    callbacks.onCloseManual();
    return;
  }

  callbacks.onRequestPointerLock();
}

/**
 * First-Person Locked Mode (Play Mode):
 * - Left-Click while holding CO2 extinguisher -> USE / SPRAY TOOL (never returns it to cabinet!).
 * - Left-Click without active tool -> purely gameplay interaction (pickup, hold skill, interact/walk, rinse sink).
 *   NEVER unexpectedly opens instrument manuals!
 * - Right-Click -> throw / bench-slide held item (and dismiss any open manual).
 */
export function routeLockedFirstPersonClick(
  button: number,
  pick: PickResult3D,
  context: LockedFpClickContext,
  callbacks: LockedFpClickCallbacks,
): void {
  if (button === 2) {
    if (context.isManualOpen) callbacks.onCloseManual();
    if (pick?.kind === "station") {
      callbacks.onThrowToStation(pick.stationId);
    } else {
      const throwTarget =
        pick?.kind === "surface" && pick.onBench
          ? { x: pick.x, y: pick.y, z: pick.z, onBench: true }
          : undefined;
      callbacks.onThrowHeld(throwTarget);
    }
    return;
  }

  if (button !== 0) return;

  // Holding CO2 extinguisher: Left-Click ALWAYS sprays/uses tool (never conflicts with returning to cabinet)
  if (context.isHoldingExtinguisher) {
    callbacks.onUseHeldTool();
    return;
  }

  const { activePlayer, stations } = context;

  // Aiming at room prop: only allow emergency sink rinse when injured; never pop up manuals on normal click
  if (pick?.kind === "prop") {
    if (pick.manualId === "lab_sink" && context.needsRinse) {
      const dist = Math.hypot(pick.point.x - activePlayer.x, pick.point.y - activePlayer.y);
      if (dist <= 2.4) {
        callbacks.onRinseSink({ x: pick.point.x, y: pick.point.y });
      }
    }
    return;
  }

  if (pick?.kind === "dropped" && !activePlayer.hand) {
    callbacks.onPickupDroppedById(pick.droppedId, { x: pick.point.x, y: pick.point.y });
    return;
  }

  const aimedStationId = pick?.kind === "station" ? pick.stationId : "";
  const aimedSt = aimedStationId ? stations[aimedStationId] : undefined;
  const aimedUrgent = Boolean(
    aimedSt && (aimedSt.ready || aimedSt.left > 0 || aimedSt.needsBalance),
  );

  if (
    !activePlayer.hand &&
    activePlayer.nearestDroppedId !== null &&
    !aimedUrgent &&
    callbacks.onPickupNearbyDropped()
  ) {
    return;
  }

  if (aimedStationId) {
    callbacks.onInteractStation(aimedStationId, activePlayer.nearestStation === aimedStationId);
    return;
  }

  if (activePlayer.nearestStation) {
    callbacks.onInteractStation(activePlayer.nearestStation, true);
  }
}
