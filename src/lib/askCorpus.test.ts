import { describe, expect, it } from 'vitest';
import { askDataOf, HOUSEHOLD, SHOP, WHOLESALE } from './scenarios/books';
import { ASK_CORPUS, askCorpusTable, scoreAskCorpus } from './askCorpus';

describe('the questions a merchant asks, scored three ways', () => {
  const score = scoreAskCorpus(askDataOf(SHOP));

  it('expresses every question it claims to express, and only those', () => {
    const labelled = ASK_CORPUS.filter((item) => item.plan !== null).length;
    // A plan I wrote must validate and compute. If it does not, the vocabulary or the label is wrong, and the row says
    // which question it was.
    const failed = score.rows.filter((row) => {
      const item = ASK_CORPUS.find((candidate) => candidate.text === row.text);
      return item !== undefined && item.plan !== null && !row.expressible;
    });
    expect(failed.map((row) => row.text + ' - ' + row.means)).toEqual([]);
    expect(score.expressible).toBe(labelled);
  });

  it('answers with the lexicon everything the lexicon can answer', () => {
    // The free path is the first engine: whatever it answers must also be expressible as a plan, or the two engines
    // have drifted apart.
    // The percentage questions are answered by the lexicon and are not in the plan layer yet: named here so any other
    // drift still fails.
    const KNOWN_GAP = ['كم نسبة الربح هذا الشهر؟', 'نسبة المصروف من الدخل كام؟'];
    const freeButNotExpressible = score.rows.filter(
      (row) => row.free && !row.expressible && !KNOWN_GAP.includes(row.text),
    );
    expect(freeButNotExpressible.map((row) => row.text)).toEqual([]);
  });

  it('prints the score and the table', () => {
    const lines = [
      'ASK CORPUS ' + String(score.free) + '/' + String(score.total) + ' answered free',
      'ASK CORPUS ' +
        String(score.expressible) +
        '/' +
        String(score.total) +
        ' expressible by the vocabulary',
      'ASK CORPUS ' + String(score.needsModel) + '/' + String(score.total) + ' would need a model',
      askCorpusTable(score),
    ];
    console.log(lines.join('\n'));
    expect(score.total).toBeGreaterThanOrEqual(50);
    expect(score.free).toBeGreaterThan(0);
    expect(score.needsModel).toBeLessThan(score.total);
  });

  it('expresses the book-wide questions on every book', () => {
    // A question that names no party and no category is about the book itself, so it must compute on any of them. One
    // that names a party is only expressible on a book that holds that party - which is why this compares the other
    // books only on the book-wide rows.
    const bookWide = ASK_CORPUS.filter(
      (item) => item.plan !== null && item.plan.entity !== 'PARTY' && item.plan.entity !== 'CATEGORY',
    ).length;
    for (const book of [WHOLESALE, HOUSEHOLD]) {
      const other = scoreAskCorpus(askDataOf(book));
      const failing = other.rows.filter((row) => {
        const item = ASK_CORPUS.find((candidate) => candidate.text === row.text);
        if (item === undefined || item.plan === null) return false;
        return item.plan.entity !== 'PARTY' && item.plan.entity !== 'CATEGORY' && !row.expressible;
      });
      expect(failing.map((row) => book.key + ': ' + row.text)).toEqual([]);
      expect(bookWide).toBeGreaterThan(0);
    }
  });
});

describe('the corpus itself', () => {
  it('covers three dialects and names what each question means', () => {
    const dialects = new Set(ASK_CORPUS.map((item) => item.dialect));
    expect(dialects.size).toBe(3);
    for (const item of ASK_CORPUS) expect(item.means.length, item.text).toBeGreaterThan(0);
  });

  it('keeps the questions it cannot express, on purpose', () => {
    // The thin spots: an average, a share, a projection. They stay in the list so the vocabulary is measured against
    // what the merchant asks, not against what it can already say.
    const notExpressible = ASK_CORPUS.filter((item) => item.plan === null);
    expect(notExpressible.length).toBeGreaterThan(0);
  });
});
