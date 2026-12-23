import type { LevelDefinition } from "../../engine/types.ts";
import { workshop } from "./workshop.ts";

export const LEVEL_CHEM_1_3: LevelDefinition = {
  ...workshop({
    id: "chem-1-3",
    code: "1-3",
    title: "酸碱隔离室",
    disciplineId: "chemistry",
    requiredStars: 2,
    subtitle: "先水后酸，隔窗传递缓冲液，右侧制备发光结晶",
    goals: [300, 640, 1000],
    products: ["buffer", "glow"],
    accent: "#257e90",
    obstacles: [{ id: "partition", minX: -0.81, maxX: 0.81, minY: -2.7, maxY: 1.26 }],
    fixtures: [
      ["northwest", "source", "water", "纯水"],
      ["upperLeft", "source", "acid", "酸液"],
      ["south", "extinguisher", "extinguisher", "灭火器", "#b83428"],
      ["northeast", "source", "seed", "晶种"],
      ["west", "processor", "diluter", "稀释仪"],
      ["middle", "tray", "hatch", "传递窗"],
      ["east", "processor", "crystallizer", "结晶仪", "#9059c3"],
      ["southwest", "bin", "bin", "回收"],
      ["southeast", "deliver", "deliver", "提交"],
    ],
  }),
  hazardsEnabled: true,
  wrongInputTriggersHazard: true,
};
