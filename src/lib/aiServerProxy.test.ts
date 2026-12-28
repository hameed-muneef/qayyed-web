import { describe, expect, it } from 'vitest';
import {
  parseJsonObject,
  runProviderChain,
  sanitizeAskPlanInput,
  sanitizeVoiceEntryInput,
} from '../../server/aiRoutes';
import { minor } from '../domain/money';
import type { Party } from '../domain/types';
import { buildAskSnapshot } from './ask';
import { askQuestion } from './askModel';
import { understandVoiceEntry } from './voiceUnderstand';

function makeParty(id: string, name: string): Party {
  return {
    id,
    name,
    phone: null,
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1,
  };
}

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('server AI route sanitizers & fallback chain', () => {
  it('strips unexpected fields from ask-plan payloads so raw figures never pass through', () => {
    const clean = sanitizeAskPlanInput({
      question: '  بشوف كم طار عالبضاعة؟  ',
      partyNames: ['أحمد', 'أحمد', '', 'سالم'],
      categoryNames: ['بضاعة', 'مواصلات'],
      recentContext: { topic: 'expenses', partyName: 'أحمد', extraSecret: '999999' },
      snapshot: { cashbox: 123456 },
      rows: [{ amountMinor: 50000 }],
    });
    expect(clean).toEqual({
      question: 'بشوف كم طار عالبضاعة؟',
      partyNames: ['أحمد', 'سالم'],
      categoryNames: ['بضاعة', 'مواصلات'],
      recentContext: { topic: 'expenses', partyName: 'أحمد', category: null, period: null },
    });
    expect(sanitizeAskPlanInput({ question: '   ' })).toBeNull();
  });

  it('validates voice-entry payloads and keeps only safe ISO currency codes', () => {
    expect(
      sanitizeVoiceEntryInput({
        text: 'أديت لسالم 5000',
        partyNames: ['سالم'],
        bookCurrency: 'yer',
      }),
    ).toEqual({
      text: 'أديت لسالم 5000',
      partyNames: ['سالم'],
      bookCurrency: 'YER',
    });

    expect(
      sanitizeVoiceEntryInput({
        text: 'أديت لسالم 5000',
        bookCurrency: 'INVALID',
      })?.bookCurrency,
    ).toBeNull();
  });

  it('parses plain or fenced JSON objects safely', () => {
    expect(parseJsonObject('{"metric":"CASHBOX"}')).toEqual({ metric: 'CASHBOX' });
    expect(parseJsonObject('```json\n{"kind":"EXPENSE"}\n```')).toEqual({ kind: 'EXPENSE' });
    expect(parseJsonObject('not json')).toBeNull();
    expect(parseJsonObject('')).toBeNull();
  });

  it('fails over across Gemini -> Groq -> OpenRouter on quota or error', async () => {
    const called: string[] = [];
    const outcome = await runProviderChain([
      {
        name: 'gemini',
        configured: () => true,
        call: async () => {
          called.push('gemini');
          return 'quota';
        },
      },
      {
        name: 'groq',
        configured: () => true,
        call: async () => {
          called.push('groq');
          return null;
        },
      },
      {
        name: 'openrouter',
        configured: () => true,
        call: async () => {
          called.push('openrouter');
          return { metric: 'NET' };
        },
      },
    ]);

    expect(called).toEqual(['gemini', 'groq', 'openrouter']);
    expect(outcome).toEqual({ kind: 'ok', provider: 'openrouter', data: { metric: 'NET' } });
  });

  it('returns not_configured when no provider key is set', async () => {
    const outcome = await runProviderChain([
      { name: 'gemini', configured: () => false, call: async () => null },
    ]);
    expect(outcome).toEqual({ kind: 'not_configured' });
  });
});

describe('client server-proxy integration & strict privacy/validation', () => {
  it('askQuestion calls /api/ai/ask-plan with metadata only (no snapshot/amounts) and validates the plan', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          provider: 'gemini',
          data: {
            metric: 'SPENT',
            entity: 'CATEGORY',
            name: 'بضاعة',
            period: 'THIS_MONTH',
            group_by: 'NONE',
            order: 'DESC',
            limit: 5,
            compare: 'PREVIOUS_PERIOD',
          },
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const parties = [makeParty('p1', 'أحمد')];
    const snapshot = buildAskSnapshot({
      today: '2026-06-15',
      displayCurrency: 'YER',
      parties,
      entries: [],
      cashRows: [
        {
          kind: 'EXPENSE',
          category: 'بضاعة',
          currency: 'YER',
          amountMinor: minor(500_000),
          dateIso: '2026-06-10',
          note: null,
          party: null,
          cancelled: false,
        },
      ],
    });

    const outcome = await askQuestion('بشوف كم طار عالبضاعة؟', snapshot, parties, ['بضاعة'], {
      serverProxy: true,
      storage: makeMemoryStorage(),
      fetchImpl,
      recentContext: { topic: 'expenses', partyName: 'أحمد' },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('/api/ai/ask-plan');
    expect(calls[0]!.body.snapshot).toBeUndefined();
    expect(calls[0]!.body.partyNames).toEqual(['أحمد']);
    expect(calls[0]!.body.categoryNames).toEqual(['بضاعة']);
    expect(outcome).toEqual({
      kind: 'plan',
      plan: {
        metric: 'SPENT',
        entity: 'CATEGORY',
        name: 'بضاعة',
        period: 'THIS_MONTH',
        group_by: 'NONE',
        order: 'DESC',
        limit: 5,
        compare: 'PREVIOUS_PERIOD',
      },
    });
  });

  it('understandVoiceEntry uses /api/ai/voice-entry and still blocks hallucinated amounts', async () => {
    const sentence = 'أديت للعميل سالم 5000 ريال يمني';

    // Valid answer from server proxy
    const okFetch = (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          provider: 'gemini',
          data: { kind: 'EXPENSE', debtSide: null, amount: '5000', currency: 'YER', party: 'سالم' },
        }),
      }) as Response) as unknown as typeof fetch;

    const okParsed = await understandVoiceEntry(sentence, {
      serverProxy: true,
      storage: makeMemoryStorage(),
      fetchImpl: okFetch,
      knownParties: ['سالم'],
      bookCurrency: 'YER',
    });
    expect(okParsed.kind).toBe('EXPENSE');
    expect(okParsed.amountText).toBe('5000');
    expect(okParsed.partyName).toBe('سالم');

    // Hallucinated amount (9000 instead of 5000) MUST be rejected by local validator
    const badFetch = (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          provider: 'gemini',
          data: { kind: 'EXPENSE', debtSide: null, amount: '9000', currency: 'YER', party: 'سالم' },
        }),
      }) as Response) as unknown as typeof fetch;

    const badParsed = await understandVoiceEntry(sentence, {
      serverProxy: true,
      offlineMl: false,
      storage: makeMemoryStorage(),
      fetchImpl: badFetch,
      knownParties: ['سالم'],
      bookCurrency: 'YER',
    });
    expect(badParsed.kind).toBeNull();
  });
});
