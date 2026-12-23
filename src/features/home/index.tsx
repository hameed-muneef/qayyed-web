import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, HandCoins, Users, Wallet } from 'lucide-react';
import type { Minor } from '../../domain/money';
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
import { HomeBar } from './HomeBar';
import { QuickAdd } from './QuickAdd';
import { Kpi, Ring } from './Kpi';
import { MoneyProvider, moneyFormatter } from './money';
import { privacyStore } from '../../lib/privacy';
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

  const budgets = useStored(budgetsStore);
  const hidden = useStored(privacyStore);
  const money = useMemo(() => moneyFormatter(hidden), [hidden]);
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

  // The grid's six figures: the first currency of each side, the cashbook's balance today, the active budget's share
  // and the last seven days. One currency per card, never a sum across currencies.
  const netRow = useMemo(() => {
    const currency = receivable[0]?.currency ?? payable[0]?.currency ?? book.defaultCurrency;
    const owed = receivable.find((row) => row.currency === currency)?.total ?? (0 as Minor);
    const mine = payable.find((row) => row.currency === currency)?.total ?? (0 as Minor);
    return { currency, net: (owed - mine) as number };
  }, [receivable, payable, book.defaultCurrency]);
  const owedRow = receivable[0] ?? { currency: book.defaultCurrency, total: 0 as Minor, count: 0 };
  const oweRow = payable[0] ?? { currency: book.defaultCurrency, total: 0 as Minor, count: 0 };
  const cashRow = useMemo(() => {
    const currency = book.defaultCurrency !== '' ? book.defaultCurrency : (cash[0]?.currency ?? '');
    return { currency, balance: totalsFor(cash, currency, today).balanceMinor as number };
  }, [cash, book.defaultCurrency, today]);
  const budgetRow = useMemo(() => {
    const budget = budgets[0];
    if (budget === undefined) return { currency: book.defaultCurrency, left: 0, today: 0, percent: 0 };
    const total = budget.lines.reduce((sum, line) => sum + line.budgetedMinor, 0) as number;
    const spent = cash
      .filter((row) => !row.cancelled && row.kind === 'EXPENSE' && row.currency === budget.currency)
      .filter((row) => row.dateIso >= budget.period.start && row.dateIso <= budget.period.end)
      .reduce((sum, row) => sum + row.amountMinor, 0) as number;
    const left = Math.max(0, total - spent);
    const daysLeft = Math.max(1, Math.round((Date.parse(budget.period.end) - Date.parse(today)) / 86_400_000) + 1);
    return {
      currency: budget.currency,
      left,
      // Whole units per day: a share of a share is not a figure a merchant can spend.
      today: Math.round(left / daysLeft / 100) * 100,
      percent: total === 0 ? 0 : (spent / total) * 100,
    };
  }, [budgets, cash, book.defaultCurrency, today]);
  const weekRow = useMemo(() => {
    const currency = weekCurrency;
    const from = new Date(today + 'T00:00:00');
    from.setDate(from.getDate() - 6);
    const start = from.getFullYear() + '-' + String(from.getMonth() + 1).padStart(2, '0') + '-' + String(from.getDate()).padStart(2, '0');
    const inWeek = cash.filter((row) => !row.cancelled && row.currency === currency && row.dateIso >= start && row.dateIso <= today);
    const income = inWeek.filter((row) => row.kind === 'INCOME').reduce((sum, row) => sum + row.amountMinor, 0);
    const expense = inWeek.filter((row) => row.kind === 'EXPENSE').reduce((sum, row) => sum + row.amountMinor, 0);
    const byCategory = new Map<string, number>();
    for (const row of inWeek) {
      if (row.kind !== 'EXPENSE') continue;
      byCategory.set(row.category, (byCategory.get(row.category) ?? 0) + row.amountMinor);
    }
    let topCategory = '';
    let top = 0;
    for (const [name, amount] of byCategory) if (amount > top) { topCategory = name; top = amount; }
    return { currency, net: (income - expense) as number, topCategory };
  }, [cash, today, weekCurrency]);

  const nothingYet = entries.length === 0;

  return (
    <MoneyProvider value={money}>
    <div className="qy-stack qy-home" data-testid="home-screen">
      <HomeBar tx={tx} />
      <QuickAdd tx={tx} />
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

      {/* The grid a merchant reads first: the net, the two sides of the debt, the cash, the budget and the last week.
          Each card is the way into the screen that explains it. */}
      <section className="qy-kpi-grid" data-testid="home-kpi">
        <Kpi
          testId="kpi-net"
          label={tx('home.kpiNet')}
          value={money(netRow.currency, Math.abs(netRow.net))}
          unit={currencyLabel(netRow.currency)}
          tone={netRow.net > 0 ? 'teal' : netRow.net < 0 ? 'rust' : 'plain'}
          wide
          note={
            netRow.net === 0 ? tx('home.netEven') : netRow.net > 0 ? tx('home.netMine') : tx('home.netOwed')
          }
          to="/debts"
        />
        <Kpi
          testId="kpi-owed"
          label={tx('home.kpiOwed')}
          value={money(owedRow.currency, owedRow.total)}
          unit={currencyLabel(owedRow.currency)}
          tone="teal"
          note={
            openCountText(owedRow.count, tx('home.openMany'), tx('home.openOne'), tx('home.openTwo'), tx('home.noneOpen')) +
            (heldOwed.length === 0
              ? ''
              : ' · ' + tx('home.heldLine') + ' ' + money(heldOwed[0]?.currency ?? '', heldOwed[0]?.total ?? 0))
          }
          to="/debts"
        />
        <Kpi
          testId="kpi-owe"
          label={tx('home.kpiOwe')}
          value={money(oweRow.currency, oweRow.total)}
          unit={currencyLabel(oweRow.currency)}
          tone="rust"
          note={
            openCountText(oweRow.count, tx('home.openManyPayable'), tx('home.openOnePayable'), tx('home.openTwoPayable'), tx('home.noneOpenPayable')) +
            (heldMine.length === 0
              ? ''
              : ' · ' + tx('home.heldLine') + ' ' + money(heldMine[0]?.currency ?? '', heldMine[0]?.total ?? 0))
          }
          to="/debts"
        />
        <Kpi
          testId="kpi-cash"
          label={tx('home.kpiCash')}
          value={money(cashRow.currency, cashRow.balance)}
          unit={currencyLabel(cashRow.currency)}
          note={
            cashRow.balance === 0 ? tx('home.cashBalanced') : cashRow.balance > 0 ? tx('home.cashSurplus') : tx('home.cashShort')
          }
          to="/cashbook"
        />
        <Kpi
          testId="kpi-budget"
          label={tx('home.kpiBudget')}
          value={money(budgetRow.currency, budgetRow.left)}
          note={
            tx('home.budgetLeftToday') +
            ' ' +
            money(budgetRow.currency, budgetRow.today) +
            ' ' +
            currencyLabel(budgetRow.currency)
          }
          ring={<Ring percent={budgetRow.percent} label={tx('home.kpiBudget')} />}
          to="/budgets"
        />
        <Kpi
          testId="kpi-week"
          label={tx('home.kpiStats')}
          value={money(weekRow.currency, Math.abs(weekRow.net))}
          unit={currencyLabel(weekRow.currency)}
          tone={weekRow.net > 0 ? 'teal' : weekRow.net < 0 ? 'rust' : 'plain'}
          wide
          note={
            (weekRow.net === 0 ? tx('home.cashBalanced') : weekRow.net > 0 ? tx('home.cashSurplus') : tx('home.cashShort')) +
            ' · ' +
            tx('home.kpiWeekNote') +
            ' · ' +
            tx('home.kpiTopCategory') +
            ' ' +
            (weekRow.topCategory === '' ? tx('home.kpiNoCategory') : weekRow.topCategory)
          }
          to="/cashbook"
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
                        {money(entry.currency, entry.amountMinor)}
                        <small>{currencyLabel(entry.currency)}</small>
                      </bdi>
                    </span>
                  </div>
                  {allocated > 0 ? (
                    <p className="qy-caption" style={{ marginBlockEnd: 6 }}>
                      {S.allocatedTo + ': ' + money(entry.currency, allocated)}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
    </MoneyProvider>
  );
}
