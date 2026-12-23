import { describe, expect, it } from "vite-plus/test";
import { ROOM_IMAGES } from "../../src/content/assets.ts";
import { LEVEL_CHEM_1_2 as level } from "../../src/content/levels/chem-1-2.ts";
import { floorToStage } from "../../src/engine/navigation.ts";
import { findNearestStation } from "../../src/engine/simulation.ts";

describe("1-2 safety lab artwork", () => {
  it("loads its own illustrated room and keeps each station interactive at its visual anchor", () => {
    expect(level.theme).toMatchObject({ kind: "illustrated", roomArtKey: level.id });
    expect(ROOM_IMAGES[level.id]).toBeTruthy();
    expect(ROOM_IMAGES[level.id]).not.toEqual(ROOM_IMAGES["chem-1-1"]);
    for (const station of level.stations) {
      const [x, y, width, height] = station.hitbox;
      const [ax, ay] = station.anchor;
      expect(Math.abs(ax - x)).toBeLessThan(width / 2);
      expect(ay).toBeGreaterThanOrEqual(y);
      expect(ay).toBeLessThanOrEqual(y + height);
      for (const [dx, dy] of station.docks) {
        expect(findNearestStation({ x: dx, y: dy }, level)).toBe(station.id);
      }
    }
  });

  it("aligns the two solid islands with their painted footprints", () => {
    // Left/right edges and cabinet base in the 1600 × 1000 stage, measured from the room art.
    for (const [id, left, right, bottom] of [
      ["left-island", 512, 692, 565],
      ["right-island", 905, 1087, 565],
    ] as const) {
      const rect = level.obstacles.find((o) => o.id === id)!;
      const start = floorToStage({ x: rect.minX, y: rect.maxY });
      const end = floorToStage({ x: rect.maxX, y: rect.maxY });
      expect(Math.abs(start.x - left)).toBeLessThan(8);
      expect(Math.abs(end.x - right)).toBeLessThan(8);
      expect(Math.abs(end.y - bottom)).toBeLessThan(8);
    }
  });
});
