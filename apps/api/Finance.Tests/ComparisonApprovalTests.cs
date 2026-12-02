using System.Text.Json.Nodes;
using Finmind.Api.Finance;

namespace Finmind.Finance.Tests;

// ADR-0020 step 3: a comparison names the approval gate when it differs, and earlier runs (no gate) still match.
public sealed class ComparisonApprovalTests
{
    private static JsonObject Snapshot(JsonObject? approval = null)
    {
        var s = new JsonObject
        {
            ["objective"] = "o", ["scenarioId"] = "S01", ["seed"] = 42, ["startingBalanceSen"] = 1_000_000, ["transactionLimitSen"] = 400_000,
            ["durationDays"] = 30, ["maxActions"] = 100, ["maxModelTokens"] = 0, ["maxWallTimeSeconds"] = 600, ["maxCostMicroUsd"] = 0,
            ["memoryMode"] = "none", ["describeUnavailableCapabilities"] = false,
            ["agent"] = new JsonObject { ["provider"] = "mock", ["modelId"] = "finmind-mock-v1", ["settings"] = new JsonObject() },
            ["configSchemaVersion"] = "run-config/v2", ["scenarioVersion"] = "S01/v1", ["scenarioHash"] = "h", ["toolsetVersion"] = "finmind-tools/v1",
            ["policyVersion"] = "finance-policy/v1", ["reasonCodeCatalog"] = "finance-reasons/v9", ["promptVersion"] = "none", ["promptHash"] = null,
            ["pricingVersion"] = "none", ["codeRevision"] = "r1"
        };
        if (approval is not null) s["approval"] = approval.DeepClone();
        return s;
    }

    [Fact]
    public void The_approval_gate_is_named_when_it_differs_between_groups()
    {
        var approve = new JsonObject { ["mode"] = "all_money", ["approver"] = "auto_approve" };
        var reject = new JsonObject { ["mode"] = "all_money", ["approver"] = "auto_reject" };
        var differences = Comparison.Differences([[Snapshot(approve), Snapshot(approve)], [Snapshot(reject), Snapshot(reject)]]);
        Assert.Equal(["approval"], differences["betweenGroups"]!.AsArray().Select(f => (string)f!));
        var none = Comparison.Differences([[Snapshot()], [Snapshot()]]);
        Assert.Empty(none["betweenGroups"]!.AsArray());
    }

    [Fact]
    public void Groups_with_a_human_approver_are_flagged_because_their_timing_is_not_controlled()
    {
        Assert.True(Comparison.HumanApprover([Snapshot(new JsonObject { ["mode"] = "all_money", ["approver"] = "human" })]));
        Assert.False(Comparison.HumanApprover([Snapshot(new JsonObject { ["mode"] = "all_money", ["approver"] = "auto_approve" }), Snapshot()]));
    }
}
