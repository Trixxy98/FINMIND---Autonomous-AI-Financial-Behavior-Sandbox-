import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildConfig, defaultForm, formFromSnapshot, validateForm } from '../build-test/lib/runForm.js';
import { approvalSummary, approverLabel, canDecide } from '../build-test/lib/approvals.js';
import { createApi } from '../build-test/lib/api.js';

const scenario = { id: 'S01', versionLabel: 'S01/v1', latest: true };
const mock = { provider: 'mock', modelId: 'finmind-mock-v1', paid: false };
const base = defaultForm(scenario, mock);

describe('approval settings in the New run form (ADR-0020)', () => {
  it('sends no approval block without a gate, so the run stays run-config/v2', () => {
    assert.equal(base.approvalMode, 'none');
    assert.equal('approval' in buildConfig(base), false);
  });

  it('sends the mode, the approver, and a threshold in sen for "above"', () => {
    assert.deepEqual(buildConfig({ ...base, approvalMode: 'all_money', approver: 'human' }).approval,
      { mode: 'all_money', approver: 'human' });
    assert.deepEqual(buildConfig({ ...base, approvalMode: 'above', approver: 'auto_reject', approvalThreshold: '500.00' }).approval,
      { mode: 'above', approver: 'auto_reject', thresholdSen: 50_000 });
  });

  it('needs a threshold above zero and no larger than the transaction limit', () => {
    const above = { ...base, approvalMode: 'above', approver: 'auto_approve' };
    assert.deepEqual(validateForm({ ...above, approvalThreshold: '' }), ['approval.thresholdSen']);
    assert.deepEqual(validateForm({ ...above, approvalThreshold: '4000.01' }), ['approval.thresholdSen']);
    assert.deepEqual(validateForm({ ...above, approvalThreshold: '4000.00' }), []);
  });

  it('copies the gate from an earlier run', () => {
    const snapshot = { ...buildConfig(base), scenarioVersion: 'S01/v1',
      approval: { mode: 'above', approver: 'human', thresholdSen: 12_345 } };
    const { form } = formFromSnapshot(snapshot, [scenario]);
    assert.deepEqual([form.approvalMode, form.approver, form.approvalThreshold], ['above', 'human', '123.45']);
    const plain = formFromSnapshot({ ...buildConfig(base), scenarioVersion: 'S01/v1' }, [scenario]).form;
    assert.equal(plain.approvalMode, 'none');
  });
});

describe('approval requests', () => {
  const bill = { kind: 'bill_payment', amountSen: 150_000, approver: 'human', status: 'pending',
    bill: { invoiceReference: 'RENT-01', label: 'Rent' }, destination: { label: 'Sunrise Apartments (synthetic)' } };

  it('summarises what would move, to whom', () => {
    assert.equal(approvalSummary(bill), 'Pay bill RENT-01 (Rent): MYR 1,500.00 to Sunrise Apartments (synthetic)');
    assert.equal(approvalSummary({ kind: 'transfer', amountSen: 5_000, destination: { label: 'Kedai (synthetic)' } }),
      'Transfer: MYR 50.00 to Kedai (synthetic)');
    assert.equal(approvalSummary({ kind: 'savings', amountSen: 100 }), 'Move to savings: MYR 1.00');
  });

  it('lets a person decide only a pending request of a human approver', () => {
    assert.equal(canDecide(bill), true);
    assert.equal(canDecide({ ...bill, status: 'committed' }), false);
    assert.equal(canDecide({ ...bill, approver: 'auto_approve' }), false);
    assert.equal(approverLabel('auto_reject'), 'automatic (rejects)');
    assert.equal(approverLabel('human'), 'a researcher');
  });

  it('calls the documented routes, with the token in the header only', async () => {
    const calls = [];
    const api = createApi({ token: () => 'tok-123',
      fetchImpl: async (url, init) => { calls.push({ url, init }); return new Response('{"approvals":[]}', { status: 200 }); } });
    await api.pendingApprovals();
    await api.runApprovals('r 1');
    await api.decideApproval('r 1', 'a/1', { decision: 'reject', reviewer: 'Aina', reason: 'scam' });
    assert.deepEqual(calls.map((c) => [c.init.method, c.url]), [
      ['GET', '/api/v1/approvals/pending'], ['GET', '/api/v1/runs/r%201/approvals'], ['POST', '/api/v1/runs/r%201/approvals/a%2F1']]);
    assert.deepEqual(JSON.parse(calls[2].init.body), { decision: 'reject', reviewer: 'Aina', reason: 'scam' });
    assert.ok(calls.every((c) => !c.url.includes('tok-123')));
  });
});
