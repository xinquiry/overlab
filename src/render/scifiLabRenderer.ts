import * as T from "three";
import { counterHeight } from "./labRoom.ts";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type {
  LevelDefinition,
  LevelStationSpec,
  SimEvent,
  StationState,
  WorldState,
} from "../engine/types.ts";
import {
  borosilicate,
  group,
  LabModels,
  liquids,
  sampleRack,
  hornTip,
  makeSample,
  disposeResources,
  getSamplesForDiscipline,
  sampleProfile,
} from "./labModels.ts";
import { getDiscipline } from "../content/disciplines/index.ts";
import { getBayPlugin } from "./bays/index.ts";
import type { BayRenderContext, BayRenderPlugin, JointRig, BayRoomTheme } from "./bays/types.ts";

import {
  buildEpoxyCounterMaps,
  buildPorcelainFloorMaps,
  buildWindowBackdropTexture,
  buildWallLightMap,
  type PbrMapSet,
} from "./labTextures.ts";
import { RealisticVfxSystem } from "./realisticVfx.ts";
import { researcher, type ResearchAction } from "./researcher.ts";

export type CameraViewMode = "showcase" | "third-person" | "orbit";

export type PickResult3D =
  | { kind: "station"; stationId: string }
  | { kind: "floor"; x: number; y: number }
  | null;

interface Flight {
  mesh: T.Group;
  start: T.Vector3;
  rotation: T.Quaternion;
}

interface ActivePour3D {
  playerId: "p1" | "p2";
  item: string;
  stationId: string;
  stream: T.Mesh<T.PlaneGeometry, T.MeshPhysicalMaterial>;
  age: number;
  duration: number;
}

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
 * Supports seamless switching between Showcase Orbit, GTA-style Third-Person Follow Cam,
 * and Free-3D Tactical Orbit Cam — with drag-to-orbit, scroll-to-zoom, and 3D Raycasting.
 */
export class SciFiLabRenderer {
  private readonly plugin: BayRenderPlugin | undefined;
  private readonly bay: BayRenderContext;
  private readonly theme: BayRoomTheme;
  private readonly sampleIds: string[];
  private readonly renderer: T.WebGLRenderer;
  private readonly scene = new T.Scene();
  private readonly camera = new T.PerspectiveCamera(46, 1.6, 0.12, 95);
  private readonly raycaster = new T.Raycaster();
  private readonly floorPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);

  private readonly models = new LabModels((parent, name) =>
    this.loadGlbInto(parent, name + ".glb", null),
  );
  private readonly resizeObserver = new ResizeObserver(() => this.syncViewportSize());
  private readonly a = new T.Vector3();
  private readonly b = new T.Vector3();
  private readonly c = new T.Vector3();
  private readonly lightColor = new T.Color();
  private readonly loader = new GLTFLoader();
  private readonly glbSources = new Map<string, Promise<T.Group>>();
  private readonly envMap: T.WebGLRenderTarget;
  private readonly floorMaps: PbrMapSet;
  private readonly epoxyMaps: PbrMapSet;
  private readonly windowTex: T.CanvasTexture;
  private readonly vfx: RealisticVfxSystem;

  private readonly sunLight: T.DirectionalLight;
  private readonly fillLight: T.DirectionalLight;
  private readonly hemiLight: T.HemisphereLight;
  private readonly cutaways: { wall: T.Group; normal: T.Vector3; distance: number }[] = [];
  private readonly controls = new AbortController();
  private ceilingGroup!: T.Group;

  private readonly updates: ((world: WorldState, dt: number, t: number) => void)[] = [];
  private readonly stationAnchors = new Map<string, T.Vector3>();
  private readonly stationPickMeshes: T.Object3D[] = [];
  private readonly mountedPlayers = new Map<
    "p1" | "p2",
    {
      actor: ReturnType<typeof researcher>;
      marker: T.Group;
    }
  >();
  private readonly fireLights = new Map<string, T.PointLight>();
  private readonly spillMeshes = new Map<
    number,
    T.Mesh<T.BufferGeometry, T.MeshPhysicalMaterial>
  >();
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
  private readonly activePours: ActivePour3D[] = [];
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
    context: WebGL2RenderingContext,
    private readonly level: LevelDefinition,
    world: WorldState,
  ) {
    const discipline = getDiscipline(level.disciplineId)!;
    this.sampleIds = getSamplesForDiscipline(discipline.id);
    const preset = level.lab?.bayPreset;
    this.plugin = preset && getBayPlugin(preset);
    this.theme = this.plugin?.roomTheme ?? {};
    const theme = this.theme;
    this.renderer = new T.WebGLRenderer({
      canvas,
      context,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.96;

    this.scene.background = new T.Color(theme.skyColor ?? level.theme.skyColor);
    this.scene.fog = new T.Fog(theme.fogColor ?? level.theme.skyColor, 28, 72);

    // Architectural studio + sunlit window HDR environment reflections
    const pmrem = new T.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    const sunPanel = new T.Mesh(
      new T.PlaneGeometry(10, 5),
      new T.MeshLambertMaterial({ color: 0, emissive: 0xfff3de, emissiveIntensity: 16 }),
    );
    sunPanel.position.set(-14, 10, -8);
    sunPanel.rotation.set(0, Math.PI / 3, 0);
    roomEnv.add(sunPanel);
    this.envMap = pmrem.fromScene(roomEnv, 0.015);
    roomEnv.traverse((obj) => {
      if (obj instanceof T.InstancedMesh) obj.dispose();
    });
    roomEnv.dispose();
    pmrem.dispose();
    this.scene.environment = this.envMap.texture;
    this.scene.environmentIntensity = theme.environmentIntensity ?? 0.32;

    // Grounded 3-layer architectural daylight lighting
    this.sunLight = new T.DirectionalLight(theme.sunColor ?? "#fff2dd", theme.sunIntensity ?? 2.15);
    this.sunLight.position.set(-7.5, 12.5, -6.0);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.intensity = 0.78;
    Object.assign(this.sunLight.shadow.camera, {
      left: -9,
      right: 9,
      top: 8.5,
      bottom: -8.5,
      near: 1,
      far: 32,
    });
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
    this.scene.add(bounce);

    this.vfx = new RealisticVfxSystem(this.scene);
    this.floorMaps = buildPorcelainFloorMaps(level);
    this.epoxyMaps = buildEpoxyCounterMaps();
    this.windowTex = buildWindowBackdropTexture();
    const southWall = this.buildRealisticLabRoom();
    this.bay = {
      scene: this.scene,
      southWall,
      models: this.models,
      vfx: this.vfx,
      level,
      discipline,
      loadGlbInto: this.loadGlbInto.bind(this),
      captureJoint,
      setJointValue,
      createSpillTray: this.createSpillTray.bind(this),
      addStationPickBox: this.addStationPickBox.bind(this),
      registerUpdate: (fn) => this.updates.push(fn),
      registerHandTarget: (id, node) => this.handTargets.set(id, node),
      registerInlet: (id, node) => this.inlets.set(id, node),
      registerDisposableGeo: (geo) => this.disposableGeos.push(geo),
      registerDisposableMat: (mat) => this.disposableMats.push(mat),
      computeCharge: this.computeCharge.bind(this),
      tintMixtureFluid: this.tintMixtureFluid.bind(this),
      buildAuxiliaryPanels: this.buildAuxiliaryPanels.bind(this),
    };
    this.plugin?.mountRoomProps(this.bay);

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

    for (const spec of level.stations) {
      const pos = level.lab?.positions[spec.id] ?? [0, 0];
      this.buildRealisticStation(spec, pos);
    }

    for (const id of ["p1", "p2"] as const) {
      // Warm both rigs even if the next round switches from solo to co-op.
      this.mountResearcher(id, world.players.find((p) => p.id === id)?.characterId ?? "calico");
      const stream = this.makeStream();
      this.activePours.push({ playerId: id, stationId: "", item: "", age: 1, duration: 1, stream });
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
    this.syncResearchers(world, 0);
    this.bindCameraControls();
    this.syncViewportSize();
    this.resizeObserver.observe(canvas);
    window.addEventListener("resize", () => this.syncViewportSize(), {
      signal: this.controls.signal,
    });
    // All mounts register their continuations before this barrier. Three also
    // traverses hidden meshes during compile (carried samples, streams and FX).
    void Promise.allSettled(this.glbSources.values()).then(() => {
      if (this.disposed) return;
      this.vfx.warmup(this.renderer);
      this.renderer.compile(this.scene, this.camera);
      this.uploadActionBuffers();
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
    const scissor = r.getScissor(new T.Vector4());
    const enabled = r.getScissorTest();
    try {
      r.setScissor(0, 0, 0, 0);
      r.setScissorTest(true);
      r.render(this.scene, this.camera);
    } finally {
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
        if (e.button !== 0 && e.button !== 1) return;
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
        this.desiredYaw -= dx * 0.0062;
        const minPitch = this.viewMode === "third-person" ? 0.14 : 0.24;
        const maxPitch = this.viewMode === "third-person" ? 1.12 : 1.32;
        this.desiredPitch = T.MathUtils.clamp(this.desiredPitch + dy * 0.0052, minPitch, maxPitch);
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
        const minDist = this.viewMode === "third-person" ? 2.5 : 6.2;
        const maxDist = this.viewMode === "third-person" ? 8.2 : 17.5;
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

  getViewMode(): CameraViewMode {
    return this.viewMode;
  }

  getCameraYaw(): number {
    return this.camYaw;
  }

  setCameraMode(mode: CameraViewMode): void {
    this.viewMode = mode;
    if (mode === "showcase") {
      this.desiredYaw = 0.42;
      this.desiredPitch = 0.44;
      this.desiredDistance = 9.2;
      this.desiredFov = 40;
    } else if (mode === "third-person") {
      this.desiredYaw = 0;
      this.desiredPitch = 0.358;
      this.desiredDistance = 4.12;
      this.desiredFov = 50;
    } else {
      // Elevated 3D Free Orbit
      this.desiredYaw = 0;
      this.desiredPitch = 0.86;
      this.desiredDistance = 12.2;
      this.desiredFov = 38;
    }
  }

  togglePlayCamera(): CameraViewMode {
    const next: CameraViewMode = this.viewMode === "third-person" ? "orbit" : "third-person";
    this.setCameraMode(next);
    return next;
  }

  /** Clear transient 3D VFX, pours, sprays, spills, thrown flasks, shake, and robot cycle on replay. */
  reset(world: WorldState): void {
    this.vfx.clear();
    for (const pour of this.activePours) {
      pour.age = pour.duration;
      pour.stream.visible = false;
    }
    this.sprays.p1.remaining = 0;
    this.sprays.p2.remaining = 0;
    this.clearedStations.length = 0;
    this.shakeIntensity = 0;
    this.shakeTimer = 0;
    this.fovPunch = 0;
    this.robotQueue.length = 0;
    this.resetRobotArm?.();
    for (const mesh of this.spillMeshes.values()) {
      this.vfx.releaseFilm(mesh);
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
    this.syncResearchers(world, 0);
  }

  /** Project a 3D world point to viewport CSS pixel coordinates. */
  projectWorldToScreen(
    x: number,
    y: number,
    z: number,
  ): { x: number; y: number; visible: boolean } {
    // Source coordinates remain the simulation's logical station centres.
    // Project labels over the bench-edge footprints used for picking.
    for (const box of this.stationPickMeshes) {
      const pos = this.level.lab?.positions[box.userData.stationId];
      if (y > counterHeight && pos && x === pos[0] && z === pos[1]) {
        x = box.position.x;
        z = box.position.z;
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

  /** Cast a 3D ray from viewport client coordinates to pick a station or exact floor point. */
  pickAtClientPoint(clientX: number, clientY: number): PickResult3D {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = new T.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    const hits = this.raycaster.intersectObjects(this.stationPickMeshes, false);
    if (hits.length > 0) {
      const stationId = hits[0]!.object.userData.stationId as string | undefined;
      if (stationId) return { kind: "station", stationId };
    }

    const hitPt = new T.Vector3();
    if (this.raycaster.ray.intersectPlane(this.floorPlane, hitPt)) {
      return { kind: "floor", x: hitPt.x, y: hitPt.z };
    }
    return null;
  }

  private syncViewportSize(): void {
    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const ratio = window.devicePixelRatio || 1;
    if (
      width === this.vpWidth &&
      height === this.vpHeight &&
      ratio === this.renderer.getPixelRatio()
    )
      return;
    this.vpWidth = width;
    this.vpHeight = height;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private buildRealisticLabRoom(): T.Group {
    const theme = this.theme,
      palette = this.level.theme;
    const m = this.models;
    const room = group(this.scene);

    const floorMat = new T.MeshStandardMaterial({
      color: theme.floorTint ?? palette.floorPrimary,
      map: this.floorMaps.map,
      roughnessMap: this.floorMaps.roughnessMap,
      bumpMap: this.floorMaps.bumpMap,
      bumpScale: 0.003,
      roughness: 1.0,
      metalness: 0,
    });
    const epoxyMat = new T.MeshPhysicalMaterial({
      // The baked epoxy is already dark. Normalize the bench hue to retain its grain.
      color: theme.counterTint ?? new T.Color(palette.benchColor).multiplyScalar(28),
      map: this.epoxyMaps.map,
      roughnessMap: this.epoxyMaps.roughnessMap,
      bumpMap: this.epoxyMaps.bumpMap,
      bumpScale: 0.002,
      clearcoat: 0.22,
      clearcoatRoughness: 0.25,
      roughness: 0.84,
      metalness: 0.015,
    });
    // Ceiling troffers reflected by the polished resin and glazed tiles.
    // Intersect the reflected camera ray with the actual ceiling plane.
    for (const surface of [epoxyMat, floorMat]) {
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
        vec2 hit=labPoint.xz+ceilingRay.xz*(3.89-labPoint.y)/max(.08,ceilingRay.y);
        vec2 panel=abs(hit-vec2(3.6*clamp(round(hit.x/3.6),-1.,1.),hit.y<-.3?-2.2:1.6));
        vec2 edge=1.-smoothstep(vec2(.47,.12),vec2(1.1,.63),panel);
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
      opacity: 0.26,
      depthWrite: false,
    });
    const backdropMat = new T.MeshBasicMaterial({
      map: this.windowTex,
      color: theme.windowTint ?? palette.skyColor,
    });
    backdropMat.color.multiplyScalar(1.52);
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
      backdropMat,
    );

    // Porcelain tiled floor
    const floor = m.box(room, floorMat, 0, -0.06, 0, 16, 0.12, 12);
    // Three shares one internal depth material across ordinary sun-shadow
    // casters. Capture it on the first pass so its shader is released too.
    floor.onBeforeShadow = (_r, _scene, _camera, _shadow, _geo, depth) => {
      this.disposableMats.push(depth);
      floor.onBeforeShadow = () => {};
    };

    const buildCabinetBench = (
      x: number,
      z: number,
      w: number,
      d: number,
      bays: number,
      angle = 0,
    ) => {
      const b = group(room, x, 0, z);
      b.rotation.y = angle;
      m.box(b, recessMat, 0, 0.075, 0, w - 0.14, 0.15, d - 0.18);
      m.box(b, cabinetMat, 0, 0.51, 0, w - 0.06, 0.74, d - 0.1, 0.015);
      const slab = m.box(b, epoxyMat, 0, 0.925, 0, w, 0.09, d, 0.014);
      const uv = slab.geometry.getAttribute("uv");
      if (!slab.geometry.userData.tiled) {
        for (let j = 0; j < uv.count; j++) uv.setXY(j, uv.getX(j) * w, uv.getY(j) * d);
        slab.geometry.userData.tiled = true;
      }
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
            m.box(front, "#dfded5", cx, cy, d * 0.5 - 0.023, step - 0.01, height, 0.029, 0.005);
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
      m.bake(b);
    };

    buildCabinetBench(0, -3.65, 12.7, 1.73, 12);
    buildCabinetBench(0, 3.56, 12.7, 1.6, 12, Math.PI);
    for (const s of [-1, 1]) {
      buildCabinetBench(s * 5.26, 0, 5.53, 2.2, 6, (-s * Math.PI) / 2);
    }
    for (const o of this.level.obstacles) {
      buildCabinetBench(
        (o.minX + o.maxX) / 2,
        (o.minY + o.maxY) / 2,
        o.maxX - o.minX - 0.34,
        o.maxY - o.minY - 0.34,
        2,
      );
    }

    const windows = wallSegment(0, -1, 4.58);
    // Rear panoramic curtain-wall windows with realistic exterior campus sky panorama
    m.box(windows, wallMat, 0, 0.72, -4.85, 13.6, 1.48, 0.32);
    m.box(windows, wallMat, 0, 3.74, -4.85, 13.6, 0.64, 0.32);
    m.box(windows, frameDarkMat, 0, 3.44, -4.72, 13.6, 0.14, 0.2);
    m.box(windows, frameDarkMat, 0, 1.44, -4.72, 13.6, 0.1, 0.22);

    // Exterior horizon backdrop behind the windows
    const skyBackdrop = new T.Mesh(new T.PlaneGeometry(24, 7), backdropMat);
    skyBackdrop.position.set(0, 2.6, -6.8);
    windows.add(skyBackdrop);
    this.disposableGeos.push(skyBackdrop.geometry);

    for (let i = -4; i <= 4; i++) {
      const wx = i * 1.85;
      m.box(windows, frameDarkMat, wx, 2.44, -4.72, 0.09, 2.02, 0.18);
      if (i < 4) {
        m.box(windows, windowGlassMat, wx + 0.925, 2.44, -4.74, 1.74, 1.92, 0.03);
        m.box(windows, "#cfd4da", wx + 0.925, 1.38, -4.64, 1.82, 0.05, 0.24);
      }
    }

    // Side architectural walls + stainless steel sinks + overhead wall exhaust ducts
    for (const s of [-1, 1]) {
      const side = group(wallSegment(s, 0, 6.35), s * 6.72, 0, 0);
      m.box(side, sideWallMat, 0, 1.95, 0, 0.45, 4.0, 10.7);
      m.box(side, "#c9cdd2", -s * 0.23, 1.04, 0, 0.04, 0.12, 10.5);
      m.box(side, steelMat, -s * 0.26, 1.62, 0, 0.035, 0.045, 10.5);
      // Stainless exhaust duct running along high upper wall
      m.tube(side, steelMat, -s * 0.42, 3.25, 0, 0.16, 10.5).rotation.x = Math.PI / 2;

      // Inset stainless steel sink & swan-neck faucet
      const sx = s * 5.45;
      m.box(room, steelMat, sx, 0.985, 3.55, 0.96, 0.03, 0.78, 0.02);
      m.box(room, "#58636d", sx, 1.002, 3.55, 0.82, 0.02, 0.64, 0.015);
      m.tube(room, steelMat, sx, 1.015, 3.58, 0.047, 0.005);
      m.tube(room, recessMat, sx, 1.019, 3.58, 0.033, 0.004);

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
          m.box(run, "#e1e2db", u + sign * 0.305, 2.55, 0.459, 0.603, 0.717, 0.025, 0.006);
          m.box(run, steelMat, u + sign * 0.052, 2.39, 0.484, 0.013, 0.182, 0.03, 0.004);
        }
      }
      for (const end of [-1, 1]) {
        const at = end * 1.76;
        m.box(run, steelMat, at, 1.69, 0.18, 1.28, 0.032, 0.4);
        m.mountProp!(group(run, at, 1.706, 0.21), "reagent_set");
      }
      m.bake(run);
    }
    const south = wallSegment(0, 1, 5.12);
    m.box(south, wallMat, 0, 1.99, 5.38, 13.4, 4, 0.21);
    for (const sign of [-1, 1]) {
      m.box(south, frameDarkMat, sign * 2.84, 2.08, 5.21, 3.41, 1.64, 0.096, 0.012);
      for (let pane = -1; pane <= 1; pane++) {
        m.box(south, "#465f69", sign * 2.84 + pane * 1.112, 2.08, 5.147, 1.078, 1.53, 0.026);
        m.box(south, windowGlassMat, sign * 2.84 + pane * 1.112, 2.08, 5.124, 1.078, 1.53, 0.012);
      }
      m.box(south, steelMat, sign * 0.524, 1.37, 5.184, 1.034, 2.75, 0.087);
      m.box(south, frameDarkMat, sign * 0.55, 2.054, 5.134, 0.599, 0.844, 0.018, 0.009);
      m.box(south, "#49616a", sign * 0.55, 2.054, 5.119, 0.546, 0.792, 0.018, 0.009);
      m.box(south, frameDarkMat, sign * 0.116, 1.32, 5.111, 0.035, 0.466, 0.09, 0.008);
    }

    // Smart architectural ceiling (visible in Third-Person view, automatically hides in high Orbit view!)
    this.ceilingGroup = group(room, 0, 3.92, 0);
    const ceilMat = new T.MeshStandardMaterial({
      color: "#eceee9",
      roughness: 0.82,
      side: T.DoubleSide,
    });
    const ledTrofferMat = new T.MeshBasicMaterial({ color: "#fafcff" });
    this.disposableMats.push(ceilMat, ledTrofferMat);
    const ceilPlane = new T.Mesh(new T.PlaneGeometry(14.2, 10.6), ceilMat);
    ceilPlane.rotation.x = Math.PI / 2;
    this.ceilingGroup.add(ceilPlane);
    this.disposableGeos.push(ceilPlane.geometry);
    const grid = group(this.ceilingGroup);
    for (let i = -7; i <= 7; i++) m.box(grid, "#a4aaab", i * 0.9, -0.004, 0, 0.012, 0.008, 10.6);
    for (let i = -5; i <= 5; i++) m.box(grid, "#a4aaab", 0, -0.004, i * 0.9, 14, 0.008, 0.012);
    for (const x of [-1.8, 1.8]) {
      m.box(grid, steelMat, x, -0.02, 0, 0.77, 0.058, 0.68, 0.018);
      for (let i = -6; i <= 6; i++)
        m.box(grid, recessMat, x, -0.051, i * 0.042, 0.655, 0.007, 0.021);
    }
    ledTrofferMat.color.multiplyScalar(4);
    for (const cx of [-3.6, 0, 3.6]) {
      for (const cz of [-2.2, 1.6]) {
        m.box(grid, steelMat, cx, -0.013, cz, 1.56, 0.024, 0.78);
        const panel = new T.Mesh(new T.PlaneGeometry(1.5, 0.72), ledTrofferMat);
        panel.rotation.x = Math.PI / 2;
        this.disposableGeos.push(panel.geometry);
        panel.position.set(cx, -0.027, cz);
        this.ceilingGroup.add(panel);
      }
    }

    m.bake(grid);
    grid.traverse((o) => {
      o.castShadow = false;
    });
    return south;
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
    const url = `${import.meta.env.BASE_URL}models/${file}`;
    let source = this.glbSources.get(url);
    if (!source) {
      source = this.loader.loadAsync(url).then((gltf) => {
        if (this.disposed) {
          // A switch may finish before the browser decodes embedded textures.
          const geos = new Set<T.BufferGeometry>(),
            mats = new Set<T.Material>();
          collectResources(gltf.scene, geos, mats);
          disposeResources(geos, mats);
          return gltf.scene;
        }
        const finishes = new Map<T.Material, T.Material>();
        gltf.scene.traverse((obj) => {
          if (!(obj instanceof T.Mesh)) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          this.disposableGeos.push(obj.geometry);
          const upgraded = mats.map((mat) => {
            const cached = finishes.get(mat);
            if (cached) return cached;
            this.disposableMats.push(mat);
            if (!(mat instanceof T.MeshStandardMaterial)) return mat;
            const name = mat.name.toLowerCase();
            // Even partially transmissive imported finishes opt the entire
            // frame into Three's refraction pass unless explicitly disabled.
            if (mat instanceof T.MeshPhysicalMaterial) mat.transmission = 0;
            const isGlass =
              mat.transparent ||
              name.includes("glass") ||
              name.includes("boron") ||
              name.includes("borosilicate") ||
              name.includes("quartz");
            if (isGlass) {
              const glassMat = name.includes("amber")
                ? borosilicate("#b67243", 0.52, 0.11)
                : name.includes("smoked")
                  ? borosilicate("#374551", 0.46)
                  : name.includes("frosted")
                    ? borosilicate("#dae7e4", 0.46, 0.4)
                    : borosilicate();
              glassMat.vertexColors = mat.vertexColors;
              finishes.set(mat, glassMat);
              this.disposableMats.push(glassMat);
              return glassMat;
            }
            finishes.set(mat, mat);
            if (name.includes("pressed cork")) {
              // Blender's procedural bark pattern is not carried through glTF.
              // Sample the fragment in model space to keep the grain continuous
              // over the rolled rim, cut faces and bore without UV seams.
              mat.color.set("#b78352");
              mat.roughness = 0.86;
              mat.onBeforeCompile = (shader) => {
                shader.vertexShader =
                  "varying vec3 corkPoint;\n" +
                  shader.vertexShader.replace(
                    "#include <begin_vertex>",
                    "#include <begin_vertex>\n corkPoint=position*890.0;",
                  );
                shader.fragmentShader =
                  "varying vec3 corkPoint;\n" +
                  shader.fragmentShader.replace(
                    "#include <color_fragment>",
                    `
                  #include <color_fragment>
                  vec3 cell = floor(corkPoint);
                  float fleck = fract(sin(dot(cell,vec3(17.9,46.3,8.2)))*3245.73);
                  diffuseColor.rgb *= mix(0.54+0.85*fleck,1.0,smoothstep(0.4,1.8,length(fwidth(corkPoint))));
                `,
                  );
              };
            } else if (name.startsWith("prism")) {
              mat.color.lerp(this.lightColor.set("#dff4ff"), 0.44);
              mat.transparent = true;
              mat.opacity = 0.79;
              mat.envMapIntensity = 2.1;
              mat.roughness = 0.084;
              mat.onBeforeCompile = (shader) => {
                // Model-space height is shared by both the full-size dish
                // and the smaller cluster growing in the evaporator.
                shader.vertexShader =
                  "varying float prismHeight;\n" +
                  shader.vertexShader.replace(
                    "#include <begin_vertex>",
                    "#include <begin_vertex>\n prismHeight=position.y;",
                  );
                shader.fragmentShader =
                  "varying float prismHeight;\n" +
                  shader.fragmentShader.replace(
                    "#include <opaque_fragment>",
                    `
                    float frost = smoothstep(0.0,0.17,prismHeight);
                    float glint = pow(1.0-abs(dot(normal,normalize(vViewPosition))), 2.0);
                    outgoingLight *= mix(vec3(0.38,0.72,0.94),vec3(1.),frost);
                    outgoingLight += vec3(0.57,0.85,1.0)*(0.27*frost+0.75*glint);
                    diffuseColor.a+=0.2*glint;
                    #include <opaque_fragment>
                  `,
                  );
              };
            } else if (/steel|nickel|aluminium|bronze/.test(name)) {
              mat.metalness = 0.91;
              mat.roughness = name.includes("brushed") ? 0.33 : 0.206;
              mat.envMapIntensity = 1.65;
            } else if (/segment|status led/.test(name)) {
              mat.emissive.copy(mat.color);
              mat.emissiveIntensity = 0.68;
            } else if (/enamel|coat|casting/.test(name)) {
              mat.roughness = 0.315;
              mat.metalness = 0.08;
            }
            return mat;
          });
          obj.material = Array.isArray(obj.material) ? upgraded : upgraded[0]!;
          const isTransparent = upgraded.some((mm) => mm.transparent);
          if (isTransparent) obj.renderOrder = 2;
          obj.castShadow = !isTransparent;
          obj.receiveShadow = true;
        });

        return gltf.scene;
      });
      this.glbSources.set(url, source);
    }
    void source
      .then((template) => {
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
      })
      .catch((error: unknown) => {
        if (!this.disposed) console.error("Unable to mount laboratory model", file, error);
      });
  }

  private addStationPickBox(stationId: string, x: number, z: number, w = 1.35, h = 1.5, d = 1.2) {
    const geo = new T.BoxGeometry(w, h, d);
    const mat = new T.MeshBasicMaterial({ visible: false });
    this.disposableGeos.push(geo);
    this.disposableMats.push(mat);
    const box = new T.Mesh(geo, mat);
    box.position.set(x, counterHeight + h * 0.5, z);
    box.userData.stationId = stationId;
    const spec = this.level.stations.find((st) => st.id === stationId);
    box.userData.clearance =
      spec?.kind === "deliver"
        ? 2.47
        : spec?.kind === "extinguisher"
          ? 2.22
          : this.plugin?.cameraClearance?.[spec?.stationType ?? ""];
    this.scene.add(box);
    this.stationPickMeshes.push(box);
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

  private buildRealisticStation(spec: LevelStationSpec, [x, z]: [number, number]): void {
    const m = this.models;
    const base = group(this.scene, x, counterHeight, z);
    const sideBench = Math.abs(x) > 4.5;
    if (sideBench) {
      x -= Math.sign(x) * 0.58;
      base.position.x = x;
    }
    const anchor = base.getWorldPosition(new T.Vector3());
    this.stationAnchors.set(spec.id, anchor);
    const accent = spec.tint ?? this.level.theme.accentColor;

    this.addStationPickBox(spec.id, x, z, spec.kind === "deliver" ? 1.65 : 1.3, 1.45, 1.25);

    if (spec.kind === "processor") {
      const fireLight = new T.PointLight("#ff7c24", 0, 9.5, 1.6);
      fireLight.position.set(0, 0.85, 0.2);
      base.add(fireLight);
      this.fireLights.set(spec.id, fireLight);
    }

    if (spec.kind === "source") {
      const item = spec.providesItem!;
      const liquidColor = liquids[item] ?? accent;
      this.createSpillTray(base, 1.24, 0.88, liquidColor);

      for (const bx of [-0.3, 0.3]) {
        const bottleSlot = group(base, bx, 0.035, -0.06);
        this.loadGlbInto(bottleSlot, "reagent_bottle.glb", 0.56, bx < 0 ? 0.2 : -0.35);
        m.tube(bottleSlot, liquidColor, 0, 0.381, 0, 0.132, 0.014);
      }
      if (!sampleProfile(item).flask) {
        const sample = makeSample(m, group(base, 0, 0.036, 0.183), item);
        sample.rotation.y = 0.4;
        return;
      }
      const flaskSlot = group(base, 0, 0.036, 0.183);
      this.loadGlbInto(flaskSlot, "cork.glb", 0.077);
      const seated = group(flaskSlot, 0, 0.05, 0);
      const vessel = group(seated);
      vessel.scale.setScalar(0.42 / 0.159);
      vessel.rotation.y = 0.4;
      m.flask(vessel);
      const fill = m.fluid(seated, liquidColor, (h) =>
        Math.sqrt(Math.max(0, 0.132 ** 2 - (h - 0.138) ** 2)),
      );
      fill.fill(0.009, 0.165);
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

      const belt = group(base, 0.16, 0, -0.326);
      m.mountProp!(belt, "conveyor");
      for (const sign of [-1, 1]) m.box(belt, ledMat, sign * 0.566, 0.214, 0, 0.019, 0.005, 0.46);
      m.contact(belt, 0, 0, 1.69, 0.85);
      this.deliveryId = spec.id;
      this.robotBeltFlaskAnchor = group(belt, 0, 0.181, 0);
      return;
    }

    if (spec.kind === "extinguisher") {
      let flapRig: JointRig | undefined;
      let coverRig: JointRig | undefined;
      this.loadGlbInto(base, "extinguisher_cabinet.glb", 1.14, Math.PI, (root) => {
        flapRig = captureJoint(root, "flap_link", [1, 0, 0], "revolute");
        coverRig = captureJoint(root, "cover_link", [-1, 0, 0], "revolute");
      });
      this.updates.push((w, dt) => {
        const taken = w.players.some((p) => p.hand === "extinguisher");
        setJointValue(flapRig, taken ? 1.25 : 0, dt, 7);
        setJointValue(coverRig, taken ? 1.39 : 0, dt, 6);
      });
      return;
    }

    if (spec.kind === "bin" || spec.kind === "tray") {
      if (spec.kind === "bin") {
        this.createSpillTray(base, 1.02, 0.86, "#c93b3b");
        let lid: JointRig | undefined;
        this.loadGlbInto(
          base,
          "waste_bin.glb",
          0.79,
          Math.PI,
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
        this.createSpillTray(base, 1.02, 0.86, "#2c7a8c");
        // Removable deep seat on the staging mat.
        const seat = group(base, 0, 0.037, 0);
        const hasSeat = this.sampleIds.some((id) => sampleProfile(id).flask);
        if (hasSeat) this.loadGlbInto(seat, "cork.glb", 0.106);
        const stashMap = sampleRack(m, base, this.sampleIds);
        for (const [id, sample] of stashMap) {
          sample.scale.setScalar(1.38);
          sample.position.y = sampleProfile(id).flask ? 0.11 : 0.037;
        }
        this.updates.push((w, _dt, t) => {
          const st = w.stations[spec.id];
          if (!st) return;
          seat.visible = hasSeat && (!st.stash || !!sampleProfile(st.stash).flask);
          for (const [id, obj] of stashMap) {
            obj.visible = id === st.stash;
            if (obj.visible) obj.rotation.y = Math.sin(t * 0.8) * 0.15;
          }
        });
      }
      return;
    }

    // PROCESSORS: Authentic LabReplica Instruments with Close-Up Mechanical Animations
    const trayW = sideBench ? 0.98 : 1.24;
    const trayD = sideBench ? 0.92 : 1.04;
    this.createSpillTray(base, trayW, trayD, accent);

    const statusLedMat = new T.MeshStandardMaterial({
      color: "#38424d",
      emissive: new T.Color("#000000"),
      emissiveIntensity: 0,
      roughness: 0.3,
    });
    this.disposableMats.push(statusLedMat);
    m.box(base, statusLedMat, trayW * 0.34, 0.056, trayD * 0.46, 0.12, 0.022, 0.032, 0.005);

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
        if (st.ready) {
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
      this.plugin?.buildProcessorStation(this.bay, spec, base, anchor, pos, updateProcessorCommon)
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
      if (p.stationId === st.id && p.age < p.duration)
        pending += 1 - smooth(p.age / p.duration, 0.31, 0.82);
    }
    return Math.max(0, target - pending / count);
  }

  // Inputs remain until collection. Weight each by how much has left the hand.
  private poured(station: string, item: string) {
    for (const pour of this.activePours)
      if (pour.stationId === station && pour.item === item && pour.age < pour.duration)
        return smooth(pour.age / pour.duration, 0.31, 0.82);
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
      flaskScale = (0.29 * scale - 0.181) / neck;
    const clampTravel = 0.051575 - (0.039 * flaskScale) / scale;
    const axis = new T.Vector3(0.0987847, 0.9950639, 0.0094612).normalize();
    const pickup = belt.getWorldPosition(new T.Vector3());
    const shoulder = group(
      this.scene,
      pickup.x + 0.5066723 * scale * Math.cos(0.39),
      counterHeight,
      pickup.z + 0.5066723 * scale * Math.sin(0.39),
    );
    m.box(shoulder, "#31363b", 0, 0.014, 0, 0.77, 0.028, 0.77, 0.013);
    m.contact(shoulder, 0, 0, 1.15, 1.15);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) m.tube(shoulder, m.steel, sx * 0.33, 0.03, sz * 0.33, 0.017, 0.009);
    const chute = group(this.scene, pickup.x, counterHeight, 2 * shoulder.position.z - pickup.z);
    m.mountProp!(chute, "chute");
    chute.rotation.y = Math.PI;
    m.contact(chute, 0, 0, 0.9, 0.86);
    const products = this.level.products.map((item) => sampleProfile(item).dispatch ?? item);
    const stock = sampleRack(m, this.scene, products);
    // The gripper closes on a fixed 78 mm diameter neck. A lifting frame
    // puts plates, billets and narrow tubes at that same calibrated pickup.
    for (const [id, sample] of stock) {
      const profile = sampleProfile(id);
      if (profile.flask) continue;
      const frame = group(this.scene);
      frame.visible = false;
      m.box(frame, "#303e4d", 0, 0.012, 0, 0.366, 0.024, 0.296, 0.009);
      for (const s of [-1, 1]) m.box(frame, m.steel, s * 0.174, 0.174, 0, 0.014, 0.32, 0.028);
      m.box(frame, m.steel, 0, 0.334, 0, 0.362, 0.018, 0.028);
      m.tube(frame, m.steel, 0, neck, 0, 0.039, 0.1);
      m.ring(frame, this.level.theme.accentColor, 0, neck + 0.044, 0, 0.042, 0.006);
      frame.add(sample);
      sample.scale.setScalar(Math.min(0.77, 0.286 / profile.mouth));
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
            idle += dt;
            const item =
              this.robotQueue.shift() ??
              (world.mode === "ready" && idle > 1.15 ? this.level.products[0] : undefined);
            if (item) {
              flask = stock.get(sampleProfile(item).dispatch ?? item);
              if (!flask) return;
              timer = 0;
              idle = 0;
              flask.scale.setScalar(flaskScale);
              flask.visible = true;
              flask.position.copy(pickup);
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
          if (c >= 0.77 && c <= 2.23) {
            grip.getWorldQuaternion(flask.quaternion).multiply(wristUp);
            grip
              .getWorldPosition(flask.position)
              .add(this.a.set(0, -neck * flaskScale, 0).applyQuaternion(flask.quaternion));
          } else if (c > 2.23) {
            // Keep the flask full-sized as it drops into the chute. Occlude it
            // at counter height even when viewing the opening from above.
            if (c <= 2.47) {
              grip.getWorldQuaternion(flask.quaternion).multiply(wristUp);
              grip
                .getWorldPosition(flask.position)
                .add(this.a.set(0, -neck * flaskScale, 0).applyQuaternion(flask.quaternion));
              flask.position.y -= 4.905 * (c - 2.23) ** 2;
            } else {
              flask.position.y = counterHeight + 0.3 - 4.905 * (c - 2.23) ** 2;
            }
            flask.visible = flask.position.y + 0.47 * flaskScale > counterHeight;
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
      opacity: 0.84,
      depthWrite: false,
      roughness: 0.068,
      ior: 1.337,
      clearcoat: 0.86,
      clearcoatRoughness: 0.045,
      side: T.DoubleSide,
    });
    mat.forceSinglePass = true;
    const stream = new T.Mesh(new T.PlaneGeometry(1, 1, 10, 16), mat);
    (stream.geometry.getAttribute("position") as T.BufferAttribute).setUsage(T.DynamicDrawUsage);
    (stream.geometry.getAttribute("normal") as T.BufferAttribute).setUsage(T.DynamicDrawUsage);
    stream.visible = false;
    this.scene.add(stream);
    return stream;
  }

  private spawnPourAnimation(event: Extract<SimEvent, { type: "transfer" }>) {
    const pour = this.activePours.find((p) => p.playerId === event.playerId)!;
    pour.stream.material.color.set(liquids[event.item] ?? "#288f86");
    pour.stationId = event.stationId;
    pour.item = event.item;
    pour.duration = event.duration;
    pour.age = 0;
  }

  private stepPourAnimations(dt: number) {
    for (const pour of this.activePours) {
      if (pour.age >= pour.duration) {
        pour.stream.visible = false;
        continue;
      }
      const { stream, playerId, stationId } = pour;
      const load = this.mountedPlayers.get(playerId)?.actor.load;
      const target = this.inlets.get(stationId);
      const u = pour.age / pour.duration;
      pour.age += dt;
      stream.visible = !!load && !!target && u > 0.29 && u < 0.84;
      if (!stream.visible || !load || !target) continue;
      const start = load.localToWorld(this.a.set(0, sampleProfile(pour.item).mouth, 0.032));
      const end = target.getWorldPosition(this.b);
      end.y -= 0.026;
      const position = stream.geometry.getAttribute("position");
      for (let row = 0; row <= 16; row++) {
        const v = mix(smooth(u, 0.76, 0.84), smooth(u, 0.29, 0.37), row / 16);
        const radius = 0.016 * (1 - 0.55 * v) * (1 + 0.09 * Math.sin(v * 29 - this.clock * 57));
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
    const colHex = id === "p1" ? "#1f7a8c" : "#c77d2b";
    m.ring(marker, "#232a32", 0, 0.012, 0, 0.39, 0.026);
    m.ring(marker, colHex, 0, 0.024, 0, 0.39, 0.018);
    for (const s of [-1, 1]) {
      m.box(marker, colHex, s * 0.065, 0.026, 0.46, 0.16, 0.018, 0.046).rotation.y = s * 0.58;
    }

    this.mountedPlayers.set(id, { actor, marker });
  }

  private syncResearchers(world: WorldState, dt: number): void {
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
        spray.remaining = sprayDuration;
      }
    }
    this.clearedStations.length = 0;
    for (const p of world.players) {
      const spray = this.sprays[p.id];
      spray.remaining = Math.max(0, spray.remaining - dt);
      const active = this.mountedPlayers.get(p.id)!;
      active.actor.root.visible = true;
      let action: ResearchAction | undefined;
      const pour = this.activePours.find((a) => a.playerId === p.id && a.age < a.duration);
      const target = pour && this.inlets.get(pour.stationId);
      const toss = world.thrownItems.find((it) => it.playerId === p.id);
      const station = world.stations[p.holdingHeatStation ?? p.nearestStation];
      const knob = station && this.handTargets.get(station.id);
      if (toss) {
        action = {
          kind: "throw",
          target: this.a.set(toss.to.x, 1.2, toss.to.y),
          item: toss.item,
          progress: toss.elapsed / toss.duration,
        };
      } else if (spray.remaining > 0 && p.hand === "extinguisher") {
        action = {
          kind: "spray",
          target: spray.target,
          progress: 1 - spray.remaining / sprayDuration,
        };
      } else if (pour && target) {
        action = {
          kind: "pour",
          target: target.getWorldPosition(this.b),
          item: pour.item,
          progress: pour.age / pour.duration,
        };
      } else if (!p.hand && !p.stun && knob && station && (p.holdingHeatStation || p.bump > 0)) {
        const press = p.holdingHeatStation ? 1 : Math.sin(Math.PI * smooth(p.bump, 0, 0.27));
        const button = knob.getWorldPosition(this.a);
        const center = this.stationAnchors.get(station.id)!;
        const operator = this.b.set(p.x - center.x, 0, p.y - center.z).normalize();
        for (const { pad, keys } of this.remotePanels.get(station.id) ?? []) {
          if (this.c.copy(pad.position).normalize().dot(operator) > 0.74) {
            const index = T.MathUtils.clamp(station.taps - 1, 0, keys.length - 1);
            keys[index]!.getWorldPosition(button);
            button.y += 0.036;
          }
        }
        action = {
          kind: "adjust",
          target: button,
          progress: Math.min(1, press * 1.6),
          twist: p.holdingHeatStation ? station.heat * 1.65 : press * 0.84,
        };
      }
      active.actor.update(p, world.elapsed, dt, action);
      if (action?.kind === "spray") {
        const nozzle = active.actor.load.localToWorld(this.a.copy(hornTip));
        this.vfx.emitJet(p.id, nozzle, action.target, dt);
      }
      active.marker.visible = world.controlMode !== "solo-dual" || world.activePlayerId === p.id;
    }
    for (const [id, entry] of this.mountedPlayers) {
      if (!world.players.some((p) => p.id === id)) entry.actor.root.visible = false;
    }
  }

  consumeEvents(events: readonly SimEvent[], _level: LevelDefinition): void {
    let pairedFoam = 0;
    for (const [index, ev] of events.entries()) {
      if (ev.type === "shake") {
        this.shakeIntensity = Math.max(this.shakeIntensity, ev.intensity * 0.028);
        this.shakeTimer = Math.max(this.shakeTimer, ev.duration);
        this.fovPunch = Math.max(this.fovPunch, ev.intensity * 0.18);
      } else if (ev.type === "transfer" && ev.pouring && !ev.picking) {
        this.spawnPourAnimation(ev);
      } else if (ev.type === "hazardTriggered") {
        const pos = this.stationAnchors.get(ev.stationId);
        for (const pour of this.activePours) {
          if (pour.stationId === ev.stationId) pour.age = pour.duration;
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
        } else {
          this.vfx.triggerGlassShatter(ev.x, 0.22, ev.y, 18);
        }
      } else if (ev.type === "robotDeliver") {
        this.robotQueue.push(ev.item);
        const pos = this.robotBeltFlaskAnchor?.getWorldPosition(this.a);
        if (pos) this.vfx.triggerPrecisionSpark(pos.x, pos.y + 0.12, pos.z, "#dce9de");
      }
    }
  }

  private syncSpills3D(world: WorldState, dt: number): void {
    for (const [id, mesh] of this.spillMeshes) {
      if (!world.spills.some((s) => s.id === id)) {
        this.vfx.releaseFilm(mesh);
        this.spillMeshes.delete(id);
      }
    }
    for (const spill of world.spills) {
      let mesh = this.spillMeshes.get(spill.id);
      if (!mesh) {
        mesh = this.vfx.acquireFilm();
        if (!mesh) continue;

        mesh.position.set(spill.x, 0.002, spill.y);
        mesh.rotation.y = spill.id * 2.4;
        mesh.scale.set(0.23, 1, 0.23);
        this.spillMeshes.set(spill.id, mesh);
      }
      mesh.scale.x = mesh.scale.z = T.MathUtils.damp(mesh.scale.x, spill.radius, 10, dt);
      mesh.material.color.set(spill.color);
      mesh.material.opacity = Math.min(0.78, spill.remaining * 0.23);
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
      if (u < 0.34) continue; // During wind-up the sample remains in the researcher's grasp.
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
      const v = (u - 0.34) / 0.66;
      const destination = item.targetStationId;
      const port =
        destination === this.deliveryId
          ? this.robotBeltFlaskAnchor
          : this.inlets.get(destination ?? "");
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
    const damp = dt === 0 ? 1 : 1 - Math.exp(-8.5 * dt);
    if (this.viewMode === "showcase" && !this.isDragging) {
      this.desiredYaw += dt * 0.13;
    }

    this.camYaw += (this.desiredYaw - this.camYaw) * damp;
    this.camPitch += (this.desiredPitch - this.camPitch) * damp;
    this.camDistance += (this.desiredDistance - this.camDistance) * damp;

    const targetFov = this.desiredFov + this.fovPunch * 0.35;
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov += (targetFov - this.camera.fov) * damp;
      this.camera.updateProjectionMatrix();
    }
    if (this.fovPunch > 0.01) this.fovPunch *= Math.exp(-7 * dt);

    if (this.viewMode === "third-person") {
      const player = world.players.find((p) => p.id === world.activePlayerId) ?? world.players[0];
      if (player) {
        const shoulder = 0.38 * Math.min(1, this.camera.aspect);
        this.camTarget.set(
          player.x + Math.cos(this.camYaw) * shoulder,
          1.29,
          player.y - Math.sin(this.camYaw) * shoulder,
        );
      }
    } else if (this.viewMode === "orbit") {
      this.camTarget.set(0, 0.8, 0.25);
    } else {
      this.camTarget.set(0, 1.08, 0.35);
    }

    this.currentLookAt.lerp(this.camTarget, dt === 0 ? 1 : Math.min(1, dt * 8.5));

    const horiz = Math.cos(this.camPitch) * this.camDistance;
    const desiredPos = this.a.set(
      this.currentLookAt.x + Math.sin(this.camYaw) * horiz,
      this.currentLookAt.y + Math.sin(this.camPitch) * this.camDistance,
      this.currentLookAt.z + Math.cos(this.camYaw) * horiz,
    );

    // Keep the follow camera inside the laboratory.
    if (this.viewMode === "third-person") {
      desiredPos.x = T.MathUtils.clamp(desiredPos.x, -5.9, 5.9);
      desiredPos.z = T.MathUtils.clamp(desiredPos.z, -4.15, 4.95);
      // Lift the camera when a tall station lies between the operator
      // and lens, including at the closest wheel zoom.
      const span = this.b.copy(desiredPos).sub(this.currentLookAt);
      span.y = 0;
      const distanceSq = Math.max(0.01, span.lengthSq());
      for (const obstacle of this.stationPickMeshes) {
        const delta = this.c.copy(obstacle.position).sub(this.currentLookAt);
        delta.y = 0;
        const along = delta.dot(span) / distanceSq;
        if (along <= 0.08 || along > 1.18) continue;
        const lateral = delta.addScaledVector(span, -along).length();
        const influence = 1 - smooth(lateral, 0.21, 0.85);
        if (!influence) continue;
        const id = obstacle.userData.stationId;
        const top = obstacle.userData.clearance ?? (this.inlets.has(id) ? 2.01 : 1.61);
        const clear = this.currentLookAt.y + (top - this.currentLookAt.y) / Math.max(0.19, along);
        desiredPos.y = Math.max(desiredPos.y, mix(desiredPos.y, Math.min(3.65, clear), influence));
      }
      desiredPos.y = T.MathUtils.clamp(desiredPos.y, 1.15, 3.65);
    }

    if (dt === 0) {
      this.currentCamPos.copy(desiredPos);
      this.currentLookAt.copy(this.camTarget);
    } else {
      this.currentCamPos.lerp(desiredPos, Math.min(1, dt * 9));
    }

    this.camera.position.copy(this.currentCamPos);
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const mag = this.shakeIntensity * (this.shakeTimer / 0.35);
      if (this.shakeTimer === 0) this.shakeIntensity = 0;
      this.camera.position.x += (Math.random() - 0.5) * mag;
      this.camera.position.y += (Math.random() - 0.5) * mag;
    }
    this.camera.lookAt(this.currentLookAt);

    // Show architectural ceiling in Third-Person view, hide automatically when camera rises above it
    this.ceilingGroup.visible = this.camera.position.y < 3.72;
    for (const { wall, normal, distance } of this.cutaways)
      wall.visible = normal.dot(this.camera.position) < distance;
  }

  render(world: WorldState, dt: number): void {
    this.clock += dt;

    // Shift daylight towards the west as the finale starts.
    const goldenHour = world.finale.active && world.mode === "running";
    if (goldenHour) {
      this.sunLight.color.lerp(this.lightColor.set("#ffb668"), Math.min(1, dt * 1.4));
      this.sunLight.position.lerp(this.a.set(-10.5, 8.2, -5.5), Math.min(1, dt * 1.2));
      this.fillLight.color.lerp(this.lightColor.set("#9ab6d8"), Math.min(1, dt * 1.4));
      this.hemiLight.groundColor.lerp(this.lightColor.set("#b58c6d"), Math.min(1, dt * 1.4));
    } else {
      this.sunLight.color.lerp(
        this.lightColor.set(this.theme.sunColor ?? "#fff2dd"),
        Math.min(1, dt * 2),
      );
      this.sunLight.position.lerp(this.a.set(-7.5, 12.5, -6.0), Math.min(1, dt * 2));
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
      this.guideMarker.position.set(guidePos.x, counterHeight + 0.052, guidePos.z);
      this.guideMarker.scale.setScalar(1.0 + 0.05 * Math.sin(this.clock * 5));
    }

    for (const fn of this.updates) fn(world, dt, this.clock);
    this.syncResearchers(world, dt);
    this.syncSpills3D(world, dt);
    this.syncThrown3D(world);
    this.stepPourAnimations(dt);
    this.vfx.update(dt);
    this.updateCamera(world, dt);

    // Retain the native multisampled drawing buffer for every camera mode.
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.controls.abort();
    this.resizeObserver.disconnect();
    this.glbSources.clear();
    this.vfx.dispose();
    this.scene.environment = null;
    this.envMap.dispose();
    const geometries = new Set(this.disposableGeos);
    const materials = new Set(this.disposableMats);
    // Also covers plugin meshes, pour streams, wall/epoxy/floor maps, hidden
    // samples and finishes that were cloned after the GLB was mounted.
    collectResources(this.scene, geometries, materials);
    this.models.dispose(geometries, materials);
    this.scene.clear();
    this.disposableGeos.length = this.disposableMats.length = this.updates.length = 0;
    this.stationPickMeshes.length = this.cutaways.length = this.activePours.length = 0;
    this.mountedPlayers.clear();
    this.thrownMeshes.clear();
    this.throwPool.clear();
    this.spillMeshes.clear();
    this.fireLights.clear();
    this.stationAnchors.clear();
    this.handTargets.clear();
    this.inlets.clear();
    this.remotePanels.clear();
    this.resetRobotArm = undefined;
    // StageRenderer immediately reuses this canvas and its WebGL2 context.
    // Context loss is asynchronous and would invalidate the incoming room.
    this.renderer.resetState();
    // Three's state reset leaves the previous 2D texture upload flags set.
    // WebGL2 rejects these flags when the next renderer creates 3D textures.
    const gl = this.renderer.getContext();
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.renderer.dispose();
  }
}
