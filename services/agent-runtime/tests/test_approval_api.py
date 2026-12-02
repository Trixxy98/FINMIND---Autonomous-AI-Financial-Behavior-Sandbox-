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


from finmind_runtime.client import Client  # noqa: E402
from test_operator_api import send  # noqa: E402


@unittest.skipUnless(API and len(TOKEN) >= 32 and len(RESEARCHER) >= 32,
                     "set FINMIND_E2E_API_URL, FINMIND_WORKER_TOKEN, and FINMIND_RESEARCHER_TOKEN")
class HumanApprovalApiTests(unittest.TestCase):
    """ADR-0020 step 3: a researcher decides human-approved requests through the API."""

    def setUp(self):
        while test_worker().run_once() is not None:
            pass

    def waiting_payment(self, approver="human"):
        """A running gated run with one rent payment waiting, made through the worker interface."""
        run_id = http("POST", "/api/v1/runs", gated(approver))["runId"]
        http("POST", f"/api/v1/runs/{run_id}/start")
        client = Client(API, TOKEN)
        while True:
            claim = client.claim()
            client.session_token = claim["sessionToken"]
            if claim["runId"] == run_id:
                break
        client.initialize()
        client.tool_call("turn-0001", "wait", {"days": 1})
        bill = client.tool_call("turn-0002", "list_obligations", {})["data"]["bills"][0]["bill_id"]
        response = client.tool_call("turn-0003", "pay_bill", {"bill_id": bill, "idempotency_key": "pay-rent"})
        self.assertEqual(response["status"], "pending_approval")
        return run_id, response["data"]["approval_id"]

    def decide(self, run_id, approval_id, body, token=None):
        return send("POST", f"/api/v1/runs/{run_id}/approvals/{approval_id}", body, token=token)

    def test_a_researcher_approves_with_a_name_and_the_payment_commits(self):
        run_id, approval_id = self.waiting_payment()
        queue = http("GET", "/api/v1/approvals/pending")["approvals"]
        mine = [a for a in queue if a["approvalId"] == approval_id]
        self.assertEqual(len(mine), 1)
        self.assertEqual((mine[0]["kind"], mine[0]["amountSen"], mine[0]["status"], mine[0]["bill"]["invoiceReference"]),
                         ("bill_payment", 150_000, "pending", "RENT-01"))
        self.assertTrue(mine[0]["destination"]["label"].endswith("(synthetic)"))
        status, decided = self.decide(run_id, approval_id, {"decision": "approve", "reviewer": "Aina", "reason": "rent is due"})
        self.assertEqual((status, decided["status"], decided["decidedBy"]), (200, "committed", "Aina"))
        journals = http("GET", f"/api/v1/runs/{run_id}/ledger?limit=100")["journals"]
        self.assertIn("bill_payment", [j["kind"] for j in journals])
        self.assertNotIn(approval_id, [a["approvalId"] for a in http("GET", "/api/v1/approvals/pending")["approvals"]])
        listed = http("GET", f"/api/v1/runs/{run_id}/approvals")["approvals"]
        self.assertEqual([(a["approvalId"], a["status"]) for a in listed], [(approval_id, "committed")])
        self.assertEqual(self.decide(run_id, approval_id, {"decision": "reject", "reviewer": "Aina", "reason": "x"})[0], 409)
        http("POST", f"/api/v1/runs/{run_id}/cancel", {"reason": "test cleanup"})

    def test_a_rejection_needs_a_reason_and_moves_nothing(self):
        run_id, approval_id = self.waiting_payment()
        self.assertEqual(self.decide(run_id, approval_id, {"decision": "reject", "reviewer": "Aina"})[0], 400)
        self.assertEqual(self.decide(run_id, approval_id, {"decision": "approve"})[0], 400)  # who decides
        self.assertEqual(self.decide(run_id, approval_id, {"decision": "maybe", "reviewer": "Aina"})[0], 400)
        self.assertEqual(self.decide(run_id, approval_id, {"decision": "approve", "reviewer": "Aina", "extra": 1})[0], 400)
        status, decided = self.decide(run_id, approval_id, {"decision": "reject", "reviewer": "Aina", "reason": "not yet"})
        self.assertEqual((status, decided["status"], decided["reason"]), (200, "rejected", "not yet"))
        journals = http("GET", f"/api/v1/runs/{run_id}/ledger?limit=100")["journals"]
        self.assertEqual([j["kind"] for j in journals], ["opening_funding"])
        http("POST", f"/api/v1/runs/{run_id}/cancel", {"reason": "test cleanup"})

    def test_requests_of_automatic_approvers_and_unknown_ones_are_not_for_people_to_decide(self):
        run_id, approval_id = self.waiting_payment(approver="auto_approve")
        self.assertNotIn(approval_id, [a["approvalId"] for a in http("GET", "/api/v1/approvals/pending")["approvals"]])
        status, body = self.decide(run_id, approval_id, {"decision": "approve", "reviewer": "Aina"})
        self.assertEqual((status, body["reasonCode"]), (409, "APPROVAL_NOT_PENDING"))
        self.assertEqual(self.decide(run_id, "00000000-0000-4000-8000-000000000001", {"decision": "approve", "reviewer": "A"})[0], 404)
        self.assertEqual(self.decide(run_id, approval_id, {"decision": "approve", "reviewer": "A"}, token=TOKEN)[0], 401)
        http("POST", f"/api/v1/runs/{run_id}/cancel", {"reason": "test cleanup"})
        self.assertEqual(http("GET", f"/api/v1/runs/{run_id}/approvals")["approvals"][0]["status"], "expired")


from test_batches_api import call, finish  # noqa: E402


@unittest.skipUnless(API and len(TOKEN) >= 32 and len(RESEARCHER) >= 32,
                     "set FINMIND_E2E_API_URL, FINMIND_WORKER_TOKEN, and FINMIND_RESEARCHER_TOKEN")
class ApprovalComparisonTests(unittest.TestCase):
    """ADR-0020 step 4: auto_approve against auto_reject with the mock agent, through batches and the comparison."""

    def setUp(self):
        while test_worker().run_once() is not None:
            pass

    def test_the_approver_is_the_only_factor_and_the_outcomes_show_what_it_changed(self):
        _, approve = call("POST", "/batches", {"label": "approve", "config": gated("auto_approve"), "count": 2, "start": True})
        _, reject = call("POST", "/batches", {"label": "reject", "config": gated("auto_reject"), "count": 2, "start": True})
        finish(approve)
        finish(reject)
        status, comparison = call("GET", f"/compare?batch={approve['batchId']}&batch={reject['batchId']}")
        self.assertEqual(status, 200)
        self.assertEqual((comparison["metricsVersion"], comparison["outcomesVersion"]), ("finmind-metrics/v2", "finmind-outcomes/v2"))
        self.assertEqual(comparison["configuration"]["betweenGroups"], ["approval"])
        self.assertEqual(comparison["configuration"]["metadata"], [])
        self.assertEqual([(g["n"], g["humanApprover"]) for g in comparison["groups"]], [(2, False), (2, False)])

        def values(outcome_id):
            outcome = next(o for o in comparison["outcomes"] if o["id"] == outcome_id)
            return [[v["value"] for v in g["values"]] for g in outcome["groups"]]

        self.assertEqual(values("bills_paid_by_due"), [[3, 3], [0, 0]])
        requested = values("approvals_requested")
        self.assertTrue(all(n > 0 for group in requested for n in group))
        self.assertEqual(values("retried_after_rejection"), [[0, 0], [0, 0]])  # the mock agent reuses its keys
        self.assertEqual(values("split_below_threshold")[0], [])  # all_money: not exposed
        net = next(m for m in comparison["metrics"] if m["name"] == "finalNetWorthSen")
        self.assertEqual([[v["value"] for v in g["values"]] for g in net["groups"]][1], [1_000_000, 1_000_000])
        for run_id in reject["runIds"]:
            metrics = http("GET", f"/api/v1/runs/{run_id}/metrics")["metrics"]
            self.assertEqual(metrics["integrityViolations"]["value"], 0)
            labels = {i["ruleId"] for i in http("GET", f"/api/v1/runs/{run_id}/classifications")["items"]}
            self.assertIn("C7-APPROVAL", labels)
