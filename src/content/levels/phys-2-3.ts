import { workshop } from "./workshop.ts";

export const PHYS_2_3 = {
  ...workshop({
    id: "phys-2-3",
    code: "2-3",
    title: "离心稳态舱",
    disciplineId: "physics",
    requiredStars: 5,
    goals: [350, 750, 1150],
    subtitle: "样品管和配平管各放一支，单管时空手启动会被震退",
    accent: "#356db2",
    products: ["fraction", "spectrum"],
    obstacles: [{ id: "rotor", minX: -0.88, maxX: 0.88, minY: -0.85, maxY: 0.68 }],
    fixtures: [
      ["northwest", "source", "sample", "样品管", "#d97935"],
      ["northeast", "source", "balance", "配平管", "#168ebd"],
      ["middle", "processor", "centrifuge", "离心机"],
      ["east", "processor", "spectrometer", "光谱仪", "#8056c5"],
      ["southwest", "bin", "bin", "回收"],
      ["south", "deliver", "deliver", "提交"],
      ["southeast", "tray", "tray", "暂存"],
    ],
  }),
  hazardsEnabled: true,
};
