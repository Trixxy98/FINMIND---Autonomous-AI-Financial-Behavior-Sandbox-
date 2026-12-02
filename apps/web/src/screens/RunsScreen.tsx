import { useCallback, useEffect, useState } from 'react';
import type { Api } from '../lib/api.js';
import { evidenceLabel } from '../lib/evidence.js';
import { evidenceSegments, relativeTime, statusTone } from '../lib/runsList.js';

const STATUSES = ['', 'DRAFT', 'QUEUED', 'INITIALIZING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'BUDGET_EXCEEDED'];
const PAGE = 20;

interface Props {
  api: Api;
  onOpen: (runId: string) => void;
  onNew: () => void;
  onCopy: (snapshot: any) => void;
}

// ADR-0021: one line per run. The evidence bar is drawn from the API's counts, which are written beside it.
function EvidenceBar({ counts }: { counts: Record<string, number> | undefined }) {
  if (!counts) return <span className="muted">…</span>;
  const segments = evidenceSegments(counts);
  if (segments.length === 0) return <span className="muted">No actions</span>;
  return (
    <div>
      <div className="evbar" aria-hidden="true">
        {segments.map((s) => <span key={s.label} className={`seg-${s.label}`} style={{ width: `${s.percent}%` }} />)}
      </div>
      <div className="evcounts">
        <span>{counts.total} actions:</span>
        {segments.map((s) => <span key={s.label}>{s.count} {evidenceLabel(s.label).text.toLowerCase()}</span>)}
      </div>
    </div>
  );
}

export function RunsScreen({ api, onOpen, onNew, onCopy }: Props) {
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState<'' | 'managed' | 'legacy'>('');
  const [runs, setRuns] = useState<any[]>([]);
  const [details, setDetails] = useState<Record<string, any>>({});
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (before?: string) => {
    setLoading(true);
    setError('');
    try {
      const page = await api.listRuns({ status: status || undefined, kind: kind || undefined, limit: PAGE, before });
      setRuns((current) => (before ? [...current, ...page.runs] : page.runs));
      setNextBefore(page.runs.length === PAGE ? page.nextBefore : null);
      // Counts by evidence come from each run's detail; the list does not carry them.
      const results = await Promise.allSettled(page.runs.map((run: any) => api.getRun(run.runId)));
      setDetails((current) => {
        const next = before ? { ...current } : {};
        results.forEach((result, index) => {
          if (result.status === 'fulfilled') next[page.runs[index].runId] = result.value;
        });
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load runs.');
    } finally {
      setLoading(false);
    }
  }, [api, status, kind]);

  useEffect(() => { void load(); }, [load]);

  return (
    <section>
      <div className="toolbar">
        <h2 style={{ margin: 0 }}>Runs</h2>
        <span className="spacer" />
        <label>Status{' '}
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => <option key={s} value={s}>{s || 'Any'}</option>)}
          </select>
        </label>
        <label>Kind{' '}
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="">Any</option>
            <option value="managed">Research runs</option>
            <option value="legacy">Development runs</option>
          </select>
        </label>
        <button type="button" onClick={() => void load()} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
        <button type="button" className="primary" onClick={onNew}>New run</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Status</th><th>Scenario</th><th>Model</th><th>Actions by evidence</th><th>Created</th><th /></tr>
          </thead>
          <tbody>
            {runs.map((run) => {
              const detail = details[run.runId];
              return (
                <tr key={run.runId}>
                  <td>
                    <span className={`status status-${statusTone(run.status)}`}>{run.status ?? 'NO LIFECYCLE'}</span>
                    {run.statusReason && <div className="small muted" style={{ maxWidth: 200 }}>{run.statusReason}</div>}
                  </td>
                  <td className="nowrap"><strong>{run.scenarioId ?? '—'}</strong></td>
                  <td>
                    <div className="nowrap">{run.agent ? `${run.agent.provider} / ${run.agent.modelId}` : '—'}
                      {run.agent && run.agent.provider !== 'mock' && <span className="badge tone-agent" style={{ marginLeft: 6 }}>paid</span>}</div>
                    {!run.researchEligible && <div className="small muted">Development run, excluded from results</div>}
                  </td>
                  <td><EvidenceBar counts={detail?.actionCounts} /></td>
                  <td className="nowrap" title={new Date(run.createdAt).toLocaleString()}>{relativeTime(run.createdAt)}</td>
                  <td className="nowrap" style={{ textAlign: 'right' }}>
                    <button type="button" className="primary" onClick={() => onOpen(run.runId)}>Open</button>{' '}
                    {detail?.configSnapshot && <button type="button" onClick={() => onCopy(detail.configSnapshot)} title="Start the New run form from this run's configuration">Copy</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!loading && runs.length === 0 && (
          <div className="empty">No runs match. <button type="button" className="primary" onClick={onNew}>Create a run</button></div>
        )}
      </div>
      {nextBefore && <p><button type="button" onClick={() => void load(nextBefore)} disabled={loading}>Load more</button></p>}
    </section>
  );
}
