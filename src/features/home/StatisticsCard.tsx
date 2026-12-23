import { formatIn, type Minor } from '../../domain/money';
import { currencyLabel } from '../debts/format';
import type { StringKey } from '../../i18n';

/**
 * The personal book's statistics block, in object P's words (Strings.kt:1458-1469).
 *
 * Four figures per currency for one period: what was spent, what came in, and the debts created in that
 * period on each side. The two debt figures are the debts *created* inside the period, not the open balances
 * (Screens.kt:892-899), and no two currencies are ever added together. The business book has its own monthly
 * block, so this one is drawn in the personal book only.
 */

export type Period = 'week' | 'month' | 'year';

export interface StatsRow {
  readonly currency: string;
  readonly cashOut: Minor;
  readonly cashIn: Minor;
  readonly debtMine: Minor;
  readonly debtOnMe: Minor;
}

/** The first day of the period that ends today, in the merchant's own calendar. */
export function periodStart(period: Period, today: string): string {
  const date = new Date(today + 'T00:00:00');
  if (period === 'week') date.setDate(date.getDate() - 6);
  if (period === 'month') date.setDate(1);
  if (period === 'year') date.setMonth(0, 1);
  return date.toISOString().slice(0, 10);
}

export function StatisticsCard({
  period,
  onPeriod,
  rows,
  emptyCurrency,
  tx,
  cashUnreadable,
}: {
  readonly period: Period;
  readonly onPeriod: (next: Period) => void;
  readonly rows: readonly StatsRow[];
  /** The book's own currency, which stays on screen at zero when the period has no movement. */
  readonly emptyCurrency: string;
  readonly tx: (key: StringKey) => string;
  /** The cashbook cannot be read: its two figures are hidden, the two debt figures stay (Screens.kt:926-931). */
  readonly cashUnreadable: boolean;
}) {
  const periodLine =
    period === 'week'
      ? tx('home.periodWeek')
      : period === 'month'
        ? tx('home.periodMonth')
        : tx('home.periodYear');
  const choices: readonly { readonly id: Period; readonly label: string }[] = [
    { id: 'week', label: tx('home.statsWeek') },
    { id: 'month', label: tx('home.statsMonth') },
    { id: 'year', label: tx('home.statsYear') },
  ];
  const all: readonly {
    readonly key: StringKey;
    readonly value: (row: StatsRow) => Minor;
    readonly cash: boolean;
  }[] = [
    { key: 'home.statsCashOut', value: (row) => row.cashOut, cash: true },
    { key: 'home.statsCashIn', value: (row) => row.cashIn, cash: true },
    { key: 'home.statsDebtMine', value: (row) => row.debtMine, cash: false },
    { key: 'home.statsDebtOnMe', value: (row) => row.debtOnMe, cash: false },
  ];
  // A book whose cashbook cannot be read still knows its debts: the cash figures are left out, not zeroed.
  const figures = cashUnreadable ? all.filter((figure) => !figure.cash) : all;

  return (
    <section className="qy-surface qy-stack" data-testid="home-stats">
      <div className="qy-card-head">
        <h2 className="qy-card-head__title">{tx('home.statsTitle')}</h2>
      </div>
      <div className="qy-seg" role="group" aria-label={tx('home.statsTitle')}>
        {choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            className="qy-seg__item"
            aria-pressed={period === choice.id}
            onClick={() => onPeriod(choice.id)}
          >
            {choice.label}
          </button>
        ))}
      </div>
      <p className="qy-caption">{periodLine}</p>
      {cashUnreadable ? (
        <p className="qy-strip" role="status" data-testid="home-stats-cash-unreadable">
          <span className="qy-strip__body">{tx('home.statsCashUnreadable')}</span>
        </p>
      ) : null}
      {rows.length === 0 ? (
        // A period with no movement is a zero in the book's currency, not an empty screen: the figure the merchant
        // came to read stays where it always is.
        <div className="qy-stats" data-testid="home-stats-row">
          <span className="qy-stats__currency">{currencyLabel(emptyCurrency)}</span>
          {figures.map((figure) => (
            <div className="qy-stats__figure" key={figure.key}>
              <span className="qy-caption">{tx(figure.key)}</span>
              <span className="qy-amount">{formatIn(emptyCurrency, 0 as Minor)}</span>
            </div>
          ))}
        </div>
      ) : (
        rows.map((row) => (
          <div className="qy-stats" key={row.currency} data-testid="home-stats-row">
            <span className="qy-stats__currency">{currencyLabel(row.currency)}</span>
            {figures.map((figure) => (
              <div className="qy-stats__figure" key={figure.key}>
                <span className="qy-caption">{tx(figure.key)}</span>
                <strong className="qy-stats__value">{formatIn(row.currency, figure.value(row))}</strong>
              </div>
            ))}
          </div>
        ))
      )}
    </section>
  );
}
