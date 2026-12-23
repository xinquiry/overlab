import { describe, expect, it } from "vite-plus/test";
import { ENERGY_RINGS, OVERWORLD_NODES } from "../../src/content/overworld.ts";
import {
  createFlight,
  crossesRing,
  holdFlight,
  navigateTo,
  nearbyIsland,
  RING_ALTITUDE,
  stepFlight,
} from "../../src/engine/flight.ts";

const idle = { moveX: 0, moveY: 0, dashPressed: false };

describe("archipelago flight", () => {
  it("starts at the saved island and waits for input", () => {
    for (const origin of OVERWORLD_NODES) {
      const ship = createFlight(origin);
      const start = { ...ship };
      stepFlight(ship, idle, 0.15);
      expect(ship).toEqual(start);
      expect(nearbyIsland(ship, OVERWORLD_NODES)).toBe(origin);
    }
  });

  it.each([1 / 30, 0.15])("reaches each destination from each island at dt=%f", (dt) => {
    for (const start of OVERWORLD_NODES) {
      for (const destination of OVERWORLD_NODES) {
        const ship = createFlight(start);
        navigateTo(ship, destination);
        for (let frame = 0; ship.target && frame < 20 / dt; frame++) stepFlight(ship, idle, dt);
        expect(ship.target).toBeNull();
        expect(ship.speed).toBe(0);
        expect(nearbyIsland(ship, OVERWORLD_NODES)).toBe(destination);
      }
    }
  });

  it("lets manual controls interrupt autopilot, boost and hold position", () => {
    const ship = createFlight(OVERWORLD_NODES[0]!);
    navigateTo(ship, OVERWORLD_NODES[1]!);
    stepFlight(ship, { ...idle, moveX: -1, dashPressed: true }, 0.1);
    expect(ship.target).toBeNull();
    expect(ship.heading).toBeLessThan(0);
    expect(ship.bank).toBeLessThan(0);
    for (let i = 0; i < 9; i++) stepFlight(ship, idle, 0.1);
    expect(ship.speed).toBeGreaterThan(90);
    for (let i = 0; i < 20; i++) stepFlight(ship, idle, 0.1);
    expect(ship.boost).toBe(0);
    holdFlight(ship);
    const { x, y } = ship;
    stepFlight(ship, idle, 0.1);
    expect(ship).toMatchObject({ x, y, speed: 0, cruising: false });
  });

  it("limits altitude and turns back toward the islands at the boundary", () => {
    const ship = createFlight(OVERWORLD_NODES[0]!);
    for (let i = 0; i < 100; i++) stepFlight(ship, idle, 0.1, 1);
    expect(ship.altitude).toBe(292);
    for (let i = 0; i < 100; i++) stepFlight(ship, idle, 0.1, -1);
    expect(ship.altitude).toBe(76);
    for (let i = 0; i < 100; i++) stepFlight(ship, idle, 0.1);
    expect(Math.hypot(ship.x, ship.y)).toBeLessThan(800);
  });

  it("detects a three-dimensional pass between frames, excluding flyovers", () => {
    for (const ring of ENERGY_RINGS) {
      const from = { x: ring.x - 70, y: ring.y, altitude: RING_ALTITUDE };
      const to = { ...from, x: ring.x + 70 };
      expect(crossesRing(from, to, ring)).toBe(true);
      expect(crossesRing(from, from, ring)).toBe(false);
      expect(crossesRing({ ...from, altitude: 150 }, { ...to, altitude: 150 }, ring)).toBe(false);
    }
  });
});
