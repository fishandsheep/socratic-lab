export type ThemeMode = 'dark' | 'light';

const STORAGE_KEY = 'socratic-lab-theme';

export function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  return window.localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
}

/** Applies the theme to <html data-theme="..."> and persists the choice. */
export function applyTheme(theme: ThemeMode, persist = true): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
  if (persist) window.localStorage.setItem(STORAGE_KEY, theme);
}

export const XTERM_THEMES = {
  dark: {
    background: '#0b0b0e',
    foreground: '#e4e4e7',
    cursor: '#f59e0b',
    selectionBackground: 'rgba(245, 158, 11, 0.25)',
    black: '#18181b',
    brightBlack: '#52525b',
    red: '#f87171',
    green: '#34d399',
    yellow: '#fbbf24',
    blue: '#60a5fa',
    magenta: '#c084fc',
    cyan: '#22d3ee',
    white: '#f4f4f5',
  },
  light: {
    background: '#f7f7f8',
    foreground: '#27272a',
    cursor: '#d97706',
    selectionBackground: 'rgba(217, 119, 6, 0.2)',
    black: '#27272a',
    brightBlack: '#71717a',
    red: '#dc2626',
    green: '#15803d',
    yellow: '#a16207',
    blue: '#2563eb',
    magenta: '#9333ea',
    cyan: '#0e7490',
    white: '#52525b',
  },
} as const;
