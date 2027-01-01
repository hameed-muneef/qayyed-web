import { describe, expect, it } from 'vitest';
import { runScenario, tableOf } from './run';
import { DEEP_SCENARIOS, TWO_CURRENCY_SCENARIOS, YEAR_SCENARIOS } from './deepScenarios';
import { TWO_CURRENCY, YEAR } from './deepBooks';

/**
 * Two books deeper than a month: a whole year of trading, and a book holding two currencies.
 *
 * The same assertions the month books are held to - the figure, its currency, and the span it covers - asked of shapes a
 * month cannot reach: a year of months behind this one, a week that is one day long, and a second currency that must
 * never be added to the first.
 */
describe('a year of trading, answered the way the year adds up', () => {
  const results = YEAR_SCENARIOS.map((scenario) => runScenario(scenario));

  it('answers every question with the figure the rows add up to', () => {
    const failed = results.filter((result) => !result.pass);
    expect(failed, tableOf(results)).toEqual([]);
  });

  it('covers twelve months, and asks about more than this one', () => {
    const months = new Set(YEAR.cashRows.map((row) => row.dateIso.slice(0, 7)));
    expect(months.size).toBe(12);
    const asked = YEAR_SCENARIOS.map((scenario) => scenario.period);
    expect(asked).toContain('الشهر الماضي: من 1 نوفمبر إلى 30 نوفمبر');
    expect(asked).toContain('هذه السنة: من 1 يناير إلى 26 ديسمبر');
    // A year of history must not leak into the month: November's 150 is not in December's 180.
    const month = results.find((result) => result.question === 'كم صرفت هذا الشهر');
    expect(month?.got).toContain('180');
  });

  it('keeps the week and the day apart from the month', () => {
    const week = results.find((result) => result.question === 'كم صرفت هذا الأسبوع');
    const day = results.find((result) => result.question === 'كم صرفت اليوم');
    expect(week?.pass, tableOf(results)).toBe(true);
    expect(day?.pass, tableOf(results)).toBe(true);
    expect(week?.got).toContain('30');
    expect(day?.got).toContain('30');
  });
});

describe('a book in two currencies, answered one currency at a time', () => {
  const results = TWO_CURRENCY_SCENARIOS.map((scenario) => runScenario(scenario));

  it('answers every question with each currency on its own line', () => {
    const failed = results.filter((result) => !result.pass);
    expect(failed, tableOf(results)).toEqual([]);
  });

  it('holds both currencies in the same month', () => {
    const currencies = new Set(TWO_CURRENCY.cashRows.map((row) => row.currency));
    expect([...currencies].sort()).toEqual(['USD', 'YER']);
    const month = results.find((result) => result.question === 'كم صرفت هذا الشهر');
    expect(month?.got).toContain('200 ريال يمني');
    expect(month?.got).toContain('25 دولار أمريكي');
    // No sum across currencies anywhere: 225 is what adding them would print, and it must never appear.
    expect(month?.got).not.toContain('225');
  });

  it('names the currency a net was computed in', () => {
    const net = results.find((result) => result.question === 'كم صافي هذا الشهر');
    expect(net?.got).toContain('300 ريال يمني');
    expect(net?.got).toContain('15 دولار أمريكي');
  });

  it('gives each party his own currency', () => {
    const mohamed = results.find((result) => result.question === 'كم باقي عند محمد');
    const salem = results.find((result) => result.question === 'كم باقي عند سالم');
    expect(mohamed?.got).toContain('300 ريال يمني');
    expect(salem?.got).toContain('15 دولار أمريكي');
  });
});

describe('the deeper books, as books', () => {
  it('are asked at least eight questions each', () => {
    expect(YEAR_SCENARIOS.length).toBeGreaterThanOrEqual(8);
    expect(TWO_CURRENCY_SCENARIOS.length).toBeGreaterThanOrEqual(8);
    expect(DEEP_SCENARIOS.length).toBe(YEAR_SCENARIOS.length + TWO_CURRENCY_SCENARIOS.length);
  });
});
