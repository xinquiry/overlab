import * as T from "three";
import type { LevelDefinition } from "../engine/types.ts";
import { group, LabModels } from "./labModels.ts";

const ink = "#162937",
  porcelain = "#e2e6df",
  metal = "#768997";
export const counterHeight = 0.97;

// Bake the tile seams, window light and cabinet contact shadows once per floor plan.
function floorMap(level: LevelDefinition) {
  const c = document.createElement("canvas");
  c.width = 2048;
  c.height = 1536;
  const ctx = c.getContext("2d")!;
  ctx.scale(128, 128);
  ctx.translate(8, 6);
  ctx.fillStyle = "#58696f";
  ctx.fillRect(-8, -6, 16, 12);
  for (let i = -8; i < 8; i++)
    for (let j = -6; j < 6; j++) {
      const tone = 151 + Math.floor(6 * Math.sin(53 * i + 37 * j));
      ctx.fillStyle = "rgb(" + tone + "," + (tone + 13) + "," + (tone + 15) + ")";
      ctx.fillRect(i + 0.006, j + 0.006, 0.989, 0.989);
      ctx.fillStyle = "#e4f3ee77";
      ctx.fillRect(i + 0.01, j + 0.01, 0.98, 0.009);
    }
  ctx.save();
  ctx.transform(1, 0, 0.63, 1, 0, 0);
  const light = ctx.createLinearGradient(0, -3, 0, 4);
  light.addColorStop(0, "#fff0bf87");
  light.addColorStop(1, "#ffeec400");
  ctx.fillStyle = light;
  for (let i = -4; i < 3; i++)
    for (let j = -2; j < 3; j++) ctx.fillRect(i * 1.48, j * 1.61, 1.38, 1.55);
  ctx.restore();
  const shade = (x: number, z: number, w: number, d: number) => {
    ctx.shadowColor = "#0a1725d9";
    ctx.shadowBlur = 53;
    ctx.fillStyle = "#243542";
    ctx.fillRect(x, z, w, d);
    ctx.shadowBlur = 16;
    ctx.fillRect(x, z, w, d);
  };
  shade(-6, -5, 12, 2.05);
  shade(-6, 2.95, 12, 2);
  shade(-7, -3, 2.74, 6);
  shade(4.26, -3, 2.74, 6);
  for (const o of level.obstacles)
    shade(o.minX + 0.23, o.minY + 0.23, o.maxX - o.minX - 0.46, o.maxY - o.minY - 0.46);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#f6f4dda8";
  ctx.lineWidth = 0.032;
  ctx.setLineDash([0.26, 0.08]);
  ctx.strokeRect(-3.96, -2.61, 7.92, 5.2);
  ctx.setLineDash([]);
  for (const o of level.obstacles) {
    ctx.strokeStyle = level.hazardsEnabled ? "#ffbf3d" : "#ebf0e6";
    ctx.lineWidth = 0.054;
    ctx.strokeRect(o.minX + 0.025, o.minY + 0.025, o.maxX - o.minX - 0.05, o.maxY - o.minY - 0.05);
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

export function buildRoom(m: LabModels, scene: T.Scene, level: LevelDefinition) {
  const room = group(scene);
  const floor = floorMap(level);
  // Fine aggregate in the composite work surface, repeated across each slab.
  const grain = document.createElement("canvas");
  grain.width = grain.height = 512;
  const ctx = grain.getContext("2d")!;
  const pixels = ctx.createImageData(512, 512);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = 207 + Math.random() * 28;
    pixels.data.set([v, v + 4, v + 1, 255], i);
  }
  ctx.putImageData(pixels, 0, 0);
  const quartz = new T.CanvasTexture(grain);
  quartz.colorSpace = T.SRGBColorSpace;
  quartz.wrapS = quartz.wrapT = T.RepeatWrapping;
  quartz.repeat.set(3, 1);
  const slab = new T.MeshStandardMaterial({ map: quartz, roughness: 0.35, metalness: 0.08 });
  const resin = new T.MeshStandardMaterial({ map: floor, roughness: 0.49, metalness: 0.08 });
  m.box(room, resin, 0, -0.06, 0, 16, 0.12, 12);
  const paint =
    level.theme.kind === "procedural"
      ? level.theme.benchColor
      : level.hazardsEnabled
        ? "#37556c"
        : "#28636a";
  const accent =
    level.theme.kind === "procedural"
      ? level.theme.accentColor
      : level.hazardsEnabled
        ? "#ec8d30"
        : "#56bcb7";
  function bench(x: number, z: number, w: number, d: number, n: number, angle = 0) {
    const b = group(room, x, 0, z);
    b.rotation.y = angle;
    m.box(b, ink, 0, 0.439, 0, w - 0.1, 0.862, d - 0.12, 0.035);
    m.box(b, m.steel, 0, 0.119, 0, w - 0.075, 0.04, d - 0.095);
    m.box(b, slab, 0, 0.913, 0, w, 0.114, d, 0.038);
    m.box(b, metal, 0, 0.849, 0, w - 0.04, 0.035, d - 0.015);
    const step = (w - 0.15) / n;
    for (let i = 0; i < n; i++) {
      const cx = (i - (n - 1) / 2) * step;
      for (const [y, h] of [
        [0.395, 0.466],
        [0.741, 0.174],
      ] as const) {
        m.box(b, paint, cx, y, d * 0.5 - 0.057, step - 0.02, h, 0.061, 0.018);
        m.box(b, m.steel, cx, y + 0.22 * h, d * 0.5 - 0.011, step * 0.42, 0.03, 0.047, 0.01);
      }
    }
    m.box(b, accent, 0, 0.828, d * 0.5 - 0.02, w - 0.17, 0.021, 0.018);
  }
  bench(0, -3.65, 12.7, 1.73, 15);
  bench(0, 3.56, 12.7, 1.6, 15);
  for (const s of [-1, 1]) bench(s * 5.26, 0, 5.53, 2.2, 7, (-s * Math.PI) / 2);
  for (const o of level.obstacles) {
    if (o.id === "shower-north" || o.id === "shower-south") {
      const side = o.id === "shower-north" ? -1 : 1;
      const edge = side < 0 ? o.maxY : o.minY;
      const length = o.maxY - o.minY;
      const z = (o.minY + o.maxY) / 2;
      const glow = m.light("#81fff5");
      // Low glazing on the near side keeps the crossing visible from above.
      const height = side < 0 ? 1.91 : 0.89;
      m.box(room, ink, 0, 0.1, z, 0.36, 0.2, length, 0.039);
      m.box(room, m.glass, 0, height / 2, z, 0.111, height, length);
      m.box(room, accent, 0, height, z, 0.222, 0.073, length);
      m.box(room, metal, 0, height / 2, z + side * (length / 2 - 0.04), 0.153, height, 0.093);
      m.box(room, porcelain, 0, height / 2, edge + side * 0.084, 0.54, height + 0.039, 0.31, 0.056);
      m.box(room, accent, 0, height / 2, edge - side * 0.078, 0.41, height - 0.134, 0.047);
      for (const s of [-1, 1]) {
        m.box(room, glow, s * 0.244, height / 2, edge - side * 0.059, 0.033, height - 0.11, 0.045);
        m.box(room, glow, s * 0.31, 0.012, edge / 2, 0.031, 0.02, Math.abs(edge));
      }
      for (let i = 0; i < 3; i++) {
        const vent = m.tube(
          room,
          ink,
          0,
          height * (0.25 + i * 0.241),
          edge - side * 0.117,
          0.089,
          0.061,
        );
        vent.rotation.x = Math.PI / 2;
        m.tube(room, glow, 0, vent.position.y, edge - side * 0.15, 0.047, 0.013).rotation.x =
          Math.PI / 2;
      }
      for (let i = 0; i < 6; i++)
        m.box(room, metal, 0, 0.009, (edge * (i + 0.5)) / 6, 0.56, 0.016, 0.057);
      continue;
    }
    bench(
      (o.minX + o.maxX) / 2,
      (o.minY + o.maxY) / 2,
      o.maxX - o.minX - 0.34,
      o.maxY - o.minY - 0.34,
      o.id === "central-island" ? 4 : 2,
    );
  }

  if (level.obstacles.some((o) => o.id === "partition")) {
    for (const z of [-2.49, -0.77, 0.62, 1.04]) {
      m.box(room, metal, 0, 1.635, z, 0.103, 1.34, 0.075);
    }
    m.box(room, m.glass, 0, 1.62, -1.637, 0.062, 1.243, 1.66);
    m.box(room, m.glass, 0, 1.62, 0.83, 0.062, 1.243, 0.397);
    m.box(room, accent, 0, 2.32, -0.73, 0.14, 0.08, 3.6);
    m.box(room, ink, 0, 1.11, -1.63, 0.088, 0.055, 1.7);
  }
  // Glazed rear wall, steel mullions, service ducts and perimeter equipment.
  const daylight = m.light("#fff0ce"),
    strip = m.light("#dcfffd");
  m.box(room, ink, 0, 1.72, -4.76, 17, 3.6, 0.3);
  for (let i = -5; i <= 5; i++) {
    m.box(room, daylight, i * 1.48, 2.23, -4.57, 1.38, 1.89, 0.05);
    m.box(room, metal, i * 1.48, 1.91, -4.52, 1.48, 0.052, 0.06);
    for (let j = 0; j < 4; j++)
      m.box(room, porcelain, i * 1.48, 2.24 + j * 0.165, -4.43, 1.42, 0.017, 0.16).rotation.x =
        0.43;
    m.box(room, metal, i * 1.48, 1.186, -4.46, 1.45, 0.075, 0.29);
  }
  function rack(x: number, z: number, angle: number) {
    const r = group(room, x, 0.97, z);
    r.rotation.y = angle;
    m.contact(r, 0, 0, 1.55, 0.75);
    for (const s of [-1, 1]) m.box(r, m.steel, 0.531 * s, 0.25, 0, 0.048, 0.49, 0.32);
    for (let j = 0; j < 2; j++) {
      m.box(r, ink, 0, 0.31 * j + 0.026, 0, 1.12, 0.049, 0.34, 0.015);
      for (let i = 0; i < 6; i++) {
        const cx = (i - 2.5) * 0.165,
          y = 0.31 * j + 0.051;
        const color = ["#a75216", "#0e6066", "#213e59", "#b77729", "#548487"][(j + i) % 5]!;
        m.tube(r, color, cx, y + 0.087, 0, 0.067, 0.174);
        m.tube(r, color, cx, y + 0.19, 0, 0.067, 0.039, 0.042);
        m.tube(r, i % 2 ? ink : porcelain, cx, y + 0.23, 0, 0.048, 0.049);
        m.tube(r, porcelain, cx, y + 0.1, 0, 0.069, 0.067);
      }
    }
  }
  function terminal(x: number, z: number, angle: number) {
    const t = group(room, x, 0.97, z);
    t.rotation.y = angle;
    m.contact(t, 0, 0.21, 1.43, 1.04);
    m.box(t, ink, 0, 0.026, 0, 0.65, 0.05, 0.35, 0.022);
    m.box(t, metal, 0, 0.23, 0, 0.14, 0.37, 0.108);
    const screen = group(t, 0, 0.437, 0);
    screen.rotation.x = -0.51;
    m.box(screen, ink, 0, 0, 0, 1.06, 0.67, 0.082, 0.032);
    m.box(screen, "#153846", 0, 0, 0.045, 0.984, 0.586, 0.01);
    for (let i = 0; i < 15; i++) {
      const size = 0.085 + 0.23 * (0.5 + 0.5 * Math.sin(i * 1.34));
      m.box(
        screen,
        m.light("#66e1d6"),
        -0.413 + i * 0.039,
        -0.213 + size * 0.5,
        0.056,
        0.024,
        size,
        0.005,
      );
    }
    for (let i = 0; i < 6; i++)
      m.box(screen, i % 2 ? metal : strip, 0.316, 0.184 - 0.072 * i, 0.056, 0.21, 0.019, 0.005);
    m.box(t, ink, 0, 0.022, 0.473, 0.789, 0.045, 0.26, 0.016);
    for (let i = 0; i < 4; i++) m.box(t, metal, 0, 0.048, 0.386 + 0.056 * i, 0.71, 0.038, 0.038);
  }
  // Keep silhouettes low at the rear so the supply taps remain readable.
  function planter(x: number, z: number) {
    const p = group(room, x, counterHeight, z);
    m.contact(p, 0, 0, 1.09, 0.83);
    m.tube(p, "#aa5031", 0, 0.16, 0, 0.19, 0.32, 0.26);
    m.tube(p, "#ef925e", 0, 0.315, 0, 0.28, 0.078);
    m.tube(p, "#403030", 0, 0.358, 0, 0.241, 0.014);
    for (let j = 0; j < 11; j++) {
      const leaf = group(p, 0, 0.35, 0);
      leaf.rotation.y = j * 2.4;
      const angle = 0.3 + j * 0.11;
      m.oval(
        leaf,
        ["#41905b", "#8fbd50", "#235c51"][j % 3]!,
        0,
        0.28 * Math.cos(angle),
        0.28 * Math.sin(angle),
        0.107,
        0.32,
        0.043,
      ).rotation.x = angle;
    }
  }
  function microscope(x: number, z: number) {
    const r = group(room, x, counterHeight, z);
    r.rotation.y = -0.68 * Math.sign(x);
    m.contact(r, 0, 0, 1.44, 1.15);
    m.box(r, ink, 0, 0.065, 0, 0.66, 0.13, 0.81, 0.06);
    m.box(r, porcelain, 0, 0.515, -0.216, 0.19, 0.89, 0.24, 0.081).rotation.x = 0.16;
    m.box(r, metal, 0, 0.388, 0.084, 0.68, 0.05, 0.44, 0.02);
    m.tube(r, strip, 0, 0.425, 0.115, 0.118, 0.025);
    m.box(r, porcelain, 0, 0.89, 0, 0.32, 0.217, 0.513, 0.07);
    m.tube(r, ink, 0, 0.767, 0.118, 0.159, 0.088);
    for (const s of [-1, 1]) {
      m.tube(r, ink, s * 0.084, 1.064, 0.185, 0.069, 0.31).rotation.x = 0.42;
      m.tube(r, m.steel, s * 0.078, 0.656, 0.12, 0.05, 0.157).rotation.z = s * 0.22;
      m.tube(r, accent, s * 0.15, 0.53, -0.221, 0.084, 0.092).rotation.z = Math.PI / 2;
    }
  }
  function safetyCase(x: number, z: number) {
    const kit = group(room, x, counterHeight, z);
    m.contact(kit, 0, 0, 1.61, 0.99);
    m.box(kit, "#c43531", 0, 0.34, 0, 1.02, 0.67, 0.404, 0.084);
    m.box(kit, ink, 0, 0.725, 0, 0.45, 0.129, 0.123, 0.042);
    for (const a of [0, Math.PI / 2])
      m.box(kit, porcelain, 0, 0.346, 0.207, 0.411, 0.126, 0.013).rotation.z = a;
    for (const s of [-1, 1])
      m.box(kit, m.steel, s * 0.32, 0.622, 0.132, 0.091, 0.144, 0.156, 0.019);
  }
  for (const s of [-1, 1]) {
    const side = group(room, s * 6.72, 0, 0);
    m.box(side, ink, 0, 1.26, 0, 0.48, 2.55, 12);
    for (let i = -4; i <= 4; i++) {
      m.box(side, paint, 0, 2.58, i * 1.32, 0.54, 0.12, 1.289, 0.034);
      m.box(side, metal, -s * 0.256, 1.21, 1.32 * i, 0.102, 2.3, 1.288);
      m.box(side, strip, -s * 0.32, 1.93, 1.32 * i, 0.024, 0.055, 1.1);
      for (let j = 0; j < 6; j++)
        m.box(side, ink, 0, 2.648, i * 1.32 - 0.28 + j * 0.107, 0.34, 0.02, 0.041);
    }
    for (let i = 0; i < 3; i++) {
      m.tube(
        side,
        i === 1 ? accent : m.steel,
        s * (0.48 + 0.285 * i),
        1.2,
        0,
        0.107,
        12,
      ).rotation.x = Math.PI / 2;
      for (let j = -4; j <= 4; j += 2)
        m.tube(side, ink, s * (0.48 + 0.285 * i), 1.2, j, 0.139, 0.087).rotation.x = Math.PI / 2;
    }
    const rackX = 1.78 * s;
    const occupied = Object.values(level.lab?.positions ?? {}).some(
      ([x, z]) => z < -2 && Math.abs(x - rackX) < 1.25,
    );
    if (!occupied) rack(rackX, -3.85, 0);
    if (level.hazardsEnabled && s > 0) safetyCase(5.38, -3.77);
    else planter(5.38 * s, -3.8);
    if (level.disciplineId === "biology") planter(s * 5.5, 1.98);
    else if (level.disciplineId === "physics") terminal(s * 5.47, 1.97, -s * 1.14);
    else rack(s * 5.98, 1.99, (-s * Math.PI) / 2);
    terminal(s * 5.56, -2.04, -s * 0.65);
    if (s === -1) microscope(-5.49, 3.51);
    else if (level.hazardsEnabled) safetyCase(5.49, 3.51);
    else planter(5.49, 3.51);
    // An inset sink and swan-neck tap
    const x = 2.035 * s;
    m.box(room, m.steel, x, 0.98, 3.535, 1.12, 0.043, 0.98, 0.053);
    m.box(room, metal, x, 1.009, 3.535, 0.983, 0.033, 0.846, 0.043);
    m.box(room, "#445963", x, 1.027, 3.535, 0.847, 0.026, 0.73, 0.039);
    m.tube(room, m.steel, x, 1.045, 3.535, 0.089, 0.018);
    m.tube(room, m.steel, x, 1.19, 3.94, 0.035, 0.421);
    m.tube(room, m.steel, x, 1.393, 3.775, 0.035, 0.363).rotation.x = Math.PI / 2;
    m.tube(room, m.steel, x, 1.349, 3.62, 0.035, 0.132);
  }
  if (level.obstacles[0]?.id === "central-island") {
    terminal(1.141, -0.43, -0.22);
    rack(-1.046, -0.485, 0.13);
  }
  m.bake(room);
  return () => {
    floor.dispose();
    quartz.dispose();
    slab.dispose();
    resin.dispose();
  };
}
