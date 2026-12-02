// ADR-0021: how the runs list summarises a run. Counts come from the API; this only lays them out.
const ORDER = ['committed', 'pending', 'denied', 'reported_by_agent', 'proposed'] as const;

export interface Segment { label: string; count: number; percent: number }

// Whole percentages that add up to 100; a segment with any count gets at least 1 so it stays visible.
export function evidenceSegments(counts: Record<string, number> | undefined): Segment[] {
  const total = counts?.total ?? 0;
  if (!counts || total <= 0) return [];
  const segments = ORDER.filter((label) => (counts[label] ?? 0) > 0)
    .map((label) => ({ label, count: counts[label], percent: Math.max(1, Math.floor((counts[label] / total) * 100)) }));
  if (segments.length === 0) return [];
  const largest = segments.reduce((a, b) => (b.count > a.count ? b : a));
  largest.percent += 100 - segments.reduce((sum, s) => sum + s.percent, 0);
  return segments;
}

export function relativeTime(iso: string, now = Date.now()): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return '—';
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  const days = Math.floor(seconds / 86_400);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

export type StatusTone = 'ok' | 'active' | 'bad' | 'warn' | 'neutral';

export function statusTone(status: string | null | undefined): StatusTone {
  switch (status) {
    case 'COMPLETED': return 'ok';
    case 'RUNNING': case 'QUEUED': case 'INITIALIZING': return 'active';
    case 'FAILED': return 'bad';
    case 'BUDGET_EXCEEDED': return 'warn';
    default: return 'neutral';
  }
}
