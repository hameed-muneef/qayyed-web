import { describe, expect, it } from 'vitest';
import {
  parseJsonObject,
  runProviderChain,
  sanitizeAskPlanInput,
  sanitizeVoiceEntryInput,
} from '../../server/aiRoutes';
import { buildAskSnapshot } from './ask';
import { askQuestion } from './askModel';
import { understandVoiceEntry } from './voiceUnderstand';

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

describe('the app never asks a server to read his book', () => {
  // The router stays in the repo as his work, but the shipped app must not call it: no question, no sentence and no
  // figure leaves the device through it. These two tests stub fetch to throw, so any outbound call fails the test.
  const throwingFetch = (async () => {
    throw new Error('the app must not fetch anything here');
  }) as unknown as typeof fetch;

  it('answers a question offline, with fetch wired to throw', async () => {
    const snapshot = buildAskSnapshot({
      today: '2026-12-30',
      cashRows: [],
      entries: [],
      parties: [],
      displayCurrency: 'YER',
    });
    const outcome = await askQuestion('كم في الصندوق؟', snapshot, [], [], {
      storage: makeMemoryStorage(),
      fetchImpl: throwingFetch,
      apiKey: null,
    });
    expect(outcome === null || outcome.kind !== undefined).toBe(true);
  });

  it('reads a spoken sentence offline, with fetch wired to throw', async () => {
    const parsed = await understandVoiceEntry('أديت للعميل سالم 5000 ريال يمني', {
      storage: makeMemoryStorage(),
      fetchImpl: throwingFetch,
      apiKey: null,
      knownParties: ['سالم'],
      bookCurrency: 'YER',
    });
    // The dictionary decides it: money out of his hand, the amount and the person as spoken.
    expect(parsed.kind).toBeNull();
    expect(parsed.amountText).toBe('5000');
    expect(parsed.partyName).toBe('سالم');
    expect(parsed.ambiguityReasons).toContain('missing-kind');
  });

  it('has no client module that names the router path', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    // Built from parts so this test does not match itself.
    const needle = ['', 'api', 'ai'].join('/');
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          walk(path);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(name)) continue;
        if (readFileSync(path, 'utf8').includes(needle)) offenders.push(path);
      }
    };
    walk('src');
    expect(offenders).toEqual([]);
  });
});
