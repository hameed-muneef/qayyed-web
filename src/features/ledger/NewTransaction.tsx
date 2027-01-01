import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { AmountInput } from '../../components/AmountInput';
import { CURRENCIES, exponentOf } from '../../domain/currencies';
import { todayIso } from '../../lib/dates';
import type { LedgerEntry, Party, Side } from '../../domain/types';
import { parseAmount } from '../../domain/money';
import { CrossCurrencyAsk } from '../../components/CrossCurrencyAsk';
import { crossCurrencyGuard, type CrossCurrencyNotice } from '../../lib/crossCurrency';
import {
  balancesOfParty,
  addEntry,
  addParty,
  recordPaymentAndAllocate,
  REFUSALS,
  type RefusalCode,
} from '../debts/public';
import { H } from './strings';

type Kind = 'debtIn' | 'debtOut' | 'paidIn' | 'paidOut';

interface KindRow {
  readonly id: Kind;
  readonly label: string;
  readonly type: 'DEBT' | 'PAYMENT';
  readonly side: Side;
}

/** The four rows a merchant records on the home screen: a debt either way, and a payment either way. */
const DEBT_IN: KindRow = { id: 'debtIn', label: H.kindDebtIn, type: 'DEBT', side: 'RECEIVABLE' };
const KINDS: readonly KindRow[] = [
  DEBT_IN,
  { id: 'debtOut', label: H.kindDebtOut, type: 'DEBT', side: 'PAYABLE' },
  { id: 'paidIn', label: H.kindPaidIn, type: 'PAYMENT', side: 'RECEIVABLE' },
  { id: 'paidOut', label: H.kindPaidOut, type: 'PAYMENT', side: 'PAYABLE' },
];

interface Props {
  readonly parties: readonly Party[];
  readonly currency: string;
  readonly onSaved: (entry: LedgerEntry) => void;
  readonly onClose: () => void;
}

/**
 * The new-transaction flow, inside the home screen: the kind, the person (or a new one), the amount, the day.
 *
 * Nothing is written here directly. A debt goes through addEntry, a payment through recordPaymentAndAllocate
 * (which also places it on the oldest open debts, so a payment closes what it covers), and a refusal comes
 * back with the write path's own code, which the screen turns into a sentence.
 */
export function NewTransaction({ parties, currency, onSaved, onClose }: Props) {
  const [kind, setKind] = useState<Kind>('debtIn');
  const [partyId, setPartyId] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [isCustomer, setIsCustomer] = useState(true);
  const [isSupplier, setIsSupplier] = useState(false);
  const [amountText, setAmountText] = useState('');
  const [code, setCode] = useState(currency);
  const [entryDate, setEntryDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');
  const [refusal, setRefusal] = useState<RefusalCode | null>(null);
  const [busy, setBusy] = useState(false);
  /** The cross-currency line for this draft, once it has been shown; cleared when the draft changes. */
  const [crossAsk, setCrossAsk] = useState<CrossCurrencyNotice | null>(null);
  const [crossRead, setCrossRead] = useState(false);

  const chosen = KINDS.find((row) => row.id === kind) ?? DEBT_IN;

  useEffect(() => {
    // A different amount, currency, person or kind is a different sentence: the line is read again.
    setCrossRead(false);
    setCrossAsk(null);
  }, [amountText, code, partyId, kind]);

  const submit = async (options?: { readonly crossCurrencyConfirmed?: boolean }): Promise<void> => {
    setBusy(true);
    setRefusal(null);

    let target = partyId;
    if (adding) {
      const created = await addParty({ name, phone, isCustomer, isSupplier });
      if (!created.ok) {
        setBusy(false);
        setRefusal(created.code);
        return;
      }
      target = created.value.id;
    }
    if (target === '') {
      setBusy(false);
      setRefusal('partyMissing');
      return;
    }

    // A debt or a payment in a currency this person's balance is not kept in opens a balance of its own: the merchant
    // reads that before anything is written, and nothing is converted.
    if (!adding && !crossRead && options?.crossCurrencyConfirmed !== true) {
      const parsedAmount = parseAmount(amountText, exponentOf(code));
      if (parsedAmount !== null && parsedAmount > 0) {
        const notice = crossCurrencyGuard(chosen.type, {
          balances: balancesOfParty(target),
          currency: code,
          amountMinor: parsedAmount,
        });
        if (notice !== null) {
          setBusy(false);
          setCrossAsk(notice);
          return;
        }
      }
    }

    const input = {
      partyId: target,
      type: chosen.type,
      side: chosen.side,
      currency: code,
      amountText,
      entryDate,
      dueDate: chosen.type === 'DEBT' ? dueDate : '',
      description,
    };
    const result = chosen.type === 'PAYMENT' ? await recordPaymentAndAllocate(input) : await addEntry(input);
    setBusy(false);
    if (!result.ok) {
      setRefusal(result.code);
      return;
    }
    onSaved(result.value);
  };

  return (
    <form
      className="qy-card qy-stack qy-home__form"
      data-testid="home-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3 className="qy-section__title">{H.formTitle}</h3>
      <p className="qy-caption">{H.formHint}</p>

      <div className="qy-segmented" role="group" aria-label={H.kindLabel}>
        {KINDS.map((row) => (
          <button
            key={row.id}
            type="button"
            aria-pressed={kind === row.id}
            data-testid={'home-kind-' + row.id}
            onClick={() => setKind(row.id)}
          >
            {row.label}
          </button>
        ))}
      </div>

      <div className="qy-home__grid">
        <label className="qy-field">
          <span className="qy-field__label">{H.party}</span>
          <select
            value={partyId}
            data-testid="home-party"
            disabled={adding}
            onChange={(event) => setPartyId(event.target.value)}
          >
            <option value="">{H.partyNone}</option>
            {parties.map((party) => (
              <option key={party.id} value={party.id}>
                {party.name}
              </option>
            ))}
          </select>
        </label>

        <label className="qy-field">
          <span className="qy-field__label">{H.amount}</span>
          <AmountInput
            value={amountText}
            data-testid="home-amount"
            placeholder="0"
            onValueChange={setAmountText}
          />
        </label>

        <label className="qy-field">
          <span className="qy-field__label">{H.currency}</span>
          <select value={code} data-testid="home-currency" onChange={(event) => setCode(event.target.value)}>
            {CURRENCIES.map((row) => (
              <option key={row.code} value={row.code}>
                {row.nameAr} ({row.short})
              </option>
            ))}
          </select>
        </label>

        <label className="qy-field">
          <span className="qy-field__label">{H.date}</span>
          <input
            type="date"
            value={entryDate}
            data-testid="home-date"
            onChange={(event) => setEntryDate(event.target.value)}
          />
        </label>

        {chosen.type === 'DEBT' ? (
          <label className="qy-field">
            <span className="qy-field__label">{H.dueDate}</span>
            <input
              type="date"
              value={dueDate}
              data-testid="home-due"
              onChange={(event) => setDueDate(event.target.value)}
            />
          </label>
        ) : null}

        <label className="qy-field">
          <span className="qy-field__label">{H.description}</span>
          <input
            value={description}
            data-testid="home-description"
            autoComplete="off"
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
      </div>

      {adding ? (
        <fieldset className="qy-home__newparty">
          <legend className="qy-field__label">{H.newParty}</legend>
          <label className="qy-field">
            <span className="qy-field__label">{H.newPartyName}</span>
            <input
              value={name}
              data-testid="home-newparty-name"
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="qy-field">
            <span className="qy-field__label">{H.newPartyPhone}</span>
            <input
              value={phone}
              data-testid="home-newparty-phone"
              inputMode="tel"
              dir="ltr"
              autoComplete="off"
              onChange={(event) => setPhone(event.target.value)}
            />
          </label>
          <label className="qy-check">
            <input
              type="checkbox"
              checked={isCustomer}
              data-testid="home-newparty-customer"
              onChange={(event) => setIsCustomer(event.target.checked)}
            />
            <span className="qy-check__text">{H.roleCustomer}</span>
          </label>
          <label className="qy-check">
            <input
              type="checkbox"
              checked={isSupplier}
              data-testid="home-newparty-supplier"
              onChange={(event) => setIsSupplier(event.target.checked)}
            />
            <span className="qy-check__text">{H.roleSupplier}</span>
          </label>
        </fieldset>
      ) : (
        <button
          type="button"
          className="qy-btn qy-btn--ghost"
          data-testid="home-newparty"
          onClick={() => setAdding(true)}
        >
          <UserPlus size={18} aria-hidden="true" />
          {H.newParty}
        </button>
      )}

      {refusal === null ? null : (
        <p className="qy-message qy-message--error" role="alert" data-testid="home-refusal">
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

      <div className="qy-home__actions">
        <button type="submit" className="qy-btn qy-btn--primary" data-testid="home-save" disabled={busy}>
          {busy ? H.saving : H.save}
        </button>
        <button type="button" className="qy-btn qy-btn--tonal" data-testid="home-cancel" onClick={onClose}>
          {H.cancel}
        </button>
      </div>
    </form>
  );
}
