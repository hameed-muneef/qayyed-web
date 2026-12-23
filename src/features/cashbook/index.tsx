import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Download } from 'lucide-react';
import { CURRENCIES } from '../../domain/currencies';
import type { CashKind } from '../../domain/types';
import { formatIn } from '../../domain/money';
import type { Minor } from '../../domain/money';
import { currencyLabel } from '../debts/format';
import { todayIso } from '../../lib/dates';
import './cashbook.css';
import { feedOf, currenciesOf, totalsFor, type DraftInput } from './selectors';
import { categoriesFor } from './categories';
import { useMode } from '../../i18n/mode';
import { openingCurrency } from './currency';
import { cashStrings as S } from './strings';
import { useCashbook } from './useCashbook';
import { categoriesStore } from './store';
import { reportLines, toReportCsv, toReportTxt } from './report';
import { toPdf, toXlsx } from './reportFiles';
import { saveBytes } from '../backup/download';

const REASONS: Record<'amount' | 'category' | 'date' | 'future' | 'opening' | 'openingTaken', string> = {
  amount: S.amountRefused,
  category: S.categoryRefused,
  date: S.dateRefused,
  future: S.futureDateRefused,
  opening: S.openingRefused,
  openingTaken: S.openingTaken,
};

interface FormState {
  readonly kind: CashKind;
  readonly amountText: string;
  readonly currency: string;
  readonly category: string;
  readonly party: string;
  readonly note: string;
  readonly dateIso: string;
}

/**
 * The form before a currency is chosen. The currency is not here: it comes from openingCurrency(), which reads
 * the book's currency from settings, then the currency this device used last, then the first in the app's list.
 */
const EMPTY_FORM: Omit<FormState, 'currency'> = {
  kind: 'INCOME',
  amountText: '',
  category: '',
  party: '',
  note: '',
  dateIso: todayIso(),
};

/**
 * الصندوق: the balance and today's figure, the form that writes a row, and the rows themselves.
 *
 * Every number on this screen comes from totalsFor() over the stored rows, so a row that is added or cancelled
 * moves the figures in the same render. A cancelled row stays visible and stops counting; nothing here deletes a
 * row or edits one. A correction is a cancel and a new row, which is what the contract asks for.
 */
export default function CashbookScreen() {
  const { rows, today, readState, undoableId, add, cancel, undoCancel, dismissUndo } = useCashbook();
  const [form, setForm] = useState<FormState>(() => ({ ...EMPTY_FORM, currency: openingCurrency() }));
  const [period, setPeriod] = useState<'today' | 'week' | 'month' | 'all'>('all');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // With no rows the balance card still belongs on the screen: it is the figure the merchant came to read,
  // and an empty book has a balance of zero in the currency he is about to write in, not no balance at all.
  const currencies = useMemo(() => {
    const seen = currenciesOf(rows);
    return seen.length === 0 ? [form.currency] : seen;
  }, [rows, form.currency]);
  const totals = useMemo(
    () => currencies.map((currency) => totalsFor(rows, currency, today)),
    [currencies, rows, today],
  );
  const feed = useMemo(() => {
    const all = feedOf(rows);
    if (period === 'all') return all;
    const from = new Date(today + 'T00:00:00');
    if (period === 'week') from.setDate(from.getDate() - 6);
    if (period === 'month') from.setDate(1);
    const start =
      String(from.getFullYear()) +
      '-' +
      String(from.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(from.getDate()).padStart(2, '0');
    return all.filter((line) => line.item.dateIso >= start && line.item.dateIso <= today);
  }, [rows, period, today]);
  // The templates are the categories this book already used, newest first: one tap fills the form with one.
  const templates = useMemo(() => {
    const seen: { kind: CashKind; category: string }[] = [];
    for (const line of feedOf(rows)) {
      const category = line.item.category;
      if (category === '' || seen.some((row) => row.category === category && row.kind === line.item.kind)) continue;
      seen.push({ kind: line.item.kind, category });
      if (seen.length === 4) break;
    }
    return seen;
  }, [rows]);
  // The category field offers the book's own list for this side, which starts as the list the app ships with.
  const personal = useMode() === 'personal';
  const saved = categoriesStore.get();
  const categories = useMemo(
    () => categoriesFor(form.kind === 'INCOME' ? saved.income : saved.expense, personal, form.kind),
    [form.kind, personal, saved.income, saved.expense],
  );

  // The report leaves the app as a file: the merchant hands it to an accountant or sends it on.
  const stamp = today.split('-').join('');
  const exportAs = (format: 'csv' | 'txt' | 'xlsx' | 'pdf') => {
    const lines = reportLines(rows, personal);
    if (format === 'csv')
      saveBytes(
        new TextEncoder().encode(toReportCsv(lines)),
        `qayyed-cashbook-${stamp}.csv`,
        'text/csv;charset=utf-8',
      );
    else if (format === 'txt')
      saveBytes(
        new TextEncoder().encode(toReportTxt(lines)),
        `qayyed-cashbook-${stamp}.txt`,
        'text/plain;charset=utf-8',
      );
    else if (format === 'xlsx')
      saveBytes(
        toXlsx(lines),
        `qayyed-cashbook-${stamp}.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
    else
      void toPdf(lines, S.heading).then((bytes) =>
        saveBytes(bytes, `qayyed-cashbook-${stamp}.pdf`, 'application/pdf'),
      );
  };

  const share = async (): Promise<void> => {
    const text = toReportTxt(reportLines(rows, personal));
    const nav = navigator as Navigator & { share?: (data: { text: string; title: string }) => Promise<void> };
    if (typeof nav.share === 'function') {
      try {
        await nav.share({ title: S.exportTitle, text });
        return;
      } catch {
        // A cancelled share is not an error: the sheet simply closes.
        return;
      }
    }
    saveBytes(new TextEncoder().encode(text), `qayyed-cashbook-${stamp}.txt`, 'text/plain;charset=utf-8');
  };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const draft = (): DraftInput => ({ ...form });

  const submit = () => {
    // An unreadable book is not a book with nothing in it: writing here would replace bytes we could not read.
    if (readState === 'unreadable') {
      setError(S.unreadable);
      return;
    }
    const result = add(draft(), rows);
    if (!result.ok) {
      setError(REASONS[result.reason]);
      return;
    }
    setError(null);
    setForm({ ...EMPTY_FORM, currency: form.currency, kind: form.kind, dateIso: today });
  };

  return (
    <section className="qy-cash" dir="rtl">
      <p className="qy-muted">{S.intro}</p>

      {readState === 'unreadable' ? (
        <p className="qy-cash__error" role="alert" data-testid="cashbook-unreadable">
          {S.unreadable}
        </p>
      ) : null}

      {readState === 'unreadable' ? null : (
        <button
          type="button"
          className="qy-btn qy-btn--primary"
          data-testid="cashbook-export-open"
          onClick={() => setExporting(true)}
        >
          <Download size={18} aria-hidden="true" />
          {S.exportOpen}
        </button>
      )}

      {readState === 'unreadable' ? null : totals.length === 0 ? (
        <p className="qy-muted" data-testid="cashbook-no-currency">
          {S.noCurrency}
        </p>
      ) : (
        <div className="qy-cash__totals">
          {totals.map((total) => (
            <article
              className="qy-cash__card"
              key={total.currency}
              data-direction={total.balanceMinor < 0 ? 'out' : 'in'}
            >
              <h3 className="qy-cash__cardhead">
                {S.balance}
              </h3>
              <p className="qy-cash__figure">
                <bdi
                  className="qy-cash__amount-text"
                  dir="ltr"
                  data-testid={`cashbook-balance-${total.currency}`}
                >
                  {formatIn(total.currency, Math.abs(total.balanceMinor) as Minor)}
                </bdi>{' '}
                <span className="qy-cur">{currencyLabel(total.currency)}</span>
              </p>
              <p className="qy-cash__sub">
                {S.todayTotal}:{' '}
                <bdi
                  className="qy-cash__amount-text"
                  dir="ltr"
                  data-testid={`cashbook-today-${total.currency}`}
                >
                  {formatIn(total.currency, Math.abs(total.todayNetMinor) as Minor)}
                </bdi>
              </p>
              <p className="qy-cash__sub">
                {S.todayIn}: {formatIn(total.currency, Math.abs(total.todayInMinor) as Minor)} · {S.todayOut}:{' '}
                {formatIn(total.currency, Math.abs(total.todayOutMinor) as Minor)}
              </p>
            </article>
          ))}
        </div>
      )}

      {exporting ? (
        <div className="qy-sheet" role="dialog" aria-modal="true" aria-label={S.exportTitle} data-testid="cashbook-export-sheet">
          <div className="qy-sheet__panel">
            <div className="qy-sheet__head">
              <h2 className="qy-card__title">{S.exportTitle}</h2>
              <button type="button" className="qy-btn qy-btn--ghost" onClick={() => setExporting(false)}>
                {S.exportClose}
              </button>
            </div>

            <table className="qy-export__preview" data-testid="cashbook-export-preview">
              <thead>
                <tr>
                  <th scope="col">{S.currency}</th>
                  <th scope="col">{S.colIn}</th>
                  <th scope="col">{S.colOut}</th>
                  <th scope="col">{S.colNet}</th>
                </tr>
              </thead>
              <tbody>
                {totals.map((total) => (
                  <tr key={total.currency}>
                    <td>{currencyLabel(total.currency)}</td>
                    <td>
                      <bdi className="qy-figure" dir="ltr">
                        <span className="qy-amount">{formatIn(total.currency, Math.abs(total.todayInMinor) as Minor)}</span>
                      </bdi>
                    </td>
                    <td>
                      <bdi className="qy-figure" dir="ltr">
                        <span className="qy-amount">{formatIn(total.currency, Math.abs(total.todayOutMinor) as Minor)}</span>
                      </bdi>
                    </td>
                    <td>
                      <bdi className="qy-figure" dir="ltr">
                        <span className="qy-amount">{formatIn(total.currency, Math.abs(total.todayNetMinor) as Minor)}</span>
                      </bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="qy-export__formats">
              <button type="button" className="qy-btn qy-btn--tonal" data-testid="cashbook-export-pdf" onClick={() => exportAs('pdf')}>
                PDF
              </button>
              <button type="button" className="qy-btn qy-btn--tonal" data-testid="cashbook-export-xlsx" onClick={() => exportAs('xlsx')}>
                Excel
              </button>
              <button type="button" className="qy-btn qy-btn--tonal" data-testid="cashbook-export-csv" onClick={() => exportAs('csv')}>
                CSV
              </button>
              <button type="button" className="qy-btn qy-btn--tonal" data-testid="cashbook-export-txt" onClick={() => exportAs('txt')}>
                {S.exportTxt}
              </button>
            </div>

            <button type="button" className="qy-btn qy-btn--primary" data-testid="cashbook-export-share" onClick={() => void share()}>
              {S.exportShare}
            </button>
          </div>
        </div>
      ) : null}

      <div className="qy-cash__period" role="group" aria-label={S.filterLabel} data-testid="cashbook-period">
        {(
          [
            { id: 'today', label: S.filterToday },
            { id: 'week', label: S.filterWeek },
            { id: 'month', label: S.filterMonth },
            { id: 'all', label: S.filterAll },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            className="qy-seg__item"
            aria-pressed={period === item.id}
            data-testid={'cashbook-period-' + item.id}
            onClick={() => setPeriod(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {templates.length === 0 ? null : (
        <div className="qy-cash__templates" data-testid="cashbook-templates">
          <span className="qy-caption">{S.templates}</span>
          <div className="qy-cash__chips">
            {templates.map((template) => (
              <button
                key={template.kind + template.category}
                type="button"
                className="qy-chip qy-chip--button"
                data-testid="cashbook-template"
                onClick={() => {
                  setForm((current) => ({ ...current, kind: template.kind, category: template.category }));
                }}
              >
                {template.category}
              </button>
            ))}
          </div>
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
          <div className="qy-seg" role="group" aria-label={S.heading}>
            <button
              type="button"
              className="qy-seg__item"
              aria-pressed={form.kind === 'INCOME'}
              data-testid="cashbook-kind-income"
              onClick={() => set('kind', 'INCOME')}
            >
              {S.income}
            </button>
            <button
              type="button"
              className="qy-seg__item"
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
          <span>{S.currency}</span>
          <select
            className="qy-select qy-select--currency"
            data-testid="cashbook-currency"
            value={form.currency}
            onChange={(event) => set('currency', event.target.value)}
          >
            {CURRENCIES.map((currency) => (
              <option key={currency.code} value={currency.code}>
                {currencyLabel(currency.code)} — {currency.nameAr}
              </option>
            ))}
          </select>
          <span className="qy-cash__hint" data-testid="cashbook-currency-name">
            {CURRENCIES.find((currency) => currency.code === form.currency)?.nameAr ?? form.currency}
          </span>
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
            {categories.map((category) => (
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
          <button
            type="submit"
            className="qy-btn qy-btn--primary qy-btn--block qy-btn--cta"
            data-testid="cashbook-save"
            aria-disabled={readState === 'unreadable'}
          >
            {S.save}
          </button>
        </div>

        {error === null ? null : (
          <p className="qy-cash__error" role="alert" data-testid="cashbook-error">
            {error}
          </p>
        )}
      </form>

      <div className="qy-card-head">
        <h2 className="qy-card-head__title">{S.listTitle}</h2>
      </div>
      {readState === 'unreadable' ? null : feed.length === 0 ? (
        <p className="qy-muted" data-testid="cashbook-empty">
          {S.empty}
        </p>
      ) : (
        <div className="qy-cash__rows">
          {feed.map((line) => (
            <article
              className={'qy-tx qy-cash__row ' + (line.item.kind === 'INCOME' ? 'qy-tx--in' : 'qy-tx--out')}
              key={line.item.id}
              data-testid={`cashbook-row-${line.item.id}`}
              data-cancelled={line.item.cancelled}
            >
              <span className="qy-tx__icon" aria-hidden="true">
                {line.item.kind === 'INCOME' ? <ArrowDownLeft /> : <ArrowUpRight />}
              </span>
              <span className="qy-tx__body">
                <span className="qy-tx__title">{line.item.category}</span>
                <span className="qy-tx__meta">
                  {[
                    line.item.dateIso,
                    line.item.kind === 'INCOME' ? S.income : S.expense,
                    line.item.partyName,
                    line.item.note,
                  ]
                    .filter((part) => part !== null && part !== '')
                    .join(' · ')}
                </span>
                {line.item.source === undefined || line.item.source === 'MANUAL' ? null : (
                  <span className="qy-chip" data-testid="cashbook-row-debt">
                    {S.fromDebt}
                    {line.item.partyName === null || line.item.partyName === ''
                      ? ''
                      : ' · ' + line.item.partyName}
                  </span>
                )}
                {line.item.cancelled ? (
                  <span className="qy-chip qy-chip--warn">{S.cancelledRow}</span>
                ) : (
                  <button
                    type="button"
                    className="qy-btn qy-btn--ghost qy-btn--sm qy-cash__rowact"
                    data-testid={`cashbook-cancel-${line.item.id}`}
                    onClick={() => cancel(line.item.id)}
                  >
                    {S.cancelRow}
                  </button>
                )}
              </span>
              <span className="qy-tx__amount" data-kind={line.item.kind}>
                <bdi className="qy-figure" dir="ltr">
                  <bdi
                    className="qy-cash__amount-text"
                    dir="ltr"
                    data-testid={`cashbook-amount-${line.item.id}`}
                  >
                    {line.amountText}
                  </bdi>
                  <span className="qy-cur">{currencyLabel(line.item.currency)}</span>
                </bdi>
              </span>
            </article>
          ))}
        </div>
      )}

      {undoableId === null ? null : (
        <div className="qy-cash__undo" role="status" data-testid="cashbook-undo-offer">
          <span>{S.cancelledJustNow}</span>
          <button
            type="button"
            className="qy-btn qy-btn--tonal qy-btn--sm"
            data-testid="cashbook-undo"
            onClick={undoCancel}
          >
            {S.undoAction}
          </button>
          <button
            type="button"
            className="qy-btn qy-btn--ghost qy-btn--sm"
            data-testid="cashbook-undo-dismiss"
            onClick={dismissUndo}
          >
            {S.undoDismiss}
          </button>
        </div>
      )}
    </section>
  );
}
