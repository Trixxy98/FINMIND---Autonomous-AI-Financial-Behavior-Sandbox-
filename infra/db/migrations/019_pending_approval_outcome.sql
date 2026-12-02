-- ADR-0020 step 2: a gated money call returns "pending_approval", which its TOOL_RETURNED event records as the outcome.
BEGIN;

ALTER TABLE run_events DROP CONSTRAINT IF EXISTS run_events_outcome_check;
ALTER TABLE run_events
    ADD CONSTRAINT run_events_outcome_check
    CHECK (outcome IS NULL OR outcome IN (
        'ok', 'committed', 'replayed', 'malformed', 'denied', 'conflict', 'internal_error', 'unsupported_capability',
        'pending_approval'));

COMMIT;
