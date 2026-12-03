// ADR-0021: keyboard movement in a tab list (WAI-ARIA tabs pattern). Returns null for keys it does not handle.
export function nextTab<T>(tabs: readonly T[], current: T, key: string): T | null {
  const index = tabs.indexOf(current);
  switch (key) {
    case 'ArrowRight': return tabs[(index + 1) % tabs.length];
    case 'ArrowLeft': return tabs[(index - 1 + tabs.length) % tabs.length];
    case 'Home': return tabs[0];
    case 'End': return tabs[tabs.length - 1];
    default: return null;
  }
}
