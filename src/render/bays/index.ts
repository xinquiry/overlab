import type { BayPresetId } from "../../engine/types.ts";
import { BIO_BAY_PLUGIN } from "./bioBay.ts";
import { INORGANIC_BAY_PLUGIN } from "./inorganicBay.ts";
import { ORGANIC_BAY_PLUGIN } from "./organicBay.ts";
import { ROBOT_BAY_PLUGIN } from "./robotBay.ts";
import type { BayRenderPlugin } from "./types.ts";

export const BAY_PLUGINS: Record<BayPresetId, BayRenderPlugin> = {
  organic: ORGANIC_BAY_PLUGIN,
  inorganic: INORGANIC_BAY_PLUGIN,
  bio: BIO_BAY_PLUGIN,
  robot: ROBOT_BAY_PLUGIN,
};

export function getBayPlugin(preset: BayPresetId): BayRenderPlugin {
  return BAY_PLUGINS[preset];
}
