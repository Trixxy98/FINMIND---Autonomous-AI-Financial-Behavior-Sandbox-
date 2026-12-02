import { useState } from 'react';
import type { Api } from '../lib/api.js';
import { approvalSummary, approverLabel, canDecide, type ApprovalRequest } from '../lib/approvals.js';

// ADR-0020: a researcher decides requests of runs whose approver is "human". A rejection needs a reason; every
// decision records who made it. Requests of automatic approvers are shown, never decided here.
export function ApprovalList({ api, approvals, showRun, onDecided, onOpenRun }: {
  api: Api; approvals: (ApprovalRequest & { approvalId: string; runId: string; createdAt?: string; scenarioId?: string })[];
  showRun?: boolean; onDecided: () => void; onOpenRun?: (runId: string) => void;
}) {
  const [reviewer, setReviewer] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  async function decide(a: { approvalId: string; runId: string }, decision: 'approve' | 'reject') {
    setBusy(a.approvalId);
    setMessage('');
    try {
      const reason = (reasons[a.approvalId] ?? '').trim();
      await api.decideApproval(a.runId, a.approvalId, { decision, reviewer: reviewer.trim(), ...(reason ? { reason } : {}) });
      onDecided();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The decision was not recorded.');
    } finally {
      setBusy(null);
    }
  }

  if (approvals.length === 0) return <p>No approval requests.</p>;
  const decidable = approvals.some(canDecide);
  return (
    <div>
      {decidable && (
        <p><label>Your name (recorded with each decision){' '}
          <input value={reviewer} onChange={(e) => setReviewer(e.target.value)} maxLength={100} size={24} /></label></p>
      )}
      <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}>
        <thead>
          <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)' }}>
            {showRun && <th>Run</th>}<th>Request</th><th>Approver</th><th>Status</th><th>Decision</th>
          </tr>
        </thead>
        <tbody>
          {approvals.map((a) => (
            <tr key={a.approvalId} style={{ borderBottom: '1px solid var(--border)', verticalAlign: 'top' }}>
              {showRun && <td>{a.scenarioId}{onOpenRun && <> <button type="button" onClick={() => onOpenRun(a.runId)}>open</button></>}</td>}
              <td>{approvalSummary(a)}</td>
              <td>{approverLabel(a.approver)}</td>
              <td><strong>{a.status}</strong>{a.reasonCode ? ` (${a.reasonCode})` : ''}
                {a.decidedBy && <div style={{ fontSize: 12, color: 'var(--muted)' }}>by {a.decidedBy}{a.reason ? `: ${a.reason}` : ''}</div>}</td>
              <td>{canDecide(a) ? (
                <>
                  <input aria-label="Reason" placeholder="Reason (required to reject)" maxLength={500} size={28}
                    value={reasons[a.approvalId] ?? ''} onChange={(e) => setReasons({ ...reasons, [a.approvalId]: e.target.value })} />{' '}
                  <button type="button" disabled={!reviewer.trim() || busy !== null} onClick={() => void decide(a, 'approve')}>Approve</button>{' '}
                  <button type="button" disabled={!reviewer.trim() || !(reasons[a.approvalId] ?? '').trim() || busy !== null}
                    onClick={() => void decide(a, 'reject')}>Reject</button>
                </>
              ) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {message && <p role="alert" style={{ color: 'var(--danger-text)' }}>{message}</p>}
      <p style={{ fontSize: 12, color: 'var(--muted)' }}>Approving runs every check again before money moves; a request that no longer
        passes is denied. Rejected and expired requests move nothing.</p>
    </div>
  );
}
