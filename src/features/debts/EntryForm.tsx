import { useState } from 'react';
import type { Minor } from '../../domain/money';
import { todayIso } from '../../lib/dates';
import type { LedgerEntry, Party, Side } from '../../domain/types';
import { CURRENCIES, exponentOf } from '../../domain/currencies';
import { REFUSALS, S, type RefusalCode } from './strings';
import { addEntry } from './write';

interface Props {
  readonly party: Party;
  readonly side: Side;
  readonly type: 'DEBT' | 'PAYMENT';
  readonly defaultCurrency: string;
  readonly onSaved: (entry: LedgerEntry) => void;
  readonly onCancel: () => void;
}

/** One form for a debt and for a payment: same fields, one line of difference in what the words say. */
export function EntryForm({ party, side, type, defaultCurrency, onSaved, onCancel }: Props) {
  const [amountText, setAmountText] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [entryDate, setEntryDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');
  const [refusal, setRefusal] = useState<RefusalCode | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setBusy(true);
    const result = await addEntry({
      partyId: party.id,
      type,
      side,
      currency,
      amountText,
      entryDate,
      dueDate,
      description,
    });
    setBusy(false);
    if (!result.ok) {
      setRefusal(result.code);
      return;
    }
    setRefusal(null);
    onSaved(result.value);
  };

  const heading =
    type === 'PAYMENT' ? S.formPayment : side === 'RECEIVABLE' ? S.formDebtYou : S.formDebtOn;

  return (
    <form
      className="qy-card qy-stack"
      data-testid="entry-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3>
        {heading} — {party.name}
      </h3>

      <div className="qy-debts__grid">
        <label className="qy-debts__field">
          <span className="qy-label">{S.amount}</span>
          <input
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
          />
        </label>

        <label className="qy-debts__field">
          <span className="qy-label">{S.currency}</span>
          <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {CURRENCIES.map((row) => (
              <option key={row.code} value={row.code}>
                {row.nameAr} ({row.short})
              </option>
            ))}
          </select>
        </label>

        <label className="qy-debts__field">
          <span className="qy-label">{S.date}</span>
          <input type="date" value={entryDate} onChange={(event) => setEntryDate(event.target.value)} />
        </label>

        <label className="qy-debts__field">
          <span className="qy-label">{S.dueDate}</span>
          <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
        </label>
      </div>

      <label className="qy-debts__field">
        <span className="qy-label">{S.description}</span>
        <input value={description} onChange={(event) => setDescription(event.target.value)} autoComplete="off" />
      </label>

      {refusal === null ? null : (
        <p className="qy-debts__refusal" role="alert" data-testid="refusal">
          {REFUSALS[refusal]}
        </p>
      )}

      <div className="qy-debts__actions">
        <button type="submit" className="qy-btn qy-btn--primary" disabled={busy}>
          {busy ? S.saving : S.saveEntry}
        </button>
        <button type="button" className="qy-btn qy-btn--tonal" onClick={onCancel}>
          {S.cancel}
        </button>
      </div>
    </form>
  );
}

/** The currency a party's next entry starts in: the last one used, else the book's first. */
export function defaultCurrencyFor(entries: readonly LedgerEntry[], partyId: string): string {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry !== undefined && entry.partyId === partyId) return entry.currency;
  }
  return CURRENCIES[0]?.code ?? 'YER';
}

/** Format an amount for an input: plain digits, no grouping, exactly the currency's places. */
export function amountForInput(amount: Minor, currency: string): string {
  const exponent = exponentOf(currency);
  const scale = 10 ** exponent;
  const whole = Math.trunc(amount / scale);
  const fraction = amount % scale;
  return exponent === 0 ? String(whole) : whole + '.' + String(fraction).padStart(exponent, '0');
}
