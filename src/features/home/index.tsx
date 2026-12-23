import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, HandCoins, Users, Wallet } from 'lucide-react';
import { formatIn, type Minor } from '../../domain/money';
import { todayIso } from '../../lib/dates';
import { t, type StringKey } from '../../i18n';
import { useMode } from '../../i18n/mode';
import { Link } from '../../app/router';
import { allocationsStore, entriesStore, partiesStore } from '../debts/store';
import { cashbookStore } from '../cashbook/store';
import { totalsFor } from '../cashbook/selectors';
import { budgetsStore } from '../budgets/store';
import { backupStateStore } from '../backup/state';
import { businessStore } from '../settings/store';
import { periodStart, StatisticsCard, type Period, type StatsRow } from './StatisticsCard';
import { WeekCard } from './WeekCard';
import { AgingCard, type AgedDebt } from './AgingCard';
import { useStored } from '../debts/useStored';
import { liveAllocations, openDebts } from '../debts/selectors';
import { walletBalances, walletTotals } from '../debts/wallet';
import { currencyLabel, formatDay } from '../debts/format';
import { S } from '../debts/strings';

/**
 * The home screen: the book's questions answered in the order a merchant asks them.
 *
 * Same shape as HomeScreen() in the Compose app (Screens.kt:464): the collection strip when something is
 * overdue, a summary card per direction with its own colour edge, the two actions, then the last rows of
 * the book. Every figure is computed from the stored ledger and never summed across currencies, because a
 * total that mixed two currencies is a number the merchant cannot spend.
 */

interface CurrencyTotal {
  readonly currency: string;
  readonly total: Minor;
  readonly count: number;
}

function totalsOf(
  rows: readonly { readonly entry: { readonly currency: string }; readonly remaining: Minor }[],
): CurrencyTotal[] {
  const byCurrency = new Map<string, { total: Minor; count: number }>();
  for (const row of rows) {
    const seen = byCurrency.get(row.entry.currency) ?? { total: 0 as Minor, count: 0 };
    byCurrency.set(row.entry.currency, {
      total: (seen.total + row.remaining) as Minor,
      count: seen.count + 1,
    });
  }
  return [...byCurrency.entries()]
    .map(([currency, value]) => ({ currency, total: value.total, count: value.count }))
    .sort((a, b) => b.total - a.total);
}

/** Arabic counts a small number with its own plural: «دين مفتوح», «دينان مفتوحان», «3 ديون مفتوحة». */
function openCountText(count: number, many: string, one: string, two: string, none: string): string {
  // Arabic with a zero takes no number: «0 ديون مفتوحة» is not a sentence. The word alone carries it.
  if (count === 0) return none;
  if (count === 1) return one;
  if (count === 2) return two;
  return String(count) + ' ' + many;
}

function SummaryCard({
  tone,
  label,
  glyph,
  actionLabel,
  rows,
  bookCurrency,
  none,
  held,
  heldLabel,
  many,
  one,
  two,
}: {
  readonly tone: 'teal' | 'rust';
  readonly label: string;
  readonly glyph: ReactNode;
  /** The word on the card's one action: the same shape on every card, so the page reads as one page. */
  readonly actionLabel: string;
  readonly rows: readonly CurrencyTotal[];
  readonly bookCurrency: string;
  /** What the foot says when nothing is open: a word, not a zero. */
  readonly none: string;
  /** The balances held for people on this side: shown under the figure, never added into it. */
  readonly held: readonly { readonly currency: string; readonly total: Minor }[];
  readonly heldLabel: string;
  readonly many: string;
  readonly one: string;
  readonly two: string;
}) {
  // A book with nothing open still has a figure: zero, in its own currency. Hiding the card would tell the merchant
  // the screen is broken rather than that the balance is settled.
  const first = rows[0] ?? { currency: bookCurrency, total: 0 as Minor, count: 0 };
  const rest = rows.slice(1);
  const invoices = rows.reduce((sum, row) => sum + row.count, 0);
  return (
    <section className={'qy-card qy-card--' + tone} data-testid={'home-card-' + tone}>
      <div className="qy-card__head">
        <h2 className="qy-card__title">{label}</h2>
        <Link to="/debts" className="qy-card__action" aria-label={label}>
          {glyph}
          <span>{actionLabel}</span>
        </Link>
      </div>
      <span className="qy-figure">
        <span className="qy-figure__value">{formatIn(first.currency, first.total)}</span>
        <small className="qy-figure__cur">{currencyLabel(first.currency)}</small>
      </span>
      <p className="qy-caption">{openCountText(invoices, many, one, two, none)}</p>
      {rest.length === 0 ? null : (
        <ul className="qy-lines">
          {rest.map((row) => (
            <li key={row.currency} className="qy-row">
              <span className="qy-caption">{currencyLabel(row.currency)}</span>
              <span className="qy-cell__value">{formatIn(row.currency, row.total)}</span>
            </li>
          ))}
        </ul>
      )}
      {held.length === 0 ? null : (
        <ul className="qy-lines" data-testid={'home-held-' + tone}>
          <li className="qy-caption">{heldLabel}</li>
          {held.map((row) => (
            <li key={row.currency} className="qy-row">
              <span className="qy-caption">{currencyLabel(row.currency)}</span>
              <span className="qy-cell__value">{formatIn(row.currency, row.total)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The cashbook's card (Screens.kt:1017-1044). A book that cannot be read is not a book with nothing in it: the
 * card says so in its title and on its face, and its body is one button into the cashbook instead of numbers.
 */
function CashCard({
  tx,
  bookCurrency,
  compact = false,
}: {
  readonly tx: (key: StringKey) => string;
  readonly bookCurrency: string;
  readonly compact?: boolean;
}) {
  const rows = useStored(cashbookStore);
  const unreadable = cashbookStore.readState() === 'unreadable';
  const today = todayIso();
  const totals = useMemo(() => {
    const seen: string[] = [];
    for (const row of rows) if (!seen.includes(row.currency)) seen.push(row.currency);
    // A book with no rows still has a balance: zero, in the book's own currency.
    const list = seen.length === 0 ? [bookCurrency] : seen;
    return list.filter((currency) => currency !== '').map((currency) => totalsFor(rows, currency, today));
  }, [rows, today, bookCurrency]);

  return (
    <section className={'qy-card' + (compact ? ' qy-card--compact' : '')} data-testid="home-cash">
      <div className="qy-card__head">
        <h2 className="qy-card__title">
          {unreadable ? tx('home.statsCashUnreadable') : tx('nav.cashbook')}
        </h2>
        {unreadable ? null : (
          <Link to="/cashbook" className="qy-card__action">
            {tx('home.openCash')}
          </Link>
        )}
      </div>
      {unreadable ? (
        <>
          <p className="qy-strip__body">{tx('home.statsCashUnreadable')}</p>
          <Link to="/cashbook" className="qy-btn qy-btn--primary qy-btn--block" data-testid="home-cash-open">
            {tx('home.openCash')}
          </Link>
        </>
      ) : (
        totals.map((total) => (
          <div className="qy-stack" key={total.currency} data-testid={'home-cash-' + total.currency}>
            <span className="qy-figure">
              <span className="qy-figure__value">{formatIn(total.currency, total.balanceMinor)}</span>
              <small className="qy-figure__cur">{currencyLabel(total.currency)}</small>
            </span>
            {compact ? (
              <span className="qy-caption">
                {tx('home.cashToday')} {formatIn(total.currency, total.todayNetMinor)}
              </span>
            ) : (
            /* Three equal cells, not one stacked sentence: today's net, what came in and what went out. */
            <div className="qy-cells">
              <div className="qy-cell">
                <span className="qy-cell__label">{tx('home.cashToday')}</span>
                <span className="qy-cell__value">{formatIn(total.currency, total.todayNetMinor)}</span>
              </div>
              <div className="qy-cell">
                <span className="qy-cell__label">{tx('home.cashIn')}</span>
                <span className="qy-cell__value">{formatIn(total.currency, total.todayInMinor)}</span>
              </div>
              <div className="qy-cell">
                <span className="qy-cell__label">{tx('home.cashOut')}</span>
                <span className="qy-cell__value">{formatIn(total.currency, total.todayOutMinor)}</span>
              </div>
            </div>
            )}
          </div>
        ))
      )}
    </section>
  );
}

/**
 * The net card: what the book owes and is owed, taken together, one currency at a time (Screens.kt:575-695). The
 * label says which way the figure stands, and nothing here adds two currencies to each other.
 */
function NetCard({
  tx,
  receivable,
  payable,
  bookCurrency,
  compact = false,
}: {
  readonly tx: (key: StringKey) => string;
  readonly compact?: boolean;
  readonly receivable: readonly CurrencyTotal[];
  readonly payable: readonly CurrencyTotal[];
  readonly bookCurrency: string;
}) {
  const rows = useMemo(() => {
    const currencies = [...new Set([...receivable, ...payable].map((row) => row.currency))];
    const list = currencies.length === 0 ? [bookCurrency].filter((code) => code !== '') : currencies;
    return list.map((currency) => {
      const owed = receivable.find((row) => row.currency === currency)?.total ?? (0 as Minor);
      const mine = payable.find((row) => row.currency === currency)?.total ?? (0 as Minor);
      return { currency, net: (owed - mine) as number };
    });
  }, [receivable, payable, bookCurrency]);

  return (
    <section className={'qy-card' + (compact ? ' qy-card--compact' : '')} data-testid="home-net">
      <div className="qy-card__head">
        <h2 className="qy-card__title">{tx('home.netTitle')}</h2>
      </div>
      <ul className="qy-lines">
        {rows.map((row) => (
          <li key={row.currency} className="qy-row" data-testid={'home-net-' + row.currency}>
            <span className="qy-caption">
              {row.net === 0 ? tx('home.netEven') : row.net > 0 ? tx('home.netMine') : tx('home.netOwed')}
            </span>
            <span className="qy-cell__value">
              {formatIn(row.currency, Math.abs(row.net) as Minor)}
              <small>{currencyLabel(row.currency)}</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The estimate card: what is still owed on each side, per currency, with no conversion (Screens.kt:1055-1060,
 * Strings.kt:103-106, 1371-1372). It repeats the two cards above on purpose; a converted total would be a guess.
 */
function EstimateCard({
  tx,
  receivable,
  payable,
  bookCurrency,
  compact = false,
}: {
  readonly tx: (key: StringKey) => string;
  readonly compact?: boolean;
  readonly receivable: readonly CurrencyTotal[];
  readonly payable: readonly CurrencyTotal[];
  readonly bookCurrency: string;
}) {
  const rows = useMemo(() => {
    const currencies = [...new Set([...receivable, ...payable].map((row) => row.currency))];
    const list = currencies.length === 0 ? [bookCurrency].filter((code) => code !== '') : currencies;
    return list.map((currency) => ({
      currency,
      owed: receivable.find((row) => row.currency === currency)?.total ?? (0 as Minor),
      mine: payable.find((row) => row.currency === currency)?.total ?? (0 as Minor),
    }));
  }, [receivable, payable, bookCurrency]);

  return (
    <section className={'qy-card' + (compact ? ' qy-card--compact' : '')} data-testid="home-estimate">
      <div className="qy-card__head">
        <h2 className="qy-card__title">{tx('home.estTitle')}</h2>
      </div>
      {(compact ? rows.slice(0, 1) : rows).map((row) => (
        <div className="qy-stack" key={row.currency}>
          {compact ? null : <span className="qy-caption">{currencyLabel(row.currency)}</span>}
          <div className="qy-cells">
            <div className="qy-cell">
              <span className="qy-cell__label">{tx('home.estOwed')}</span>
              <span className="qy-cell__value">
                {formatIn(row.currency, row.owed)}
                <small>{currencyLabel(row.currency)}</small>
              </span>
            </div>
            <div className="qy-cell">
              <span className="qy-cell__label">{tx('home.estMine')}</span>
              <span className="qy-cell__value">
                {formatIn(row.currency, row.mine)}
                <small>{currencyLabel(row.currency)}</small>
              </span>
            </div>
          </div>
        </div>
      ))}
      {compact ? null : <p className="qy-caption">{tx('home.estNote')}</p>}
    </section>
  );
}

/** The budgets' card: what each budget is for, in its own currency, and the way in (Screens.kt:565-573). */
function BudgetsCard({
  tx,
  compact = false,
}: {
  readonly tx: (key: StringKey) => string;
  readonly compact?: boolean;
}) {
  const all = useStored(budgetsStore);
  // In a grid cell there is room for the first budget or two, not for the whole list.
  const budgets = compact ? all.slice(0, 2) : all;
  return (
    <section className="qy-card" data-testid="home-budgets">
      <div className="qy-card__head">
        <h2 className="qy-card__title">{tx('home.budgetsTitle')}</h2>
        <Link to="/budgets" className="qy-card__action">
          {tx('home.openBudgets')}
        </Link>
      </div>
      {budgets.length === 0 ? (
        <p className="qy-caption">{tx('home.budgetsNone')}</p>
      ) : (
        <ul className="qy-lines">
          {budgets.map((budget) => (
            <li key={budget.id} className="qy-row">
              <span className="qy-caption">{budget.name}</span>
              <span className="qy-cell__value">
                {formatIn(
                  budget.currency,
                  budget.lines.reduce((sum, line) => sum + line.budgetedMinor, 0) as Minor,
                )}
                <small>{currencyLabel(budget.currency)}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The backup's card: when the last copy was made, and the way to make one (Screens.kt:1104-1131). */
function BackupCard({ tx }: { readonly tx: (key: StringKey) => string }) {
  const state = useStored(backupStateStore);
  const last = state.lastBackupAt;
  // A utility row, not a card: its content is one line, and a card holding one line is a card holding empty space.
  return (
    <section className="qy-utility" data-testid="home-backup">
      <span className="qy-utility__title">{tx('home.backupTitle')}</span>
      <span className="qy-caption" data-testid="home-backup-state">
        {last === null
          ? tx('home.backupNever')
          : tx('home.backupLast') + ' ' + new Date(last).toLocaleDateString('ar-EG')}
      </span>
      <Link to="/settings/backup" className="qy-card__action">
        {tx('home.backupAction')}
      </Link>
    </section>
  );
}

export default function HomeScreen() {
  const mode = useMode();
  const tx = (key: StringKey): string => t(key, mode);
  const parties = useStored(partiesStore);
  const entries = useStored(entriesStore);
  const allocations = useStored(allocationsStore);
  const today = todayIso();

  const damaged =
    partiesStore.readState() === 'unreadable' ||
    entriesStore.readState() === 'unreadable' ||
    allocationsStore.readState() === 'unreadable';

  const open = useMemo(() => openDebts(entries, allocations, today), [entries, allocations, today]);
  const receivable = useMemo(() => totalsOf(open.filter((row) => row.entry.side === 'RECEIVABLE')), [open]);
  const payable = useMemo(() => totalsOf(open.filter((row) => row.entry.side === 'PAYABLE')), [open]);
  const overdue = useMemo(() => open.filter((row) => row.overdue), [open]);
  // The held line is a separate figure: a deposit is already a payment inside the total above it.
  const held = useMemo(() => walletTotals(walletBalances(entries, allocations)), [entries, allocations]);
  const heldOwed = held.filter((row) => row.side === 'RECEIVABLE');
  const heldMine = held.filter((row) => row.side === 'PAYABLE');

  const live = useMemo(() => liveAllocations(entries, allocations), [entries, allocations]);
  const recent = useMemo(
    () =>
      entries
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 6)
        .map((entry) => ({
          entry,
          party: parties.find((candidate) => candidate.id === entry.partyId) ?? null,
          allocated: live
            .filter((allocation) => allocation.debtEntryId === entry.id)
            .reduce<Minor>((sum, allocation) => (sum + allocation.amountMinor) as Minor, 0 as Minor),
        })),
    [entries, parties, live],
  );

  const [period, setPeriod] = useState<Period>('month');
  const book = useStored(businessStore);
  const cash = useStored(cashbookStore);
  // The shop's block is always one month (Screens.kt:822-831); only the personal one follows the chips.
  const statsPeriod: Period = mode === 'personal' ? period : 'month';
  const stats = useMemo(() => {
    const from = periodStart(statsPeriod, today);
    const byCurrency = new Map<string, StatsRow>();
    const row = (currency: string): StatsRow =>
      byCurrency.get(currency) ?? {
        currency,
        cashOut: 0 as Minor,
        cashIn: 0 as Minor,
        debtMine: 0 as Minor,
        debtOnMe: 0 as Minor,
        paidToMe: 0 as Minor,
        purchases: 0 as Minor,
      };
    for (const item of cash) {
      if (item.cancelled || item.dateIso < from || item.dateIso > today) continue;
      const seen = row(item.currency);
      byCurrency.set(item.currency, {
        ...seen,
        cashOut: (seen.cashOut + (item.kind === 'EXPENSE' ? item.amountMinor : 0)) as Minor,
        cashIn: (seen.cashIn + (item.kind === 'INCOME' ? item.amountMinor : 0)) as Minor,
      });
    }
    for (const entry of entries) {
      if (entry.entryDate < from || entry.entryDate > today) continue;
      // What the shop was paid this month, and what it bought from suppliers this month (Screens.kt:959-963).
      if (entry.type === 'PAYMENT' && entry.side === 'RECEIVABLE') {
        const seen = row(entry.currency);
        byCurrency.set(entry.currency, {
          ...seen,
          paidToMe: (seen.paidToMe + entry.amountMinor) as Minor,
        });
      }
      if (entry.type !== 'DEBT') continue;
      const seen = row(entry.currency);
      byCurrency.set(entry.currency, {
        ...seen,
        debtMine: (seen.debtMine + (entry.side === 'RECEIVABLE' ? entry.amountMinor : 0)) as Minor,
        debtOnMe: (seen.debtOnMe + (entry.side === 'PAYABLE' ? entry.amountMinor : 0)) as Minor,
        purchases: (seen.purchases + (entry.side === 'PAYABLE' ? entry.amountMinor : 0)) as Minor,
      });
    }
    const found = [...byCurrency.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1));
    // The book's own currency stays on screen at zero: a period with no movement is a real zero, and hiding it
    // would leave the merchant without the figure they came to read.
    if (found.length === 0 && book.defaultCurrency !== '') return [row(book.defaultCurrency)];
    return found;
  }, [cash, entries, statsPeriod, today, book.defaultCurrency]);

  // The week card counts the people still on each side of the book, in the words that side uses.
  const debtors = useMemo(
    () => new Set(open.filter((row) => row.entry.side === 'RECEIVABLE').map((row) => row.entry.partyId)).size,
    [open],
  );
  const creditors = useMemo(
    () => new Set(open.filter((row) => row.entry.side === 'PAYABLE').map((row) => row.entry.partyId)).size,
    [open],
  );
  const currencies = useMemo(
    () => [...new Set(entries.map((entry) => entry.currency))].sort(),
    [entries],
  );
  // The chart draws one currency, and the book's own display currency is the one it belongs to. A book that has
  // not chosen one yet draws the currency its ledger uses most, so the chart is the book's movement and not the
  // currency that happens to sort first.
  const weekCurrency = useMemo(() => {
    if (book.defaultCurrency !== '') return book.defaultCurrency;
    const counts = new Map<string, number>();
    for (const entry of entries) counts.set(entry.currency, (counts.get(entry.currency) ?? 0) + 1);
    let best = '';
    let top = 0;
    for (const [currency, count] of counts) {
      if (count > top) {
        best = currency;
        top = count;
      }
    }
    return best;
  }, [book.defaultCurrency, entries]);

  // The aging card is built from the money owed to this book, aged from the day each debt was entered.
  const aging = useMemo<readonly AgedDebt[]>(
    () =>
      open
        .filter((row) => row.entry.side === 'RECEIVABLE')
        .map((row) => ({
          partyName: parties.find((party) => party.id === row.entry.partyId)?.name ?? '',
          currency: row.entry.currency,
          remaining: row.remaining,
          entryDate: row.entry.entryDate,
          dueDate: row.entry.dueDate,
        })),
    [open, parties],
  );

  const nothingYet = entries.length === 0;

  return (
    <div className="qy-stack qy-cards qy-home" data-testid="home-screen">
      {damaged ? (
        <p className="qy-strip" role="alert" data-testid="home-damaged">
          <span className="qy-strip__body">{tx('home.damaged')}</span>
        </p>
      ) : null}

      {overdue.length > 0 ? (
        <Link to="/debts" className="qy-strip" data-testid="home-overdue">
          <HandCoins aria-hidden="true" />
          <span className="qy-strip__body">
            <span className="qy-strip__title">{tx('home.collectToday')}</span>
            <span>
              {String(overdue.length) +
                ' ' +
                (overdue.length === 1 ? tx('home.overdueOne') : tx('home.overdueMany'))}
            </span>
          </span>
        </Link>
      ) : null}

      {nothingYet ? (
        <section className="qy-surface" data-testid="home-empty">
          <div className="qy-hollow">
            <span className="qy-hollow__icon" aria-hidden="true">
              <Users size={22} />
            </span>
            <p className="qy-hollow__title">{tx('home.emptyTitle')}</p>
            <p className="qy-hollow__body">{tx('home.emptyBody')}</p>
          </div>
          <div className="qy-actions" style={{ justifyContent: 'center', marginTop: 'var(--qy-s-3)' }}>
            <Link to="/debts" className="qy-btn qy-btn--primary">
              {tx('home.addPerson')}
            </Link>
          </div>
        </section>
      ) : null}

      {/* The two figures a merchant opens the app for: side by side at the top, the same weight, the colour telling
          them apart. */}
      <section className="qy-hero" data-testid="home-hero">
        <SummaryCard
          tone="teal"
          label={tx('home.owedToMe')}
          glyph={<ArrowDownLeft />}
          actionLabel={tx('home.cardDebts')}
          rows={receivable}
          bookCurrency={book.defaultCurrency}
          none={tx('home.noneOpen')}
          held={heldOwed}
          heldLabel={mode === 'personal' ? tx('home.heldPeople') : tx('home.heldCustomers')}
          many={tx('home.openMany')}
          one={tx('home.openOne')}
          two={tx('home.openTwo')}
        />
        <SummaryCard
          tone="rust"
          label={tx('home.iOwe')}
          glyph={<ArrowUpRight />}
          actionLabel={tx('home.cardDebts')}
          rows={payable}
          bookCurrency={book.defaultCurrency}
          none={tx('home.noneOpenPayable')}
          held={heldMine}
          heldLabel={mode === 'personal' ? tx('home.heldPeople') : tx('home.heldSuppliers')}
          many={tx('home.openManyPayable')}
          one={tx('home.openOnePayable')}
          two={tx('home.openTwoPayable')}
        />
      </section>

      <div className="qy-split">
        <Link to="/debts" className="qy-btn qy-btn--primary qy-btn--cta" data-testid="home-new-debt">
          {tx('home.newDebt')}
        </Link>
        <Link to="/debts" className="qy-btn qy-btn--teal qy-btn--cta" data-testid="home-new-payment">
          {tx('home.recordPayment')}
        </Link>
      </div>

      {/* The small cards, two to a row: each one a title and the figure it stands for, no paragraph under it. */}
      <section className="qy-grid" data-testid="home-grid">
        <NetCard compact tx={tx} receivable={receivable} payable={payable} bookCurrency={book.defaultCurrency} />
        <BudgetsCard compact tx={tx} />
        <CashCard compact tx={tx} bookCurrency={book.defaultCurrency} />
        <EstimateCard
          compact
          tx={tx}
          receivable={receivable}
          payable={payable}
          bookCurrency={book.defaultCurrency}
        />
      </section>

      <StatisticsCard
        variant={mode === 'personal' ? 'personal' : 'business'}
        period={period}
        onPeriod={setPeriod}
        rows={stats}
        emptyCurrency={book.defaultCurrency}
        tx={tx}
        cashUnreadable={cashbookStore.readState() === 'unreadable'}
      />

      <AgingCard
        debts={aging}
        today={today}
        tx={tx}
        partyColumn={mode === 'personal' ? tx('home.agingColPeople') : tx('home.agingColCustomers')}
      />

      <WeekCard
        mode={mode}
        entries={entries}
        currency={weekCurrency}
        showCurrency={currencies.length > 1}
        debtors={debtors}
        creditors={creditors}
        today={today}
        tx={tx}
      />

      <BackupCard tx={tx} />

      <section className="qy-card" data-testid="home-recent">
        <div className="qy-card__head">
          <h2 className="qy-card__title">{tx('home.recent')}</h2>
          <Link to="/debts" className="qy-card__action">
            {tx('home.recentAll')}
          </Link>
        </div>
        {recent.length === 0 ? (
          <p className="qy-hollow__body">{tx('home.noRows')}</p>
        ) : (
          <ul className="qy-tx-list">
            {recent.map(({ entry, party, allocated }) => {
              const direction = entry.side === 'RECEIVABLE' ? 'in' : 'out';
              const sign = entry.type === 'DEBT' ? '+' : '−';
              const kind =
                entry.type === 'DEBT'
                  ? S.typeDebt
                  : entry.type === 'PAYMENT'
                    ? S.typePayment
                    : S.typeReversal;
              const meta = [kind, formatDay(entry.entryDate)].filter((part) => part !== '');
              return (
                <li key={entry.id}>
                  <div className={'qy-tx qy-tx--' + direction} data-testid="home-tx">
                    <span className="qy-tx__icon" aria-hidden="true">
                      {entry.type === 'PAYMENT' ? (
                        <Wallet />
                      ) : entry.side === 'RECEIVABLE' ? (
                        <ArrowDownLeft />
                      ) : (
                        <ArrowUpRight />
                      )}
                    </span>
                    <span className="qy-tx__body">
                      <span className="qy-tx__title">{party?.name ?? S.title}</span>
                      <span className="qy-tx__meta">
                        {meta.map((part) => (
                          <span key={part}>{part}</span>
                        ))}
                        <span className="qy-tx__ref">{entry.reference}</span>
                      </span>
                    </span>
                    <span className="qy-tx__amount">
                      <bdi className="qy-cash__amount-text" dir="ltr">
                        {sign + formatIn(entry.currency, entry.amountMinor)}
                      </bdi>
                    </span>
                  </div>
                  {allocated > 0 ? (
                    <p className="qy-caption" style={{ marginBlockEnd: 6 }}>
                      {S.allocatedTo + ': ' + formatIn(entry.currency, allocated)}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
