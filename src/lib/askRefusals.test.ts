import { describe, expect, it } from 'vitest';
import { askDataOf, SHOP } from './scenarios/books';
import { askLocally } from './ask';
import { ASK_CORPUS } from './askCorpus';

/**
 * The questions the book cannot compute. Each one must be refused in words that say what he can ask instead, and none
 * of them may be answered with a near-miss figure: an average answered with a total, a ratio answered with one of its
 * two halves, a forecast answered with last month.
 */
const UNANSWERABLE = ASK_CORPUS.filter((item) => item.plan === null);

describe('the questions the book cannot compute', () => {
  it('refuses each one, names a question it can answer, and prints no figure', () => {
    const data = askDataOf(SHOP);
    const failures: string[] = [];
    for (const item of UNANSWERABLE) {
      const answer = askLocally(item.text, data);
      if (answer.kind !== 'unknown') {
        failures.push(`«${item.text}» was answered: ${answer.headline}`);
        continue;
      }
      // A refusal that names nothing to ask instead leaves him where he started.
      if (!answer.headline.includes('«'))
        failures.push(`«${item.text}» refuses without a question to ask instead`);
      // A figure in a refusal is a near-miss figure: the number he did not ask for, read as the answer.
      if (/[0-9٠-٩]/.test(answer.headline))
        failures.push(`«${item.text}» refusal carries a figure: ${answer.headline}`);
    }
    console.log(
      `REFUSALS ${String(UNANSWERABLE.length - failures.length)}/${String(UNANSWERABLE.length)} clean`,
    );
    for (const failure of failures) console.log('REFUSAL FAIL', failure);
    expect(failures).toEqual([]);
  });
});
