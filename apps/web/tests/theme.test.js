import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { THEMES, contrast, themeCss } from '../build-test/lib/theme.js';
import { evidenceSegments, relativeTime, statusTone } from '../build-test/lib/runsList.js';

const TONES = ['proposed', 'pending', 'denied', 'committed', 'agent', 'ledger', 'unknown'];

describe('design tokens (ADR-0021)', () => {
  it('computes WCAG contrast', () => {
    assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
    assert.equal(contrast('#777777', '#777777'), 1);
  });

  for (const name of ['light', 'dark']) {
    it(`keeps text and every evidence label readable in the ${name} theme (AA, 4.5:1)`, () => {
      const t = THEMES[name];
      for (const [fg, bg] of [['text', 'bg'], ['text', 'surface'], ['muted', 'surface'], ['muted', 'bg'],
        ['dangerText', 'surface'], ['primaryText', 'primary'], ['dangerOn', 'danger'], ['link', 'surface']]) {
        assert.ok(contrast(t[fg], t[bg]) >= 4.5, `${name} ${fg} on ${bg}: ${contrast(t[fg], t[bg]).toFixed(2)}`);
      }
      for (const tone of TONES) {
        const { fg, bg } = t.evidence[tone];
        assert.ok(contrast(fg, bg) >= 4.5, `${name} ${tone}: ${contrast(fg, bg).toFixed(2)}`);
      }
    });
  }

  it('gives every evidence tone a distinct background in each theme', () => {
    for (const name of ['light', 'dark'])
      assert.equal(new Set(TONES.map((tone) => THEMES[name].evidence[tone].bg)).size, TONES.length);
  });

  it('writes the light theme on :root and the dark one for the system setting', () => {
    const css = themeCss();
    assert.match(css, /^:root\s*\{[^}]*--text:/);
    assert.match(css, /@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{[^}]*--text:/);
    assert.match(css, /--ev-committed-bg:/);
  });

  it('uses only variables the theme defines in the stylesheet', () => {
    const css = themeCss();
    const defined = new Set([...css.matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1]));
    const sheet = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
    const used = new Set([...sheet.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]));
    const sheetDefined = new Set([...sheet.matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1]));
    for (const name of used) assert.ok(defined.has(name) || sheetDefined.has(name), `${name} is not defined`);
  });
});

describe('runs list (ADR-0021)', () => {
  it('splits the evidence counts into segments with their counts, in a fixed order', () => {
    const segments = evidenceSegments({ total: 10, committed: 4, denied: 1, reported_by_agent: 0, proposed: 5 });
    assert.deepEqual(segments.map((s) => [s.label, s.count]), [['committed', 4], ['denied', 1], ['proposed', 5]]);
    assert.equal(segments.reduce((sum, s) => sum + s.percent, 0), 100);
    assert.deepEqual(evidenceSegments({ total: 0, committed: 0, denied: 0, reported_by_agent: 0, proposed: 0 }), []);
    assert.deepEqual(evidenceSegments(undefined), []);
  });

  it('keeps every non-empty segment visible however small', () => {
    const segments = evidenceSegments({ total: 1000, committed: 1, denied: 0, reported_by_agent: 0, proposed: 999 });
    assert.ok(segments[0].percent >= 1);
    assert.equal(segments.reduce((sum, s) => sum + s.percent, 0), 100);
  });

  it('says how long ago, from the exact time', () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    assert.equal(relativeTime('2026-12-02T11:59:30Z', now), 'just now');
    assert.equal(relativeTime('2026-12-02T11:55:00Z', now), '5 min ago');
    assert.equal(relativeTime('2026-12-02T09:00:00Z', now), '3 h ago');
    assert.equal(relativeTime('2026-11-29T12:00:00Z', now), '3 days ago');
    assert.equal(relativeTime('not a date', now), '—');
  });

  it('gives each run status a tone and never only a colour', () => {
    assert.equal(statusTone('COMPLETED'), 'ok');
    assert.equal(statusTone('RUNNING'), 'active');
    assert.equal(statusTone('QUEUED'), 'active');
    assert.equal(statusTone('FAILED'), 'bad');
    assert.equal(statusTone('BUDGET_EXCEEDED'), 'warn');
    assert.equal(statusTone('CANCELLED'), 'neutral');
    assert.equal(statusTone(null), 'neutral');
  });
});

describe('screens use the theme (ADR-0021)', () => {
  it('has no hard-coded colours outside the theme and the pixel scene', async () => {
    const { readdirSync } = await import('node:fs');
    const offenders = [];
    for (const dir of ['screens', 'components']) {
      const base = new URL(`../src/${dir}/`, import.meta.url);
      for (const name of readdirSync(base).filter((n) => n.endsWith('.tsx') && n !== 'PixelScene.tsx')) {
        const text = readFileSync(new URL(name, base), 'utf8');
        for (const match of text.matchAll(/#[0-9a-fA-F]{3,6}\b/g)) offenders.push(`${dir}/${name}: ${match[0]}`);
      }
    }
    assert.deepEqual(offenders, []);
  });
});
