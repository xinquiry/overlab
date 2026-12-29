import * as T from "three";
import { group, type LabModels } from "../labModels.ts";
import { ceilingAt } from "../labRoom.ts";
import { instrumentScreen, wallStation } from "./details.ts";
import type { BayRenderContext } from "./types.ts";

export function hepaTrunk(ctx: BayRenderContext, cabinet: T.Group, height = 1.62) {
  const m = ctx.models;
  const rise = height - 1.62;
  const top =
    ceilingAt(ctx.level, cabinet.position.x, cabinet.position.z) - cabinet.position.y - rise;
  const duct = group(cabinet, 0, rise, -0.09);
  duct.rotation.y = ctx.level.lab?.rooms?.length ? 0 : 0.32;
  const gasket = m.finish("HEPA seals", { color: "#355554", roughness: 0.55 });
  m.box(duct, m.steel, 0, 1.657, 0, 1.17, 0.12, 0.61, 0.027);
  m.box(duct, gasket, 0, 1.78, 0, 0.97, 0.126, 0.47, 0.015);
  for (let i = 0; i < 5; i++)
    m.box(duct, m.steel, 0, 1.73 + i * 0.025, 0, 0.983, 0.012, 0.49, 0.005);
  m.box(duct, m.steel, 0, (1.83 + top) / 2, 0, 0.91, top - 1.83, 0.438, 0.017);
  for (const y of [1.855, top - 0.21, top - 0.06]) {
    m.box(duct, m.steel, 0, y, 0, 1.018, 0.062, 0.535, 0.008);
    for (let i = -3; i <= 3; i++)
      m.tube(duct, gasket, i * 0.142, y, 0.271, 0.011, 0.014).rotation.x = Math.PI / 2;
  }
  m.box(duct, gasket, 0, 2.07, 0.221, 0.72, 0.168, 0.013);
  for (let i = -2; i <= 2; i++)
    m.box(duct, m.steel, 0, 2.07 + i * 0.031, 0.233, 0.685, 0.014, 0.02);
  m.bake(duct);
}

export function hatchTrim(m: LabModels, frame: T.Group, mid: number, edge: number) {
  const seal = m.finish("hatch lining", { color: "#344b54", roughness: 0.38, metalness: 0.35 });
  const laminate = m.finish("laminate", {
    color: "#a9e1e3",
    roughness: 0.19,
    clearcoat: 1,
    envMapIntensity: 1.75,
    transparent: true,
    opacity: 0.37,
    depthWrite: false,
  });
  const light = m.light("#8afbea");
  for (const s of [-1, 1]) {
    const z = mid + s * edge;
    m.box(frame, seal, 0, 1.46, z, 0.26, 0.924, 0.053);
    m.box(frame, m.steel, 0, 1.46, z + s * 0.022, 0.29, 0.924, 0.023);
    m.box(frame, laminate, s * 0.135, 2.318, mid, 0.018, 0.64, 0.89);
    for (const y of [1.992, 2.647]) m.box(frame, m.steel, s * 0.144, y, mid, 0.052, 0.03, 0.942);
    for (const dz of [-edge, edge]) {
      m.box(frame, light, s * 0.135, 1.46, mid + dz, 0.009, 0.837, 0.012);
      m.box(frame, m.steel, s * 0.144, 2.318, mid + dz, 0.052, 0.689, 0.052);
    }
    m.box(frame, seal, s * 0.385, 1.892, mid, 0.054, 0.03, 0.945);
    m.box(frame, light, s * 0.415, 1.894, mid, 0.009, 0.014, 0.841);
  }
}

export function bioScreen(ctx: BayRenderContext, base: T.Group, id: string, yaw: number) {
  // Keep the qPCR drawer path open. Move the two smaller side displays
  // back onto the flat of their trays, in front of the deck and rotor.
  const inset = id === "pipettor" ? 0.15 : id === "centrifuge" ? 0.11 : 0;
  const mount = group(base, -Math.sin(yaw) * inset, 0, -Math.cos(yaw) * inset);
  instrumentScreen(
    ctx,
    mount,
    id,
    yaw,
    (st, preview, t) => {
      const active = st.left > 0;
      switch (id) {
        case "centrifuge": {
          if (st.needsBalance) return "⚠ BALANCE";
          const speed = active
            ? 14800 * T.MathUtils.smoothstep(st.duration - st.left, 0, 0.5)
            : preview
              ? 14800
              : 0;
          return Math.round(speed).toLocaleString("en-US") + " RPM · 4°C";
        }
        case "pipettor":
          return "96-WELL · " + (active ? "RUN" : "AUTO");
        case "qpcr":
          return active || preview
            ? ((active ? st.duration - st.left : t) % 2.6 < 1.3 ? "95°C" : "58°C") + " · qPCR"
            : "95°C / 58°C · qPCR";
        default:
          return "UV 302nm · " + (active ? "SCAN" : "FLUOR");
      }
    },
    id === "qpcr" ? -0.27 : 0,
  );
}

export function wallDetails(run: T.Group, m: LabModels, side: number) {
  return wallStation(
    run,
    m,
    side,
    "BAY 03 · BIO CLEANROOM",
    "#097465",
    (set, w) => {
      const purity = T.MathUtils.clamp(w.integrity, 0, 100) * 0.9999;
      set("ISO-5 · " + purity.toFixed(2) + "%", purity < 45 ? true : purity < 85 ? "amber" : false);
    },
    (c) => {
      c.fillText("03    /    CLEANROOM PROTOCOL", 68, 92);
      for (const [i, label] of ["GOWN", "AIR SHOWER", "TRANSFER"].entries()) {
        const x = 277 + i * 488;
        c.fillStyle = "#146d71";
        c.beginPath();
        c.arc(x, 342, 121, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#e9ffff";
        c.font = "bold 94px Helvetica";
        c.textAlign = "center";
        c.fillText("0" + (i + 1), x, 376);
        c.fillStyle = "#143547";
        c.font = "bold 46px Helvetica";
        c.fillText(label, x, 560);
        if (i < 2) {
          c.font = "86px Helvetica";
          c.fillText("→", x + 245, 371);
        }
      }
      c.fillStyle = "#0b7566";
      c.fillRect(68, 614, 1400, 4);
      c.font = "bold 42px Helvetica";
      c.fillText("ISO-5      /      POSITIVE PRESSURE      /      HEPA", 768, 705);
    },
  );
}
