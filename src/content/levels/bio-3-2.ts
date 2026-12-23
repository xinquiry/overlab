import { twinBenches, workshop } from "./workshop.ts";

export const BIO_3_2 = workshop({
  id: "bio-3-2",
  code: "3-2",
  title: "无菌洁净间",
  disciplineId: "biology",
  requiredStars: 7,
  goals: [360, 720, 1080],
  subtitle: "过门风淋 0.8 秒，拿彩露时冲刺会打翻",
  accent: "#26878b",
  products: ["bloom", "slide", "stain"],
  obstacles: [
    ...twinBenches,
    { id: "shower-north", minX: -0.4, maxX: 0.4, minY: -2.7, maxY: -0.72 },
    { id: "shower-south", minX: -0.4, maxX: 0.4, minY: 0.72, maxY: 2.7 },
  ],
  fixtures: [
    ["northwest", "source", "bud", "星芽"],
    ["upperLeft", "source", "drop", "彩露", "#cb548d"],
    ["northeast", "source", "leaf", "月叶"],
    ["west", "processor", "nursery", "恒温箱"],
    ["left", "processor", "scanner", "观察台"],
    ["right", "processor", "dye", "染色台", "#c94580"],
    ["east", "extinguisher", "extinguisher", "灭火器", "#b83428"],
    ["southwest", "bin", "bin", "回收"],
    ["southeast", "deliver", "deliver", "提交"],
  ],
});
