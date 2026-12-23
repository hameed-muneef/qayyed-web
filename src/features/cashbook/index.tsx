import { useMemo, useState } from 'react';
import { CURRENCIES } from '../../domain/currencies';
import { formatIn } from '../../domain/money';
import type { CashKind } from '../../domain/types';
import { todayIso } from '../../lib/dates';
import './cashbook.css';
import { activeFilterCount, filterItems, NO_FILTER, type FeedFilter } from './filters';
import { categoriesOf, currenciesOf, feedOf, totalsFor, type DraftInput } from './selectors';
import { openingCurrency } from './currency';
import { csvFileName, downloadCsv, toCsv } from './export';
import { isReservedCategory } from './reserved';
import { FiltersBar } from './FiltersBar';
import { ClosingPanel } from './ClosingPanel';
import { cashStrings as S } from './strings';
import { CASH_METHODS, type CashMethod } from './store';
import { useCashbook } from './useCashbook';

const REASONS: Record<'amount' | 'method' | 'category' | 'reserved' | 'date' | 'future', string> = {
  amount: S.amountRefused,
  method: S.methodRefused,
  category: S.categoryRefused,
  reserved: S.reservedRefused,
  date: S.dateRefused,
  future: S.futureDateRefused,
};

interface FormState {
  readonly kind: CashKind;
  readonly amountText: string;
  readonly currency: string;
  readonly category: string;
  readonly method: CashMethod;
  readonly party: string;
  readonly note: string;
  readonly dateIso: string;
}

/** The method labels, in the order CASH_METHODS lists them, so the form and the store cannot drift apart. */
const METHOD_LABELS: Readonly<Record<CashMethod, string>> = {
  cash: S.methodCash,
  transfer: S.methodTransfer,
  card: S.methodCard,
  cheque: S.methodCheque,
  wallet: S.methodWallet,
};

/**
 * The form before a currency is chosen. The currency is not here: it comes from openingCurrency(), which reads
 * the book's currency from settings, then the currency this device used last, then the first in the app's list.
 */
const EMPTY_FORM: Omit<FormState, 'currency'> = {
  kind: 'INCOME',
  amountText: '',
  category: '',
  // Cash is the drawer's own money: a merchant who says nothing else is counting this row tonight.
  method: 'cash',
  party: '',
  note: '',
  dateIso: todayIso(),
};

/**
 * الصندوق: the day's figures, the form that writes a row, the filters, the rows, the closing and the export.
 *
 * Every number on this screen comes from the rows: the totals from `totalsFor()` over what the filter kept, the
 * closing from `figuresFor()` over the whole book. Nothing here deletes a row or edits one, and the ledger's own
 * rows carry no button at all: a correction there is a reversal in the debts screen, which is what makes them
 * appear as cancelled here.
 */
export default function CashbookScreen() {
  const {
    items,
    today,
    readState,
    undoableId,
    ledgerFailed,
    closings,
    add,
    cancel,
    undoCancel,
    dismissUndo,
    closeDay,
    reviseDay,
  } = useCashbook();
  const [form, setForm] = useState<FormState>(() => ({ ...EMPTY_FORM, currency: openingCurrency() }));
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FeedFilter>(NO_FILTER);
  const [exportNote, setExportNote] = useState<string | null>(null);

  const bookCurrency = useMemo(() => openingCurrency(), []);
  const filtered = useMemo(() => filterItems(items, filter, today), [items, filter, today]);
  const totals = useMemo(() => {
    const codes = currenciesOf(filtered.items);
    return codes.map((currency) => totalsFor(filtered.items, currency));
  }, [filtered.items]);
  const feed = useMemo(() => feedOf(filtered.items), [filtered.items]);
  const categories = useMemo(() => categoriesOf(items), [items]);
  // The datalist offers the merchant's own categories: the reserved names belong to the ledger's rows, and
  // offering one would only lead him into a refusal.
  const suggestions = useMemo(
    () => categories.filter((category) => !isReservedCategory(category)),
    [categories],
  );
  const bookCurrencies = useMemo(() => currenciesOf(items), [items]);
  // The closing opens in the book's own currency when the book holds it, else in the first one it does hold:
  // a merchant who worked all day in riyals must not find a closing panel set to a currency he never used.
  const closingCurrency = bookCurrencies.includes(bookCurrency)
    ? bookCurrency
    : (bookCurrencies[0] ?? bookCurrency);
  const activeCount = activeFilterCount(filter);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = () => {
    // An unreadable book is not a book with nothing in it: writing here would replace bytes we could not read.
    if (readState === 'unreadable') {
      setError(S.unreadable);
      return;
    }
    const result = add({ ...form } satisfies DraftInput);
    if (!result.ok) {
      setError(REASONS[result.reason]);
      return;
    }
    setError(null);
    setForm({ ...EMPTY_FORM, currency: form.currency, kind: form.kind, dateIso: today });
  };

  const exportCsv = () => {
    // A file of an unreadable book would be a file of nothing, which is a figure the app did not compute.
    if (readState === 'unreadable') {
      setExportNote(S.unreadable);
      return;
    }
    const done = downloadCsv(toCsv(filtered.items), csvFileName(today));
    setExportNote(done ? S.exportDone : S.exportFailed);
  };

  const problemNote =
    filtered.problems.length === 0
      ? null
      : filtered.problems.some((problem) => problem.code === 'range')
        ? S.filterRangeRefused
        : S.filterAmountRefused;

  return (
    <section className="qy-cash" dir="rtl">
      <h1 className="qy-cash__heading">{S.heading}</h1>
      <p className="qy-muted">{S.intro}</p>
      {readState === 'unreadable' ? (
        <p className="qy-cash__error" role="alert" data-testid="cashbook-unreadable">
          {S.unreadable}
        </p>
      ) : null}

      {/* A ledger that could not be read is not a ledger with no payments: its rows are missing from the feed and
          from every figure, so the totals and the closing are not shown at all. A balance that quietly left the
          ledger's money out would be a figure a merchant would act on, and a closing built on it would be worse. */}
      {ledgerFailed ? (
        <p className="qy-cash__error" role="alert" data-testid="cashbook-ledger-unreadable">
          {S.ledgerUnreadable}
        </p>
      ) : null}

      {readState === 'unreadable' || ledgerFailed ? null : (
        <h2 className="qy-cash__heading">{S.totalsTitle}</h2>
      )}
      {readState === 'unreadable' || ledgerFailed ? null : (
        <p className="qy-muted" data-testid="cashbook-totals-note">
          {activeCount === 0 ? S.totalsUnfiltered : S.totalsFollowFilters}
        </p>
      )}

      {readState === 'unreadable' || ledgerFailed ? null : problemNote !== null ? (
        <p className="qy-cash__error" role="alert" data-testid="cashbook-filter-error">
          {problemNote}
        </p>
      ) : totals.length === 0 ? (
        <p className="qy-muted" data-testid="cashbook-empty">
          {items.length === 0 ? S.noCurrency : S.noMatches}
        </p>
      ) : (
        <div className="qy-cash__totals">
          {totals.map((total) => (
            <article className="qy-cash__card" key={total.currency}>
              <h3>
                {S.balance} · {total.currency}
              </h3>
              <p className="qy-cash__figure">
                <bdi
                  className="qy-cash__amount-text"
                  dir="ltr"
                  data-testid={`cashbook-balance-${total.currency}`}
                >
                  {formatIn(total.currency, total.netMinor)}
                </bdi>
              </p>
              <p className="qy-cash__sub">
                {S.inLabel}:{' '}
                <bdi className="qy-cash__amount-text" dir="ltr" data-testid={`cashbook-in-${total.currency}`}>
                  {formatIn(total.currency, total.inMinor)}
                </bdi>
                {' · '}
                {S.outLabel}:{' '}
                <bdi
                  className="qy-cash__amount-text"
                  dir="ltr"
                  data-testid={`cashbook-out-${total.currency}`}
                >
                  {formatIn(total.currency, total.outMinor)}
                </bdi>
              </p>
              <p className="qy-cash__sub">
                {S.rowCount}:{' '}
                <bdi
                  className="qy-cash__amount-text"
                  dir="ltr"
                  data-testid={`cashbook-count-${total.currency}`}
                >
                  {String(total.count)}
                </bdi>
              </p>
            </article>
          ))}
        </div>
      )}

      <form
        className="qy-cash__form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        aria-label={S.heading}
      >
        <div className="qy-cash__field">
          <span>{S.formTitleIncome + ' / ' + S.formTitleExpense}</span>
          <div className="qy-cash__kind">
            <button
              type="button"
              aria-pressed={form.kind === 'INCOME'}
              data-testid="cashbook-kind-income"
              onClick={() => set('kind', 'INCOME')}
            >
              {S.income}
            </button>
            <button
              type="button"
              aria-pressed={form.kind === 'EXPENSE'}
              data-testid="cashbook-kind-expense"
              onClick={() => set('kind', 'EXPENSE')}
            >
              {S.expense}
            </button>
          </div>
        </div>

        <label className="qy-cash__field">
          {S.amount}
          <input
            data-testid="cashbook-amount"
            inputMode="decimal"
            value={form.amountText}
            onChange={(event) => set('amountText', event.target.value)}
          />
        </label>

        <label className="qy-cash__field">
          {S.currency}
          <select
            data-testid="cashbook-currency"
            value={form.currency}
            onChange={(event) => set('currency', event.target.value)}
          >
            {CURRENCIES.map((currency) => (
              <option key={currency.code} value={currency.code}>
                {currency.code} — {currency.nameAr}
              </option>
            ))}
          </select>
        </label>

        <label className="qy-cash__field">
          {S.method}
          <select
            data-testid="cashbook-method"
            value={form.method}
            onChange={(event) => set('method', event.target.value as CashMethod)}
          >
            {CASH_METHODS.map((method) => (
              <option key={method} value={method}>
                {METHOD_LABELS[method]}
              </option>
            ))}
          </select>
        </label>

        <label className="qy-cash__field">
          {S.category}
          <input
            data-testid="cashbook-category"
            list="cashbook-categories"
            value={form.category}
            onChange={(event) => set('category', event.target.value)}
          />
          <datalist id="cashbook-categories">
            {suggestions.map((category) => (
              <option key={category} value={category} />
            ))}
          </datalist>
        </label>

        <label className="qy-cash__field">
          {S.party}
          <input
            data-testid="cashbook-party"
            value={form.party}
            onChange={(event) => set('party', event.target.value)}
          />
        </label>

        <label className="qy-cash__field">
          {S.note}
          <input
            data-testid="cashbook-note"
            value={form.note}
            onChange={(event) => set('note', event.target.value)}
          />
        </label>

        <label className="qy-cash__field">
          {S.date}
          <input
            data-testid="cashbook-date"
            type="date"
            value={form.dateIso}
            max={today}
            onChange={(event) => set('dateIso', event.target.value)}
          />
        </label>

        <div className="qy-cash__actions">
          <button type="submit" data-testid="cashbook-save" aria-disabled={readState === 'unreadable'}>
            {S.save}
          </button>
        </div>

        {error === null ? null : (
          <p className="qy-cash__error" role="alert" data-testid="cashbook-error">
            {error}
          </p>
        )}
      </form>

      <FiltersBar
        filter={filter}
        onChange={setFilter}
        categories={categories}
        currencies={bookCurrencies}
        activeCount={activeCount}
      />

      <h2 className="qy-cash__heading">{S.listTitle}</h2>
      {readState === 'unreadable' ? null : problemNote !== null ? null : feed.length === 0 ? (
        <p className="qy-muted" data-testid="cashbook-no-rows">
          {items.length === 0 ? S.empty : S.noMatches}
        </p>
      ) : (
        <div className="qy-cash__rows">
          {feed.map((line) => (
            <article
              className="qy-cash__row"
              key={line.item.id}
              data-testid={`cashbook-row-${line.item.id}`}
              data-cancelled={line.item.cancelled}
              data-source={line.item.source}
            >
              <span>{line.item.dateIso}</span>
              <span className="qy-cash__tag">{line.item.kind === 'INCOME' ? S.income : S.expense}</span>
              <span>{line.item.category}</span>
              {line.item.partyName === null ? null : <span>{line.item.partyName}</span>}
              <span className="qy-cash__row-amount" data-kind={line.item.kind}>
                <bdi
                  className="qy-cash__amount-text"
                  dir="ltr"
                  data-testid={`cashbook-amount-${line.item.id}`}
                >
                  {line.signedText}
                </bdi>{' '}
                <span className="qy-cash__currency">{line.item.currency}</span>
              </span>
              {line.item.note === null ? null : <span className="qy-muted">{line.item.note}</span>}
              {line.item.cancelled ? (
                <span className="qy-cash__tag">{S.cancelledRow}</span>
              ) : line.item.source === 'MANUAL' ? (
                <span className="qy-cash__actions">
                  <button
                    type="button"
                    data-testid={`cashbook-cancel-${line.item.id}`}
                    onClick={() => cancel(line.item.id)}
                  >
                    {S.cancelRow}
                  </button>
                </span>
              ) : null}
              {/* The ledger's caption takes a line of its own, under the row's facts: the amount is the one
                  figure a merchant must read at a glance, so nothing is laid out beside it that could crowd it. */}
              {line.item.source === 'MANUAL' ? null : (
                <span className="qy-cash__row-source">
                  <span
                    className="qy-cash__tag qy-cash__tag--source"
                    data-testid={`cashbook-source-${line.item.id}`}
                  >
                    {S.fromLedger}
                    {line.item.reference === null ? '' : ' · ' + line.item.reference}
                  </span>
                </span>
              )}
            </article>
          ))}
        </div>
      )}

      <div className="qy-cash__export">
        <button
          type="button"
          data-testid="cashbook-export"
          aria-disabled={readState === 'unreadable'}
          onClick={exportCsv}
        >
          {S.exportCsv}
        </button>
        {exportNote === null ? null : (
          <p className="qy-cash__sub" role="status" data-testid="cashbook-export-note">
            {exportNote}
          </p>
        )}
      </div>

      {readState === 'unreadable' || ledgerFailed ? null : bookCurrencies.length === 0 ? (
        <p className="qy-muted" data-testid="cashbook-closing-no-currency">
          {S.closingNoCurrency}
        </p>
      ) : (
        <ClosingPanel
          today={today}
          defaultCurrency={closingCurrency}
          currencies={bookCurrencies}
          items={items}
          closings={closings}
          closeDay={closeDay}
          reviseDay={reviseDay}
        />
      )}

      {undoableId === null ? null : (
        <div className="qy-cash__undo" role="status" data-testid="cashbook-undo-offer">
          <span>{S.cancelledJustNow}</span>
          <button type="button" data-testid="cashbook-undo" onClick={undoCancel}>
            {S.undoAction}
          </button>
          <button type="button" data-testid="cashbook-undo-dismiss" onClick={dismissUndo}>
            {S.undoDismiss}
          </button>
        </div>
      )}
    </section>
  );
}
