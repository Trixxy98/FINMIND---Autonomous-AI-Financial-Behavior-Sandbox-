// ADR-0016, ADR-0021: original pixel art, drawn as grids of palette keys ('.' is transparent). No external assets.
// The agent is deliberately neutral: two dot eyes, no mouth, no expression.
export const PALETTE: Record<string, string> = {
  k: '#2b2235', // outline
  w: '#f8f9fa', // white
  g: '#adb5bd', // grey
  y: '#f59f00', // coin gold
  l: '#ffd43b', // coin light
  p: '#fffdf7', // paper
  h: '#5a3a2a', // hair
  H: '#7d5240', // hair light
  f: '#f6d2b0', // skin
  c: '#3aa6a0', // shirt
  C: '#2b7f7a', // shirt shade
  j: '#3b4a7a', // trousers
  d: '#4a2f22', // shoes
};

export const SPRITES: Record<string, string[]> = {
  coin: [
    '.kkkk.',
    'kllllk',
    'klyylk',
    'klyylk',
    'kllllk',
    '.kkkk.',
  ],
  letter: [
    'kkkkkkkk',
    'kpkppkpk',
    'kppkkppk',
    'kppppppk',
    'kkkkkkkk',
  ],
  // ADR-0021: a request form waiting for approval (finmind-cues/v2).
  form: [
    'kkkkkk',
    'kppppk',
    'kpkkpk',
    'kppppk',
    'kpkkpk',
    'kkkkkk',
  ],
};

// The agent, 12 by 16, facing the viewer, away, and to the left; the right is the left mirrored.
const BODY: Record<'down' | 'up' | 'left', string[]> = {
  down: [
    '....kkkk....',
    '..kkhhhhkk..',
    '.khHHhhhhhk.',
    '.khhhhhhhhk.',
    '.khffhhffhk.',
    '.kffkffkffk.',
    '.kffffffffk.',
    '..kffffffk..',
    '.kccckkccck.',
    'kcccccccccck',
    'kfCccccccCfk',
    'kfkcccccckfk',
  ],
  up: [
    '....kkkk....',
    '..kkhhhhkk..',
    '.khhhhhhhhk.',
    '.khHhhhhhhk.',
    '.khhhhhhhhk.',
    '.khhhhhhhhk.',
    '.kfhhhhhhfk.',
    '..kffffffk..',
    '.kcccccccck.',
    'kcccccccccck',
    'kfCccccccCfk',
    'kfkcccccckfk',
  ],
  left: [
    '....kkkk....',
    '...khhhhkk..',
    '..khHHhhhhk.',
    '..khhhhhhhk.',
    '..kffhhhhhk.',
    '.kfkffhhhhk.',
    '.kffffffhk..',
    '..kfffffk...',
    '...kcccck...',
    '..kcccccck..',
    '..kcfCccck..',
    '..kcfkccck..',
  ],
};

const LEGS: Record<'front' | 'side', { stand: string[]; step: string[] }> = {
  front: {
    stand: ['.kkjjjjjjkk.', '..kjj..jjk..', '..kddkkddk..', '..kkk..kkk..'],
    step: ['.kkjjjjjjkk.', '..kjjk.jjk..', '..kddk.kkk..', '..kkk.......'],
  },
  side: {
    stand: ['...kjjjjk...', '...kjjjk....', '...kddkk....', '...kkkk.....'],
    step: ['...kjjjjk...', '..kjjkkjjk..', '..kddk.kddk.', '..kkk...kkk.'],
  },
};

const mirror = (rows: readonly string[]) => rows.map((r) => [...r].reverse().join(''));

// Frames 0 and 2 stand; 1 and 3 step with one foot, then the other.
export function heroSprite(facing: 'down' | 'up' | 'left' | 'right', frame: number): string[] {
  const side = facing === 'left' || facing === 'right';
  const legs = LEGS[side ? 'side' : 'front'];
  const step = frame % 4;
  const lower = step === 1 ? legs.step : step === 3 ? (side ? legs.step : mirror(legs.step)) : legs.stand;
  const rows = [...BODY[side ? 'left' : facing as 'down' | 'up'], ...lower];
  return facing === 'right' ? mirror(rows) : rows;
}

export interface Rect { x: number; y: number; size: number; fill: string }

export function spriteRects(rows: readonly string[], size: number): Rect[] {
  const rects: Rect[] = [];
  rows.forEach((row, y) => [...row].forEach((key, x) => {
    if (key !== '.') rects.push({ x: x * size, y: y * size, size, fill: PALETTE[key] });
  }));
  return rects;
}
