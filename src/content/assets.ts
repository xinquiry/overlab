import firUrl from "../assets/campus/fir.webp";
import terrainUrl from "../assets/campus/terrain.webp";
import skyUrl from "../assets/campus/sky.webp";
import catIdleUrl from "../assets/characters/cat-idle.webp";
import catLiftingUrl from "../assets/characters/cat-lifting.webp";
import clearUrl from "../assets/items/clear.webp";
import filterUrl from "../assets/items/filter.webp";
import grayUrl from "../assets/items/gray.webp";
import lemonUrl from "../assets/items/lemon.webp";
import mixerUrl from "../assets/items/mixer.webp";
import mudUrl from "../assets/items/mud.webp";
import purpleUrl from "../assets/items/purple.webp";
import roseUrl from "../assets/items/rose.webp";
import saltUrl from "../assets/items/salt.webp";
import starUrl from "../assets/items/star.webp";
import stoveUrl from "../assets/items/stove.webp";
import chem11RoomUrl from "../assets/rooms/chem-1-1.webp";
import chem12RoomUrl from "../assets/rooms/chem-1-2.webp";

export const CAMPUS_IMAGES = { sky: skyUrl, terrain: terrainUrl, fir: firUrl };

export const ITEM_IMAGES: Record<string, string> = {
  mud: mudUrl,
  purple: purpleUrl,
  lemon: lemonUrl,
  filter: filterUrl,
  stove: stoveUrl,
  mixer: mixerUrl,
  clear: clearUrl,
  salt: saltUrl,
  rose: roseUrl,
  star: starUrl,
  gray: grayUrl,
  ...Object.fromEntries(
    Object.entries(
      import.meta.glob<string>("../assets/items/*.svg", {
        eager: true,
        import: "default",
        query: "?url",
      }),
    ).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -4), url]),
  ),
};

export const CHARACTER_SPRITES = {
  catIdle: catIdleUrl,
  catLifting: catLiftingUrl,
} as const;

export const ROOM_IMAGES: Record<string, string> = {
  "chem-1-1": chem11RoomUrl,
  "chem-1-2": chem12RoomUrl,
};

export const SVG_PATHS: Record<string, string> = {
  switch: '<path d="M3 7h18l-4-4M21 17H3l4 4" stroke-width="2.5"/>',
  clock:
    '<path fill="#ffc340" d="M9 2h6v4H9z"/><circle cx="12" cy="13" r="9.8" fill="#ff7448" stroke-width="1.6"/><circle cx="12" cy="13" r="7.2" fill="#fffdf1" stroke="none"/><path d="M12 8v5l3.5 1.7" stroke-width="1.7"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="5"/>',
  play: '<path fill="currentColor" d="M6 4.5Q6 2 8.5 3.5L21 12 8.5 20.5Q6 22 6 19Z"/>',
  sound:
    '<path fill="currentColor" d="M3 9h4l5-5v16l-5-5H3z"/><path d="M16 8q3 4 0 8m3-11q6 7 0 14"/>',
  mute: '<path fill="currentColor" d="M3 9h4l5-5v16l-5-5H3z"/><path d="m16 9 6 6m0-6-6 6"/>',
  mouse: '<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 7v3"/>',
  book: '<path d="M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15"/>',
  arrow: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  plus: '<path d="M4 12h16M12 4v16"/>',
  trash: '<path d="M3 6h18M6 6l1 15h10l1-15M10 10v7m4-7v7M9 5V3h6v2"/>',
  tray: '<path d="M3 11h5l2 4h4l2-4h5v9H3zM12 2v8m-4-4 4 4 4-4"/>',
  check: '<path d="m3 12 6 6L21 6" stroke-width="4"/>',
  pin: '<path d="M8 3h8v8h5l-9 10-9-10h5Z"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  redo: '<path d="M4 10A8.5 8.5 0 1 1 6 18M4 4v6h6"/>',
  map: '<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20Z"/><path d="M9 4v13.5M15 6.5V20"/>',
  flame:
    '<path fill="#ff7338" stroke="#8a2210" d="M12 2c1 4 6 6 6 12a6 6 0 1 1-12 0c0-3 2-5 3-7 0 2 1 3 2 3 0-3 0-5 1-8Z"/>',
  extinguisher:
    '<rect x="7" y="7" width="10" height="14" rx="4"/><path d="M9 7V4h6v3M15 5h4l2 4"/>',
  users:
    '<circle cx="9" cy="8" r="3.5"/><path d="M3 19c0-3 2.5-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14c2.8 0 5 1.6 5 4.5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  warning: '<path d="M12 3 2 20h20Z"/><path d="M12 10v4M12 17h.01"/>',
  wardrobe: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 3v18M9 11v2M15 11v2"/>',
};
