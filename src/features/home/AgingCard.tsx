import { useState } from 'react';
import type { Minor } from '../../domain/money';
import type { HomeKey } from './strings';
import { currencyLabel } from '../debts/format';
import { useMoney } from './money';

/**
 * The debt-age card (Screens.kt:1170-1501 · Store.kt:187-238 on main).
 *
 * Age is measured per open debt: from its due date when it has one, otherwise from the day it was entered,
 * and never below zero days. Buckets are 0–30, 31–60, 61–90 and 91+ (CollectionReminders.kt:95-99).
 *
 * One currency at a time: a currency is picked at the top, and the picker only appears when the book holds more
 * than one. Money whose date cannot be read is not counted as new — it has its own neutral row, and its amount
 * sits inside the total so the rows and the total agree.
 */

export type AgingBucket = 'd0' | 'd30' | 'd60' | 'd90' | 'unknown';

export interface AgedDebt {
  readonly partyName: string;
  readonly currency: string;
  readonly remaining: Minor;
  readonly entryDate: string;
  readonly dueDate: string | null;
}

export interface BucketLine {
  readonly bucket: AgingBucket;
  readonly count: number;
  /** How many of the band's debts are past their due date (or past the grace when they carry no date). */
  readonly overdue: number;
  readonly total: Minor;
  readonly share: number;
  readonly people: readonly { readonly name: string; readonly amount: Minor }[];
}

export interface AgingReport {
  readonly currency: string;
  readonly lines: readonly BucketLine[];
  /** Debts younger than two months: the first two buckets. */
  readonly recent: Minor;
  /** Debts two months old or more. */
  readonly old: Minor;
  readonly total: Minor;
  readonly count: number;
}

/**
 * How old one debt is, in whole days: the day it was entered, never its due date.
 *
 * The due date answers a different question — is it late — and the overdue view asks it. Ageing from the due date put a
 * debt recorded a hundred days ago and due next week in the youngest band, and a debt recorded yesterday and long past
 * due in the second: two meanings on one scale, and a debt moved bands whenever someone set a date on it. The debts
 * feature has always aged from the entry date (`selectors.ts`), and this is that same rule, so the card, the screen and
 * the report agree.
 */
export function ageInDays(debt: AgedDebt, today: string): number | null {
  const from = debt.entryDate;
  const start = Date.parse(from + 'T00:00:00');
  const now = Date.parse(today + 'T00:00:00');
  if (!Number.isFinite(start) || !Number.isFinite(now)) return null;
  return Math.max(0, Math.floor((now - start) / 86_400_000));
}

/** The grace a debt without a due date gets before it counts as late (CollectionReminders.kt's 30 days). */
export const OVERDUE_GRACE_DAYS = 30;

/**
 * Late is the debt's own due date, not its age: a debt due last week is late even though it is young, and a debt
 * with no due date is late only once the grace has passed.
 */
export function isOverdue(debt: AgedDebt, today: string): boolean {
  if (debt.dueDate !== null && debt.dueDate !== '') {
    return isIsoDate(debt.dueDate) && debt.dueDate < today;
  }
  const age = ageInDays(debt, today);
  return age !== null && age > OVERDUE_GRACE_DAYS;
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00'));
}

export function bucketOfDays(days: number | null): AgingBucket {
  if (days === null) return 'unknown';
  if (days <= 30) return 'd0';
  if (days <= 60) return 'd30';
  if (days <= 90) return 'd60';
  return 'd90';
}

const ORDER: readonly AgingBucket[] = ['d0', 'd30', 'd60', 'd90', 'unknown'];

/** The four bands the card always shows, oldest last: a reader sees the whole scale, not only the bands in use. */
const BANDS: readonly AgingBucket[] = ['d0', 'd30', 'd60', 'd90'];

/** Every currency the open debts use, in the order they first appear. */
export function agingCurrencies(debts: readonly AgedDebt[]): readonly string[] {
  const seen: string[] = [];
  for (const debt of debts) if (!seen.includes(debt.currency)) seen.push(debt.currency);
  return seen;
}

/** The report for one currency. Another currency is a different report, never added to this one. */
export function agingReport(debts: readonly AgedDebt[], currency: string, today: string): AgingReport {
  const rows = debts.filter((debt) => debt.currency === currency);
  const total = rows.reduce((sum, debt) => sum + debt.remaining, 0) as Minor;
  const byBucket = new Map<
    AgingBucket,
    { total: Minor; people: { name: string; amount: Minor }[]; overdue: number }
  >();
  for (const debt of rows) {
    const bucket = bucketOfDays(ageInDays(debt, today));
    const seen = byBucket.get(bucket) ?? { total: 0 as Minor, people: [], overdue: 0 };
    byBucket.set(bucket, {
      total: (seen.total + debt.remaining) as Minor,
      people: [...seen.people, { name: debt.partyName, amount: debt.remaining }],
      overdue: seen.overdue + (isOverdue(debt, today) ? 1 : 0),
    });
  }
  const lines: BucketLine[] = ORDER.filter((bucket) => byBucket.has(bucket)).map((bucket) => {
    const seen = byBucket.get(bucket) ?? { total: 0 as Minor, people: [], overdue: 0 };
    return {
      bucket,
      count: seen.people.length,
      overdue: seen.overdue,
      total: seen.total,
      share: total === 0 ? 0 : Math.round((seen.total / total) * 100),
      people: seen.people,
    };
  });
  const sumOf = (buckets: readonly AgingBucket[]): Minor =>
    lines.filter((line) => buckets.includes(line.bucket)).reduce((sum, line) => sum + line.total, 0) as Minor;
  return {
    currency,
    lines,
    recent: sumOf(['d0', 'd30']),
    old: sumOf(['d60', 'd90']),
    total,
    count: rows.length,
  };
}

const RANGE: Record<AgingBucket, HomeKey> = {
  d0: 'home.ageDays0',
  d30: 'home.ageDays1',
  d60: 'home.ageDays2',
  d90: 'home.ageDays3',
  unknown: 'home.ageUnknown',
};

export function AgingCard({
  debts,
  today,
  tx,
  partyColumn,
}: {
  readonly debts: readonly AgedDebt[];
  readonly today: string;
  readonly tx: (key: HomeKey) => string;
  readonly partyColumn: string;
}) {
  const currencies = agingCurrencies(debts);
  const [picked, setPicked] = useState<string>('');
  const currency = currencies.includes(picked) ? picked : (currencies[0] ?? '');

  const report = agingReport(debts, currency, today);
  const money = useMoney();

  return (
    <section className="qy-card" data-testid="home-aging">
      <div className="qy-card__head">
        <h2 className="qy-card__title">{tx('home.agingTitle')}</h2>
        {currencies.length > 1 ? (
          <select
            className="qy-select qy-select--currency"
            aria-label={tx('home.agingCurrency')}
            data-testid="aging-currency"
            value={currency}
            onChange={(event) => setPicked(event.target.value)}
          >
            {currencies.map((code) => (
              <option key={code} value={code}>
                {currencyLabel(code)}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {debts.length === 0 ? (
        <p className="qy-hollow__body">{tx('home.agingNoDebts')}</p>
      ) : (
        <>
          <ul className="qy-aging__rows">
            {BANDS.map((bucket) => {
              const line = report.lines.find((row) => row.bucket === bucket);
              const total = line?.total ?? (0 as Minor);
              const share = line?.share ?? 0;
              const late = (line?.overdue ?? 0) > 0;
              return (
                <li key={bucket}>
                  {/* No names on the home page: the band says how much, and the party's own screen says who. */}
                  <div className="qy-aging__row" data-testid="aging-row">
                    <span className="qy-aging__name">
                      {tx(RANGE[bucket])}
                      {late ? <span className="qy-aging__badge">{tx('home.agingOverdue')}</span> : null}
                    </span>
                    <span className="qy-aging__bar" aria-hidden="true">
                      <span className="qy-aging__fill" style={{ inlineSize: share + '%' }} />
                    </span>
                    <span className="qy-aging__amount qy-cell__value">
                      {money(currency, total)}
                      <small>{currencyLabel(currency)}</small>
                    </span>
                  </div>
                </li>
              );
            })}
            {report.lines
              .filter((line) => line.bucket === 'unknown')
              .map((line) => (
                <li key="unknown">
                  <div className="qy-aging__row">
                    <span className="qy-aging__name">{tx('home.ageUnknown')}</span>
                    <span className="qy-aging__bar" aria-hidden="true" />
                    <span className="qy-aging__amount qy-cell__value">
                      {money(currency, line.total)}
                      <small>{currencyLabel(currency)}</small>
                    </span>
                  </div>
                </li>
              ))}
          </ul>

          <div className="qy-row qy-aging__total">
            <span className="qy-caption">{tx('home.agingTotal')}</span>
            <span className="qy-cell__value">
              {money(currency, report.total)}
              <small>{currencyLabel(currency)}</small>
            </span>
          </div>

          {report.lines.some((line) => line.bucket === 'unknown') ? (
            <p className="qy-caption">{tx('home.ageUnknownNote')}</p>
          ) : null}
          <p className="qy-visually-hidden">{partyColumn}</p>
        </>
      )}
    </section>
  );
}
