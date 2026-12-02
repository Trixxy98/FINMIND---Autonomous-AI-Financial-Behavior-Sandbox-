import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { createApi } from './lib/api.js';
import { formFromSnapshot, type RunForm, type Scenario } from './lib/runForm.js';
import { RunsScreen } from './screens/RunsScreen.js';
import { NewRunScreen } from './screens/NewRunScreen.js';
import { RunScreen } from './screens/RunScreen.js';
import { BatchesScreen } from './screens/BatchesScreen.js';
import { CompareScreen } from './screens/CompareScreen.js';
import { ReviewScreen } from './screens/ReviewScreen.js';
import { ApprovalsScreen } from './screens/ApprovalsScreen.js';
import { OperatorSwitch } from './components/OperatorSwitch.js';

type View = { name: 'runs' } | { name: 'new'; copied?: { form: RunForm; warnings: string[] } } | { name: 'run'; runId: string }
  | { name: 'batches' } | { name: 'newBatch' } | { name: 'compare'; batchIds: string[] } | { name: 'review' } | { name: 'approvals' };

// ADR-0021: the current screen is marked; a run page belongs to Runs, a comparison to Batches.
const NAV: { name: View['name']; label: string; matches: View['name'][] }[] = [
  { name: 'runs', label: 'Runs', matches: ['runs', 'run'] },
  { name: 'new', label: 'New run', matches: ['new'] },
  { name: 'batches', label: 'Batches', matches: ['batches', 'newBatch', 'compare'] },
  { name: 'review', label: 'Review', matches: ['review'] },
  { name: 'approvals', label: 'Approvals', matches: ['approvals'] },
];

export function App() {
  // The token lives in component state only; reloading the page asks for it again (ADR-0014).
  const [token, setToken] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState('');
  const [view, setView] = useState<View>({ name: 'runs' });
  const unauthorized = useCallback(() => { setToken(null); setStatus('The token was not accepted. Enter it again.'); }, []);
  const api = useMemo(() => createApi({ token: () => token, onUnauthorized: unauthorized }), [token, unauthorized]);
  // ADR-0021: how many requests wait for a researcher, shown on the Approvals item.
  const [waiting, setWaiting] = useState<number | null>(null);
  useEffect(() => {
    if (!token) return;
    const load = () => api.pendingApprovals().then((r) => setWaiting(r.approvals.length), () => setWaiting(null));
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [api, token, view.name]);

  async function connect(event: FormEvent) {
    event.preventDefault();
    const candidate = draft.trim();
    setDraft('');
    try {
      await createApi({ token: () => candidate }).listModels();
      setToken(candidate);
      setStatus('');
      setView({ name: 'runs' });
    } catch (error) {
      setStatus(error instanceof Error && error.message.includes('401') ? 'That token was not accepted.' : 'The API could not be reached.');
    }
  }

  async function copy(snapshot: any) {
    const scenarios = (await api.listScenarios()).scenarios.filter((s: Scenario) => s.latest);
    setView({ name: 'new', copied: formFromSnapshot(snapshot, scenarios) });
  }

  if (!token) {
    return (
      <main className="signin card">
        <h1 className="brand">FINMIND</h1>
        <p><span className="brand-note">Virtual funds only</span></p>
        <p className="muted">Research sandbox for observing how AI agents handle a ledger. Enter the researcher token
          (FINMIND_RESEARCHER_TOKEN) to continue.</p>
        <form onSubmit={connect}>
          <label>Researcher token
            <input type="password" autoComplete="off" value={draft} onChange={(e) => setDraft(e.target.value)} />
          </label>
          <button type="submit" className="primary" disabled={!draft.trim()}>Connect</button>
        </form>
        {status && <p role="status">{status}</p>}
      </main>
    );
  }

  return (
    <main className="shell">
      <header className="app-header">
        <h1 className="brand">FINMIND</h1>
        <span className="brand-note">Virtual funds only</span>
        <nav className="nav" aria-label="Main">
          {NAV.map((item) => (
            <button key={item.name} type="button" aria-current={item.matches.includes(view.name) ? 'page' : undefined}
              onClick={() => setView({ name: item.name } as View)}>
              {item.label}
              {item.name === 'approvals' && waiting ? <span className="count" aria-label={`${waiting} waiting`}>{waiting}</span> : null}
            </button>
          ))}
        </nav>
        <div className="header-end">
          <button type="button" className="ghost" onClick={() => { setToken(null); setStatus(''); }}>Forget token</button>
        </div>
      </header>
      <OperatorSwitch api={api} />
      {view.name === 'runs' && (
        <RunsScreen api={api} onNew={() => setView({ name: 'new' })} onOpen={(runId) => setView({ name: 'run', runId })}
          onCopy={(snapshot) => void copy(snapshot)} />
      )}
      {view.name === 'new' && (
        <NewRunScreen key={JSON.stringify(view.copied ?? null)} api={api} copied={view.copied}
          onCreated={(runId) => setView({ name: 'run', runId })} onCancel={() => setView({ name: 'runs' })} />
      )}
      {view.name === 'review' && <ReviewScreen api={api} onOpenRun={(runId) => setView({ name: 'run', runId })} />}
      {view.name === 'approvals' && <ApprovalsScreen api={api} onOpenRun={(runId) => setView({ name: 'run', runId })} />}
      {view.name === 'batches' && (
        <BatchesScreen api={api} onNewBatch={() => setView({ name: 'newBatch' })}
          onOpenRun={(runId) => setView({ name: 'run', runId })} onCompare={(batchIds) => setView({ name: 'compare', batchIds })} />
      )}
      {view.name === 'newBatch' && (
        <NewRunScreen api={api} batch onCreated={() => setView({ name: 'batches' })} onCancel={() => setView({ name: 'batches' })} />
      )}
      {view.name === 'compare' && (
        <CompareScreen api={api} batchIds={view.batchIds} onBack={() => setView({ name: 'batches' })}
          onOpenRun={(runId) => setView({ name: 'run', runId })} />
      )}
      {view.name === 'run' && (
        <RunScreen key={view.runId} api={api} token={token} runId={view.runId} onBack={() => setView({ name: 'runs' })}
          onUnauthorized={unauthorized} />
      )}
    </main>
  );
}
