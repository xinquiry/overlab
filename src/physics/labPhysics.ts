import * as CANNON from "cannon-es";
import { computeRoomVoidObstacles, computeRoomsBounds } from "../engine/navigation.ts";
import type { LevelDefinition, PlayerId } from "../engine/types.ts";

export interface BodyTransform {
  /** Pivot for rendering. y is the lowest point used by pickup logic. */
  centerY: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  speed: number;
  sleeping: boolean;
}

export interface SpawnDroppedBodyOptions {
  /** World X (east-west) */
  x: number;
  /** World Y (vertical height, 0 = floor, ~0.97 = benchtop) */
  y: number;
  /** World Z (north-south, matches simulation floor.y) */
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  yaw?: number;
  isExtinguisher: boolean;
  thrown?: boolean;
  radius?: number;
  height?: number;
}

export interface SpawnPropBodyOptions {
  kind: "stool" | "bottle" | "rack";
  x: number;
  y: number;
  z: number;
  radius?: number;
  height?: number;
  mass?: number;
  yaw?: number;
}

export interface ImpactEvent {
  kind: "dropped" | "prop";
  id: number | string;
  speed: number;
  x: number;
  y: number;
  z: number;
}

const FIXED_DT = 1 / 60;
const COUNTER_HEIGHT = 0.97;

/**
 * Decoupled 3D rigid-body physics simulation built on `cannon-es`.
 * Uses Three.js world coordinates (+X east, +Y up, +Z south).
 * Safe to run headlessly in Vitest or attached to SciFiLabRenderer.
 */
export class LabPhysicsWorld {
  readonly world: CANNON.World;
  private readonly floorMat: CANNON.Material;
  private readonly benchMat: CANNON.Material;
  private readonly itemMat: CANNON.Material;
  private readonly metalMat: CANNON.Material;
  private readonly propMat: CANNON.Material;

  private readonly staticBodies: CANNON.Body[] = [];
  private readonly droppedBodies = new Map<
    number,
    { body: CANNON.Body; halfHeight: number; radius: number }
  >();
  private readonly propBodies = new Map<
    string,
    {
      body: CANNON.Body;
      halfHeight: number;
      restPos: CANNON.Vec3;
      restQuat: CANNON.Quaternion;
      kind: SpawnPropBodyOptions["kind"];
    }
  >();
  private readonly playerBodies = new Map<PlayerId, CANNON.Body>();
  private readonly pendingImpacts: ImpactEvent[] = [];
  private readonly envBounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    height: number;
  };
  private accumulator = 0;

  constructor(private readonly level: LevelDefinition) {
    const rooms = level.lab?.rooms;
    if (rooms && rooms.length > 0) {
      const b = computeRoomsBounds(rooms);
      const maxRoomHeight = rooms.reduce((acc, r) => Math.max(acc, r.height ?? 0), 0);
      this.envBounds = {
        minX: b.minX,
        maxX: b.maxX,
        minZ: b.minY,
        maxZ: b.maxY,
        height: Math.max(level.lab?.roomSize?.height ?? 4.1, maxRoomHeight),
      };
    } else {
      const halfW = (level.lab?.roomSize?.width ?? 15.2) / 2;
      const halfD = (level.lab?.roomSize?.depth ?? 10.6) / 2;
      this.envBounds = {
        minX: -halfW,
        maxX: halfW,
        minZ: -halfD,
        maxZ: halfD,
        height: level.lab?.roomSize?.height ?? 4.1,
      };
    }

    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -9.82, 0),
    });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = true;
    (this.world.solver as CANNON.GSSolver).iterations = 8;

    this.floorMat = new CANNON.Material("floor");
    this.benchMat = new CANNON.Material("bench");
    this.itemMat = new CANNON.Material("item");
    this.metalMat = new CANNON.Material("metal");
    this.propMat = new CANNON.Material("prop");

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.benchMat, this.itemMat, {
        friction: 0.12,
        restitution: 0.18,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.benchMat, this.metalMat, {
        friction: 0.15,
        restitution: 0.22,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.benchMat, this.propMat, {
        friction: 0.14,
        restitution: 0.18,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.floorMat, this.itemMat, {
        friction: 0.42,
        restitution: 0.24,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.floorMat, this.metalMat, {
        friction: 0.36,
        restitution: 0.28,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.floorMat, this.propMat, {
        friction: 0.32,
        restitution: 0.22,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.metalMat, this.propMat, {
        friction: 0.3,
        restitution: 0.35,
      }),
    );

    this.buildStaticArchitecture();
  }

  private buildStaticArchitecture(): void {
    // 1. Infinite ground plane at y = 0
    const floor = new CANNON.Body({
      type: CANNON.Body.STATIC,
      material: this.floorMat,
      shape: new CANNON.Plane(),
    });
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.addStatic(floor);

    // 2. Room perimeter walls (covering union of multi-room zones when defined, or roomSize fallback)
    const { minX, maxX, minZ, maxZ, height } = this.envBounds;
    const width = maxX - minX;
    const depth = maxZ - minZ;
    const centerX = (minX + maxX) / 2;
    const centerZ = (minZ + maxZ) / 2;
    const wallThick = 0.4;

    const wallSpecs: [number, number, number, number, number, number][] = [
      [centerX, height / 2, minZ - wallThick / 2, width, height, wallThick],
      [centerX, height / 2, maxZ + wallThick / 2, width, height, wallThick],
      [minX - wallThick / 2, height / 2, centerZ, wallThick, height, depth],
      [maxX + wallThick / 2, height / 2, centerZ, wallThick, height, depth],
    ];
    for (const [x, y, z, w, h, d] of wallSpecs) {
      const body = new CANNON.Body({
        type: CANNON.Body.STATIC,
        material: this.floorMat,
        position: new CANNON.Vec3(x, y, z),
        shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)),
      });
      this.addStatic(body);
    }

    // 2b. Exterior void colliders for non-rectangular (L-shaped / stepped) multi-room layouts
    const rooms = this.level.lab?.rooms;
    if (rooms && rooms.length > 0) {
      const voids = computeRoomVoidObstacles(rooms, this.level.lab?.portals, 0);
      for (const v of voids) {
        const vw = v.maxX - v.minX;
        const vd = v.maxY - v.minY;
        if (vw < 0.05 || vd < 0.05) continue;
        const body = new CANNON.Body({
          type: CANNON.Body.STATIC,
          material: this.floorMat,
          position: new CANNON.Vec3((v.minX + v.maxX) / 2, height / 2, (v.minY + v.maxY) / 2),
          shape: new CANNON.Box(new CANNON.Vec3(vw / 2, height / 2, vd / 2)),
        });
        this.addStatic(body);
      }
    }

    // 3. Architectural benches (top surface at y = COUNTER_HEIGHT)
    for (const bench of this.level.lab?.benches ?? []) {
      const body = new CANNON.Body({
        type: CANNON.Body.STATIC,
        material: this.benchMat,
        position: new CANNON.Vec3(bench.x, COUNTER_HEIGHT / 2, bench.z),
        shape: new CANNON.Box(new CANNON.Vec3(bench.w / 2, COUNTER_HEIGHT / 2, bench.d / 2)),
      });
      if (bench.angle) {
        body.quaternion.setFromEuler(0, bench.angle, 0);
      }
      this.addStatic(body);
    }

    // 4. Partitions (respecting extended kinds, custom height, and pass-through openings)
    for (const part of this.level.lab?.partitions ?? []) {
      const defaultHeight =
        part.kind === "low-wall"
          ? 1.35
          : part.kind === "shielded" || part.kind === "drywall" || part.kind === "cleanroom"
            ? height
            : 2.6;
      const partHeight = part.height ?? defaultHeight;
      if (part.passThroughZ !== undefined) {
        // Upper lintel above the pass-through opening (y = 1.9..partHeight)
        const lintelH = Math.max(0.25, partHeight - 1.9);
        const body = new CANNON.Body({
          type: CANNON.Body.STATIC,
          material: this.floorMat,
          position: new CANNON.Vec3(part.x, 1.9 + lintelH / 2, part.z),
          shape: new CANNON.Box(new CANNON.Vec3(part.w / 2, lintelH / 2, part.d / 2)),
        });
        this.addStatic(body);
      } else {
        const body = new CANNON.Body({
          type: CANNON.Body.STATIC,
          material: this.floorMat,
          position: new CANNON.Vec3(part.x, partHeight / 2, part.z),
          shape: new CANNON.Box(new CANNON.Vec3(part.w / 2, partHeight / 2, part.d / 2)),
        });
        this.addStatic(body);
      }
    }
  }

  private addStatic(body: CANNON.Body): void {
    this.world.addBody(body);
    this.staticBodies.push(body);
  }

  spawnDroppedBody(id: number, opts: SpawnDroppedBodyOptions): void {
    this.removeDroppedBody(id);

    const radius = opts.radius ?? (opts.isExtinguisher ? 0.088 : 0.068);
    const height = opts.height ?? (opts.isExtinguisher ? 0.5 : 0.22);
    const halfHeight = height / 2;
    const mass = opts.isExtinguisher ? 5.2 : 0.65;

    const body = new CANNON.Body({
      mass,
      material: opts.isExtinguisher ? this.metalMat : this.itemMat,
      position: new CANNON.Vec3(
        opts.x,
        opts.thrown
          ? Math.max(halfHeight + 0.01, opts.y + halfHeight)
          : Math.max(0, opts.y) + halfHeight + 0.002,
        opts.z,
      ),
      linearDamping: opts.thrown ? 0.08 : 0.22,
      angularDamping: 0.34,
      sleepSpeedLimit: 0.08,
      sleepTimeLimit: 0.6,
    });
    body.addShape(new CANNON.Cylinder(radius, radius * 1.04, height, 10));

    if (opts.yaw) {
      body.quaternion.setFromEuler(0, opts.yaw, 0);
    }
    if (opts.thrown) {
      body.velocity.set(opts.vx ?? 0, opts.vy ?? 0, opts.vz ?? 0);
      // Natural tumbling spin when heaved
      body.angularVelocity.set(
        (opts.vz ?? 0) * 1.15 + 1.8,
        (opts.vx ?? 0) * 0.45,
        -(opts.vx ?? 0) * 1.15,
      );
    } else {
      // Cannon clears both velocities on sleep. Collisions and impulses can wake it.
      body.sleep();
    }

    body.addEventListener("collide", (event: { contact: CANNON.ContactEquation }) => {
      const impactSpeed = Math.abs(event.contact.getImpactVelocityAlongNormal());
      if (impactSpeed >= 2.2) {
        this.pendingImpacts.push({
          kind: "dropped",
          id,
          speed: impactSpeed,
          x: body.position.x,
          y: body.position.y,
          z: body.position.z,
        });
      }
    });

    this.world.addBody(body);
    this.droppedBodies.set(id, { body, halfHeight, radius });
  }

  removeDroppedBody(id: number): void {
    const existing = this.droppedBodies.get(id);
    if (!existing) return;
    this.world.removeBody(existing.body);
    this.droppedBodies.delete(id);
  }

  spawnPropBody(propId: string, opts: SpawnPropBodyOptions): void {
    const existing = this.propBodies.get(propId);
    if (existing) {
      this.world.removeBody(existing.body);
      this.propBodies.delete(propId);
    }

    const radius =
      opts.radius ?? (opts.kind === "stool" ? 0.24 : opts.kind === "rack" ? 0.14 : 0.055);
    const height =
      opts.height ?? (opts.kind === "stool" ? 0.62 : opts.kind === "rack" ? 0.28 : 0.24);
    const halfHeight = height / 2;
    const mass = opts.mass ?? (opts.kind === "stool" ? 4.4 : opts.kind === "rack" ? 1.2 : 0.48);

    const restPos = new CANNON.Vec3(opts.x, opts.y + halfHeight + 0.005, opts.z);
    const restQuat = new CANNON.Quaternion();
    if (opts.yaw) restQuat.setFromEuler(0, opts.yaw, 0);

    const body = new CANNON.Body({
      mass,
      material: this.propMat,
      position: restPos.clone(),
      quaternion: restQuat.clone(),
      linearDamping: opts.kind === "stool" ? 0.35 : 0.24,
      angularDamping: opts.kind === "stool" ? 0.45 : 0.32,
      sleepSpeedLimit: 0.06,
      sleepTimeLimit: 0.45,
    });
    body.addShape(new CANNON.Cylinder(radius, radius * 1.05, height, 10));
    // Start sleeping so neatly arranged museum-grade props don't jitter before disturbed!
    body.sleep();

    body.addEventListener("collide", (event: { contact: CANNON.ContactEquation }) => {
      const impactSpeed = Math.abs(event.contact.getImpactVelocityAlongNormal());
      if (impactSpeed >= 2.0) {
        this.pendingImpacts.push({
          kind: "prop",
          id: propId,
          speed: impactSpeed,
          x: body.position.x,
          y: body.position.y,
          z: body.position.z,
        });
      }
    });

    this.world.addBody(body);
    this.propBodies.set(propId, { body, halfHeight, restPos, restQuat, kind: opts.kind });
  }

  updatePlayerCollider(
    playerId: PlayerId,
    x: number,
    z: number,
    vx: number,
    vz: number,
    active = true,
    elevation = 0,
  ): void {
    let body = this.playerBodies.get(playerId);
    if (!active) {
      if (body) {
        this.world.removeBody(body);
        this.playerBodies.delete(playerId);
      }
      return;
    }
    const centerY = elevation + 0.72;
    if (!body) {
      body = new CANNON.Body({
        type: CANNON.Body.KINEMATIC,
        material: this.propMat,
        position: new CANNON.Vec3(x, centerY, z),
        shape: new CANNON.Cylinder(0.32, 0.32, 1.44, 10),
      });
      this.world.addBody(body);
      this.playerBodies.set(playerId, body);
    }
    body.position.set(x, centerY, z);
    body.aabbNeedsUpdate = true;
    body.velocity.set(vx, 0, vz);

    // Only wake props within reach at the player's current elevation.
    const speed = Math.hypot(vx, vz);
    if (speed > 0.4) {
      for (const { body: pBody } of this.propBodies.values()) {
        if (
          Math.abs(pBody.position.y - centerY) < 1.1 &&
          Math.hypot(pBody.position.x - x, pBody.position.z - z) < 0.78
        ) {
          pBody.wakeUp();
        }
      }
      for (const { body: dBody, radius } of this.droppedBodies.values()) {
        if (
          Math.abs(dBody.position.y - centerY) < 1.1 &&
          Math.hypot(dBody.position.x - x, dBody.position.z - z) < 0.34 + radius
        ) {
          dBody.wakeUp();
        }
      }
    }
  }

  applyRadialImpulse(x: number, y: number, z: number, radius: number, strength: number): void {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      !(radius > 0) ||
      !Number.isFinite(radius) ||
      !Number.isFinite(strength)
    ) {
      return;
    }
    const center = new CANNON.Vec3(x, y, z);
    const impulse = new CANNON.Vec3();
    const torque = new CANNON.Vec3();

    const pushBody = (body: CANNON.Body) => {
      const dx = body.position.x - center.x;
      const dy = body.position.y - center.y;
      const dz = body.position.z - center.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > radius) return;
      body.wakeUp();
      const falloff = 1 - dist / radius;
      const scale = strength * falloff * falloff * Math.min(body.mass, 3.2);
      const nx = dist > 0.05 ? dx / dist : 0.7;
      const nz = dist > 0.05 ? dz / dist : 0.7;
      impulse.set(
        nx * scale,
        (0.55 + Math.max(0, dy / Math.max(0.5, dist))) * scale * 0.85,
        nz * scale,
      );
      body.applyImpulse(impulse);
      torque.set(nz * scale * 0.28, (nx - nz) * scale * 0.14, -nx * scale * 0.28);
      body.angularVelocity.vadd(torque, body.angularVelocity);
    };

    for (const entry of this.droppedBodies.values()) pushBody(entry.body);
    for (const entry of this.propBodies.values()) pushBody(entry.body);
  }

  applyDirectionalJet(
    originX: number,
    originY: number,
    originZ: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    range: number,
    force: number,
  ): void {
    if (
      !Number.isFinite(originX) ||
      !Number.isFinite(originY) ||
      !Number.isFinite(originZ) ||
      !Number.isFinite(dirX) ||
      !Number.isFinite(dirY) ||
      !Number.isFinite(dirZ) ||
      !(range > 0) ||
      !Number.isFinite(range) ||
      !Number.isFinite(force)
    ) {
      return;
    }
    const mag = Math.hypot(dirX, dirY, dirZ) || 1;
    const fx = dirX / mag;
    const fy = dirY / mag;
    const fz = dirZ / mag;
    const imp = new CANNON.Vec3();

    const blowBody = (body: CANNON.Body) => {
      const dx = body.position.x - originX;
      const dy = body.position.y - originY;
      const dz = body.position.z - originZ;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 0.08 || dist > range) return;
      const align = (dx * fx + dy * fy + dz * fz) / dist;
      if (align < 0.62) return;
      body.wakeUp();
      const scale = force * align * (1 - dist / range);
      imp.set(fx * scale, (fy + 0.18) * scale, fz * scale);
      body.applyImpulse(imp);
    };

    for (const entry of this.droppedBodies.values()) blowBody(entry.body);
    for (const entry of this.propBodies.values()) blowBody(entry.body);
  }

  step(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const clampedDt = Math.min(dt, 0.1);
    this.accumulator = Math.min(this.accumulator + clampedDt, FIXED_DT * 3);
    let steps = 0;
    const minX = this.envBounds.minX + 0.14;
    const maxX = this.envBounds.maxX - 0.14;
    const minZ = this.envBounds.minZ + 0.14;
    const maxZ = this.envBounds.maxZ - 0.14;
    while (this.accumulator >= FIXED_DT && steps < 3) {
      this.world.step(FIXED_DT);
      // Guard against tunnelling through the room walls beyond the benches.
      for (const { body, halfHeight } of this.droppedBodies.values()) {
        const p = body.position;
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
          p.set(0, Math.max(halfHeight + 0.05, 0.25), 0);
          body.velocity.setZero();
          body.angularVelocity.setZero();
          body.aabbNeedsUpdate = true;
          continue;
        }
        if (body.sleepState === CANNON.Body.SLEEPING) continue;
        body.updateAABB();
        const x = Math.max(minX, Math.min(maxX, p.x));
        const y = body.aabb.lowerBound.y < 0 ? p.y - body.aabb.lowerBound.y : p.y;
        const z = Math.max(minZ, Math.min(maxZ, p.z));
        if (x !== p.x) body.velocity.x *= -0.28;
        if (y !== p.y && body.velocity.y < 0) body.velocity.y *= -0.2;
        if (z !== p.z) body.velocity.z *= -0.28;
        if (x !== p.x || y !== p.y || z !== p.z) {
          p.set(x, y, z);
          body.aabbNeedsUpdate = true;
        }
      }
      for (const entry of this.propBodies.values()) {
        const p = entry.body.position;
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
          entry.body.position.copy(entry.restPos);
          entry.body.quaternion.copy(entry.restQuat);
          entry.body.velocity.setZero();
          entry.body.angularVelocity.setZero();
          entry.body.aabbNeedsUpdate = true;
        } else if (p.y < entry.halfHeight) {
          p.y = entry.halfHeight;
          if (entry.body.velocity.y < 0) entry.body.velocity.y *= -0.2;
          entry.body.aabbNeedsUpdate = true;
        }
      }
      this.accumulator -= FIXED_DT;
      steps++;
    }
  }

  drainImpacts(): ImpactEvent[] {
    if (this.pendingImpacts.length === 0) return [];
    return this.pendingImpacts.splice(0);
  }

  getDroppedTransform(id: number): BodyTransform | null {
    const entry = this.droppedBodies.get(id);
    if (!entry) return null;
    return this.transform(entry.body);
  }

  getPropTransform(propId: string): BodyTransform | null {
    const entry = this.propBodies.get(propId);
    return entry ? this.transform(entry.body) : null;
  }

  private transform(b: CANNON.Body): BodyTransform {
    if (b.aabbNeedsUpdate) b.updateAABB();
    return {
      x: b.position.x,
      y: Math.max(0, b.aabb.lowerBound.y),
      z: b.position.z,
      centerY: b.position.y,
      qx: b.quaternion.x,
      qy: b.quaternion.y,
      qz: b.quaternion.z,
      qw: b.quaternion.w,
      speed: b.velocity.length(),
      sleeping: b.sleepState === CANNON.Body.SLEEPING,
    };
  }

  getDroppedIds(): number[] {
    return Array.from(this.droppedBodies.keys());
  }

  getPropIds(): string[] {
    return Array.from(this.propBodies.keys());
  }

  reset(): void {
    for (const body of this.playerBodies.values()) this.world.removeBody(body);
    this.playerBodies.clear();
    for (const id of Array.from(this.droppedBodies.keys())) {
      this.removeDroppedBody(id);
    }
    for (const entry of this.propBodies.values()) {
      entry.body.position.copy(entry.restPos);
      entry.body.quaternion.copy(entry.restQuat);
      entry.body.velocity.setZero();
      entry.body.angularVelocity.setZero();
      entry.body.force.setZero();
      entry.body.torque.setZero();
      entry.body.aabbNeedsUpdate = true;
      entry.body.sleep();
    }
    this.pendingImpacts.length = 0;
    this.accumulator = 0;
  }

  dispose(): void {
    for (const id of Array.from(this.droppedBodies.keys())) {
      this.removeDroppedBody(id);
    }
    for (const entry of this.propBodies.values()) {
      this.world.removeBody(entry.body);
    }
    this.propBodies.clear();
    for (const body of this.playerBodies.values()) {
      this.world.removeBody(body);
    }
    this.playerBodies.clear();
    for (const body of this.staticBodies) {
      this.world.removeBody(body);
    }
    this.staticBodies.length = 0;
    this.pendingImpacts.length = 0;
  }
}
