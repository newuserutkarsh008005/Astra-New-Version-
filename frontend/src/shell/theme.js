import { useCallback, useEffect, useState } from 'react';

// App-page theme: 'light' (temple dawn) or 'dark' (deep space). The landing page is untouched.
export const THEMES = ['light', 'dark'];
export const THEME_KEY = 'astra.theme';

export function resolveTheme(stored, prefersDark) {
  if (THEMES.includes(stored)) return stored;
  return prefersDark ? 'dark' : 'light';
}

export function nextTheme(t) {
  return t === 'dark' ? 'light' : 'dark';
}

function readStored() {
  try { return window.localStorage.getItem(THEME_KEY); } catch { return null; }
}

function prefersDark() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

export function useTheme() {
  const [theme, setTheme] = useState(() => (typeof window === 'undefined' ? 'light' : resolveTheme(readStored(), prefersDark())));
  useEffect(() => {
    try { window.localStorage.setItem(THEME_KEY, theme); } catch { /* storage unavailable */ }
  }, [theme]);
  const toggle = useCallback(() => setTheme(nextTheme), []);
  return { theme, toggle };
}
