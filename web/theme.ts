import { useCallback, useEffect, useState } from 'react';
import { pref, setPref } from './saved.ts';

// Light or dark. Until you pick one, it follows the computer's setting.
// app/layout.tsx applies the saved choice before the first paint.
const KEY = 'theme';
type Theme = 'light' | 'dark';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

function saved(): Theme | null {
  const v = pref<string>(KEY);
  return v === 'light' || v === 'dark' ? v : null;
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
      // Picking the same as the computer's setting goes back to following it.
      setPref(KEY, next === (media().matches ? 'dark' : 'light') ? null : next);
      return next;
    });
  }, []);

  return [theme, toggle];
}
