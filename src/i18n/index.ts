import { ar, type StringKey } from './ar';
import { personalAr } from './personal';
import type { Mode } from '../domain/types';

export type { StringKey };
export const locale = 'ar' as const;
export const dir = 'rtl' as const;

/**
 * The app's copy. One language in v1; a second one adds a table here, not a new call shape.
 *
 * The book is a parameter, not a hidden global: the personal book overrides a handful of lines and keeps
 * every other word from the shared table.
 */
export function t(key: StringKey, mode: Mode = 'business'): string {
  if (mode === 'personal') return personalAr[key] ?? ar[key];
  return ar[key];
}
