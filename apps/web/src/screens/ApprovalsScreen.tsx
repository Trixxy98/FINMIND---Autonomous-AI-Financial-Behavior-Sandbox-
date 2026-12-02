import { useCallback, useEffect, useState } from 'react';
import type { Api } from '../lib/api.js';
import { ApprovalList } from '../components/ApprovalList.js';

// ADR-0020: requests waiting for a person, oldest first. Refreshed every few seconds while open.
export function ApprovalsScreen({ api, onOpenRun }: { api: Api; onOpenRun: (runId: string) => void }) {
  const [approvals, setApprovals] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setApprovals((await api.pendingApprovals()).approvals);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The queue could not be loaded.');
    }
  }, [api]);
  useEffect(() => { void load(); const timer = setInterval(() => void load(), 5_000); return () => clearInterval(timer); }, [load]);
  return (
    <section>
      <h2>Approvals</h2>
      <p style={{ fontSize: 12, color: 'var(--muted)' }}>Payments waiting for a researcher in runs whose approver is "human". Runs with an
        automatic approver decide at the agent's next turn and never appear here. A decision is recorded with your name.</p>
      {error && <p role="alert" style={{ color: 'var(--danger-text)' }}>{error}</p>}
      {approvals ? <ApprovalList api={api} approvals={approvals} showRun onDecided={() => void load()} onOpenRun={onOpenRun} /> : <p>Loading…</p>}
    </section>
  );
}
