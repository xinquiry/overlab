import type { BayPresetId } from "../../engine/types.ts";
import type { BayRenderPlugin } from "./types.ts";
import { ORGANIC_BAY_PLUGIN } from "./organicBay.ts";

export const BAY_PLUGINS: Partial<Record<BayPresetId, BayRenderPlugin>> = {
  organic: ORGANIC_BAY_PLUGIN,
};

export function getBayPlugin(preset: BayPresetId): BayRenderPlugin | undefined {
  return BAY_PLUGINS[preset];
}
