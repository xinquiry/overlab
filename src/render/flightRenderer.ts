import { portrait } from "./researcher.ts";
import { ShadowMesh } from "three/addons/objects/ShadowMesh.js";
import * as T from "three";
import { ENERGY_RINGS, OVERWORLD_NODES } from "../content/overworld.ts";
import { RING_ALTITUDE, RING_RADIUS, type FlightState } from "../engine/flight.ts";
import { RUNWAY } from "../engine/runway.ts";
import type { Vec2 } from "../engine/types.ts";
import { buildCoast } from "./archipelago.ts";
import { buildSea } from "./sea.ts";
import { buildAircraft } from "./aircraft.ts";

export class FlightRenderer {
  private readonly renderer: T.WebGLRenderer;
  private readonly scene = new T.Scene();
  private readonly camera = new T.PerspectiveCamera(52, 1, 0.15, 5300);
  readonly coast = buildCoast(this.scene);
  private readonly sea = buildSea(this.scene, this.coast);
  private readonly shadow = new T.Group();
  private readonly lightDirection = new T.Vector4(630, 780, -490, 0);
  // ShadowMesh uses the plane constant as height along the normal.
  private readonly runwayPlane = new T.Plane(new T.Vector3(0, 1, 0), RUNWAY.elevation + 0.015);
  private readonly plane = buildAircraft(this.sea.skyMap);
  private readonly gates: T.Mesh[] = [];
  private readonly at = new T.Vector3();
  private readonly eye = new T.Vector3();
  private readonly point = new T.Vector3();
  private orbit = 0;
  private elevation = 0;
  private cameraOffset = 0.37;
  private width = 0;
  private height = 0;
  private elapsed = 0;

  private portraits = new Map<string, HTMLCanvasElement>();
  characterPortrait(id: string) {
    if (!this.portraits.has(id)) {
      this.portraits.set(id, portrait(this.renderer, id));
      this.renderer.render(this.scene, this.camera);
    }
    return this.portraits.get(id)!;
  }
  constructor(
    private readonly canvas: HTMLCanvasElement,
    context: WebGL2RenderingContext,
  ) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      context,
      antialias: true,
      alpha: false,
      stencil: true,
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.scene.fog = new T.FogExp2(0xcfdfe9, 0.000693);
    this.scene.add(new T.HemisphereLight(0xd7e9ff, 0xa6a7a2, 1.62));
    const sun = new T.DirectionalLight(0xffe3b9, 2.53);
    sun.position.set(this.lightDirection.x, this.lightDirection.y, this.lightDirection.z);
    // Unit vertical component preserves view-space fog depth after projection.
    this.lightDirection.divideScalar(this.lightDirection.y);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {
      left: -680,
      right: 680,
      top: 680,
      bottom: -680,
      near: 10,
      far: 2150,
    });
    sun.shadow.normalBias = 0.28;
    sun.shadow.bias = -0.00025;
    sun.shadow.camera.updateProjectionMatrix();
    this.scene.add(sun);
    this.scene.add(this.plane.body, this.shadow);
    // Project the actual airframe onto the runway. The stencil avoids overlapping shadows.
    this.plane.body.traverse((part) => {
      if (part instanceof T.Mesh && !part.material.transparent) {
        this.shadow.add(new ShadowMesh(part));
      }
    });
    for (const ring of ENERGY_RINGS) {
      const gate = new T.Mesh(
        new T.TorusGeometry(RING_RADIUS, 0.52, 8, 64),
        new T.MeshBasicMaterial({ color: 0xffc16b }),
      );
      gate.position.set(ring.x, RING_ALTITUDE, ring.y);
      this.scene.add(gate);
      this.gates.push(gate);
    }
    let drag: { x: number; y: number } | undefined;
    canvas.onpointerdown = (e) => {
      drag = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = (e) => {
      if (!drag) return;
      this.orbit -= (e.clientX - drag.x) * 0.007;
      this.elevation = T.MathUtils.clamp(
        this.elevation + (e.clientY - drag.y) * 0.004,
        -0.23,
        0.58,
      );
      drag = { x: e.clientX, y: e.clientY };
    };
    canvas.onlostpointercapture = () => {
      drag = undefined;
    };
  }

  resetView(): void {
    this.orbit = this.elevation = 0;
  }

  private project(pos: Vec2, altitude: number) {
    const v = this.point.set(pos.x, altitude, pos.y).project(this.camera);
    if (v.z >= 1 || v.z < 0 || Math.abs(v.x) > 0.82 || v.y > 0.55 || v.y < -0.47) return null;
    return { x: (v.x + 1) * 50, y: (1 - v.y) * 50 };
  }

  render(
    ship: FlightState,
    collected: ReadonlySet<number>,
    dt: number,
    buttons: Map<string, HTMLButtonElement>,
  ) {
    this.elapsed += dt;
    const width = this.canvas.clientWidth,
      height = this.canvas.clientHeight;
    if (width !== this.width || height !== this.height) {
      this.width = width;
      this.height = height;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1920 / width, 1280 / height));
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
    const time = this.elapsed;
    const { body, animate } = this.plane;
    const clearance = Math.max(0, ship.altitude - RUNWAY.elevation - RUNWAY.gearHeight);
    const air = Math.min(1, clearance / 18);
    const parked = ship.phase === "parked";
    const onRoute = ship.phase !== "airborne";
    body.position.set(ship.x, ship.altitude + air * 0.12 * Math.sin(time * 1.7), ship.y);
    body.rotation.set(
      ship.pitch,
      -ship.heading,
      -ship.bank + air * 0.025 * Math.sin(time * 0.94),
      "YXZ",
    );
    animate(
      time,
      dt,
      ship.bank,
      ship.pitch,
      ship.phase === "descent" || ship.phase === "rollout",
      parked,
    );
    this.shadow.visible = onRoute && clearance < 19 && Math.abs(ship.along) < 100;
    if (this.shadow.visible) {
      body.updateMatrixWorld();
      for (const part of this.shadow.children) {
        const shadow = part as ShadowMesh;
        shadow.update(this.runwayPlane, this.lightDirection);
        shadow.material.opacity = 0.42 * (1 - air);
      }
    }
    this.cameraOffset = T.MathUtils.damp(
      this.cameraOffset,
      parked ? -0.72 : onRoute ? 0 : ship.cruising ? 0.045 + ship.bank * 0.23 : 0.37,
      2.5,
      dt,
    );
    const yaw = ship.heading - this.cameraOffset + this.orbit;
    const distance = Math.max(20 + air * 2, 29 / this.camera.aspect) + (ship.boost > 0 ? 1 : 0);
    const heightAngle = 0.37 - air * 0.017 + this.elevation;
    this.eye.set(
      -Math.sin(yaw) * distance,
      Math.tan(heightAngle) * distance,
      Math.cos(yaw) * distance,
    );
    this.camera.position.copy(this.eye).add(body.position);
    this.at.copy(body.position);
    this.at.y += distance * (0.09 + air * 0.05);
    this.camera.lookAt(this.at);
    this.camera.updateMatrixWorld();
    this.sea.sky.position.copy(this.camera.position);
    this.sea.time.value = time;
    this.gates.forEach((gate, i) => {
      gate.visible = !onRoute && ship.cruising && !collected.has(i);
      gate.rotation.y = Math.atan2(ship.x - gate.position.x, ship.y - gate.position.z);
    });
    this.renderer.render(this.scene, this.camera);
    const visible: { x: number; y: number }[] = [];
    for (const node of OVERWORLD_NODES) {
      const btn = buttons.get(node.id)!;
      const p = this.project(node, 51);
      btn.hidden =
        onRoute || !p || visible.some((o) => Math.abs(o.x - p.x) < 16 && Math.abs(o.y - p.y) < 11);
      if (!btn.hidden && p) {
        visible.push(p);
        btn.style.left = p.x + "%";
        btn.style.top = p.y + "%";
      }
    }
  }
}
