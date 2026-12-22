import { useMemo, useState } from 'react';
import { CURRENCIES } from '../../domain/currencies';
import type { CashKind } from '../../domain/types';
import { formatIn } from '../../domain/money';
import { todayIso } from '../../lib/dates';
import './cashbook.css';
import { feedOf, currenciesOf, totalsFor, type DraftInput } from './selectors';
import { cashStrings as S } from './strings';
import { useCashbook } from './useCashbook';

const REASONS: Record<'amount' | 'category' | 'date' | 'future', string> = {
  amount: S.amountRefused,
  category: S.categoryRefused,
  date: S.dateRefused,
  future: S.futureDateRefused,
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

const EMPTY_FORM: FormState = {
  kind: 'INCOME',
  amountText: '',
  currency: 'SAR',
  category: '',
  party: '',
  note: '',
  dateIso: todayIso(),
};

/**
 * الصندوق: the balance and today's figure, the form that writes a row, and the rows themselves.
 *
 * Every number on this screen comes from totalsFor() over the stored rows, so a row that is added, edited or
 * cancelled moves the figures in the same render. A cancelled row stays visible and stops counting; nothing here
 * deletes a row or edits one away.
 */
export default function CashbookScreen() {
  const { rows, today, add, edit, cancel } = useCashbook();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const currencies = useMemo(() => currenciesOf(rows), [rows]);
  const totals = useMemo(
    () => currencies.map((currency) => totalsFor(rows, currency, today)),
    [currencies, rows, today],
  );
  const feed = useMemo(() => feedOf(rows), [rows]);
  const categories = useMemo(() => {
    const seen: string[] = [];
    for (const row of rows) if (!seen.includes(row.category)) seen.push(row.category);
    return seen;
  }, [rows]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const draft = (): DraftInput => ({ ...form });

  const submit = () => {
    const result = editingId === null ? add(draft()) : edit(editingId, draft());
    if (!result.ok) {
      setError(REASONS[result.reason]);
      return;
    }
    setError(null);
    setEditingId(null);
    setForm({ ...EMPTY_FORM, currency: form.currency, kind: form.kind, dateIso: today });
  };

  const startEdit = (id: string) => {
    const row = rows.find((candidate) => candidate.id === id);
    if (row === undefined) return;
    setEditingId(id);
    setError(null);
    setForm({
      kind: row.kind,
      amountText: formatIn(row.currency, row.amountMinor).replace(/,/g, ''),
      currency: row.currency,
      category: row.category,
      party: row.party ?? '',
      note: row.note ?? '',
      dateIso: row.dateIso,
    });
  };

  const stopEdit = () => {
    setEditingId(null);
    setError(null);
    setForm({ ...EMPTY_FORM, currency: form.currency, kind: form.kind, dateIso: today });
  };

  return (
    <section className="qy-cash" dir="rtl">
      <h1 className="qy-cash__heading">{S.heading}</h1>
      <p className="qy-muted">{S.intro}</p>

      {totals.length === 0 ? (
        <p className="qy-muted" data-testid="cashbook-empty">
          {S.noCurrency}
        </p>
      ) : (
        <div className="qy-cash__totals">
          {totals.map((total) => (
            <article className="qy-cash__card" key={total.currency}>
              <h3>
                {S.balance} · {total.currency}
              </h3>
              <p className="qy-cash__figure" data-testid={`cashbook-balance-${total.currency}`}>
                {formatIn(total.currency, total.balanceMinor)}
              </p>
              <p className="qy-cash__sub">
                {S.todayTotal}:{' '}
                <span data-testid={`cashbook-today-${total.currency}`}>
                  {formatIn(total.currency, total.todayNetMinor)}
                </span>
              </p>
              <p className="qy-cash__sub">
                {S.todayIn} {formatIn(total.currency, total.todayInMinor)} · {S.todayOut}{' '}
                {formatIn(total.currency, total.todayOutMinor)}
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
        aria-label={editingId === null ? S.heading : S.editTitle}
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
          <button type="submit" data-testid="cashbook-save">
            {editingId === null ? S.save : S.saveEdit}
          </button>
          {editingId === null ? null : (
            <button type="button" data-testid="cashbook-stop-edit" onClick={stopEdit}>
              {S.cancelEdit}
            </button>
          )}
        </div>

        {error === null ? null : (
          <p className="qy-cash__error" role="alert" data-testid="cashbook-error">
            {error}
          </p>
        )}
      </form>

      <h2 className="qy-cash__heading">{S.listTitle}</h2>
      {feed.length === 0 ? (
        <p className="qy-muted" data-testid="cashbook-no-rows">
          {S.empty}
        </p>
      ) : (
        <div className="qy-cash__rows">
          {feed.map((line) => (
            <article
              className="qy-cash__row"
              key={line.item.id}
              data-testid={`cashbook-row-${line.item.id}`}
              data-cancelled={line.item.cancelled}
            >
              <span>{line.item.dateIso}</span>
              <span className="qy-cash__tag">{line.item.kind === 'INCOME' ? S.income : S.expense}</span>
              <span>{line.item.category}</span>
              {line.item.partyName === null ? null : <span>{line.item.partyName}</span>}
              <span className="qy-cash__row-amount" data-kind={line.item.kind}>
                {line.signedText} {line.item.currency}
              </span>
              {line.item.note === null ? null : <span className="qy-muted">{line.item.note}</span>}
              {line.item.cancelled ? (
                <span className="qy-cash__tag">{S.cancelledRow}</span>
              ) : (
                <span className="qy-cash__actions">
                  <button
                    type="button"
                    data-testid={`cashbook-edit-${line.item.id}`}
                    onClick={() => startEdit(line.item.id)}
                  >
                    {S.editTitle}
                  </button>
                  <button
                    type="button"
                    data-testid={`cashbook-cancel-${line.item.id}`}
                    onClick={() => cancel(line.item.id)}
                  >
                    {S.cancelRow}
                  </button>
                </span>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
