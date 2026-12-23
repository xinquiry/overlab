import { RUNWAY, runwayHeading, runwayPoint } from "./runway.ts";
import { clamp, distance } from "./navigation.ts";
import type { OverworldNode, PlayerInputFrame, Vec2 } from "./types.ts";

export interface FlightState extends Vec2 {
  heading: number;
  altitude: number;
  bank: number;
  pitch: number;
  speed: number;
  boost: number;
  cruising: boolean;
  target: OverworldNode | null;
  airfield: OverworldNode | null;
  phase: "airborne" | "align" | "descent" | "rollout" | "parked" | "departure";
  along: number;
  approachHeight: number;
}

export function createFlight(node: OverworldNode, parked = false): FlightState {
  const ship: FlightState = {
    ...runwayPoint(node, RUNWAY.approach),
    heading: runwayHeading(node) + (50 * Math.PI) / 180,
    phase: "airborne",
    along: 0,
    approachHeight: 105,
    airfield: null,
    altitude: 105,
    speed: 0,
    bank: 0,
    pitch: 0,
    boost: 0,
    cruising: false,
    target: null,
  };
  if (parked) parkFlight(ship, node);
  return ship;
}

export function nearbyIsland(
  pos: Vec2,
  islands: readonly OverworldNode[],
): OverworldNode | undefined {
  let closest: OverworldNode | undefined;
  let best = 270;
  for (const island of islands) {
    const d = distance(pos, island);
    if (d < best) {
      closest = island;
      best = d;
    }
  }
  return closest;
}

export function takeOff(ship: FlightState) {
  if (ship.phase !== "parked") return;
  ship.phase = "departure";
  ship.cruising = true;
}

export function navigateTo(ship: FlightState, node: OverworldNode): void {
  if (ship.phase === "parked") {
    if (ship.airfield === node) return;
    takeOff(ship);
  } else if (ship.phase !== "airborne") return;
  ship.boost = 0;
  ship.target = node;
  ship.cruising = true;
}

export function holdFlight(ship: FlightState): void {
  if (ship.phase === "airborne") {
    ship.target = null;
    ship.speed = ship.boost = 0;
  }
  ship.cruising = false;
}

function angleDelta(to: number, from: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

const ground = RUNWAY.elevation + RUNWAY.gearHeight;
function parkFlight(ship: FlightState, field: OverworldNode) {
  Object.assign(ship, runwayPoint(field, RUNWAY.parking));
  ship.phase = "parked";
  ship.airfield = field;
  ship.heading = runwayHeading(field);
  ship.along = RUNWAY.parking;
  ship.altitude = ground;
  ship.speed = ship.pitch = ship.bank = 0;
  ship.cruising = false;
  ship.target = null;
}

function followRunway(ship: FlightState, dt: number) {
  const field = ship.airfield!;
  const heading = runwayHeading(field);
  if (ship.phase === "align") {
    const delta = angleDelta(heading, ship.heading);
    ship.heading += clamp(delta, -2.4 * dt, 2.4 * dt);
    ship.bank *= Math.exp(-6 * dt);
    ship.pitch *= Math.exp(-6 * dt);
    if (Math.abs(delta) < 0.04) {
      ship.heading = heading;
      ship.bank = 0;
      ship.phase = "descent";
    }
    return;
  }
  if (ship.phase === "descent") {
    ship.speed = Math.min(68, 37 + (RUNWAY.touchdown - ship.along) * 0.27, ship.speed + dt * 83);
    ship.along = Math.min(RUNWAY.touchdown, ship.along + ship.speed * dt);
    const remaining = (RUNWAY.touchdown - ship.along) / (RUNWAY.touchdown - RUNWAY.approach);
    // Flatten the glide path over the threshold, then brake on the centreline.
    ship.altitude = ground + (ship.approachHeight - ground) * remaining ** 1.55;
    ship.pitch = 0.045 * Math.exp(-18 * remaining) - 0.14 * Math.sin(Math.PI * remaining);
    if (ship.along >= RUNWAY.touchdown) ship.phase = "rollout";
  } else if (ship.phase === "rollout") {
    const decel = ship.speed ** 2 / (2 * (RUNWAY.parking - ship.along));
    const speed = Math.max(0, ship.speed - decel * dt);
    ship.along = Math.min(RUNWAY.parking, ship.along + (ship.speed + speed) * 0.5 * dt);
    ship.pitch *= Math.exp(-8 * dt);
    ship.speed = speed;
    if (!speed || ship.along >= RUNWAY.parking) {
      parkFlight(ship, field);
      return;
    }
  } else if (ship.phase === "departure") {
    ship.speed = Math.min(70, ship.speed + dt * 27);
    ship.along += ship.speed * dt;
    const climb = clamp((ship.along - 48) / (RUNWAY.departure - 48), 0, 1);
    ship.altitude = ground + (95 - ground) * climb * climb * (3 - 2 * climb);
    ship.pitch = 0.27 * Math.sin(Math.PI * climb);
    if (climb >= 1) {
      ship.phase = "airborne";
      ship.airfield = null;
    }
  }
  Object.assign(ship, runwayPoint(field, ship.along));
}

export const RING_ALTITUDE = 105;
export const RING_RADIUS = 22;

type FlightPoint = Vec2 & { altitude: number };

export function crossesRing(from: FlightPoint, to: FlightPoint, ring: Vec2): boolean {
  const dx = to.x - from.x,
    dy = to.y - from.y,
    dz = to.altitude - from.altitude;
  const x = ring.x - from.x,
    y = ring.y - from.y,
    z = RING_ALTITUDE - from.altitude;
  const t = clamp((x * dx + y * dy + z * dz) / (dx * dx + dy * dy + dz * dz || 1), 0, 1);
  return Math.hypot(x - t * dx, y - t * dy, z - t * dz) < RING_RADIUS;
}

export function stepFlight(
  ship: FlightState,
  input: Pick<PlayerInputFrame, "moveX" | "moveY" | "dashPressed">,
  dt: number,
  lift = 0,
): void {
  const manual = input.moveX || input.moveY || lift || input.dashPressed;
  if (ship.phase === "parked" && input.moveY < 0) takeOff(ship);
  if (ship.phase !== "airborne") {
    if (ship.phase === "parked") return;
    if (ship.cruising) followRunway(ship, dt);
    return;
  }
  if (manual) {
    ship.target = null;
    ship.cruising = true;
  }
  ship.boost = input.dashPressed ? 1.35 : Math.max(0, ship.boost - dt);
  const blend = 1 - Math.exp(-dt * 4);
  let turn = input.moveX;
  let throttle = ship.cruising ? (ship.boost > 0 ? 108 : 48 - input.moveY * 31) : 0;
  const target = ship.target;
  if (target) {
    const entry = runwayPoint(target, RUNWAY.approach);
    const d = distance(ship, entry);
    const desired = Math.atan2(entry.x - ship.x, ship.y - entry.y);
    const delta = angleDelta(desired, ship.heading);
    turn = clamp(delta * 2.4, -1.6, 1.6);
    throttle = Math.min(118, d * 1.65 + 8) * Math.max(0, Math.cos(delta));
    ship.speed = Math.min(ship.speed, throttle);
    lift = clamp((90 - ship.altitude) / 25, -1, 1);
    if (d < 4) {
      ship.airfield = target;
      ship.phase = "align";
      ship.along = RUNWAY.approach;
      ship.speed = 0;
      ship.approachHeight = ship.altitude;
      Object.assign(ship, entry);
      return;
    }
  } else if (ship.cruising && Math.hypot(ship.x, ship.y) > 870) {
    const inward = Math.atan2(-ship.x, ship.y) - ship.heading;
    if (Math.cos(inward) < 0.4) turn = Math.sin(inward) >= 0 ? 1.45 : -1.45;
  }
  ship.speed += (throttle - ship.speed) * blend;
  ship.bank += (turn * 0.49 - ship.bank) * blend;
  ship.heading += turn * dt * 1.28;
  const altitude = clamp(ship.altitude + lift * dt * 32, 76, 292);
  ship.pitch +=
    (clamp((altitude - ship.altitude) / Math.max(dt, 0.001) / 100, -0.27, 0.27) - ship.pitch) *
    blend;
  ship.altitude = altitude;
  ship.x += Math.sin(ship.heading) * ship.speed * dt;
  ship.y -= Math.cos(ship.heading) * ship.speed * dt;
}
