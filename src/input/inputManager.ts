import { emptyInput } from "../engine/simulation.ts";
import type { ControlMode, PlayerId, PlayerInputFrame } from "../engine/types.ts";

interface EdgeState {
  interactPressed: boolean;
  interactReleased: boolean;
  useToolPressed: boolean;
  dashPressed: boolean;
  throwPressed: boolean;
  dropPressed: boolean;
  jumpPressed: boolean;
}

function createEdgeState(): EdgeState {
  return {
    interactPressed: false,
    interactReleased: false,
    useToolPressed: false,
    dashPressed: false,
    throwPressed: false,
    dropPressed: false,
    jumpPressed: false,
  };
}

export interface InputCallbacks {
  onEscape?: () => void;
  onHelp?: () => void;
  onInspect?: () => void;
  onRotatePlacement?: () => void;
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
  "KeyG",
  "KeyJ",
  "KeyM",
  "KeyU",
  "Comma",
  "Period",
  "Slash",
  "Quote",
  "Semicolon",
  "Numpad0",
]);

/**
 * Unified keyboard + Gamepad input layer supporting:
 * - solo (WASD/Arrows + Space Jump/Climb + E Interact + Q/U Use Tool + Shift Dash + G Place + F Throw)
 * - solo-dual (same controls routed to activePlayerId; Tab / Gamepad LB switches)
 * - coop-local (P1: WASD + Space Jump + E Interact + Q Tool + ShiftLeft Dash, P2: Arrows + '/Num0 Jump + Enter/Slash Interact + ; Tool + ShiftRight Dash)
 */
export class InputManager {
  private keys = new Set<string>();
  private interactHoldKeys: Record<PlayerId, Set<string>> = {
    p1: new Set<string>(),
    p2: new Set<string>(),
  };
  private edges: Record<PlayerId, EdgeState> = {
    p1: createEdgeState(),
    p2: createEdgeState(),
  };
  private prevPadButtons = new Map<number, boolean[]>();
  private controlMode: ControlMode = "solo";
  private activePlayerId: PlayerId = "p1";
  private enabled = true;
  private transitionLocked = false;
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

  setControlMode(mode: ControlMode): void {
    if (this.controlMode !== mode) {
      this.controlMode = mode;
      this.clear();
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  setTransitionLocked(locked: boolean): void {
    this.transitionLocked = locked;
    if (locked) this.clear();
  }

  clear(): void {
    this.keys.clear();
    this.interactHoldKeys.p1.clear();
    this.interactHoldKeys.p2.clear();
    this.prevPadButtons.clear();
    this.resetOneShotEdges();
  }

  private resetOneShotEdges(): void {
    for (const id of ["p1", "p2"] as const) {
      this.edges[id].interactPressed = false;
      this.edges[id].interactReleased = false;
      this.edges[id].useToolPressed = false;
      this.edges[id].dashPressed = false;
      this.edges[id].throwPressed = false;
      this.edges[id].dropPressed = false;
      this.edges[id].jumpPressed = false;
    }
  }

  private resolveSoloTarget(): PlayerId {
    return this.controlMode === "solo-dual" ? this.activePlayerId : "p1";
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (this.transitionLocked) return;
    if (e.key === "Meta" || e.metaKey) {
      this.keys.clear();
      return;
    }
    if (e.ctrlKey || e.altKey) return;
    const code = e.code;

    if (code === "Escape") {
      e.preventDefault();
      if (!e.repeat) this.callbacks.onEscape?.();
      return;
    }

    if (!this.enabled) return;
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      document.activeElement?.tagName === "INPUT" ||
      document.activeElement?.tagName === "TEXTAREA"
    ) {
      return;
    }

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
    if (code === "KeyI") {
      e.preventDefault();
      this.callbacks.onInspect?.();
      return;
    }
    if (code === "KeyR") {
      e.preventDefault();
      this.callbacks.onRotatePlacement?.();
      return;
    }
    if (code === "KeyV") {
      this.callbacks.onToggleCamera?.();
      return;
    }

    if (this.controlMode === "solo-dual" && code === "Tab") {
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
      // When Space/Enter starts a ready round, don't also trigger an immediate jump/interact.
      if (startedNow && (code === "Space" || code === "Enter")) {
        return;
      }
    }

    if (this.controlMode === "coop-local") {
      if (code === "Space") this.edges.p1.jumpPressed = true;
      if (code === "KeyE") {
        this.interactHoldKeys.p1.add(code);
        this.edges.p1.interactPressed = true;
      }
      if (code === "KeyQ" || code === "KeyU") this.edges.p1.useToolPressed = true;
      if (code === "ShiftLeft") this.edges.p1.dashPressed = true;
      if (code === "KeyF" || code === "KeyJ") this.edges.p1.throwPressed = true;
      if (code === "KeyG") this.edges.p1.dropPressed = true;

      if (code === "Quote" || code === "Numpad0") this.edges.p2.jumpPressed = true;
      if (code === "Enter" || code === "Slash") {
        this.interactHoldKeys.p2.add(code);
        this.edges.p2.interactPressed = true;
      }
      if (code === "Semicolon") this.edges.p2.useToolPressed = true;
      if (code === "ShiftRight") this.edges.p2.dashPressed = true;
      if (code === "Period") this.edges.p2.throwPressed = true;
      if (code === "Comma" || code === "KeyM") this.edges.p2.dropPressed = true;
    } else {
      const target = this.resolveSoloTarget();
      if (code === "Space") this.edges[target].jumpPressed = true;
      if (code === "KeyE") {
        this.interactHoldKeys[target].add(code);
        this.edges[target].interactPressed = true;
      }
      if (code === "KeyQ" || code === "KeyU") this.edges[target].useToolPressed = true;
      if (code === "ShiftLeft" || code === "ShiftRight") this.edges[target].dashPressed = true;
      if (code === "KeyF" || code === "KeyJ") this.edges[target].throwPressed = true;
      if (code === "KeyG") this.edges[target].dropPressed = true;
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    if (this.transitionLocked) return;
    if (e.key === "Meta") {
      this.keys.clear();
      for (const id of ["p1", "p2"] as const) {
        if (this.interactHoldKeys[id].size > 0) {
          this.interactHoldKeys[id].clear();
          if (this.enabled) this.edges[id].interactReleased = true;
        }
      }
      return;
    }
    const code = e.code;
    this.keys.delete(code);

    if (!this.enabled) {
      this.interactHoldKeys.p1.delete(code);
      this.interactHoldKeys.p2.delete(code);
      return;
    }

    for (const id of ["p1", "p2"] as const) {
      if (this.interactHoldKeys[id].delete(code) && this.interactHoldKeys[id].size === 0) {
        this.edges[id].interactReleased = true;
      }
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
    if (!pad) {
      const prev = this.prevPadButtons.get(index);
      if (prev?.[0]) {
        const targetId = allowSwitch ? this.resolveSoloTarget() : playerId;
        this.edges[targetId].interactReleased = true;
      }
      this.prevPadButtons.delete(index);
      return { mx: 0, my: 0, held: false };
    }

    const deadzone = 0.22;
    let mx = Math.abs(pad.axes[0] ?? 0) > deadzone ? (pad.axes[0] ?? 0) : 0;
    let my = Math.abs(pad.axes[1] ?? 0) > deadzone ? (pad.axes[1] ?? 0) : 0;
    if (pad.buttons[14]?.pressed) mx = -1;
    if (pad.buttons[15]?.pressed) mx = 1;
    if (pad.buttons[12]?.pressed) my = -1;
    if (pad.buttons[13]?.pressed) my = 1;

    const prevButtons = this.prevPadButtons.get(pad.index) ?? [];
    const wasPressed = (btn: number): boolean => Boolean(prevButtons[btn]);
    const isPressed = (btn: number): boolean => Boolean(pad.buttons[btn]?.pressed);

    const switchNow = isPressed(4);
    if (allowSwitch && switchNow && !wasPressed(4)) {
      this.callbacks.onSwitchPlayer?.();
    }

    const targetId = allowSwitch ? this.resolveSoloTarget() : playerId;
    const edge = this.edges[targetId];
    const interactNow = isPressed(0);
    const prevInteract = wasPressed(0);
    const dashNow = isPressed(1) || isPressed(5);
    const prevDash = wasPressed(1) || wasPressed(5);
    const throwNow = isPressed(2);
    const prevThrow = wasPressed(2);
    const dropNow = isPressed(3);
    const prevDrop = wasPressed(3);
    const jumpNow = isPressed(6);
    const prevJump = wasPressed(6);
    const useToolNow = isPressed(7);
    const prevUseTool = wasPressed(7);

    if (interactNow && !prevInteract) edge.interactPressed = true;
    if (!interactNow && prevInteract) edge.interactReleased = true;
    if (useToolNow && !prevUseTool) edge.useToolPressed = true;
    if (dashNow && !prevDash) edge.dashPressed = true;
    if (throwNow && !prevThrow) edge.throwPressed = true;
    if (dropNow && !prevDrop) edge.dropPressed = true;
    if (jumpNow && !prevJump) edge.jumpPressed = true;

    this.prevPadButtons.set(
      pad.index,
      pad.buttons.map((b) => Boolean(b?.pressed)),
    );

    return { mx, my, held: interactNow };
  }

  sample(): Record<PlayerId, PlayerInputFrame> {
    const out: Record<PlayerId, PlayerInputFrame> = {
      p1: emptyInput(),
      p2: emptyInput(),
    };
    if (!this.enabled || this.transitionLocked) return out;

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
        interactHeld: this.keys.has("KeyE") || pad1.held,
        interactReleased: this.edges.p1.interactReleased,
        useToolPressed: this.edges.p1.useToolPressed,
        dashPressed: this.edges.p1.dashPressed,
        throwPressed: this.edges.p1.throwPressed,
        dropPressed: this.edges.p1.dropPressed,
        jumpPressed: this.edges.p1.jumpPressed,
      };
      out.p2 = {
        moveX: arrowX || pad2.mx,
        moveY: arrowY || pad2.my,
        interactPressed: this.edges.p2.interactPressed,
        interactHeld: this.keys.has("Enter") || this.keys.has("Slash") || pad2.held,
        interactReleased: this.edges.p2.interactReleased,
        useToolPressed: this.edges.p2.useToolPressed,
        dashPressed: this.edges.p2.dashPressed,
        throwPressed: this.edges.p2.throwPressed,
        dropPressed: this.edges.p2.dropPressed,
        jumpPressed: this.edges.p2.jumpPressed,
      };
    } else {
      const target = this.resolveSoloTarget();
      const pad = this.pollGamepad(0, target, this.controlMode === "solo-dual");
      const activeTarget = this.resolveSoloTarget();
      out[activeTarget] = {
        moveX: wasdX || arrowX || pad.mx,
        moveY: wasdY || arrowY || pad.my,
        interactPressed: this.edges[activeTarget].interactPressed,
        interactHeld: this.keys.has("KeyE") || pad.held,
        interactReleased: this.edges[activeTarget].interactReleased,
        useToolPressed: this.edges[activeTarget].useToolPressed,
        dashPressed: this.edges[activeTarget].dashPressed,
        throwPressed: this.edges[activeTarget].throwPressed,
        dropPressed: this.edges[activeTarget].dropPressed,
        jumpPressed: this.edges[activeTarget].jumpPressed,
      };
    }

    this.resetOneShotEdges();
    return out;
  }
}
