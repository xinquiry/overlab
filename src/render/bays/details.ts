import { counterHeight, labSink } from "../labRoom.ts";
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
    else
      set(
        read(st, w.mode === "ready", t),
        st.needsBalance || (st.left > 0 && st.heat > 0.9) ? "amber" : false,
      );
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

// Instrument-local data displays. Sample the trace once, then reveal it at
// acquisition speed. Only an active scan uploads new pixels.
export function liveTrace(
  m: LabModels,
  root: T.Group,
  type: string,
  width: number,
  height: number,
) {
  const { brush: c, canvas, panel, map } = display(m, root, width, height, 512, 1.52);
  panel.position.z = 0.007;
  const h = canvas.height,
    baseline = h - 34;
  const ir = type === "ftir",
    pcr = type === "qpcr",
    nmr = type === "nmr",
    gc = type === "gc_gantry";
  const axis = ir
    ? "4000      cm⁻¹      400"
    : nmr
      ? "10      δ ppm      0"
      : pcr
        ? "0      CYCLES      40"
        : "0       min       10";
  const title = ir
    ? "FTIR · %T"
    : nmr
      ? "¹H NMR"
      : pcr
        ? "qPCR · RFU"
        : gc
          ? "GC · FID"
          : "HPLC · UV";
  const peaks: [number, number, number][] = ir
    ? [
        [0.15, 0.054, 0.46],
        [0.3, 0.013, 0.28],
        [0.63, 0.019, 0.9],
        [0.74, 0.018, 0.36],
        [0.82, 0.013, 0.7],
        [0.87, 0.01, 0.49],
      ]
    : nmr
      ? [
          [0.25, 0.005, 0.41],
          [0.27, 0.005, 0.48],
          [0.57, 0.004, 0.38],
          [0.59, 0.004, 0.82],
          [0.61, 0.004, 0.38],
          [0.83, 0.005, 0.88],
          [0.85, 0.005, 0.87],
        ]
      : gc
        ? [
            [0.12, 0.01, 0.4],
            [0.23, 0.009, 0.6],
            [0.52, 0.012, 0.93],
            [0.57, 0.011, 0.25],
            [0.8, 0.016, 0.5],
          ]
        : [
            [0.22, 0.022, 0.36],
            [0.42, 0.023, 0.84],
            [0.7, 0.025, 0.51],
            [0.82, 0.03, 0.24],
          ];
  const traces = (
    pcr ? ["#59efb5", "#68cdff", "#ffaa68"] : [ir ? "#5bdffc" : nmr ? "#ffbb53" : "#71ffd2"]
  ).map((ink, i) => {
    const path = new Path2D();
    for (let j = 0; j <= 464; j++) {
      const x = j / 464;
      let y = 0.012 * Math.sin(122 * x);
      if (pcr) y += (0.91 - 0.16 * i) / (1 + Math.exp(-29 * (x - 0.42 - 0.13 * i)));
      else
        for (const [center, spread, amp] of peaks) {
          const u = (x - center) / spread;
          y += amp * (nmr ? 1 / (1 + u * u) : Math.exp(-u * u));
        }
      path.lineTo(24 + j, baseline - 6 - (baseline - 57) * (ir ? 1 - y : y));
    }
    return { ink, path };
  });
  let last = -1;
  return (st: StationState, preview: boolean, t: number) => {
    const fault = st.charred || st.onFire;
    const progress = fault
      ? -1
      : st.ready
        ? 1
        : st.left > 0
          ? 1 - st.left / Math.max(st.duration, 0.001)
          : preview
            ? 0.35 + (t % 6) * 0.105
            : 0;
    const frame = fault ? -2 : st.ready ? 81 : Math.floor(progress * 80);
    if (frame === last) return;
    last = frame;
    c.fillStyle = "#051626";
    c.fillRect(0, 0, 512, h);
    c.fillStyle = "#20384c";
    for (let j = 0; j <= 8; j++) c.fillRect(24 + j * 58, 44, 2, baseline - 44);
    for (let j = 0; j <= 4; j++) c.fillRect(24, 44 + (j * (baseline - 44)) / 4, 464, 2);
    c.fillStyle = "#e1f7ff";
    c.font = "bold 26px Menlo, monospace";
    c.textAlign = "left";
    c.fillText(title, 19, 31);
    c.textAlign = "right";
    c.fillStyle = fault ? "#ff6643" : st.ready ? "#45ff92" : "#87d3ff";
    c.fillText(
      fault ? "OFFLINE" : st.ready ? "● VALIDATED" : progress > 0 ? "ACQUIRING" : "STANDBY",
      493,
      31,
    );
    c.textAlign = "center";
    c.font = "21px Menlo, monospace";
    c.fillStyle = "#a9cce5";
    c.fillText(axis, 256, h - 8);
    if (progress > 0) {
      c.save();
      const span = 464 * progress;
      c.beginPath();
      c.rect(24, 40, span, h - 68);
      c.clip();
      c.lineWidth = 4;
      for (const { ink, path } of traces) {
        c.strokeStyle = ink;
        c.stroke(path);
      }
      if (!st.ready) {
        c.fillStyle = "#f7feff";
        c.fillRect(21 + span, 44, 3, baseline - 44);
      }
      c.restore();
    }
    map.needsUpdate = true;
  };
}

// The legacy prop sets were surveyed for one particular U-shaped worktop.
// In suites, choose vacant cabinet bays and reserve space for the complete
// workstation (including drawer travel), not just the instrument's origin.
export function suiteProps(ctx: BayRenderContext) {
  const lab = ctx.level.lab;
  if (!lab?.rooms?.length) return false;
  const occupied = Object.entries(lab.positions).map(([id, [x, z]]) => ({
    x,
    z,
    r: id === "deliver" ? 2 : 1.05,
  }));
  const sink = labSink(ctx.level);
  if (sink) occupied.push({ x: sink.x, z: sink.z, r: 0.55 });
  for (const p of lab.portals ?? []) occupied.push({ x: p.x, z: p.z, r: p.width / 2 + 0.48 });
  let count = 0;
  for (const bench of lab.benches ?? []) {
    if (bench.bays < 4 || bench.d < 0.95) continue;
    const yaw = bench.angle ?? 0;
    for (let slot = 0; slot < bench.bays; slot++) {
      const offset = ((slot + 0.5) / bench.bays - 0.5) * bench.w;
      const x = bench.x + offset * Math.cos(yaw),
        z = bench.z - offset * Math.sin(yaw);
      if (
        !lab.rooms.some(
          (r) => x > r.minX + 0.4 && x < r.maxX - 0.4 && z > r.minZ + 0.4 && z < r.maxZ - 0.4,
        )
      )
        continue;
      if (occupied.some((o) => Math.abs(o.x - x) < o.r + 0.33 && Math.abs(o.z - z) < o.r + 0.33))
        continue;
      occupied.push({ x, z, r: 0.43 });
      const balance = count === 0 && lab.bayPreset !== "bio";
      const prop = group(ctx.scene, x, counterHeight, z);
      ctx.loadGlbInto(prop, balance ? "balance.glb" : "rack.glb", balance ? 0.35 : 0.18, yaw);
      if (balance)
        ctx.addPropPickBox(
          "analytical_balance",
          "analytical_balance",
          "精密分析天平",
          x,
          counterHeight,
          z,
          0.55,
          0.45,
          0.55,
        );
      if (++count >= 3) return true;
      break;
    }
  }
  return true;
}
