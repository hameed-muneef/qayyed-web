/**
 * One theme: light.
 *
 * The owner's design has no dark mode and no theme switch, so this module keeps the same small surface the app
 * already calls (`applyTheme`, `useTheme`) and always answers light. The preference key is no longer written; a
 * value left behind by an older build is ignored rather than honoured.
 */
import { useCallback, useEffect, useState } from 'react';

export type ThemePref = 'light';
export type ResolvedTheme = 'light';

export const THEME_KEY = 'qy.prefs.theme';

export function isThemePref(value: unknown): value is ThemePref {
  return value === 'light';
}

export function readThemePref(): ThemePref {
  return 'light';
}

export function resolveTheme(): ResolvedTheme {
  return 'light';
}

export function applyTheme(_pref?: ThemePref, root: HTMLElement = document.documentElement): ResolvedTheme {
  root.setAttribute('data-theme', 'light');
  root.style.colorScheme = 'light';
  try {
    localStorage.removeItem(THEME_KEY);
  } catch {
    /* storage refused: nothing to clean */
  }
  return 'light';
}

export function useTheme(): {
  readonly pref: ThemePref;
  readonly resolved: ResolvedTheme;
  readonly setPref: (next: ThemePref) => void;
} {
  useEffect(() => {
    applyTheme();
  }, []);
  const [pref] = useState<ThemePref>('light');
  const setPref = useCallback(() => applyTheme(), []);
  return { pref, resolved: 'light', setPref };
}
