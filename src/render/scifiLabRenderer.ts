import * as T from "three";
import { exhaust } from "./bays/organicDetails.ts";
import { hatchTrim, hepaTrunk } from "./bays/bioDetails.ts";
import { manifold, display } from "./bays/details.ts";
import { openingShot } from "./bays/openingShot.ts";
import { courtyard, sunbeams, suiteLighting, suiteFacade, roomPalette } from "./courtyard.ts";
import { PostPipeline } from "./postPipeline.ts";
import { bindReflections, hasAuthoredShader } from "./architecturalEnv.ts";
import {
  counterHeight,
  roomSize,
  benchAt,
  labSink,
  roomAt,
  suiteWalls,
  portalCuts,
  ceilingAt,
  dockYaw,
} from "./labRoom.ts";
import { isShared, retainStageMaterial } from "./sharedResources.ts";
import { LabPhysicsWorld } from "../physics/labPhysics.ts";
import { PhysicalProps } from "./physicalProps.ts";
import { nextFrame } from "./preloader.ts";
import { loadGlbTemplate, microFinish } from "./glbCache.ts";
import type {
  LevelDefinition,
  PartitionSpec,
  LevelStationSpec,
  SimEvent,
  SpillMatter,
  StationState,
  WorldState,
} from "../engine/types.ts";
import {
  borosilicate,
  group,
  LabModels,
  liquids,
  sampleRack,
  makeSample,
  getSamplesForDiscipline,
  sampleProfile,
  sampleScale,
} from "./labModels.ts";
import { getDiscipline } from "../content/disciplines/index.ts";
import { getBayPlugin } from "./bays/index.ts";
import type { BayRenderContext, BayRenderPlugin, JointRig, BayRoomTheme } from "./bays/types.ts";

import {
  buildEpoxyCounterMaps,
  buildPorcelainFloorMaps,
  buildWallLightMap,
  type PbrMapSet,
} from "./labTextures.ts";
import { RealisticVfxSystem, type FloorResidueMesh } from "./realisticVfx.ts";
import { viewmodel } from "./viewmodel.ts";
import { returnBottle, stockBottleHeight, type SourceBottle } from "./actionRigs.ts";
import { researcher, type ResearchAction } from "./researcher.ts";
import type { PickResult3D, PlacementPreview3D } from "./pickTypes.ts";

export type CameraViewMode = "showcase" | "first-person" | "orbit";
export type { PickResult3D, PlacementPreview3D } from "./pickTypes.ts";

interface Flight {
  mesh: T.Group;
  start: T.Vector3;
  rotation: T.Quaternion;
}

interface Insertion {
  rack: Map<string, T.Group>;
  mesh?: T.Group;
  start: T.Vector3;
  rotation: T.Quaternion;
  picking: boolean;
  pouring: boolean;
  liquid: boolean;
  quench: boolean;
  color: string;
  playerId: "p1" | "p2";
  item: string;
  stationId: string;
  stream?: T.Mesh<T.PlaneGeometry, T.MeshPhysicalMaterial>;
  age: number;
  duration: number;
}

const arcDuration = 0.3;
const sprayDuration = 0.68;
const rotationStep = new T.Quaternion();
const smooth = T.MathUtils.smoothstep;
const mix = T.MathUtils.lerp;

function setJointValue(rig: JointRig | undefined, value: number, dt = 0, smooth = 0): void {
  if (!rig) return;
  if (smooth > 0 && dt > 0) {
    rig.current += (value - rig.current) * (1 - Math.exp(-smooth * dt));
  } else {
    rig.current = value;
  }
  if (rig.type === "prismatic") {
    rig.node.position.copy(rig.restPos).addScaledVector(rig.axis, rig.current);
  } else {
    const q = rotationStep.setFromAxisAngle(rig.axis, rig.current);
    rig.node.quaternion.copy(rig.restQuat).multiply(q);
  }
}

function captureJoint(
  root: T.Object3D,
  name: string,
  axis: [number, number, number],
  type: JointRig["type"],
): JointRig | undefined {
  const node = root.getObjectByName(name);
  if (!node) return undefined;
  return {
    node,
    restPos: node.position.clone(),
    restQuat: node.quaternion.clone(),
    axis: new T.Vector3(axis[0], axis[1], axis[2]).normalize(),
    type,
    current: 0,
  };
}

function collectResources(
  root: T.Object3D,
  geometries: Set<T.BufferGeometry>,
  materials: Set<T.Material>,
) {
  root.traverse((obj) => {
    if (obj instanceof T.Light) obj.dispose();
    if (obj instanceof T.InstancedMesh) obj.dispose();
    if (obj instanceof T.SkinnedMesh) obj.skeleton.dispose();
    if (
      obj instanceof T.Mesh ||
      obj instanceof T.Line ||
      obj instanceof T.Points ||
      obj instanceof T.Sprite
    ) {
      geometries.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const mat of obj.material) materials.add(mat);
      } else materials.add(obj.material);
    }
  });
}

/**
 * Native-resolution WebGL2 laboratory renderer with image-based lighting.
 * Three views share the camera and cutaway rig across bay changes.
 */
export class SciFiLabRenderer {
  private readonly plugin: BayRenderPlugin | undefined;
  private readonly bay: BayRenderContext;
  private readonly theme: BayRoomTheme;
  private readonly sampleIds: string[];

  private readonly scene = new T.Scene();
  private readonly camera = new T.PerspectiveCamera(46, 1.6, 0.035, 95);
  private arms!: ReturnType<typeof viewmodel>;
  private readonly bottles = new Map<string, SourceBottle[]>();
  private turnRate = 0;
  private eyePlayer?: "p1" | "p2";
  private readonly raycaster = new T.Raycaster();
  private readonly pointer = new T.Vector2();
  private readonly pickPoint = new T.Vector3();
  private readonly stationBounds: { stationId: string; box: T.Box3 }[] = [];
  private readonly propBounds: { propId: string; manualId: string; label: string; box: T.Box3 }[] =
    [];
  private readonly benchPlane = new T.Plane(new T.Vector3(0, 1, 0), -counterHeight);
  private readonly placementMarker = group(this.scene);
  private readonly placementPaint = new T.MeshBasicMaterial({
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly partitionBounds: T.Box3[] = [];
  private completed = 0;
  private readonly floorPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);

  private readonly models = new LabModels((parent, name) =>
    this.loadGlbInto(parent, name + ".glb", null),
  );
  private readonly resizeObserver = new ResizeObserver(() => this.syncViewportSize());
  private readonly a = new T.Vector3();
  private readonly b = new T.Vector3();
  private readonly c = new T.Vector3();
  private readonly lightColor = new T.Color();
  private readonly mounts: Promise<void>[] = [];
  private readonly ready: Promise<void>;
  private latestWorld: WorldState;
  private prepared = false;
  private committed = false;
  private readonly physics: LabPhysicsWorld;
  private readonly props: PhysicalProps;
  private readonly damageSurfaces = new Map<string, T.Group>();
  private readonly floorMaps: PbrMapSet;
  private readonly epoxyMaps: PbrMapSet;
  private readonly post: PostPipeline;
  private readonly shot: ReturnType<typeof openingShot>;
  private craneTime = 3;
  private panTime = 0;
  private readonly showcaseTarget = new T.Vector3(0, 1.08, 0.35);
  private readonly vfx: RealisticVfxSystem;

  private readonly sunLight: T.DirectionalLight;
  private readonly fillLight: T.DirectionalLight;
  private readonly hemiLight: T.HemisphereLight;
  private readonly dimensions: ReturnType<typeof roomSize>;
  private readonly cutaways: { wall: T.Group; normal: T.Vector3; distance: number }[] = [];
  private readonly controls = new AbortController();
  private ceilingGroup!: T.Group;
  private windowShadow?: T.Group;

  private readonly updates: ((world: WorldState, dt: number, t: number) => void)[] = [];
  private readonly showerFlashes = new Map<string, number>();
  private readonly stationImpulses = new Map<
    string,
    ReturnType<BayRenderContext["getStationImpulse"]>
  >();
  private readonly stationAnchors = new Map<string, T.Vector3>();
  private readonly mountedPlayers = new Map<
    "p1" | "p2",
    {
      actor: ReturnType<typeof researcher>;
      marker: T.Group;
      action: ResearchAction;
      assistStation: string;
      pick: Insertion;
      put: Insertion;
    }
  >();
  private readonly fireLights = new Map<string, T.PointLight>();
  private readonly spillMeshes = new Map<number, { matter: SpillMatter; mesh: FloorResidueMesh }>();
  private readonly thrownMeshes = new Map<number, Flight>();
  private readonly throwPool = new Map<string, Flight[]>();
  private readonly inlets = new Map<string, T.Object3D>();
  private readonly remotePanels = new Map<string, { pad: T.Group; keys: T.Object3D[] }[]>();
  private readonly handTargets = new Map<string, T.Object3D>();
  private readonly sprays = {
    p1: { target: new T.Vector3(), remaining: 0 },
    p2: { target: new T.Vector3(), remaining: 0 },
  };
  private readonly clearedStations: T.Vector3[] = [];
  private readonly activeInsertions: Insertion[] = [];
  private readonly activePours: Insertion[] = [];
  private readonly guideMarker: T.Mesh;
  private readonly disposableGeos: T.BufferGeometry[] = [];
  private readonly disposableMats: T.Material[] = [];

  // True 3D Interactive Camera State
  private viewMode: CameraViewMode = "showcase";
  private camYaw = 0.42; // Radians around Y axis (0 = camera sits at +Z looking toward -Z north)
  private camPitch = 0.44;
  private camDistance = 9.2;
  private desiredYaw = 0.42;
  private desiredPitch = 0.44;
  private desiredDistance = 9.2;
  private desiredFov = 40;
  private readonly camTarget = new T.Vector3(0, 1.15, 0.25);
  private readonly currentCamPos = new T.Vector3(4, 4.8, 9);
  private readonly currentLookAt = new T.Vector3(0, 1.15, 0.25);
  private readonly projVec = new T.Vector3();

  private vpWidth = 0;
  private vpHeight = 0;
  private shakeIntensity = 0;
  private shakeTimer = 0;
  private shakeDuration = 0.25;
  private fovPunch = 0;
  private clock = 0;
  private disposed = false;

  // Pointer drag vs click tracking
  private isDragging = false;
  private lastDragMoved = false;

  // Choreographed 6-Axis LabReplica Robot Arm state
  private robotBeltFlaskAnchor?: T.Group;
  private deliveryId?: string;
  private robotStatusLedMat?: T.MeshStandardMaterial;
  private robotQueue: string[] = [];
  private resetRobotArm?: () => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly renderer: T.WebGLRenderer,
    private readonly level: LevelDefinition,
    world: WorldState,
    environment: T.Texture | null,
    onProgress?: (progress: number, statusText: string) => void,
  ) {
    this.latestWorld = world;
    const discipline = getDiscipline(level.disciplineId)!;
    this.sampleIds = getSamplesForDiscipline(discipline.id);
    this.scene.add(this.camera);
    const preset = level.lab?.bayPreset;
    this.plugin = preset && getBayPlugin(preset);
    this.theme = this.plugin?.roomTheme ?? {};
    this.dimensions = roomSize(level);
    const theme = this.theme;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.shot = openingShot(level);
    this.post = new PostPipeline(renderer, this.scene, this.camera);
    this.renderer.toneMappingExposure = 0.84;

    this.scene.background = new T.Color(theme.skyColor ?? level.theme.skyColor);
    this.scene.fog = new T.Fog(theme.fogColor ?? level.theme.skyColor, 28, 72);

    // Architectural studio + sunlit window HDR environment reflections
    this.scene.environment = environment;
    this.scene.environmentIntensity = 1;

    // Grounded 3-layer architectural daylight lighting
    this.sunLight = new T.DirectionalLight(theme.sunColor ?? "#fff2dd", theme.sunIntensity ?? 2.15);
    this.sunLight.position.set(-7.25, 5.35, -12.5);
    this.sunLight.target.position.set(1.2, 0.5, 1.8);
    this.scene.add(this.sunLight.target);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.intensity = 1;
    this.sunLight.shadow.radius = 2.5;
    Object.assign(this.sunLight.shadow.camera, {
      left: -8.2,
      right: 8.2,
      top: 8.2,
      bottom: -8.2,
      near: 1,
      far: 32,
    });
    this.sunLight.shadow.camera.updateProjectionMatrix();
    this.sunLight.shadow.normalBias = 0.006;
    this.sunLight.shadow.bias = -0.00009;

    this.fillLight = new T.DirectionalLight(
      theme.fillColor ?? level.theme.skyColor,
      theme.fillIntensity ?? 0.58,
    );
    this.fillLight.position.set(6.5, 7.0, 6.0);

    this.hemiLight = new T.HemisphereLight(
      theme.hemiColor ?? level.theme.floorPrimary,
      theme.groundColor ?? level.theme.floorSecondary,
      theme.hemiIntensity ?? 0.52,
    );
    this.scene.add(this.sunLight, this.fillLight, this.hemiLight);
    const bounce = new T.PointLight(
      theme.bounceColor ?? "#f3faff",
      theme.bounceIntensity ?? 6.3,
      7,
      2,
    );
    bounce.position.set(0, 3.68, 0.46);
    if (!level.lab?.rooms?.length) this.scene.add(bounce);

    this.vfx = new RealisticVfxSystem(this.scene, this.level);
    this.floorMaps = buildPorcelainFloorMaps(level);
    this.epoxyMaps = buildEpoxyCounterMaps();

    const southWall = this.buildRealisticLabRoom();
    for (const spec of level.stations)
      this.stationImpulses.set(spec.id, { insert: 0, assist: 0, quench: 0 });
    const idle = Object.freeze({ insert: 0, assist: 0, quench: 0 });
    this.bay = {
      scene: this.scene,
      southWall,
      ceiling: this.ceilingGroup,
      models: this.models,
      vfx: this.vfx,
      level,
      discipline,
      loadGlbInto: this.loadGlbInto.bind(this),
      captureJoint,
      setJointValue,
      createSpillTray: this.createSpillTray.bind(this),
      registerModelPickBox: this.registerModelPickBox.bind(this),
      addPropPickBox: this.addPropPickBox.bind(this),
      registerUpdate: (fn) => this.updates.push(fn),
      getStationImpulse: (id) => this.stationImpulses.get(id) ?? idle,
      getStationAnchor: (id) => this.stationAnchors.get(id),
      getStationInlet: (id) => this.inlets.get(id),
      registerHandTarget: (id, node) => this.handTargets.set(id, node),
      registerInlet: (id, node) => this.inlets.set(id, node),
      registerDisposableGeo: (geo) => this.disposableGeos.push(geo),
      registerDisposableMat: (mat) => this.disposableMats.push(mat),
      computeCharge: this.computeCharge.bind(this),
      tintMixtureFluid: this.tintMixtureFluid.bind(this),
      buildAuxiliaryPanels: this.buildAuxiliaryPanels.bind(this),
    };
    this.plugin?.mountRoomProps(this.bay);
    this.physics = new LabPhysicsWorld(level);
    this.props = new PhysicalProps(
      this.physics,
      this.scene,
      level,
      this.models,
      this.sampleIds,
      this.bay.loadGlbInto,
    );

    // Subtle matte architectural ring highlighting active guided bench
    const guideGeo = new T.RingGeometry(0.62, 0.69, 48);
    const guideMat = new T.MeshBasicMaterial({
      color: theme.guideColor ?? level.theme.accentColor,
      transparent: true,
      opacity: 0.76,
      side: T.DoubleSide,
      depthWrite: false,
    });
    this.disposableGeos.push(guideGeo);
    this.disposableMats.push(guideMat);
    this.guideMarker = new T.Mesh(guideGeo, guideMat);
    this.guideMarker.rotation.x = -Math.PI / 2;
    this.guideMarker.visible = false;
    this.scene.add(this.guideMarker);

    // A narrow index points along the object's local +Z. Both meshes stay
    // attached for the scene resource collector, even when hidden.
    const target = new T.Mesh(new T.RingGeometry(0.135, 0.146, 56), this.placementPaint);
    target.rotation.x = -Math.PI / 2;
    const tick = new T.Mesh(new T.BoxGeometry(0.018, 0.003, 0.055), this.placementPaint);
    tick.position.z = 0.164;
    this.placementMarker.add(target, tick);
    this.placementMarker.visible = false;

    this.bindCameraControls();
    this.syncViewportSize();
    this.resizeObserver.observe(canvas);
    window.addEventListener("resize", () => this.syncViewportSize(), {
      signal: this.controls.signal,
    });
    this.setCameraMode("showcase");
    this.updateCamera(world, 0);
    this.ready = this.prepareRoom(onProgress);
  }

  private async prepareRoom(onProgress?: (progress: number, statusText: string) => void) {
    // Build the room and each articulated rig on separate frames. Disposed
    // bays must stop here even if their asset promises have already resolved.
    const level = this.level;
    await nextFrame();
    if (this.disposed) return;
    this.arms = viewmodel(this.models, this.camera, this.sampleIds);
    for (const spec of level.stations) {
      const pos = level.lab?.positions[spec.id] ?? [0, 0];
      this.buildRealisticStation(spec, pos);
    }

    for (const id of ["p1", "p2"] as const) {
      await nextFrame();
      if (this.disposed) return;
      // Warm both rigs even if the next round switches from solo to co-op.
      this.mountResearcher(
        id,
        this.latestWorld.players.find((p) => p.id === id)?.characterId ?? "calico",
      );
      const rack = sampleRack(this.models, this.scene, this.sampleIds);
      for (const [item, mesh] of rack) {
        if (!this.throwPool.has(item)) this.throwPool.set(item, []);
        this.throwPool
          .get(item)!
          .push({ mesh, start: new T.Vector3(), rotation: new T.Quaternion() });
      }
    }
    this.mountChoreographedRobotArm();
    this.plugin?.mountExtraChoreography?.(this.bay);
    this.completed = this.latestWorld.completed;
    this.syncResearchers(this.latestWorld, 0);

    // A mount callback can enqueue more GLBs (e.g. the qPCR plate).
    while (this.mounts.length) {
      await Promise.all(this.mounts.splice(0));
      if (this.disposed) return;
    }
    onProgress?.(0.25, "挂载 3D 精密仪器...");
    await nextFrame();
    if (this.disposed) return;
    this.props.prepare();
    this.arms.root.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = true;
    });
    bindReflections(this.scene, this.scene.environment);
    for (const [id, base] of this.damageSurfaces) this.prepareDamagedFinishes(id, base);
    onProgress?.(0.55, "准备受损材质与物理碰撞...");
    await nextFrame();
    if (this.disposed) return;
    onProgress?.(0.78, "编译 WebGL2 光影着色器...");
    this.vfx.warmup(this.renderer);
    const previous = this.renderer.getRenderTarget();
    try {
      this.renderer.setRenderTarget(this.post.sceneTarget);
      this.renderer.compile(this.scene, this.camera);
    } finally {
      this.renderer.setRenderTarget(previous);
    }
    // Do not force the driver to finish linking on the upload draw. Poll
    // between paints so navigation remains cancellable during compilation.
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    const programs = this.renderer.info.programs;
    if (parallel && programs) {
      gl.flush();
      await nextFrame();
      if (this.disposed) return;
      while (
        !gl.isContextLost() &&
        programs.some(
          ({ program }) =>
            program && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR),
        )
      ) {
        await nextFrame();
        if (this.disposed) return;
      }
    }
    await nextFrame();
    if (this.disposed) return;
    onProgress?.(0.92, "预热显存与首帧渲染...");
    this.uploadActionBuffers();
    // Three releases linked shader objects on first use. Resolve any
    // remaining compile-only programs (invisible materials) before teardown.
    if (programs && !gl.isContextLost()) for (const program of programs) program.getUniforms();
    await nextFrame();
    if (this.disposed) return;
    // Draw the actual cutaway and player count before releasing the curtain.
    this.prepared = true;
    this.render(this.latestWorld, 0);
    // A submitted WebGL frame may still be queued behind large texture
    // uploads. Wait asynchronously for this frame's fence and a paint.
    const fence = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    try {
      do {
        await nextFrame();
        if (this.disposed) return;
      } while (fence && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED);
    } finally {
      if (fence) gl.deleteSync(fence);
    }
    this.committed = true;
    onProgress?.(1, "实验室已就绪");
  }

  // Only opaque shells receive soot. The rig's moving glass, dynamic lights,
  // and cached materials stay untouched. No material swaps during an incident.
  private prepareDamagedFinishes(id: string, base: T.Group) {
    const finishes = new Map<T.MeshStandardMaterial, T.MeshStandardMaterial>();
    base.traverse((node) => {
      if (!(node instanceof T.Mesh)) return;
      const source = node.material;
      if (
        !(source instanceof T.MeshStandardMaterial) ||
        source.transparent ||
        (hasAuthoredShader(source) && !source.userData.microFinish) ||
        !isShared(source) ||
        source.emissive.getHex() !== 0
      )
        return;
      let local = finishes.get(source);
      if (!local) {
        local = source.clone();
        local.onBeforeCompile = source.onBeforeCompile.bind(source);
        local.customProgramCacheKey = source.customProgramCacheKey.bind(source);
        finishes.set(source, local);
      }
      node.material = local;
    });
    let charred = false;
    this.updates.push((world) => {
      const damaged = !!world.stations[id]?.charred;
      if (charred === damaged) return;
      charred = damaged;
      for (const [source, local] of finishes) {
        local.color.copy(source.color).multiplyScalar(charred ? 0.33 : 1);
        local.roughness = charred ? 0.81 : source.roughness;
      }
    });
  }

  // compile() creates programs but doesn't upload vertex/index/instance data.
  // Submit one zero-area draw during startup. Preserve camera cutaways, pooled
  // visibility and render state, even when entering an already running round.
  private uploadActionBuffers() {
    const hidden: T.Object3D[] = [];
    const culled: T.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
      if (o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
    });
    const r = this.renderer;
    // Match the composer's linear HDR output. Warming only the canvas
    // variant would still compile hidden materials on their first use.
    const previousTarget = r.getRenderTarget();
    const target = this.post.sceneTarget;
    const scissor = r.getScissor(new T.Vector4());
    const enabled = r.getScissorTest();
    try {
      if (target) {
        target.scissorTest = true;
        target.scissor.setScalar(0);
        r.setRenderTarget(target);
      }
      r.setScissor(0, 0, 0, 0);
      r.setScissorTest(true);
      r.render(this.scene, this.camera);
    } finally {
      r.setRenderTarget(previousTarget);
      if (target) {
        target.scissorTest = false;
        target.scissor.copy(target.viewport);
      }
      r.setScissor(scissor);
      r.setScissorTest(enabled);
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
    }
  }

  private bindCameraControls(): void {
    const signal = this.controls.signal;
    let pointerId: number | null = null;
    signal.addEventListener(
      "abort",
      () => {
        if (pointerId !== null && this.canvas.hasPointerCapture(pointerId))
          this.canvas.releasePointerCapture(pointerId);
      },
      { once: true },
    );
    let startX = 0;
    let startY = 0;
    let prevX = 0;
    let prevY = 0;

    this.canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (document.pointerLockElement === this.canvas || (e.button !== 0 && e.button !== 1))
          return;
        pointerId = e.pointerId;
        startX = prevX = e.clientX;
        startY = prevY = e.clientY;
        this.isDragging = true;
        this.lastDragMoved = false;
        this.canvas.setPointerCapture(e.pointerId);
      },
      { signal },
    );

    this.canvas.addEventListener(
      "pointermove",
      (e) => {
        if (!this.isDragging || pointerId !== e.pointerId) return;
        const dx = e.clientX - prevX;
        const dy = e.clientY - prevY;
        prevX = e.clientX;
        prevY = e.clientY;
        if (Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
          this.lastDragMoved = true;
        }
        if (!this.lastDragMoved) return;
        this.craneTime = 3;
        if (this.viewMode === "first-person") this.adjustLookDelta(dx, dy);
        else {
          this.desiredYaw -= dx * 0.0062;
          this.desiredPitch = T.MathUtils.clamp(
            this.desiredPitch + dy * 0.0052,
            this.viewMode === "showcase" ? 0.11 : 0.24,
            1.32,
          );
        }
      },
      { signal },
    );

    const endDrag = (e: PointerEvent) => {
      if (pointerId === e.pointerId) {
        pointerId = null;
        this.isDragging = false;
      }
    };
    this.canvas.addEventListener("pointerup", endDrag, { signal });
    this.canvas.addEventListener("pointercancel", endDrag, { signal });

    this.canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (this.viewMode === "first-person") return;
        this.craneTime = 3;
        const minDist = this.viewMode === "showcase" ? 3.5 : 6.2;
        const maxDist = Math.max(17.5, this.shot.endDistance * 1.16);
        this.desiredDistance = T.MathUtils.clamp(
          this.desiredDistance + e.deltaY * 0.0065,
          minDist,
          maxDist,
        );
      },
      { passive: false, signal },
    );
  }

  wasLastPointerDrag(): boolean {
    return this.lastDragMoved;
  }

  whenReady(): Promise<void> {
    return this.ready;
  }

  isReady(): boolean {
    return this.committed && !this.disposed;
  }

  adjustLookDelta(dx: number, dy: number): void {
    this.desiredYaw -= dx * 0.0024;
    const minPitch = this.viewMode === "first-person" ? -0.82 : 0.24;
    const maxPitch = this.viewMode === "first-person" ? 0.76 : 1.32;
    this.desiredPitch = T.MathUtils.clamp(this.desiredPitch + dy * 0.0022, minPitch, maxPitch);
  }

  pickCenterScreen(): PickResult3D {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return this.pickAtClientPoint(rect.left + rect.width * 0.5, rect.top + rect.height * 0.5);
  }

  getViewMode(): CameraViewMode {
    return this.viewMode;
  }

  getCameraYaw(): number {
    return this.camYaw;
  }

  setCameraMode(mode: CameraViewMode): void {
    const previous = this.viewMode;
    this.viewMode = mode;
    this.craneTime = mode === "showcase" ? 0 : 3;
    this.panTime = 0;
    if (previous === "showcase") this.desiredYaw = 0;
    if (mode === "first-person") {
      this.desiredPitch = 0.234;
      this.desiredFov = 68;
      if (previous !== "first-person") {
        this.camPitch = this.desiredPitch;
        this.camYaw = this.desiredYaw;
        this.camera.fov = this.desiredFov;
        this.camera.updateProjectionMatrix();
      }
    } else if (mode === "orbit") {
      this.desiredPitch = 0.86;
      this.desiredDistance = this.level.lab?.rooms?.length ? this.shot.endDistance : 12.2;
      this.desiredFov = 38;
      // First-person pitch can be negative and its position can be below a
      // worktop during a fall. Start orbit from its own pose immediately.
      if (previous === "first-person") this.updateCamera(this.latestWorld, 0);
    }
  }

  togglePlayCamera(): CameraViewMode {
    const next = this.viewMode === "first-person" ? "orbit" : "first-person";
    this.setCameraMode(next);
    return next;
  }

  /** Clear transient 3D VFX, pours, sprays, spills, thrown flasks, shake, and robot cycle on replay. */
  reset(world: WorldState): void {
    this.latestWorld = world;
    this.setPlacementPreview(null);
    this.physics.reset();
    this.props.reset();
    this.vfx.clear();
    for (const key of this.showerFlashes.keys()) this.showerFlashes.set(key, 0);
    for (const impulse of this.stationImpulses.values())
      impulse.insert = impulse.assist = impulse.quench = 0;
    for (const slot of this.activeInsertions) {
      if (slot.mesh) slot.mesh.visible = false;
      slot.mesh = undefined;
      slot.age = slot.duration;
      if (slot.stream) slot.stream.visible = false;
    }
    this.completed = world.completed;
    this.clock = this.turnRate = 0;
    this.eyePlayer = undefined;
    this.arms?.reset();
    this.post.reset();
    for (const { action, actor } of this.mountedPlayers.values()) {
      actor.reset();
      if (action.bottle) returnBottle(action.bottle);
      action.bottle = null;
      action.happyUntil = action.assistPulse = action.skatingTilt.x = action.skatingTilt.z = 0;
    }
    this.sprays.p1.remaining = 0;
    this.sprays.p2.remaining = 0;
    this.clearedStations.length = 0;
    this.shakeIntensity = 0;
    this.shakeTimer = 0;
    this.fovPunch = 0;
    this.robotQueue.length = 0;
    this.resetRobotArm?.();
    for (const { matter, mesh } of this.spillMeshes.values()) {
      this.vfx.releaseResidue(matter, mesh);
    }
    this.spillMeshes.clear();
    for (const flight of this.thrownMeshes.values()) {
      flight.mesh.visible = false;
      this.throwPool.get(flight.mesh.name)?.push(flight);
    }
    this.thrownMeshes.clear();
    for (const light of this.fireLights.values()) {
      light.intensity = 0;
    }
    this.sunLight.color.set(this.theme.sunColor ?? "#fff2dd");
    this.fillLight.color.set(this.theme.fillColor ?? this.level.theme.skyColor);
    this.hemiLight.groundColor.set(this.theme.groundColor ?? this.level.theme.floorSecondary);
    if (this.prepared) {
      // Apply clean station finishes, beacons, fog and exposure synchronously.
      for (const fn of this.updates) fn(world, 0, 0);
      this.updateShadowLight(world, 0);
      this.syncResearchers(world, 0);
    }
  }

  /** Project a 3D world point to viewport CSS pixel coordinates. */
  projectWorldToScreen(
    x: number,
    y: number,
    z: number,
  ): { x: number; y: number; visible: boolean } {
    // Source coordinates remain the simulation's logical station centres.
    // Project labels over the bench-edge footprints used for picking.
    for (const { stationId, box } of this.stationBounds) {
      const pos = this.level.lab?.positions[stationId];
      if (y > counterHeight && pos && x === pos[0] && z === pos[1]) {
        const center = box.getCenter(this.pickPoint);
        x = center.x;
        z = center.z;
        break;
      }
    }
    this.projVec.set(x, y, z).project(this.camera);
    const visible =
      this.projVec.z > -1 &&
      this.projVec.z < 1 &&
      Math.abs(this.projVec.x) <= 1.08 &&
      Math.abs(this.projVec.y) <= 1.08;
    return {
      x: (this.projVec.x * 0.5 + 0.5) * this.vpWidth,
      y: (-this.projVec.y * 0.5 + 0.5) * this.vpHeight,
      visible,
    };
  }

  /** Cast a 3D ray from viewport client coordinates to the nearest visible object or surface. */
  pickAtClientPoint(clientX: number, clientY: number): PickResult3D {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.camera);

    const ray = this.raycaster.ray;
    const hit = this.pickPoint;
    const point = () => ({ x: hit.x, y: hit.z, z: hit.y });
    let nearest = Infinity;
    let result: PickResult3D = null;
    // Limit every candidate, including the floor behind a partition.
    for (const box of this.partitionBounds) {
      if (ray.intersectBox(box, hit))
        nearest = Math.min(nearest, hit.distanceToSquared(ray.origin));
    }
    const drop = this.props.pickDropped(ray, hit);
    if (drop && drop.distanceSq < nearest) {
      nearest = drop.distanceSq;
      result = { kind: "dropped", droppedId: drop.id, point: point() };
    }
    for (const { stationId, box } of this.stationBounds) {
      if (!ray.intersectBox(box, hit)) continue;
      const distance = hit.distanceToSquared(ray.origin);
      if (distance < nearest) {
        nearest = distance;
        result = { kind: "station", stationId, point: point() };
      }
    }
    for (const { propId, manualId, label, box } of this.propBounds) {
      if (!ray.intersectBox(box, hit)) continue;
      const distance = hit.distanceToSquared(ray.origin);
      if (distance < nearest) {
        nearest = distance;
        result = { kind: "prop", propId, manualId, label, point: point() };
      }
    }
    // At grazing angles a settled item can penetrate the top by a few mm.
    const bias = result?.kind === "dropped" ? 0.008 : 0;
    if (
      ray.intersectPlane(this.benchPlane, hit) &&
      hit.distanceTo(ray.origin) + bias < Math.sqrt(nearest) &&
      benchAt(this.level, hit.x, hit.z)
    ) {
      nearest = hit.distanceToSquared(ray.origin);
      result = { kind: "surface", x: hit.x, y: hit.z, z: counterHeight, onBench: true };
    }
    if (
      ray.intersectPlane(this.floorPlane, hit) &&
      hit.distanceToSquared(ray.origin) < nearest &&
      (this.level.lab?.rooms?.length
        ? roomAt(this.level, hit.x, hit.z)
        : Math.abs(hit.x) <= this.dimensions.width / 2 &&
          Math.abs(hit.z) <= this.dimensions.depth / 2)
    ) {
      return { kind: "surface", x: hit.x, y: hit.z, z: 0, onBench: false };
    }
    return result;
  }

  setPlacementPreview(preview: PlacementPreview3D | null): void {
    this.placementMarker.visible = !!preview && this.latestWorld.mode === "running";
    if (!preview) return;
    this.placementMarker.position.set(preview.x, preview.z + 0.008, preview.y);
    this.placementMarker.rotation.y = preview.yaw;
    this.placementPaint.color.set(preview.valid ? "#14b8a6" : "#f59e0b");
  }

  private syncViewportSize(): void {
    const width = Math.max(2, this.canvas.clientWidth || window.innerWidth);
    const height = Math.max(2, this.canvas.clientHeight || window.innerHeight);
    const budgetRatio = Math.sqrt(2_400_000 / Math.max(1, width * height));
    const ratio = Math.min(window.devicePixelRatio || 1, 2, budgetRatio);
    if (
      width === this.vpWidth &&
      height === this.vpHeight &&
      ratio === this.renderer.getPixelRatio()
    )
      return;
    this.vpWidth = width;
    this.vpHeight = height;
    this.renderer.setDrawingBufferSize(width, height, ratio);
    this.post.resize(width, height);
    this.camera.aspect = width / height;
    if (this.level.lab?.rooms?.length) {
      this.shot.endDistance = openingShot(this.level, this.camera.aspect).endDistance;
      if (this.viewMode === "showcase" && !this.isDragging)
        this.desiredDistance = this.shot.endDistance;
    }
    this.camera.updateProjectionMatrix();
  }

  private buildRealisticLabRoom(): T.Group {
    const theme = this.theme,
      palette = this.level.theme;
    const m = this.models;
    const room = group(this.scene);
    microFinish(m.steel, true);
    const { width, depth, height } = this.dimensions;
    const north = -depth / 2;
    const rooms = this.level.lab?.rooms;
    const gallery = this.level.lab?.architecture === "radial-hub";
    const sterile = this.level.lab?.architecture === "cleanroom-suite";

    const floorMat = new T.MeshStandardMaterial({
      color: theme.floorTint ?? palette.floorPrimary,
      map: this.floorMaps.map,
      roughnessMap: this.floorMaps.roughnessMap,
      normalMap: this.floorMaps.normalMap,
      roughness: 1.0,
      metalness: 0,
    });
    const epoxyMat = new T.MeshPhysicalMaterial({
      // The baked epoxy is already dark. Normalize the bench hue to retain its grain.
      color: theme.counterTint ?? new T.Color(palette.benchColor).multiplyScalar(28),
      map: this.epoxyMaps.map,
      roughnessMap: this.epoxyMaps.roughnessMap,
      normalMap: this.epoxyMaps.normalMap,
      clearcoat: 0.08,
      clearcoatRoughness: 0.48,
      specularIntensity: 0.62,
      roughness: 1,
      metalness: 0.015,
    });
    const panelW = gallery ? 3.1 : sterile ? 2.12 : 1.5;
    const panelD = gallery ? 1.86 : sterile ? 1.12 : 0.72;
    // Ceiling troffers reflected by the polished resin and glazed tiles.
    // Intersect the reflected camera ray with the actual ceiling plane.
    for (const surface of rooms?.length ? [] : [epoxyMat, floorMat]) {
      surface.customProgramCacheKey = () => `ceiling-${height}-${panelW}-${panelD}`;
      surface.onBeforeCompile = (shader) => {
        shader.vertexShader =
          "varying vec3 labPoint;\n" +
          shader.vertexShader.replace(
            "#include <project_vertex>",
            `
        #include <project_vertex>
        labPoint=(modelMatrix*vec4(transformed,1.)).xyz;
        `,
          );
        shader.fragmentShader =
          "varying vec3 labPoint;\n" +
          shader.fragmentShader.replace(
            "#include <opaque_fragment>",
            `
        vec3 viewRay=normalize(labPoint-cameraPosition);
        vec3 ceilingRay=reflect(viewRay,inverseTransformDirection(normal,viewMatrix));
        vec2 hit=labPoint.xz+ceilingRay.xz*(${(height - 0.03).toFixed(2)}-labPoint.y)/max(.08,ceilingRay.y);
        vec2 panel=abs(hit-vec2(3.6*clamp(round(hit.x/3.6),-1.,1.),hit.y<-.3?-2.2:1.6));
        vec2 halfSize=vec2(${(panelW / 2).toFixed(2)},${(panelD / 2).toFixed(2)});
        vec2 edge=1.-smoothstep(halfSize-0.24,halfSize+0.32,panel);
        float shine=edge.x*edge.y*smoothstep(.16,.42,ceilingRay.y);
        outgoingLight+=vec3(.088,.096,.106)*shine*(1.-roughnessFactor);
        #include <opaque_fragment>
        `,
          );
      };
    }
    const cabinetMat = new T.MeshStandardMaterial({
      color: theme.cabinetColor ?? palette.floorSecondary,
      roughness: 0.44,
      metalness: 0.04,
    });
    const recessMat = new T.MeshStandardMaterial({
      color: "#2b2f35",
      roughness: 0.56,
      metalness: 0.22,
    });
    const steelMat = new T.MeshStandardMaterial({
      color: "#cfd5da",
      roughness: 0.22,
      metalness: 0.88,
    });
    const wallMat = new T.MeshStandardMaterial({
      color: theme.wallColor ?? palette.wallColor,
      roughness: 0.72,
      metalness: 0.02,
    });
    const sideWallMat = wallMat.clone();
    sideWallMat.map = buildWallLightMap();
    this.disposableMats.push(sideWallMat);
    const frameDarkMat = new T.MeshStandardMaterial({
      color: theme.trimColor ?? palette.accentColor,
      roughness: 0.36,
      metalness: 0.48,
    });
    const windowGlassMat = new T.MeshPhysicalMaterial({
      color: "#d4e6f2",
      roughness: 0.06,
      metalness: 0.04,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.135,
      envMapIntensity: 1.5,
      depthWrite: false,
    });

    const wallSegment = (x: number, z: number, distance: number) => {
      const wall = group(room);
      this.cutaways.push({ wall, normal: new T.Vector3(x, 0, z), distance });
      return wall;
    };
    this.disposableMats.push(
      floorMat,
      epoxyMat,
      cabinetMat,
      recessMat,
      steelMat,
      wallMat,
      frameDarkMat,
      windowGlassMat,
    );

    // Porcelain tiled floor
    const floors: T.Mesh[] = [];
    if (rooms?.length) {
      this.ceilingGroup = group(room, 0, height, 0);
      for (const r of rooms) {
        const x = (r.minX + r.maxX) / 2,
          z = (r.minZ + r.maxZ) / 2,
          w = r.maxX - r.minX,
          d = r.maxZ - r.minZ;
        const mat = floorMat.clone();
        mat.color.set(roomPalette(r).floorColor);
        // The baked AO and grout atlas is in world space. Crop each slab to
        // its actual footprint rather than stretching the atlas per room.
        const slab = new T.BoxGeometry(w, 0.12, d);
        const uv = slab.getAttribute("uv"),
          pos = slab.getAttribute("position");
        for (let i = 0; i < uv.count; i++)
          uv.setXY(i, 0.5 + (x + pos.getX(i)) / width, 0.5 - (z + pos.getZ(i)) / depth);
        floors.push(m.mesh(room, slab, mat, x, -0.06, z));
        m.box(room, frameDarkMat, x, -0.16, z, w, 0.12, d);
        suiteLighting(m, this.ceilingGroup, room, r);
      }
    } else {
      floors.push(m.box(room, floorMat, 0, -0.06, 0, width, 0.12, depth));
      m.box(room, frameDarkMat, 0, -0.16, 0, width + 0.08, 0.12, depth + 0.08);
    }
    const ground = m.surface(
      room,
      m.finish("studio-sweep", { color: theme.fogColor ?? palette.skyColor, roughness: 0.95 }),
      new T.PlaneGeometry(110, 110),
    );
    ground.position.y = -0.224;
    ground.rotation.x = -Math.PI / 2;
    ground.castShadow = false;
    // Three shares one internal depth material across ordinary sun-shadow
    // casters. Capture it on the first pass so its shader is released too.
    for (const floor of floors)
      floor.onBeforeShadow = (_r, _scene, _camera, _shadow, _geo, depth) => {
        retainStageMaterial(depth);
        floor.onBeforeShadow = () => {};
      };

    // Draw identical cabinet fronts and handles as instances. Baking copies
    // every vertex of hundreds of rounded drawers on each bay switch.
    const cabinets = group(room);
    const sink = labSink(this.level);
    const buildCabinetBench = (
      id: string,
      x: number,
      z: number,
      w: number,
      d: number,
      bays: number,
      angle = 0,
    ) => {
      const b = group(cabinets, x, 0, z);
      b.rotation.y = angle;
      if (z < -3 || Math.abs(angle) === Math.PI / 2) manifold(m, b, w, d);
      m.box(b, recessMat, 0, 0.075, 0, w - 0.14, 0.15, d - 0.18);
      m.box(b, cabinetMat, 0, 0.51, 0, w - 0.06, 0.74, d - 0.1, 0.015);
      if (sink && id === sink.id) {
        const { x: sinkX, z: sinkZ } = sink;
        // The slab is extruded along +Y after rotation. Shape Y maps to local -Z.
        const local = b.worldToLocal(new T.Vector3(sinkX, counterHeight, sinkZ));
        const slab = new T.Shape();
        slab
          .moveTo(-w / 2, -d / 2)
          .lineTo(w / 2, -d / 2)
          .lineTo(w / 2, d / 2)
          .lineTo(-w / 2, d / 2)
          .closePath();
        const hole = new T.Path();
        hole
          .moveTo(local.x - 0.33, -local.z - 0.25)
          .lineTo(local.x - 0.33, -local.z + 0.25)
          .lineTo(local.x + 0.33, -local.z + 0.25)
          .lineTo(local.x + 0.33, -local.z - 0.25)
          .closePath();
        slab.holes.push(hole);
        const top = new T.ExtrudeGeometry(slab, { depth: 0.09, bevelEnabled: false });
        m.mesh(b, top, epoxyMat, 0, counterHeight - 0.09, 0).rotation.x = -Math.PI / 2;
        this.mountSink(room, sinkX, sinkZ);
      } else {
        const slab = m.box(b, epoxyMat, 0, 0.925, 0, w, 0.09, d, 0.014, 3);
        const uv = slab.geometry.getAttribute("uv");
        if (!slab.geometry.userData.tiled) {
          for (let j = 0; j < uv.count; j++) uv.setXY(j, uv.getX(j) * w, uv.getY(j) * d);
          slab.geometry.userData.tiled = true;
        }
      }
      m.box(b, steelMat, 0, 0.889, 0, w + 0.005, 0.011, d + 0.005, 0.004);
      m.box(b, recessMat, 0, 0.875, 0, w - 0.03, 0.022, d - 0.02);

      const step = (w - 0.16) / bays;
      for (const side of [1, -1]) {
        const front = group(b);
        if (side < 0) front.rotation.y = Math.PI;
        m.box(front, recessMat, 0, 0.507, d * 0.5 - 0.043, w - 0.112, 0.705, 0.02);
        for (let i = 0; i < bays; i++) {
          const cx = (i - (bays - 1) / 2) * step;
          for (const [cy, height, handle] of [
            [0.762, 0.18, 0.762],
            [0.409, 0.508, 0.593],
          ] as const) {
            m.box(front, cabinetMat, cx, cy, d * 0.5 - 0.023, step - 0.01, height, 0.029, 0.005);
            const span = step * 0.37;
            m.box(front, steelMat, cx, handle, d * 0.5 + 0.025, span, 0.017, 0.018, 0.006);
            for (const end of [-1, 1])
              m.box(
                front,
                steelMat,
                cx + end * (span / 2 - 0.014),
                handle,
                d * 0.5 + 0.005,
                0.013,
                0.014,
                0.033,
              );
          }
        }
      }
    };

    for (const bench of this.level.lab?.benches ?? []) {
      buildCabinetBench(bench.id, bench.x, bench.z, bench.w, bench.d, bench.bays, bench.angle);
    }
    m.instanceRepeats(cabinets);
    const { exterior, partitions } = suiteWalls(this.level);
    this.mountPartitions(room, partitions);
    this.mountPortals(room);
    if (this.level.airShowers?.length) this.mountCleanroom(room);
    if (gallery) this.mountHubRings(room);
    for (const zone of this.level.iceZones ?? []) {
      const w = zone.maxX - zone.minX,
        d = zone.maxY - zone.minY;
      for (const sign of [-1, 1]) {
        const key = zone.id + sign;
        this.updates.push((_world, dt, t) =>
          this.vfx.emitCryoMist(
            key,
            zone.minX + w * (0.5 + sign * 0.43),
            0.095,
            zone.minY + d * (0.5 + 0.39 * Math.sin(t * 0.69 + sign)),
            dt,
            0.54,
          ),
        );
      }
    }

    if (rooms?.length) {
      let courtyardZ = Infinity;
      const south = group(room);
      for (const { room: r, x, z, nx, nz, length } of exterior) {
        const wall = wallSegment(nx, nz, nx * x + nz * z - 0.08);
        wall.position.set(x, 0, z);
        wall.rotation.y = Math.atan2(-nx, -nz);
        if (suiteFacade(m, wall, r, length, nz < 0, windowGlassMat))
          courtyardZ = Math.min(courtyardZ, z);
        if (nx && length >= 4.1) {
          // Centre the bay's wall display on the exposed run.
          const panel = group(
            wall,
            nx * (this.level.lab?.bayPreset === "organic" ? 3.27 : 3.31),
            0,
            0,
          );
          const update = this.plugin?.mountWall(panel, m, nx);
          if (update) this.updates.push((w, _dt, t) => update(w, t));
        }
      }
      if (Number.isFinite(courtyardZ)) {
        // Keep the full-width neighbouring facade beyond the furthest
        // north wall, including solid kiln and recessed annex returns.
        courtyardZ = Math.min(...rooms.map((r) => r.minZ));
        const garden = wallSegment(0, -1, -courtyardZ - 0.1);
        courtyard(
          garden,
          m,
          courtyardZ,
          width,
          height - 0.49,
          this.sunLight,
          this.level.lab?.architecture ?? "atrium",
          theme.windowTint,
        );
      }
      this.mountBeacons(this.ceilingGroup);
      return south;
    }

    const windows = wallSegment(0, -1, depth / 2 - 0.29);
    const sill = 1.38,
      lintel = height - 0.49;
    const paneHeight = lintel - sill;
    const paneW = width / 9;
    m.box(windows, wallMat, 0, sill / 2, north - 0.12, width, sill, 0.24);
    m.box(windows, wallMat, 0, height - 0.245, north - 0.12, width, 0.49, 0.24);
    for (const y of [sill, lintel]) m.box(windows, frameDarkMat, 0, y, north, width, 0.092, 0.18);
    const architecture = this.level.lab?.architecture ?? "atrium";
    courtyard(windows, m, north, width, lintel, this.sunLight, architecture, theme.windowTint);
    if (architecture === "atrium") {
      const step = sunbeams(room, this.sunLight, north, width, sill, lintel);
      this.updates.push((_world, _dt, t) => step(t));
    }
    m.box(windows, frameDarkMat, 0, lintel - 0.68, north, width, 0.048, 0.12);
    m.box(windows, frameDarkMat, width / 2, sill + paneHeight / 2, north, 0.073, paneHeight, 0.14);
    // Sunlight must still hit the shell when orbit hides the ceiling or
    // west wall for the camera. Invisible depth-free casters stay in place.
    const blocker = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    m.box(room, blocker, 0, height + 0.04, 0, width, 0.08, depth);
    m.box(room, blocker, -width / 2 - 0.05, height * 0.5, 0, 0.1, height, depth);
    const blind = (this.windowShadow = group(room));
    m.box(blind, blocker, 0, sill / 2, north - 0.12, width, sill, 0.24);
    m.box(blind, blocker, 0, height - 0.245, north - 0.12, width, 0.49, 0.24);
    m.box(blind, blocker, 0, lintel - 0.68, north, width, 0.048, 0.12);
    for (let i = 0; i <= 9; i++)
      m.box(
        blind,
        blocker,
        (i - 4.5) * paneW,
        sill + paneHeight / 2,
        north,
        0.073,
        paneHeight,
        0.14,
      );
    m.instanceRepeats(blind);

    for (let i = 0; i < 9; i++) {
      const wx = -width / 2 + i * paneW;
      m.box(windows, frameDarkMat, wx, sill + paneHeight / 2, north, 0.073, paneHeight, 0.14);
      m.box(
        windows,
        windowGlassMat,
        wx + paneW / 2,
        sill + paneHeight / 2,
        north - 0.025,
        paneW - 0.073,
        paneHeight - 0.092,
        0.018,
      );
      m.box(
        windows,
        steelMat,
        wx + paneW / 2,
        sill - 0.06,
        north + 0.055,
        paneW - 0.01,
        0.028,
        0.24,
      );
    }
    for (const s of [-1, 1]) {
      const side = group(wallSegment(s, 0, width / 2 - 0.68), s * (width / 2 + 0.21), 0, 0);
      m.box(side, sideWallMat, 0, height / 2, 0, 0.42, height, depth + 0.48);
      m.box(side, "#c9cdd2", -s * 0.23, 1.04, 0, 0.04, 0.12, depth);
      m.box(side, steelMat, -s * 0.24, 1.62, 0, 0.035, 0.045, depth);
      m.tube(side, steelMat, -s * 0.42, 3.25, 0, 0.16, depth).rotation.x = Math.PI / 2;
      // Wall rails, service outlets, overhead storage and stocked open shelves.
      const run = group(side, -s * 0.25, 0, 0);
      run.rotation.y = (-s * Math.PI) / 2;
      for (let i = -3; i <= 3; i++) {
        const u = i * 1.23;
        m.box(run, steelMat, u, 3.25, 0.17, 0.046, 0.345, 0.345, 0.04);
        m.box(run, "#f1efe8", u, 1.36, 0.02, 0.216, 0.12, 0.032, 0.007);
        for (const sign of [-1, 1])
          m.tube(run, frameDarkMat, u + sign * 0.052, 1.36, 0.038, 0.033, 0.006).rotation.x =
            Math.PI / 2;
        if (Math.abs(i) > 1) continue;
        m.box(run, cabinetMat, u, 2.55, 0.23, 1.226, 0.73, 0.45, 0.012);
        for (const sign of [-1, 1]) {
          m.box(run, cabinetMat, u + sign * 0.305, 2.55, 0.459, 0.603, 0.717, 0.025, 0.006);
          m.box(run, steelMat, u + sign * 0.052, 2.39, 0.484, 0.013, 0.182, 0.03, 0.004);
        }
      }
      const at = s * 1.76;
      m.box(run, steelMat, at, 1.69, 0.18, 1.02, 0.032, 0.4);
      const stock = group(run, at, 1.706, 0.21);
      stock.scale.setScalar(0.78);
      m.mountProp!(stock, "reagent_set");
      const tick = this.plugin?.mountWall(run, m, s);
      if (tick) this.updates.push((world, _dt, t) => tick(world, t));
      m.bake(run);
    }
    const south = wallSegment(0, 1, depth / 2 - 0.34);
    const facade = group(south, 0, 0, depth / 2 - 5.275);
    m.box(facade, wallMat, 0, height / 2, 5.38, width, height, 0.21);
    for (const sign of [-1, 1]) {
      m.box(facade, frameDarkMat, sign * 2.84, 2.08, 5.21, 3.41, 1.64, 0.096, 0.012);
      for (let pane = -1; pane <= 1; pane++) {
        m.box(facade, "#465f69", sign * 2.84 + pane * 1.112, 2.08, 5.147, 1.078, 1.53, 0.026);
        m.box(facade, windowGlassMat, sign * 2.84 + pane * 1.112, 2.08, 5.124, 1.078, 1.53, 0.012);
      }
      m.box(facade, steelMat, sign * 0.524, 1.37, 5.184, 1.034, 2.75, 0.087);
      m.box(facade, frameDarkMat, sign * 0.55, 2.054, 5.134, 0.599, 0.844, 0.018, 0.009);
      m.box(facade, "#49616a", sign * 0.55, 2.054, 5.119, 0.546, 0.792, 0.018, 0.009);
      m.box(facade, frameDarkMat, sign * 0.116, 1.32, 5.111, 0.035, 0.466, 0.09, 0.008);
    }

    // Ceiling and suspended services share the same camera cutaway.
    this.ceilingGroup = group(room, 0, height, 0);
    const ceilMat = new T.MeshStandardMaterial({
      color: sterile ? "#f1f6ff" : "#eceee9",
      roughness: 0.82,
      side: T.DoubleSide,
    });
    const ledTrofferMat = new T.MeshBasicMaterial({ color: "#fafcff" });
    this.disposableMats.push(ceilMat, ledTrofferMat);
    const ceilPlane = new T.Mesh(new T.PlaneGeometry(width, depth), ceilMat);
    ceilPlane.rotation.x = Math.PI / 2;
    this.ceilingGroup.add(ceilPlane);
    this.disposableGeos.push(ceilPlane.geometry);
    const grid = group(this.ceilingGroup);
    for (let i = -8; i <= 8; i++)
      m.box(grid, "#b3b9ba", (i * width) / 18, -0.004, 0, 0.012, 0.008, depth);
    for (let i = -5; i <= 5; i++)
      m.box(grid, "#a4aaab", 0, -0.004, (i * depth) / 12, width, 0.008, 0.012);
    for (const x of [-1.8, 1.8]) {
      m.box(grid, steelMat, x, -0.02, 0, 0.77, 0.058, 0.68, 0.018);
      for (let i = -6; i <= 6; i++)
        m.box(grid, recessMat, x, -0.051, i * 0.042, 0.655, 0.007, 0.021);
    }
    ledTrofferMat.color.multiplyScalar(3.8);
    for (const cx of [-3.6, 0, 3.6]) {
      for (const cz of [-2.2, 1.6]) {
        m.box(grid, steelMat, cx, -0.013, cz, panelW + 0.08, 0.024, panelD + 0.08);
        const panel = new T.Mesh(new T.PlaneGeometry(panelW, panelD), ledTrofferMat);
        panel.rotation.x = Math.PI / 2;
        this.disposableGeos.push(panel.geometry);
        panel.position.set(cx, -0.027, cz);
        this.ceilingGroup.add(panel);
      }
    }

    this.mountBeacons(grid);
    m.bake(grid);
    grid.traverse((o) => {
      o.castShadow = false;
    });
    return south;
  }

  private mountBeacons(grid: T.Group) {
    const { width, height } = this.dimensions;
    const lens = this.models.finish("safety-beacon", {
      color: "#74645a",
      roughness: 0.23,
      clearcoat: 1,
      emissive: "#ff981e",
      emissiveIntensity: 0,
    });
    // Keep light counts stable even in cutaway views and at zero alert.
    const beams: T.SpotLight[] = [];
    for (const sign of [-1, 1]) {
      const rooms = this.level.lab?.rooms;
      const r = rooms?.[sign < 0 ? 0 : rooms.length - 1];
      const x = r ? (r.minX + r.maxX) / 2 : width * 0.29 * sign,
        z = r ? (r.minZ + r.maxZ) / 2 + sign * 0.66 : sign * 0.66;
      const top = ceilingAt(this.level, x, z);
      const mount = group(grid, 0, top - height, 0);
      this.models.tube(mount, this.models.steel, x, -0.052, z, 0.165, 0.104);
      this.models.tube(mount, lens, x, -0.17, z, 0.121, 0.14, 0.108);
      this.models.ring(mount, this.models.steel, x, -0.24, z, 0.108, 0.014);
      const beam = new T.SpotLight("#ffa438", 0, 13, 0.62, 0.72, 1.5);
      beam.position.set(x, top - 0.27, z);
      if (sign < 0) {
        // Keep the shader's shadow sampler count stable. Freeze this map
        // between emergencies and reuse the same spotlight for flame shadows.
        beam.castShadow = true;
        beam.shadow.mapSize.set(512, 512);
        beam.shadow.normalBias = 0.012;
        beam.shadow.bias = -0.00032;
        beam.shadow.autoUpdate = false;
        beam.shadow.needsUpdate = true;
      }
      this.scene.add(beam, beam.target);
      beams.push(beam);
    }
    const primary = beams[0]!;
    const beaconHome = primary.position.clone();
    const fog = this.scene.fog as T.Fog;
    const baseFog = fog.color.clone();
    const smoke = new T.Color("#76635d");
    this.updates.push((world, dt, t) => {
      const level = world.alertLevel,
        red = level >= 4;
      const tension = level === 5 ? 1 : red ? 0.63 : 0;
      const pulse = level < 3 ? 0 : (0.5 + 0.5 * Math.sin(t * (red ? 5.5 : 3.4))) ** 3;
      const fade = dt ? 1 - Math.exp(-dt * 3) : 1;
      primary.position.copy(beaconHome);
      primary.angle = 0.62;
      primary.shadow.autoUpdate = level >= 3;
      lens.emissive.setHex(red ? 0xff1705 : 0xff8f0a);
      lens.emissiveIntensity = level < 3 ? 0 : 0.46 + 5 * pulse;
      for (const beam of beams) {
        const sign = Math.sign(beam.position.x);
        const phase = t * (1.1 + 0.48 * tension) + sign * 0.58;
        beam.target.position.set(sign * 1.9 * Math.cos(phase), 0, sign * 4.7 * Math.sin(phase));
        beam.color.copy(lens.emissive);
        beam.intensity = red ? (78 + 124 * pulse) * tension : 56 * pulse;
      }
      this.renderer.toneMappingExposure = mix(
        this.renderer.toneMappingExposure,
        0.84 - 0.23 * tension,
        fade,
      );
      this.sunLight.intensity = mix(
        this.sunLight.intensity,
        (this.theme.sunIntensity ?? 2.15) * (1 - 0.5 * tension),
        fade,
      );
      fog.near = mix(fog.near, 28 - 24 * tension, fade);
      fog.far = mix(fog.far, 72 - 43 * tension, fade);
      fog.color.copy(baseFog).lerp(smoke, tension);
    });
    // The actual flame intensities are updated by station callbacks.
    this.updateShadowLight = (world, t) => {
      let fire: T.PointLight | undefined;
      for (const light of this.fireLights.values())
        if (light.intensity > 0) {
          fire = light;
          break;
        }
      this.vfx.setFireLight(fire);
      if (!fire || world.alertLevel >= 4) return;
      fire.getWorldPosition(primary.position);
      primary.position.y += 0.12 * Math.sin(15 * t);
      primary.target.position.set(
        primary.position.x * 0.55 + 0.25 * Math.cos(t * 7),
        0,
        primary.position.z * 0.55 + 0.64,
      );
      primary.angle = 1.24;
      primary.color.copy(fire.color);
      primary.intensity = fire.intensity * 1.65;
      primary.shadow.autoUpdate = true;
    };
  }

  private updateShadowLight!: (world: WorldState, t: number) => void;

  private cleanroomTrim() {
    const frame = this.models.finish("anodized shower frame", {
      color: "#5f727a",
      metalness: 0.51,
      roughness: 0.6,
      envMapIntensity: 0.72,
    });
    microFinish(frame, true);
    return frame;
  }

  private mountSink(room: T.Group, sinkX: number, sinkZ: number) {
    const m = this.models;
    const basin = group(room, sinkX, counterHeight, sinkZ);
    m.box(basin, m.steel, 0, -0.069, 0, 0.66, 0.01, 0.5, 0.005);
    for (const side of [-1, 1]) {
      m.box(basin, m.steel, side * 0.325, -0.03, 0, 0.012, 0.074, 0.5);
      m.box(basin, m.steel, 0, -0.03, side * 0.245, 0.65, 0.074, 0.012);
      m.box(basin, m.steel, side * 0.339, 0.006, 0, 0.042, 0.013, 0.56, 0.005);
      m.box(basin, m.steel, 0, 0.006, side * 0.259, 0.64, 0.013, 0.042, 0.005);
    }
    m.tube(basin, "#26373b", 0, -0.063, 0, 0.041, 0.004);
    m.ring(basin, m.steel, 0, -0.06, 0, 0.04, 0.004);
    for (let i = -2; i <= 2; i++)
      m.box(
        basin,
        m.steel,
        i * 0.012,
        -0.06,
        0,
        0.005,
        0.003,
        2 * Math.sqrt(0.04 ** 2 - (i * 0.012) ** 2),
      );
    // Green twin eyewash heads flank the gooseneck.
    for (const side of [-1, 1]) {
      m.tube(basin, m.steel, side * 0.226, 0.061, 0.296, 0.012, 0.122);
      const head = group(basin, side * 0.226, 0.13, 0.296);
      head.rotation.z = side * 0.42;
      m.tube(head, "#00966d", 0, 0, 0, 0.018, 0.04, 0.037);
      m.tube(head, "#e1f3ed", 0, 0.021, 0, 0.029, 0.004);
    }
    m.bake(basin);
    this.loadGlbInto(group(basin, 0, 0, 0.222), "tap.glb", 0.42, Math.PI, undefined, 0, false);
    this.addPropPickBox(
      "lab_sink",
      "lab_sink",
      "实验水槽与洗眼台",
      sinkX,
      counterHeight,
      sinkZ,
      0.95,
      0.72,
      0.75,
    );
  }

  private mountPartitions(room: T.Group, partitions: PartitionSpec[]) {
    const m = this.models,
      portals = this.level.lab?.portals ?? [];
    const paints = {
      refractory: "#b99c81",
      shielded: "#515968",
      cleanroom: "#deeeec",
      drywall: "#d7d8d2",
      "low-wall": "#b6c2c6",
      glass: "#c2e5ee",
    };
    const frost = m.finish("etched stripe", {
      color: "#e2f5f6",
      roughness: 0.54,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    for (const p of partitions) {
      const alongZ = p.d >= p.w,
        length = Math.max(p.w, p.d),
        thickness = Math.min(p.w, p.d);
      const glass = p.kind === "glass",
        low = p.kind === "low-wall",
        shield = p.kind === "shielded";
      const top =
        p.height ??
        (low
          ? 1.12
          : this.level.lab?.rooms?.length
            ? ceilingAt(this.level, p.x, p.z)
            : glass
              ? 2.74
              : 2.51);
      const panel = glass
        ? borosilicate("#d7e4e8", 0.21, 0.15)
        : m.finish("partition/" + p.kind, {
            color: paints[p.kind],
            roughness: shield ? 0.35 : 0.76,
            metalness: shield ? 0.52 : 0.04,
          });
      if (glass) this.disposableMats.push(panel);
      const frame = group(room, p.x, 0, p.z);
      if (!alongZ) frame.rotation.y = Math.PI / 2;
      const center = alongZ ? p.z : p.x;
      const spans = portalCuts(portals, alongZ, alongZ ? p.x : p.z, thickness, {
        start: center - length / 2,
        end: center + length / 2,
      });
      const section = (start: number, end: number, bottom: number) => {
        const mid = (start + end) / 2,
          span = end - start;
        if (span < 0.001 || bottom >= top) return;
        this.partitionBounds.push(
          this.pickBox(
            p.x + (alongZ ? 0 : mid),
            bottom,
            p.z + (alongZ ? mid : 0),
            alongZ ? thickness : span,
            top - bottom,
            alongZ ? span : thickness,
          ),
        );
        m.box(
          frame,
          panel,
          0,
          (top + bottom) / 2,
          mid,
          glass ? 0.027 : thickness - 0.012,
          top - bottom,
          span,
        );
        // A taller neighbour needs an opaque riser above the lower roof.
        if (!low && this.level.lab?.rooms?.length) {
          const x = p.x + (alongZ ? 0 : mid),
            z = p.z + (alongZ ? mid : 0);
          const higher = Math.max(
            ...this.level.lab.rooms
              .filter(
                (r) =>
                  x >= r.minX - 0.001 &&
                  x <= r.maxX + 0.001 &&
                  z >= r.minZ - 0.001 &&
                  z <= r.maxZ + 0.001,
              )
              .map((r) => r.height ?? 4),
          );
          if (higher > top)
            m.box(frame, "#87949e", 0, (higher + top) / 2, mid, thickness, higher - top, span);
        }
        if (glass && bottom < 1.2 && top > 1.45)
          m.box(frame, frost, 0, 1.31, mid, 0.032, 0.19, span);
        if (p.kind === "refractory")
          for (let y = bottom + 0.32; y < top; y += 0.32)
            m.box(frame, "#786855", 0, y, mid, thickness, 0.009, span);
        if (shield || p.kind === "cleanroom") {
          const seam = shield ? "#b57c53" : "#618989";
          for (let z = start + 0.92; z < end; z += 0.92)
            m.box(frame, seam, 0, (top + bottom) / 2, z, thickness, top - bottom, 0.012);
          if (bottom < 1.2) m.box(frame, seam, 0, 1.2, mid, thickness + 0.018, 0.074, span);
        }
        for (const z of [start, end])
          m.box(frame, m.steel, 0, (top + bottom) / 2, z, thickness, top - bottom, 0.043);
        for (const y of [bottom + 0.027, top - 0.027])
          m.box(frame, this.cleanroomTrim(), 0, y, mid, thickness + 0.01, 0.054, span);
      };
      if (
        p.passThroughZ !== undefined &&
        top > 2 &&
        !portals.some(
          (q) =>
            q.kind === "pass-through" &&
            Math.abs(q.z - p.passThroughZ!) < 0.1 &&
            Math.abs(q.x - p.x) < 0.15,
        )
      ) {
        const mid = p.passThroughZ - p.z,
          edge = 0.49;
        section(-length / 2, mid - edge, counterHeight);
        section(mid + edge, length / 2, counterHeight);
        section(mid - edge, mid + edge, 1.93);
        if (glass) hatchTrim(m, frame, mid, edge);
        for (const sign of [-1, 1]) {
          m.box(frame, m.steel, 0, 1.94, mid + sign * edge, 0.8, 0.064, 0.068);
          m.box(frame, m.steel, sign * 0.375, 1.94, mid, 0.055, 0.066, 0.98);
          m.box(frame, m.steel, 0, counterHeight + 0.018, mid + sign * edge, 0.85, 0.036, 0.052);
        }
      } else for (const { start, end } of spans) section(start - center, end - center, 0);
      m.bake(frame);
    }
  }

  private mountPortals(room: T.Group) {
    const m = this.models;
    const glass = m.finish("safety glazing", {
      color: "#95d8e6",
      roughness: 0.11,
      clearcoat: 1,
      transparent: true,
      opacity: 0.23,
      depthWrite: false,
    });
    const copper = m.finish("RF shielding", { color: "#b67852", metalness: 0.74, roughness: 0.31 });
    const steel = m.finish("fire leaf", { color: "#586068", metalness: 0.47, roughness: 0.46 });
    for (const p of this.level.lab?.portals ?? []) {
      const alongZ = p.orientation === "z",
        w = p.width;
      const air = p.kind === "airlock",
        fire = p.kind === "fire-door",
        mag = p.kind === "mag-shield",
        hatch = p.kind === "pass-through";
      const height = Math.max(
        ...(this.level.lab?.rooms ?? [])
          .filter((r) => r.id === p.fromRoom || r.id === p.toRoom)
          .map((r) => r.height ?? 4),
        2.8,
      );
      const frame = group(room, p.x, 0, p.z);
      frame.name = p.id;
      if (alongZ) frame.rotation.y = -Math.PI / 2;
      const casing = mag ? copper : fire ? steel : m.steel;
      // The transfer arm passes through the shield opening with the wrist raised.
      const top = hatch ? 1.92 : mag ? 3.04 : 2.38,
        bottom = hatch ? counterHeight : 0;
      const block = (y: number, h: number, width: number, depth: number) =>
        this.pickBox(p.x, y, p.z, alongZ ? depth : width, h, alongZ ? width : depth);
      this.partitionBounds.push(block(top, height - top, w, 0.15));
      m.box(
        frame,
        mag || fire ? steel : "#ccd7da",
        0,
        (height + top) / 2,
        0,
        w,
        height - top,
        0.15,
      );
      m.box(frame, casing, 0, top + 0.09, 0, w + 0.16, 0.18, 0.31);
      for (const sign of [-1, 1])
        m.box(frame, casing, (sign * w) / 2, (top + bottom) / 2, 0, 0.086, top - bottom, 0.29);
      if (hatch) {
        this.partitionBounds.push(block(0, top, w, 0.18));
        m.box(frame, "#859aa5", 0, bottom / 2, 0, w, bottom, 0.16);
        m.box(frame, m.steel, 0, bottom - 0.03, 0, w + 0.13, 0.06, 0.75);
        for (const sign of [-1, 1]) {
          m.box(frame, glass, 0, 1.445, sign * 0.107, w - 0.07, 0.95, 0.016);
          for (const y of [1, 1.89])
            m.box(frame, m.light("#9a83ff"), 0, y, sign * 0.132, w - 0.08, 0.019, 0.027);
          m.box(frame, m.steel, 0.35 * w, 1.45, sign * 0.164, 0.025, 0.26, 0.044);
        }
        m.bake(frame);
        continue;
      }
      const led = m.finish("interlock/" + p.id, { color: "#21383f", emissive: "#38cde4" });
      m.box(frame, m.steel, 0, 0.005, 0, w + 0.1, 0.01, mag ? 0.71 : 0.33);
      for (const sign of [-1, 1]) {
        m.box(frame, "#1a2935", 0, 0.011, sign * 0.114, w, 0.005, 0.016);
        m.box(frame, "#17232b", 0, top + 0.092, sign * (air ? 0.48 : 0.162), 0.39, 0.105, 0.035);
        m.box(frame, led, 0, top + 0.092, sign * (air ? 0.5 : 0.184), 0.27, 0.042, 0.014);
        if (air) m.box(frame, led, sign * (w / 2 - 0.04), top / 2, 0, 0.022, top, 0.334);
      }
      if (air) {
        m.box(frame, m.steel, 0, top + 0.09, 0, w - 0.16, 0.19, 0.94);
        for (const z of [-0.34, 0.34])
          for (let i = -3; i <= 3; i++) {
            m.tube(frame, steel, (i * w) / 8, top - 0.018, z, 0.047, 0.05, 0.031);
            m.tube(frame, led, (i * w) / 8, top - 0.045, z, 0.02, 0.006);
          }
      }
      if (fire || mag)
        for (const sign of [-1, 1]) {
          m.tube(frame, steel, 0, top + 0.19, sign * 0.14, 0.094, 0.028);
          m.tube(frame, led, 0, top + 0.253, sign * 0.14, 0.075, 0.109);
        }
      if (mag) {
        const mark = display(m, frame, w, 0.64, 1024, 1.2);
        mark.panel.rotation.x = -Math.PI / 2;
        mark.panel.position.y = 0.016;
        const c = mark.brush;
        c.fillStyle = "#ffbf0f";
        c.fillRect(0, 0, 1024, mark.canvas.height);
        c.fillStyle = "#141823";
        c.transform(1, 0, -0.68, 1, 0, 0);
        for (let i = 0; i < 1700; i += 142) c.fillRect(i, 0, 71, mark.canvas.height);
      }
      for (const sign of [-1, 1]) {
        // A local +Z face looks towards -X on a Z-running partition.
        // Sample across the threshold to label the room being entered.
        const destination = roomAt(
          this.level,
          p.x + (alongZ ? sign * 0.25 : 0),
          p.z - (alongZ ? 0 : sign * 0.25),
        );
        if (!destination && !mag) continue;
        const plaque = group(frame, 0, top + 0.49, sign * 0.088);
        if (sign < 0) plaque.rotation.y = Math.PI;
        const { brush: b, canvas } = display(
          m,
          plaque,
          Math.min(w, 1.52),
          0.32,
          1024,
          mag ? 1.75 : 1.2,
        );
        b.fillStyle = mag ? "#ffb609" : "#132939";
        b.fillRect(0, 0, 1024, canvas.height);
        if (!mag && destination) {
          b.fillStyle = roomPalette(destination).accent;
          b.fillRect(0, 0, 36, canvas.height);
        }
        b.fillStyle = mag ? "#181b25" : "#edfcff";
        b.font = "bold 76px sans-serif";
        b.textAlign = "center";
        b.textBaseline = "middle";
        b.fillText(
          mag ? "⚠ 强磁区 / 禁带铁磁物品" : destination!.name,
          512,
          canvas.height / 2,
          965,
        );
      }
      // Sliding glass runs outside the fixed glazing and jambs. Opaque walls
      // conceal their leaves in a pocket within the partition.
      const track = p.kind === "sliding-glass" ? 0.21 : 0;
      if (track) m.box(frame, casing, 0, top + 0.022, track - 0.04, w * 2, 0.044, 0.19);
      m.bake(frame);
      const leaves = [-1, 1].map((sign) => {
        const leaf = group(frame, (sign * w) / 4, 0, track);
        const width = w / 2;
        if (fire || mag) {
          const material = mag ? copper : steel;
          if (mag) m.box(leaf, material, 0, top / 2, 0, width - 0.006, top, 0.085);
          else {
            m.box(leaf, material, 0, 0.664, 0, width - 0.006, 1.328, 0.085);
            m.box(leaf, material, 0, 2.066, 0, width - 0.006, 0.628, 0.085);
            m.box(leaf, glass, 0, 1.54, 0, width - 0.01, 0.428, 0.03);
            for (const side of [-1, 1])
              m.box(leaf, material, side * width * 0.409, 1.54, 0, 0.175 * width, 0.428, 0.085);
            for (const y of [1.33, 1.75]) m.box(leaf, m.steel, 0, y, 0, width, 0.04, 0.096);
          }
          for (const y of [0.22, 1.12, 2.14])
            m.box(leaf, mag ? steel : "#d34425", 0, y, 0, width, 0.098, 0.094);
          m.box(leaf, mag ? "#feb51b" : "#ff8c33", 0, 1.19, 0, width, 0.022, 0.094);
        } else {
          m.box(leaf, glass, 0, top / 2, 0, width, top, 0.027);
          for (const y of [0.056, top - 0.056]) m.box(leaf, m.steel, 0, y, 0, width, 0.112, 0.057);
          for (const y of [1.11, 1.27])
            m.box(leaf, air ? "#67cabe" : "#c8dfe5", 0, y, 0, width, 0.058, 0.033);
        }
        m.box(leaf, casing, -sign * (width / 2 - 0.018), top / 2, 0, 0.036, top, 0.105);
        m.bake(leaf);
        const box = block(0, top, width, 0.105);
        box.translate(new T.Vector3(alongZ ? -track : 0, 0, alongZ ? 0 : track));
        this.partitionBounds.push(box);
        return { leaf, box, sign };
      });
      this.updates.push((world, _dt, t) => {
        let open = world.doorOpen[p.id] ?? 0;
        const transfer = world.robotTransfer;
        if (
          mag &&
          transfer &&
          transfer.toStationId === this.level.magneticHazard?.targetStationId
        ) {
          const phase = transfer.elapsed / transfer.duration;
          open = Math.max(open, smooth(phase, 0.25, 0.5) - smooth(phase, 0.9, 1));
        }
        led.emissive.setHex(open > 0.1 ? 0x20ffc3 : fire || mag ? 0xff8416 : 0x17dbff);
        led.emissiveIntensity = air && open > 0.1 ? 2.4 + 1.5 * Math.sin(10 * t) : 1.6;
        for (const { leaf, sign, box } of leaves) {
          const offset = sign * w * (0.25 + 0.5 * smooth(open, 0, 1));
          leaf.position.x = offset;
          const mid = (alongZ ? p.z : p.x) + offset;
          box.min[p.orientation] = mid - w / 4;
          box.max[p.orientation] = mid + w / 4;
        }
      });
    }
  }

  private mountCleanroom(room: T.Group) {
    const m = this.models;
    const glass = m.finish("shower glazing", {
      color: "#b1d6de",
      roughness: 0.46,
      envMapIntensity: 0.45,
      opacity: 0.18,
      transparent: true,
      depthWrite: false,
    });
    const frame = this.cleanroomTrim();
    for (const shower of this.level.airShowers ?? []) {
      const w = shower.maxX - shower.minX,
        d = shower.maxY - shower.minY;
      const portal = group(room, shower.minX + w / 2, 0, shower.minY + d / 2);
      const gate = this.level.lab?.portals?.find(
        (p) =>
          p.kind === "airlock" &&
          p.x >= shower.minX &&
          p.x <= shower.maxX &&
          p.z >= shower.minY &&
          p.z <= shower.maxY,
      );
      if (gate) {
        this.mountShowerWash(shower.id, portal.position);
        continue;
      }
      const light = m.finish("nozzles-" + shower.id, { color: "#d6dee1", emissive: "#c6e6ff" });
      for (const side of [-1, 1]) {
        for (const z of [-d / 2, d / 2]) {
          m.box(portal, m.steel, side * (w / 2 - 0.09), 1.18, z, 0.09, 2.36, 0.086, 0.019);
          m.box(portal, light, side * (w / 2 - 0.046), 1.2, z, 0.015, 2.25, 0.03);
        }
        m.box(portal, frame, side * (w / 2 - 0.09), 2.43, 0, 0.18, 0.16, d + 0.13, 0.024);
        m.box(portal, light, side * (w / 2 - 0.09), 2.349, 0, 0.11, 0.014, d);
        m.box(portal, light, (side * w) / 2, 2.43, 0, 0.014, 0.057, d);
        m.box(portal, light, side * (w / 2 - 0.09), 0.006, 0, 0.036, 0.01, d);
        for (let i = -3; i <= 3; i++)
          m.tube(portal, m.steel, side * (w / 2 - 0.09), 2.33, (i * d) / 8, 0.035, 0.042);
      }
      // A glazed centre keeps the operator visible from above.
      m.box(portal, glass, 0, 2.46, 0, w - 0.36, 0.035, d);
      for (const z of [-d / 2, d / 2]) m.box(portal, frame, 0, 2.43, z, w - 0.36, 0.14, 0.12);
      for (let i = -6; i <= 6; i++)
        m.box(portal, frame, 0, 2.4, (i * d) / 15, w - 0.36, 0.026, 0.042).rotation.x = -0.38;
      m.bake(portal);

      this.mountShowerWash(shower.id, portal.position, light);
    }
  }

  private mountShowerWash(id: string, position: T.Vector3, light?: T.MeshStandardMaterial) {
    const wash = new T.PointLight("#cbebff", 0, 3);
    wash.position.y = 2.26;
    wash.position.add(position);
    this.scene.add(wash);
    this.showerFlashes.set(id, 0);
    this.updates.push((_world, dt) => {
      const pulse = this.showerFlashes.get(id)!;
      if (light) light.emissiveIntensity = 0.7 + 6 * pulse;
      wash.intensity = 0.5 + 4 * pulse;
      this.showerFlashes.set(id, Math.max(0, pulse - dt / 0.57));
    });
  }

  private mountHubRings(room: T.Group) {
    const m = this.models,
      hub =
        this.level.obstacles.find((o) => o.id === "robot-hub") ??
        (!this.level.lab?.rooms?.length ? this.level.obstacles[0] : undefined);
    if (!hub) return;
    const rings = group(room, (hub.minX + hub.maxX) / 2, 0.007, (hub.minY + hub.maxY) / 2);
    const radius = Math.hypot(hub.maxX - hub.minX, hub.maxY - hub.minY) / 2;
    const graphite = m.finish("anodized-graphite", {
      color: "#3c4246",
      metalness: 0.66,
      roughness: 0.34,
    });
    const brass = m.finish("satin-brass", { color: "#bf9d64", metalness: 0.84, roughness: 0.29 });
    microFinish(brass, true);
    for (const [r, width, mat] of [
      [radius, 0.041, graphite],
      [radius + 0.18, 0.023, brass],
      [radius + 0.26, 0.011, graphite],
    ] as const) {
      m.surface(rings, mat, new T.RingGeometry(r, r + width, 128)).rotation.x = -Math.PI / 2;
    }
    for (let i = 0; i < 60; i++) {
      const a = (i * Math.PI) / 30,
        r = radius + 0.094;
      m.box(
        rings,
        i % 5 ? graphite : brass,
        r * Math.sin(a),
        0,
        r * Math.cos(a),
        0.022,
        0.007,
        i % 5 ? 0.043 : 0.107,
      ).rotation.y = a;
    }
    m.bake(rings);
    const boost = new T.PointLight("#36e7ff", 0, 8);
    boost.position.set(0, 3.23, 0);
    rings.add(boost);
    this.updates.push((w, dt, t) => {
      const alert = w.powerOverload,
        fast = w.overclockUntil > w.elapsed;
      const pulse = 0.5 + 0.5 * Math.sin(t * 7.8);
      const fade = 1 - Math.exp(-dt * 9);
      boost.color.lerp(this.lightColor.setHex(alert ? 0xff3813 : 0x2beaff), fade);
      boost.intensity = mix(boost.intensity, alert ? 5 + pulse * 12 : fast ? 9 : 0, fade);
    });
  }

  private loadGlbInto(
    parent: T.Group,
    file: string,
    targetHeight: number | null,
    rotY = 0,
    onLoaded?: (root: T.Group) => void,
    yOffset = 0,
    contactShadow = true,
  ): void {
    const mount = loadGlbTemplate(file).then((template) => {
      if (this.disposed) return;
      const root = template.clone(true);
      if (targetHeight === null) {
        parent.add(root);
        onLoaded?.(root);
        return;
      }
      root.rotation.y = rotY;
      root.updateMatrixWorld(true);
      const box = new T.Box3().setFromObject(root);
      const size = box.getSize(new T.Vector3());
      const scale = targetHeight / Math.max(0.02, size.y);
      root.scale.setScalar(scale);
      root.updateMatrixWorld(true);
      const scaledBox = new T.Box3().setFromObject(root);
      const center = scaledBox.getCenter(new T.Vector3());
      root.position.set(-center.x, yOffset - scaledBox.min.y, -center.z);

      parent.add(root);
      if (contactShadow) {
        const shade = this.models.contact(
          parent,
          0,
          0,
          size.x * scale * 1.54,
          size.z * scale * 1.62,
        );
        shade.position.y += yOffset;
      }
      onLoaded?.(root);
    });
    this.mounts.push(mount);
  }

  // Measure the seated model in world space, before moving joints or adding effects.
  private registerModelPickBox(stationId: string, ...parts: T.Object3D[]) {
    const box = new T.Box3();
    for (const part of parts) {
      part.updateWorldMatrix(true, false);
      box.expandByObject(part);
    }
    this.stationBounds.push({ stationId, box });
    return box;
  }

  private addStationPickBox(stationId: string, x: number, z: number, w = 1.35, h = 1.5, d = 1.2) {
    this.stationBounds.push({ stationId, box: this.pickBox(x, counterHeight, z, w, h, d) });
  }

  private pickBox(x: number, y: number, z: number, w: number, h: number, d: number) {
    return new T.Box3(
      new T.Vector3(x - w / 2, y, z - d / 2),
      new T.Vector3(x + w / 2, y + h, z + d / 2),
    );
  }

  private addPropPickBox(
    propId: string,
    manualId: string,
    label: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    this.propBounds.push({ propId, manualId, label, box: this.pickBox(x, y, z, w, h, d) });
  }

  private createSpillTray(parent: T.Group, w: number, d: number, accentHex: string): void {
    const m = this.models;
    const tray = group(parent);
    tray.scale.set(w, 1, d);
    m.mountProp!(tray, "tray");
    m.contact(parent, 0, 0, w * 1.5, d * 1.55);
    for (const side of [-1, 1]) {
      m.box(parent, accentHex, 0, 0.025, side * d * 0.5, w * 0.43, 0.017, 0.005, 0.002);
    }
  }

  private mountSafety(base: T.Group, spec: LevelStationSpec) {
    const m = this.models,
      id = spec.id;
    const { x, y, z } = base.position;
    base.rotation.y = dockYaw(this.level, id, x, z, 0);
    const bucket = spec.kind === "sand_bucket",
      gas = /argon|gas/.test(id),
      bsc = /bsc|biosafety/.test(id),
      hood = id.includes("fume_hood");
    const height = bucket ? 0.62 : gas ? 1.58 : bsc ? 2.05 : hood ? 1.42 : 0.47;
    const target = group(base, 0, height * 0.55, bucket ? 0 : 0.16);
    this.handTargets.set(id, target);
    this.inlets.set(id, target);
    if (bucket) {
      this.loadGlbInto(base, "fire_sand_bucket.glb", height, 0, (root) => {
        this.registerModelPickBox(id, root);
        const red = m.finish("fire enamel", {
          color: "#db2417",
          metalness: 0.28,
          roughness: 0.32,
          clearcoat: 0.62,
        });
        root.traverse((node) => {
          if (
            node instanceof T.Mesh &&
            ["Powder coated steel", "Rolled red rim"].includes(node.material.name)
          )
            node.material = red;
        });
        m.oval(
          root,
          m.finish("silica", { color: "#e7b664", roughness: 0.97 }),
          0,
          0.21,
          0.009,
          0.145,
          0.04,
          0.096,
        );
      });
      return;
    }
    const led = m.finish("safety/" + id, { color: "#2b3a3e", emissive: "#ffae10" });
    let sash: JointRig | undefined,
      wheel: JointRig | undefined,
      upper: JointRig | undefined,
      outer: JointRig | undefined;
    if (gas) {
      this.loadGlbInto(base, "gas_cylinder.glb", height, 0, (root) => {
        this.registerModelPickBox(id, root);
        wheel = captureJoint(root, "wheel_link", [0, 1, 0], "revolute");
        upper = captureJoint(root, "upper_link", [0, 0, 1], "revolute");
        outer = captureJoint(root, "outer_link", [0, 0, 1], "revolute");
        for (const gauge of [upper, outer]) {
          if (!gauge) continue;
          const { x, y, z } = gauge.restPos;
          m.ring(gauge.node.parent!, led, x, y, z + 0.005, 0.031, 0.0035).rotation.x = 0;
        }
        if (wheel) {
          wheel.node.add(target);
          target.position.set(0, 0.008, 0);
          m.box(wheel.node, "#fff2bf", 0, 0.008, 0.019, 0.005, 0.003, 0.032);
        }
        m.ring(root, led, 0, 0.004, 0, 0.18, 0.004);
      });
    } else if (hood || bsc) {
      if (hood) exhaust(this.bay, base);
      else hepaTrunk(this.bay, base, height);
      // Stand the hood strip off the side posts to clear the sliding sash.
      const rail = group(base, 0, bsc ? 1.72 : 1.36, bsc ? 0.336 : 0.565);
      if (hood)
        for (const side of [-1, 1]) {
          m.box(rail, m.steel, side * 0.55, 0, 0, 0.13, 0.065, 0.055);
          m.box(rail, m.steel, side * 0.59, 0, -0.094, 0.028, 0.065, 0.17);
        }
      this.loadGlbInto(base, bsc ? "biosafety_cabinet.glb" : "fume_hood.glb", height, 0, (root) => {
        this.registerModelPickBox(id, root, rail);
        sash = bsc
          ? captureJoint(root, "sash_lift_link", [0, 0.987688, -0.156434], "prismatic")
          : captureJoint(root, "sash_link", [0, 1, 0], "prismatic");
        const control = bsc ? root.getObjectByName("key_blower_link") : sash?.node;
        if (control) {
          control.add(target);
          target.position.set(0, 0, bsc ? 0.003 : 0.048);
        }
        root.traverse((node) => {
          if (
            node instanceof T.Mesh &&
            ["Opal tube", "Status green", "Blue backlight"].includes(node.material.name)
          )
            node.material = led;
        });
      });
      m.box(rail, "#253742", 0, 0, 0, 0.98, 0.086, 0.074, 0.012);
      for (let i = -5; i <= 5; i++) m.box(rail, led, i * 0.078, 0, 0.04, 0.068, 0.019, 0.01);
      const flow = group(base);
      const air = m.finish("air/" + id, {
        color: "#a6edff",
        emissive: "#a8fffe",
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      });
      for (let i = -3; i <= 3; i++) m.box(flow, air, i * 0.11, 0, 0.17, 0.006, 0.107, 0.006);
      m.bake(rail);
      this.updates.push((world, _dt, t) => {
        const phase = (t * 0.92) % 1;
        flow.visible = !!world.stations[id]?.safetyEnabled;
        flow.position.y = bsc ? 1.21 - phase * 0.44 : 0.32 + phase * 0.55;
        air.opacity = 0.42 * Math.sin(phase * Math.PI);
      });
    } else {
      this.stationBounds.push({ stationId: id, box: this.pickBox(x, y, z, 0.61, height, 0.61) });
      m.box(base, m.steel, 0, 0.205, 0, 0.58, 0.41, 0.29, 0.03);
      m.box(base, "#24303e", 0, 0.21, 0.147, 0.48, 0.32, 0.024, 0.012);
      const rocker = group(base, 0, 0.21, 0.173);
      m.box(rocker, "#344357", 0, 0, 0, 0.16, 0.22, 0.062, 0.018);
      m.box(rocker, led, 0, 0.067, 0.033, 0.095, 0.025, 0.009);
      m.tube(base, led, 0, 0.44, 0, 0.065, 0.055);
      this.updates.push(
        (world, dt) =>
          (rocker.rotation.x = T.MathUtils.damp(
            rocker.rotation.x,
            world.stations[id]?.safetyEnabled ? -0.32 : 0.32,
            14,
            dt,
          )),
      );
    }
    this.updates.push((world, dt, t) => {
      const on = world.stations[id]?.safetyEnabled;
      led.emissive.setHex(on ? (bsc ? 0x84dfff : 0x10f69a) : 0xff8b14);
      led.emissiveIntensity = on ? 2.4 : 1.4 + 1.17 * Math.sin(5 * t);
      setJointValue(sash, bsc ? (on ? 0.18 : 0) : on ? 0 : -0.32, dt, 6);
      setJointValue(wheel, on ? Math.PI * 1.55 : 0, dt, 4);
      setJointValue(upper, on ? 0.85 : -0.75, dt, 7);
      setJointValue(outer, on ? 1.32 : -0.8, dt, 5);
    });
  }

  private buildRealisticStation(spec: LevelStationSpec, [x, z]: [number, number]): void {
    const m = this.models;
    const bench = benchAt(this.level, x, z);
    const sideBench = bench && Math.abs(Math.sin(bench.angle ?? 0)) > 0.95;
    const safety = spec.kind === "safety_control" || spec.kind === "sand_bucket";
    const floorStanding = !bench && (safety || spec.kind === "processor");
    const base = group(this.scene, x, floorStanding ? 0 : counterHeight, z);
    if (sideBench && !this.level.lab?.rooms?.length) {
      x = bench.x + Math.sin(bench.angle ?? 0) * (bench.d / 2 - 0.57);
      base.position.x = x;
    }
    const anchor = base.getWorldPosition(new T.Vector3());
    this.stationAnchors.set(spec.id, anchor);
    const impulse = this.bay.getStationImpulse(spec.id);
    if (!floorStanding && spec.kind !== "deliver")
      this.updates.push(() => {
        const kick = impulse.insert * Math.cos((1 - impulse.insert) * 11) * 0.048;
        base.scale.set(1 + kick * 0.45, 1 - kick, 1 + kick * 0.45);
      });
    const accent = spec.tint ?? this.level.theme.accentColor;

    if (safety) {
      this.mountSafety(base, spec);
      return;
    }
    const yaw = dockYaw(this.level, spec.id, x, z, bench?.angle ?? 0);
    const side = Math.abs(Math.sin(yaw)) > 0.95;
    if (spec.kind === "source")
      this.addStationPickBox(spec.id, x, z, side ? 0.88 : 1.24, 0.36, side ? 1.24 : 0.88);
    else if (spec.kind === "tray") this.addStationPickBox(spec.id, x, z, 1, 0.4, 0.86);
    else if (spec.kind === "bin")
      this.addStationPickBox(spec.id, x, z, side ? 0.86 : 1.02, 0.68, side ? 1.02 : 0.86);
    else if (spec.kind === "extinguisher") this.addStationPickBox(spec.id, x, z, 0.68, 0.9, 0.68);
    else if (spec.kind === "breaker") this.addStationPickBox(spec.id, x, z, 0.9, 0.52, 0.9);
    else if (spec.kind === "deliver") this.addStationPickBox(spec.id, x, z, 2.1, 1.52, 1.42);
    else if (!floorStanding) this.addStationPickBox(spec.id, x, z, 1.3, 1.45, 1.25);

    if (spec.kind === "processor") {
      const fireLight = new T.PointLight("#ff7c24", 0, 9.5, 1.6);
      fireLight.position.set(0, 0.85, 0.2);
      base.add(fireLight);
      this.fireLights.set(spec.id, fireLight);
    }

    if (spec.kind === "breaker" || spec.kind === "processor") {
      this.damageSurfaces.set(spec.id, base);
      let marked = false;
      this.updates.push((world, dt) => {
        const st = world.stations[spec.id];
        if (!st?.charred) {
          marked = false;
          return;
        }
        if (!marked) {
          this.vfx.addScorch(x, anchor.y + (floorStanding ? 0.004 : 0.037), z, 1.22);
          marked = true;
        }
        if (!st.onFire)
          this.vfx.emitSoot(
            spec.id,
            x,
            counterHeight + (spec.kind === "breaker" ? 0.46 : 0.84),
            z,
            dt,
          );
      });
    }
    if (spec.kind === "breaker") {
      base.rotation.y = yaw;
      const graphite = m.finish("breaker", { color: "#263448", metalness: 0.5, roughness: 0.31 });
      m.box(base, graphite, 0, 0.104, 0, 0.78, 0.208, 0.88, 0.04);
      m.box(base, m.steel, 0, 0.21, 0, 0.74, 0.036, 0.83, 0.014);
      const pendant = group(base, 0, 0.31, 0.185);
      pendant.rotation.x = 0.35;
      m.box(pendant, graphite, 0, -0.027, 0, 0.57, 0.054, 0.413, 0.019);
      this.loadGlbInto(pendant, "teach_pendant.glb", 0.145);
      const beacon = m.finish("breaker-dome", {
        color: "#0c4151",
        emissive: "#20faff",
        clearcoat: 1,
      });
      m.tube(base, graphite, 0, 0.29, -0.204, 0.184, 0.132);
      m.ring(base, m.steel, 0, 0.354, -0.204, 0.163, 0.026);
      m.ring(base, beacon, 0, 0.277, -0.204, 0.185, 0.012);
      const dome = m.oval(base, beacon, 0, 0.354, -0.204, 0.143, 0.148, 0.143);
      const target = group(base, 0, 0.5, -0.204);
      this.handTargets.set(spec.id, target);
      this.inlets.set(spec.id, target);
      const glow = new T.PointLight("#24cfff", 0, 2.45);
      target.add(glow);
      this.updates.push((w, dt, t) => {
        const alert = w.powerOverload,
          fast = w.overclockUntil > w.elapsed;
        const blink = Math.sin(t * 15) > 0;
        beacon.emissive.setHex(alert ? (blink ? 0xff2010 : 0xff870b) : fast ? 0x4affff : 0x06c7dd);
        beacon.emissiveIntensity =
          (alert ? (blink ? 4.6 : 0.98) : fast ? 3.2 : 0.82) + 2 * impulse.assist;
        glow.color.copy(beacon.emissive);
        glow.intensity = 0.45 * beacon.emissiveIntensity;
        dome.scale.y = 0.148 - 0.075 * impulse.assist;
        if (alert) {
          const pos = target.getWorldPosition(this.a);
          this.vfx.emitElectricArc(spec.id, pos.x, pos.y, pos.z, dt, "#ff8735", 1.48);
        }
      });
      return;
    }

    if (spec.kind === "source") {
      base.rotation.y = yaw;
      const item = spec.providesItem!;
      const liquidColor = liquids[item] ?? accent;
      this.createSpillTray(base, 1.24, 0.88, liquidColor);
      const bottles: SourceBottle[] = [];
      this.bottles.set(spec.id, bottles);
      const maxStock = this.latestWorld.stations[spec.id]?.maxStock ?? spec.initialStock ?? 0;
      const count = maxStock > 0 ? Math.min(4, maxStock) : 3;
      for (let i = 0; i < count; i++) {
        const bx = (i - (count - 1) / 2) * 0.176;
        const slot = group(base, bx, 0.036, -0.105);
        const bottle: SourceBottle = { slot, model: group(slot) };
        bottles.push(bottle);
        this.loadGlbInto(
          bottle.model,
          "reagent_bottle.glb",
          stockBottleHeight,
          -bx * 0.5,
          (root) => {
            bottle.cap = root.getObjectByName("cap_link");
          },
          0,
          false,
        );
        m.contact(slot, 0, 0, 0.17, 0.17);
        m.tube(bottle.model, liquidColor, 0, 0.187, 0, 0.0465, 0.009);
      }
      const preview = group(base, 0, 0.036, 0.161);
      this.inlets.set(spec.id, preview);
      if (sampleProfile(item).flask) {
        this.loadGlbInto(preview, "cork.glb", 0.048);
        const vessel = group(preview, 0, 0.032, 0);
        vessel.scale.setScalar(0.24 / 0.159);
        vessel.rotation.y = 0.4;
        m.flask(vessel);
        this.inlets.set(spec.id, vessel);
        const fill = m.fluid(vessel, liquidColor, (h) =>
          Math.sqrt(Math.max(0, 0.049 ** 2 - (h - 0.052) ** 2)),
        );
        fill.fill(0.003, 0.064);
      } else {
        const sample = makeSample(m, preview, item);
        sample.rotation.y = 0.4;
        sample.scale.setScalar(0.24 / 0.28);
      }
      this.updates.push((world) => {
        const st = world.stations[spec.id];
        const remaining =
          st && st.maxStock > 0
            ? Math.ceil((st.stock / st.maxStock) * bottles.length)
            : bottles.length;
        preview.visible = remaining > 0;
        for (let i = 0; i < bottles.length; i++) bottles[i]!.slot.visible = i < remaining;
      });
      return;
    }

    if (spec.kind === "deliver") {
      const ledMat = new T.MeshStandardMaterial({
        color: "#22a06b",
        emissive: new T.Color("#1db876"),
        emissiveIntensity: 0.35,
        roughness: 0.3,
      });
      this.robotStatusLedMat = ledMat;
      this.disposableMats.push(ledMat);

      // The pickup and chute sit 0.786 m apart on opposite sides of the shoulder.
      const belt = this.level.lab?.rooms?.length
        ? group(base, -0.16, 0, -0.39)
        : group(base, 0.16, 0, -0.326);
      m.mountProp!(belt, "conveyor");
      for (const sign of [-1, 1]) m.box(belt, ledMat, sign * 0.566, 0.214, 0, 0.019, 0.005, 0.46);
      m.contact(belt, 0, 0, 1.69, 0.85);
      this.deliveryId = spec.id;
      this.robotBeltFlaskAnchor = group(belt, 0, 0.181, 0);
      // Feed the free end of the conveyor so the two wrists never share a pickup point.
      this.inlets.set(
        spec.id,
        this.level.robotHub ? group(this.robotBeltFlaskAnchor, -0.32) : this.robotBeltFlaskAnchor,
      );
      return;
    }

    // Both models open along local +Z. Aim the whole assembly at its dock,
    // including the tray and the hinges on the side benches.
    if (spec.kind === "extinguisher" || spec.kind === "bin") base.rotation.y = yaw;
    if (spec.kind === "extinguisher") {
      let flapRig: JointRig | undefined;
      let coverRig: JointRig | undefined;
      this.loadGlbInto(base, "extinguisher_cabinet.glb", 0.86, 0, (root) => {
        flapRig = captureJoint(root, "flap_link", [1, 0, 0], "revolute");
        coverRig = captureJoint(root, "cover_link", [-1, 0, 0], "revolute");
      });
      this.updates.push((w, dt) => {
        const st = w.stations[spec.id];
        const taken =
          (st ? st.stock <= 0 : false) ||
          w.players.some((p) => p.hand === "extinguisher") ||
          w.droppedItems.some((d) => d.isExtinguisher) ||
          this.isLanding(spec.id);
        setJointValue(flapRig, taken ? 1.25 : 0, dt, 7);
        setJointValue(coverRig, taken ? 1.39 : 0, dt, 6);
      });
      return;
    }

    if (spec.kind === "bin" || spec.kind === "tray") {
      if (spec.kind === "bin") {
        this.createSpillTray(base, 1.02, 0.86, "#c93b3b");
        this.inlets.set(spec.id, group(base, 0, 0.57, 0));
        let lid: JointRig | undefined;
        this.loadGlbInto(
          base,
          "waste_bin.glb",
          0.6,
          0,
          (root) => {
            lid = captureJoint(root, "lid_link", [-1, 0, 0], "revolute");
          },
          0.037,
        );
        this.updates.push((w, dt) => {
          const open =
            w.players.some((p) => p.hand && Math.hypot(p.x - x, p.y - z) < 1.55) ||
            w.thrownItems.some((it) => it.targetStationId === spec.id);
          setJointValue(lid, open ? 1.31 : 0, dt, 10);
        });
      } else {
        const width = Math.min(bench?.w ?? 1.02, 1.02) - 0.03;
        this.createSpillTray(base, width, 0.86, "#2c7a8c");
        // Removable deep seat on the staging mat.
        const seat = group(base, 0, 0.037, 0);
        const hasSeat = this.sampleIds.some((id) => sampleProfile(id).flask);
        if (hasSeat) {
          const pad = group(base);
          pad.scale.x = width / 0.99;
          const silicone = m.finish("staging mat", { color: "#294950", roughness: 0.86 });
          m.box(pad, silicone, 0, 0.033, 0, 0.86, 0.008, 0.73, 0.004);
          for (const s of [-1, 1])
            for (const t of [-1, 1]) {
              m.box(pad, "#8eb9b8", s * 0.299, 0.0375, t * 0.284, 0.082, 0.001, 0.009);
              m.box(pad, "#8eb9b8", s * 0.336, 0.0375, t * 0.25, 0.009, 0.001, 0.068);
            }
          m.bake(pad);
          this.loadGlbInto(seat, "cork.glb", 0.056);
        }
        this.inlets.set(spec.id, seat);
        const stashMap = sampleRack(m, base, this.sampleIds);
        for (const [id, sample] of stashMap) {
          sample.position.y = sampleProfile(id).flask ? 0.074 : 0.037;
        }
        this.updates.push((w, _dt, t) => {
          const st = w.stations[spec.id];
          if (!st) return;
          const landing = this.isLanding(spec.id);
          seat.visible = hasSeat && !!st.stash && !!sampleProfile(st.stash).flask;
          for (const [id, obj] of stashMap) {
            obj.visible = id === st.stash && !landing;
            if (obj.visible) obj.rotation.y = Math.sin(t * 0.8) * 0.15;
          }
        });
      }
      return;
    }

    // PROCESSORS: Authentic LabReplica Instruments with Close-Up Mechanical Animations
    const statusLedMat = new T.MeshStandardMaterial({
      color: "#38424d",
      emissive: new T.Color("#000000"),
      emissiveIntensity: 0,
      roughness: 0.3,
    });
    this.disposableMats.push(statusLedMat);
    if (!floorStanding) {
      const trayW = sideBench ? 1.08 : 1.24;
      const trayD = sideBench ? 1.16 : 1.04;
      const tray = group(base);
      tray.rotation.y = yaw;
      this.createSpillTray(tray, trayW, trayD, accent);
      m.box(tray, statusLedMat, trayW * 0.34, 0.048, trayD * 0.42, 0.12, 0.022, 0.032, 0.005);
    }

    const updateProcessorCommon = (st: StationState, dt: number, t: number) => {
      const fireLight = this.fireLights.get(spec.id);
      if (st.onFire) {
        this.vfx.emitFire(spec.id, anchor.x, anchor.y + 0.35, anchor.z, dt);
        if (fireLight) {
          fireLight.intensity = 10.8 + 4.6 * Math.sin(t * 21 + x) + 2.4 * Math.cos(t * 33);
        }
        statusLedMat.color.set("#d93025");
        statusLedMat.emissive.set("#ff3b24");
        statusLedMat.emissiveIntensity = 1.6;
      } else {
        if (fireLight) fireLight.intensity = 0;
        if (st.charred) {
          statusLedMat.color.set("#431c14");
          statusLedMat.emissive.set("#ff3e15");
          statusLedMat.emissiveIntensity =
            Math.sin(t * 13 + x) + Math.cos(t * 23) > 0.84 ? 3 : 0.14;
        } else if (st.ready) {
          statusLedMat.color.set("#1f9d6c");
          statusLedMat.emissive.set("#1db876");
          statusLedMat.emissiveIntensity = 0.8 + 0.35 * Math.sin(t * 5);
        } else if (st.left > 0) {
          statusLedMat.color.set("#d98b24");
          statusLedMat.emissive.set("#f09b28");
          statusLedMat.emissiveIntensity = 0.65;
        } else {
          statusLedMat.color.set("#525d68");
          statusLedMat.emissive.set("#000000");
          statusLedMat.emissiveIntensity = 0;
        }
      }
    };

    const pos: [number, number] = [x, z];
    if (
      this.plugin?.buildProcessorStation(
        this.bay,
        spec,
        base,
        anchor,
        pos,
        updateProcessorCommon,
        statusLedMat,
      )
    )
      return;

    // An unregistered instrument still has working controls, inlet, reaction and status.
    this.buildAuxiliaryPanels(base, spec, pos);
    const body = group(base);
    body.rotation.y = sideBench ? (-Math.sign(x) * Math.PI) / 2 : 0;
    m.box(body, "#354151", 0, 0.14, 0, 0.8, 0.2, 0.69, 0.045);
    m.box(body, m.steel, 0, 0.247, 0, 0.77, 0.025, 0.66, 0.01);
    m.box(body, accent, 0, 0.17, 0.346, 0.37, 0.048, 0.009);
    const dial = group(body, 0.27, 0.15, 0.36);
    m.tube(dial, m.steel, 0, 0, 0, 0.056, 0.05).rotation.x = Math.PI / 2;
    m.box(dial, "#17222a", 0, 0.026, 0.026, 0.01, 0.048, 0.003);
    this.handTargets.set(spec.id, dial);
    m.tube(body, m.glass, 0, 0.5, 0, 0.22, 0.48);
    for (const y of [0.28, 0.74]) m.ring(body, m.steel, 0, y, 0, 0.22, 0.02);
    this.inlets.set(spec.id, group(body, 0, 0.75, 0));
    const fluid = m.fluid(body, accent, () => 0.207);
    const product = Object.values(this.bay.discipline.recipes).find(
      (r) => r.stationType === spec.stationType,
    )?.output;
    this.updates.push((world, dt, t) => {
      const st = world.stations[spec.id];
      if (!st) return;
      updateProcessorCommon(st, dt, t);
      dial.rotation.z = -1.6 * st.heat - 0.34 * st.taps;
      if (product) this.tintMixtureFluid(fluid, st, world.mode === "ready", product);
      fluid.fill(0.28, 0.28 + 0.38 * this.computeCharge(world, st, spec));
    });
  }

  private computeCharge(w: WorldState, st: StationState, spec: LevelStationSpec): number {
    if (w.mode === "ready") return 0.83;
    if (!st.left && !st.input.length && !st.ready) return 0;
    const recipes = this.bay.discipline.recipes;
    let recipe = recipes[st.activeRecipeId ?? st.out];
    if (!recipe) {
      for (const key in recipes) {
        const candidate = recipes[key]!;
        if (candidate.stationType === spec.stationType && candidate.inputs.includes(st.input[0]!)) {
          recipe = candidate;
          break;
        }
      }
    }
    const count = recipe?.inputs.length || 1;
    const target = st.left || st.ready ? 1 : Math.min(1, st.input.length / count);
    let pending = 0;
    for (const p of this.activePours) {
      if (p.stationId === st.id && p.mesh)
        pending += 1 - smooth(p.age / p.duration, p.pouring ? 0.31 : 0.68, p.pouring ? 0.82 : 1);
    }
    return Math.max(0, target - pending / count);
  }

  // Inputs remain until collection. Weight each by how much has left the hand.
  private poured(station: string, item: string) {
    for (const pour of this.activePours)
      if (pour.stationId === station && pour.item === item && pour.age < pour.duration)
        return smooth(
          pour.age / pour.duration,
          pour.pouring ? 0.31 : 0.68,
          pour.pouring ? 0.82 : 1,
        );
    return 1;
  }

  private readonly mixture = new T.Color();
  private readonly second = new T.Color();
  private tintMixtureFluid(
    fluid: ReturnType<LabModels["fluid"]>,
    st: StationState,
    preview: boolean,
    product: string,
  ) {
    const recipe = this.bay.discipline.recipes[product];
    if (!recipe) return;
    const first = st.input[0] ?? recipe.inputs[0]!;
    const next = st.input[1] ?? (preview ? recipe.inputs[1] : undefined);
    const mixture = this.mixture.set(liquids[first]!);
    const progress = st.ready ? 1 : preview ? 0.62 : st.left > 0 ? 1 - st.left / st.duration : 0;
    let converted = recipe.inputs.length === 1 ? progress : st.ready ? 1 : 0;
    if (next) {
      const a = this.poured(st.id, first),
        b = this.poured(st.id, next);
      mixture.lerp(this.second.set(liquids[next]!), b / Math.max(0.001, a + b));
      converted = Math.min(a, b) * (0.34 + 0.66 * smooth(progress, 0.03, 0.96));
    }
    const glow = (sampleProfile(product).glow ?? 0) * converted;
    fluid.tint(mixture, liquids[st.out || product]!, converted, 0.16 + glow);
  }

  private buildAuxiliaryPanels(
    base: T.Group,
    spec: LevelStationSpec,
    [x, z]: [number, number],
    style: "dial" | "keys" = this.bay.discipline.stationSkills[spec.stationType ?? ""]?.kind ===
    "hold"
      ? "dial"
      : "keys",
  ) {
    const station = spec.id,
      m = this.models;
    // Auxiliary controls on the rear and side docks keep the operator
    // from reaching through an enclosure to touch its front panel.
    if (spec.docks.length > 1) {
      const panels = spec.docks.slice(1).map(([dx, dz]) => {
        const angle = Math.atan2(dx - x, dz - z);
        const pad = group(base, Math.sin(angle) * 0.56, 0.038, Math.cos(angle) * 0.49);
        pad.rotation.y = angle;
        m.box(pad, "#3c444b", 0, 0.041, 0, 0.27, 0.082, 0.115, 0.011);
        m.box(pad, m.steel, 0, 0.084, 0, 0.256, 0.008, 0.105, 0.003);
        const keys: T.Object3D[] = [];
        if (style === "dial") {
          const dial = group(pad, 0, 0.102, 0);
          m.tube(dial, "#292e32", 0, 0, 0, 0.043, 0.039);
          m.box(dial, "#e8e8dd", 0, 0.02, 0.024, 0.005, 0.002, 0.025);
          keys.push(dial);
        } else {
          for (const i of [-1, 0, 1]) {
            const key = group(pad, i * 0.075, 0.094, 0);
            m.box(key, "#d19228", 0, 0, 0, 0.035, 0.021, 0.055, 0.005);
            keys.push(key);
          }
        }
        return { pad, keys };
      });
      this.remotePanels.set(station, panels);
      this.updates.push((world, dt) => {
        const state = world.stations[station];
        if (!state) return;
        for (const panel of panels)
          panel.keys.forEach((key, i) => {
            if (panel.keys.length === 1)
              key.rotation.y = T.MathUtils.damp(key.rotation.y, state.heat * 1.75, 12, dt);
            else
              key.rotation.x = T.MathUtils.damp(
                key.rotation.x,
                state.taps > i ? 0.19 : -0.19,
                24,
                dt,
              );
          });
      });
    }
  }

  private mountChoreographedRobotArm(): void {
    const m = this.models;
    const belt = this.robotBeltFlaskAnchor;
    if (!belt) return;
    // The tool origin is 75 mm above the flange. Each opposing grip land
    // starts 51.575 mm off axis, 135 mm below the flange, in model space.
    const scale = 2.04,
      neck = 0.391,
      carrierScale = (0.29 * scale - 0.181) / neck;
    const clampTravel = 0.051575 - (0.039 * carrierScale) / scale;
    const axis = new T.Vector3(0.0987847, 0.9950639, 0.0094612).normalize();
    const pickup = belt.getWorldPosition(new T.Vector3());
    const intake = (this.inlets.get(this.deliveryId ?? "") ?? belt).getWorldPosition(
      new T.Vector3(),
    );
    const shoulder = group(
      this.scene,
      pickup.x + 0.5066723 * scale * Math.cos(0.39),
      counterHeight,
      pickup.z + 0.5066723 * scale * Math.sin(0.39),
    );
    m.box(shoulder, "#31363b", 0, 0.014, 0, 0.66, 0.028, 0.77, 0.013);
    m.contact(shoulder, 0, 0, 1.15, 1.15);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) m.tube(shoulder, m.steel, sx * 0.28, 0.03, sz * 0.33, 0.017, 0.009);
    const chute = group(this.scene, pickup.x, counterHeight, 2 * shoulder.position.z - pickup.z);
    m.mountProp!(chute, "chute");
    chute.rotation.y = Math.PI;
    m.contact(chute, 0, 0, 0.9, 0.86);
    const products = this.level.products.map((item) => sampleProfile(item).dispatch ?? item);
    const stock = sampleRack(m, this.scene, products);
    // A common carrier puts the smaller vessels under the same calibrated
    // 78 mm grip as the plates and billets without enlarging the samples.
    for (const [id, sample] of stock) {
      const profile = sampleProfile(id);
      const frame = group(this.scene);
      frame.visible = false;
      m.box(frame, "#303e4d", 0, 0.012, 0, 0.366, 0.024, 0.296, 0.009);
      for (const s of [-1, 1]) m.box(frame, m.steel, s * 0.174, 0.174, 0, 0.014, 0.32, 0.028);
      m.box(frame, m.steel, 0, 0.334, 0, 0.362, 0.018, 0.028);
      m.tube(frame, m.steel, 0, neck, 0, 0.039, 0.1);
      m.ring(frame, this.level.theme.accentColor, 0, neck + 0.044, 0, 0.042, 0.006);
      frame.add(sample);
      sample.scale.setScalar(Math.min(1, 0.286 / profile.mouth));
      sample.position.y = 0.024;
      sample.visible = true;
      stock.set(id, frame);
    }
    this.loadGlbInto(
      shoulder,
      "robot_arm.glb",
      1.3,
      0,
      (root) => {
        // Retain the source origin at the centre of the flange mounting bolt circle.
        root.scale.setScalar(scale);
        root.position.set(0, 0, 0);
        root.rotation.y = -0.11783345;
        const joint = (name: string, x: number, y: number, z: number, slider = false) =>
          captureJoint(root, name + "_link", [x, y, z], slider ? "prismatic" : "revolute");
        const turret = joint("turret", 0, 1, 0);
        const upper = joint("upper", 0.4987417, 0.01, 0.866693);
        const fore = joint("fore", 0.4987417, 0.01, 0.866693);
        const roll = joint("roll", 0.2573992, 0.01146, 0.9662372);
        const pitch = joint("pitch", 0.97386, 0.0490188, 0.2217971);
        const tool = joint("tool", axis.x, axis.y, axis.z);
        const front = joint("jawfront", 0.0009346, 0.0094149, -0.999955, true);
        const rear = joint("jawrear", -0.0009346, -0.0094149, 0.999955, true);
        if (!tool) return;
        const grip = new T.Object3D();
        grip.position.copy(axis).multiplyScalar(-0.21);
        tool.node.add(grip);
        const wristUp = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), axis);
        let timer = -1,
          idle = 0;
        let flask: T.Group | undefined;
        this.resetRobotArm = () => {
          timer = -1;
          idle = 0;
          if (flask) {
            flask.visible = false;
            flask = undefined;
          }
        };
        this.updates.push((world, dt) => {
          if (timer < 0) {
            if (this.deliveryId && this.isLanding(this.deliveryId)) return;
            idle += dt;
            const item =
              this.robotQueue.shift() ??
              (world.mode === "ready" && idle > 1.15 ? this.level.products[0] : undefined);
            if (item) {
              flask = stock.get(sampleProfile(item).dispatch ?? item);
              if (!flask) return;
              timer = 0;
              idle = 0;
              flask.scale.setScalar(carrierScale);
              flask.visible = true;
              flask.position.copy(intake);
              flask.quaternion.identity();
            }
          }
          if (timer >= 0) timer += dt;
          const c = timer;
          const lift =
            1 -
            smooth(c, 0.04, 0.56) +
            smooth(c, 0.79, 1.19) -
            0.5 * smooth(c, 1.96, 2.22) +
            0.5 * smooth(c, 2.47, 2.79);
          const swing = smooth(c, 1.18, 1.98) - smooth(c, 2.75, 3.52);
          const closure = smooth(c, 0.56, 0.77) - smooth(c, 2.23, 2.44);
          if (this.robotStatusLedMat)
            this.robotStatusLedMat.emissiveIntensity = c < 0 ? 0.15 : 0.86;
          // Calibrated inverse poses for a vertical tool at 290 and 410 mm.
          // Both turret endpoints lie on the same circle about the shoulder.
          setJointValue(turret, mix(-0.42, 0.36, swing));
          setJointValue(upper, -0.025 * lift);
          setJointValue(fore, mix(0.088546, -0.220622, lift));
          setJointValue(roll, mix(0.038159, 0.316064, lift));
          setJointValue(pitch, mix(-0.065702, 0.032408, lift));
          setJointValue(tool, 0.31 - 0.62 * swing);
          setJointValue(front, closure * clampTravel);
          setJointValue(rear, closure * clampTravel);
          if (!flask) return;
          if (c < 0.77) {
            flask.position.lerpVectors(intake, pickup, smooth(c, 0, 0.45));
          } else if (c <= 2.23) {
            grip.getWorldQuaternion(flask.quaternion).multiply(wristUp);
            grip
              .getWorldPosition(flask.position)
              .add(this.a.set(0, -neck * carrierScale, 0).applyQuaternion(flask.quaternion));
          } else if (c > 2.23) {
            // Keep the flask full-sized as it drops into the chute. Occlude it
            // at counter height even when viewing the opening from above.
            if (c <= 2.47) {
              grip.getWorldQuaternion(flask.quaternion).multiply(wristUp);
              grip
                .getWorldPosition(flask.position)
                .add(this.a.set(0, -neck * carrierScale, 0).applyQuaternion(flask.quaternion));
              flask.position.y -= 4.905 * (c - 2.23) ** 2;
            } else {
              flask.position.y = counterHeight + 0.3 - 4.905 * (c - 2.23) ** 2;
            }
            flask.visible = flask.position.y + 0.47 * carrierScale > counterHeight;
          }
          if (c >= 3.52) {
            timer = -1;
            flask = undefined;
          }
        });
      },
      0,
      false,
    );
  }

  private makeStream() {
    const mat = new T.MeshPhysicalMaterial({
      transparent: true,
      opacity: 0.94,
      emissiveIntensity: 0.66,
      depthWrite: false,
      roughness: 0.045,
      ior: 1.337,
      clearcoat: 0.86,
      clearcoatRoughness: 0.045,
      side: T.DoubleSide,
    });
    mat.forceSinglePass = true;
    const stream = new T.Mesh(new T.PlaneGeometry(1, 1, 10, 16), mat);
    (stream.geometry.getAttribute("position") as T.BufferAttribute).setUsage(T.DynamicDrawUsage);
    (stream.geometry.getAttribute("normal") as T.BufferAttribute).setUsage(T.DynamicDrawUsage);
    this.disposableMats.push(mat);
    this.disposableGeos.push(stream.geometry);
    stream.visible = false;
    this.scene.add(stream);
    return stream;
  }

  private isLanding(id: string) {
    for (const slot of this.activePours) if (slot.stationId === id && slot.mesh) return true;
    return false;
  }

  private inletPosition(id: string, out: T.Vector3) {
    const inlet = this.inlets.get(id);
    if (inlet) return inlet.getWorldPosition(out);
    out.copy(this.stationAnchors.get(id)!);
    out.y += 0.45;
    return out;
  }

  private spawnTransfer(event: Extract<SimEvent, { type: "transfer" }>) {
    const active = this.mountedPlayers.get(event.playerId);
    if (!active || !this.stationAnchors.has(event.stationId)) return;
    const slot = event.picking ? active.pick : active.put;
    if (slot.mesh) this.finishInsertion(slot);
    const mesh = slot.rack.get(event.item);
    if (!mesh) return;
    const { load } = active.actor;
    // A very fast second tap may reverse an unfinished pickup.
    if (!event.picking && active.pick.mesh && active.pick.item === event.item) {
      active.pick.mesh.getWorldPosition(slot.start);
      active.pick.mesh.getWorldQuaternion(slot.rotation);
      this.finishInsertion(active.pick);
    } else {
      load.getWorldPosition(slot.start);
      load.getWorldQuaternion(slot.rotation);
    }
    slot.mesh = mesh;
    slot.item = event.item;
    slot.stationId = event.stationId;
    slot.age = 0;
    slot.quench = false;
    // Some plates and crystals also define a pourColor for UI feedback.
    const profile = sampleProfile(event.item);
    slot.liquid =
      !!this.bay.discipline.items[event.item]?.pourColor &&
      (profile.flask || (profile.mouth >= 0.45 * sampleScale && event.item !== "nmr_spectrum"));
    slot.pouring = event.pouring && !event.picking && slot.liquid;
    slot.duration = slot.pouring ? Math.max(arcDuration, event.duration) : arcDuration;
    slot.color = liquids[event.item] ?? this.level.theme.accentColor;
    if (slot.stream) {
      slot.stream.material.color.set(slot.color);
      slot.stream.material.emissive.copy(slot.stream.material.color);
    }
    mesh.position.copy(slot.start);
    mesh.quaternion.copy(slot.rotation);
    if (event.picking) this.inletPosition(slot.stationId, mesh.position);
    mesh.visible = true;
  }

  private finishInsertion(slot: Insertion) {
    if (!slot.mesh) return;
    slot.mesh.visible = false;
    slot.mesh = undefined;
    if (slot.stream) slot.stream.visible = false;
    slot.age = slot.duration;
    if (slot.picking) return;
    const { x, y, z } = this.inletPosition(slot.stationId, this.a);
    this.bay.getStationImpulse(slot.stationId).insert = 1;
    this.vfx.triggerInsertionSplash(x, y, z, slot.color, slot.liquid);
    if (slot.quench) this.vfx.triggerThermalQuench(x, y, z);
  }

  private stepInsertions(dt: number) {
    for (const slot of this.activeInsertions) {
      if (!slot.mesh) continue;
      slot.age += dt;
      if (slot.age >= slot.duration) this.finishInsertion(slot);
    }
  }

  private poseInsertions() {
    for (const slot of this.activeInsertions) {
      const { mesh, picking, pouring, age, duration, item } = slot;
      if (!mesh) continue;
      const load = this.mountedPlayers.get(slot.playerId)!.actor.load;
      const port = this.inletPosition(slot.stationId, this.b);
      const u = age / duration;
      const flight = T.MathUtils.clamp(1 - (duration - age) / arcDuration, 0, 1);
      // Pickups follow moving hands. Pours stay gripped through the initial lift.
      if (picking || (pouring && u <= 0.42)) {
        load.getWorldPosition(slot.start);
        load.getWorldQuaternion(slot.rotation);
      }
      const v = picking ? 1 - flight : flight;
      const arc = 4 * v * (1 - v);
      mesh.position.lerpVectors(slot.start, port, v);
      mesh.position.y += arc * (picking ? 0.32 : pouring ? 0.17 : 0.25);
      mesh.quaternion.copy(slot.rotation);
      if (pouring) {
        // Follow the wrists through the tilt, then send the lip into the inlet
        // as the hands retract. Even a high inlet must be below the stream.
        if (u <= 0.76) load.getWorldQuaternion(slot.rotation);
        mesh.quaternion.copy(slot.rotation);
        const lip = this.c.set(0, sampleProfile(item).mouth, 0).applyQuaternion(mesh.quaternion);
        mesh.position.addScaledVector(lip, -v);
        const lift = smooth(u, 0.19, 0.29) * (1 - smooth(u, 0.79, 1));
        mesh.position.y = Math.max(
          mesh.position.y,
          mix(mesh.position.y, port.y + 0.14 - lip.y, lift),
        );
      } else {
        mesh.rotateX(arc * (picking ? -0.21 : 0.36));
        mesh.rotateZ(arc * 0.14);
      }
      const fluid = mesh.userData.solution as ReturnType<LabModels["fluid"]> | undefined;
      if (fluid) {
        fluid.mesh.quaternion.copy(mesh.quaternion).invert();
        fluid.fill(-0.142, 0.041 - (pouring ? 0.183 * smooth(u, 0.32, 0.8) : 0));
      }
    }
  }

  private stepPourAnimations(dt: number) {
    for (const pour of this.activePours) {
      const { stream, mesh, stationId } = pour;
      if (!stream) continue;
      const u = pour.age / pour.duration;
      stream.visible = !!mesh && pour.pouring && u > 0.29 && u < 0.84;
      if (!stream.visible || !mesh) continue;
      const start = mesh.localToWorld(
        this.a.set(0, sampleProfile(pour.item).mouth, 0.012 * sampleScale),
      );
      const end = this.inletPosition(stationId, this.b);
      if (u > 0.37)
        this.vfx.emitBioFluorescence(pour.playerId, end.x, end.y, end.z, dt, pour.color, 2.7);
      end.y -= 0.026;
      const position = stream.geometry.getAttribute("position");
      for (let row = 0; row <= 16; row++) {
        const v = mix(smooth(u, 0.76, 0.84), smooth(u, 0.29, 0.37), row / 16);
        const radius = 0.025 * (1 - 0.44 * v) * (1 + 0.16 * Math.sin(v * 29 - this.clock * 57));
        for (let col = 0; col <= 10; col++) {
          const a = (col * Math.PI) / 5;
          position.setXYZ(
            row * 11 + col,
            mix(start.x, end.x, v) + radius * Math.cos(a),
            mix(start.y, end.y, v * v),
            mix(start.z, end.z, v) + radius * Math.sin(a),
          );
        }
      }
      position.needsUpdate = true;
      stream.geometry.computeVertexNormals();
      stream.geometry.computeBoundingSphere();
    }
  }

  private mountResearcher(id: "p1" | "p2", characterId: string): void {
    const m = this.models;
    const actor = researcher(m, this.scene, characterId, this.sampleIds);
    m.contact(actor.root, 0, 0.04, 1.05, 0.86);

    const marker = group(actor.root);
    const stripe = m.finish("floor marker " + id, {
      color: id === "p1" ? "#277388" : "#ad662e",
      roughness: 0.85,
      opacity: 0.67,
      transparent: true,
      depthWrite: false,
    });
    const arc = m.surface(
      marker,
      stripe,
      new T.RingGeometry(0.378, 0.396, 64, 1, -1.32, 2 * Math.PI - 0.5),
    );
    arc.rotation.x = -Math.PI / 2;
    arc.position.y = 0.009;
    m.box(marker, stripe, 0, 0.009, 0.39, 0.038, 0.002, 0.085);

    const action: ResearchAction = {
      kind: "idle",
      bottle: null,
      target: new T.Vector3(),
      item: "",
      progress: 0,
      twist: 0,
      insertPulse: 0,
      assistPulse: 0,
      assistKind: "mash",
      holdingHeat: 0,
      skatingTilt: { x: 0, z: 0 },
      alertLevel: 0,
      happyUntil: 0,
      freshGlow: 0,
      freshColor: "#ffffff",
    };
    // Two independent slots allow simultaneous pickup and deposit on a tray swap.
    const slot = (picking: boolean): Insertion => ({
      playerId: id,
      stationId: "",
      item: "",
      age: 1,
      duration: 1,
      picking,
      pouring: false,
      liquid: false,
      quench: false,
      color: "",
      stream: picking ? undefined : this.makeStream(),
      rack: sampleRack(m, this.scene, this.sampleIds),
      start: new T.Vector3(),
      rotation: new T.Quaternion(),
    });
    const pick = slot(true),
      put = slot(false);
    this.activeInsertions.push(pick, put);
    this.activePours.push(put);
    this.mountedPlayers.set(id, { actor, marker, action, assistStation: "", pick, put });
  }

  private takeBottle(stationId: string) {
    const bottles = this.bottles.get(stationId);
    if (!bottles) return null;
    // Borrow the last stocked bottle. A second player can use another slot
    // while the first bottle is still attached to a hand.
    const players = Array.from(this.mountedPlayers.values());
    const inUse = (bottle: SourceBottle) => players.some(({ action }) => action.bottle === bottle);
    for (let i = bottles.length - 1; i >= 0; i--) {
      const bottle = bottles[i]!;
      if (bottle.slot.visible && !inUse(bottle)) return bottle;
    }
    // When taking the final dose, stock may hit 0 before syncResearchers runs.
    return bottles.find((bottle) => !inUse(bottle)) ?? null;
  }

  private syncResearchers(world: WorldState, dt: number): void {
    this.arms.root.visible = false;
    const delivered = world.completed > this.completed;
    this.completed = world.completed;
    for (const [id, { action }] of this.mountedPlayers) {
      if (!action.bottle) continue;
      const state = world.players.find((p) => p.id === id)?.decanting;
      if (
        world.mode !== "running" ||
        !state ||
        !this.bottles.get(state.stationId)?.includes(action.bottle)
      ) {
        returnBottle(action.bottle);
        action.bottle = null;
      }
    }
    // Station clears don't carry a player ID. Resolve the closest operator
    // holding a horn, leaving identified spill clears with their own player.
    for (const anchor of this.clearedStations) {
      let best = Infinity,
        operator: "p1" | "p2" | undefined;
      for (const p of world.players) {
        if (p.hand !== "extinguisher" || this.sprays[p.id].remaining === sprayDuration) continue;
        const distance = Math.hypot(p.x - anchor.x, p.y - anchor.z);
        if (distance < best) {
          best = distance;
          operator = p.id;
        }
      }
      if (operator) {
        const spray = this.sprays[operator];
        spray.target.set(anchor.x, anchor.y + 0.35, anchor.z);
        const p = world.players.find((p) => p.id === operator)!;
        this.physics.applyDirectionalJet(
          p.x,
          1.18,
          p.y,
          anchor.x - p.x,
          spray.target.y - 1.18,
          anchor.z - p.y,
          3.7,
          4.8,
        );
        spray.remaining = sprayDuration;
      }
    }
    this.clearedStations.length = 0;
    for (const p of world.players) {
      const spray = this.sprays[p.id];
      spray.remaining = Math.max(0, spray.remaining - dt);
      const active = this.mountedPlayers.get(p.id)!;
      const firstPerson = this.eyePlayer === p.id;
      active.actor.root.visible = !firstPerson;
      if (p.burnTimer > 0) {
        const id = "player-burn-" + p.id;
        if (firstPerson) this.vfx.emitFurnaceHeat(id, p.x, p.z + 0.85, p.y, dt, 0.35);
        else this.vfx.emitFire(id, p.x, p.z + 0.85, p.y, dt);
      }
      if (p.toxicTimer > 0 && !firstPerson) {
        this.vfx.emitBioFluorescence(
          "player-toxic-" + p.id,
          p.x,
          p.z + 0.9,
          p.y,
          dt,
          "#84cc16",
          0.75,
        );
      }
      const { action, put, pick, actor } = active;
      action.kind = "idle";
      action.alertLevel = world.alertLevel;
      if (delivered) action.happyUntil = world.elapsed + 1.8;
      const preview = this.viewMode === "showcase";
      action.previewYaw = preview ? this.shot.endYaw + (p.id === "p1" ? 0.28 : -0.21) : undefined;
      action.glance = preview ? this.camera.position : this.stationAnchors.get(p.nearestStation);
      action.progress = action.insertPulse = action.holdingHeat = 0;
      const speed = Math.hypot(p.vx, p.vy);
      const skating = p.onIce && speed > 0.12 && !!p.walk;
      const lean = skating ? 1 / Math.max(5.35, speed) : 0;
      const damping = dt ? 1 - Math.exp(-dt * 12) : 1;
      action.skatingTilt.x = mix(action.skatingTilt.x, p.vx * lean, damping);
      action.skatingTilt.z = mix(action.skatingTilt.z, p.vy * lean, damping);
      if (skating) {
        const foot = Math.sin((p.walk * Math.PI) / 2) > 0 ? 0.156 : -0.156;
        this.vfx.emitIceSkidSparks(
          p.id,
          p.x - (0.23 * p.vx - foot * p.vy) / speed,
          p.y - (0.23 * p.vy + foot * p.vx) / speed,
          dt,
        );
      }
      const hot = p.hand === this.level.hotQuenchBonus?.hotItem;
      action.freshGlow =
        p.hand && !pick.mesh && world.elapsed >= p.showHandAt
          ? smooth(p.handFreshUntil - world.elapsed, 0, 0.75) *
            (0.84 + 0.16 * Math.sin(world.elapsed * 8))
          : 0;
      action.freshColor = hot ? "#ff5312" : "#1affbb";
      const transfer = pick.mesh ? pick : put;
      const toss = world.thrownItems.find((it) => it.playerId === p.id);
      const station =
        world.stations[
          p.holdingHeatStation ?? (action.assistPulse ? active.assistStation : p.nearestStation)
        ];
      const knob = station && this.handTargets.get(station.id);
      if (p.slipTimer > 0) {
        action.kind = "slip";
        action.progress = 1 - p.slipTimer / 1.05;
        action.target.set(p.x + p.slipVx, 0, p.y + p.slipVy);
        if (action.progress < 0.68 && !skating) this.vfx.emitIceSkidSparks(p.id, p.x, p.y, dt);
      } else if (world.mode === "running" && p.decanting) {
        action.kind = "decant";
        action.progress = p.decanting.elapsed / p.decanting.duration;
        action.target.copy(this.stationAnchors.get(p.decanting.stationId)!);
        action.bottle ??= this.takeBottle(p.decanting.stationId);
      } else if (toss) {
        action.kind = "throw";
        action.target.set(toss.to.x, 1.2, toss.to.y);
        action.item = toss.item;
        action.progress = toss.elapsed / toss.duration;
      } else if (spray.remaining > 0 && p.hand === "extinguisher") {
        action.kind = "spray";
        action.target.copy(spray.target);
        action.progress = 1 - spray.remaining / sprayDuration;
      } else if (transfer.mesh) {
        action.kind = transfer.pouring ? "pour" : "insert";
        this.inletPosition(transfer.stationId, action.target);
        action.item = transfer.item;
        action.progress = transfer.age / transfer.duration;
        action.insertPulse = Math.sin(Math.PI * action.progress) ** 0.72;
      } else if (
        !p.stun &&
        station &&
        (action.assistPulse || (!p.hand && (p.holdingHeatStation || (knob && p.bump > 0))))
      ) {
        const press = p.holdingHeatStation
          ? 1
          : action.assistPulse || Math.sin(Math.PI * smooth(p.bump, 0, 0.27));
        const button = knob
          ? knob.getWorldPosition(action.target)
          : this.inletPosition(station.id, action.target);
        const center = this.stationAnchors.get(station.id)!;
        const operator = this.b.set(p.x - center.x, 0, p.y - center.z).normalize();
        const panels = this.remotePanels.get(station.id);
        if (panels)
          for (const { pad, keys } of panels) {
            if (this.c.copy(pad.position).normalize().dot(operator) > 0.74) {
              const index = T.MathUtils.clamp(station.taps - 1, 0, keys.length - 1);
              keys[index]!.getWorldPosition(button);
              button.y += 0.036;
            }
          }
        action.kind = "adjust";
        action.holdingHeat = p.holdingHeatStation ? station.heat : 0;
        action.progress = Math.min(1, press * 1.6);
        action.twist = p.holdingHeatStation
          ? station.heat * 1.65
          : press * (action.assistKind === "mash" ? 0.26 : 1.32);
      }
      actor.update(p, preview ? this.clock : world.elapsed, dt, action);
      action.assistPulse = Math.max(0, action.assistPulse - dt / 0.23);
      if (action.freshGlow && !firstPerson) {
        const pos = actor.load.localToWorld(this.a.set(0, sampleProfile(p.hand).mouth * 0.55, 0));
        if (hot) this.vfx.emitFurnaceHeat(p.id, pos.x, pos.y, pos.z, dt, action.freshGlow);
        else
          this.vfx.emitBioFluorescence(
            p.id,
            pos.x,
            pos.y,
            pos.z,
            dt,
            action.freshColor,
            action.freshGlow,
          );
      }
      if (firstPerson && world.mode === "running") {
        const nozzle = this.arms.update(
          p,
          world.elapsed,
          dt,
          this.turnRate,
          action.kind === "spray",
          action.bottle,
        );
        if (nozzle) this.vfx.emitJet(p.id, nozzle, action.target, dt);
      } else if (action.kind === "spray") {
        const nozzle = actor.hornTip.getWorldPosition(this.a);
        this.vfx.emitJet(p.id, nozzle, action.target, dt);
      }
      active.marker.visible =
        this.viewMode === "orbit" &&
        (world.controlMode !== "solo-dual" || world.activePlayerId === p.id);
    }
    for (const [id, entry] of this.mountedPlayers) {
      if (!world.players.some((p) => p.id === id)) {
        entry.actor.root.visible = false;
        entry.actor.glow.intensity = 0;
      }
    }
  }

  private recoil(amplitude: number, duration: number, punch: number) {
    // Keep camera feedback crisp and grounded without motion-sickness-inducing jolts.
    const safeAmp = Math.min(0.14, amplitude * 0.42);
    const safeDur = Math.min(0.26, Math.max(0.1, duration * 0.85));
    const safePunch = Math.min(2.0, punch * 0.25);
    this.shakeIntensity = Math.max(this.shakeIntensity, safeAmp);
    this.shakeTimer = Math.max(this.shakeTimer, safeDur);
    this.shakeDuration = Math.max(this.shakeDuration, safeDur);
    this.fovPunch = Math.max(this.fovPunch, safePunch);
  }

  // Damage positions can be inside an island or on a perimeter instrument.
  // Scatter fragments on the nearest exposed floor instead of inside cabinets.
  private nearestFloor(x: number, z: number, out: T.Vector3) {
    const b = this.level.bounds;
    x = T.MathUtils.clamp(x, b.minX, b.maxX);
    z = T.MathUtils.clamp(z, b.minY, b.maxY);
    for (const o of this.level.obstacles) {
      if (x < o.minX || x > o.maxX || z < o.minY || z > o.maxY) continue;
      const distance = Math.min(x - o.minX, o.maxX - x, z - o.minY, o.maxY - z);
      if (distance === x - o.minX) x = o.minX - 0.18;
      else if (distance === o.maxX - x) x = o.maxX + 0.18;
      else if (distance === z - o.minY) z = o.minY - 0.18;
      else z = o.maxY + 0.18;
    }
    return out.set(x, 0, z);
  }

  consumeEvents(events: readonly SimEvent[], _level: LevelDefinition): void {
    let pairedFoam = 0;
    for (const [index, ev] of events.entries()) {
      if (ev.type === "sourceDecant") {
        const action = this.mountedPlayers.get(ev.playerId)?.action;
        if (!action) continue;
        if (action.bottle) returnBottle(action.bottle);
        action.bottle = null;
        action.bottle = this.takeBottle(ev.stationId);
      } else if (ev.type === "itemDropped") {
        const placed =
          !ev.thrown && this.latestWorld.droppedItems.find((item) => item.id === ev.id);
        this.props.spawn(placed || ev);
      } else if (ev.type === "itemPickedUp") {
        this.props.remove(ev.id);
      } else if (ev.type === "blastImpulse") {
        this.physics.applyRadialImpulse(ev.x, ev.z, ev.y, ev.radius, ev.strength);
      } else if (ev.type === "playerSlipped") {
        if (ev.reason === "spill")
          this.vfx.triggerInsertionSplash(ev.x, 0.055, ev.y, "#bdefff", true);
        else this.vfx.emitIceSkidSparks(ev.playerId, ev.x, ev.y, 0.12);
      } else if (ev.type === "extinguisherSpray") {
        const spray = this.sprays[ev.playerId];
        spray.remaining = sprayDuration;
        spray.target.set(ev.targetX, 0.11, ev.targetY);
        const { x, y, z } = spray.target;
        this.physics.applyDirectionalJet(
          ev.x,
          1.02,
          ev.y,
          x - ev.x,
          (y - 1.02) * 0.47,
          z - ev.y,
          3.7,
          4.8,
        );
        this.vfx.triggerExtinguisherCloud(x, y, z);
      } else if (ev.type === "glassShatter") {
        const bench = benchAt(this.level, ev.x, ev.y);
        const height = bench ? counterHeight + 0.27 : 0.19;
        if (ev.matter === "powder") {
          this.vfx.triggerDustCloud(ev.x, height, ev.y, ev.color);
          this.vfx.triggerGlassShatter(ev.x, height, ev.y, 10);
        } else if (ev.matter === "frost") {
          this.vfx.emitCryoMist("shatter-" + Math.round(ev.x * 10), ev.x, height, ev.y, 0.28, 3.2);
          this.vfx.triggerGlassShatter(ev.x, height, ev.y, 18);
        } else {
          this.vfx.triggerGlassShatter(ev.x, height, ev.y, 24);
          this.vfx.triggerPrecisionSpark(
            ev.x,
            height,
            ev.y,
            ev.matter === "shards" ? ev.color : "#e2faff",
          );
        }
        this.nearestFloor(ev.x, ev.y, this.a);
        this.vfx.scatterGlass(this.a.x, this.a.z);
        this.recoil(0.16, 0.23, 3.2);
      } else if (ev.type === "damageAdded") {
        if (
          ev.kind === "fire" ||
          ev.kind === "overload" ||
          ev.kind === "sabotage" ||
          ev.kind === "hazard"
        ) {
          this.nearestFloor(ev.x, ev.y, this.a);
          this.vfx.addScorch(this.a.x, 0.006, this.a.z, ev.kind === "overload" ? 1.93 : 1.32);
        }
      } else if (ev.type === "alertLevelChanged" || ev.type === "lockdownTriggered") {
        if (ev.type === "lockdownTriggered") this.recoil(0.21, 0.35, 5);
        // Light phase and exposure are driven continuously by the world.
      } else if (ev.type === "shake") {
        this.recoil(ev.intensity * 0.024, ev.duration, ev.intensity * 0.28);
      } else if (ev.type === "transfer") {
        this.spawnTransfer(ev);
      } else if (ev.type === "stationAssist" || ev.type === "powerReset") {
        const { stationId, playerId } = ev;
        const actor = this.mountedPlayers.get(playerId);
        if (actor) {
          actor.assistStation = stationId;
          actor.action.assistKind = ev.type === "stationAssist" ? ev.kind : "mash";
          actor.action.assistPulse = 1;
        }
        if (!this.stationAnchors.has(stationId)) continue;
        const { x, y, z } = this.inletPosition(stationId, this.a);
        this.bay.getStationImpulse(stationId).assist = 1;
        const color =
          ev.type === "powerReset" ? "#27edff" : (ev.color ?? this.level.theme.accentColor);
        this.vfx.triggerAssistPulse(x, y, z, color);
        if (ev.type === "powerReset") this.vfx.emitElectricArc(stationId, x, y, z, 0.32, color, 2);
      } else if (ev.type === "airShower") {
        for (const s of this.level.airShowers ?? []) {
          if (ev.x >= s.minX && ev.x <= s.maxX && ev.y >= s.minY && ev.y <= s.maxY)
            this.showerFlashes.set(s.id, 1);
        }
        this.vfx.triggerAirShowerBurst(ev.x, 2.35, ev.y);
      } else if (ev.type === "thermalQuench") {
        if (!this.stationAnchors.has(ev.stationId)) continue;
        this.bay.getStationImpulse(ev.stationId).quench = 1;
        // Pre-cool the dewar immediately, but don't obscure the incoming billet with steam.
        const billet = this.activePours.find(
          (slot) =>
            slot.mesh &&
            slot.stationId === ev.stationId &&
            slot.item === this.level.hotQuenchBonus?.hotItem,
        );
        if (billet) billet.quench = true;
        else {
          const { x, y, z } = this.inletPosition(ev.stationId, this.a);
          this.vfx.triggerThermalQuench(x, y, z);
        }
      } else if (ev.type === "powerOverload" && ev.active) {
        // The falling edge is paired with powerReset in the same event batch.
        const breaker = this.level.stations.find((s) => s.kind === "breaker");
        if (!breaker) continue;
        const { x, y, z } = this.inletPosition(breaker.id, this.a);
        this.bay.getStationImpulse(breaker.id).assist = 1;
        this.vfx.triggerAssistPulse(x, y, z, "#ff5426");
        this.vfx.emitElectricArc(breaker.id, x, y, z, 0.36, "#ff8733", 2);
      } else if (ev.type === "robotHubTransfer") {
        this.bay.getStationImpulse(ev.fromStationId).assist = 1;
      } else if (ev.type === "hazardTriggered") {
        const pos = this.stationAnchors.get(ev.stationId);
        for (const pour of this.activePours) {
          if (pour.stationId === ev.stationId) {
            pour.pouring = false;
            pour.duration = arcDuration;
          }
        }
        if (!pos) continue;
        if (ev.kind === "foam") {
          // The engine also emits a floor-positioned foamEruption for
          // each hazard. Consume each pair only once, in event order.
          let tint = ev.color;
          for (let i = index + 1; i < events.length; i++) {
            const next = events[i]!;
            if (next.type === "hazardTriggered") break;
            if (next.type === "foamEruption") {
              tint ??= next.color;
              pairedFoam++;
              break;
            }
          }
          const height = this.inlets.get(ev.stationId)?.getWorldPosition(this.a).y ?? pos.y + 0.35;
          this.vfx.triggerChemicalBoilover(pos.x, height, pos.z, tint);
        } else if (ev.kind === "explosion") {
          this.vfx.triggerExplosion(pos.x, pos.y + 0.28, pos.z);
          this.nearestFloor(pos.x, pos.z, this.a);
          this.vfx.scatterGlass(this.a.x, this.a.z);
          this.recoil(0.37, 0.43, 8);
        } else if (ev.kind === "fire") {
          this.vfx.triggerIgnition(pos.x, pos.y + 0.35, pos.z);
        }
      } else if (ev.type === "foamEruption") {
        if (pairedFoam > 0) pairedFoam--;
        else this.vfx.triggerChemicalBoilover(ev.x, counterHeight + 0.25, ev.y, ev.color);
      } else if (ev.type === "hazardCleared") {
        const pos = this.stationAnchors.get(ev.stationId);
        if (pos) {
          this.clearedStations.push(pos);
          this.vfx.triggerExtinguisherCloud(pos.x, pos.y + 0.35, pos.z);
        }
      } else if (ev.type === "spillCleared") {
        // Absorbent pad cleanup: crisp dry-blot visual feedback without blasting CO2 gas.
        this.vfx.triggerPrecisionSpark(ev.x, 0.08, ev.y, "#dff0ec");
      } else if (ev.type === "throwLanded") {
        if (ev.hit) {
          this.vfx.triggerPrecisionSpark(ev.x, counterHeight + 0.45, ev.y);
        }
      } else if (ev.type === "robotDeliver") {
        this.robotQueue.push(ev.item);
        const pos = this.inlets.get(this.deliveryId ?? "")?.getWorldPosition(this.a);
        if (pos) this.vfx.triggerPrecisionSpark(pos.x, pos.y + 0.12, pos.z, "#dce9de");
      }
    }
  }

  private syncSpills3D(world: WorldState, dt: number): void {
    for (const [id, entry] of this.spillMeshes) {
      if (!world.spills.some((s) => s.id === id)) {
        this.vfx.releaseResidue(entry.matter, entry.mesh);
        this.spillMeshes.delete(id);
      }
    }
    for (const spill of world.spills) {
      const matter: SpillMatter = spill.matter ?? "liquid";
      let entry = this.spillMeshes.get(spill.id);
      if (!entry) {
        const mesh = this.vfx.acquireResidue(matter);
        if (!mesh) continue;

        mesh.position.set(
          spill.x,
          matter === "liquid" || matter === "frost" ? 0.002 : 0.001,
          spill.y,
        );
        mesh.rotation.y = spill.id * 2.4;
        mesh.scale.set(0.23, matter === "powder" || matter === "shards" ? 0.35 : 1, 0.23);
        entry = { matter, mesh };
        this.spillMeshes.set(spill.id, entry);
      }
      const { mesh } = entry;
      mesh.scale.x = mesh.scale.z = T.MathUtils.damp(mesh.scale.x, spill.radius, 10, dt);
      if (matter === "powder" || matter === "shards") {
        mesh.scale.y = T.MathUtils.damp(mesh.scale.y, Math.max(0.75, spill.radius), 10, dt);
        mesh.material.color.set(spill.color);
        mesh.material.opacity = Math.min(matter === "powder" ? 0.98 : 1, spill.remaining * 0.45);
      } else if (matter === "frost") {
        mesh.material.color.set("#d4f3ff");
        mesh.material.opacity = Math.min(0.76, spill.remaining * 0.23);
        if (dt > 0) this.vfx.emitCryoMist("frost-" + spill.id, spill.x, 0.06, spill.y, dt, 0.48);
      } else {
        mesh.material.color.set(spill.color);
        mesh.material.opacity = Math.min(0.78, spill.remaining * 0.23);
      }
    }
  }

  private syncThrown3D(world: WorldState): void {
    for (const [id, flight] of this.thrownMeshes) {
      if (!world.thrownItems.some((it) => it.id === id)) {
        flight.mesh.visible = false;
        this.throwPool.get(flight.mesh.name)!.push(flight);
        this.thrownMeshes.delete(id);
      }
    }
    for (const item of world.thrownItems) {
      const u = item.elapsed / item.duration;
      const release = world.players.some((p) => p.id === item.playerId && p.slipTimer > 0)
        ? 0
        : 0.34;
      if (u < release) continue;
      let flight = this.thrownMeshes.get(item.id);
      if (!flight) {
        const load = this.mountedPlayers.get(item.playerId)!.actor.load;
        flight = this.throwPool.get(item.item)?.pop();
        if (!flight) continue;
        flight.mesh.visible = true;
        load.getWorldPosition(flight.start);
        load.getWorldQuaternion(flight.rotation);
        this.thrownMeshes.set(item.id, flight);
      }
      const { mesh, start, rotation } = flight;
      const v = (u - release) / (1 - release);
      const destination = item.targetStationId;
      const port = this.inlets.get(destination ?? "");
      const end =
        port?.getWorldPosition(this.a) ??
        this.a.set(item.to.x, destination ? 1.07 : 0.05, item.to.y);
      mesh.position.lerpVectors(start, end, v);
      mesh.position.y += 4 * v * (1 - v) * Math.min(1.17, 0.47 + start.distanceTo(end) * 0.132);
      mesh.quaternion.copy(rotation);
      mesh.rotateX(v * (Math.PI * 2 - 0.46));
      mesh.rotateZ(0.36 * Math.sin(Math.PI * v));
    }
  }

  private updateCamera(world: WorldState, dt: number): void {
    const first = this.viewMode === "first-person";
    const crane = this.craneTime < 3;
    const damp = dt === 0 || crane ? 1 : 1 - Math.exp(-(first ? 25 : 8.5) * dt);
    const prevYaw = this.camYaw;
    if (crane) {
      // The app starts drawing underneath its loading curtain. Keep the
      // opening composition until the first unobscured frame.
      const covered =
        this.craneTime === 0 &&
        this.canvas.ownerDocument.querySelector(
          "#loading:not([hidden]), #bay-transition:not([hidden])",
        );
      if (this.committed && !covered) this.craneTime = Math.min(3, this.craneTime + dt);
      const k = 1 - (1 - this.craneTime / 3) ** 3;
      const shot = this.shot;
      const offset = this.level.lab?.rooms?.length
        ? 0
        : T.MathUtils.clamp((1120 - this.vpWidth) / 300, 0, 1);
      this.showcaseTarget.set(
        mix(shot.x, shot.endX, k) - offset,
        mix(shot.y, shot.endY, k),
        mix(shot.z, shot.endZ, k),
      );
      this.desiredYaw = mix(shot.yaw, shot.endYaw, k);
      this.desiredPitch = mix(shot.pitch, shot.endPitch, k);
      this.desiredDistance = mix(shot.distance, shot.endDistance, k);
      this.desiredFov = mix(35, 38, k);
    } else if (this.viewMode === "showcase" && !this.isDragging) {
      // A small arc keeps the automatic motion inside the composition.
      // Apply the delta so a manual orbit retains its own centre.
      const previous = this.panTime;
      this.panTime += dt * 0.22;
      this.desiredYaw -= 0.04 * (Math.sin(this.panTime) - Math.sin(previous));
    }

    if (first) {
      // Crisp 1:1 first-person look eliminates floaty vestibular lag.
      this.camYaw = this.desiredYaw;
      this.camPitch = this.desiredPitch;
      this.turnRate = dt > 0 ? T.MathUtils.clamp((this.camYaw - prevYaw) / dt, -5, 5) : 0;
    } else {
      this.turnRate = dt > 0 ? ((this.desiredYaw - this.camYaw) * damp) / dt : 0;
      this.camYaw += (this.desiredYaw - this.camYaw) * damp;
      this.camPitch += (this.desiredPitch - this.camPitch) * damp;
    }
    this.camDistance += (this.desiredDistance - this.camDistance) * damp;

    const targetFov = this.desiredFov + this.fovPunch * 0.45;
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov += (targetFov - this.camera.fov) * damp;
      this.camera.updateProjectionMatrix();
    }
    if (this.fovPunch > 0.01) this.fovPunch *= Math.exp(-9 * dt);

    const player = world.players.find((p) => p.id === world.activePlayerId) ?? world.players[0];
    this.eyePlayer = first ? player?.id : undefined;
    if (first && player) {
      const u = 1 - player.slipTimer / 1.05;
      const fall = smooth(u, 0, 0.45) * (1 - smooth(u, 0.55, 1));
      const stepBlend = 1 - smooth(player.z, 0.06, 0.24);
      // Ultra-subtle stride cue (5mm) with zero idle sway or walking horizon roll.
      const bob =
        Math.sin(player.walk * Math.PI) *
        0.005 *
        stepBlend *
        Math.min(1, Math.hypot(player.vx, player.vy) / 3.2) *
        (1 - fall);
      const decay = this.shakeTimer > 0 ? Math.min(1, this.shakeTimer / this.shakeDuration) : 0;
      const shake = this.shakeIntensity * decay * decay;
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (!this.shakeTimer) this.shakeIntensity = 0;
      const joltY = shake * 0.08 * Math.sin(this.clock * 26);
      const joltX = shake * 0.05 * Math.cos(this.clock * 21);
      this.camera.position.set(
        player.x + joltX,
        player.z + 1.54 + bob + joltY - 0.52 * fall,
        player.y,
      );
      this.camera.rotation.set(
        -this.camPitch + 0.16 * fall + shake * 0.065 * Math.sin(this.clock * 24),
        this.camYaw,
        0.1 * fall,
        "YXZ",
      );
      this.camera.updateMatrixWorld();
      this.currentCamPos.copy(this.camera.position);
      this.camera.getWorldDirection(this.currentLookAt).add(this.camera.position);
      this.ceilingGroup.visible = true;
      for (const { wall } of this.cutaways) wall.visible = true;
      if (this.windowShadow) this.windowShadow.visible = false;
      return;
    }
    if (this.viewMode === "orbit") {
      this.camTarget.set(this.dimensions.x, 0.8, this.dimensions.z + 0.25);
    } else {
      this.camTarget.copy(this.showcaseTarget);
    }

    this.currentLookAt.lerp(this.camTarget, damp);

    const horiz = Math.cos(this.camPitch) * this.camDistance;
    const desiredPos = this.a.set(
      this.currentLookAt.x + Math.sin(this.camYaw) * horiz,
      this.currentLookAt.y + Math.sin(this.camPitch) * this.camDistance,
      this.currentLookAt.z + Math.cos(this.camYaw) * horiz,
    );

    if (dt === 0 || crane) {
      this.currentCamPos.copy(desiredPos);
      this.currentLookAt.copy(this.camTarget);
    } else {
      this.currentCamPos.lerp(desiredPos, 1 - Math.exp(-dt * 10));
    }

    this.camera.position.copy(this.currentCamPos);
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = Math.min(1, this.shakeTimer / this.shakeDuration);
      const mag = this.shakeIntensity * decay * decay;
      if (this.shakeTimer === 0) this.shakeIntensity = 0;
      this.camera.position.x += Math.sin(this.clock * 28) * mag * 0.18;
      this.camera.position.y += Math.cos(this.clock * 24) * mag * 0.2;
      this.camera.position.addScaledVector(
        this.a.subVectors(this.currentCamPos, this.currentLookAt).normalize(),
        mag * 0.24,
      );
    }
    // A continuous clearance plane avoids a height jump at bench and island
    // edges. Apply it after damping and shake, including during the crane shot.
    this.camera.position.y = Math.max(counterHeight + 0.35, this.camera.position.y);
    this.camera.lookAt(this.currentLookAt);

    this.ceilingGroup.visible =
      !this.level.lab?.rooms?.length && this.camera.position.y < this.dimensions.height - 0.28;
    for (const { wall, normal, distance } of this.cutaways) {
      wall.visible = normal.dot(this.camera.position) < distance;
      if (this.windowShadow && normal.z < 0) this.windowShadow.visible = !wall.visible;
    }
  }

  render(world: WorldState, dt: number): void {
    this.latestWorld = world;
    if (world.mode !== "running") this.placementMarker.visible = false;
    if (!this.prepared || this.disposed) return;
    this.clock += dt;

    // Warm the finale without moving the sun away from the shafts.
    const goldenHour = world.finale.active && world.mode === "running";
    if (goldenHour) {
      this.sunLight.color.lerp(this.lightColor.set("#ffb668"), Math.min(1, dt * 1.4));
      this.fillLight.color.lerp(this.lightColor.set("#9ab6d8"), Math.min(1, dt * 1.4));
      this.hemiLight.groundColor.lerp(this.lightColor.set("#b58c6d"), Math.min(1, dt * 1.4));
    } else {
      this.sunLight.color.lerp(
        this.lightColor.set(this.theme.sunColor ?? "#fff2dd"),
        Math.min(1, dt * 2),
      );
      this.fillLight.color.lerp(
        this.lightColor.set(this.theme.fillColor ?? this.level.theme.skyColor),
        Math.min(1, dt * 2),
      );
      this.hemiLight.groundColor.lerp(
        this.lightColor.set(this.theme.groundColor ?? this.level.theme.floorSecondary),
        Math.min(1, dt * 2),
      );
    }

    const guideId = world.mode === "running" ? world.guidance.targetStationId : "";
    const guidePos = this.stationAnchors.get(guideId);
    this.guideMarker.visible = Boolean(guidePos);
    if (guidePos) {
      this.guideMarker.position.set(
        guidePos.x,
        guidePos.y + (guidePos.y ? 0.052 : 0.006),
        guidePos.z,
      );
      this.guideMarker.scale.setScalar(1.0 + 0.05 * Math.sin(this.clock * 5));
    }

    this.props.update(world, dt);
    this.stepInsertions(dt);
    for (const fn of this.updates) fn(world, dt, this.clock);
    // All plugin callbacks see the full peak on the first frame, regardless of mount order.
    const decay = dt / 0.45;
    for (const impulse of this.stationImpulses.values()) {
      impulse.insert = Math.max(0, impulse.insert - decay);
      impulse.assist = Math.max(0, impulse.assist - decay);
      impulse.quench = Math.max(0, impulse.quench - decay);
    }
    this.updateCamera(world, dt);
    this.syncResearchers(world, dt);
    this.syncSpills3D(world, dt);
    this.syncThrown3D(world);
    this.poseInsertions();
    this.stepPourAnimations(dt);
    this.updateShadowLight(world, this.clock);
    this.vfx.update(dt);

    this.post.render(dt, world.alertLevel);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.controls.abort();
    this.resizeObserver.disconnect();
    this.mounts.length = 0;
    this.physics.dispose();
    this.post.dispose();
    bindReflections(this.scene, null);
    this.vfx.dispose();
    this.scene.environment = null;

    const geometries = new Set(this.disposableGeos);
    const materials = new Set(this.disposableMats);
    // Also covers plugin meshes, pour streams, wall/epoxy/floor maps, hidden
    // samples and finishes that were cloned after the GLB was mounted.
    collectResources(this.scene, geometries, materials);
    this.models.dispose(geometries, materials);
    this.scene.clear();
    this.disposableGeos.length = this.disposableMats.length = this.updates.length = 0;
    this.partitionBounds.length =
      this.propBounds.length =
      this.stationBounds.length =
      this.cutaways.length =
      this.activePours.length =
        0;
    this.activeInsertions.length = 0;
    this.mountedPlayers.clear();
    this.bottles.clear();
    this.thrownMeshes.clear();
    this.throwPool.clear();
    this.spillMeshes.clear();
    this.fireLights.clear();
    this.stationAnchors.clear();
    this.damageSurfaces.clear();
    this.showerFlashes.clear();
    this.stationImpulses.clear();
    this.handTargets.clear();
    this.inlets.clear();
    this.remotePanels.clear();
    this.resetRobotArm = undefined;
  }
}
