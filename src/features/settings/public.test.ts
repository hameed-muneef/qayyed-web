import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookCurrency, setBookIdentity } from './public';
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

describe('setBookIdentity', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    businessStore.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes a valid identity once, normalized, and returns it', () => {
    const decision = setBookIdentity(
      { name: '  متجر   النور ', country: 'EG', defaultCurrency: 'egp', fxBase: '' },
      1_700_000_000_000,
    );

    expect(decision.ok).toBe(true);
    if (!decision.ok) return;
    expect(decision.value.name).toBe('متجر النور');
    expect(decision.value.defaultCurrency).toBe('EGP');
    expect(decision.value.country).toBe('EG');
    expect(decision.value.createdAt).toBe(1_700_000_000_000);
    // The book on disk is the value the decision returned: one write, no second shape.
    expect(businessStore.get()).toEqual(decision.value);
  });

  it('keeps the createdAt of a book that already exists', () => {
    businessStore.set({ ...EMPTY_BUSINESS, name: 'قديم', country: 'YE', createdAt: 1_000 });

    const decision = setBookIdentity(
      { name: 'اسم جديد', country: 'SA', defaultCurrency: 'SAR', fxBase: '' },
      2_000,
    );

    expect(decision.ok).toBe(true);
    if (!decision.ok) return;
    expect(decision.value.createdAt).toBe(1_000);
    expect(businessStore.get().createdAt).toBe(1_000);
    expect(businessStore.get().name).toBe('اسم جديد');
  });

  it('refuses an invalid identity and writes nothing', () => {
    const before = { ...EMPTY_BUSINESS, name: 'دفتر قائم', country: 'EG', createdAt: 500 };
    businessStore.set(before);
    const write = vi.spyOn(businessStore, 'set');

    const emptyName = setBookIdentity(
      { name: '   ', country: 'EG', defaultCurrency: 'EGP', fxBase: '' },
      9_000,
    );
    expect(emptyName.ok).toBe(false);
    if (!emptyName.ok) expect(emptyName.reason).toBe('name-empty');

    const unknownCountry = setBookIdentity(
      { name: 'دفتر', country: '  ', defaultCurrency: 'EGP', fxBase: '' },
      9_000,
    );
    expect(unknownCountry.ok).toBe(false);
    if (!unknownCountry.ok) expect(unknownCountry.reason).toBe('country-unknown');

    const unknownCurrency = setBookIdentity(
      { name: 'دفتر', country: 'EG', defaultCurrency: 'ZZZ', fxBase: '' },
      9_000,
    );
    expect(unknownCurrency.ok).toBe(false);
    if (!unknownCurrency.ok) expect(unknownCurrency.reason).toBe('currency-unknown');

    expect(write).not.toHaveBeenCalled();
    expect(businessStore.get()).toEqual(before);
  });
});
