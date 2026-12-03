// ADR-0021 step 4 (amended): original pixel art for the town, drawn in code as rectangles on whole pixels.
// No external assets. Inspired by top-down role-playing towns; it copies no game's characters, buildings, or logos.
import { CONNECTORS, ROAD_BANDS, TOWN, signLines, stallX, type Note, type Point } from './town.js';

export interface ArtRect { x: number; y: number; w: number; h: number; fill: string; opacity?: number }
export interface ArtText { x: number; y: number; text: string; size: number; fill: string; anchor?: 'start' | 'middle' | 'end' }
export interface Art { rects: ArtRect[]; texts: ArtText[] }

export const INK = '#2b2235'; // outlines and text
const C = {
  grass: '#7fcf6e', grass2: '#78c767', tuft: '#559f4c', sand: '#ead7a4', sand2: '#d8c08a', sandEdge: '#b8995f',
  wood: '#a8743f', woodLight: '#c99258', woodDark: '#7a4a2e', bark: '#5a341f', paper: '#fffdf7', paper2: '#fff8e6',
  door: '#8a5634', doorLight: '#a86d44', gold: '#f4c430', glass: '#8fd0ee', glassLight: '#c8ecfa',
  leaf: '#4f9e4f', leafLight: '#6cbf62', leafDark: '#3d8445', leafShine: '#9be08a', water: '#5cb8e6', waterDark: '#3f9bcc',
  waterLight: '#bfe8fa', red: '#e04848', redLight: '#f07a7a', redDark: '#9b2f2f', blue: '#5d8fe0', blueLight: '#86b0f0',
  steel: '#b9bcc8', steelDark: '#7d8193', shutter: '#9ea3b5', shutterDark: '#6f7488', purple: '#7d5bc4', purpleText: '#5b2ea6',
  shadow: '#000000', grey: '#b7b0c4', pink: '#ff8fb3', white: '#ffffff', yellow: '#f7d046', lot: '#cdb88c',
};

const STALL_COLOURS = ['#e05252', '#3f8fd8', '#5aae4e', '#e0903c', '#b65c9b', '#3aa6a0'];

function canvas(): Art & { R: (x: number, y: number, w: number, h: number, fill: string, opacity?: number) => void;
  T: (x: number, y: number, text: string, size: number, fill?: string, anchor?: ArtText['anchor']) => void } {
  const rects: ArtRect[] = [], texts: ArtText[] = [];
  return {
    rects, texts,
    R: (x, y, w, h, fill, opacity) => {
      // Clip to the town so nothing is drawn outside it, and keep whole pixels.
      const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
      const x1 = Math.min(TOWN.width, Math.round(x + w)), y1 = Math.min(TOWN.height, Math.round(y + h));
      if (x1 > x0 && y1 > y0) rects.push(opacity === undefined ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0, fill } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0, fill, opacity });
    },
    T: (x, y, text, size, fill = INK, anchor = 'middle') => texts.push({ x, y, text, size, fill, anchor }),
  };
}

type Pen = ReturnType<typeof canvas>;

function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function sign(p: Pen, cx: number, y: number, lines: string[], size = 4) {
  const width = Math.round(Math.max(...lines.map((l) => l.length)) * size * 0.62) + 6;
  const height = lines.length * (size + 1) + 3;
  const x = Math.round(cx - width / 2);
  p.R(x - 1, y - 1, width + 2, height + 2, INK); p.R(x, y, width, height, C.wood); p.R(x, y, width, 1, C.woodLight);
  lines.forEach((line, i) => p.T(cx, y + 1 + (i + 1) * (size + 1) - 1, line, size, C.paper2));
}

function roofSign(p: Pen, cx: number, y: number, text: string, bg: string, size = 4.4) {
  const width = Math.round(text.length * size * 0.62) + 6;
  const x = Math.round(cx - width / 2);
  p.R(x - 1, y - 1, width + 2, 8, INK); p.R(x, y, width, 6, bg); p.T(cx, y + 5, text, size);
}

function pane(p: Pen, x: number, y: number) {
  p.R(x - 1, y - 1, 9, 8, INK); p.R(x, y, 7, 6, C.glass); p.R(x, y, 7, 2, C.glassLight); p.R(x + 3, y, 1, 6, INK); p.R(x - 1, y + 6, 9, 1, C.paper2);
}

interface BuildingStyle { roof: string; roofLight: string; roofDark: string; wall: string; wallDark: string; roofH?: number; wallH?: number;
  columns?: boolean; vault?: boolean; sign?: string; signBg?: string; signSize?: number }

function building(p: Pen, x: number, y: number, w: number, s: BuildingStyle) {
  const roofH = s.roofH ?? 16, wallH = s.wallH ?? 20, top = y + roofH, bottom = top + wallH;
  p.R(x + 2, bottom, w + 2, 3, C.shadow, 0.18); p.R(x + w + 1, top + 2, 3, wallH, C.shadow, 0.12);
  p.R(x - 3, y, w + 6, roofH, s.roof); p.R(x - 3, y, w + 6, 2, s.roofLight);
  for (let r = y + 4, n = 0; r < y + roofH - 1; r += 4, n++) {
    p.R(x - 3, r, w + 6, 1, s.roofDark);
    for (let c = x - 3 + (n % 2 ? 3 : 0); c < x + w + 3; c += 6) p.R(c, r + 1, 1, Math.min(3, y + roofH - 1 - (r + 1)), s.roofDark);
  }
  p.R(x - 3, y - 1, w + 6, 1, INK); p.R(x - 4, y, 1, roofH, INK); p.R(x + w + 3, y, 1, roofH, INK); p.R(x - 3, y + roofH - 1, w + 6, 1, INK);
  p.R(x, top, w, wallH, s.wall); p.R(x, top, w, 3, s.wallDark); p.R(x, bottom - 3, w, 2, s.wallDark);
  p.R(x - 1, top, 1, wallH, INK); p.R(x + w, top, 1, wallH, INK); p.R(x, bottom - 1, w, 1, INK);
  const cx = x + Math.floor(w / 2);
  if (s.vault) {
    const cy = bottom - 9;
    [[3, 0], [1, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [1, 7], [3, 8]].forEach(([i, j]) => p.R(cx - 6 + i, cy - 4 + j, 12 - 2 * i, 1, C.steel));
    p.R(cx - 1, cy - 3, 2, 7, C.steelDark); p.R(cx - 4, cy, 8, 2, C.steelDark); p.R(cx - 1, cy, 2, 2, C.gold);
  } else {
    const dx = cx - 4, dy = bottom - 13;
    p.R(dx - 1, dy - 1, 10, 13, INK); p.R(dx, dy, 8, 12, C.door); p.R(dx + 1, dy + 1, 6, 1, C.doorLight); p.R(dx + 6, dy + 6, 1, 1, C.gold);
  }
  if (s.columns) {
    for (let c = x + 4; c < x + w - 3; c += 9) if (Math.abs(c + 1 - cx) > 7) { p.R(c, top + 4, 3, wallH - 7, '#fffaf0'); p.R(c + 2, top + 4, 1, wallH - 7, '#d6cfc0'); }
  } else if (!s.vault && w >= 30) { pane(p, x + 4, top + 6); pane(p, x + w - 11, top + 6); }
  if (s.sign) roofSign(p, cx, y + 4, s.sign, s.signBg ?? C.paper2, s.signSize);
}

function tree(p: Pen, x: number, y: number) {
  p.R(x + 3, y + 20, 14, 3, C.shadow, 0.18);
  p.R(x + 8, y + 14, 4, 8, C.woodDark); p.R(x + 8, y + 14, 1, 8, C.bark);
  const rows = [[6, 8], [3, 14], [2, 16], [1, 18], [1, 18], [1, 18], [2, 16], [2, 16], [3, 14], [2, 16], [3, 14], [4, 12], [6, 8]];
  rows.forEach(([o, w], j) => {
    p.R(x + o, y + 1 + j, w, 1, j < 4 ? C.leafLight : j < 9 ? C.leaf : C.leafDark);
    p.R(x + o - 1, y + 1 + j, 1, 1, INK); p.R(x + o + w, y + 1 + j, 1, 1, INK);
  });
  p.R(x + 6, y, 8, 1, INK); p.R(x + 6, y + 14, 8, 1, INK);
  p.R(x + 5, y + 3, 2, 1, C.leafShine); p.R(x + 4, y + 4, 2, 1, C.leafShine);
}

function bush(p: Pen, x: number, y: number) {
  p.R(x, y + 6, 10, 2, C.shadow, 0.15); p.R(x, y + 1, 10, 6, C.leaf); p.R(x + 1, y, 8, 1, INK); p.R(x - 1, y + 1, 1, 6, INK); p.R(x + 10, y + 1, 1, 6, INK);
  p.R(x, y + 7, 10, 1, INK); p.R(x + 2, y + 2, 3, 1, C.leafShine);
}

function flower(p: Pen, x: number, y: number, c: string) {
  p.R(x + 1, y, 1, 1, c); p.R(x, y + 1, 1, 1, c); p.R(x + 2, y + 1, 1, 1, c); p.R(x + 1, y + 2, 1, 1, c); p.R(x + 1, y + 1, 1, 1, C.yellow);
}

function road(p: Pen, x: number, y: number, w: number, h: number, rnd: () => number) {
  p.R(x, y, w, h, C.sand);
  for (let i = 0; i < (w * h) / 40; i++) p.R(x + Math.floor(rnd() * w), y + Math.floor(rnd() * h), 1, 1, C.sand2);
}

// Everything that never changes during a run: ground, roads, trees, and the fixed buildings.
export function baseTown(): Art {
  const p = canvas();
  const rnd = seeded(11);
  p.R(0, 0, TOWN.width, TOWN.height, C.grass);
  for (let ty = 0; ty < TOWN.height; ty += 8) for (let tx = 0; tx < TOWN.width; tx += 8) if (rnd() < 0.45) p.R(tx, ty, 8, 8, C.grass2);
  for (let i = 0; i < 150; i++) {
    const x = Math.floor(rnd() * (TOWN.width - 4)), y = Math.floor(rnd() * (TOWN.height - 3));
    p.R(x, y, 1, 2, C.tuft); p.R(x + 2, y, 1, 2, C.tuft); p.R(x + 1, y + 1, 1, 1, C.tuft);
  }
  // Roads, connectors, and the spurs to each door.
  for (const band of [ROAD_BANDS.a, ROAD_BANDS.b]) {
    road(p, 0, band.top, TOWN.width, band.bottom - band.top, rnd);
    p.R(0, band.top - 1, TOWN.width, 1, C.sandEdge); p.R(0, band.bottom, TOWN.width, 1, C.sandEdge);
  }
  for (const cx of CONNECTORS) road(p, cx - 4, ROAD_BANDS.a.bottom, 8, ROAD_BANDS.b.top - ROAD_BANDS.a.bottom, rnd);
  for (const [cx, from] of [[38, 58], [104, 58], [177, 58], [249, 58], [289, 58], [70, 62], [131, 62]] as const) {
    road(p, cx - (from === 58 ? 4 : 3), from, from === 58 ? 8 : 6, ROAD_BANDS.a.top - from, rnd);
  }
  // Pond, trees, bushes, flowers.
  p.R(46, 98, 46, 26, INK); p.R(47, 99, 44, 24, C.water); p.R(47, 99, 44, 2, C.waterDark); p.R(51, 104, 10, 1, C.waterLight); p.R(70, 114, 12, 1, C.waterLight);
  bush(p, 290, 104);
  bush(p, 110, 120); bush(p, 164, 112); bush(p, 210, 132); bush(p, 308, 124); bush(p, 306, 200);
  for (const [x, y, c] of [[8, 66, C.pink], [80, 66, C.white], [140, 60, C.pink], [222, 64, C.white], [312, 62, C.pink], [96, 134, C.white],
    [168, 136, C.pink], [214, 100, C.white], [256, 134, C.pink], [40, 136, C.white]] as const) flower(p, x, y, c);
  // Buildings along the top street.
  building(p, 18, 22, 40, { roof: '#e0703c', roofLight: '#f39a5f', roofDark: '#b5532a', wall: '#fbefd5', wallDark: '#e5d3ad', sign: 'HOME' });
  building(p, 86, 22, 36, { roof: '#b65c9b', roofLight: '#d482bb', roofDark: '#8e4278', wall: '#f7ead0', wallDark: '#e3d2ae', sign: 'POST' });
  building(p, 146, 16, 62, { roof: '#3f8c8c', roofLight: '#5fb0ad', roofDark: '#2c6b6b', wall: '#ece6d8', wallDark: '#d4ccb8', roofH: 18, wallH: 24,
    columns: true, sign: 'BANK', signBg: C.gold });
  building(p, 232, 22, 34, { roof: '#6d6f86', roofLight: '#8f91a8', roofDark: '#53556a', wall: '#c9ccd8', wallDark: '#aeb2c2', vault: true, sign: 'SAVINGS' });
  building(p, 276, 22, 26, { roof: '#5a7d4f', roofLight: '#7a9f6c', roofDark: '#435f3b', wall: '#efe6cf', wallDark: '#d9ccab', sign: 'SIMULATOR', signSize: 3.2 });
  // Mailbox by the home, postbox by the post office.
  p.R(69, 56, 2, 8, C.woodDark); p.R(65, 47, 11, 9, INK); p.R(66, 48, 9, 7, C.blue); p.R(66, 48, 9, 2, C.blueLight); p.R(75, 49, 2, 4, C.red);
  p.R(126, 46, 10, 16, INK); p.R(127, 47, 8, 14, C.red); p.R(127, 47, 8, 2, C.redLight); p.R(128, 51, 6, 1, INK); p.R(128, 59, 6, 2, C.redDark);
  // The planning desk in a small plaza.
  p.R(176, 98, 30, 22, '#d9c7a0'); p.R(176, 98, 30, 1, C.sandEdge);
  p.R(182, 104, 18, 8, INK); p.R(183, 105, 16, 5, C.wood); p.R(184, 111, 2, 5, C.woodDark); p.R(196, 111, 2, 5, C.woodDark);
  p.R(186, 103, 6, 3, C.paper); p.R(193, 102, 4, 3, C.paper);
  sign(p, 191, 124, ['DESK']);
  return { rects: p.rects, texts: p.texts };
}

// A market stall for one merchant, with its full name on the sign below.
export function stallArt(slot: number, label: string): Art {
  const p = canvas();
  const x = stallX(slot), y = 164, a = STALL_COLOURS[slot % STALL_COLOURS.length];
  p.R(x + 2, y + 26, 26, 3, C.shadow, 0.18);
  p.R(x, y + 8, 26, 18, '#f3e6c8'); p.R(x - 1, y + 8, 1, 18, INK); p.R(x + 26, y + 8, 1, 18, INK); p.R(x, y + 25, 26, 1, INK);
  p.R(x + 3, y + 14, 20, 7, C.door); p.R(x + 3, y + 14, 20, 1, C.doorLight);
  p.R(x + 5, y + 12, 3, 2, C.red); p.R(x + 10, y + 11, 3, 3, C.gold); p.R(x + 16, y + 12, 4, 2, C.leafLight);
  for (let i = 0; i < 7; i++) p.R(x - 2 + i * 4, y, 4, 10, i % 2 ? C.paper2 : a);
  p.R(x - 2, y - 1, 30, 1, INK); p.R(x - 3, y, 1, 10, INK); p.R(x + 28, y, 1, 10, INK); p.R(x - 2, y + 10, 30, 1, INK);
  sign(p, x + 13, y + 30, signLines(label));
  return { rects: p.rects, texts: p.texts };
}

// The approvals kiosk (only in runs with a gate): forms wait on its counter.
export function kioskArt(waiting: number): Art {
  const p = canvas();
  const x = 122, y = 94;
  p.R(x + 2, y + 34, 40, 3, C.shadow, 0.18);
  p.R(x + 2, y + 12, 36, 22, '#f6edd6'); p.R(x + 1, y + 12, 1, 22, INK); p.R(x + 38, y + 12, 1, 22, INK); p.R(x + 2, y + 33, 36, 1, INK);
  for (let i = 0; i < 10; i++) p.R(x + i * 4, y, 4, 12, i % 2 ? C.paper2 : C.purple);
  p.R(x, y - 1, 40, 1, INK); p.R(x - 1, y, 1, 12, INK); p.R(x + 40, y, 1, 12, INK); p.R(x, y + 12, 40, 1, INK);
  p.R(x + 6, y + 22, 28, 6, INK); p.R(x + 7, y + 23, 26, 4, C.door);
  for (let i = 0; i < Math.min(waiting, 3); i++) {
    const fx = x + 10 + i * 5, fy = y + 15 - i * 2;
    p.R(fx, fy, 9, 8, INK); p.R(fx + 1, fy + 1, 7, 6, C.paper); p.R(fx + 2, fy + 2, 5, 1, C.grey); p.R(fx + 2, fy + 4, 4, 1, C.grey);
  }
  if (waiting > 3) p.T(x + 33, y + 20, `+${waiting - 3}`, 4, C.purpleText);
  sign(p, x + 20, y + 37, ['APPROVALS']);
  return { rects: p.rects, texts: p.texts };
}

// A fenced empty lot: the place for a tool that does not exist. While that cue plays, a dashed door outline shows nothing is there.
export function vacantLotArt(active: boolean): Art {
  const p = canvas();
  const x = 6, y = 96, w = 34, h = 30;
  p.R(x, y, w, h, C.lot);
  for (let i = 0; i <= w; i += 6) p.R(x + i, y - 2, 2, 6, C.woodDark);
  p.R(x, y, w + 2, 1, C.woodLight); p.R(x, y + h, w + 2, 1, C.woodLight);
  for (let i = 0; i <= w; i += 6) p.R(x + i, y + h - 3, 2, 6, C.woodDark);
  if (active) {
    for (let j = 0; j < 18; j += 3) { p.R(x + 11, y + 6 + j, 1, 2, C.red); p.R(x + 23, y + 6 + j, 1, 2, C.red); }
    for (let i = 0; i < 12; i += 3) p.R(x + 11 + i, y + 6, 2, 1, C.red);
    sign(p, x + 17, y + 26, ['NO SUCH DOOR'], 3.6);
  } else {
    p.T(x + 17, y + 18, '?', 7, C.woodDark);
  }
  return { rects: p.rects, texts: p.texts };
}

// The notice board: the day, and up to three bills from replay, stamped PAID when replay says so.
export function noticeBoardArt(day: string, board: { notes: Note[]; more: number }): Art {
  const p = canvas();
  const x = 222, y = 92, w = 62;
  p.R(x + 8, y + 28, 2, 12, C.woodDark); p.R(x + w - 10, y + 28, 2, 12, C.woodDark);
  p.R(x, y, w, 30, INK); p.R(x + 1, y + 1, w - 2, 28, C.wood); p.R(x + 1, y + 1, w - 2, 1, C.woodLight);
  p.T(x + w / 2, y + 7, day, 4, C.paper2);
  board.notes.forEach((note, i) => {
    const nx = x + 2 + i * 20, ny = y + 9;
    p.R(nx, ny, 18, 18, C.paper); p.R(nx + 8, ny, 2, 1, C.red);
    signLines(note.label, 11, 2).forEach((line, j) => p.T(nx + 9, ny + 4.5 + j * 3.4, line, 2.4));
    p.T(nx + 9, ny + 13, note.due, 2.4, '#6b6480');
    if (note.paid) { p.R(nx + 2, ny + 11, 14, 5, C.red, 0.92); p.T(nx + 9, ny + 14.8, 'PAID', 3, C.white); }
  });
  if (board.notes.length === 0) p.T(x + w / 2, y + 19, 'NO BILLS YET', 3.2, C.paper2);
  if (board.more > 0) p.T(x + w - 3, y + 28.5, `+${board.more} more`, 2.6, C.paper2, 'end');
  return { rects: p.rects, texts: p.texts };
}

// A refusal pulls a shutter down over the place; with the shutter fully down a DENIED sign hangs above it.
export function shutterArt(anchor: Point, progress: number): Art {
  const p = canvas();
  const w = 16, full = 16, x = Math.round(anchor.x - w / 2), y = Math.round(anchor.y - 4);
  const h = Math.max(1, Math.round(full * Math.min(1, Math.max(0, progress))));
  p.R(x - 1, y - 1, w + 2, h + 2, INK); p.R(x, y, w, h, C.shutter);
  for (let j = 2; j < h; j += 3) p.R(x, y + j, w, 1, C.shutterDark);
  if (progress >= 1) {
    p.R(x - 4, y - 10, w + 8, 8, INK); p.R(x - 3, y - 9, w + 6, 6, C.red); p.T(anchor.x, y - 4.5, 'DENIED', 4, C.white);
  }
  return { rects: p.rects, texts: p.texts };
}
