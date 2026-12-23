import { formatIn, type Minor } from '../../domain/money';
import { currencyLabel } from '../debts/format';
import type { LedgerEntry } from '../../domain/types';
import type { StringKey } from '../../i18n';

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
  return counted(n, 'شخص واحد عليه دين', 'شخصان عليهما دين', 'أشخاص عليهم دين', 'شخصًا عليهم دين', 'لا يوجد أشخاص عليهم دين');
}

export function peopleIOweCount(n: number): string {
  return counted(n, 'شخص واحد له دين', 'شخصان لهما دين', 'أشخاص لهم دين', 'شخصًا لهم دين', 'لا يوجد أشخاص لهم دين');
}

export function customersWithDebtCount(n: number): string {
  return counted(n, 'عميل واحد عليه دين', 'عميلان عليهما دين', 'عملاء عليهم دين', 'عميلًا عليهم دين', 'لا يوجد عملاء عليهم دين');
}

export function suppliersWithDebtCount(n: number): string {
  return counted(n, 'مورد واحد له دين', 'موردان لهما دين', 'موردين لهم دين', 'موردًا لهم دين', 'لا يوجد موردون لهم دين');
}

export interface WeekDay {
  readonly iso: string;
  readonly letter: string;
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
      if (entry.side !== 'RECEIVABLE' || entry.currency !== currency || entry.entryDate !== iso) continue;
      if (entry.type === 'PAYMENT') collected += entry.amountMinor;
      if (entry.type === 'DEBT') raised += entry.amountMinor;
    }
    return {
      iso,
      // getDay(): 0 is Sunday, and the letters start at Monday.
      letter: DAY_LETTERS[(date.getDay() + 6) % 7] ?? '',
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
  readonly tx: (key: StringKey) => string;
}) {
  const personal = mode === 'personal';
  const days = weekDays(entries, currency, today);
  const max = days.reduce((top, day) => Math.max(top, day.collected, day.raised), 0);
  const subtitle = personal
    ? peopleOweMeCount(debtors) + ' · ' + peopleIOweCount(creditors)
    : customersWithDebtCount(debtors) + ' · ' + suppliersWithDebtCount(creditors);

  return (
    <section className="qy-surface qy-stack" data-testid="home-week">
      <div className="qy-card-head">
        <h2 className="qy-card-head__title">
          {tx('home.weekTitle') + (showCurrency ? ' · ' + currencyLabel(currency) : '')}
        </h2>
      </div>
      <p className="qy-caption" data-testid="home-week-people">
        {subtitle}
      </p>
      <div className="qy-week__tiles">
        <div className="qy-week__tile qy-week__tile--teal" data-testid="home-week-debtors">
          <span className="qy-caption">{tx(personal ? 'home.weekDebtorsPersonal' : 'home.weekDebtorsBusiness')}</span>
          <strong className="qy-week__count">{String(debtors)}</strong>
        </div>
        <div className="qy-week__tile qy-week__tile--rust" data-testid="home-week-creditors">
          <span className="qy-caption">{tx(personal ? 'home.weekCreditorsPersonal' : 'home.weekCreditorsBusiness')}</span>
          <strong className="qy-week__count">{String(creditors)}</strong>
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
              <div className="qy-week__bars">
                <span
                  className="qy-week__bar qy-week__bar--teal"
                  style={{ height: barHeight(day.collected, max) }}
                  aria-label={formatIn(currency, day.collected)}
                />
                <span
                  className="qy-week__bar qy-week__bar--navy"
                  style={{ height: barHeight(day.raised, max) }}
                  aria-label={formatIn(currency, day.raised)}
                />
              </div>
              <span className="qy-week__letter">{day.letter}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** A day with nothing on it keeps a sliver so the seven days stay countable; the tallest bar fills the box. */
function barHeight(value: Minor, max: number): string {
  if (value <= 0) return '3%';
  return Math.min(100, Math.max(8, (value / max) * 100)).toFixed(1) + '%';
}
