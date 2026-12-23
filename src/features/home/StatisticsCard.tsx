import type { Minor } from '../../domain/money';
import { currencyLabel } from '../debts/format';
import type { StringKey } from '../../i18n';
import { useMoney } from './money';

/**
 * The statistics block, in the words each book uses for it (Screens.kt:822-967).
 *
 * Personal: four figures per currency for the period the chips choose — what was spent, what came in, and the
 * debts raised in that period on each side. The debt figures are the debts *created* inside the period, not
 * the open balances (Screens.kt:892-899), and no two currencies are ever added together.
 *
 * Business: the shop's own block, one month, two figures per currency — what was paid to the shop this month
 * and what was bought from suppliers (Screens.kt:959-963). It carries no period chips, because the Compose
 * screen has none there.
 */

export type Period = 'week' | 'month' | 'year';

export interface StatsRow {
  readonly currency: string;
  readonly cashOut: Minor;
  readonly cashIn: Minor;
  readonly debtMine: Minor;
  readonly debtOnMe: Minor;
  /** The shop's two figures: paid to it this month, and bought from suppliers this month. */
  readonly paidToMe: Minor;
  readonly purchases: Minor;
}

/** The first day of the period that ends today, in the merchant's own calendar. */
export function periodStart(period: Period, today: string): string {
  const date = new Date(today + 'T00:00:00');
  if (period === 'week') date.setDate(date.getDate() - 6);
  if (period === 'month') date.setDate(1);
  if (period === 'year') date.setMonth(0, 1);
  // The local calendar, not toISOString(): east of UTC that call names the day before, and the month's first day
  // came out as the last day of the month before it.
  return (
    String(date.getFullYear()) +
    '-' +
    String(date.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(date.getDate()).padStart(2, '0')
  );
}

export function StatisticsCard({
  period,
  onPeriod,
  rows,
  emptyCurrency,
  tx,
  cashUnreadable,
  variant = 'personal',
}: {
  readonly variant?: 'personal' | 'business';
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
  const business = variant === 'business';
  const money = useMoney();
  const all: readonly {
    readonly key: StringKey;
    readonly value: (row: StatsRow) => Minor;
    readonly cash: boolean;
  }[] = business
    ? [
        { key: 'home.bizPaid', value: (row) => row.paidToMe, cash: false },
        { key: 'home.bizPurchases', value: (row) => row.purchases, cash: false },
      ]
    : [
        { key: 'home.statsCashOut', value: (row) => row.cashOut, cash: true },
        { key: 'home.statsCashIn', value: (row) => row.cashIn, cash: true },
        { key: 'home.statsDebtMine', value: (row) => row.debtMine, cash: false },
        { key: 'home.statsDebtOnMe', value: (row) => row.debtOnMe, cash: false },
      ];
  // A book whose cashbook cannot be read still knows its debts: the cash figures are left out, not zeroed.
  const figures = cashUnreadable ? all.filter((figure) => !figure.cash) : all;
  const title = business ? tx('home.statsTitle') : tx('home.statsPersonalTitle');

  return (
    <section className="qy-card" data-testid="home-stats" data-variant={variant}>
      <div className="qy-card__head">
        <h2 className="qy-card__title">{title}</h2>
      </div>
      {business ? null : (
        <div className="qy-seg" role="group" aria-label={title}>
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
      )}
      <p className="qy-caption">{business ? tx('home.statsMonthSub') : periodLine}</p>
      {cashUnreadable ? (
        <p className="qy-strip" role="status" data-testid="home-stats-cash-unreadable">
          <span className="qy-strip__body">{tx('home.statsCashUnreadable')}</span>
        </p>
      ) : null}
      {rows.length === 0 ? (
        // A period with no movement is a zero in the book's currency, not an empty screen: the figure the merchant
        // came to read stays where it always is.
        <div className="qy-stack" data-testid="home-stats-row">
          <span className="qy-caption">{currencyLabel(emptyCurrency)}</span>
          <div className="qy-cells qy-cells--two">
            {figures.map((figure) => (
              <div className="qy-cell" key={figure.key}>
                <span className="qy-cell__label">{tx(figure.key)}</span>
                <span className="qy-cell__value">{money(emptyCurrency, 0 as Minor)}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        rows.map((row) => (
          <div className="qy-stack" key={row.currency} data-testid="home-stats-row">
            <span className="qy-caption">{currencyLabel(row.currency)}</span>
            <div className="qy-cells qy-cells--two">
              {figures.map((figure) => (
                <div className="qy-cell" key={figure.key}>
                  <span className="qy-cell__label">{tx(figure.key)}</span>
                  <span className="qy-cell__value">{money(row.currency, figure.value(row))}</span>
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </section>
  );
}
