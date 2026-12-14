import { useCallback, useEffect, useState } from 'react';

// Light or dark. Until you pick one, it follows the computer's setting.
// index.html applies the saved choice before the first paint.
const KEY = 'meta-rewind-theme';
type Theme = 'light' | 'dark';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

function saved(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

const resolve = (): Theme => saved() ?? (media().matches ? 'dark' : 'light');

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(resolve);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const m = media();
    const follow = () => {
      if (!saved()) setTheme(m.matches ? 'dark' : 'light');
    };
    m.addEventListener('change', follow);
    return () => m.removeEventListener('change', follow);
  }, []);

  const toggle = useCallback(() => {
    setTheme((t) => {
      const next: Theme = t === 'dark' ? 'light' : 'dark';
      try {
        // Picking the same as the computer's setting goes back to following it.
        if (next === (media().matches ? 'dark' : 'light')) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, next);
      } catch { /* storage blocked: the choice lasts until reload */ }
      return next;
    });
  }, []);

  return [theme, toggle];
}
