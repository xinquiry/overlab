import { SciFiLabRenderer, type CameraViewMode, type PickResult3D } from "./scifiLabRenderer.ts";
import type { LevelDefinition, SimEvent, WorldState } from "../engine/types.ts";

export class StageRenderer {
  private lab?: SciFiLabRenderer;
  private levelId = "";

  constructor(private readonly root: HTMLElement) {}

  dispose(): void {
    this.lab?.dispose();
    this.lab = undefined;
    this.levelId = "";
  }

  configureLevel(level: LevelDefinition, world: WorldState): boolean {
    const canvas = this.root.querySelector<HTMLCanvasElement>("#lab-3d")!;
    if (this.lab && this.levelId !== level.id) {
      this.lab.dispose();
      this.lab = undefined;
      this.levelId = "";
    }
    if (!this.lab) {
      const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
      if (context) {
        this.lab = new SciFiLabRenderer(canvas, context, level, world);
        this.levelId = level.id;
      }
    } else {
      this.lab.reset(world);
    }
    canvas.hidden = !this.lab;
    return Boolean(this.lab);
  }

  reset(world: WorldState): void {
    this.lab?.reset(world);
  }

  setCameraMode(mode: CameraViewMode): void {
    this.lab?.setCameraMode(mode);
  }

  togglePlayCamera(): CameraViewMode {
    return this.lab?.togglePlayCamera() ?? "third-person";
  }

  getViewMode(): CameraViewMode {
    return this.lab?.getViewMode() ?? "third-person";
  }

  getCameraYaw(): number {
    return this.lab?.getCameraYaw() ?? 0;
  }

  wasLastPointerDrag(): boolean {
    return this.lab?.wasLastPointerDrag() ?? false;
  }

  projectWorldToScreen(
    x: number,
    y: number,
    z: number,
  ): { x: number; y: number; visible: boolean } | null {
    return this.lab ? this.lab.projectWorldToScreen(x, y, z) : null;
  }

  pickAtClientPoint(clientX: number, clientY: number): PickResult3D {
    return this.lab ? this.lab.pickAtClientPoint(clientX, clientY) : null;
  }

  consumeEvents(events: readonly SimEvent[], level: LevelDefinition): void {
    this.lab?.consumeEvents(events, level);
  }

  render(world: WorldState, dt: number): void {
    this.lab?.render(world, dt);
  }
}
