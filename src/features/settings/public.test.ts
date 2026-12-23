import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookCurrency, bookMode, setBookIdentity } from './public';
import { businessStore, DEFAULT_PREFS, EMPTY_BUSINESS, prefsStore } from './store';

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

describe('bookMode', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    prefsStore.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the default kind of book', () => {
    expect(bookMode()).toBe('business');
  });

  it('reads a personal book', () => {
    prefsStore.set({ ...DEFAULT_PREFS, mode: 'personal' });
    expect(bookMode()).toBe('personal');
  });

  it('returns null for an unreadable store instead of guessing a kind', () => {
    const read = vi.spyOn(prefsStore, 'readState').mockReturnValue('unreadable');
    const get = vi.spyOn(prefsStore, 'get');

    expect(bookMode()).toBeNull();
    expect(read).toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});

describe('setBookIdentity', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    businessStore.clear();
    prefsStore.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts a valid identity and kind of book, normalized, and writes both stores', () => {
    const writeBusiness = vi.spyOn(businessStore, 'set');
    const writePrefs = vi.spyOn(prefsStore, 'set');
    const decision = setBookIdentity(
      { name: '  متجر   النور ', country: 'EG', defaultCurrency: 'egp', fxBase: '' },
      'business',
      1_700_000_000_000,
    );

    expect(decision.ok).toBe(true);
    if (!decision.ok) return;
    expect(decision.value.name).toBe('متجر النور');
    expect(decision.value.defaultCurrency).toBe('EGP');
    expect(decision.value.country).toBe('EG');
    expect(decision.value.createdAt).toBe(1_700_000_000_000);
    // The identity and the kind of book are two keys; both are written and both are readable afterwards.
    // The spies are what catch a dropped second write: a store that was never written still answers from its
    // initial value, so reading it back alone would pass even when nothing landed.
    expect(writeBusiness).toHaveBeenCalledTimes(1);
    expect(writePrefs).toHaveBeenCalledTimes(1);
    expect(businessStore.readState()).toBe('ok');
    expect(prefsStore.readState()).toBe('ok');
    expect(businessStore.get()).toEqual(decision.value);
    expect(prefsStore.get().mode).toBe('business');
  });

  it('keeps the createdAt of a book that already exists', () => {
    businessStore.set({ ...EMPTY_BUSINESS, name: 'قديم', country: 'YE', createdAt: 1_000 });

    const decision = setBookIdentity(
      { name: 'اسم جديد', country: 'SA', defaultCurrency: 'SAR', fxBase: '' },
      'personal',
      2_000,
    );

    expect(decision.ok).toBe(true);
    if (!decision.ok) return;
    expect(decision.value.createdAt).toBe(1_000);
    expect(businessStore.get().name).toBe('اسم جديد');
    expect(businessStore.get().createdAt).toBe(1_000);
    expect(prefsStore.get().mode).toBe('personal');
  });

  it('refuses an invalid identity or kind of book and writes nothing', () => {
    const before = { ...EMPTY_BUSINESS, name: 'دفتر قائم', country: 'EG', createdAt: 500 };
    businessStore.set(before);
    const writeBusiness = vi.spyOn(businessStore, 'set');
    const writePrefs = vi.spyOn(prefsStore, 'set');

    const emptyName = setBookIdentity(
      { name: '   ', country: 'EG', defaultCurrency: 'EGP', fxBase: '' },
      'business',
      9_000,
    );
    expect(emptyName.ok).toBe(false);
    if (!emptyName.ok) expect(emptyName.reason).toBe('name-empty');

    const unknownCountry = setBookIdentity(
      { name: 'دفتر', country: '  ', defaultCurrency: 'EGP', fxBase: '' },
      'business',
      9_000,
    );
    expect(unknownCountry.ok).toBe(false);
    if (!unknownCountry.ok) expect(unknownCountry.reason).toBe('country-unknown');

    const unknownCurrency = setBookIdentity(
      { name: 'دفتر', country: 'EG', defaultCurrency: 'ZZZ', fxBase: '' },
      'business',
      9_000,
    );
    expect(unknownCurrency.ok).toBe(false);
    if (!unknownCurrency.ok) expect(unknownCurrency.reason).toBe('currency-unknown');

    const unknownMode = setBookIdentity(
      { name: 'دفتر', country: 'EG', defaultCurrency: 'EGP', fxBase: '' },
      'charity' as never,
      9_000,
    );
    expect(unknownMode.ok).toBe(false);
    if (!unknownMode.ok) expect(unknownMode.reason).toBe('mode-unknown');

    expect(writeBusiness).not.toHaveBeenCalled();
    expect(writePrefs).not.toHaveBeenCalled();
    expect(businessStore.get()).toEqual(before);
  });
});
