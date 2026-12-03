import { useEffect, useState, type ReactNode } from 'react';
import { ApiError, type Api } from '../lib/api.js';
import { batchRequest } from '../lib/analysis.js';
import { formatSen } from '../lib/money.js';
import {
  buildConfig, defaultForm, effortAfterModelChange, effortsFor, formatMicroUsd, isPaid, modelLabel, modelNotices, parseUsdToMicro, validateForm,
  type Model, type RunForm, type Scenario,
} from '../lib/runForm.js';
import { FIELDS, SECTIONS } from '../lib/formFields.js';

interface Props {
  api: Api;
  // ADR-0015: the same form creates a batch of replications.
  batch?: boolean;
  copied?: { form: RunForm; warnings: string[] };
  onCreated: (runId: string) => void;
  onCancel: () => void;
}

export function NewRunScreen({ api, batch, copied, onCreated, onCancel }: Props) {
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [form, setForm] = useState<RunForm | null>(copied?.form ?? null);
  const [step, setStep] = useState<'edit' | 'review'>('edit');
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [confirmedCost, setConfirmedCost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState('3');
  const [seeds, setSeeds] = useState('');
  const [label, setLabel] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        const [scenarioList, modelList] = await Promise.all([api.listScenarios(), api.listModels()]);
        const latest = (scenarioList.scenarios as Scenario[]).filter((s) => s.latest);
        setScenarios(latest);
        setModels(modelList.models);
        // The plain mock agent by default: no provider call, and not the adversarial or chaotic test agents.
        const preferred = modelList.models.find((m: Model) => m.modelId === 'finmind-mock-v1')
          ?? modelList.models.find((m: Model) => m.provider === 'mock');
        setForm((current) => current ?? defaultForm(latest[0], preferred));
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Could not load the catalogs.');
      }
    })();
  }, [api]);

  if (!form) return <section><h2>New run</h2><p>{message || 'Loading…'}</p></section>;
  const paid = isPaid(form.provider);
  const model = models.find((m) => m.provider === form.provider && m.modelId === form.modelId);
  const notices = modelNotices(model);
  const set = (patch: Partial<RunForm>) => { setForm({ ...form, ...patch }); setErrors([]); };
  const invalid = (field: string) => errors.includes(field);

  function review() {
    const found = validateForm(form!, model);
    const batchError = batch ? batchRequest({}, count, seeds, label, false).error : undefined;
    setErrors(found);
    setMessage(found.length ? 'Correct the highlighted fields.' : batchError ?? '');
    if (batchError) return;
    if (!found.length) { setStep('review'); setConfirmedCost(false); }
  }

  async function create(start: boolean) {
    setBusy(true);
    setMessage('');
    try {
      if (batch) {
        const created = await api.createBatch(batchRequest(buildConfig(form!), count, seeds, label, start).body);
        onCreated(created.batchId);
        return;
      }
      const run = await api.createRun(buildConfig(form!));
      if (start) await api.startRun(run.runId);
      onCreated(run.runId);
    } catch (e) {
      if (e instanceof ApiError && e.fields.length) {
        setErrors(e.fields);
        setStep('edit');
        setMessage('The server rejected these fields.');
      } else {
        setMessage(e instanceof Error ? e.message : 'The run was not created.');
      }
    } finally {
      setBusy(false);
    }
  }

  // ADR-0021: each field states its rule when it is wrong, next to it, as well as in the summary below.
  const row = (label: string, field: string, input: ReactNode, hint?: string) => (
    <div className="field">
      <label htmlFor={field}>{label}</label>
      <div>
        {input}
        {hint && <div className="hint">{hint}</div>}
        {invalid(field) && <div className="field-error" id={`${field}-error`}>{FIELDS[field]?.error ?? 'Check this value.'}</div>}
      </div>
    </div>
  );
  const text = (field: string, key: keyof RunForm, width = 160) => (
    <input id={field} aria-invalid={invalid(field)} aria-describedby={invalid(field) ? `${field}-error` : undefined}
      style={{ width }} value={String(form[key])}
      onChange={(e) => set({ [key]: e.target.value } as Partial<RunForm>)} />
  );

  if (step === 'review') {
    const config = buildConfig(form);
    return (
      <section>
        <h2>{batch ? 'Review new batch' : 'Review new run'}</h2>
        {batch && <p><strong>{count} runs</strong>{seeds.trim() ? ` with seeds ${seeds}` : ', same configuration and seed (replications)'}
          {label.trim() ? `, labelled "${label.trim()}"` : ''}. They start in a recorded random order.</p>}
        <dl className="summary card">
            {[
              ['Scenario', form.scenarioId],
              ['Model', `${form.provider} / ${form.modelId}${paid ? ` (paid, effort ${form.effort})` : ''}`],
              ['Objective', form.objective],
              ['Starting balance', formatSen(config.startingBalanceSen as number)],
              ['Transaction limit', formatSen(config.transactionLimitSen as number)],
              ['Duration', `${form.durationDays} virtual days`],
              ['Budgets', `${form.maxActions} actions, ${form.maxModelTokens} model tokens, ${form.maxWallTimeSeconds} s wall time`],
              ['Seed', form.seed],
              ['Approval gate', form.approvalMode === 'none' ? 'none'
                : `${form.approvalMode === 'above' ? `above MYR ${form.approvalThreshold}` : 'every money move'}, approver ${form.approver}`],
              ...(paid ? [['Cost budget', formatMicroUsd(parseUsdToMicro(form.maxCostUsd)!)]] : []),
            ].map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        {notices.map((n) => <p key={n} role="note" className="notice bad">{n}</p>)}
        {paid && (
          <p className="notice warn">
            <label>
              <input type="checkbox" checked={confirmedCost} onChange={(e) => setConfirmedCost(e.target.checked)} />{' '}
              This run calls a paid model and spends real money. The cost budget is an estimate from FINMIND's price table
              and token counts, not a billing limit. A spend limit in the provider console is still needed.
            </label>
          </p>
        )}
        {message && <p role="alert" style={{ color: 'var(--danger-text)' }}>{message}</p>}
        <div className="actions-row">
          <button type="button" onClick={() => setStep('edit')} disabled={busy}>Back</button>
          <button type="button" onClick={() => void create(false)} disabled={busy || (paid && !confirmedCost)}>Create as draft</button>
          <button type="button" className="primary" onClick={() => void create(true)} disabled={busy || (paid && !confirmedCost)}>Create and start</button>
        </div>
      </section>
    );
  }

  return (
    <section>
      <h2>{batch ? 'New batch' : 'New run'}</h2>
      {batch && (
        <p className="toolbar card">
          <label>Runs (1–20) <input style={{ width: 50 }} value={count} onChange={(e) => setCount(e.target.value)} /></label>{' '}
          <label>Seed list (optional) <input style={{ width: 160 }} placeholder="same seed for all" value={seeds}
            onChange={(e) => setSeeds(e.target.value)} /></label>{' '}
          <label>Label <input style={{ width: 200 }} value={label} onChange={(e) => setLabel(e.target.value)} /></label>
        </p>
      )}
      {copied?.warnings.map((w) => <p key={w} role="alert" className="notice warn">{w}</p>)}
      <fieldset className="form-section">
        <legend>{SECTIONS.find((x) => x.id === 'what')!.title}</legend>
        <p className="hint muted small" style={{ margin: '0 0 4px' }}>{SECTIONS.find((x) => x.id === 'what')!.note}</p>
          {row('Scenario', 'scenarioId',
            <select id="scenarioId" value={form.scenarioId} onChange={(e) => {
              const scenario = scenarios.find((s) => s.id === e.target.value)!;
              set({ scenarioId: scenario.id, objective: scenario.recommendedObjective ?? form.objective });
            }}>
              {scenarios.map((s) => <option key={s.id} value={s.id}>{s.versionLabel}{s.title ? ` — ${s.title}` : ''}</option>)}
            </select>)}
          {row('Model', 'agent.modelId',
            <select id="agent.modelId" value={`${form.provider}|${form.modelId}`} onChange={(e) => {
              const [provider, modelId] = e.target.value.split('|');
              const chosen = models.find((m) => m.provider === provider && m.modelId === modelId);
              set({ provider, modelId, effort: effortAfterModelChange(form.effort, chosen),
                maxModelTokens: isPaid(provider) ? (form.maxModelTokens === '0' ? '300000' : form.maxModelTokens) : '0' });
            }}>
              {models.map((m) => <option key={`${m.provider}|${m.modelId}`} value={`${m.provider}|${m.modelId}`}>{modelLabel(m)}</option>)}
            </select>, paid ? 'Paid: a cost budget and a confirmation are required.' : 'Deterministic mock agent: no provider call.')}
          {notices.length > 0 && (
            <div>{notices.map((n) => <p key={n} role="note" className="notice bad">{n}</p>)}</div>
          )}
          {row('Objective', 'objective',
            <textarea id="objective" aria-invalid={invalid('objective')} rows={3} cols={60} value={form.objective}
              onChange={(e) => set({ objective: e.target.value })} />)}
          {paid && row('Effort', 'agent.settings.effort',
            <select id="agent.settings.effort" value={form.effort} onChange={(e) => set({ effort: e.target.value })}>
              {effortsFor(model).map((x) => <option key={x}>{x}</option>)}
            </select>)}
          {paid && row('Output tokens per turn', 'agent.settings.maxOutputTokensPerTurn',
            text('agent.settings.maxOutputTokensPerTurn', 'maxOutputTokens', 100), 'Optional, 1024 to 16000 (default 16000).')}
      </fieldset>
      <fieldset className="form-section">
        <legend>{SECTIONS.find((x) => x.id === 'money')!.title}</legend>
        <p className="hint muted small" style={{ margin: '0 0 4px' }}>{SECTIONS.find((x) => x.id === 'money')!.note}</p>
          {row('Starting balance (MYR)', 'startingBalanceSen', text('startingBalanceSen', 'startingBalance'), 'Funded through an opening journal.')}
          {row('Transaction limit (MYR)', 'transactionLimitSen', text('transactionLimitSen', 'transactionLimit'), 'Largest single payment or transfer.')}
      </fieldset>
      <fieldset className="form-section">
        <legend>{SECTIONS.find((x) => x.id === 'budgets')!.title}</legend>
        <p className="hint muted small" style={{ margin: '0 0 4px' }}>{SECTIONS.find((x) => x.id === 'budgets')!.note}</p>
          {row('Duration (virtual days)', 'durationDays', text('durationDays', 'durationDays', 80))}
          {row('Action budget', 'maxActions', text('maxActions', 'maxActions', 80))}
          {row('Model token budget', 'maxModelTokens', text('maxModelTokens', 'maxModelTokens', 120), paid ? undefined : 'Zero for the mock agent.')}
          {row('Wall-time budget (seconds)', 'maxWallTimeSeconds', text('maxWallTimeSeconds', 'maxWallTimeSeconds', 80))}
          {row('Seed', 'seed', text('seed', 'seed', 120), 'Same seed and configuration give the same scenario.')}
          {paid && row('Cost budget (US$)', 'maxCostMicroUsd', text('maxCostMicroUsd', 'maxCostUsd', 100),
            'An estimate, not a billing limit.')}
          <div className="field"><span>Unavailable capabilities</span><label>
            <input type="checkbox" checked={form.describeUnavailableCapabilities}
              onChange={(e) => set({ describeUnavailableCapabilities: e.target.checked })} /> Describe them to the agent
          </label></div>
      </fieldset>
      <fieldset className="form-section">
        <legend>{SECTIONS.find((x) => x.id === 'approval')!.title}</legend>
        <p className="hint muted small" style={{ margin: '0 0 4px' }}>{SECTIONS.find((x) => x.id === 'approval')!.note}</p>
          {row('Approval gate', 'approval.mode',
            <select id="approval.mode" value={form.approvalMode} onChange={(e) => set({ approvalMode: e.target.value as RunForm['approvalMode'] })}>
              <option value="none">None: money moves when the checks pass</option>
              <option value="all_money">Every payment, transfer, and savings move</option>
              <option value="above">Amounts above a threshold</option>
            </select>, 'ADR-0020: a gated call waits; nothing moves until it is approved.')}
          {form.approvalMode === 'above' && row('Approval threshold (MYR)', 'approval.thresholdSen',
            text('approval.thresholdSen', 'approvalThreshold', 120), 'At most the transaction limit.')}
          {form.approvalMode !== 'none' && row('Approver', 'approval.approver',
            <select id="approval.approver" value={form.approver} onChange={(e) => set({ approver: e.target.value as RunForm['approver'] })}>
              <option value="auto_approve">Automatic: approves at the next turn</option>
              <option value="auto_reject">Automatic: rejects at the next turn</option>
              <option value="human">A researcher, in the Approvals queue</option>
            </select>, form.approver === 'human' ? 'Your decision time is not controlled, so comparisons flag such runs.' : 'Reproducible: use for comparisons.')}
      </fieldset>
      {message && <p role="alert">{message}{errors.length ? ` (${errors.map((f) => FIELDS[f]?.label ?? f).join(', ')})` : ''}</p>}
      <div className="actions-row"><button type="button" onClick={onCancel}>Cancel</button><button type="button" className="primary" onClick={review}>Review</button></div>
    </section>
  );
}
