import * as T from "three";
import { group, type LabModels } from "../labModels.ts";
import { ceilingAt } from "../labRoom.ts";
import type { BayRenderContext } from "./types.ts";
import type { StationState, WorldState } from "../../engine/types.ts";

import { digital, display } from "./details.ts";
export function instrumentReadout(m: LabModels, base: T.Group, type: string, angle: number) {
  const panel = group(base);
  panel.rotation.y = angle;
  const depth = type === "extractor" ? 0.22 : type === "stirrer" ? 0.32 : 0.36;
  const lateral = type === "rotavap" ? -0.16 : 0;
  const bracket = group(panel, lateral, 0.105, depth);
  m.box(panel, m.steel, lateral, 0.064, depth - 0.045, 0.26, 0.06, 0.065, 0.006);
  bracket.rotation.x = -0.49;
  const set = digital(m, bracket, 0.335, 0.073);
  let next = 0;
  return (st: StationState, t: number, preview: boolean, amount: number) => {
    if (t > 0 && t < next) return;
    next = t + 0.25;
    const active = preview || st.left > 0;
    const heat = preview ? 0.71 : st.heat;
    const temp = (22 + heat * 53.5 + 0.12 * Math.sin(t * 2)).toFixed(1);
    if (st.onFire || st.charred) set(st.onFire ? "OVERHEAT" : "OFFLINE", true);
    else if (st.ready) set("COMPLETE");
    else if (type === "rotavap")
      set(
        temp +
          "°C  " +
          (active ? Math.round(preview ? 23 : ((5 + 16 * heat) * 30) / Math.PI) : 0) +
          " RPM",
      );
    else if (type === "photoreactor") set("365 nm   UV " + (active ? "ON" : "OFF"));
    else if (type === "stirrer")
      set((active ? Math.round(85 + 30 * amount) : 22) + "°C  " + (active ? "STIR" : "IDLE"));
    else set("VOL  " + Math.round(amount * 250) + " mL");
  };
}

export function exhaust(ctx: BayRenderContext, slot: T.Group) {
  const m = ctx.models,
    top = ceilingAt(ctx.level, slot.position.x, slot.position.z) - slot.position.y;
  const duct = group(slot, 0, 0, -0.08);
  const flex = m.finish("flex", { color: "#4d6372", roughness: 0.49, metalness: 0.5 });
  m.box(duct, m.steel, 0, 1.455, 0, 0.53, 0.085, 0.54, 0.02);
  m.tube(duct, flex, 0, 1.69, 0, 0.182, 0.46);
  for (let i = 0; i < 13; i++) m.ring(duct, m.steel, 0, 1.54 + i * 0.028, 0, 0.184, 0.011);
  m.tube(duct, m.steel, 0, (top + 1.87) / 2, 0, 0.185, top - 1.87);
  for (const y of [1.54, 1.9, top - 0.42, top - 0.09]) m.tube(duct, m.steel, 0, y, 0, 0.202, 0.045);
  m.box(duct, flex, 0, top - 0.043, 0, 0.53, 0.086, 0.53, 0.016);
  m.bake(duct);
}

export function wallDetails(run: T.Group, m: LabModels, side: number) {
  const at = group(run, -side * 3.27, 2.39, 0.045);
  if (side < 0) {
    m.box(at, m.steel, 0, 0, 0, 2.39, 1.22, 0.065, 0.025);
    const { brush: c, panel } = display(m, at, 2.32, 1.16, 1536, 0);
    panel.position.z = 0.034;
    c.fillStyle = "#e0f5f1";
    c.fillRect(0, 0, 1536, 768);
    c.fillStyle = "#0b645e";
    c.font = "bold 48px Helvetica";
    c.fillText("01   /   REACTION PATHWAY", 68, 95);
    c.fillRect(67, 130, 1395, 5);
    c.strokeStyle = c.fillStyle = "#163956";
    c.lineWidth = 8;
    const line = (x: number, y: number, X: number, Y: number) => {
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(X, Y);
      c.stroke();
    };
    const phenyl = (x: number) => {
      c.beginPath();
      for (let i = 0; i <= 6; i++)
        c.lineTo(x + 103 * Math.cos((i * Math.PI) / 3), 355 + 103 * Math.sin((i * Math.PI) / 3));
      c.stroke();
      c.beginPath();
      c.arc(x, 355, 56, 0, 2 * Math.PI);
      c.stroke();
      line(x + 103, 355, x + 176, 317);
      line(x + 176, 317, x + 236, 352);
      for (const dx of [-9, 9]) line(x + 176 + dx, 317, x + 176 + dx, 244);
      c.fillText("O", x + 157, 224);
    };
    c.font = "bold 54px Helvetica";
    phenyl(182);
    phenyl(975);
    c.fillText("OH", 423, 371);
    c.fillText("OEt", 1215, 371);
    line(584, 342, 799, 342);
    line(799, 342, 756, 312);
    line(799, 342, 756, 372);
    c.fillStyle = "#c94e25";
    c.fillText("EtOH", 617, 290);
    c.fillStyle = "#246566";
    c.font = "44px Menlo, monospace";
    c.fillText("C₇H₆O₂    +    C₂H₆O     →     C₉H₁₀O₂    +    H₂O", 79, 581);
    c.fillRect(70, 640, 1395, 3);
    c.fillText("PHASE SPLIT       /       CONCENTRATION", 79, 714);
    m.box(at, m.steel, 0, -0.636, 0.05, 2.38, 0.038, 0.116);
    for (let j = 0; j < 3; j++)
      m.tube(
        at,
        ["#107280", "#a03d28", "#132e45"][j]!,
        j * 0.2 - 0.18,
        -0.598,
        0.071,
        0.017,
        0.17,
      ).rotation.z = Math.PI / 2;
    return;
  }
  const clock = group(at, 0, 0.285, 0.045);
  const set = digital(m, clock, 0.93, 0.246);
  const plaque = group(at, 0, -0.14, 0);
  m.box(plaque, m.steel, 0, 0, 0, 2.1, 0.34, 0.054, 0.016);
  const { brush: c, panel } = display(m, plaque, 2.04, 0.29, 1024, 0);
  panel.position.z = 0.029;
  c.fillStyle = "#bbc7ce";
  c.fillRect(0, 0, 1024, 146);
  c.fillStyle = "#102c39";
  c.font = "bold 56px Helvetica";
  c.fillText("BAY 01 · ORGANIC SYNTHESIS", 70, 94);
  const sign = display(m, at, 0.82, 0.17, 512, 0);
  sign.panel.position.y = -0.48;
  sign.brush.fillStyle = "#f8b632";
  sign.brush.fillRect(0, 0, 512, 108);
  sign.brush.fillStyle = "#1d2631";
  sign.brush.font = "bold 42px Helvetica";
  sign.brush.fillText("⚠  EYE PROTECTION", 30, 69);
  let next = 0;
  return (_world: WorldState, t: number) => {
    if (t >= next || t === 0) {
      next = t + 0.5;
      set(new Date().toTimeString().slice(0, 8));
    }
  };
}
