import * as T from "three";
import { group, type LabModels } from "../labModels.ts";
import { ceilingAt } from "../labRoom.ts";
import { instrumentScreen, wallStation } from "./details.ts";
import type { BayRenderContext } from "./types.ts";
import type { StationState } from "../../engine/types.ts";

function temperature(st: StationState, preview: boolean, t: number) {
  const ramp = preview
    ? T.MathUtils.smoothstep(t % 9, 0, 3)
    : st.ready
      ? 1
      : st.left > 0
        ? 1 - st.left / st.duration
        : 0;
  return Math.round(22 + 1178 * T.MathUtils.smoothstep(ramp, 0, 0.88));
}

export function thermalStation(ctx: BayRenderContext, base: T.Group, id: string, yaw: number) {
  const inset = id === "plasma" ? 0.07 : id === "furnace" ? 0.04 : 0;
  const mount = group(base, -Math.sin(yaw) * inset, 0, -Math.cos(yaw) * inset);
  instrumentScreen(
    ctx,
    mount,
    id,
    yaw,
    (st, preview, t) => {
      switch (id) {
        case "furnace":
          return temperature(st, preview, t) + "°C · " + (st.left > 0 ? "RAMP" : "KILN");
        case "glovebox":
          return "Ar 99.99% · O₂ <0.1ppm";
        case "plasma":
          return "13.56MHz · RF" + (st.left > 0 ? " ON" : "");
        default:
          return "-196°C · LN₂" + (st.left > 0 ? " ↓" : "");
      }
    },
    id === "furnace" ? -0.29 : 0,
  );
  if (id !== "plasma" && id !== "furnace") return;
  const m = ctx.models,
    top = ceilingAt(ctx.level, base.position.x, base.position.z);
  const hood = group(ctx.ceiling, base.position.x, -ctx.ceiling.position.y, base.position.z);
  hood.rotation.y = yaw;
  const steel = m.steel,
    louvers = m.finish("hood vent", { color: "#303942", metalness: 0.6, roughness: 0.32 });
  m.box(hood, steel, 0, 2.61, 0, 1.42, 0.15, 1.04, 0.031);
  m.box(hood, louvers, 0, 2.533, 0, 1.31, 0.022, 0.94, 0.008);
  for (let i = -6; i <= 6; i++)
    m.box(hood, steel, i * 0.094, 2.51, 0, 0.057, 0.039, 0.85).rotation.z = 0.36;
  for (const z of [-0.47, 0.47]) m.box(hood, m.light("#ffd5ac"), 0, 2.53, z, 1.28, 0.013, 0.024);
  m.box(hood, steel, 0, 2.733, 0, 1.11, 0.12, 0.81, 0.022);
  m.tube(hood, steel, 0, 2.886, 0, 0.391, 0.21, 0.214);
  m.tube(hood, steel, 0, (2.98 + top) / 2, 0, 0.213, top - 2.98);
  for (const y of [2.99, 3.04, top - 0.24, top - 0.17]) m.tube(hood, steel, 0, y, 0, 0.236, 0.038);
  for (const x of [-0.59, 0.59])
    for (const z of [-0.38, 0.38]) m.tube(hood, steel, x, (top + 2.68) / 2, z, 0.012, top - 2.68);
  m.box(hood, louvers, 0, top - 0.052, 0, 0.79, 0.104, 0.76, 0.024);
  m.bake(hood);
}

export function cryoManifold(ctx: BayRenderContext) {
  const m = ctx.models,
    [x, z] = ctx.level.lab!.positions.ln2!;
  const rack = group(ctx.scene, x, 0, z - 0.54);
  const jacket = m.finish("aerogel jacket", {
    color: "#ccdae2",
    roughness: 0.45,
    metalness: 0.36,
    envMapIntensity: 1.42,
  });
  const blue = m.finish("nitrogen valve", { color: "#0576ad", roughness: 0.29, metalness: 0.51 });
  for (const y of [1.47, 1.72]) {
    m.tube(rack, jacket, 1.24, y, 0, 0.073, 2.98).rotation.z = Math.PI / 2;
    for (let i = 0; i < 7; i++)
      m.tube(rack, m.steel, i * 0.48 - 0.19, y, 0, 0.086, 0.074).rotation.z = Math.PI / 2;
    m.tube(rack, blue, 0.12, y, 0.092, 0.023, 0.16).rotation.x = Math.PI / 2;
    m.ring(rack, blue, 0.12, y, 0.181, 0.084, 0.013).rotation.x = Math.PI / 2;
    for (let i = 0; i < 3; i++)
      m.box(rack, blue, 0.12, y, 0.181, 0.153, 0.014, 0.013).rotation.z = (i * Math.PI) / 3;
  }
  for (const dx of [-0.22, 2.68]) {
    m.tube(rack, m.steel, dx, 1.37, 0, 0.071, 0.8);
    m.tube(rack, m.steel, dx, 1, 0, 0.128, 0.06);
  }
  // Run the return below the wall display, behind the glovebox.
  const pipeY = 1.98;
  m.tube(rack, m.steel, 2.68, (1.72 + pipeY) / 2, 0, 0.086, pipeY - 1.72);
  m.tube(rack, jacket, 2.68, pipeY, 1.89, 0.084, 3.93).rotation.x = Math.PI / 2;
  for (let i = 0; i < 6; i++)
    m.tube(rack, m.steel, 2.68, pipeY, i * 0.76, 0.1, 0.073).rotation.x = Math.PI / 2;
  m.tube(rack, m.steel, 2.68, (0.97 + pipeY) / 2, 3.8, 0.073, pipeY - 0.97);
  m.bake(rack);
}

export function wallDetails(run: T.Group, m: LabModels, side: number) {
  return wallStation(
    run,
    m,
    side,
    "BAY 02 · THERMAL & CRYO MATERIALS",
    "#aa4a21",
    (set, w, t) => {
      const st = w.stations.furnace!;
      set(
        st.charred ? "KILN OFFLINE" : temperature(st, w.mode === "ready", t) + "°C / -196°C",
        st.onFire || st.charred,
      );
    },
    (c) => {
      c.fillText("02    /    PHASE MAP      ·      P / T", 68, 92);
      c.strokeStyle = "#254256";
      c.lineWidth = 7;
      c.beginPath();
      c.moveTo(164, 192);
      c.lineTo(164, 590);
      c.lineTo(1402, 590);
      c.stroke();
      c.strokeStyle = "#15768c";
      c.beginPath();
      c.moveTo(164, 572);
      c.quadraticCurveTo(448, 552, 573, 467);
      c.lineTo(687, 179);
      c.moveTo(573, 467);
      c.bezierCurveTo(780, 453, 1176, 385, 1233, 202);
      c.stroke();
      c.beginPath();
      c.arc(573, 467, 14, 0, 2 * Math.PI);
      c.fill();
      c.fillStyle = "#143547";
      c.font = "bold 42px Helvetica";
      c.fillText("SOLID", 288, 346);
      c.fillText("LIQUID", 811, 304);
      c.fillText("GAS", 1110, 508);
      c.fillText("P", 80, 224);
      c.fillText("T", 1390, 649);
      c.fillStyle = "#ae481d";
      c.fillText("⚠    THERMAL HAZARD     /     CRYOGENIC ZONE", 75, 708);
    },
  );
}
