import * as T from "three";
import { syncDroppedItemPosition } from "../engine/simulation.ts";
import type { DroppedItemState, LevelDefinition, SimEvent, WorldState } from "../engine/types.ts";
import type { LabPhysicsWorld, BodyTransform } from "../physics/labPhysics.ts";
import { group, LabModels, sampleRack } from "./labModels.ts";
import { isBlocked, isPointInRoomUnion } from "../engine/navigation.ts";
import { counterHeight, benchAt } from "./labRoom.ts";
import type { BayRenderContext } from "./bays/types.ts";

const playerIds = ["p1", "p2"] as const;

type DropEvent = Extract<SimEvent, { type: "itemDropped" }>;

function syncPivot(node: T.Group, tf: BodyTransform) {
  node.position.set(tf.x, tf.centerY, tf.z);
  node.quaternion.set(tf.qx, tf.qy, tf.qz, tf.qw);
}

// A rigid body's pivot is its centre of mass. Static GLBs and sample racks
// use the bottom as their origin, so keep the offset inside the pivot.
export class PhysicalProps {
  private readonly stool: T.Group;
  private readonly hitBounds = new T.Box3();
  private readonly hitPoint = new T.Vector3();
  private readonly drops = new Map<number, T.Group>();
  private readonly templates = new Map<string, { node: T.Group; height: number; radius: number }>();
  private readonly stock: Map<string, T.Group>;
  private readonly angles = new T.Euler(0, 0, 0, "YXZ");
  constructor(
    private readonly physics: LabPhysicsWorld,
    private readonly scene: T.Scene,
    private readonly level: LevelDefinition,
    m: LabModels,
    items: string[],
    load: BayRenderContext["loadGlbInto"],
  ) {
    this.stock = sampleRack(m, scene, items);
    // Put the casters on the aisle side of the cabinets, within walking bounds.
    this.stool = group(scene, level.bounds.maxX - 0.43, 0, level.bounds.maxY - 0.42);
    if (level.lab?.rooms?.length) {
      const { rooms, portals } = level.lab;
      // The bounding-box corner may be an exterior recess. Search inward
      // from each room's service aisle for an unobstructed caster footprint.
      findSlot: for (const r of rooms)
        for (let z = r.maxZ - 0.55; z > r.minZ; z -= 0.4)
          for (let x = r.maxX - 0.55; x > r.minX; x -= 0.4) {
            if (portals?.some((p) => Math.hypot(p.x - x, p.z - z) < p.width / 2 + 0.92)) continue;
            if (Object.values(level.spawns).some((p) => Math.hypot(p.x - x, p.y - z) < 0.95))
              continue;
            if (!isPointInRoomUnion(rooms, portals, x, z, 0.36) || isBlocked(x, z, level.obstacles))
              continue;
            if (
              [-0.35, 0.35].some((dx) => [-0.35, 0.35].some((dz) => benchAt(level, x + dx, z + dz)))
            )
              continue;
            if (
              level.stations.some((s) => s.docks.some(([a, b]) => Math.hypot(x - a, z - b) < 0.82))
            )
              continue;
            this.stool.position.set(x, 0, z);
            break findSlot;
          }
    }
    load(this.stool, "stool.glb", 0.61, -0.36, undefined, 0, false);
  }
  prepare() {
    const { x, y, z } = this.stool.position;
    this.physics.spawnPropBody("stool", { kind: "stool", x, y, z, height: 0.61, radius: 0.26 });
    for (const child of this.stool.children) child.position.y -= 0.61 / 2;
    // Make one reusable base per item. Clones share the uploaded finishes
    // and geometry, with no network requests or dynamic allocations of GPU buffers.
    for (const [name, sample] of this.stock) {
      const bounds = new T.Box3().setFromObject(sample);
      const size = bounds.getSize(new T.Vector3());
      const center = bounds.getCenter(new T.Vector3());
      const tank = name === "extinguisher";
      const scale = tank ? 0.5 / size.y : Math.min(0.22 / size.y, 0.22 / Math.max(size.x, size.z));
      const node = new T.Group();
      node.scale.setScalar(scale);
      const offset = group(node, -center.x, -center.y, -center.z);
      // The protruding discharge horn is light. Pivot about the cylinder.
      if (tank) offset.position.x = offset.position.z = 0;
      for (const child of sample.children) offset.add(child.clone());
      this.templates.set(name, {
        node,
        height: size.y * scale,
        radius: tank ? 0.088 : Math.max(size.x, size.z) * scale * 0.5,
      });
    }
    this.syncProps();
  }
  pickDropped(ray: T.Ray, outPoint: T.Vector3) {
    let nearest: { id: number; distanceSq: number } | null = null;
    for (const [id, node] of this.drops) {
      if (!ray.intersectBox(this.hitBounds.setFromObject(node), this.hitPoint)) continue;
      const distanceSq = this.hitPoint.distanceToSquared(ray.origin);
      if (!nearest || distanceSq < nearest.distanceSq) {
        nearest = { id, distanceSq };
        outPoint.copy(this.hitPoint);
      }
    }
    return nearest;
  }
  spawn(item: DropEvent | DroppedItemState) {
    const base = this.templates.get(item.item);
    if (!base) return;
    this.remove(item.id);
    const node = base.node.clone();
    this.scene.add(node);
    this.drops.set(item.id, node);
    this.physics.spawnDroppedBody(item.id, {
      x: item.x,
      // Legacy quick drops and failed transfers carry a clearance above the
      // surface for a gravity landing. Sleeping bodies need the surface itself.
      y:
        !("thrown" in item) && (item.z === 0.12 || item.z === 0.99)
          ? item.onBench
            ? counterHeight
            : 0
          : item.z,
      z: item.y,
      isExtinguisher: item.isExtinguisher,
      height: base.height,
      radius: base.radius,
      ...("thrown" in item
        ? { vx: item.vx, vy: item.vz, vz: item.vy, thrown: item.thrown }
        : { yaw: item.yaw }),
    });
    const tf = this.physics.getDroppedTransform(item.id);
    if (tf) syncPivot(node, tf);
  }
  remove(id: number) {
    this.drops.get(id)?.removeFromParent();
    this.drops.delete(id);
    this.physics.removeDroppedBody(id);
  }
  private syncProps() {
    const tf = this.physics.getPropTransform("stool");
    if (tf) syncPivot(this.stool, tf);
  }
  update(world: WorldState, dt: number) {
    for (const id of this.drops.keys()) {
      let live = false;
      for (const drop of world.droppedItems)
        if (drop.id === id) {
          live = true;
          break;
        }
      if (!live) this.remove(id);
    }
    for (const item of world.droppedItems) if (!this.drops.has(item.id)) this.spawn(item);
    for (const id of playerIds) {
      const p =
        world.players[0]?.id === id
          ? world.players[0]
          : world.players[1]?.id === id
            ? world.players[1]
            : undefined;
      this.physics.updatePlayerCollider(
        id,
        p?.x ?? 0,
        p?.y ?? 0,
        p?.vx ?? 0,
        p?.vy ?? 0,
        !!p,
        p?.z ?? 0,
      );
    }
    if (world.mode === "running" && dt > 0) this.physics.step(dt);
    this.physics.drainImpacts();
    this.syncProps();
    for (const [id, node] of this.drops) {
      const tf = this.physics.getDroppedTransform(id);
      if (!tf) continue;
      syncPivot(node, tf);
      const yaw = this.angles.setFromQuaternion(node.quaternion).y;
      syncDroppedItemPosition(world, this.level, id, tf.x, tf.z, tf.y, yaw);
    }
  }
  reset() {
    for (const node of this.drops.values()) node.removeFromParent();
    this.drops.clear();
    this.syncProps();
  }
}
