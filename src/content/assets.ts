export const ITEM_IMAGES: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../assets/items/*.svg", {
      eager: true,
      import: "default",
      query: "?url",
    }),
  ).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -4), url]),
);

export const SVG_PATHS: Record<string, string> = {
  switch: '<path d="M3 7h18l-4-4M21 17H3l4 4" stroke-width="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  pause: '<path d="M8.5 5.5v13m7-13v13" stroke-width="2.6"/>',
  play: '<path fill="currentColor" stroke="none" d="M7 5.2c0-1.1 1.2-1.8 2.1-1.2l10.6 6.8c.9.6.9 1.8 0 2.4L9.1 20c-.9.6-2.1-.1-2.1-1.2V5.2Z"/>',
  sound:
    '<path fill="currentColor" stroke="none" d="M3 9.5h4l4.8-4.5v14L7 14.5H3v-5Z"/><path d="M15.8 8.5a5 5 0 0 1 0 7m2.8-9.8a8.5 8.5 0 0 1 0 12.6"/>',
  mute: '<path fill="currentColor" stroke="none" d="M3 9.5h4l4.8-4.5v14L7 14.5H3v-5Z"/><path d="m16 9 5.5 6m0-6-5.5 6"/>',
  book: '<path d="M12 6.2C9.6 4.6 6.2 4.2 3 5.2v13.6c3.2-1 6.6-.6 9 1 2.4-1.6 5.8-2 9-1V5.2c-3.2-1-6.6-.6-9 1Zm0 0v13.6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  trash: '<path d="M4 6h16M7 6l1 14h8l1-14M10 10v6m4-6v6M9 6V4h6v2"/>',
  tray: '<path d="M3 12h5l2 3.5h4l2-3.5h5v7.5H3V12ZM12 3v7m-3.5-3.5L12 10l3.5-3.5"/>',
  check: '<path d="m4.5 12.5 5 5 10-11" stroke-width="2.6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  redo: '<path d="M4.5 10a8 8 0 1 1 2 7.5M4.5 4.5V10H10"/>',
  flame:
    '<path fill="currentColor" stroke="none" d="M12.3 2.5c.9 3.6 5.2 5.4 5.2 10.7a5.5 5.5 0 1 1-11 0c0-2.7 1.6-4.7 2.6-6.2.1 1.7 1 2.6 1.8 2.6-.1-2.5.3-4.6 1.4-7.1Z"/>',
  extinguisher:
    '<rect x="7" y="7.5" width="9.5" height="13" rx="3.5"/><path d="M9.5 7.5V4.5h4.5v3M14 5.5h4l2 3.5"/>',
  users:
    '<circle cx="9" cy="8.2" r="3.2"/><path d="M3.5 19c0-2.8 2.4-4.8 5.5-4.8s5.5 2 5.5 4.8"/><circle cx="16.8" cy="9.2" r="2.3"/><path d="M16 14.2c2.5 0 4.5 1.5 4.5 4.3"/>',
  star: '<path fill="currentColor" stroke="none" d="m12 2.4 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.2l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L12 2.4Z"/>',
  helmet:
    '<path d="M5 13a7 7 0 0 1 14 0v3.5a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 16.5V13Z"/><rect x="7.5" y="10" width="9" height="4.5" rx="2"/>',
  warning: '<path d="M12 3.2 2.5 19.5h19L12 3.2Z"/><path d="M12 9.5v4.5M12 16.8h.01"/>',
};
