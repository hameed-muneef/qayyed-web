import type { Minor } from '../../domain/money';
import { currencyLabel } from '../debts/format';
import type { LedgerEntry } from '../../domain/types';
import type { HomeKey } from './strings';
import { useMoney } from './money';

/**
 * The last seven days, in the Compose app's own shape (Screens.kt:1066-1103, WeekChart at 1513-1553).
 *
 * Two bars a day: what came in against the receivable side («دفع لي») and the new debt raised on it
 * («دين جديد»), both in one currency so the bars mean the same thing. The two tiles above the chart count
 * the people who still owe and the people still owed, and at zero they say so in words rather than «0».
 */

/** S.dayLetters, Monday first (Strings.kt:194): الاثنين ثلاثاء ر… */
const DAY_LETTERS = ['ن', 'ث', 'ر', 'خ', 'ج', 'س', 'ح'] as const;

/** S.counted (Strings.kt:811): zero has its own sentence, one and two their own words, the rest a number and a noun. */
function counted(n: number, one: string, two: string, few: string, many: string, zero: string): string {
  if (n === 0) return zero;
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return String(n) + ' ' + few;
  return String(n) + ' ' + many;
}

export function peopleOweMeCount(n: number): string {
  return counted(
    n,
    'شخص واحد عليه دين',
    'شخصان عليهما دين',
    'أشخاص عليهم دين',
    'شخصًا عليهم دين',
    'لا يوجد أشخاص عليهم دين',
  );
}

export function peopleIOweCount(n: number): string {
  return counted(
    n,
    'شخص واحد له دين',
    'شخصان لهما دين',
    'أشخاص لهم دين',
    'شخصًا لهم دين',
    'لا يوجد أشخاص لهم دين',
  );
}

export function customersWithDebtCount(n: number): string {
  return counted(
    n,
    'عميل واحد عليه دين',
    'عميلان عليهما دين',
    'عملاء عليهم دين',
    'عميلًا عليهم دين',
    'لا يوجد عملاء عليهم دين',
  );
}

export function suppliersWithDebtCount(n: number): string {
  return counted(
    n,
    'مورد واحد له دين',
    'موردان لهما دين',
    'موردين لهم دين',
    'موردًا لهم دين',
    'لا يوجد موردون لهم دين',
  );
}

export interface WeekDay {
  readonly iso: string;
  /** The weekday's first letter, from S.dayLetters: ح ن ث ر خ ج س for Sunday through Saturday. */
  readonly letter: string;
  /** The day of the month, so a column is dated even when the letter alone is ambiguous. */
  readonly dayOfMonth: string;
  readonly collected: Minor;
  readonly raised: Minor;
}

/** The seven days that end today, oldest first, with the two figures the chart draws for each of them. */
export function weekDays(
  entries: readonly LedgerEntry[],
  currency: string,
  today: string,
): readonly WeekDay[] {
  const end = new Date(today + 'T00:00:00');
  const reversedIds = new Set<string>();
  for (const entry of entries) {
    if (entry.reversesEntryId !== null) reversedIds.add(entry.reversesEntryId);
  }
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(end);
    date.setDate(date.getDate() - (6 - index));
    // Built from the local calendar, not from toISOString(): east of UTC that call names the day before.
    const iso =
      String(date.getFullYear()) +
      '-' +
      String(date.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(date.getDate()).padStart(2, '0');
    let collected = 0;
    let raised = 0;
    for (const entry of entries) {
      if (entry.type === 'REVERSAL' || reversedIds.has(entry.id)) continue;
      if (entry.side !== 'RECEIVABLE' || entry.currency !== currency || entry.entryDate !== iso) continue;
      if (entry.type === 'PAYMENT') collected += entry.amountMinor;
      if (entry.type === 'DEBT') raised += entry.amountMinor;
    }
    return {
      iso,
      // getDay(): 0 is Sunday, and the letters start at Monday.
      letter: DAY_LETTERS[(date.getDay() + 6) % 7] ?? '',
      dayOfMonth: String(date.getDate()),
      collected: collected as Minor,
      raised: raised as Minor,
    };
  });
}

export function WeekCard({
  mode,
  entries,
  currency,
  showCurrency,
  debtors,
  creditors,
  today,
  tx,
}: {
  readonly mode: 'personal' | 'business';
  readonly entries: readonly LedgerEntry[];
  readonly currency: string;
  readonly showCurrency: boolean;
  /** People who still owe this book, and people this book still owes. */
  readonly debtors: number;
  readonly creditors: number;
  readonly today: string;
  readonly tx: (key: HomeKey) => string;
}) {
  const personal = mode === 'personal';
  const money = useMoney();
  const days = weekDays(entries, currency, today);
  const max = days.reduce((top, day) => Math.max(top, day.collected, day.raised), 0);

  return (
    <section className="qy-card" data-testid="home-week">
      <div className="qy-card__head">
        <h2 className="qy-card__title">
          {tx('home.weekTitle') + (showCurrency ? ' · ' + currencyLabel(currency) : '')}
        </h2>
      </div>
      <div className="qy-cells">
        <div className="qy-cell" data-testid="home-week-debtors">
          <span className="qy-cell__label">
            {tx(personal ? 'home.weekDebtorsPersonal' : 'home.weekDebtorsBusiness')}
          </span>
          <span className="qy-cell__value">{String(debtors)}</span>
        </div>
        <div className="qy-cell" data-testid="home-week-creditors">
          <span className="qy-cell__label">
            {tx(personal ? 'home.weekCreditorsPersonal' : 'home.weekCreditorsBusiness')}
          </span>
          <span className="qy-cell__value">{String(creditors)}</span>
        </div>
      </div>
      <div className="qy-week__legend">
        <span className="qy-week__key qy-week__key--teal">{tx('home.weekCollected')}</span>
        <span className="qy-week__key qy-week__key--navy">{tx('home.weekNewDebt')}</span>
      </div>
      {max === 0 ? (
        <p className="qy-caption" data-testid="home-week-empty">
          {tx('home.weekEmpty')}
        </p>
      ) : (
        <div className="qy-week__chart" data-testid="home-week-chart">
          {days.map((day) => (
            <div className="qy-week__day" key={day.iso} title={day.iso}>
              <span
                className={
                  'qy-week__amount ' +
                  (day.collected === day.raised
                    ? 'qy-week__amount--flat'
                    : day.collected > day.raised
                      ? 'qy-week__amount--teal'
                      : 'qy-week__amount--navy')
                }
                data-testid="home-week-amount"
              >
                {money(currency, Math.abs(day.collected - day.raised))}
              </span>
              <div className="qy-week__bars">
                <span
                  className="qy-week__bar qy-week__bar--teal"
                  style={{ blockSize: barHeight(day.collected, max) }}
                  aria-label={money(currency, day.collected)}
                />
                <span
                  className="qy-week__bar qy-week__bar--navy"
                  style={{ blockSize: barHeight(day.raised, max) }}
                  aria-label={money(currency, day.raised)}
                />
              </div>
              <span className="qy-week__letter">{day.letter}</span>
              <span className="qy-week__date">{day.dayOfMonth}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** A day with nothing on it has no bar at all: an empty column is a real zero, a sliver is a small amount. */
function barHeight(value: Minor, max: number): string {
  if (value <= 0 || max <= 0) return '0';
  return Math.min(100, Math.max(6, (value / max) * 100)).toFixed(1) + '%';
}
