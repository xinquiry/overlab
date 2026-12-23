import * as T from "three";
import { describe, it, expect } from "vite-plus/test";
import { LEVELS } from "../../src/content/levels/index.ts";
import { CHARACTERS } from "../../src/content/characters/index.ts";
import { CHEMISTRY_DISCIPLINE } from "../../src/content/disciplines/chemistry.ts";
import { floorToStage } from "../../src/engine/navigation.ts";
import { createWorld } from "../../src/engine/simulation.ts";
import { labCamera } from "../../src/render/labRenderer.ts";
import { counterHeight } from "../../src/render/labRoom.ts";
import { LabModels } from "../../src/render/labModels.ts";
import { researcher } from "../../src/render/researcher.ts";

const camera = labCamera();
function project(x: number, z: number, h = 0) {
  const pt = new T.Vector3(x, h, z).project(camera);
  return { x: (1 + pt.x) * 800, y: (1 - pt.y) * 500 };
}

for (const level of LEVELS) {
  if (!level.lab) continue;
  describe(level.code + " 3D laboratory", () => {
    it("projects every spawn and interaction dock onto the simulation floor", () => {
      const points = [
        ...Object.values(level.spawns),
        ...level.stations.flatMap((s) => s.docks.map(([x, y]) => ({ x, y }))),
      ];
      for (const pos of points) {
        const expected = floorToStage(pos);
        const actual = project(pos.x, pos.y);
        expect(actual.x).toBeCloseTo(expected.x, 5);
        expect(actual.y).toBeCloseTo(expected.y, 5);
      }
    });
    it("places each instrument within its clickable area", () => {
      const positions = level.lab!.positions;
      expect(Object.keys(positions).sort()).toEqual(level.stations.map((s) => s.id).sort());
      for (const spec of level.stations) {
        const [cx, top, w, h] = spec.hitbox;
        const [x, z] = positions[spec.id]!;
        const p = project(x, z, counterHeight + 0.24);
        expect(Math.abs(p.x - cx), spec.id).toBeLessThan(w / 2);
        expect(p.y, spec.id).toBeGreaterThan(top);
        expect(p.y, spec.id).toBeLessThan(top + h);
      }
    });
  });
}

it("animates the four saved researchers and carries samples without changing simulation state", () => {
  const models = new LabModels();
  const world = createWorld(LEVELS[0]!, CHEMISTRY_DISCIPLINE);
  for (const character of CHARACTERS) {
    const actor = researcher(models, new T.Scene(), character.id);
    const player = {
      ...world.players[0]!,
      characterId: character.id,
      hand: "purple",
      showHandAt: 0.3,
      face: 2,
    };
    actor.update(player, 0, 0);
    const bounds = new T.Box3().setFromObject(actor.root, true);
    expect(bounds.min.y).toBeCloseTo(0, 1);
    expect(bounds.max.y).toBeGreaterThan(1.8);
    expect(actor.root.rotation.y).toBeCloseTo(Math.PI / 2);
    const running = { ...player, face: 4, walk: 1.5, dash: 0.1 };
    const original = structuredClone(running);
    actor.update(running, 0.5, 0.1);
    expect(actor.root.rotation.y).toBeGreaterThan(Math.PI / 2);
    const held = actor.root.worldToLocal(actor.load.getWorldPosition(new T.Vector3()));
    expect(held.x).toBeCloseTo(0, 1);
    expect(held.y).toBeGreaterThan(0.77);
    expect(held.y).toBeLessThan(1.55);
    expect(held.z).toBeGreaterThan(0.3);
    expect(held.z).toBeLessThan(0.8);
    expect(running).toEqual(original);
  }
  models.dispose();
});
