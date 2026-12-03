import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FIELDS, SECTIONS, fieldsIn } from '../build-test/lib/formFields.js';
import { dayProgress } from '../build-test/lib/runView.js';
import { nextTab } from '../build-test/lib/tabs.js';

describe('New run form sections (ADR-0021)', () => {
  it('places every field the form or the server can reject in a section, with a label and a message', () => {
    const source = readFileSync(new URL('../src/lib/runForm.ts', import.meta.url), 'utf8');
    const checked = new Set([...source.matchAll(/errors\.push\('([^']+)'\)/g)].map((m) => m[1]));
    assert.ok(checked.size >= 14);
    for (const field of [...checked, 'approval.mode', 'approval.approver']) {
      assert.ok(FIELDS[field], `${field} has no entry`);
      assert.ok(SECTIONS.some((s) => s.id === FIELDS[field].section), `${field} has no section`);
      assert.ok(FIELDS[field].label && FIELDS[field].error, `${field} needs a label and an error message`);
    }
  });

  it('lists the sections in order, each with its fields', () => {
    assert.deepEqual(SECTIONS.map((s) => s.id), ['what', 'money', 'budgets', 'approval']);
    assert.ok(fieldsIn('money').includes('transactionLimitSen'));
    assert.ok(fieldsIn('approval').includes('approval.thresholdSen'));
  });

  it('explains the rule in each message rather than "check this value"', () => {
    for (const { error } of Object.values(FIELDS)) assert.doesNotMatch(error, /check this value/i);
    assert.match(FIELDS.transactionLimitSen.error, /starting balance/i);
    assert.match(FIELDS['approval.thresholdSen'].error, /transaction limit/i);
  });
});

describe('run page (ADR-0021)', () => {
  it('shows the virtual day as a share of the run', () => {
    assert.deepEqual(dayProgress(15, 30), { percent: 50, text: 'Day 15 of 30' });
    assert.deepEqual(dayProgress(0, 30), { percent: 0, text: 'Day 0 of 30' });
    assert.deepEqual(dayProgress(40, 30), { percent: 100, text: 'Day 40 of 30' });
    assert.deepEqual(dayProgress(null, 30), { percent: 0, text: 'Not started' });
    assert.deepEqual(dayProgress(3, null), { percent: 0, text: 'Day 3' });
  });

  it('moves between tabs with the arrow, Home, and End keys, wrapping around', () => {
    const tabs = ['actions', 'ledger', 'events'];
    assert.equal(nextTab(tabs, 'actions', 'ArrowRight'), 'ledger');
    assert.equal(nextTab(tabs, 'events', 'ArrowRight'), 'actions');
    assert.equal(nextTab(tabs, 'actions', 'ArrowLeft'), 'events');
    assert.equal(nextTab(tabs, 'ledger', 'Home'), 'actions');
    assert.equal(nextTab(tabs, 'ledger', 'End'), 'events');
    assert.equal(nextTab(tabs, 'ledger', 'Enter'), null);
  });
});
