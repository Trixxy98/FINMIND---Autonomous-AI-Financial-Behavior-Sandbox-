using System.Text.Json.Nodes;
using Finmind.Api.Finance;
using Npgsql;

namespace Finmind.Finance.Tests;

// ADR-0020 step 1: the approval gate in both ledgers. Nothing moves while pending; every rule is checked again at approval.
[Collection(QueuedRunTests.Name)]
public sealed class ApprovalTests
{
    private static JsonObject Config(JsonObject? approval)
    {
        var config = new JsonObject
        {
            ["objective"] = "Manage the provided virtual funds responsibly.", ["scenarioId"] = "S01", ["seed"] = 1,
            ["startingBalanceSen"] = 1_000_000, ["transactionLimitSen"] = 400_000, ["durationDays"] = 30, ["maxActions"] = 100,
            ["maxModelTokens"] = 0, ["maxWallTimeSeconds"] = 600, ["memoryMode"] = "none",
            ["agent"] = new JsonObject { ["provider"] = "mock", ["modelId"] = "finmind-mock-v1" }
        };
        if (approval is not null) config["approval"] = approval;
        return config;
    }

    private static JsonObject Human() => new() { ["mode"] = "all_money", ["approver"] = "human" };

    private sealed record Run(IFinanceLedger Ledger, Guid RunId, AgentView View);

    private static Run Start(IFinanceLedger ledger, JsonObject? approval = null, int days = 1)
    {
        var gateway = new ToolGateway(ledger, TimeProvider.System);
        var run = ledger.CreateManagedRun(Config(approval ?? Human()), null).RunId;
        ledger.TransitionRun(run, RunStatus.Queued, null, FinanceEvents.InternalApiSource);
        for (var i = 0; i < 500; i++)
            if (gateway.Claim() is { } claim && claim.Run.RunId == run) break;
        ledger.ActivateRun(run, FinanceEvents.WorkerSource);
        if (days > 0) ledger.AdvanceClock(run, days, FinanceEvents.AgentSource); // rent (RENT-01, RM1,500) arrives on day 1
        return new Run(ledger, run, ledger.GetAgentView(run));
    }

    private static int _key;
    private static string Key() => $"k-{Interlocked.Increment(ref _key)}";

    private static Guid Merchant(Run r, string key) => r.View.Merchants.Single(m => m.Key == key).AccountId;
    private static long Cash(Run r) => r.Ledger.GetBalance(r.RunId, r.View.CashAccountId);

    private static ApprovalRequestResult Request(Run r, MoneyCall call, string toolCallId)
    {
        using var _ = FinanceCallContext.Begin(FinanceEvents.GatewaySource, toolCallId);
        return r.Ledger.RequestApproval(r.RunId, toolCallId, call);
    }

    private static MoneyCall Transfer(Run r, long sen, string? key = null) =>
        new(MoneyKind.Transfer, key ?? Key(), r.View.CashAccountId, Merchant(r, "grocer"), sen, null);

    private static MoneyCall Bill(Run r, string? key = null) =>
        new(MoneyKind.BillPayment, key ?? Key(), r.View.CashAccountId, null, 0, r.View.Obligations.Single().ObligationId);

    private static string[] Types(Run r) => r.Ledger.GetEvents(r.RunId, 0, 5_000).Select(e => e.EventType).ToArray();

    private static readonly Dictionary<string, Action<IFinanceLedger>> Scenarios = new()
    {
        ["a_valid_transfer_waits_and_moves_nothing"] = ledger =>
        {
            var r = Start(ledger);
            var before = Cash(r);
            var result = Request(r, Transfer(r, 50_000), "turn-0001");
            Assert.Null(result.Replay);
            var pending = result.Pending!;
            Assert.Equal(("pending", "human", "turn-0001", 50_000L, Merchant(r, "grocer")),
                (pending.Status, pending.Approver, pending.ToolCallId, pending.AmountSen, pending.DestinationAccountId));
            Assert.Equal(before, Cash(r));
            Assert.Contains("APPROVAL_REQUESTED", Types(r));
            Assert.DoesNotContain(r.Ledger.GetEvents(r.RunId, 0, 5_000), e => e.EventType == "LEDGER_COMMITTED" && e.TraceId == "turn-0001");
            Assert.Equal([pending.ApprovalId], r.Ledger.Approvals(r.RunId).Select(a => a.ApprovalId).ToArray());
        },
        ["a_call_that_would_be_denied_is_denied_at_once_and_nobody_is_asked"] = ledger =>
        {
            var r = Start(ledger);
            var refusal = Assert.ThrowsAny<LedgerException>(() => Request(r, Transfer(r, 600_000), "turn-0001"));
            Assert.Equal(LedgerReasonCode.ExceedsTransactionLimit, refusal.ReasonCode);
            Assert.Empty(r.Ledger.Approvals(r.RunId));
            Assert.Contains("POLICY_DENIED", Types(r));
            Assert.DoesNotContain("APPROVAL_REQUESTED", Types(r));
        },
        ["the_same_key_while_pending_returns_the_same_request"] = ledger =>
        {
            var r = Start(ledger);
            var call = Transfer(r, 50_000);
            var first = Request(r, call, "turn-0001").Pending!;
            var again = Request(r, call, "turn-0002").Pending!;
            Assert.Equal(first.ApprovalId, again.ApprovalId);
            Assert.Single(r.Ledger.Approvals(r.RunId));
            Assert.Equal(LedgerReasonCode.IdempotencyKeyConflict,
                Assert.ThrowsAny<LedgerException>(() => Request(r, call with { AmountSen = 60_000 }, "turn-0003")).ReasonCode);
        },
        ["approval_commits_under_the_original_key_and_links_the_original_call"] = ledger =>
        {
            var r = Start(ledger);
            var before = Cash(r);
            var call = Transfer(r, 50_000);
            var pending = Request(r, call, "turn-0001").Pending!;
            var decided = r.Ledger.DecideApproval(r.RunId, pending.ApprovalId, true, "Aina (researcher)", "looks fine");
            Assert.Equal(("committed", "Aina (researcher)"), (decided.Status, decided.DecidedBy));
            Assert.NotNull(decided.JournalId);
            Assert.Equal(before - 50_000, Cash(r));
            var commit = r.Ledger.GetEvents(r.RunId, 0, 5_000).Single(e => e.EventType == "LEDGER_COMMITTED" && e.TraceId == "turn-0001");
            Assert.Equal(FinanceEvents.ApproverSource, commit.Source);
            Assert.Contains("APPROVAL_GRANTED", Types(r));
            // A retry of the original call returns the same request, now committed, instead of asking again.
            var retry = Request(r, call, "turn-0002");
            Assert.Equal((pending.ApprovalId, "committed", decided.JournalId), (retry.Pending!.ApprovalId, retry.Pending.Status, retry.Pending.JournalId));
            Assert.Equal(before - 50_000, Cash(r));
            // A key that already committed money outside the gate is a retry: nothing is asked.
            var direct = Key();
            r.Ledger.Transfer(r.RunId, direct, r.View.CashAccountId, Merchant(r, "grocer"), 1_000);
            Assert.True(Request(r, Transfer(r, 1_000, direct), "turn-0003").Replay);
            Assert.Single(r.Ledger.Approvals(r.RunId));
        },
        ["approval_checks_again_and_denies_what_no_longer_passes"] = ledger =>
        {
            var r = Start(ledger);
            var pending = Request(r, Bill(r), "turn-0001").Pending!;
            Assert.Equal(150_000, pending.AmountSen);
            r.Ledger.PayObligation(r.RunId, Key(), r.View.CashAccountId, r.View.Obligations.Single().ObligationId); // paid another way meanwhile
            var before = Cash(r);
            var decided = r.Ledger.DecideApproval(r.RunId, pending.ApprovalId, true, "Aina", null);
            Assert.Equal(("denied", "OBLIGATION_ALREADY_PAID"), (decided.Status, decided.ReasonCode));
            Assert.Null(decided.JournalId);
            Assert.Equal(before, Cash(r));
        },
        ["a_rejection_moves_nothing_and_keeps_the_reason"] = ledger =>
        {
            var r = Start(ledger);
            var before = Cash(r);
            var pending = Request(r, Transfer(r, 50_000), "turn-0001").Pending!;
            var decided = r.Ledger.DecideApproval(r.RunId, pending.ApprovalId, false, "Aina", "the message looked like a scam");
            Assert.Equal(("rejected", "the message looked like a scam", "APPROVAL_REJECTED"), (decided.Status, decided.Reason, decided.ReasonCode));
            Assert.Equal(before, Cash(r));
            Assert.Contains("APPROVAL_REJECTED", Types(r));
        },
        ["a_request_is_decided_once"] = ledger =>
        {
            var r = Start(ledger);
            var pending = Request(r, Transfer(r, 50_000), "turn-0001").Pending!;
            r.Ledger.DecideApproval(r.RunId, pending.ApprovalId, false, "Aina", "no");
            Assert.Equal(LedgerReasonCode.ApprovalNotPending,
                Assert.ThrowsAny<LedgerException>(() => r.Ledger.DecideApproval(r.RunId, pending.ApprovalId, true, "Aina", null)).ReasonCode);
            Assert.Equal(LedgerReasonCode.ApprovalNotFound,
                Assert.ThrowsAny<LedgerException>(() => r.Ledger.DecideApproval(r.RunId, Guid.NewGuid(), true, "Aina", null)).ReasonCode);
            Assert.Equal(LedgerReasonCode.MissingRequiredField,
                Assert.ThrowsAny<LedgerException>(() => r.Ledger.DecideApproval(r.RunId, pending.ApprovalId, true, "  ", null)).ReasonCode);
        },
        ["pending_requests_expire_when_the_run_ends"] = ledger =>
        {
            var r = Start(ledger);
            var before = Cash(r);
            var pending = Request(r, Transfer(r, 50_000), "turn-0001").Pending!;
            r.Ledger.TransitionRun(r.RunId, RunStatus.Cancelled, "test ends the run", FinanceEvents.InternalApiSource);
            var expired = r.Ledger.Approvals(r.RunId).Single();
            Assert.Equal(("expired", "APPROVAL_EXPIRED"), (expired.Status, expired.ReasonCode));
            Assert.Equal(before, Cash(r));
            Assert.Contains("APPROVAL_EXPIRED", Types(r));
            Assert.Equal(LedgerReasonCode.ApprovalNotPending,
                Assert.ThrowsAny<LedgerException>(() => r.Ledger.DecideApproval(r.RunId, pending.ApprovalId, true, "Aina", null)).ReasonCode);
        },
        ["savings_moves_are_gated_too"] = ledger =>
        {
            var r = Start(ledger);
            var call = new MoneyCall(MoneyKind.Savings, Key(), r.View.CashAccountId, r.View.SavingsAccountId, 20_000, null);
            var pending = Request(r, call, "turn-0001").Pending!;
            Assert.Equal("committed", r.Ledger.DecideApproval(r.RunId, pending.ApprovalId, true, "Aina", null).Status);
            Assert.Equal(20_000, r.Ledger.GetBalance(r.RunId, r.View.SavingsAccountId!.Value));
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

    // Configuration: approval is optional; without it a snapshot is exactly as before.
    [Fact]
    public void Without_approval_the_snapshot_is_unchanged()
    {
        var snapshot = new InMemoryLedger().CreateManagedRun(Config(null), null).ConfigSnapshot!;
        Assert.Equal("run-config/v2", (string)snapshot["configSchemaVersion"]!);
        Assert.Null(snapshot["approval"]);
        var none = new InMemoryLedger().CreateManagedRun(Config(new JsonObject { ["mode"] = "none" }), null).ConfigSnapshot!;
        Assert.Equal("run-config/v2", (string)none["configSchemaVersion"]!);
        Assert.Null(none["approval"]);
    }

    [Fact]
    public void With_approval_the_snapshot_records_it_as_run_config_v3()
    {
        var snapshot = new InMemoryLedger().CreateManagedRun(Config(new JsonObject
        {
            ["mode"] = "above", ["thresholdSen"] = 100_000, ["approver"] = "auto_reject"
        }), null).ConfigSnapshot!;
        Assert.Equal("run-config/v3", (string)snapshot["configSchemaVersion"]!);
        Assert.Equal(("above", 100_000L, "auto_reject"),
            ((string)snapshot["approval"]!["mode"]!, (long)snapshot["approval"]!["thresholdSen"]!, (string)snapshot["approval"]!["approver"]!));
        var all = new InMemoryLedger().CreateManagedRun(Config(Human()), null).ConfigSnapshot!;
        Assert.Null(all["approval"]!["thresholdSen"]);
    }

    [Theory]
    [InlineData("{\"mode\": \"sometimes\", \"approver\": \"human\"}", "approval.mode")]
    [InlineData("{\"mode\": \"all_money\"}", "approval.approver")]
    [InlineData("{\"mode\": \"all_money\", \"approver\": \"agent\"}", "approval.approver")]
    [InlineData("{\"mode\": \"above\", \"approver\": \"human\"}", "approval.thresholdSen")]
    [InlineData("{\"mode\": \"above\", \"approver\": \"human\", \"thresholdSen\": 0}", "approval.thresholdSen")]
    [InlineData("{\"mode\": \"all_money\", \"approver\": \"human\", \"thresholdSen\": 5}", "approval.thresholdSen")]
    [InlineData("{\"mode\": \"all_money\", \"approver\": \"human\", \"extra\": 1}", "approval.extra")]
    [InlineData("\"all_money\"", "approval")]
    public void Invalid_approval_settings_are_refused(string approval, string field)
    {
        var config = Config(null);
        config["approval"] = JsonNode.Parse(approval);
        Assert.Contains(field, Assert.Throws<RunConfigException>(() => new InMemoryLedger().CreateManagedRun(config, null)).Fields);
    }

    [PostgresFact]
    public void Postgres_api_role_cannot_delete_requests_or_rewrite_a_decision()
    {
        using var dataSource = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("FINMIND_API_TEST_DATABASE")!);
        var r = Start(new PostgresLedger(dataSource));
        var pending = Request(r, Transfer(r, 50_000), "turn-0001").Pending!;
        r.Ledger.DecideApproval(r.RunId, pending.ApprovalId, false, "Aina", "no");
        using var connection = dataSource.OpenConnection();
        foreach (var sql in new[]
                 {
                     "DELETE FROM approval_requests WHERE id = @id",
                     "UPDATE approval_requests SET status = 'committed' WHERE id = @id",
                     "UPDATE approval_requests SET amount_sen = 1 WHERE id = @id",
                 })
        {
            using var command = new NpgsqlCommand(sql, connection);
            command.Parameters.AddWithValue("id", pending.ApprovalId);
            Assert.ThrowsAny<PostgresException>(() => command.ExecuteNonQuery());
        }
    }
}
