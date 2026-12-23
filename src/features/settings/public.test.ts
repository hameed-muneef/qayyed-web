import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookCurrency } from './public';
import { businessStore, EMPTY_BUSINESS } from './store';

describe('bookCurrency', () => {
  beforeEach(() => {
    vi.spyOn(businessStore, 'readState').mockReturnValue('ok');
    vi.spyOn(businessStore, 'get').mockReturnValue(EMPTY_BUSINESS);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns USD for an empty readable book', () => {
    expect(bookCurrency()).toBe('USD');
  });

  it('uses the country currency when no default is set', () => {
    vi.spyOn(businessStore, 'get').mockReturnValue({ ...EMPTY_BUSINESS, country: 'EG' });

    expect(bookCurrency()).toBe('EGP');
  });

  it('prefers the default currency', () => {
    vi.spyOn(businessStore, 'get').mockReturnValue({
      ...EMPTY_BUSINESS,
      country: 'EG',
      defaultCurrency: 'SAR',
    });

    expect(bookCurrency()).toBe('SAR');
  });

  it('returns null for an unreadable store instead of using its fallback value', () => {
    vi.spyOn(businessStore, 'readState').mockReturnValue('unreadable');

    expect(bookCurrency()).toBeNull();
    expect(businessStore.get).not.toHaveBeenCalled();
  });
});
