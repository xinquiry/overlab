import type { CharacterDefinition } from "../../engine/types.ts";

export const CHARACTERS: CharacterDefinition[] = [
  {
    id: "cat",
    name: "橘博士",
    roleTitle: "首席化学实习生",
    bio: "行动稳健、喜欢在午后阳光里过滤泥盐水。",
    accentColor: "#ff9d3b",
    cssFilter: "saturate(1.12) drop-shadow(1px 3px 2px #59362142)",
  },
  {
    id: "calico",
    name: "薄荷助教",
    roleTitle: "高能搅拌专家",
    bio: "手速奇快，总是在喊“快帮我递柠檬！”",
    accentColor: "#2bc4a8",
    cssFilter: "hue-rotate(148deg) saturate(1.06) drop-shadow(1px 3px 2px #1c4c4742)",
  },
  {
    id: "berry",
    name: "蓝莓安全员",
    roleTitle: "灭火器狂热爱好者",
    bio: "哪里冒黑烟就往哪里冲，口头禅是“先别慌，让我喷一下”。",
    accentColor: "#5c8cff",
    cssFilter: "hue-rotate(205deg) saturate(1.1) drop-shadow(1px 3px 2px #24376442)",
  },
  {
    id: "plum",
    name: "紫苏研究员",
    roleTitle: "酸碱显色大师",
    bio: "对紫甘蓝汁变粉红有执念，实验袍永远带着神秘光泽。",
    accentColor: "#c46bff",
    cssFilter: "hue-rotate(282deg) saturate(1.12) drop-shadow(1px 3px 2px #44235742)",
  },
];

export function getCharacter(id: string): CharacterDefinition {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]!;
}
