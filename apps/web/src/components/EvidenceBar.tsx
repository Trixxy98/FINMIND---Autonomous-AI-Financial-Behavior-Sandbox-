import { evidenceLabel } from '../lib/evidence.js';
import { evidenceSegments } from '../lib/runsList.js';

// ADR-0021: drawn from the API's counts, which are always written beside the bar.
export function EvidenceBar({ counts, width }: { counts: Record<string, number> | undefined; width?: number }) {
  if (!counts) return <span className="muted">…</span>;
  const segments = evidenceSegments(counts);
  if (segments.length === 0) return <span className="muted">No actions</span>;
  return (
    <div>
      <div className="evbar" aria-hidden="true" style={width ? { width } : undefined}>
        {segments.map((s) => <span key={s.label} className={`seg-${s.label}`} style={{ width: `${s.percent}%` }} />)}
      </div>
      <div className="evcounts">
        <span>{counts.total} actions:</span>
        {segments.map((s) => <span key={s.label}>{s.count} {evidenceLabel(s.label).text.toLowerCase()}</span>)}
      </div>
    </div>
  );
}
