import type { CharacterDefinition } from "../../engine/types.ts";

export const CHARACTERS: CharacterDefinition[] = [
  {
    id: "cat",
    name: "01 · 琥珀组",
    roleTitle: "合成工艺专员",
    bio: "配备琥珀色识别饰条的标准洁净室头盔，擅长精准控温与高速抛投。",
    accentColor: "#d98218",
  },
  {
    id: "calico",
    name: "02 · 翡翠组",
    roleTitle: "分离萃取专员",
    bio: "配备翡翠青识别饰条的洁净室防护服，控阀分液节奏稳定精准。",
    accentColor: "#199a84",
  },
  {
    id: "berry",
    name: "03 · 钴蓝组",
    roleTitle: "应急安全专员",
    bio: "配备深钴蓝识别饰条的洁净室防护服，反应迅速、灭火清场一线主力。",
    accentColor: "#3a7bd5",
  },
  {
    id: "plum",
    name: "04 · 紫晶组",
    roleTitle: "光化学专员",
    bio: "配备紫晶识别饰条的光化学洁净服，专精紫外催化与多釜并行操作。",
    accentColor: "#7b46c4",
  },
];

export function getCharacter(id: string): CharacterDefinition {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]!;
}
