import * as T from "three";
import { retain } from "./sharedResources.ts";
import { roomSize } from "./labRoom.ts";
import type { LevelDefinition } from "../engine/types.ts";

export interface PbrMapSet {
  map: T.CanvasTexture;
  roughnessMap: T.CanvasTexture;
  normalMap: T.CanvasTexture;
}
const floors = new WeakMap<LevelDefinition, PbrMapSet>();
let epoxy: PbrMapSet | undefined;
let wall: T.CanvasTexture | undefined;
let grainTile: HTMLCanvasElement | undefined;

// Repeat one small, deterministic grain field instead of synchronously
// reading and rewriting all three million pixels on the main canvas.
function floorGrain() {
  if (grainTile) return grainTile;
  const tile = document.createElement("canvas");
  tile.width = tile.height = 256;
  const ctx = tile.getContext("2d")!;
  const { width, height } = tile;
  const data = ctx.createImageData(width, height);
  let seed = 584;
  for (let i = 0; i < data.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const gray = seed >>> 23;
    data.data[i] = data.data[i + 1] = data.data[i + 2] = gray;
    data.data[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  grainTile = tile;
  return tile;
}

// Keep only a small repeat cell in pixel coordinates. Both maps use metre
// coordinates for the clipping rectangle, independent of the floor resolution.
function speckles(ctx: CanvasRenderingContext2D, colors: string[], count: number, size: number) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 256;
  const brush = tile.getContext("2d")!;
  let seed = 584;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < count; i++) {
    brush.fillStyle = colors[i % colors.length]!;
    brush.fillRect(
      random() * 256,
      random() * 256,
      size * (0.55 + random()),
      size * (0.55 + random()),
    );
  }
  const pattern = ctx.createPattern(tile, "repeat")!;
  pattern.setTransform(ctx.getTransform().inverse());
  return pattern;
}

// Four soft edge strips and four quarter-circles approximate the two scales
// of ambient occlusion without repeatedly blurring a full canvas.
function contactShade(
  ctx: CanvasRenderingContext2D,
  x: number,
  z: number,
  w: number,
  d: number,
  r: number,
) {
  const ramp = (g: CanvasGradient) => {
    g.addColorStop(0, "#14181e91");
    g.addColorStop(0.26, "#14181e4b");
    g.addColorStop(0.64, "#14181e14");
    g.addColorStop(1, "#14181e00");
    return g;
  };
  ctx.fillStyle = "#8c8b86";
  ctx.fillRect(x, z, w, d);
  for (const s of [-1, 1]) {
    const xx = s < 0 ? x : x + w,
      zz = s < 0 ? z : z + d;
    ctx.fillStyle = ramp(ctx.createLinearGradient(xx, 0, xx + s * r, 0));
    ctx.fillRect(xx, z, s * r, d);
    ctx.fillStyle = ramp(ctx.createLinearGradient(0, zz, 0, zz + s * r));
    ctx.fillRect(x, zz, w, s * r);
    for (const side of [-1, 1]) {
      const corner = side < 0 ? z : z + d;
      ctx.fillStyle = ramp(ctx.createRadialGradient(xx, corner, 0, xx, corner, r));
      ctx.fillRect(xx, corner, s * r, side * r);
    }
  }
}

// Central differences across wrapped neighbours form tangent-space normals.
// Canvas rows run down, opposite the texture's V axis. The small grain field
// adds a second, finer mineral scale without changing the tile layout.
function relief(canvas: HTMLCanvasElement, strength: number) {
  const ctx = canvas.getContext("2d")!;
  const { width: w, height: h } = canvas;
  const heights = ctx.getImageData(0, 0, w, h).data;
  const image = ctx.createImageData(w, h);
  const out = image.data;
  let seed = 38229;
  const grain = () =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5) * 0.043;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x);
      const nx =
        (heights[4 * (y * w + ((x + w - 1) % w))]! - heights[4 * (y * w + ((x + 1) % w))]!) *
          strength +
        grain();
      const ny =
        (heights[4 * (((y + 1) % h) * w + x)]! - heights[4 * (((y + h - 1) % h) * w + x)]!) *
          strength +
        grain();
      const k = 127.5 / Math.sqrt(1 + nx * nx + ny * ny);
      out[i] = 127.5 + k * nx;
      out[i + 1] = 127.5 + k * ny;
      out[i + 2] = 127.5 + k;
      out[i + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function maps(
  map: T.CanvasTexture,
  roughnessMap: T.CanvasTexture,
  normalMap: T.CanvasTexture,
): PbrMapSet {
  return { map: retain(map), roughnessMap: retain(roughnessMap), normalMap: retain(normalMap) };
}

// All three layers use the same world-to-UV transform, including the boundaries
// of the glazed cryogenic floor. Nothing sits above spills or the glass debris.
export function buildPorcelainFloorMaps(level: LevelDefinition): PbrMapSet {
  const cached = floors.get(level);
  if (cached) return cached;
  const room = roomSize(level);
  const gallery = level.lab?.architecture === "radial-hub";
  const kiln = level.lab?.architecture === "split-kiln";
  const clean = level.lab?.architecture === "cleanroom-suite";
  const w = 2048;
  const h = 1536;

  // Warm porcelain with a fine grain and a narrow, darker joint
  const dc = document.createElement("canvas");
  dc.width = w;
  dc.height = h;
  const dctx = dc.getContext("2d")!;
  dctx.translate(w / 2, h / 2);
  dctx.scale(w / room.width, h / room.depth);

  dctx.fillStyle = "#99988f";
  dctx.fillRect(-9, -6, 18, 12);

  for (let i = -9; i < 9; i++) {
    for (let j = -6; j < 6; j++) {
      const n = Math.sin(37 * i + 59 * j) * 2.6 + Math.cos(19 * i - 23 * j) * 1.4;
      const base = gallery ? 178 : clean ? 222 : kiln ? 184 : 213;
      const r = Math.round(base + n);
      const g = Math.round(base + n + (clean ? 5 : -2));
      const b = Math.round(base + n + (clean ? 7 : gallery ? -5 : -9));
      dctx.fillStyle = `rgb(${r},${g},${b})`;
      dctx.fillRect(i + 0.005, j + 0.005, 0.99, 0.99);
      // Subtle ceramic micro-mottle
      dctx.fillStyle = "rgba(255,255,255,0.22)";
      dctx.fillRect(i + 0.012, j + 0.012, 0.976, 0.01);
    }
  }

  // Refractory slabs with staggered expansion joints on the west, and
  // glazed slate with fine condensation along the east expansion seams.
  if (kiln) {
    dctx.fillStyle = "#786f65";
    dctx.fillRect(-room.width / 2, -6, room.width / 2 - 0.55, 12);
    for (let j = -10; j < 10; j++)
      for (let i = 0; i < 7; i++) {
        const x = -0.55 - i * 1.2;
        const n = 166 + Math.round(7 * Math.sin(i * 14 + j * 41));
        dctx.fillStyle = `rgb(${n},${n - 13},${n - 27})`;
        dctx.fillRect(x - 1.193, j * 0.6 + 0.006 + (i % 2) * 0.3, 1.186, 0.588);
      }
    for (const zone of level.iceZones ?? []) {
      const width = zone.maxX - zone.minX,
        depth = zone.maxY - zone.minY;
      const frost = dctx.createRadialGradient(2.5, 0, 0.2, 2.5, 0, 3.2);
      frost.addColorStop(0, "#879ba3");
      frost.addColorStop(0.68, "#adbec4");
      frost.addColorStop(1, "#d2dadc");
      dctx.fillStyle = frost;
      dctx.fillRect(zone.minX, zone.minY, width, depth);
      dctx.strokeStyle = "#697d8655";
      dctx.lineWidth = 0.012;
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 5; j++)
          dctx.strokeRect(
            zone.minX + (width * i) / 4,
            zone.minY + (depth * j) / 5,
            width / 4,
            depth / 5,
          );
    }
  }
  dctx.save();
  dctx.resetTransform();
  dctx.globalAlpha = kiln ? 0.062 : gallery ? 0.072 : 0.029;
  dctx.fillStyle = dctx.createPattern(floorGrain(), "repeat")!;
  dctx.fillRect(0, 0, w, h);
  dctx.restore();
  if (gallery) {
    dctx.fillStyle = speckles(dctx, ["#65594955", "#e7eadb99", "#76797866", "#bfab8388"], 260, 2);
    dctx.fillRect(-9, -6, 18, 12);
  }

  // Contact ambient occlusion under benches & work islands
  for (const bench of level.lab?.benches ?? []) {
    dctx.save();
    dctx.translate(bench.x, bench.z);
    dctx.rotate(-(bench.angle ?? 0));
    contactShade(dctx, -bench.w / 2 + 0.1, -bench.d / 2 + 0.1, bench.w - 0.2, bench.d - 0.2, 0.65);
    dctx.restore();
  }

  // 2. Roughness & normal maps (1024x768 for crisp grout relief + realistic glazed ceramic reflection)
  const rc = document.createElement("canvas");
  rc.width = 1024;
  rc.height = 768;
  const rctx = rc.getContext("2d")!;
  rctx.translate(512, 384);
  rctx.scale(1024 / room.width, 768 / room.depth);
  rctx.fillStyle = "rgb(225,225,225)"; // Matte recessed grout (roughness ~0.88)
  rctx.fillRect(-9, -6, 18, 12);

  const bc = document.createElement("canvas");
  bc.width = 1024;
  bc.height = 768;
  const bctx = bc.getContext("2d")!;
  bctx.translate(512, 384);
  bctx.scale(1024 / room.width, 768 / room.depth);
  bctx.fillStyle = "rgb(30,30,30)"; // Recessed grout trench
  bctx.fillRect(-9, -6, 18, 12);

  for (let i = -9; i < 9; i++) {
    for (let j = -6; j < 6; j++) {
      const rv = Math.round(64 + Math.sin(41 * i + 29 * j) * 14); // Satin ceramic ~0.25 roughness
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(i + 0.006, j + 0.006, 0.988, 0.988);

      bctx.fillStyle = "rgb(228,228,228)";
      bctx.fillRect(i + 0.007, j + 0.007, 0.986, 0.986);
    }
  }

  if (kiln) {
    rctx.fillStyle = "#b7b7b7";
    rctx.fillRect(-9, -6, 8.45, 12);
    bctx.fillStyle = "#555";
    bctx.fillRect(-9, -6, 8.45, 12);
    bctx.fillStyle = "#ddd";
    for (let j = -10; j < 10; j++)
      for (let i = 0; i < 7; i++)
        bctx.fillRect(-0.55 - i * 1.2 - 1.193, j * 0.6 + 0.006 + (i % 2) * 0.3, 1.186, 0.588);
    for (const zone of level.iceZones ?? []) {
      const width = zone.maxX - zone.minX,
        depth = zone.maxY - zone.minY;
      rctx.fillStyle = "#343434";
      rctx.fillRect(zone.minX, zone.minY, width, depth);
      bctx.fillStyle = "#ddd";
      bctx.fillRect(zone.minX, zone.minY, width, depth);
      bctx.strokeStyle = "#999";
      bctx.lineWidth = 0.014;
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 5; j++)
          bctx.strokeRect(
            zone.minX + (width * i) / 4,
            zone.minY + (depth * j) / 5,
            width / 4,
            depth / 5,
          );
      rctx.fillStyle = speckles(rctx, ["#9999996b"], 1350, 1.1);
      rctx.fillRect(zone.minX, zone.minY, width, depth);
    }
  }
  const map = new T.CanvasTexture(dc);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 16;

  const roughnessMap = new T.CanvasTexture(rc);
  roughnessMap.anisotropy = 16;

  const normalMap = new T.CanvasTexture(relief(bc, 0.00155));
  normalMap.anisotropy = 16;

  const result = maps(map, roughnessMap, normalMap);
  floors.set(level, result);
  return result;
}

/** Realistic dark charcoal laboratory epoxy resin countertop with mineral micro-speckle & subtle gloss. */
export function buildEpoxyCounterMaps(): PbrMapSet {
  if (epoxy) return epoxy;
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
    dImg.data[i] = base;
    dImg.data[i + 1] = base + 2;
    dImg.data[i + 2] = base + 5;
    dImg.data[i + 3] = 255;

    const rough = Math.round(103 + n * 34 - fleck * 0.6); // ~0.40..0.54 satin resin under task lights
    rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rough;
    rImg.data[i + 3] = 255;

    const bump = Math.round(120 + n * 28 + fleck);
    bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = bump;
    bImg.data[i + 3] = 255;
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
  const normalMap = setup(relief(bc, 0.00115), false);
  return (epoxy = maps(map, roughnessMap, normalMap));
}

// Static light falloff at the wall intersections, under the storage run
// and at the back of the worktop. Coordinates are in metres.
export function buildWallLightMap() {
  if (wall) return wall;
  const c = document.createElement("canvas");
  c.width = 768;
  c.height = 384;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.scale(c.width / 10.7, c.height / 4);
  ctx.translate(5.35, 0);
  const shade = (x: number, h: number, w: number, d: number) =>
    contactShade(ctx, x, 3.95 - h - d, w, d, 0.72);
  shade(-5.35, 0, 10.7, 0.985);
  shade(-5.35, 3.92, 10.7, 0.12);
  shade(-1.84, 2.19, 3.68, 0.71);
  shade(-5.35, 3.21, 10.7, 0.084);
  for (const side of [-1, 1]) {
    shade(1.76 * side - 0.64, 1.68, 1.28, 0.023);
    shade(side * 5.18 - 0.12, 0, 0.24, 4);
  }
  const texture = new T.CanvasTexture(c);
  texture.colorSpace = T.SRGBColorSpace;
  return (wall = retain(texture));
}
