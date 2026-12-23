import type { LevelDefinition, OverworldNode } from "../engine/types.ts";
import { LEVEL_CHEM_1_1 } from "./levels/chem-1-1.ts";
import { LEVEL_CHEM_1_2 } from "./levels/chem-1-2.ts";

function mission(
  level: LevelDefinition,
  location: Pick<OverworldNode, "site" | "station" | "runwayHeading" | "x" | "y" | "subtitle">,
): OverworldNode {
  return {
    ...location,
    id: "node-" + level.id,
    kind: "level",
    label: level.title,
    levelId: level.id,
    requiredStars: level.requiredStars,
  };
}

// Horizontal coordinates in metres, increasing east and south respectively.
export const OVERWORLD_NODES: OverworldNode[] = [
  mission(LEVEL_CHEM_1_1, {
    runwayHeading: 310,
    station: "dome",
    site: "白礁分析站",
    subtitle: "过滤浑水，完成显色与蒸发结晶",
    x: -198,
    y: -164,
  }),
  mission(LEVEL_CHEM_1_2, {
    runwayHeading: 340,
    station: "industrial",
    site: "北湾安全中心",
    subtitle: "监控加热设备，防止干烧并扑灭火灾",
    x: 79,
    y: -455,
  }),
  {
    id: "node-phys-wing",
    runwayHeading: 100,
    station: "antenna",
    site: "东岬观测站",
    kind: "locked-wing",
    label: "物理电路岛",
    subtitle: "过载跳闸与磁轨传输",
    x: 420,
    y: 110,
    disciplineId: "physics",
  },
  {
    id: "node-bio-wing",
    runwayHeading: 220,
    station: "greenhouse",
    site: "南屿生态站",
    kind: "locked-wing",
    label: "生物培养岛",
    subtitle: "温室与样本保鲜",
    x: -307,
    y: 319,
    disciplineId: "biology",
  },
];

export const ENERGY_RINGS = [
  { x: 12, y: -259 },
  { x: 309, y: -93 },
  { x: -102, y: 210 },
];

// Uninhabited islands: east, south, radius and peak height in metres.
export const OUTER_ISLANDS = [
  [-520, -72, 128, 43],
  [260, -208, 73, 27],
  [78, 341, 124, 35],
  [-513, -516, 161, 46],
  [540, -366, 167, 39],
  [-604, 241, 135, 47],
  [312, 543, 142, 44],
  [-116, -664, 88, 27],
  [-35, 106, 46, 14],
] as const;
