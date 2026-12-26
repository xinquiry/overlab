import { ITEM_IMAGES } from "../content/assets.ts";

export class AssetCache {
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
}
