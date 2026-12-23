import type { LevelDefinition, OverworldNode } from "../engine/types.ts";
import { LEVEL_CHEM_1_1 } from "./levels/chem-1-1.ts";
import { LEVEL_CHEM_1_2 } from "./levels/chem-1-2.ts";
import { LEVEL_CHEM_1_3 } from "./levels/chem-1-3.ts";
import { PHYS_2_1 } from "./levels/phys-2-1.ts";
import { PHYS_2_2 } from "./levels/phys-2-2.ts";
import { PHYS_2_3 } from "./levels/phys-2-3.ts";
import { BIO_3_1 } from "./levels/bio-3-1.ts";
import { BIO_3_2 } from "./levels/bio-3-2.ts";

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
  mission(LEVEL_CHEM_1_3, {
    runwayHeading: 120,
    station: "industrial",
    site: "西汐隔离站",
    subtitle: LEVEL_CHEM_1_3.subtitle,
    x: -532,
    y: 52,
  }),
  mission(PHYS_2_1, {
    runwayHeading: 100,
    station: "antenna",
    site: "东岬观测站",
    subtitle: PHYS_2_1.subtitle,
    x: 420,
    y: 110,
  }),
  mission(PHYS_2_2, {
    runwayHeading: 145,
    station: "antenna",
    site: "南湾磁轨站",
    subtitle: PHYS_2_2.subtitle,
    x: 232,
    y: 493,
  }),
  mission(PHYS_2_3, {
    runwayHeading: 55,
    station: "dome",
    site: "东礁离心站",
    subtitle: PHYS_2_3.subtitle,
    x: 468,
    y: -293,
  }),
  mission(BIO_3_1, {
    runwayHeading: 220,
    station: "greenhouse",
    site: "南屿生态站",
    subtitle: BIO_3_1.subtitle,
    x: -307,
    y: 319,
  }),
  mission(BIO_3_2, {
    runwayHeading: 244,
    station: "greenhouse",
    site: "霜湾净化站",
    subtitle: BIO_3_2.subtitle,
    x: -477,
    y: -392,
  }),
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
  [-368, -669, 94, 36],
  [679, -511, 102, 39],
  [-604, 241, 135, 47],
  [312, 543, 142, 44],
  [-116, -664, 88, 27],
  [-35, 106, 46, 14],
] as const;
