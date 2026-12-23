import { workshop } from "./workshop.ts";

export const PHYS_2_2 = workshop({
  id: "phys-2-2",
  code: "2-2",
  title: "磁轨传输带",
  disciplineId: "physics",
  requiredStars: 4,
  goals: [300, 650, 990],
  subtitle: "左端放入基板，右端八秒内取件，再接线组装",
  accent: "#3778b1",
  products: ["module", "circuit"],
  obstacles: [{ id: "conveyor", minX: -2.88, maxX: 2.88, minY: -0.85, maxY: 0.68 }],
  fixtures: [
    ["northwest", "source", "board", "基板"],
    ["northeast", "source", "wire", "铜线"],
    ["railStart", "processor", "rail", "磁轨入口"],
    ["railEnd", "receiver", "receiver", "出料口", "#239b7b"],
    ["east", "processor", "assembler", "装配机", "#d78c3a"],
    ["southwest", "bin", "bin", "回收"],
    ["south", "deliver", "deliver", "提交"],
    ["southeast", "tray", "tray", "暂存"],
  ],
});
