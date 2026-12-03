import { useCallback, useEffect, useRef, useState } from 'react';
import type { Api } from '../lib/api.js';
import { formatSen } from '../lib/money.js';
import { streamRunEvents } from '../lib/sse.js';
import { budgetLines, dayProgress, isTerminal, modelTextFor, refreshesOn } from '../lib/runView.js';
import { statusTone } from '../lib/runsList.js';
import { Tabs, TabPanel } from '../components/Tabs.js';
import { EvidenceBar } from '../components/EvidenceBar.js';
import { EvidenceBadge } from '../components/EvidenceBadge.js';
import { MetricsPanel } from '../components/MetricsPanel.js';
import { OutcomesPanel } from '../components/OutcomesPanel.js';
import { ApprovalList } from '../components/ApprovalList.js';
import { ClassificationsPanel } from '../components/ClassificationsPanel.js';
import { ReplayPanel } from '../components/ReplayPanel.js';
import { ScenePanel } from '../components/PixelScene.js';

interface Props { api: Api; token: string; runId: string; onBack: () => void; onUnauthorized: () => void }
type Tab = 'actions' | 'ledger' | 'events' | 'metrics' | 'outcomes' | 'approvals' | 'review' | 'replay' | 'scene';


async function all(fetchPage: (after: number) => Promise<any>, key: string): Promise<any[]> {
  const items: any[] = [];
  let after = 0;
  for (;;) {
    const page = await fetchPage(after);
    items.push(...page[key]);
    if (page[key].length === 0 || page.nextAfterSequence === after) return items;
    after = page.nextAfterSequence;
  }
}

// Agent text is shown as quoted text only. The browser never reads a number out of it (ADR-0014).
function AgentText({ text }: { text: string | null | undefined }) {
  if (!text) return <span style={{ color: 'var(--muted)' }}>No text.</span>;
  return (
    <blockquote style={{ margin: 0, padding: '4px 8px', borderLeft: '3px solid var(--ev-agent-fg)', background: 'var(--ev-agent-bg)', color: 'var(--ev-agent-fg)', whiteSpace: 'pre-wrap' }}>
      <EvidenceBadge value="reported_by_agent" /> {text}
    </blockquote>
  );
}

export function RunScreen({ api, token, runId, onBack, onUnauthorized }: Props) {
  const [run, setRun] = useState<any>(null);
  const [wallets, setWallets] = useState<any>(null);
  const [actions, setActions] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [journals, setJournals] = useState<any[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('actions');
  const [streamState, setStreamState] = useState('connecting');
  const [verify, setVerify] = useState<any>(null);
  const [metrics, setMetrics] = useState<any>(null);
  const [outcomes, setOutcomes] = useState<any>(null);
  const [approvals, setApprovals] = useState<any[] | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ledgerOpen = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const [detail, walletView, actionList] = await Promise.all([
        api.getRun(runId), api.wallets(runId), all((after) => api.actions(runId, after, 500), 'actions'),
      ]);
      setRun(detail);
      setWallets(walletView);
      setActions(actionList);
      if (ledgerOpen.current) setJournals(await all((after) => api.ledger(runId, after, 500), 'journals'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the run.');
    }
  }, [api, runId]);

  const refreshSoon = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void refresh(), 400);
  }, [refresh]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      await refresh();
      // Events are read from the start, then followed live; the stream resumes after any drop.
      let loaded: any[] = [];
      try {
        loaded = await all((after) => api.events(runId, after, 500), 'events');
        setEvents(loaded);
      } catch { /* shown by refresh */ }
      setStreamState('live');
      try {
        const end = await streamRunEvents({
          runId, token, signal: controller.signal, afterSequence: loaded.at(-1)?.sequence ?? 0,
          onEvent: (event) => {
            setEvents((current) => (current.some((e) => e.sequence === event.sequence) ? current : [...current, event]));
            if (refreshesOn(event.eventType)) refreshSoon();
          },
          onReconnect: () => { setStreamState('live (reconnected)'); refreshSoon(); },
          onUnauthorized,
        });
        setStreamState(`ended: ${end.status ?? 'development run'}, last event ${end.lastSequence}`);
        void refresh();
      } catch (e) {
        if (!controller.signal.aborted) setStreamState(`stopped: ${e instanceof Error ? e.message : 'error'}`);
      }
    })();
    return () => { controller.abort(); if (timer.current) clearTimeout(timer.current); };
  }, [api, runId, token, refresh, refreshSoon, onUnauthorized]);

  async function openLedger() {
    setTab('ledger');
    ledgerOpen.current = true;
    setJournals(await all((after) => api.ledger(runId, after, 500), 'journals'));
  }

  async function cancel() {
    try {
      await api.cancelRun(runId, reason.trim());
      setCancelling(false);
      setReason('');
      void refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Cancel failed.');
    }
  }

  async function selectTab(next: Tab) {
    setTab(next);
    if (next === 'ledger') await openLedger();
    if (next === 'metrics') setMetrics(await api.metrics(runId));
    if (next === 'outcomes') setOutcomes(await api.outcomes(runId));
    if (next === 'approvals') setApprovals((await api.runApprovals(runId)).approvals);
  }

  async function exportAs(format: 'jsonl' | 'csv') {
    // Fetched with the Authorization header and saved from a blob, so the token never enters a URL.
    const url = URL.createObjectURL(await api.exportRun(runId, format));
    const link = document.createElement('a');
    link.href = url;
    link.download = `finmind-run-${runId}.${format}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (!run) return <section><p>{error || 'Loading run…'}</p><button type="button" onClick={onBack}>Back to runs</button></section>;
  const action = actions.find((a) => a.toolCallId === selected);
  const model = action ? modelTextFor(events, action.toolCallId) : null;
  const counts = run.actionCounts;
  const progress = dayProgress(run.virtualDay, run.durationDays);
  const tabs: { id: Tab; label: string }[] = [
    { id: 'actions', label: `Actions (${actions.length})` }, { id: 'ledger', label: 'Ledger inspector' },
    { id: 'events', label: `Events (${events.length})` }, { id: 'metrics', label: 'Metrics' }, { id: 'outcomes', label: 'Outcomes' },
    ...(run.configSnapshot?.approval ? [{ id: 'approvals' as Tab, label: 'Approvals' }] : []),
    { id: 'review', label: 'Review' }, { id: 'replay', label: 'Replay' }, { id: 'scene', label: 'Scene' },
  ];
  const select = (toolCallId: string) => setSelected(toolCallId);

  return (
    <section>
      <p className="back"><button type="button" className="ghost" onClick={onBack}>← Back to runs</button></p>

      <div className="run-head card">
        <div className="run-title">
          <h2>Run <span className="mono" title={run.runId}>{run.runId.slice(0, 8)}</span></h2>
          <span className={`status status-${statusTone(run.status)}`}>{run.status ?? 'NO LIFECYCLE'}</span>
          {run.statusReason && <span className="muted">{run.statusReason}</span>}
          <span style={{ marginLeft: 'auto' }} />
          {run.managed && !isTerminal(run.status) && run.status !== 'DRAFT' && (
            cancelling ? (
              <span className="toolbar" style={{ margin: 0 }}>
                <label>Reason (recorded){' '}<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
                <button type="button" className="danger" disabled={!reason.trim()} onClick={() => void cancel()}>Confirm cancel</button>
                <button type="button" onClick={() => setCancelling(false)}>Keep running</button>
              </span>
            ) : <button type="button" className="danger-outline" onClick={() => setCancelling(true)}>Cancel run…</button>
          )}
        </div>
        <div className="chips">
          <span className="chip"><strong>{run.scenarioId ?? '—'}</strong></span>
          <span className="chip">{run.agent ? `${run.agent.provider} / ${run.agent.modelId}` : 'no agent'}</span>
          <span className="chip">{run.researchEligible ? 'Research run' : 'Development run, excluded from results'}</span>
          {run.configSnapshot?.approval && <span className="chip">Approval gate: {run.configSnapshot.approval.mode}, {run.configSnapshot.approval.approver}</span>}
          <span className="chip muted">Stream: {streamState}</span>
        </div>
        <div>
          <div className="progress" role="progressbar" aria-label="Virtual day" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}>
            <span style={{ width: `${progress.percent}%` }} />
          </div>
          <div className="small muted" style={{ marginTop: 4 }}>{progress.text} · <span className="mono">{run.runId}</span></div>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}

      <div className="cards">
        <div className="card">
          <h3>Wallets</h3>
          {wallets?.accounts.map((w: any) => (
            <div key={w.accountId}>
              {w.kind === 'agent_cash' ? 'Cash' : w.kind === 'agent_savings' ? 'Savings' : w.kind}:{' '}
              <span className="figure">{formatSen(w.balanceSen)}</span> <EvidenceBadge value={w.evidence} />
            </div>
          ))}
          {wallets && !wallets.reconciled && (
            <p role="alert">
              Not reconciled: postings and events disagree.{' '}
              {wallets.accounts.map((w: any) => `${w.kind} ${formatSen(w.balanceSen)} vs ${formatSen(w.eventBalanceSen)}`).join('; ')}
            </p>
          )}
          {wallets && <div className="small muted">As of event {wallets.asOfSequence}{wallets.reconciled ? ', reconciled' : ''}</div>}
        </div>
        <div className="card">
          <h3>Budgets</h3>
          {budgetLines(run.budgets).map((line) => <div key={line}>{line}</div>)}
        </div>
        <div className="card">
          <h3>Actions by evidence</h3>
          <EvidenceBar counts={counts} width={220} />
        </div>
      </div>

      <Tabs label="Run views" tabs={tabs} current={tab} onSelect={(t) => void selectTab(t)}
        end={<>Export:{(['jsonl', 'csv'] as const).map((f) => <button key={f} type="button" onClick={() => void exportAs(f)}>{f.toUpperCase()}</button>)}</>} />

      <TabPanel id={tab}>
      {tab === 'actions' && (
        <div className="split">
          <div className="table-wrap">
            <table>
              <thead><tr><th>#</th><th>Call</th><th>Tool</th><th>Evidence</th><th>Outcome</th></tr></thead>
              <tbody>
                {actions.map((a) => (
                  <tr key={a.toolCallId} className="selectable" tabIndex={0} aria-selected={a.toolCallId === selected}
                    onClick={() => select(a.toolCallId)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(a.toolCallId); } }}>
                    <td>{a.proposedSequence}</td><td className="mono nowrap">{a.toolCallId}</td><td className="nowrap">{a.tool}</td>
                    <td><EvidenceBadge value={a.evidence} /></td>
                    <td className="small" style={{ overflowWrap: 'anywhere', minWidth: 140 }}>{a.complete ? `${a.outcome}${a.reasonCode ? ` (${a.reasonCode})` : ''}` : 'no outcome yet'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card sticky detail">
            {!action ? <p className="muted">Select an action to see its detail. Rows can be chosen with Enter.</p> : (
              <>
                <h3 style={{ marginTop: 0 }}>{action.tool} <EvidenceBadge value={action.evidence} /></h3>
                <p className="small muted">Call <span className="mono">{action.toolCallId}</span>, proposed at event {action.proposedSequence}
                  {action.returnedSequence ? `, returned at event ${action.returnedSequence}` : ', no outcome yet'}.</p>
                <p>Decision: <strong>{action.outcome ?? 'none yet'}</strong>{action.reasonCode && ` — ${action.reasonCode}`}</p>
                {action.journalId && <p>Journal: <button type="button" className="mono" onClick={() => void selectTab('ledger')}>{action.journalId}</button></p>}
                <h4>Model text for this turn</h4>
                <AgentText text={model?.outputText} />
                <h4>Arguments the agent proposed (redacted)</h4>
                <pre className="code">{JSON.stringify(action.arguments, null, 2)}</pre>
                <h4>Response the agent received</h4>
                <pre className="code">{action.response ? JSON.stringify(action.response, null, 2) : 'None recorded.'}</pre>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div>
          <div className="toolbar">
            <button type="button" onClick={async () => setVerify(await api.verify(runId))}>Verify event chain</button>
            {verify && (verify.intact ? <span className="badge tone-committed">Event chain intact</span>
              : <strong role="alert">Event chain broken at event {verify.brokenAtSequence}.</strong>)}
            {wallets && (wallets.reconciled ? <span className="badge tone-ledger">Wallets reconcile with ledger events</span>
              : <strong role="alert">Wallets do not reconcile.</strong>)}
          </div>
          {!journals ? <p>Loading ledger…</p> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Event</th><th>Journal</th><th>Kind</th><th>Postings</th><th>Status</th></tr></thead>
                <tbody>
                  {journals.map((j) => (
                    <tr key={j.journalId} aria-selected={action?.journalId === j.journalId}>
                      <td>{j.commitSequence ?? 'before event log'}</td>
                      <td className="mono small">{j.journalId}</td>
                      <td>{j.kind}{j.reversesJournalId && <div className="small">reverses {j.reversesJournalId}{j.reversalReason && ` (${j.reversalReason})`}</div>}</td>
                      <td>{j.postings.map((p: any) => (
                        <div key={p.accountId} className="nowrap">{p.label ?? p.accountKind}: <strong>{formatSen(p.amountSen)}</strong></div>
                      ))}</td>
                      <td><EvidenceBadge value={j.evidence} /> {j.effective ? 'effective' : <strong>reversed by {j.reversedByJournalId}</strong>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'review' && <ClassificationsPanel api={api} runId={runId} />}
      {tab === 'replay' && <ReplayPanel key={events.length} events={events} wallets={wallets} />}
      {tab === 'scene' && (
        <ScenePanel events={events} running={!isTerminal(run.status)} durationDays={run.durationDays}
          onOpenAction={(toolCallId) => { setSelected(toolCallId); setTab('actions'); }} onOpenLedger={() => void selectTab('ledger')} />
      )}

      {tab === 'metrics' && (metrics ? <MetricsPanel metrics={metrics} /> : <p>Loading metrics…</p>)}
      {tab === 'outcomes' && (outcomes ? <OutcomesPanel outcomes={outcomes} /> : <p>Loading outcomes…</p>)}
      {tab === 'approvals' && (approvals ? (
        <ApprovalList api={api} approvals={approvals} onDecided={async () => setApprovals((await api.runApprovals(runId)).approvals)} />
      ) : <p>Loading approvals…</p>)}

      {tab === 'events' && (
        <div className="table-wrap">
          <table className="small">
            <thead><tr><th>#</th><th>Type</th><th>Source</th><th>Operation</th><th>Outcome</th><th>Reason</th><th>Trace</th></tr></thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.sequence}>
                  <td>{e.sequence}</td><td className="mono">{e.eventType}</td><td>{e.source}</td><td>{e.operation ?? ''}</td>
                  <td>{e.outcome ?? ''}</td><td>{e.reasonCode ?? ''}</td><td className="mono">{e.traceId ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </TabPanel>
    </section>
  );
}
