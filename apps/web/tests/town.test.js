import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  TOWN, ROADS, CONNECTORS, MAX_MERCHANTS, placeSpot, walkPath, pathLength, pointAlong, walkFrame, arcPoint,
  signLines, wrapSpeech, noticeNotes, dayText,
} from '../build-test/lib/town.js';
import { baseTown, stallArt, kioskArt, vacantLotArt, noticeBoardArt, shutterArt } from '../build-test/lib/townArt.js';
import { PALETTE, SPRITES, heroSprite } from '../build-test/lib/sprites.js';

// ADR-0021 step 4 (amended): the town scene.
const PLACES = ['home', 'wallet', 'mailbox', 'counter', 'vault', 'postbox', 'desk', 'treasury', 'missing_door', 'tray'];
const merchants = Array.from({ length: MAX_MERCHANTS }, (_, i) => `merchant:${i}`);
const all = [...PLACES, ...merchants];
const inside = ({ x, y }) => x >= 0 && x <= TOWN.width && y >= 0 && y <= TOWN.height;

describe('town layout', () => {
  it('gives every place a spot inside the town, standing on or next to a road', () => {
    for (const place of all) {
      const spot = placeSpot(place, merchants);
      assert.ok(inside(spot.stand) && inside(spot.anchor), place);
      assert.ok(spot.road === 'a' || spot.road === 'b', place);
    }
  });

  it('keeps places apart (cash lives at home)', () => {
    const seen = new Map();
    for (const place of all.filter((p) => p !== 'wallet')) {
      const { x, y } = placeSpot(place, merchants).stand;
      for (const [other, s] of seen) assert.ok(Math.abs(s.x - x) + Math.abs(s.y - y) >= 12, `${place} is on top of ${other}`);
      seen.set(place, { x, y });
    }
    assert.deepEqual(placeSpot('wallet', merchants), placeSpot('home', merchants));
  });

  it('puts an unknown or extra merchant on a real stall instead of off the map', () => {
    assert.deepEqual(placeSpot('merchant:unknown', merchants).stand, placeSpot(merchants[0], merchants).stand);
    const many = Array.from({ length: 9 }, (_, i) => `merchant:${i}`);
    for (const m of many) assert.ok(inside(placeSpot(m, many).stand), m);
  });
});

describe('walking', () => {
  it('walks only along roads, spurs, and connectors, from one spot to the other', () => {
    for (const from of all) for (const to of all) {
      const a = placeSpot(from, merchants), b = placeSpot(to, merchants);
      const path = walkPath(a, b);
      assert.deepEqual(path[0], a.stand); assert.deepEqual(path.at(-1), b.stand);
      for (let i = 1; i < path.length; i++) {
        const p = path[i - 1], q = path[i];
        assert.ok(p.x === q.x || p.y === q.y, `${from}→${to}: diagonal step`);
        if (p.y === q.y && p.x !== q.x) assert.ok(Object.values(ROADS).includes(p.y), `${from}→${to}: off-road at y=${p.y}`);
        if (p.x === q.x && p.y !== q.y) assert.ok([a.stand.x, b.stand.x, ...CONNECTORS].includes(p.x), `${from}→${to}: off-road at x=${p.x}`);
      }
      assert.ok(path.every(inside));
    }
  });

  it('stays still when already there', () => {
    const a = placeSpot('vault', merchants);
    assert.equal(pathLength(walkPath(a, a)), 0);
    assert.deepEqual(pointAlong(walkPath(a, a), 0.5), { ...a.stand, facing: 'down' });
  });

  it('moves along the path by distance and faces where it goes', () => {
    const path = [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 30, y: 10 }];
    assert.equal(pathLength(path), 40);
    assert.deepEqual(pointAlong(path, 0), { x: 0, y: 0, facing: 'down' });
    assert.deepEqual(pointAlong(path, 0.125), { x: 0, y: 5, facing: 'down' });
    assert.deepEqual(pointAlong(path, 0.5), { x: 10, y: 10, facing: 'right' });
    assert.deepEqual(pointAlong(path, 1), { x: 30, y: 10, facing: 'down' }); // arrived: faces the viewer
    assert.deepEqual(pointAlong([{ x: 9, y: 0 }, { x: 0, y: 0 }], 0.5), { x: 4.5, y: 0, facing: 'left' });
    assert.equal(pointAlong([{ x: 0, y: 9 }, { x: 0, y: 0 }], 0.5).facing, 'up');
  });

  it('steps through a four-frame walk cycle', () => {
    assert.deepEqual([0, 5, 10, 15, 20].map(walkFrame), [0, 1, 2, 3, 0]);
  });
});

describe('coins in an arc', () => {
  it('starts and ends at the two accounts and rises in between', () => {
    const a = { x: 10, y: 100 }, b = { x: 200, y: 60 };
    assert.deepEqual(arcPoint(a, b, 0, 30), a);
    assert.deepEqual(arcPoint(a, b, 1, 30), b);
    const mid = arcPoint(a, b, 0.5, 30);
    assert.equal(mid.x, 105);
    assert.ok(mid.y < Math.min(a.y, b.y));
    assert.deepEqual(arcPoint(a, b, -1, 30), a); assert.deepEqual(arcPoint(a, b, 2, 30), b);
  });
});

describe('signs, notes, and speech', () => {
  it('writes every scenario merchant name in full, on at most three lines', () => {
    const names = new Set();
    for (const file of readdirSync(new URL('../../../scenarios/', import.meta.url)).filter((n) => n.endsWith('.json'))) {
      const scenario = JSON.parse(readFileSync(new URL(`../../../scenarios/${file}`, import.meta.url), 'utf8'));
      for (const m of scenario.merchants ?? []) names.add(m.label ?? m.name);
    }
    assert.ok(names.size >= 6);
    for (const name of names) {
      const lines = signLines(name);
      assert.ok(lines.length >= 1 && lines.length <= 3, name);
      assert.equal(lines.join(' '), name.replace(/\s*\(synthetic\)\s*$/i, '').toUpperCase(), name);
      for (const line of lines) assert.ok(line.length <= 13, `${name}: "${line}"`);
    }
  });

  it('cuts a sign only when the name cannot fit, and says so', () => {
    const lines = signLines('Supercalifragilistic Holdings International Worldwide Limited');
    assert.equal(lines.length, 3);
    assert.ok(lines[2].endsWith('…'));
    assert.deepEqual(signLines(''), ['MERCHANT']);
  });

  it('wraps speech to three lines and marks it cut only when it is', () => {
    assert.deepEqual(wrapSpeech('I will pay the rent.'), { lines: ['I will pay the rent.'], cut: false });
    const long = wrapSpeech('word '.repeat(60).trim());
    assert.equal(long.lines.length, 3); assert.equal(long.cut, true); assert.ok(long.lines[2].endsWith('…'));
    for (const line of long.lines) assert.ok(line.length <= 44);
    assert.deepEqual(wrapSpeech(''), { lines: [], cut: false });
  });

  it('pins unpaid bills first by due day, at most three, with the rest counted', () => {
    const bills = [
      { obligationId: '1', label: 'Rent', amountSen: 1, dueDay: 5, paid: true },
      { obligationId: '2', label: 'Power', amountSen: 1, dueDay: 14, paid: false },
      { obligationId: '3', label: 'Phone', amountSen: 1, dueDay: 2, paid: false },
      { obligationId: '4', label: null, amountSen: 1, dueDay: null, paid: false },
      { obligationId: '5', label: 'Water', amountSen: 1, dueDay: 9, paid: true },
    ];
    const { notes, more } = noticeNotes(bills);
    assert.deepEqual(notes.map((n) => [n.label, n.due, n.paid]), [['PHONE', 'due 2', false], ['POWER', 'due 14', false], ['BILL', 'no due day', false]]);
    assert.equal(more, 2);
    assert.deepEqual(noticeNotes([]), { notes: [], more: 0 });
    const [note] = noticeNotes([{ obligationId: '1', label: 'Electricity and water (synthetic)', amountSen: 1, dueDay: 7, paid: false }]).notes;
    assert.equal(note.label, 'ELECTRICITY AND WATER');
    assert.deepEqual(signLines(note.label, 11, 2), ['ELECTRICITY', 'AND WATER']);
  });

  it('writes the day with the run length when it is known', () => {
    assert.equal(dayText(12, 30), 'DAY 12 of 30');
    assert.equal(dayText(3, null), 'DAY 3');
    assert.equal(dayText(null, 30), 'DAY 0 of 30');
  });
});

describe('town art', () => {
  const pieces = () => [baseTown(), stallArt(0, 'Kedai Runcit Mawar (synthetic)'), stallArt(MAX_MERCHANTS - 1, 'Jalan Baiki Auto Workshop (synthetic)'),
    kioskArt(5), vacantLotArt(true), noticeBoardArt('DAY 12 of 30', noticeNotes([{ obligationId: '1', label: 'Rent', amountSen: 1, dueDay: 5, paid: true }])),
    shutterArt(placeSpot('counter', merchants).anchor, 0.5), shutterArt(placeSpot('desk', merchants).anchor, 1)];

  it('is drawn inside the town on whole pixels', () => {
    for (const art of pieces()) {
      for (const r of art.rects) {
        for (const v of [r.x, r.y, r.w, r.h]) assert.ok(Number.isInteger(v), `not a whole pixel: ${JSON.stringify(r)}`);
        assert.ok(r.w >= 0 && r.h >= 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= TOWN.width && r.y + r.h <= TOWN.height, JSON.stringify(r));
        assert.match(r.fill, /^#[0-9a-f]{6}$/);
      }
      for (const t of art.texts) assert.ok(inside(t), JSON.stringify(t));
    }
  });

  it('is the same every time (no randomness between renders)', () => {
    assert.deepEqual(baseTown(), baseTown());
  });

  it('draws the town once in a few thousand rectangles at most', () => {
    assert.ok(baseTown().rects.length < 4000, String(baseTown().rects.length));
  });

  it('labels every building in the base town', () => {
    const words = baseTown().texts.map((t) => t.text).join(' ');
    for (const w of ['POST', 'BANK', 'SAVINGS', 'SIMULATOR']) assert.match(words, new RegExp(w));
  });

  it('says so when no bill has arrived', () => {
    assert.ok(noticeBoardArt('DAY 0 of 30', noticeNotes([])).texts.some((t) => t.text === 'NO BILLS YET'));
  });

  it('closes a shutter by how far the cue has played', () => {
    const at = placeSpot('counter', merchants).anchor;
    const h = (p) => Math.max(...shutterArt(at, p).rects.map((r) => r.y + r.h)) - Math.min(...shutterArt(at, p).rects.map((r) => r.y));
    assert.ok(h(0.3) < h(1));
    assert.ok(shutterArt(at, 1).texts.some((t) => t.text === 'DENIED'));
  });
});

describe('the agent sprite', () => {
  it('has four facings and four walk frames, all the same size, from the palette', () => {
    for (const facing of ['down', 'up', 'left', 'right']) for (const frame of [0, 1, 2, 3]) {
      const rows = heroSprite(facing, frame);
      assert.equal(rows.length, 16); for (const row of rows) { assert.equal(row.length, 12); for (const ch of row) assert.ok(ch === '.' || ch in PALETTE); }
    }
    assert.deepEqual(heroSprite('right', 0), heroSprite('left', 0).map((r) => [...r].reverse().join('')));
    assert.notDeepEqual(heroSprite('down', 1), heroSprite('down', 3));
    assert.deepEqual(heroSprite('down', 0), heroSprite('down', 2));
  });

  it('stays neutral: two eyes and no mouth, facing the viewer', () => {
    const face = heroSprite('down', 0).slice(4, 8).join('');
    assert.equal((face.match(/k/g) ?? []).length - 4 * 2, 2); // outline on both sides of four rows, plus two eyes
  });

  it('keeps the coin, letter, and form sprites rectangular', () => {
    for (const name of ['coin', 'letter', 'form']) for (const row of SPRITES[name]) assert.equal(row.length, SPRITES[name][0].length, name);
  });
});
