// ADR-0021: the one source of colours. The stylesheet uses these as CSS variables; tests check their contrast.
export interface Theme {
  bg: string; surface: string; surface2: string; border: string; text: string; muted: string;
  primary: string; primaryText: string; danger: string; dangerOn: string; dangerText: string; link: string; focus: string;
  evidence: Record<'proposed' | 'pending' | 'denied' | 'committed' | 'agent' | 'ledger' | 'unknown', { fg: string; bg: string }>;
}

export const THEMES: Record<'light' | 'dark', Theme> = {
  light: {
    bg: '#f6f7f9', surface: '#ffffff', surface2: '#f1f3f5', border: '#dde1e6', text: '#1f2328', muted: '#57606a',
    primary: '#1f5fbf', primaryText: '#ffffff', danger: '#b42318', dangerOn: '#ffffff', dangerText: '#b42318',
    link: '#1f5fbf', focus: '#4c8dff',
    evidence: {
      proposed: { fg: '#202124', bg: '#e8eaed' },
      pending: { fg: '#681da8', bg: '#f3e8fd' },
      denied: { fg: '#a50e0e', bg: '#fce8e6' },
      committed: { fg: '#0d652d', bg: '#e6f4ea' },
      agent: { fg: '#7a4f01', bg: '#fef7e0' },
      ledger: { fg: '#174ea6', bg: '#e8f0fe' },
      unknown: { fg: '#a50e0e', bg: '#ffffff' },
    },
  },
  dark: {
    bg: '#0f1216', surface: '#171b21', surface2: '#1f242c', border: '#2f3640', text: '#e6e8eb', muted: '#9aa4b1',
    primary: '#4c8dff', primaryText: '#0b1220', danger: '#f04438', dangerOn: '#1a0605', dangerText: '#ff8a80',
    link: '#7cb1ff', focus: '#7cb1ff',
    evidence: {
      proposed: { fg: '#e6e8eb', bg: '#2a2f37' },
      pending: { fg: '#d7b8ff', bg: '#2e1f45' },
      denied: { fg: '#ffb4ab', bg: '#3d1714' },
      committed: { fg: '#8fdca8', bg: '#0f2e1b' },
      agent: { fg: '#ffd88a', bg: '#33270a' },
      ledger: { fg: '#a8c7ff', bg: '#11264a' },
      unknown: { fg: '#ffb4ab', bg: '#0a0a0a' },
    },
  },
};

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

// WCAG 2 contrast ratio, from 1 to 21.
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function variables(t: Theme): string {
  const lines = Object.entries(t).filter(([key]) => key !== 'evidence').map(([key, value]) => `  --${kebab(key)}: ${value};`);
  for (const [tone, { fg, bg }] of Object.entries(t.evidence)) lines.push(`  --ev-${tone}-fg: ${fg};`, `  --ev-${tone}-bg: ${bg};`);
  return lines.join('\n');
}

export function themeCss(): string {
  return `:root {\n  color-scheme: light;\n${variables(THEMES.light)}\n}\n` +
    `@media (prefers-color-scheme: dark) {\n  :root {\n  color-scheme: dark;\n${variables(THEMES.dark)}\n  }\n}\n`;
}
