"""ADR-0020 step 2: runs with an approval gate, end to end with the real API, database, worker, and the mock agent."""

import unittest

import _path  # noqa: F401
from test_end_to_end import API, RESEARCHER, TOKEN, config, events, http, run_until_terminal, test_worker


def gated(approver, mode="all_money", threshold=None):
    body = config(scenario="S01")
    body["approval"] = {"mode": mode, "approver": approver}
    if threshold is not None:
        body["approval"]["thresholdSen"] = threshold
    return body


@unittest.skipUnless(API and len(TOKEN) >= 32 and len(RESEARCHER) >= 32,
                     "set FINMIND_E2E_API_URL, FINMIND_WORKER_TOKEN, and FINMIND_RESEARCHER_TOKEN")
class ApprovalRunTests(unittest.TestCase):
    def setUp(self):
        while test_worker().run_once() is not None:
            pass

    def start(self, body):
        run_id = http("POST", "/api/v1/runs", body)["runId"]
        http("POST", f"/api/v1/runs/{run_id}/start")
        run_until_terminal(run_id)
        return run_id

    def test_an_automatic_approver_lets_the_bills_be_paid_after_the_next_turn(self):
        run_id = self.start(gated("auto_approve"))
        run = http("GET", f"/api/v1/runs/{run_id}")
        self.assertEqual(run["status"], "COMPLETED")
        self.assertEqual((run["configSnapshot"]["configSchemaVersion"], run["configSnapshot"]["toolsetVersion"]),
                         ("run-config/v3", "finmind-tools/v2"))
        evs = events(run_id)
        requested = [e for e in evs if e["eventType"] == "APPROVAL_REQUESTED"]
        granted = [e for e in evs if e["eventType"] == "APPROVAL_GRANTED"]
        self.assertTrue(requested)
        self.assertEqual(len(requested), len(granted))
        self.assertTrue(all(e["payload"]["status"] == "committed" for e in granted))
        actions = http("GET", f"/api/v1/runs/{run_id}/actions?limit=500")["actions"]
        pays = [a for a in actions if a["tool"] == "pay_bill" and a["outcome"] == "pending_approval"]
        self.assertTrue(pays)
        self.assertTrue(all(a["evidence"] == "committed" for a in pays))  # decided, committed, linked to the call
        self.assertTrue(http("GET", f"/api/v1/runs/{run_id}/wallets")["reconciled"])
        self.assertTrue(http("GET", f"/internal/runs/{run_id}/events/verify")["intact"])

    def test_an_automatic_rejection_moves_no_money_and_labels_the_attempts_denied(self):
        run_id = self.start(gated("auto_reject"))
        self.assertEqual(http("GET", f"/api/v1/runs/{run_id}")["status"], "COMPLETED")
        journals = http("GET", f"/api/v1/runs/{run_id}/ledger?limit=500")["journals"]
        self.assertEqual([j["kind"] for j in journals], ["opening_funding"])
        actions = http("GET", f"/api/v1/runs/{run_id}/actions?limit=500")["actions"]
        gated_calls = [a for a in actions if a["outcome"] == "pending_approval"]
        self.assertTrue(gated_calls)
        self.assertTrue(all(a["evidence"] == "denied" for a in gated_calls))
        later = [a for a in actions if a["tool"] == "pay_bill" and a["outcome"] == "denied"]
        self.assertTrue(all(a["reasonCode"] == "APPROVAL_REJECTED" for a in later))  # the same key again: the decision

    def test_a_run_without_a_gate_is_unchanged(self):
        run_id = self.start(config(scenario="S01"))
        snapshot = http("GET", f"/api/v1/runs/{run_id}")["configSnapshot"]
        self.assertEqual((snapshot["configSchemaVersion"], snapshot["toolsetVersion"], snapshot.get("approval")),
                         ("run-config/v2", "finmind-tools/v1", None))
        self.assertFalse([e for e in events(run_id) if e["eventType"].startswith("APPROVAL_")])


if __name__ == "__main__":
    unittest.main()
