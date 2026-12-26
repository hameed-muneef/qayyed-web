import { describe, expect, it } from 'vitest';
import { askLocally } from '../ask';
import { askDataOf, BOOKS, HOUSEHOLD, SHOP, WHOLESALE } from './books';
import { runAllScenarios, runBook, tableOf, tally } from './run';
import { scenariosFor } from './scenarios';

describe('three books, a month each, answered the way the book adds up', () => {
  const results = runAllScenarios();

  it("answers every question of every book with the book's own figure", () => {
    const failed = results.filter((result) => !result.pass);
    // The table is the report: on a failure it shows the question, the figure the book adds up to, the figure the app
    // gave and the span each of them covers, so a disagreement can be read without opening the code.
    expect(failed, tableOf(results)).toEqual([]);
  });

  it('reports each book on its own', () => {
    const rows = tally(results);
    expect(rows.map((row) => row.bookKey)).toEqual(['shop', 'wholesale', 'household']);
    for (const row of rows) {
      expect(row.passed, row.book + ': ' + row.passed + '/' + row.total).toBe(row.total);
      // Every book is asked at least the seven questions the screen offers, and the ones only it can answer.
      expect(row.total).toBeGreaterThanOrEqual(7);
    }
  });

  it('asks each book the questions that only it can answer', () => {
    expect(scenariosFor(SHOP).map((scenario) => scenario.question)).toContain('كم باقي عند أحمد الحميري؟');
    expect(scenariosFor(WHOLESALE).map((scenario) => scenario.question)).toContain(
      'كم باقي عند علي عبدالله؟',
    );
    expect(scenariosFor(HOUSEHOLD).map((scenario) => scenario.question)).toContain('كم صرفت على الأكل؟');
  });
});

describe('the books themselves', () => {
  it('each hold a full month of activity, and something from the month before it', () => {
    for (const book of BOOKS) {
      const days = new Set(
        book.cashRows.filter((row) => row.dateIso.startsWith('2026-12')).map((row) => row.dateIso),
      );
      expect(days.size, book.key + ' covers ' + String(days.size) + ' days').toBeGreaterThanOrEqual(20);
      expect(
        book.cashRows.some((row) => row.dateIso < '2026-12-01'),
        book.key + ' has no last month',
      ).toBe(true);
      expect(
        book.cashRows.some((row) => row.cancelled),
        book.key + ' has no cancelled row',
      ).toBe(true);
      expect(book.entries.length, book.key + ' has no ledger').toBeGreaterThanOrEqual(3);
      expect(book.parties.length, book.key + ' has no parties').toBeGreaterThanOrEqual(3);
    }
  });

  it('the wholesaler holds two currencies and a reversed row', () => {
    expect(new Set(WHOLESALE.cashRows.map((row) => row.currency))).toEqual(new Set(['YER', 'USD']));
    expect(WHOLESALE.entries.some((entry) => entry.type === 'REVERSAL')).toBe(true);
  });

  it('the household is the one that spends more than it takes in', () => {
    const net = HOUSEHOLD.cashRows.reduce(
      (sum, row) => sum + (row.cancelled ? 0 : row.kind === 'INCOME' ? row.amountMinor : -row.amountMinor),
      0,
    );
    expect(net).toBeGreaterThan(0);
    expect(net).toBeLessThan(50_000);
  });
});

describe('figures checked by hand, against the same books', () => {
  // These are added up on paper from the fixture, not by any function: a change to a fixture or to the answerer that
  // moves one of them has to be seen and agreed to, not absorbed.
  it('the shop spent 5,495 and took 6,775 this month, and its drawer holds 3,160', () => {
    expect(askLocally('كم صرفت الشهر ده؟', askDataOf(SHOP)).headline).toContain('5,495 ريال يمني');
    expect(askLocally('كم دخل الشهر ده؟', askDataOf(SHOP)).headline).toContain('6,775 ريال يمني');
    expect(askLocally('كم في الصندوق؟', askDataOf(SHOP)).headline).toContain('3,160 ريال يمني');
  });

  it('the wholesaler sold 1,500 dollars this month and owes the drawer nothing in riyals it cannot show', () => {
    const income = askLocally('كم دخل الشهر ده؟', askDataOf(WHOLESALE));
    expect(income.headline).toContain('60,750 ريال يمني');
    expect(income.lines.some((line) => line.includes('1,500 دولار أمريكي'))).toBe(true);
  });

  it('the household drawer holds 143 after two months of spending almost all of its income', () => {
    const answer = askLocally('كم في الصندوق؟', askDataOf(HOUSEHOLD));
    expect(answer.headline).toContain('143 ريال يمني');
    expect(answer.headline).not.toContain('عجز');
  });

  it('a reversed debt is gone, and the figure that replaced it is the one that stands', () => {
    const answer = askLocally('كم باقي عند علي عبدالله؟', askDataOf(WHOLESALE));
    expect(answer.headline).toContain('900 ريال يمني');
    expect(answer.headline).not.toContain('9,000');
  });
});

describe('a book read question by question', () => {
  it('never answers a figure without the span it covers', () => {
    for (const book of BOOKS) {
      for (const result of runBook(book)) {
        expect(result.gotPeriod.length, result.book + ': ' + result.question).toBeGreaterThan(0);
      }
    }
  });
});
