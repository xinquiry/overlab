import { describe, expect, it } from "vite-plus/test";
import { OVERWORLD_NODES } from "../../src/content/overworld.ts";
import { LEVELS } from "../../src/content/levels/index.ts";
import { createFlight, holdFlight, navigateTo, stepFlight } from "../../src/engine/flight.ts";
import { RUNWAY, runwayHeading, runwayNumber, runwayPoint } from "../../src/engine/runway.ts";

const idle = { moveX: 0, moveY: 0, dashPressed: false };

describe("research airfields", () => {
  it("registers a unique mission for each level with room to approach and depart", () => {
    const ids = OVERWORLD_NODES.filter((n) => n.kind === "level").map((n) => n.levelId);
    expect(ids).toHaveLength(LEVELS.length);
    expect(new Set(ids)).toEqual(new Set(LEVELS.map((l) => l.id)));
    expect(new Set(OVERWORLD_NODES.map((n) => n.id)).size).toBe(OVERWORLD_NODES.length);
    for (const node of OVERWORLD_NODES) {
      expect(node.runwayHeading).toBeGreaterThanOrEqual(0);
      expect(node.runwayHeading).toBeLessThan(360);
      expect(Math.abs(Number(runwayNumber(node)) - Number(runwayNumber(node, true)))).toBe(18);
      for (const along of [RUNWAY.approach, RUNWAY.departure]) {
        const p = runwayPoint(node, along);
        expect(Math.hypot(p.x, p.y)).toBeLessThan(870);
      }
      for (const other of OVERWORLD_NODES)
        if (node !== other)
          expect(Math.hypot(node.x - other.x, node.y - other.y)).toBeGreaterThan(280);
    }
  });

  it.each([1 / 60, 0.15])("takes off and lands on each connecting route at dt=%f", (dt) => {
    for (const origin of OVERWORLD_NODES)
      for (const destination of OVERWORLD_NODES) {
        if (origin === destination) continue;
        const ship = createFlight(origin, true);
        navigateTo(ship, destination);
        const phases = new Set<string>();
        let drift = 0;
        for (let i = 0; i < 30 / dt && ship.phase !== "parked"; i++) {
          phases.add(ship.phase);
          stepFlight(ship, idle, dt);
          if (ship.airfield) {
            const point = runwayPoint(ship.airfield, ship.along);
            drift = Math.max(drift, Math.hypot(ship.x - point.x, ship.y - point.y));
          }
        }
        expect([...phases]).toEqual(["departure", "airborne", "align", "descent", "rollout"]);
        expect(drift).toBeLessThan(0.001);
        expect(ship).toMatchObject({
          phase: "parked",
          airfield: destination,
          heading: runwayHeading(destination),
          speed: 0,
          altitude: RUNWAY.elevation + RUNWAY.gearHeight,
          ...runwayPoint(destination, 0),
        });
      }
  });

  it("can pause on approach, brake, and depart into free flight", () => {
    const origin = OVERWORLD_NODES[0]!;
    const ship = createFlight(origin);
    navigateTo(ship, origin);
    for (let i = 0; i < 19; i++) stepFlight(ship, idle, 0.1);
    expect(ship.phase).toBe("descent");
    holdFlight(ship);
    const paused = { ...ship };
    navigateTo(ship, OVERWORLD_NODES[1]!);
    stepFlight(ship, idle, 0.1);
    expect(ship).toEqual(paused);
    ship.cruising = true;
    for (let i = 0; i < 110; i++) {
      const speed = ship.speed;
      const braking = ship.phase === "rollout";
      stepFlight(ship, idle, 0.1);
      if (braking) expect(ship.speed).toBeLessThan(speed);
    }
    expect(ship.phase).toBe("parked");
    stepFlight(ship, { ...idle, moveY: -1 }, 0.1);
    expect(ship.phase).toBe("departure");
    for (let i = 0; i < 50; i++) stepFlight(ship, idle, 0.1);
    expect(ship).toMatchObject({ phase: "airborne", target: null, airfield: null, cruising: true });
  });
});
