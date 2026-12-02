import { evidenceLabel } from '../lib/evidence.js';

// ADR-0014: a badge always shows the label as text; color only reinforces it. Colours: theme.ts (ADR-0021).
export function EvidenceBadge({ value }: { value: string | undefined }) {
  const label = evidenceLabel(value);
  return <span className={`badge tone-${label.tone}`}>{label.text}</span>;
}
