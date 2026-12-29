import * as T from "three";
import { group, type LabModels } from "../labModels.ts";

import type { BayRenderContext } from "./types.ts";
import type { StationState, WorldState } from "../../engine/types.ts";

export function display(
  m: LabModels,
  root: T.Group,
  w: number,
  h: number,
  resolution: number,
  light: number,
) {
  const canvas = document.createElement("canvas");
  canvas.width = resolution;
  canvas.height = Math.round((resolution * h) / w);
  const brush = canvas.getContext("2d")!;
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const material = light
    ? new T.MeshBasicMaterial({ map, color: new T.Color(light, light, light) })
    : new T.MeshPhysicalMaterial({ map, roughness: 0.38, clearcoat: 0.34, metalness: 0.14 });
  const panel = m.surface(root, material, new T.PlaneGeometry(w, h));
  panel.castShadow = false;
  return { map, brush, canvas, panel };
}

export function digital(m: LabModels, root: T.Group, w: number, h: number) {
  m.box(root, m.steel, 0, 0, -0.026, w + 0.033, h + 0.033, 0.052, 0.008);
  m.box(root, "#0c1720", 0, 0, 0.002, w + 0.016, h + 0.016, 0.009, 0.003);
  const { map, brush: c, canvas, panel } = display(m, root, w, h, 512, 1.55);
  panel.position.z = 0.008;
  let previous = "",
    lastColor = "";
  return (text: string, alarm: boolean | "amber" = false) => {
    const ink = alarm === "amber" ? "#ffb326" : alarm ? "#ff4620" : "#76f6ed";
    if (previous === text && lastColor === ink) return;
    lastColor = ink;
    previous = text;
    c.fillStyle = "#020a10";
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = ink;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "bold " + Math.round(canvas.height * 0.64) + "px Menlo, monospace";
    c.fillText(text, 256, canvas.height * 0.55, 490);
    map.needsUpdate = true;
  };
}

export function manifold(m: LabModels, b: T.Group, w: number, d: number) {
  for (const z of [-1, 1]) {
    const run = group(b, 0, 0.071, z * (d * 0.5 - 0.068));
    for (const y of [-0.025, 0.025])
      m.tube(run, m.steel, 0, y, 0, 0.014, w - 0.18).rotation.z = Math.PI / 2;
    for (let i = 0.28; i < w - 0.22; i += 1.16) {
      m.box(run, "#39434a", i - w * 0.5, 0, 0, 0.05, 0.095, 0.046);
      m.tube(run, "#1f9184", i - w * 0.5 + 0.056, 0.025, 0, 0.02, 0.068).rotation.z = Math.PI / 2;
    }
  }
}

type SetDisplay = ReturnType<typeof digital>;

// A small folded bracket bolts to the spill tray, facing the primary dock.
// Only changing digits need a texture upload. The time check also handles replay.
export function instrumentScreen(
  ctx: BayRenderContext,
  base: T.Group,
  id: string,
  yaw: number,
  read: (st: StationState, preview: boolean, t: number) => string,
  lateral = 0,
) {
  const m = ctx.models,
    mount = group(base);
  mount.rotation.y = yaw;
  const depth = yaw === 0 ? 0.558 : 0.535;
  const bracket = group(mount, lateral, 0.097, depth);
  bracket.rotation.x = -0.54;
  m.box(mount, m.steel, lateral, 0.048, depth - 0.048, 0.33, 0.054, 0.082, 0.006);
  const set = digital(m, bracket, 0.414, 0.082);
  let last = -1;
  ctx.registerUpdate((w, _dt, t) => {
    const st = w.stations[id];
    if (!st || (t >= last && t - last < 0.2)) return;
    last = t;
    if (st.onFire || st.charred) set(st.onFire ? "OVERHEAT" : "OFFLINE", true);
    else if (w.powerOverload) set("BUS FAULT", true);
    else set(read(st, w.mode === "ready", t), st.left > 0 && st.heat > 0.9 ? "amber" : false);
  });
}

export function wallStation(
  run: T.Group,
  m: LabModels,
  side: number,
  title: string,
  accent: string,
  telemetry: (set: SetDisplay, w: WorldState, t: number) => void,
  draw: (c: CanvasRenderingContext2D) => void,
) {
  const mount = group(run, -side * 3.31, 2.39, 0.045);
  if (side > 0) {
    const set = digital(m, group(mount, 0, 0.188, 0.035), 1.76, 0.326);
    m.box(mount, m.steel, 0, -0.245, 0, 2.58, 0.39, 0.052, 0.016);
    const { brush: c, panel, canvas } = display(m, mount, 2.52, 0.34, 1536, 0);
    panel.position.set(0, -0.245, 0.028);
    const brushed = c.createLinearGradient(0, 0, 0, canvas.height);
    brushed.addColorStop(0, "#b0bdc6");
    brushed.addColorStop(0.45, "#e5eaeb");
    brushed.addColorStop(1, "#9caeb7");
    c.fillStyle = brushed;
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = accent;
    c.fillRect(18, 20, 21, canvas.height - 40);
    c.fillStyle = "#102532";
    c.font = "bold 72px Helvetica";
    c.textBaseline = "middle";
    c.fillText(title, 74, canvas.height * 0.52, 1414);
    let last = -1;
    return (world: WorldState, t: number) => {
      if (t >= last && t - last < 0.2) return;
      last = t;
      telemetry(set, world, t);
    };
  }
  // Laminated glass edge, frit backing and four stand-off fixings.
  const edge = m.finish("laminated edge", {
    color: "#58989c",
    roughness: 0.13,
    metalness: 0.28,
    clearcoat: 1,
    envMapIntensity: 1.65,
  });
  m.box(mount, edge, 0, 0, 0, 2.5, 1.27, 0.056, 0.019);
  const { brush: c, panel } = display(m, mount, 2.46, 1.23, 1536, 0);
  panel.position.z = 0.03;
  c.fillStyle = "#deefef";
  c.fillRect(0, 0, 1536, 768);
  c.fillStyle = accent;
  c.fillRect(68, 124, 1400, 6);
  c.font = "bold 52px Helvetica";
  draw(c);
  for (const x of [-1.18, 1.18])
    for (const y of [-0.56, 0.56])
      m.tube(mount, m.steel, x, y, 0.017, 0.025, 0.11).rotation.x = Math.PI / 2;
}
