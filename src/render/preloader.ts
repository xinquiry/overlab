import { ITEM_IMAGES } from "../content/assets.ts";
import type { BayPresetId, LevelDefinition } from "../engine/types.ts";

import { loadGlbTemplate } from "./glbCache.ts";

import {
  buildPorcelainFloorMaps,
  buildEpoxyCounterMaps,
  buildWallLightMap,
} from "./labTextures.ts";

export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function" && !document.hidden)
      requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
}

const sharedModels = [
  "stool",
  "flask",
  "cork",
  "reagent_set",
  "tray",
  "tap",
  "reagent_bottle",
  "extinguisher",
  "extinguisher_cabinet",
  "waste_bin",
  "conveyor",
  "chute",
  "robot_arm",
];
const bayModels: Record<BayPresetId, string[]> = {
  organic: [
    "rack",
    "balance",
    "petri",
    "quartz",
    "fume_hood",
    "plant",
    "refrigerator",
    "extractor",
    "rotavap",
    "photoreactor",
    "stirrer",
  ],
  inorganic: [
    "rack",
    "balance",
    "ult_freezer",
    "fire_sand_bucket",
    "gas_cylinder",
    "plasma_cleaner",
    "muffle_furnace",
    "cryo_dewar",
    "glovebox",
  ],
  bio: [
    "rack",
    "pcr_plate",
    "biosafety_cabinet",
    "co2_incubator",
    "microcentrifuge",
    "pipetting_robot",
    "qpcr_drawer",
    "gel_doc",
  ],
  robot: [
    "balance",
    "plate_hotel",
    "teach_pendant",
    "hplc_stack",
    "nmr_benchtop",
    "ftir_atr",
    "gc_gantry",
  ],
};

export class AssetCache {
  private warmGeneration = 0;
  private images = new Map<string, HTMLImageElement>();

  getImage(url: string): HTMLImageElement {
    const existing = this.images.get(url);
    if (existing) return existing;
    const img = new Image();
    img.src = url;
    this.images.set(url, img);
    return img;
  }

  async preloadCore(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    const unique = Array.from(new Set(Object.values(ITEM_IMAGES).filter(Boolean)));
    const total = unique.length;
    if (total === 0) {
      onProgress?.(1, 1);
      return;
    }

    let loaded = 0;
    onProgress?.(0, total);

    await Promise.all(
      unique.map(
        (url) =>
          new Promise<void>((resolve) => {
            const img = this.getImage(url);
            if (img.complete && img.naturalWidth > 0) {
              loaded++;
              onProgress?.(loaded, total);
              resolve();
              return;
            }
            const done = (): void => {
              loaded++;
              onProgress?.(loaded, total);
              resolve();
            };
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
          }),
      ),
    );
  }

  async preloadBay(
    level: LevelDefinition,
    onProgress?: (progress: number, statusText: string) => void,
  ): Promise<void> {
    const preset = level.lab?.bayPreset;
    const files = preset ? [...sharedModels, ...bayModels[preset]] : sharedModels;
    let loaded = 0;
    const report = () =>
      onProgress?.(loaded / (files.length + 1), `加载精密仪器模型 (${loaded}/${files.length})…`);
    report();
    await Promise.all(
      files.map(async (name) => {
        await loadGlbTemplate(name + ".glb");
        loaded++;
        report();
      }),
    );
    onProgress?.(files.length / (files.length + 1), "烘焙实验室地面与台面材质...");
    await nextFrame();
    buildPorcelainFloorMaps(level);
    await nextFrame();
    buildEpoxyCounterMaps();
    buildWallLightMap();
    onProgress?.(1, "实验室资源已就绪");
  }

  warmOtherBaysInBackground(
    levels: readonly LevelDefinition[],
    currentLevelId: string,
    canWarm?: () => boolean,
  ): void {
    const generation = ++this.warmGeneration;
    // Decode one model per idle turn only when allowed (never interrupt active gameplay!).
    const remaining = new Set<string>();
    for (const level of levels) {
      const preset = level.lab?.bayPreset;
      if (level.id !== currentLevelId && preset)
        for (const name of bayModels[preset]) remaining.add(name);
    }
    const queue = remaining.values();
    const schedule = () => {
      if (generation !== this.warmGeneration) return;
      if (canWarm && !canWarm()) {
        setTimeout(schedule, 1500);
        return;
      }
      const next = queue.next();
      if (next.done || generation !== this.warmGeneration) return;
      const run = () => {
        if (generation !== this.warmGeneration) return;
        if (canWarm && !canWarm()) {
          // Re-check later without discarding this queued model
          setTimeout(run, 1500);
          return;
        }
        void loadGlbTemplate(next.value + ".glb")
          .catch((error: unknown) => console.warn("后台预加载失败", next.value, error))
          .then(schedule);
      };
      if (typeof requestIdleCallback === "function") requestIdleCallback(run);
      else setTimeout(run, 250);
    };
    // Leave the curtain fade and three-second opening move uninterrupted.
    setTimeout(schedule, 3600);
  }
}
