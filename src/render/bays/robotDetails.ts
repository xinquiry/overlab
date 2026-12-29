import * as T from "three";
import { roomAt } from "../labRoom.ts";
import { microFinish } from "../glbCache.ts";
import { group, type LabModels } from "../labModels.ts";
import { display, liveTrace, instrumentScreen, wallStation } from "./details.ts";
import type { BayRenderContext } from "./types.ts";

export function busway(ctx: BayRenderContext) {
  const m = ctx.models,
    coffer = group(ctx.ceiling, 0, -0.195, 0);
  const aluminium = m.finish("busway", { color: "#c4cbd0", metalness: 0.83, roughness: 0.27 });
  microFinish(aluminium, true);
  const graphite = m.finish("anodized-graphite", {
    color: "#3c4246",
    metalness: 0.66,
    roughness: 0.34,
  });
  const strips = m.light("#e5faff");
  for (let i = 0; i < 4; i++) {
    const run = group(coffer);
    run.rotation.y = (Math.PI * i) / 2;
    m.box(run, aluminium, 0, 0, -1.87, 3.74, 0.24, 0.269, 0.023);
    m.box(run, graphite, 0, -0.121, -1.87, 3.61, 0.035, 0.205, 0.012);
    for (const z of [-1.81, -1.93]) m.box(run, strips, 0, -0.14, z, 3.37, 0.009, 0.039);
    for (let j = -4; j <= 4; j++) m.box(run, graphite, j * 0.388, 0, -1.733, 0.24, 0.046, 0.012);
    m.box(run, aluminium, 1.87, 0.039, -1.87, 0.32, 0.297, 0.32, 0.024);
    m.box(run, graphite, 1.87, -0.113, -1.87, 0.255, 0.031, 0.255, 0.014);
    m.tube(run, strips, 1.87, -0.131, -1.87, 0.091, 0.014);
    for (const x of [-1.3, 1.3]) m.box(run, graphite, x, 0.15, -1.87, 0.06, 0.09, 0.18);
  }
  m.bake(coffer);
  coffer.traverse((o) => {
    o.castShadow = false;
  });
}

export function analyticalScreen(ctx: BayRenderContext, base: T.Group, id: string, yaw: number) {
  const inset = id === "ftir" ? 0.165 : id === "nmr" ? 0.065 : 0;
  const mount = group(base, -Math.sin(yaw) * inset, 0, -Math.cos(yaw) * inset);
  const consoleMount = group(base);
  consoleMount.rotation.y = yaw;
  const monitor = group(consoleMount, 0.266, 0.28, 0.57 - inset);
  monitor.rotation.x = -0.37;
  ctx.models.box(consoleMount, ctx.models.steel, 0.39, 0.14, 0.495 - inset, 0.04, 0.24, 0.066);
  ctx.models.box(monitor, "#182432", 0, 0, -0.015, 0.48, 0.256, 0.04, 0.014);
  const read = liveTrace(
    ctx.models,
    monitor,
    ctx.level.stations.find((s) => s.id === id)?.stationType ?? id,
    0.453,
    0.228,
  );
  ctx.registerUpdate((world, _dt, t) => {
    const st = world.stations[id];
    if (st) read(st, world.mode === "ready", t);
  });
  instrumentScreen(ctx, mount, id, yaw, (st) => {
    const active = st.left > 0;
    switch (id) {
      case "hplc":
        return (
          (active
            ? Math.round(240 * T.MathUtils.smoothstep(st.duration - st.left, 0, 0.72))
            : 240) + " bar · GRAD"
        );
      case "nmr":
        return "80 MHz · " + (active ? "ACQ" : "LOCK");
      case "ftir":
        return (active ? "SCAN" : "ATR") + " · 4000 cm⁻¹";
      default:
        return "280°C · FID" + (active ? " ON" : "");
    }
  });
}

export function wallDetails(run: T.Group, m: LabModels, side: number) {
  return wallStation(
    run,
    m,
    side,
    "BAY 04 · ANALYTICAL HUB",
    "#926417",
    (set, w) => {
      const boost = w.overclockUntil - w.elapsed;
      if (w.powerOverload) set("BUS · OVERLOAD", true);
      else if (boost > 0) set("OVERCLOCK · " + Math.ceil(boost) + "s", "amber");
      else set("BUS · NOMINAL");
    },
    (c) => {
      c.fillText("04    /    SPECTRAL CALIBRATION", 68, 92);
      c.lineWidth = 3;
      c.strokeStyle = "#abc4c8";
      for (let i = 0; i <= 10; i++) {
        c.beginPath();
        c.moveTo(100 + 133 * i, 184);
        c.lineTo(100 + 133 * i, 619);
        c.stroke();
      }
      for (let i = 0; i <= 4; i++) {
        c.beginPath();
        c.moveTo(100, 184 + 109 * i);
        c.lineTo(1430, 184 + 109 * i);
        c.stroke();
      }
      c.lineWidth = 7;
      for (const i of [0, 1]) {
        c.beginPath();
        c.strokeStyle = i ? "#b57b2c" : "#095079";
        for (let x = 0; x <= 1330; x++) {
          let y = 220 + i * 88 + 6 * Math.sin(x * 0.04);
          for (const [center, width, amp] of [
            [122, 61, 56],
            [365, 21, 130],
            [712, 14, 232],
            [853, 25, 137],
            [961, 9, 99],
            [1095, 13, 259],
            [1140, 16, 162],
            [1206, 8, 115],
          ] as const)
            y += amp * Math.exp(-(((x - center - i * 7) / width) ** 2));
          c.lineTo(100 + x, y);
        }
        c.stroke();
      }
      c.font = "bold 44px Helvetica";
      c.fillStyle = "#1c3d4b";
      c.fillText("4000", 90, 695);
      c.fillText("WAVENUMBER   /   cm⁻¹", 487, 695);
      c.fillText("400", 1356, 695);
    },
  );
}

export function exclusionZone(ctx: BayRenderContext, x: number, z: number, yaw: number) {
  const m = ctx.models;
  const room = roomAt(ctx.level, x, z);
  const paint = m.finish("magnetic boundary", {
    color: "#ffc04b",
    emissive: "#f29e1f",
    emissiveIntensity: 0.34,
    roughness: 0.78,
  });
  const rings = group(ctx.scene, x, 0.006, z);
  const inside = (dx: number, dz: number) =>
    !room || (x + dx > room.minX && x + dx < room.maxX && z + dz > room.minZ && z + dz < room.maxZ);
  for (const r of [1.41, 1.84, 1.91]) {
    const geo = new T.RingGeometry(r, r + (r === 1.84 ? 0.044 : 0.014), 160);
    const points = geo.getAttribute("position"),
      indices = geo.index!,
      keep: number[] = [];
    for (let i = 0; i < indices.count; i += 3) {
      const tri = [indices.getX(i), indices.getX(i + 1), indices.getX(i + 2)];
      if (tri.every((j) => inside(points.getX(j), -points.getY(j)))) keep.push(...tri);
    }
    geo.setIndex(keep);
    m.surface(rings, paint, geo).rotation.x = -Math.PI / 2;
  }
  const dx = Math.sin(yaw) * 1.62,
    dz = Math.cos(yaw) * 1.62;
  if (!inside(dx, dz)) return;
  const label = group(rings, dx, 0.001, dz);
  label.rotation.y = yaw;
  const { panel, brush: c, canvas } = display(m, label, 1.04, 0.19, 512, 1);
  panel.rotation.x = -Math.PI / 2;
  c.fillStyle = "#2b2b2b";
  c.fillRect(0, 0, 512, canvas.height);
  c.fillStyle = "#ffbe38";
  c.font = "bold 55px Helvetica";
  c.textAlign = "center";
  c.fillText("⚠  5 GAUSS", 256, 67);
}
