import * as T from "three";
import { buildArchitecturalEnvironment } from "./architecturalEnv.ts";
import { releaseStageBuffers } from "./sharedResources.ts";
import { SciFiLabRenderer, type CameraViewMode } from "./scifiLabRenderer.ts";
import type { PickResult3D, PlacementPreview3D } from "./pickTypes.ts";
import type { LevelDefinition, SimEvent, WorldState } from "../engine/types.ts";

export type { CameraViewMode } from "./scifiLabRenderer.ts";
export type { PickResult3D, PlacementPreview3D, WorldPoint3D } from "./pickTypes.ts";

function createSurface(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
  const renderer = new T.WebGLRenderer({
    canvas,
    context,
    antialias: false,
    powerPreference: "high-performance",
  });
  // PMREM also renders into half-float attachments. Skip that capture on
  // devices using the direct, extension-free lighting path.
  const environment = renderer.extensions.has("EXT_color_buffer_float")
    ? buildArchitecturalEnvironment(renderer)
    : null;

  return { renderer, environment };
}

// App.mountStage replaces StageScene synchronously, retaining #lab-3d. Hand the
// WebGL state over for that one turn only. A real teardown frees the GPU.
type Surface = ReturnType<typeof createSurface>;
const handoff = new WeakMap<HTMLCanvasElement, Surface>();

export class StageRenderer {
  private surface?: Surface;
  private lab?: SciFiLabRenderer;
  private levelId = "";

  constructor(private readonly root: HTMLElement) {}

  dispose(): void {
    this.lab?.dispose();
    this.lab = undefined;
    const surface = this.surface;
    this.surface = undefined;
    if (surface) {
      const canvas = surface.renderer.domElement;
      handoff.set(canvas, surface);
      queueMicrotask(() => {
        if (handoff.get(canvas) !== surface) return;
        handoff.delete(canvas);
        surface.environment?.dispose();
        releaseStageBuffers();
        surface.renderer.resetState();
        const gl = surface.renderer.getContext();
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        surface.renderer.dispose();
      });
    }
    this.levelId = "";
  }

  configureLevel(
    level: LevelDefinition,
    world: WorldState,
    onProgress?: (progress: number, statusText: string) => void,
  ): boolean {
    const canvas = this.root.querySelector<HTMLCanvasElement>("#lab-3d")!;
    if (this.lab && this.levelId !== level.id) {
      this.lab.dispose();
      this.lab = undefined;
      this.levelId = "";
    }
    if (!this.lab) {
      const context = canvas.getContext("webgl2", { antialias: false, alpha: false });
      if (context) {
        this.surface ??= handoff.get(canvas) ?? createSurface(canvas, context);
        handoff.delete(canvas);
        this.lab = new SciFiLabRenderer(
          canvas,
          this.surface.renderer,
          level,
          world,
          this.surface.environment?.texture ?? null,
          onProgress,
        );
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

  whenReady(): Promise<void> {
    return this.lab?.whenReady() ?? Promise.resolve();
  }

  isReady(): boolean {
    return this.lab?.isReady() ?? false;
  }

  adjustLookDelta(dx: number, dy: number): void {
    this.lab?.adjustLookDelta(dx, dy);
  }

  pickCenterScreen(): PickResult3D {
    return this.lab ? this.lab.pickCenterScreen() : null;
  }

  setCameraMode(mode: CameraViewMode): void {
    this.lab?.setCameraMode(mode);
  }

  togglePlayCamera(): CameraViewMode {
    return this.lab?.togglePlayCamera() ?? "first-person";
  }

  getViewMode(): CameraViewMode {
    return this.lab?.getViewMode() ?? "first-person";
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

  setPlacementPreview(preview: PlacementPreview3D | null): void {
    this.lab?.setPlacementPreview(preview);
  }

  consumeEvents(events: readonly SimEvent[], level: LevelDefinition): void {
    this.lab?.consumeEvents(events, level);
  }

  render(world: WorldState, dt: number): void {
    this.lab?.render(world, dt);
  }
}
