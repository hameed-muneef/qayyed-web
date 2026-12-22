import { describe, expect, it } from 'vitest';
import { normalizePath } from './router';

describe('normalizePath', () => {
  it('reads the known routes', () => {
    expect(normalizePath('#/cashbook')).toBe('/cashbook');
    expect(normalizePath('#/settings/backup')).toBe('/settings/backup');
    expect(normalizePath('/budgets')).toBe('/budgets');
  });

  it('treats an empty hash as home', () => {
    expect(normalizePath('')).toBe('/');
    expect(normalizePath('#')).toBe('/');
    expect(normalizePath('/')).toBe('/');
  });

  it('trims a trailing slash and adds a missing leading one', () => {
    expect(normalizePath('#/debts/')).toBe('/debts');
    expect(normalizePath('#debts')).toBe('/debts');
  });

  it('falls back to home for anything unknown', () => {
    expect(normalizePath('#/does-not-exist')).toBe('/');
    expect(normalizePath('#//')).toBe('/');
    expect(normalizePath('#/settings/backup/extra')).toBe('/');
  });
});
