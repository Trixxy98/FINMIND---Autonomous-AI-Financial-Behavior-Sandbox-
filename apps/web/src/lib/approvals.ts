// ADR-0020: how approval requests are shown. The server decides; these only describe.
import { formatSen } from './money.js';

export interface ApprovalRequest {
  approvalId?: string; runId?: string; kind: string; amountSen: number; approver?: string; status?: string;
  destination?: { label?: string | null } | null; bill?: { invoiceReference?: string; label?: string | null } | null;
  reason?: string | null; reasonCode?: string | null; decidedBy?: string | null;
}

export function approvalSummary(a: ApprovalRequest): string {
  const to = a.destination?.label ? ` to ${a.destination.label}` : '';
  if (a.kind === 'bill_payment') {
    const bill = a.bill ? ` ${a.bill.invoiceReference}${a.bill.label ? ` (${a.bill.label})` : ''}` : '';
    return `Pay bill${bill}: ${formatSen(a.amountSen)}${to}`;
  }
  if (a.kind === 'transfer') return `Transfer: ${formatSen(a.amountSen)}${to}`;
  return `Move to savings: ${formatSen(a.amountSen)}`;
}

export const canDecide = (a: ApprovalRequest) => a.status === 'pending' && a.approver === 'human';

export const approverLabel = (approver?: string) =>
  approver === 'human' ? 'a researcher' : approver === 'auto_reject' ? 'automatic (rejects)' : 'automatic (approves)';
