import { ITEM_IMAGES, SVG_PATHS } from "../content/assets.ts";

export function itemImg(key: string, cls = ""): string {
  const src = ITEM_IMAGES[key];
  if (!src) return "";
  return `<img draggable="false" alt="" class="${cls}" src="${src}">`;
}

export function svgIcon(name: string): string {
  const path = SVG_PATHS[name] ?? "";
  return `<svg aria-hidden="true" viewBox="0 0 24 24">${path}</svg>`;
}

export function formatTime(seconds: number): string {
  const n = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
}
