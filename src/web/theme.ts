export type ThemeMode = 'dark' | 'light';

const STORAGE_KEY = 'socratic-lab-theme';

export function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  return window.localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
}

/** Applies the theme to <html data-theme="..."> and persists the choice. */
export function applyTheme(theme: ThemeMode, persist = true): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
  if (persist) window.localStorage.setItem(STORAGE_KEY, theme);
}

export const XTERM_THEMES = {
  dark: {
    background: '#0f1115',
    foreground: '#e5e7eb',
    cursor: '#f59e0b',
    selectionBackground: 'rgba(245, 158, 11, 0.25)',
    black: '#181b22',
    brightBlack: '#64748b',
    red: '#fb7185',
    green: '#4ade80',
    yellow: '#fbbf24',
    blue: '#60a5fa',
    magenta: '#c084fc',
    cyan: '#38bdf8',
    white: '#f3f4f6',
  },
  light: {
    background: '#f7f8fa',
    foreground: '#1e293b',
    cursor: '#d97706',
    selectionBackground: 'rgba(217, 119, 6, 0.2)',
    black: '#1e293b',
    brightBlack: '#64748b',
    red: '#be123c',
    green: '#047857',
    yellow: '#b45309',
    blue: '#2563eb',
    magenta: '#7c3aed',
    cyan: '#0369a1',
    white: '#475569',
  },
} as const;
