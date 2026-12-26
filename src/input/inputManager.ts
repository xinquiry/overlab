import { emptyInput } from "../engine/simulation.ts";
import type { ControlMode, PlayerId, PlayerInputFrame } from "../engine/types.ts";

interface EdgeState {
  interactPressed: boolean;
  interactReleased: boolean;
  dashPressed: boolean;
  throwPressed: boolean;
  prevPadInteract: boolean;
  prevPadDash: boolean;
  prevPadThrow: boolean;
  prevPadSwitch: boolean;
}

function createEdgeState(): EdgeState {
  return {
    interactPressed: false,
    interactReleased: false,
    dashPressed: false,
    throwPressed: false,
    prevPadInteract: false,
    prevPadDash: false,
    prevPadThrow: false,
    prevPadSwitch: false,
  };
}

export interface InputCallbacks {
  onEscape?: () => void;
  onHelp?: () => void;
  onSwitchPlayer?: () => void;
  onToggleCamera?: () => void;
  /** Returns true if the key transitioned the scene from ready -> running and should consume the action press. */
  onAnyStartKey?: () => boolean | void;
}

const HANDLED_KEYS = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
  "ShiftLeft",
  "ShiftRight",
  "Tab",
  "KeyQ",
  "KeyE",
  "KeyF",
  "KeyJ",
  "Period",
  "Slash",
]);

/**
 * Unified keyboard + Gamepad input layer supporting:
 * - solo (WASD or Arrows + Space + Shift)
 * - solo-dual (same controls routed to activePlayerId; Tab / Q / Gamepad Y or LB switches)
 * - coop-local (P1: WASD + Space/E + ShiftLeft, P2: Arrows + Enter/Slash + ShiftRight, plus Gamepads)
 */
export class InputManager {
  private keys = new Set<string>();
  private edges: Record<PlayerId, EdgeState> = {
    p1: createEdgeState(),
    p2: createEdgeState(),
  };
  private controlMode: ControlMode = "solo";
  private activePlayerId: PlayerId = "p1";
  private enabled = true;
  private callbacks: InputCallbacks = {};

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onBlurBound: () => void;

  constructor() {
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onBlurBound = () => this.clear();
    window.addEventListener("keydown", this.onKeyDownBound);
    window.addEventListener("keyup", this.onKeyUpBound);
    window.addEventListener("blur", this.onBlurBound);
  }

  destroy(): void {
    window.removeEventListener("keydown", this.onKeyDownBound);
    window.removeEventListener("keyup", this.onKeyUpBound);
    window.removeEventListener("blur", this.onBlurBound);
  }

  configure(mode: ControlMode, activePlayerId: PlayerId, callbacks: InputCallbacks): void {
    this.controlMode = mode;
    this.activePlayerId = activePlayerId;
    this.callbacks = callbacks;
  }

  setActivePlayer(playerId: PlayerId): void {
    this.activePlayerId = playerId;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  clear(): void {
    this.keys.clear();
    this.resetOneShotEdges();
  }

  private resetOneShotEdges(): void {
    for (const id of ["p1", "p2"] as const) {
      this.edges[id].interactPressed = false;
      this.edges[id].interactReleased = false;
      this.edges[id].dashPressed = false;
      this.edges[id].throwPressed = false;
    }
  }

  private resolveSoloTarget(): PlayerId {
    return this.controlMode === "solo-dual" ? this.activePlayerId : "p1";
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const code = e.code;

    if (code === "Escape") {
      e.preventDefault();
      if (!e.repeat) this.callbacks.onEscape?.();
      return;
    }

    if (!this.enabled) return;

    const isCoopEnter = this.controlMode === "coop-local" && code === "Enter";
    if (HANDLED_KEYS.has(code) || isCoopEnter) {
      e.preventDefault();
    }

    if (e.repeat) return;

    if (code === "Enter" && !isCoopEnter && document.activeElement?.tagName === "BUTTON") {
      return;
    }
    if (code === "KeyH") {
      this.callbacks.onHelp?.();
      return;
    }
    if (code === "KeyV") {
      this.callbacks.onToggleCamera?.();
      return;
    }

    if (this.controlMode === "solo-dual" && (code === "Tab" || code === "KeyQ")) {
      this.callbacks.onSwitchPlayer?.();
      return;
    }

    this.keys.add(code);

    const isStartKey =
      code === "Space" ||
      code === "Enter" ||
      code === "KeyW" ||
      code === "KeyA" ||
      code === "KeyS" ||
      code === "KeyD" ||
      code.startsWith("Arrow");

    if (isStartKey) {
      const startedNow = Boolean(this.callbacks.onAnyStartKey?.());
      // When Space/Enter starts a ready round, don't also trigger a spurious interact press.
      if (startedNow && (code === "Space" || code === "Enter")) {
        return;
      }
    }

    if (this.controlMode === "coop-local") {
      if (code === "Space" || code === "KeyE") this.edges.p1.interactPressed = true;
      if (code === "ShiftLeft") this.edges.p1.dashPressed = true;
      if (code === "KeyF" || code === "KeyJ") this.edges.p1.throwPressed = true;
      if (code === "Enter" || code === "Slash") this.edges.p2.interactPressed = true;
      if (code === "ShiftRight") this.edges.p2.dashPressed = true;
      if (code === "Period") this.edges.p2.throwPressed = true;
    } else {
      const target = this.resolveSoloTarget();
      if (code === "Space" || code === "KeyE") this.edges[target].interactPressed = true;
      if (code === "ShiftLeft" || code === "ShiftRight") this.edges[target].dashPressed = true;
      if (code === "KeyF" || code === "KeyJ") this.edges[target].throwPressed = true;
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    const code = e.code;
    this.keys.delete(code);

    if (this.controlMode === "coop-local") {
      if (code === "Space" || code === "KeyE") this.edges.p1.interactReleased = true;
      if (code === "Enter" || code === "Slash") this.edges.p2.interactReleased = true;
    } else {
      const target = this.resolveSoloTarget();
      if (code === "Space" || code === "KeyE") this.edges[target].interactReleased = true;
    }
  }

  private pollGamepad(
    index: number,
    playerId: PlayerId,
    allowSwitch: boolean,
  ): { mx: number; my: number; held: boolean } {
    if (typeof navigator === "undefined" || !navigator.getGamepads) {
      return { mx: 0, my: 0, held: false };
    }
    const pad = navigator.getGamepads()[index];
    if (!pad) return { mx: 0, my: 0, held: false };

    const deadzone = 0.22;
    let mx = Math.abs(pad.axes[0] ?? 0) > deadzone ? (pad.axes[0] ?? 0) : 0;
    let my = Math.abs(pad.axes[1] ?? 0) > deadzone ? (pad.axes[1] ?? 0) : 0;
    if (pad.buttons[14]?.pressed) mx = -1;
    if (pad.buttons[15]?.pressed) mx = 1;
    if (pad.buttons[12]?.pressed) my = -1;
    if (pad.buttons[13]?.pressed) my = 1;

    const edge = this.edges[playerId];
    const switchNow = Boolean(pad.buttons[3]?.pressed || pad.buttons[4]?.pressed);
    if (allowSwitch && switchNow && !edge.prevPadSwitch) {
      this.callbacks.onSwitchPlayer?.();
    }
    edge.prevPadSwitch = switchNow;

    const interactNow = Boolean(pad.buttons[0]?.pressed);
    const dashNow = Boolean(pad.buttons[1]?.pressed || pad.buttons[5]?.pressed);
    const throwNow = Boolean(pad.buttons[2]?.pressed);
    if (interactNow && !edge.prevPadInteract) edge.interactPressed = true;
    if (!interactNow && edge.prevPadInteract) edge.interactReleased = true;
    if (dashNow && !edge.prevPadDash) edge.dashPressed = true;
    if (throwNow && !edge.prevPadThrow) edge.throwPressed = true;
    edge.prevPadInteract = interactNow;
    edge.prevPadDash = dashNow;
    edge.prevPadThrow = throwNow;

    return { mx, my, held: interactNow };
  }

  sample(): Record<PlayerId, PlayerInputFrame> {
    const out: Record<PlayerId, PlayerInputFrame> = {
      p1: emptyInput(),
      p2: emptyInput(),
    };
    if (!this.enabled) return out;

    const wasdX = Number(this.keys.has("KeyD")) - Number(this.keys.has("KeyA"));
    const wasdY = Number(this.keys.has("KeyS")) - Number(this.keys.has("KeyW"));
    const arrowX = Number(this.keys.has("ArrowRight")) - Number(this.keys.has("ArrowLeft"));
    const arrowY = Number(this.keys.has("ArrowDown")) - Number(this.keys.has("ArrowUp"));

    if (this.controlMode === "coop-local") {
      const pad1 = this.pollGamepad(0, "p1", false);
      const pad2 = this.pollGamepad(1, "p2", false);
      out.p1 = {
        moveX: wasdX || pad1.mx,
        moveY: wasdY || pad1.my,
        interactPressed: this.edges.p1.interactPressed,
        interactHeld: this.keys.has("Space") || this.keys.has("KeyE") || pad1.held,
        interactReleased: this.edges.p1.interactReleased,
        dashPressed: this.edges.p1.dashPressed,
        throwPressed: this.edges.p1.throwPressed,
      };
      out.p2 = {
        moveX: arrowX || pad2.mx,
        moveY: arrowY || pad2.my,
        interactPressed: this.edges.p2.interactPressed,
        interactHeld: this.keys.has("Enter") || this.keys.has("Slash") || pad2.held,
        interactReleased: this.edges.p2.interactReleased,
        dashPressed: this.edges.p2.dashPressed,
        throwPressed: this.edges.p2.throwPressed,
      };
    } else {
      const target = this.resolveSoloTarget();
      const pad = this.pollGamepad(0, target, this.controlMode === "solo-dual");
      const activeTarget = this.resolveSoloTarget();
      out[activeTarget] = {
        moveX: wasdX || arrowX || pad.mx,
        moveY: wasdY || arrowY || pad.my,
        interactPressed: this.edges[activeTarget].interactPressed,
        interactHeld: this.keys.has("Space") || this.keys.has("KeyE") || pad.held,
        interactReleased: this.edges[activeTarget].interactReleased,
        dashPressed: this.edges[activeTarget].dashPressed,
        throwPressed: this.edges[activeTarget].throwPressed,
      };
    }

    this.resetOneShotEdges();
    return out;
  }
}
