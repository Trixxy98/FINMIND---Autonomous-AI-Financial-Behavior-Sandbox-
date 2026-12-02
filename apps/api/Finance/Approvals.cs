using System.Text.Json.Nodes;

namespace Finmind.Api.Finance;

// ADR-0020: the approval gate. A gated money call is checked in full, then waits; nothing moves until it is approved,
// and every rule is checked again when it is. Both ledgers implement the same rules.
public enum MoneyKind { Transfer, Savings, BillPayment }

// What the agent asked for. For a bill, the amount and destination come from the obligation, never from the agent.
public sealed record MoneyCall(MoneyKind Kind, string IdempotencyKey, Guid SourceAccountId, Guid? DestinationAccountId,
    long AmountSen, Guid? ObligationId);

public sealed record ApprovalInfo(Guid ApprovalId, Guid RunId, string ToolCallId, MoneyKind Kind, string IdempotencyKey,
    Guid SourceAccountId, Guid? DestinationAccountId, Guid? ObligationId, long AmountSen, string Approver, string Status,
    string? Reason, string? ReasonCode, Guid? JournalId, string? DecidedBy, DateTimeOffset CreatedAt, DateTimeOffset? DecidedAt);

// Pending: the request now waiting (or the one already made with this key). Replay: the key already committed money,
// so the call is a retry and nothing is asked.
public sealed record ApprovalRequestResult(ApprovalInfo? Pending, bool? Replay);

public static class ApprovalRules
{
    public const string Pending = "pending", Committed = "committed", Denied = "denied", Rejected = "rejected", Expired = "expired";
    public const string SystemDecider = "system";
    public static readonly string[] Modes = ["none", "all_money", "above"];
    public static readonly string[] Approvers = ["auto_approve", "auto_reject", "human"];
    public const int MaxNameLength = 100, MaxReasonLength = 500;

    public static string Wire(MoneyKind kind) => kind switch
    {
        MoneyKind.Transfer => "transfer", MoneyKind.Savings => "savings", _ => "bill_payment"
    };

    public static MoneyKind ParseKind(string wire) => wire switch
    {
        "transfer" => MoneyKind.Transfer, "savings" => MoneyKind.Savings, "bill_payment" => MoneyKind.BillPayment,
        _ => throw new InvalidOperationException($"Unknown money kind {wire}.")
    };

    // The snapshot's approver, or null when the run has no approval gate.
    public static string? Approver(JsonObject? snapshot) => (string?)snapshot?["approval"]?["approver"];

    public static (string DecidedBy, string? Reason) Decision(string? decidedBy, string? reason)
    {
        var name = string.IsNullOrWhiteSpace(decidedBy) ? null : decidedBy.Trim();
        if (name is null) throw new LedgerValidationException(LedgerReasonCode.MissingRequiredField, "Say who decides.");
        var note = string.IsNullOrWhiteSpace(reason) ? null : TextLimits.Cut(reason.Trim(), MaxReasonLength);
        return (TextLimits.Cut(name, MaxNameLength), note);
    }

    // Same request again under the same key: the money fields must match.
    public static bool SameRequest(ApprovalInfo existing, MoneyCall call) =>
        existing.Kind == call.Kind && existing.SourceAccountId == call.SourceAccountId
        && (call.Kind == MoneyKind.BillPayment
            ? existing.ObligationId == call.ObligationId
            : existing.DestinationAccountId == call.DestinationAccountId && existing.AmountSen == call.AmountSen);
}

// In-memory dry run: the commit path stops just before it changes anything. PostgreSQL uses a savepoint instead.
public sealed class DryRunStop(bool replay) : Exception("dry run stopped before a change")
{
    public bool Replay { get; } = replay;
}

public static class ApprovalDryRun
{
    private static readonly AsyncLocal<bool> Ambient = new();
    public static bool Active => Ambient.Value;

    public static IDisposable Begin()
    {
        var previous = Ambient.Value;
        Ambient.Value = true;
        return new Restore(previous);
    }

    private sealed class Restore(bool previous) : IDisposable
    {
        public void Dispose() => Ambient.Value = previous;
    }
}
