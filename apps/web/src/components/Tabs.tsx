import type { ReactNode } from 'react';
import { nextTab } from '../lib/tabs.js';

// ADR-0021: a WAI-ARIA tab list. Only the selected tab is in the Tab order; arrow keys, Home, and End move between tabs.
export function Tabs<T extends string>({ tabs, current, onSelect, label, end }: {
  tabs: { id: T; label: ReactNode }[]; current: T; onSelect: (id: T) => void; label: string; end?: ReactNode;
}) {
  const ids = tabs.map((t) => t.id);
  return (
    <div className="tablist" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.id} id={`tab-${t.id}`} type="button" role="tab" aria-selected={t.id === current} aria-controls={`panel-${t.id}`}
          tabIndex={t.id === current ? 0 : -1} onClick={() => onSelect(t.id)}
          onKeyDown={(e) => {
            const next = nextTab(ids, current, e.key);
            if (next === null) return;
            e.preventDefault();
            onSelect(next);
            document.getElementById(`tab-${next}`)?.focus();
          }}>
          {t.label}
        </button>
      ))}
      {end && <div className="tab-end">{end}</div>}
    </div>
  );
}

export function TabPanel({ id, children }: { id: string; children: ReactNode }) {
  return <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`}>{children}</div>;
}
