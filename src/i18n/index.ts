import { ar, type StringKey } from './ar';

export type { StringKey };
export const locale = 'ar' as const;
export const dir = 'rtl' as const;

/** The app's copy. One language in v1; a second one adds a table here, not a new call shape. */
export function t(key: StringKey): string {
  return ar[key];
}
