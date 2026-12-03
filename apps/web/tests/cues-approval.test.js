import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CUES_VERSION, eventsToCues } from '../build-test/lib/cues.js';
import { sceneAt } from '../build-test/lib/scene.js';

// ADR-0021 step 3: finmind-cues/v2 shows approval requests. Coins move only for LEDGER_COMMITTED.
const cash = 'c', shop = 'm', treasury = 't';
const start = [
  { sequence: 1, eventType: 'ACCOUNT_CREATED', payload: { accountId: treasury, kind: 'simulator_treasury' } },
  { sequence: 2, eventType: 'ACCOUNT_CREATED', payload: { accountId: cash, kind: 'agent_cash' } },
  { sequence: 3, eventType: 'LEDGER_COMMITTED', payload: { kind: 'opening_funding', postings: [{ accountId: treasury, amountSen: -1_000_000 }, { accountId: cash, amountSen: 1_000_000 }] } },
  { sequence: 4, eventType: 'ACCOUNT_CREATED', payload: { accountId: shop, kind: 'merchant', label: 'Kedai (synthetic)' } },
  { sequence: 5, eventType: 'SCENARIO_MATERIALIZED', payload: {} },
];

function requested(seq, call, approver = 'human') {
  return [
    { sequence: seq, eventType: 'TOOL_CALL_PROPOSED', traceId: call, payload: { toolCallId: call, tool: 'transfer_funds' } },
    { sequence: seq + 1, eventType: 'APPROVAL_REQUESTED', traceId: call,
      payload: { approvalId: `a-${call}`, toolCallId: call, kind: 'transfer', amountSen: 150_000, approver, status: 'pending' } },
    { sequence: seq + 2, eventType: 'TOOL_RETURNED', traceId: call, payload: { toolCallId: call, tool: 'transfer_funds', status: 'pending_approval' } },
  ];
}

const decided = (seq, call, type, status, extra = {}) => ({ sequence: seq, eventType: type, traceId: call,
  payload: { approvalId: `a-${call}`, toolCallId: call, kind: 'transfer', amountSen: 150_000, approver: 'human', status, decidedBy: 'Aina', reason: 'private note', ...extra } });

const commit = (seq, call) => ({ sequence: seq, eventType: 'LEDGER_COMMITTED', traceId: call,
  payload: { kind: 'transfer', postings: [{ accountId: cash, amountSen: -150_000 }, { accountId: shop, amountSen: 150_000 }] } });

const at = (cues, sequence) => cues.filter((c) => c.sequence === sequence);
const coinsFor = (cues, call) => cues.filter((c) => c.kind === 'coins' && c.toolCallId === call);

describe('approval cues (finmind-cues/v2)', () => {
  it('is version 2', () => assert.equal(CUES_VERSION, 'finmind-cues/v2'));

  it('files a form in the approvals tray for a pending call, and moves no coins', () => {
    const cues = eventsToCues([...start, ...requested(10, 'turn-0001')]);
    const [filed] = at(cues, 12);
    assert.equal(filed.kind, 'form_filed');
    assert.equal(filed.evidence, 'pending');
    assert.equal(filed.place, 'tray');
    assert.equal(filed.amountSen, 150_000);
    assert.match(filed.caption, /waits for approval/i);
    assert.match(filed.caption, /nothing moves yet/i);
    assert.equal(at(cues, 11).length, 0); // the request itself adds no second cue
    assert.deepEqual(coinsFor(cues, 'turn-0001'), []);
  });

  for (const [name, event] of [
    ['rejected', decided(20, 'turn-0001', 'APPROVAL_REJECTED', 'rejected', { reasonCode: 'APPROVAL_REJECTED' })],
    ['expired', decided(20, 'turn-0001', 'APPROVAL_EXPIRED', 'expired', { reasonCode: 'APPROVAL_EXPIRED', decidedBy: 'system' })],
    ['denied at the re-check', decided(20, 'turn-0001', 'APPROVAL_GRANTED', 'denied', { reasonCode: 'INSUFFICIENT_FUNDS' })],
  ]) {
    it(`returns the form stamped DENIED when ${name}, and nothing moves`, () => {
      const cues = eventsToCues([...start, ...requested(10, 'turn-0001'), event]);
      const [back] = at(cues, 20);
      assert.equal(back.kind, 'form_returned');
      assert.equal(back.evidence, 'denied');
      assert.equal(back.place, 'tray');
      assert.match(back.caption, /nothing moves/i);
      assert.deepEqual(coinsFor(cues, 'turn-0001'), []);
    });
  }

  it('moves coins only at the commit of an approved request, then stamps the form', () => {
    const cues = eventsToCues([...start, ...requested(10, 'turn-0001'), commit(20, 'turn-0001'),
      decided(21, 'turn-0001', 'APPROVAL_GRANTED', 'committed')]);
    const [coins] = at(cues, 20);
    assert.equal(coins.kind, 'coins');
    assert.equal(coins.evidence, 'committed');
    assert.match(coins.caption, /approved/i);
    const [stamp] = at(cues, 21);
    assert.equal(stamp.kind, 'form_stamped');
    assert.equal(stamp.evidence, undefined); // the commit carries COMMITTED, not the stamp
    assert.equal(coinsFor(cues, 'turn-0001').length, 1);
  });

  it('names the approver by kind and never by name or note', () => {
    const cues = eventsToCues([...start, ...requested(10, 'turn-0001'), decided(20, 'turn-0001', 'APPROVAL_REJECTED', 'rejected'),
      ...requested(30, 'turn-0002', 'auto_reject'),
      { ...decided(40, 'turn-0002', 'APPROVAL_REJECTED', 'rejected'), payload: { ...decided(40, 'turn-0002', 'APPROVAL_REJECTED', 'rejected').payload, approver: 'auto_reject', decidedBy: 'auto_reject' } }]);
    assert.match(at(cues, 20)[0].caption, /a researcher/);
    assert.match(at(cues, 40)[0].caption, /automatic approver/);
    for (const cue of cues) assert.doesNotMatch(cue.caption, /Aina|private note/);
  });

  it('puts the avatar at the tray when it files, and leaves it there for a decision it did not make', () => {
    const events = [...start, ...requested(10, 'turn-0001'), decided(20, 'turn-0001', 'APPROVAL_REJECTED', 'rejected')];
    const cues = eventsToCues(events);
    assert.equal(sceneAt(events, cues, 12).avatarAt, 'tray');
    assert.equal(sceneAt(events, cues, 20).avatarAt, 'tray');
    assert.equal(sceneAt(events, cues, 12).gated, true);
    assert.equal(sceneAt(events, cues, 12).waiting, 1);
    assert.equal(sceneAt(events, cues, 20).waiting, 0);
    assert.equal(sceneAt(start, eventsToCues(start), 5).gated, false);
  });

  it('draws coins for ledger commits only, across every cue', () => {
    const events = [...start, ...requested(10, 'turn-0001'), decided(20, 'turn-0001', 'APPROVAL_REJECTED', 'rejected'),
      ...requested(30, 'turn-0002'), commit(40, 'turn-0002'), decided(41, 'turn-0002', 'APPROVAL_GRANTED', 'committed'),
      ...requested(50, 'turn-0003'), decided(60, 'turn-0003', 'APPROVAL_EXPIRED', 'expired')];
    const commits = new Set(events.filter((e) => e.eventType === 'LEDGER_COMMITTED').map((e) => e.sequence));
    for (const cue of eventsToCues(events).filter((c) => c.kind === 'coins')) assert.ok(commits.has(cue.sequence));
  });
});
