import { workshop, twinBenches } from "./workshop.ts";
export const BIO_3_1 = workshop({
  id: "bio-3-1",
  code: "3-1",
  title: "恒温培养室",
  disciplineId: "biology",
  requiredStars: 5,
  goals: [340, 690, 1040],
  subtitle: "取花后十秒内交付，冰箱可暂停计时",
  accent: "#338366",
  products: ["bloom", "slide", "stain"],
  obstacles: twinBenches,
  fixtures: [
    ["northwest", "source", "bud", "星芽"],
    ["north", "source", "leaf", "月叶"],
    ["northeast", "source", "drop", "彩露"],
    ["west", "processor", "nursery", "恒温箱"],
    ["left", "tray", "fridge", "冰箱", "#379fce"],
    ["right", "processor", "scanner", "观察台"],
    ["east", "processor", "dye", "染色台", "#c94580"],
    ["southwest", "bin", "bin", "回收"],
    ["south", "deliver", "deliver", "提交"],
  ],
});
