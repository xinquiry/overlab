import { CAMPUS_IMAGES, CHARACTER_SPRITES, ITEM_IMAGES, ROOM_IMAGES } from "../content/assets.ts";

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

  getItemImage(key: string): HTMLImageElement | undefined {
    const url = ITEM_IMAGES[key];
    return url ? this.getImage(url) : undefined;
  }

  async preloadUrls(
    urls: readonly string[],
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<void> {
    const unique = Array.from(new Set(urls.filter(Boolean)));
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

  async preloadCore(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    const urls = [
      ...Object.values(CAMPUS_IMAGES),
      CHARACTER_SPRITES.catIdle,
      CHARACTER_SPRITES.catLifting,
      ...Object.values(ITEM_IMAGES),
    ];
    await this.preloadUrls(urls, onProgress);
  }

  async preloadRoom(roomArtKey: string): Promise<void> {
    const url = ROOM_IMAGES[roomArtKey];
    if (!url) return;
    await this.preloadUrls([url]);
  }
}
