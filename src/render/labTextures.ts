import * as T from "three";
import type { LevelDefinition } from "../engine/types.ts";

export interface PbrMapSet {
  map: T.CanvasTexture;
  roughnessMap: T.CanvasTexture;
  bumpMap: T.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates photorealistic architectural porcelain lab floor textures:
 * - Diffuse with natural ivory tile tonal variation, window sun pools, and soft bench AO
 * - Roughness map: subtle satin ceramic glaze (0.24) on tile faces vs matte grout seams (0.88)
 * - Bump map: crisp recessed grout bevels for grazing sunlight speculars
 */
export function buildPorcelainFloorMaps(level: LevelDefinition): PbrMapSet {
  const w = 2048;
  const h = 1536;

  // Warm porcelain with a fine grain and a narrow, darker joint
  const dc = document.createElement("canvas");
  dc.width = w;
  dc.height = h;
  const dctx = dc.getContext("2d")!;
  dctx.scale(128, 128);
  dctx.translate(8, 6);

  dctx.fillStyle = "#99988f";
  dctx.fillRect(-8, -6, 16, 12);

  for (let i = -8; i < 8; i++) {
    for (let j = -6; j < 6; j++) {
      const n = Math.sin(37 * i + 59 * j) * 2.6 + Math.cos(19 * i - 23 * j) * 1.4;
      const r = Math.round(213 + n);
      const g = Math.round(211 + n);
      const b = Math.round(204 + n);
      dctx.fillStyle = `rgb(${r},${g},${b})`;
      dctx.fillRect(i + 0.005, j + 0.005, 0.99, 0.99);
      // Subtle ceramic micro-mottle
      dctx.fillStyle = "rgba(255,255,255,0.22)";
      dctx.fillRect(i + 0.012, j + 0.012, 0.976, 0.01);
    }
  }

  const grain = dctx.getImageData(0, 0, w, h);
  let seed = 584;
  for (let i = 0; i < grain.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const tone = (seed / 2147483647 - 0.5) * 7;
    for (let c = 0; c < 3; c++) grain.data[i + c] = grain.data[i + c]! + tone;
  }
  dctx.putImageData(grain, 0, 0);

  // Soft natural sunlight shafts projected onto the floor
  dctx.save();
  dctx.transform(1, 0, 0.48, 1, 0, 0);
  const sunPool = dctx.createLinearGradient(0, -3.5, 0, 3.6);
  sunPool.addColorStop(0, "rgba(255, 248, 232, 0.36)");
  sunPool.addColorStop(0.55, "rgba(255, 246, 226, 0.14)");
  sunPool.addColorStop(1, "rgba(255, 246, 226, 0)");
  dctx.fillStyle = sunPool;
  for (let i = -4; i <= 3; i++) {
    dctx.fillRect(i * 1.82 - 0.5, -3.5, 1.32, 6.2);
  }
  dctx.restore();

  // Contact ambient occlusion under benches & work islands
  const shade = (x: number, z: number, rw: number, rd: number) => {
    dctx.shadowColor = "rgba(20, 24, 30, 0.62)";
    dctx.shadowBlur = 76;
    dctx.fillStyle = "#8c8b86";
    dctx.fillRect(x, z, rw, rd);
    dctx.shadowBlur = 19;
    dctx.fillRect(x, z, rw, rd);
  };
  shade(-6, -5, 12, 2.14);
  shade(-6, 2.84, 12, 2);
  shade(-7, -3, 2.74, 6);
  shade(4.26, -3, 2.74, 6);
  for (const o of level.obstacles) {
    shade(o.minX + 0.18, o.minY + 0.18, o.maxX - o.minX - 0.36, o.maxY - o.minY - 0.36);
  }
  dctx.shadowBlur = 0;

  // Restrained industrial safety floor tape around islands
  for (const o of level.obstacles) {
    dctx.strokeStyle = "rgba(176, 142, 48, 0.42)";
    dctx.lineWidth = 0.032;
    dctx.setLineDash([0.16, 0.14]);
    dctx.strokeRect(o.minX - 0.04, o.minY - 0.04, o.maxX - o.minX + 0.08, o.maxY - o.minY + 0.08);
  }
  dctx.setLineDash([]);

  // 2. Roughness & Bump maps (1024x768 for crisp grout relief + realistic glazed ceramic reflection)
  const rc = document.createElement("canvas");
  rc.width = 1024;
  rc.height = 768;
  const rctx = rc.getContext("2d")!;
  rctx.scale(64, 64);
  rctx.translate(8, 6);
  rctx.fillStyle = "rgb(225,225,225)"; // Matte recessed grout (roughness ~0.88)
  rctx.fillRect(-8, -6, 16, 12);

  const bc = document.createElement("canvas");
  bc.width = 1024;
  bc.height = 768;
  const bctx = bc.getContext("2d")!;
  bctx.scale(64, 64);
  bctx.translate(8, 6);
  bctx.fillStyle = "rgb(30,30,30)"; // Recessed grout trench
  bctx.fillRect(-8, -6, 16, 12);

  for (let i = -8; i < 8; i++) {
    for (let j = -6; j < 6; j++) {
      const rv = Math.round(64 + Math.sin(41 * i + 29 * j) * 14); // Satin ceramic ~0.25 roughness
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(i + 0.006, j + 0.006, 0.988, 0.988);

      bctx.fillStyle = "rgb(228,228,228)";
      bctx.fillRect(i + 0.007, j + 0.007, 0.986, 0.986);
    }
  }

  const map = new T.CanvasTexture(dc);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 16;

  const roughnessMap = new T.CanvasTexture(rc);
  roughnessMap.anisotropy = 16;

  const bumpMap = new T.CanvasTexture(bc);
  bumpMap.anisotropy = 16;

  return {
    map,
    roughnessMap,
    bumpMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      bumpMap.dispose();
    },
  };
}

/** Realistic dark charcoal laboratory epoxy resin countertop with mineral micro-speckle & subtle gloss. */
export function buildEpoxyCounterMaps(): PbrMapSet {
  const size = 512;
  const dc = document.createElement("canvas");
  const rc = document.createElement("canvas");
  const bc = document.createElement("canvas");
  dc.width = dc.height = rc.width = rc.height = bc.width = bc.height = size;

  const dctx = dc.getContext("2d")!;
  const rctx = rc.getContext("2d")!;
  const bctx = bc.getContext("2d")!;

  const dImg = dctx.createImageData(size, size);
  const rImg = rctx.createImageData(size, size);
  const bImg = bctx.createImageData(size, size);

  let seed = 4201;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  for (let i = 0; i < dImg.data.length; i += 4) {
    const n = rand();
    const fleck = n > 0.955 ? 24 : n > 0.88 ? 8 : 0;
    const base = 37 + n * 7 + fleck;
    dImg.data.set([base, base + 2, base + 5, 255], i);

    const rough = Math.round(78 + n * 34 - fleck * 0.6); // ~0.30..0.44 realistic satin stone
    rImg.data.set([rough, rough, rough, 255], i);

    const bump = Math.round(120 + n * 28 + fleck);
    bImg.data.set([bump, bump, bump, 255], i);
  }

  dctx.putImageData(dImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  bctx.putImageData(bImg, 0, 0);

  const setup = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new T.CanvasTexture(c);
    if (srgb) t.colorSpace = T.SRGBColorSpace;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(0.65, 0.65);
    t.anisotropy = 16;
    return t;
  };

  const map = setup(dc, true);
  const roughnessMap = setup(rc, false);
  const bumpMap = setup(bc, false);
  return {
    map,
    roughnessMap,
    bumpMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      bumpMap.dispose();
    },
  };
}

/** Realistic exterior daylight architectural campus horizon seen through the rear lab windows. */
export function buildWindowBackdropTexture(): T.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext("2d")!;

  // Natural clear afternoon sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0.0, "#7ea7d4");
  sky.addColorStop(0.45, "#bdd6ec");
  sky.addColorStop(0.72, "#e5eef4");
  sky.addColorStop(0.84, "#dce3e8");
  sky.addColorStop(1.0, "#b8c0c8");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1024, 512);

  // Soft sunlit distant clouds
  for (let i = 0; i < 9; i++) {
    const cx = 80 + i * 115;
    const cy = 120 + Math.sin(i * 1.7) * 45;
    const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 110);
    g.addColorStop(0, "rgba(255,253,248,0.62)");
    g.addColorStop(1, "rgba(255,253,248,0)");
    ctx.fillStyle = g;
    ctx.fillRect(cx - 110, cy - 60, 220, 120);
  }

  // Receding glazed facades with projecting spandrels and rooftop plant.
  for (let block = 0; block < 12; block++) {
    const x = block * 93 - 23;
    const y = 222 + 43 * Math.sin(block * 2.3);
    const width = 69 + 17 * Math.cos(block * 0.86);
    ctx.fillStyle = "#a3b4c2";
    ctx.fillRect(x + 9, y - 9, width * 0.6, 9);
    ctx.fillStyle = "#c1cdd5";
    ctx.fillRect(x, y, width, 520 - y);
    ctx.fillStyle = "#8a9eb1";
    ctx.beginPath();
    ctx.moveTo(x + width, y);
    ctx.lineTo(x + width + 19, y + 6);
    ctx.lineTo(x + width + 19, 512);
    ctx.lineTo(x + width, 512);
    ctx.fill();
    for (let j = 0; j < 16; j++) {
      const row = y + 4 + j * 14;
      ctx.fillStyle = "#e0e7eb";
      ctx.fillRect(x - 1, row - 4, width + 2, 2);
      ctx.fillStyle = "#8fa7b8";
      ctx.fillRect(x + 2, row, width - 4, 8);
      for (let col = 3; col < width - 6; col += 7) {
        ctx.fillStyle = (col + j) % 5 === 1 ? "#a7b7c4" : "#768fa6";
        ctx.fillRect(x + col, row + 1, 5, 7);
      }
    }
  }
  for (let i = 0; i < 1100; i++) {
    const x = (i * 137.5) % 1024;
    const y = 331 + 11 * Math.cos(x * 0.079) + 17 * Math.cos(x * 0.033) + Math.sin(i * 0.253) * 11;
    ctx.fillStyle = i % 3 ? "#839e95" : "#a1b3a1";
    ctx.beginPath();
    ctx.arc(x, y + 15 * Math.sin(i), 4 + 3 * Math.cos(i * 3.2), 0, Math.PI * 2);
    ctx.fill();
  }
  const haze = ctx.createLinearGradient(0, 150, 0, 330);
  haze.addColorStop(0, "rgba(222,234,246,.08)");
  haze.addColorStop(1, "rgba(217,228,236,.46)");
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, 1024, 512);

  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

// Static light falloff at the wall intersections, under the storage run
// and at the back of the worktop. Coordinates are in metres.
export function buildWallLightMap() {
  const c = document.createElement("canvas");
  c.width = 768;
  c.height = 384;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.scale(c.width / 10.7, c.height / 4);
  ctx.translate(5.35, 0);
  function shade(x: number, h: number, w: number, d: number, blur: number, alpha: number) {
    ctx.shadowColor = `rgba(29,35,40,${alpha})`;
    ctx.shadowBlur = blur;
    ctx.fillStyle = "#b6babe";
    ctx.fillRect(x, 3.95 - h - d, w, d);
  }
  for (const blur of [20, 66]) {
    shade(-5.35, 0, 10.7, 0.985, blur, 0.72);
    shade(-5.35, 3.92, 10.7, 0.12, blur, 0.6);
    shade(-1.84, 2.19, 3.68, 0.71, blur, 0.62);
    shade(-5.35, 3.21, 10.7, 0.084, blur, 0.54);
    for (const side of [-1, 1]) {
      shade(1.76 * side - 0.64, 1.68, 1.28, 0.023, blur, 0.56);
      shade(side * 5.18 - 0.12, 0, 0.24, 4, blur, 0.62);
    }
  }
  const texture = new T.CanvasTexture(c);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}
