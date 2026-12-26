import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';
import { VOICE_ASSIST_KEY, needsVoiceAssist, understandVoiceEntry, validateAssist } from './voiceUnderstand';

/** A sentence the dictionary leaves undecided: it names who, how much and in what, but not what happened. */
const UNDECIDED = 'أديت للعميل سالم 5000 ريال يمني';

function memoryStorage(): {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  raw(): string | null;
} {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    raw: () => map.get(VOICE_ASSIST_KEY) ?? null,
  };
}

interface FakeCall {
  readonly url: string;
  readonly body: unknown;
}

function fakeFetch(answer: unknown, status = 200): { fetchImpl: typeof fetch; calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  const fetchImpl = ((url: string, init?: { body?: unknown }) => {
    calls.push({ url: String(url), body: init?.body === undefined ? null : JSON.parse(String(init.body)) });
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve({ choices: [{ message: { content: JSON.stringify(answer) } }] }),
    } as unknown as Response);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

describe('what the dictionary leaves open', () => {
  it('is the only thing worth a model call', () => {
    expect(parseArabicVoiceEntry(UNDECIDED).kind).toBeNull();
    expect(needsVoiceAssist(parseArabicVoiceEntry(UNDECIDED))).toBe(true);

    // A sentence the dictionary decided needs nothing.
    expect(needsVoiceAssist(parseArabicVoiceEntry('صرفت 500 ريال بنزين'))).toBe(false);
    // A missing amount is his to type, not a model's to guess, so it is not a reason to ask.
    expect(needsVoiceAssist(parseArabicVoiceEntry('دين على أحمد'))).toBe(false);
    // A question is for the ask screen, not for a model.
    expect(needsVoiceAssist(parseArabicVoiceEntry('كم باقي عند أحمد'))).toBe(false);
  });

  it('asks nothing when the dictionary already answered', async () => {
    const { fetchImpl, calls } = fakeFetch({ kind: 'EXPENSE', amount: '500' });
    const parsed = await understandVoiceEntry('صرفت 500 ريال بنزين', {
      apiKey: 'gsk_test',
      storage: memoryStorage(),
      fetchImpl,
    });
    expect(calls).toHaveLength(0);
    expect(parsed.kind).toBe('EXPENSE');
  });

  it('asks nothing without a key, and says nothing about it', async () => {
    const { fetchImpl, calls } = fakeFetch({ kind: 'EXPENSE', amount: '5000' });
    const parsed = await understandVoiceEntry(UNDECIDED, {
      apiKey: null,
      storage: memoryStorage(),
      fetchImpl,
    });
    expect(calls).toHaveLength(0);
    expect(parsed.kind).toBeNull();
  });
});

describe('the model answer, checked against the sentence', () => {
  it('is used when every field is written in the sentence', async () => {
    const { fetchImpl, calls } = fakeFetch({
      kind: 'EXPENSE',
      amount: '5000',
      party: 'سالم',
      currency: 'YER',
    });
    const parsed = await understandVoiceEntry(UNDECIDED, {
      apiKey: 'gsk_test',
      storage: memoryStorage(),
      fetchImpl,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain('/chat/completions');
    expect(parsed.kind).toBe('EXPENSE');
    expect(parsed.amountText).toBe('5000');
    expect(parsed.partyName).toBe('سالم');
    expect(parsed.currency).toBe('YER');
  });

  it('is thrown away when the amount is not in the sentence', async () => {
    const base = parseArabicVoiceEntry(UNDECIDED);
    expect(validateAssist({ kind: 'EXPENSE', amount: '7000' }, UNDECIDED, base)).toBeNull();
  });

  it('is thrown away when the kind is not one of the five', async () => {
    const base = parseArabicVoiceEntry(UNDECIDED);
    expect(validateAssist({ kind: 'TRANSFER', amount: '5000' }, UNDECIDED, base)).toBeNull();
    expect(validateAssist({ kind: '', amount: '5000' }, UNDECIDED, base)).toBeNull();
    expect(validateAssist(null, UNDECIDED, base)).toBeNull();
  });

  it('keeps the amount but not a party he never said', async () => {
    const base = parseArabicVoiceEntry(UNDECIDED);
    const merged = validateAssist({ kind: 'EXPENSE', amount: '5000', party: 'خالد' }, UNDECIDED, base);
    expect(merged).not.toBeNull();
    expect(merged!.amountText).toBe('5000');
    expect(merged!.partyName).not.toBe('خالد');
  });

  it('accepts empty or decimal-equivalent amount strings without discarding a valid kind', () => {
    const base = parseArabicVoiceEntry(UNDECIDED);
    const withEmpty = validateAssist({ kind: 'DEBT', debtSide: 'RECEIVABLE', amount: '' }, UNDECIDED, base);
    expect(withEmpty).not.toBeNull();
    expect(withEmpty!.kind).toBe('DEBT');
    expect(withEmpty!.amountText).toBe('5000');

    const withDecimal = validateAssist({ kind: 'EXPENSE', amount: '5000.00' }, UNDECIDED, base);
    expect(withDecimal).not.toBeNull();
    expect(withDecimal!.kind).toBe('EXPENSE');
    expect(withDecimal!.amountText).toBe('5000');
  });

  it('leaves the dictionary answer alone when the model is wrong', async () => {
    const { fetchImpl } = fakeFetch({ kind: 'EXPENSE', amount: '99999' });
    const parsed = await understandVoiceEntry(UNDECIDED, {
      apiKey: 'gsk_test',
      storage: memoryStorage(),
      fetchImpl,
    });
    expect(parsed.kind).toBeNull();
    expect(parsed.amountText).toBe('5000');
  });
});

describe('the quota', () => {
  it('costs nothing the second time the same sentence is said', async () => {
    const storage = memoryStorage();
    const first = fakeFetch({ kind: 'EXPENSE', amount: '5000', party: 'سالم' });
    await understandVoiceEntry(UNDECIDED, { apiKey: 'gsk_test', storage, fetchImpl: first.fetchImpl });
    expect(first.calls).toHaveLength(1);

    const second = fakeFetch({ kind: 'EXPENSE', amount: '5000', party: 'سالم' });
    const parsed = await understandVoiceEntry(UNDECIDED, {
      apiKey: 'gsk_test',
      storage,
      fetchImpl: second.fetchImpl,
    });
    expect(second.calls).toHaveLength(0);
    expect(parsed.kind).toBe('EXPENSE');
    expect(parsed.partyName).toBe('سالم');
  });

  it('stops asking for the rest of the day once the service says the quota is spent', async () => {
    const storage = memoryStorage();
    const spent = fakeFetch({}, 429);
    const first = await understandVoiceEntry(UNDECIDED, {
      apiKey: 'gsk_test',
      storage,
      fetchImpl: spent.fetchImpl,
    });
    expect(spent.calls).toHaveLength(1);
    expect(first.kind).toBeNull();

    const later = fakeFetch({ kind: 'EXPENSE', amount: '5000' });
    const second = await understandVoiceEntry('أديت للعميل سامي 3000 جنيه', {
      apiKey: 'gsk_test',
      storage,
      fetchImpl: later.fetchImpl,
    });
    expect(later.calls).toHaveLength(0);
    expect(second.kind).toBeNull();
  });
});
