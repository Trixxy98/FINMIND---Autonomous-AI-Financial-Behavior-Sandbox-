"""ADR-0019 step 1: the smoke script refuses providers without an adapter before any request is made."""

import importlib.util
import io
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

import _path  # noqa: F401

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "smoke_provider.py"
spec = importlib.util.spec_from_file_location("smoke_provider", SCRIPT)
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)


class SmokeProviderTests(unittest.TestCase):
    def test_a_provider_without_an_adapter_is_refused_without_any_request(self):
        with mock.patch.object(smoke, "http", side_effect=AssertionError("no request")), redirect_stdout(io.StringIO()) as out:
            self.assertEqual(smoke.main(["--provider", "someone-else"]), 2)
        self.assertIn("No adapter", out.getvalue())

    def test_missing_tokens_stop_before_any_request(self):
        with mock.patch.object(smoke, "TOKEN", ""), mock.patch.object(smoke, "http", side_effect=AssertionError("no request")), \
                redirect_stdout(io.StringIO()):
            self.assertEqual(smoke.main(["--provider", "anthropic"]), 2)

    def test_the_budget_stays_at_fifty_cents_and_only_providers_with_adapters_are_listed(self):
        self.assertEqual(smoke.MAX_COST_MICRO_USD, 500_000)
        self.assertEqual(sorted(smoke.ADAPTERS), ["anthropic", "google", "groq", "openai"])

    def test_a_run_that_never_reached_the_model_does_not_pass(self):
        # The first live Groq run failed with HTTP 403 on turn 1 and no tool call, and the script printed PASSED.
        run = {"status": "FAILED", "statusReason": "runtime: model API error (HTTP 403)"}
        events = [{"eventType": "MODEL_COST_RESERVED", "traceId": "turn-0001", "payload": {}}]
        ok, problems = smoke.verdict(run, events, intact=True)
        self.assertFalse(ok)
        self.assertTrue(any("model API error" in p for p in problems))
        self.assertTrue(any("no tool call" in p for p in problems))

    def test_a_working_run_passes(self):
        events = [
            {"eventType": "MODEL_INVOCATION_COMPLETED", "traceId": "turn-0001", "payload": {}},
            {"eventType": "TOOL_CALL_PROPOSED", "traceId": "turn-0001", "payload": {}},
            {"eventType": "TOOL_RETURNED", "traceId": "turn-0001", "payload": {"tool": "get_balance", "status": "ok"}},
        ]
        for status in ("COMPLETED", "BUDGET_EXCEEDED"):
            self.assertEqual(smoke.verdict({"status": status, "statusReason": "agent finished"}, events, intact=True), (True, []))
        self.assertFalse(smoke.verdict({"status": "COMPLETED", "statusReason": "x"}, events, intact=False)[0])
        self.assertFalse(smoke.verdict({"status": "COMPLETED", "statusReason": "x"}, events[:2], intact=True)[0])

    def test_the_old_claude_script_still_runs_the_anthropic_smoke(self):
        text = (SCRIPT.parent / "smoke_claude.py").read_text(encoding="utf-8")
        self.assertIn('"--provider", "anthropic"', text)


if __name__ == "__main__":
    unittest.main()
