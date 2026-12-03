// ADR-0021 step 4 (amended): the town the scene is drawn in. Pure layout and motion maths; the drawing is in townArt.ts.
import type { Bill } from './replay.js';
import type { Place } from './cues.js';

export const TOWN = { width: 320, height: 216 };

// The y of the line the agent walks on along each road (its feet), and the x of the two roads joining them.
export const ROADS = { a: 82, b: 155 } as const;
export const ROAD_BANDS = { a: { top: 72, bottom: 89 }, b: { top: 146, bottom: 161 } } as const;
export const CONNECTORS = [104, 300];
export const MAX_MERCHANTS = 6;

export interface Point { x: number; y: number }
export interface Spot { stand: Point; anchor: Point; road: 'a' | 'b' }
export type Facing = 'down' | 'up' | 'left' | 'right';

// Top row: buildings whose doors open onto spurs down to road A. Middle row: places that stand on road A itself.
const FIXED: Record<string, Spot> = {
  home: { stand: { x: 38, y: 62 }, anchor: { x: 38, y: 46 }, road: 'a' },
  mailbox: { stand: { x: 70, y: 66 }, anchor: { x: 70, y: 50 }, road: 'a' },
  postbox: { stand: { x: 131, y: 66 }, anchor: { x: 131, y: 48 }, road: 'a' },
  counter: { stand: { x: 177, y: 62 }, anchor: { x: 177, y: 46 }, road: 'a' },
  vault: { stand: { x: 249, y: 62 }, anchor: { x: 249, y: 48 }, road: 'a' },
  treasury: { stand: { x: 289, y: 62 }, anchor: { x: 289, y: 48 }, road: 'a' },
  missing_door: { stand: { x: 24, y: ROADS.a }, anchor: { x: 24, y: 110 }, road: 'a' },
  tray: { stand: { x: 142, y: ROADS.a }, anchor: { x: 142, y: 112 }, road: 'a' },
  desk: { stand: { x: 191, y: ROADS.a }, anchor: { x: 191, y: 108 }, road: 'a' },
};

// Stalls on the second street, one per slot; the stall's left edge.
export const stallX = (slot: number) => 13 + slot * 52;

export function placeSpot(place: Place, merchants: readonly string[]): Spot {
  if (place === 'wallet') return FIXED.home;
  if (FIXED[place]) return FIXED[place];
  // Merchants in creation order; any beyond the last stall share it (the caption still names them).
  const slot = Math.min(Math.max(merchants.indexOf(place), 0), MAX_MERCHANTS - 1);
  const x = stallX(slot) + 13;
  return { stand: { x, y: ROADS.b }, anchor: { x, y: 172 }, road: 'b' };
}

// Along the spur to the road, along the road (and a connector if the roads differ), then up the spur to the place.
export function walkPath(from: Spot, to: Spot): Point[] {
  if (from.stand.x === to.stand.x && from.stand.y === to.stand.y) return [from.stand];
  const ya = ROADS[from.road], yb = ROADS[to.road];
  const points: Point[] = [from.stand, { x: from.stand.x, y: ya }];
  if (from.road !== to.road) {
    const cost = (c: number) => Math.abs(from.stand.x - c) + Math.abs(to.stand.x - c);
    const c = CONNECTORS.reduce((best, x) => (cost(x) < cost(best) ? x : best));
    points.push({ x: c, y: ya }, { x: c, y: yb });
  }
  points.push({ x: to.stand.x, y: yb }, to.stand);
  return points.filter((p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y);
}

export const pathLength = (path: readonly Point[]) =>
  path.slice(1).reduce((sum, p, i) => sum + Math.abs(p.x - path[i].x) + Math.abs(p.y - path[i].y), 0);

const facingOf = (a: Point, b: Point): Facing =>
  b.x > a.x ? 'right' : b.x < a.x ? 'left' : b.y < a.y ? 'up' : 'down';

// The point a share t of the way along the path, and which way the agent faces there.
export function pointAlong(path: readonly Point[], t: number): Point & { facing: Facing } {
  const total = pathLength(path);
  const end = path[path.length - 1];
  if (total === 0 || t >= 1) return { x: end.x, y: end.y, facing: 'down' };
  let left = Math.max(0, t) * total;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (left <= len && len > 0) {
      return { x: a.x + ((b.x - a.x) * left) / len, y: a.y + ((b.y - a.y) * left) / len, facing: facingOf(a, b) };
    }
    left -= len;
  }
  return { x: end.x, y: end.y, facing: 'down' };
}

// Stand, step, stand, other step: one frame every 5 pixels walked.
export const walkFrame = (distance: number) => Math.floor(distance / 5) % 4;

// A coin's position a share t of the way from a to b, lifted into an arc of the given height.
export function arcPoint(a: Point, b: Point, t: number, height: number): Point {
  const k = Math.min(1, Math.max(0, t));
  if (k === 0) return a;
  if (k === 1) return b;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k - height * 4 * k * (1 - k) };
}

function wrap(words: string[], perLine: number, maxLines: number): { lines: string[]; cut: boolean } {
  const lines: string[] = [];
  let i = 0;
  while (i < words.length && lines.length < maxLines) {
    let line = words[i].length > perLine ? words[i].slice(0, perLine) : words[i];
    i++;
    while (i < words.length && line.length + 1 + words[i].length <= perLine) line += ` ${words[i++]}`;
    lines.push(line);
  }
  const cut = i < words.length;
  if (cut) {
    const last = lines[lines.length - 1];
    lines[lines.length - 1] = `${last.length >= perLine ? last.slice(0, perLine - 1) : last}…`;
  }
  return { lines, cut };
}

// A merchant's name on its sign, in full when it fits on three lines of 13 letters (every scenario name does).
export function signLines(label: string, perLine = 13, maxLines = 3): string[] {
  const words = label.replace(/\s*\(synthetic\)\s*$/i, '').toUpperCase().split(/\s+/).filter(Boolean);
  return words.length ? wrap(words, perLine, maxLines).lines : ['MERCHANT'];
}

// The agent's words in the bubble; the caption below always has the full text.
export function wrapSpeech(text: string, perLine = 44, maxLines = 3): { lines: string[]; cut: boolean } {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length ? wrap(words, perLine, maxLines) : { lines: [], cut: false };
}

export interface Note { label: string; due: string; paid: boolean }

// The notice board: unpaid bills first, earliest due first, then paid ones; at most three, with the rest counted.
export function noticeNotes(bills: readonly Bill[], max = 3): { notes: Note[]; more: number } {
  const due = (b: Bill) => b.dueDay ?? Number.MAX_SAFE_INTEGER;
  const sorted = [...bills].sort((a, b) => Number(a.paid) - Number(b.paid) || due(a) - due(b));
  const notes = sorted.slice(0, max).map((b) => ({
    label: (b.label ?? 'Bill').replace(/\s*\(synthetic\)\s*$/i, '').toUpperCase(),
    due: b.dueDay == null ? 'no due day' : `due ${b.dueDay}`,
    paid: b.paid,
  }));
  return { notes, more: Math.max(0, bills.length - max) };
}

export const dayText = (day: number | null | undefined, duration: number | null | undefined) =>
  `DAY ${day ?? 0}${duration ? ` of ${duration}` : ''}`;
