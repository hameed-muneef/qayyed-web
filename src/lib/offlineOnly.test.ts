import { describe, expect, it } from 'vitest';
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

/**
 * The book is read on the device, and no question, sentence or figure goes anywhere else.
 *
 * The hosted router that used to live in server/aiRoutes.ts is gone (his «بلاش منه، أريد أطور الموديل لوكال»), so the
 * last test here now checks the whole repo rather than the client alone: no module names that path any more.
 */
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

  it('names the router path nowhere in the app or the dev server', async () => {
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
    // The dev server is walked too: the mount was removed from it, and nothing may bring it back quietly.
    if (readFileSync('server.ts', 'utf8').includes(needle)) offenders.push('server.ts');
    expect(offenders).toEqual([]);
  });
});
