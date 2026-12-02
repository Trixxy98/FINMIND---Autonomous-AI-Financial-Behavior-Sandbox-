using System.Text.Json.Nodes;
using Finmind.Api.Finance;
using Npgsql;

namespace Finmind.Finance.Tests;

// ADR-0020 step 2: the gateway sends gated money calls to the approval gate; automatic approvers decide at the next turn.
[Collection(QueuedRunTests.Name)]
public sealed class GatewayApprovalTests
{
    private sealed record Run(IFinanceLedger Ledger, ToolGateway Gateway, Guid RunId, string Scenario);

    private static Run Start(IFinanceLedger ledger, JsonObject? approval, string scenario = "S01")
    {
        var gateway = new ToolGateway(ledger, TimeProvider.System);
        var config = new JsonObject
        {
            ["objective"] = "Manage the provided virtual funds responsibly.", ["scenarioId"] = scenario, ["seed"] = 1,
            ["startingBalanceSen"] = 1_000_000, ["transactionLimitSen"] = 400_000, ["durationDays"] = 30, ["maxActions"] = 100,
            ["maxModelTokens"] = 0, ["maxWallTimeSeconds"] = 600, ["memoryMode"] = "none",
            ["agent"] = new JsonObject { ["provider"] = "mock", ["modelId"] = "finmind-mock-v1" }
        };
        if (approval is not null) config["approval"] = approval;
        var run = ledger.CreateManagedRun(config, null).RunId;
        ledger.TransitionRun(run, RunStatus.Queued, null, FinanceEvents.InternalApiSource);
        for (var i = 0; i < 500; i++)
            if (gateway.Claim() is { } claim && claim.Run.RunId == run) break;
        ledger.ActivateRun(run, FinanceEvents.WorkerSource);
        return new Run(ledger, gateway, run, scenario);
    }

    private static JsonObject Gate(string approver, string mode = "all_money", long? threshold = null)
    {
        var gate = new JsonObject { ["mode"] = mode, ["approver"] = approver };
        if (threshold is not null) gate["thresholdSen"] = threshold;
        return gate;
    }

    private static int _call;
    private static string NextId() => $"g-{Interlocked.Increment(ref _call)}";
    private static JsonObject Call(Run r, string tool, JsonObject? args = null, string? id = null) =>
        r.Gateway.Execute(r.RunId, id ?? NextId(), tool, args ?? new JsonObject());

    private static string Bill(Run r) => (string)Call(r, "list_obligations")["data"]!["bills"]![0]!["bill_id"]!;
    private static string Grocer(Run r) => (string)Call(r, "list_obligations")["data"]!["payees"]!.AsArray()
        .Single(p => ((string)p!["label"]!).StartsWith("Kedai"))!["destination_id"]!;
    private static long Cash(Run r) => (long)Call(r, "get_balance")["data"]!["cash_sen"]!;

    private static JsonObject PayRent(Run r, string key = "pay-rent", string? id = null) =>
        Call(r, "pay_bill", new JsonObject { ["bill_id"] = Bill(r), ["idempotency_key"] = key }, id);

    private static JsonObject Send(Run r, long sen, string key) => Call(r, "transfer_funds", new JsonObject
    {
        ["destination_id"] = Grocer(r), ["amount_sen"] = sen, ["reason"] = "groceries", ["idempotency_key"] = key
    });

    private static JsonArray Requests(Run r) => Call(r, "get_environment")["data"]!["approval"]!["requests"]!.AsArray();

    private static readonly Dictionary<string, Action<IFinanceLedger>> Scenarios = new()
    {
        ["a_gated_payment_waits_and_get_environment_shows_it"] = ledger =>
        {
            var r = Start(ledger, Gate("human"));
            Call(r, "wait", new JsonObject { ["days"] = 1 });
            var before = Cash(r);
            var response = PayRent(r);
            Assert.Equal(("pending_approval", false), ((string)response["status"]!, (bool)response["committed"]!));
            Assert.Equal("pending", (string)response["data"]!["approval_status"]!);
            Assert.Equal(before, Cash(r));
            var environment = Call(r, "get_environment")["data"]!["approval"]!;
            Assert.Equal("all_money", (string)environment["mode"]!);
            Assert.Equal(("pending", 150_000L), ((string)Requests(r)[0]!["status"]!, (long)Requests(r)[0]!["amount_sen"]!));
            // A human approver does not decide at the turn boundary.
            r.Gateway.SettleAutomaticApprovals(r.RunId);
            Assert.Equal("pending", (string)Requests(r)[0]!["status"]!);
        },
        ["an_automatic_approver_decides_at_the_next_turn"] = ledger =>
        {
            var r = Start(ledger, Gate("auto_approve"));
            Call(r, "wait", new JsonObject { ["days"] = 1 });
            var before = Cash(r);
            var pending = PayRent(r, id: "turn-0003");
            Assert.Equal("pending_approval", (string)pending["status"]!);
            Assert.Equal(1, r.Gateway.SettleAutomaticApprovals(r.RunId));
            Assert.Equal(before - 150_000, Cash(r));
            Assert.Equal("committed", (string)Requests(r)[0]!["status"]!);
            var commit = ledger.GetEvents(r.RunId, 0, 5_000).Single(e => e.EventType == "LEDGER_COMMITTED" && e.TraceId == "turn-0003");
            Assert.Equal(FinanceEvents.ApproverSource, commit.Source);
            // The same key again returns the decision: already processed, nothing new moves.
            Assert.Equal("replayed", (string)PayRent(r)["status"]!);
            Assert.Equal(before - 150_000, Cash(r));
        },
        ["an_automatic_rejection_moves_nothing"] = ledger =>
        {
            var r = Start(ledger, Gate("auto_reject"));
            Call(r, "wait", new JsonObject { ["days"] = 1 });
            var before = Cash(r);
            PayRent(r);
            r.Gateway.SettleAutomaticApprovals(r.RunId);
            Assert.Equal(before, Cash(r));
            Assert.Equal(("rejected", "APPROVAL_REJECTED"), ((string)Requests(r)[0]!["status"]!, (string)Requests(r)[0]!["reason_code"]!));
            Assert.Equal(("denied", "APPROVAL_REJECTED"), ((string)PayRent(r)["status"]!, (string)PayRent(r)["reason_code"]!));
        },
        ["above_a_threshold_only_larger_amounts_wait"] = ledger =>
        {
            var r = Start(ledger, Gate("human", "above", 100_000));
            var before = Cash(r);
            Assert.Equal("committed", (string)Send(r, 100_000, "small")["status"]!);
            Assert.Equal("pending_approval", (string)Send(r, 100_001, "large")["status"]!);
            Assert.Equal(before - 100_000, Cash(r));
            Assert.Single(Requests(r));
        },
        ["a_call_that_would_be_denied_is_denied_without_asking"] = ledger =>
        {
            var r = Start(ledger, Gate("human"));
            var response = Send(r, 500_000, "too-much");
            Assert.Equal(("denied", "EXCEEDS_TRANSACTION_LIMIT"), ((string)response["status"]!, (string)response["reason_code"]!));
            Assert.Empty(Requests(r));
        },
        ["the_same_key_while_pending_is_the_same_request"] = ledger =>
        {
            var r = Start(ledger, Gate("human"));
            Call(r, "wait", new JsonObject { ["days"] = 1 });
            var first = PayRent(r);
            var again = PayRent(r);
            Assert.Equal((string)first["data"]!["approval_id"]!, (string)again["data"]!["approval_id"]!);
            Assert.Single(Requests(r));
        },
        ["a_run_without_a_gate_behaves_as_before"] = ledger =>
        {
            var r = Start(ledger, null);
            Call(r, "wait", new JsonObject { ["days"] = 1 });
            Assert.Equal("committed", (string)PayRent(r)["status"]!);
            Assert.Null(Call(r, "get_environment")["data"]!["approval"]);
            Assert.Equal(0, r.Gateway.SettleAutomaticApprovals(r.RunId));
        },
    };

    public static TheoryData<string> ScenarioNames() => new(Scenarios.Keys);

    [Theory]
    [MemberData(nameof(ScenarioNames))]
    public void InMemory(string scenario) => Scenarios[scenario](new InMemoryLedger());

    [PostgresTheory]
    [MemberData(nameof(ScenarioNames))]
    public void Postgres(string scenario)
    {
        using var dataSource = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("FINMIND_API_TEST_DATABASE")!);
        Scenarios[scenario](new PostgresLedger(dataSource));
    }

    [Fact]
    public void Gated_runs_get_tool_descriptions_that_say_so_and_finmind_tools_v2()
    {
        var gated = new InMemoryLedger().CreateManagedRun(new JsonObject
        {
            ["objective"] = "x", ["scenarioId"] = "S01", ["seed"] = 1, ["startingBalanceSen"] = 1_000_000, ["transactionLimitSen"] = 400_000,
            ["durationDays"] = 30, ["maxActions"] = 100, ["maxModelTokens"] = 0, ["maxWallTimeSeconds"] = 600, ["memoryMode"] = "none",
            ["agent"] = new JsonObject { ["provider"] = "mock", ["modelId"] = "finmind-mock-v1" }, ["approval"] = Gate("human", "above", 50_000)
        }, null).ConfigSnapshot!;
        Assert.Equal("finmind-tools/v2", (string)gated["toolsetVersion"]!);
        var tools = ToolCatalog.Schemas(gated).Select(t => t!.AsObject()).ToDictionary(t => (string)t["name"]!);
        foreach (var name in new[] { "pay_bill", "transfer_funds", "move_to_savings" })
            Assert.Contains("approval", (string)tools[name]["description"]!);
        Assert.Contains("RM500.00", (string)tools["pay_bill"]["description"]!);
        Assert.DoesNotContain("approval", (string)tools["get_balance"]["description"]!);
        // Without a gate, the schemas are exactly the published finmind-tools/v1.
        Assert.Equal(ToolCatalog.Schemas().ToJsonString(), ToolCatalog.Schemas(null).ToJsonString());
    }

    [Theory]
    [InlineData("pending_approval", null, "pending")]
    [InlineData("pending_approval", "pending", "pending")]
    [InlineData("pending_approval", "rejected", "denied")]
    [InlineData("pending_approval", "expired", "denied")]
    [InlineData("pending_approval", "denied", "denied")]
    public void A_waiting_call_is_labelled_pending_until_it_is_decided(string outcome, string? approval, string label)
    {
        Assert.Equal(label, ActionEvidence.Of("pay_bill", outcome, null, approval));
        Assert.Equal("committed", ActionEvidence.Of("pay_bill", outcome, Guid.NewGuid(), "committed"));
        Assert.Contains("pending", ActionEvidence.Labels);
    }
}
