import * as T from "three";
import type { LevelDefinition, WorldState } from "../engine/types.ts";
import { group, LabModels } from "./labModels.ts";
import { buildRoom } from "./labRoom.ts";
import { buildStation } from "./labStations.ts";
import { researcher } from "./researcher.ts";

// Match floorToStage exactly, including the 10 px vertical offset of the floor origin.
export function labCamera() {
  const sin = 0.8192,
    cos = Math.sqrt(1 - sin * sin),
    distance = cos / 0.0151;
  const camera = new T.PerspectiveCamera(
    (2 * Math.atan(5 / distance) * 180) / Math.PI,
    1.6,
    0.5,
    80,
  );
  camera.position.set(0, distance * sin, distance * cos);
  camera.lookAt(0, 0, 0);
  camera.setViewOffset(1600, 1000, 0, -10, 1600, 1000);
  camera.updateMatrixWorld();
  return camera;
}

export class LabRenderer {
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = labCamera();
  private sun = new T.DirectionalLight(0xffe0b0, 2.45);
  private models = new LabModels();
  private releaseRoom: () => void;
  private updates: ((world: WorldState, dt: number) => void)[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    context: WebGL2RenderingContext,
    level: LevelDefinition,
    world: WorldState,
    skyImage: HTMLImageElement,
  ) {
    this.renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
    this.renderer.setPixelRatio(Math.min(1.25, window.devicePixelRatio));
    this.renderer.setSize(1600, 1000, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.scene.background = new T.Color("#122333");
    const sky = new T.Texture(skyImage);
    sky.needsUpdate = true;
    sky.mapping = T.EquirectangularReflectionMapping;
    sky.colorSpace = T.SRGBColorSpace;
    this.scene.environment = sky;
    this.scene.environmentIntensity = 0.46;
    const { models: m, sun, scene } = this;
    sun.position.set(-5, 9, -5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {
      left: -9,
      right: 9,
      top: 8,
      bottom: -8,
      near: 0.5,
      far: 28,
    });
    sun.shadow.normalBias = 0.012;
    sun.shadow.bias = -0.00024;
    const fill = new T.DirectionalLight("#b2dcff", 1.1);
    fill.position.set(3, 5, 5);
    scene.add(sun, fill, new T.HemisphereLight("#daeaff", "#acb9c4", 1.19));
    this.releaseRoom = buildRoom(m, scene, level);
    for (const spec of level.stations) {
      const animate = buildStation(m, scene, spec, level.lab!.positions[spec.id]!);
      this.updates.push((w) => animate(w.stations[spec.id]!, w.elapsed, w.powerTripped));
    }
    for (const player of world.players) {
      const actor = researcher(m, scene, player.characterId);
      const id = player.id;
      m.contact(actor.root, 0, 0.04, 0.99, 0.83);
      const marker = group(actor.root);
      const color = m.light(player.id === "p1" ? "#ffb42e" : "#4cffff");
      m.ring(marker, "#143746", 0, 0.013, 0, 0.375, 0.03);
      m.ring(marker, color, 0, 0.033, 0, 0.375, 0.02);
      for (const s of [-1, 1])
        m.box(marker, color, s * 0.064, 0.03, 0.46, 0.177, 0.02, 0.055).rotation.y = s * 0.58;
      this.updates.push((w, dt) => {
        const p = w.players.find((v) => v.id === id)!;
        actor.update(p, w.elapsed, dt);
        marker.visible = w.controlMode !== "solo-dual" || w.activePlayerId === p.id;
      });
    }
  }
  render(world: WorldState, dt: number) {
    for (const update of this.updates) update(world, dt);
    this.sun.intensity = world.powerTripped ? 0.38 : 2.45;
    this.renderer.render(this.scene, this.camera);
  }
  dispose() {
    this.scene.environment?.dispose();
    this.sun.shadow.dispose();
    this.releaseRoom();
    this.models.dispose();
    this.renderer.dispose();
  }
}
