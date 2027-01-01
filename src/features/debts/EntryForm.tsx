import { useEffect, useMemo, useState } from 'react';
import { AmountInput } from '../../components/AmountInput';
import { VoiceEntryButton } from '../../components/VoiceEntryButton';
import { CURRENCIES, exponentOf } from '../../domain/currencies';
import { formatIn, type Minor } from '../../domain/money';
import type { LedgerEntry, Party, Side } from '../../domain/types';
import { todayIso } from '../../lib/dates';
import type { ParsedVoiceEntry } from '../../lib/voiceEntry';
import { currencyLabel } from './format';
import { parsePositiveAmount } from './rules';
import { partyBalances } from './selectors';
import { entriesStore } from './store';
import { REFUSALS, S, type RefusalCode } from './strings';
import { useStored } from './useStored';
import { creditLimitPolicyStore, creditLimitsStore, projectCreditLimit } from './whatsapp';
import { CrossCurrencyAsk } from '../../components/CrossCurrencyAsk';
import { debtAcrossCurrencies, paymentAcrossCurrencies } from '../../lib/crossCurrency';
import { addEntry } from './write';

interface Props {
  readonly party: Party;
  readonly side: Side;
  readonly type: 'DEBT' | 'PAYMENT';
  readonly defaultCurrency: string;
  readonly onSaved: (entry: LedgerEntry) => void;
  readonly onCancel: () => void;
}

/**
 * Debt / Payment form enhanced with:
 * - Hybrid Voice-to-Entry (pre-fills fields for user confirmation)
 * - Inline Calculator inside AmountInput
 * - Real-time Customer Credit Limit check (80% amber dot / >=100% red dot + warn/block policy)
 */
export function EntryForm({ party, side, type, defaultCurrency, onSaved, onCancel }: Props) {
  const entries = useStored(entriesStore);
  const limits = useStored(creditLimitsStore);
  const limitPolicy = useStored(creditLimitPolicyStore);

  const [amountText, setAmountText] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [entryDate, setEntryDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');
  const [refusal, setRefusal] = useState<RefusalCode | null>(null);
  const [limitError, setLimitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The cross-currency line for this draft, once it has been shown; cleared when the draft changes. */
  const [crossAsk, setCrossAsk] = useState<ReturnType<typeof debtAcrossCurrencies>>(null);
  const [crossRead, setCrossRead] = useState(false);

  useEffect(() => {
    // A different amount, currency or entry type is a different sentence: the line is read again.
    setCrossRead(false);
    setCrossAsk(null);
  }, [amountText, currency, type]);

  const exponent = exponentOf(currency);
  const balances = useMemo(() => partyBalances(entries, party.id), [entries, party.id]);

  const limitProjection = useMemo(() => {
    if (type !== 'DEBT' || side !== 'RECEIVABLE') return null;
    const parsed = parsePositiveAmount(currency, amountText);
    if (!parsed.ok) return null;
    return projectCreditLimit(balances, limits[party.id], currency, parsed.value, limitPolicy);
  }, [type, side, amountText, balances, limits, party.id, currency, limitPolicy]);

  const applyVoice = (parsed: ParsedVoiceEntry): void => {
    if (parsed.amountText !== null) setAmountText(parsed.amountText);
    if (parsed.currency !== null && CURRENCIES.some((c) => c.code === parsed.currency)) {
      setCurrency(parsed.currency);
    }
    if (parsed.note.trim() !== '') setDescription(parsed.note);
    setRefusal(null);
    setLimitError(null);
  };

  /**
   * The balance this entry does not touch, when it is kept in another currency. A debt or a payment in a currency the
   * party does not hold yet opens a balance of its own; nothing is converted, and the merchant reads it before saving.
   */
  const crossCurrencyNotice = (amountMinor: Minor) =>
    type === 'DEBT'
      ? debtAcrossCurrencies({ balances, currency, amountMinor })
      : paymentAcrossCurrencies({ balances, currency, amountMinor });

  const submit = async (options?: { readonly crossCurrencyConfirmed?: boolean }): Promise<void> => {
    if (limitProjection?.blocked) {
      setLimitError('تم منع الإضافة: المبلغ يتجاوز سقف الائتمان المحدد لهذا العميل.');
      return;
    }
    setLimitError(null);
    const parsed = parsePositiveAmount(currency, amountText);
    if (parsed.ok && !crossRead && options?.crossCurrencyConfirmed !== true) {
      const notice = crossCurrencyNotice(parsed.value);
      if (notice !== null) {
        setCrossAsk(notice);
        return;
      }
    }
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

  const heading = type === 'PAYMENT' ? S.formPayment : side === 'RECEIVABLE' ? S.formDebtYou : S.formDebtOn;

  return (
    <form
      className="qy-card qy-stack"
      data-testid="entry-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="qy-row">
        <h3>
          {heading} — {party.name}
        </h3>
        <VoiceEntryButton onParsed={applyVoice} />
      </div>

      <div className="qy-debts__grid">
        <label className="qy-debts__field">
          <span className="qy-label">{S.amount}</span>
          <AmountInput
            value={amountText}
            calculator
            exponent={exponent}
            onValueChange={(next) => {
              setAmountText(next);
              setLimitError(null);
            }}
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

      {limitProjection !== null &&
      (limitProjection.state === 'near' || limitProjection.state === 'exceeded') ? (
        <div
          role="status"
          data-testid="credit-limit-banner"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '9px 12px',
            borderRadius: 11,
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            fontSize: '0.82rem',
            color: '#1e3a5f',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 700 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: limitProjection.state === 'exceeded' ? '#ef4444' : '#f59e0b',
                flexShrink: 0,
              }}
              aria-hidden="true"
            />
            <span>
              {limitProjection.state === 'exceeded'
                ? limitProjection.blocked
                  ? 'تجاوز سقف الائتمان — تم منع الإضافة'
                  : 'تجاوز سقف الائتمان (تحذير)'
                : 'قريب من سقف الائتمان'}
            </span>
          </span>
          <span style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
            {formatIn(currency, limitProjection.projectedUsed)} /{' '}
            {formatIn(currency, limitProjection.limitMinor)} {currencyLabel(currency)}
          </span>
        </div>
      ) : null}

      <label className="qy-debts__field">
        <span className="qy-label">{S.description}</span>
        <input
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          autoComplete="off"
        />
      </label>

      {limitError !== null ? (
        <p className="qy-debts__refusal" role="alert" data-testid="credit-limit-refusal">
          {limitError}
        </p>
      ) : null}

      {refusal === null ? null : (
        <p className="qy-debts__refusal" role="alert" data-testid="refusal">
          {REFUSALS[refusal]}
        </p>
      )}

      {crossAsk !== null ? (
        <CrossCurrencyAsk
          notice={crossAsk}
          onConfirm={() => {
            setCrossRead(true);
            setCrossAsk(null);
            void submit({ crossCurrencyConfirmed: true });
          }}
          onCancel={() => setCrossAsk(null)}
        />
      ) : null}

      <div className="qy-debts__actions">
        <button
          type="submit"
          className="qy-btn qy-btn--primary"
          disabled={busy || Boolean(limitProjection?.blocked)}
        >
          {busy ? S.saving : S.saveEntry}
        </button>
        <button type="button" className="qy-btn qy-btn--tonal" onClick={onCancel}>
          {S.cancel}
        </button>
      </div>
    </form>
  );
}
