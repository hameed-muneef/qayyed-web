/**
 * The scenario corpus as a gate.
 *
 * The corpus is what a Yemeni shopkeeper actually says, run through the parser and the ask layer. Asking is acceptable;
 * a wrong intent, figure, party or side is not, and this test fails on any of them. The readable table lives in
 * `audit/corpus/run.ts` (npx tsx audit/corpus/run.ts), which fails the same way on the command line.
 */
import { describe, expect, it } from 'vitest';
import { readCorpusResults } from './report';

describe('the scenario corpus', () => {
  it('reads every sentence as it must be read, or asks instead of guessing', () => {
    const { movements, queries, wrong } = readCorpusResults();
    expect(
      wrong,
      'wrong readings:\n' + wrong.join('\n') + '\n\ntotals: ' + JSON.stringify({ movements, queries }),
    ).toEqual([]);
  });
});
