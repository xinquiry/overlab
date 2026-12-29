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

export function eyeIcon(): string {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2.5 12s3.6-6.5 9.5-6.5S21.5 12 21.5 12s-3.6 6.5-9.5 6.5S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>`;
}

export function eyeOffIcon(): string {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9.9 5.2A10.2 10.2 0 0 1 12 5c5.5 0 9.2 6.2 9.5 6.8a16.5 16.5 0 0 1-3.3 4.1M6.6 6.7C4.2 8.2 2.7 11.4 2.5 12c.3.6 4 6.8 9.5 6.8 1.5 0 2.9-.4 4.1-1"/><path d="M14.1 14.1a3 3 0 0 1-4.2-4.2"/><path d="m3 3 18 18"/></svg>`;
}

export function cameraIcon(): string {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-2h5.2l1.3 2h1.6A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-9Z"/><circle cx="12" cy="13" r="3.4"/></svg>`;
}

export function chevronIcon(): string {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>`;
}

export function formatTime(seconds: number): string {
  const n = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
}

export function formatRmb(amount: number): string {
  const n = Math.max(0, Math.round(amount));
  return `¥${n.toLocaleString("zh-CN")}`;
}

export function formatRmbCompact(amount: number): string {
  const n = Math.max(0, Math.round(amount));
  if (n >= 100_000_000) {
    return `¥${(n / 100_000_000).toFixed(2).replace(/\.?0+$/, "")}亿`;
  }
  if (n >= 10_000) {
    const wan = n / 10_000;
    return `¥${wan >= 100 ? Math.round(wan) : wan.toFixed(1).replace(/\.0$/, "")}万`;
  }
  return `¥${n.toLocaleString("zh-CN")}`;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function alertStarsHtml(level: number): string {
  const clamped = Math.max(0, Math.min(5, Math.floor(level)));
  const isDanger = clamped >= 3;
  return [1, 2, 3, 4, 5]
    .map((idx) => {
      const cls = idx <= clamped ? (isDanger ? "on danger" : "on") : "";
      return svgIcon("star").replace("<svg ", `<svg class="${cls}" `);
    })
    .join("");
}
