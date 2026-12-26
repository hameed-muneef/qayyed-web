/**
 * Runs the scenario books through the answerer and reports, per book, what the app said against what the book says.
 *
 * This is the layer a person reads: a failing row names the book, the question, the figure the book adds up to and the
 * figure the app gave, with the span each of them covers. It never repairs an answer and never falls back to a second
 * computation - a disagreement is reported, not smoothed over.
 */

import { askLocally, type AskAnswer } from '../ask';
import { askDataOf, type FixtureBook } from './books';
import { ALL_SCENARIOS, scenariosFor, type Scenario } from './scenarios';

export interface ScenarioResult {
  readonly book: string;
  readonly bookKey: string;
  readonly question: string;
  /** What the book says, as the screen would print it. */
  readonly expected: string;
  /** What the app said: its headline, its further lines and the span it printed. */
  readonly got: string;
  readonly expectedPeriod: string;
  readonly gotPeriod: string;
  readonly pass: boolean;
  /** Why the row failed, in the fewest words that say which side is wrong. */
  readonly why: string;
  readonly how: string;
}

function textOf(answer: AskAnswer): string {
  return [answer.headline, ...answer.lines].join(' · ');
}

function judge(scenario: Scenario, answer: AskAnswer): { pass: boolean; why: string } {
  if (answer.kind !== 'answer') return { pass: false, why: 'السؤال لم يُفهم' };
  const text = textOf(answer);
  const missing = scenario.expected.filter((part) => !text.includes(part));
  if (missing.length > 0) return { pass: false, why: 'ناقص في الجواب: ' + missing.join(' / ') };
  const missingLines = scenario.expectedLines.filter(
    (part) => !answer.lines.some((line) => line.includes(part)),
  );
  if (missingLines.length > 0) return { pass: false, why: 'ناقص في السطور: ' + missingLines.join(' / ') };
  if (answer.period !== scenario.period) {
    return { pass: false, why: 'الفترة: «' + answer.period + '» بدل «' + scenario.period + '»' };
  }
  return { pass: true, why: '' };
}

export function runScenario(scenario: Scenario): ScenarioResult {
  const answer = askLocally(scenario.question, askDataOf(scenario.book));
  const verdict = judge(scenario, answer);
  return {
    book: scenario.book.name,
    bookKey: scenario.book.key,
    question: scenario.question,
    expected: [...scenario.expected, ...scenario.expectedLines].join(' / '),
    got: textOf(answer),
    expectedPeriod: scenario.period,
    gotPeriod: answer.period,
    pass: verdict.pass,
    why: verdict.why,
    how: scenario.how,
  };
}

/** Every scenario of every book, in the order the books are read. */
export function runAllScenarios(): readonly ScenarioResult[] {
  return ALL_SCENARIOS.map((scenario) => runScenario(scenario));
}

/** One book's scenarios. */
export function runBook(book: FixtureBook): readonly ScenarioResult[] {
  return scenariosFor(book).map((scenario) => runScenario(scenario));
}

/** The results as a markdown table: one line per question, with the figure on each side. */
export function tableOf(results: readonly ScenarioResult[]): string {
  const head = '| الكتاب | السؤال | الكتاب يقول | التطبيق قال | الفترة | النتيجة |';
  const rule = '| --- | --- | --- | --- | --- | --- |';
  const rows = results.map(
    (result) =>
      '| ' +
      [
        result.book,
        result.question,
        result.expected,
        result.got,
        result.gotPeriod,
        result.pass ? 'نجح' : 'فشل: ' + result.why,
      ].join(' | ') +
      ' |',
  );
  return [head, rule, ...rows].join('\n');
}

/** Per book: how many questions it was asked, and how many it answered the book's way. */
export interface BookTally {
  readonly book: string;
  readonly bookKey: string;
  readonly passed: number;
  readonly total: number;
}

export function tally(results: readonly ScenarioResult[]): readonly BookTally[] {
  const order: string[] = [];
  const counts = new Map<string, BookTally>();
  for (const result of results) {
    const seen = counts.get(result.bookKey);
    if (seen === undefined) {
      order.push(result.bookKey);
      counts.set(result.bookKey, {
        book: result.book,
        bookKey: result.bookKey,
        passed: result.pass ? 1 : 0,
        total: 1,
      });
      continue;
    }
    const current = counts.get(result.bookKey)!;
    counts.set(result.bookKey, {
      book: current.book,
      bookKey: current.bookKey,
      passed: current.passed + (result.pass ? 1 : 0),
      total: current.total + 1,
    });
  }
  return order.map((key) => counts.get(key)!);
}
