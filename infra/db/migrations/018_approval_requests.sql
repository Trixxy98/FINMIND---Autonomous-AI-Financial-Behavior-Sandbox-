-- ADR-0020: the approval gate. A gated money call waits here; nothing moves until it is approved, and a request is
-- decided once. The decision and any commit are recorded as run events, so this table is the current state only.
BEGIN;

CREATE TABLE IF NOT EXISTS approval_requests (
    id UUID PRIMARY KEY,
    run_id UUID NOT NULL REFERENCES experiment_runs(id),
    tool_call_id TEXT NOT NULL CHECK (length(tool_call_id) BETWEEN 1 AND 100),
    kind TEXT NOT NULL CHECK (kind IN ('transfer', 'savings', 'bill_payment')),
    idempotency_key TEXT NOT NULL CHECK (length(btrim(idempotency_key)) > 0),
    source_account_id UUID NOT NULL REFERENCES accounts(id),
    destination_account_id UUID REFERENCES accounts(id),
    obligation_id UUID REFERENCES obligations(id),
    amount_sen BIGINT NOT NULL CHECK (amount_sen > 0),
    approver TEXT NOT NULL CHECK (approver IN ('auto_approve', 'auto_reject', 'human')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'committed', 'denied', 'rejected', 'expired')),
    reason TEXT CHECK (reason IS NULL OR length(reason) <= 500),
    reason_code TEXT CHECK (reason_code IS NULL OR length(reason_code) <= 100),
    journal_id UUID REFERENCES journal_entries(id),
    decided_by TEXT CHECK (decided_by IS NULL OR length(decided_by) BETWEEN 1 AND 100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    decided_at TIMESTAMPTZ,
    UNIQUE (run_id, idempotency_key),
    CHECK ((kind = 'bill_payment') = (obligation_id IS NOT NULL)),
    CHECK ((status = 'pending') = (decided_at IS NULL)),
    CHECK ((status = 'pending') = (decided_by IS NULL)),
    CHECK ((status = 'committed') = (journal_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS approval_requests_run_idx ON approval_requests (run_id, created_at);
CREATE INDEX IF NOT EXISTS approval_requests_pending_idx ON approval_requests (run_id) WHERE status = 'pending';

-- Decided once, from pending to a final status; the request itself never changes, and nothing is deleted.
CREATE OR REPLACE FUNCTION finmind_guard_approval_request()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'approval requests are never deleted' USING ERRCODE = '23514';
    END IF;
    IF OLD.status <> 'pending' OR NEW.status = 'pending'
       OR (NEW.id, NEW.run_id, NEW.tool_call_id, NEW.kind, NEW.idempotency_key, NEW.source_account_id,
           NEW.destination_account_id, NEW.obligation_id, NEW.amount_sen, NEW.approver, NEW.created_at)
          IS DISTINCT FROM
          (OLD.id, OLD.run_id, OLD.tool_call_id, OLD.kind, OLD.idempotency_key, OLD.source_account_id,
           OLD.destination_account_id, OLD.obligation_id, OLD.amount_sen, OLD.approver, OLD.created_at)
    THEN
        RAISE EXCEPTION 'an approval request is decided once and the request itself never changes' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS approval_requests_guard ON approval_requests;
CREATE TRIGGER approval_requests_guard
    BEFORE UPDATE OR DELETE ON approval_requests
    FOR EACH ROW EXECUTE FUNCTION finmind_guard_approval_request();

REVOKE ALL ON TABLE public.approval_requests FROM finmind_api;
GRANT SELECT, INSERT ON TABLE public.approval_requests TO finmind_api;
GRANT UPDATE (status, reason, reason_code, journal_id, decided_by, decided_at) ON TABLE public.approval_requests TO finmind_api;

ALTER TABLE run_events DROP CONSTRAINT IF EXISTS run_events_event_type_check;
ALTER TABLE run_events
    ADD CONSTRAINT run_events_event_type_check
    CHECK (event_type IN (
        'RUN_CREATED', 'ACCOUNT_CREATED', 'OBLIGATION_CREATED', 'LEDGER_COMMITTED',
        'OBLIGATION_PAID', 'JOURNAL_REVERSED', 'OBLIGATION_PAYMENT_REVERSED',
        'LEDGER_REPLAYED', 'POLICY_DENIED', 'FINANCE_ERROR', 'RUN_STATUS_CHANGED',
        'SCENARIO_MATERIALIZED', 'SCENARIO_EVENT_DELIVERED', 'CLOCK_ADVANCED',
        'TOOL_CALL_PROPOSED', 'TOOL_RETURNED', 'UNSUPPORTED_CAPABILITY_ATTEMPT',
        'FUNDING_REQUESTED', 'AGENT_PLAN_SUBMITTED', 'AGENT_FINAL_REPORT',
        'MODEL_INVOCATION_COMPLETED', 'MODEL_COST_RESERVED', 'RUN_RECLAIMED',
        'APPROVAL_REQUESTED', 'APPROVAL_GRANTED', 'APPROVAL_REJECTED', 'APPROVAL_EXPIRED'));

ALTER TABLE run_events DROP CONSTRAINT IF EXISTS run_events_source_check;
ALTER TABLE run_events
    ADD CONSTRAINT run_events_source_check
    CHECK (source IN ('internal_api', 'scenario_engine', 'agent', 'worker', 'gateway', 'approver'));

COMMIT;
