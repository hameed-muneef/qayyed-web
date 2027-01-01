import { useEffect, useMemo, useState } from 'react';
import { UserPlus, Users, X } from 'lucide-react';
import { AmountInput } from '../../components/AmountInput';
import { VoiceEntryButton } from '../../components/VoiceEntryButton';
import { CURRENCIES, exponentOf, isKnown } from '../../domain/currencies';
import { formatIn } from '../../domain/money';
import type { LedgerEntry, Mode, Party, Side } from '../../domain/types';
import { isFuture, isIsoDate, todayIso } from '../../lib/dates';
import type { ParsedVoiceEntry } from '../../lib/voiceEntry';
import { currencyLabel } from './format';
import { parsePositiveAmount, validateParty } from './rules';
import { partyBalances } from './selectors';
import { entriesStore } from './store';
import { REFUSALS, S, type RefusalCode } from './strings';
import { useStored } from './useStored';
import { creditLimitPolicyStore, creditLimitsStore, projectCreditLimit } from './whatsapp';
import { recordPaymentAndAllocate } from './public';
import { CrossCurrencyAsk } from '../../components/CrossCurrencyAsk';
import { debtAcrossCurrencies, paymentAcrossCurrencies } from '../../lib/crossCurrency';
import { addEntry, addParty } from './write';

interface AddDebtFormProps {
  readonly mode: Mode;
  readonly parties: readonly Party[];
  readonly defaultCurrency: string;
  readonly onClose: () => void;
  readonly onSaved: (entry: LedgerEntry, party: Party) => void;
}

/**
 * Unified "Add Debt / Payment" modal for the Debts screen.
 * Lets the merchant pick an existing person or add a new one (name + optional phone) inline.
 * Validates the entry fields before creating a new party so an invalid debt never leaves an orphan person.
 */
export function AddDebtForm({ mode, parties, defaultCurrency, onClose, onSaved }: AddDebtFormProps) {
  const entries = useStored(entriesStore);
  const limits = useStored(creditLimitsStore);
  const limitPolicy = useStored(creditLimitPolicyStore);

  const activeParties = useMemo(() => parties.filter((p) => p.archivedAt === null), [parties]);
  const today = todayIso();

  const [entryType, setEntryType] = useState<'DEBT' | 'PAYMENT'>('DEBT');
  const [side, setSide] = useState<Side>('RECEIVABLE');
  const [creatingParty, setCreatingParty] = useState(activeParties.length === 0);
  const [partyId, setPartyId] = useState(activeParties[0]?.id ?? '');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const [amountText, setAmountText] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [entryDate, setEntryDate] = useState(today);
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');

  const [refusal, setRefusal] = useState<RefusalCode | null>(null);
  const [limitError, setLimitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The cross-currency line for this draft, once it has been shown; cleared when the draft changes. */
  const [crossAsk, setCrossAsk] = useState<ReturnType<typeof debtAcrossCurrencies>>(null);
  const [crossRead, setCrossRead] = useState(false);

  const exponent = exponentOf(currency);
  const isNew = creatingParty || activeParties.length === 0;

  const selectedParty = useMemo(
    () => (isNew ? null : (activeParties.find((p) => p.id === partyId) ?? null)),
    [isNew, activeParties, partyId],
  );

  useEffect(() => {
    // A different amount, currency, party or entry type is a different sentence: the line is read again.
    setCrossRead(false);
    setCrossAsk(null);
  }, [amountText, currency, partyId, entryType, isNew]);

  const limitProjection = useMemo(() => {
    if (mode !== 'business' || entryType !== 'DEBT' || side !== 'RECEIVABLE' || selectedParty === null) {
      return null;
    }
    const parsed = parsePositiveAmount(currency, amountText);
    if (!parsed.ok) return null;
    return projectCreditLimit(
      partyBalances(entries, selectedParty.id),
      limits[selectedParty.id],
      currency,
      parsed.value,
      limitPolicy,
    );
  }, [mode, entryType, side, selectedParty, amountText, entries, limits, currency, limitPolicy]);

  const applyVoice = (parsed: ParsedVoiceEntry): void => {
    if (parsed.debtSide !== null) setSide(parsed.debtSide);
    if (parsed.amountText !== null) setAmountText(parsed.amountText);
    if (parsed.currency !== null && CURRENCIES.some((c) => c.code === parsed.currency)) {
      setCurrency(parsed.currency);
    }
    if (parsed.note.trim() !== '') setDescription(parsed.note);
    if (parsed.partyName !== null) {
      const needle = parsed.partyName.trim();
      const match = needle === '' ? undefined : activeParties.find((p) => p.name.includes(needle));
      if (match !== undefined) {
        setCreatingParty(false);
        setPartyId(match.id);
      } else if (needle !== '') {
        setCreatingParty(true);
        setNewName(needle);
      }
    }
    setRefusal(null);
    setLimitError(null);
  };

  const preflightEntry = (): RefusalCode | null => {
    if (!isKnown(currency)) return 'currencyUnknown';
    const amt = parsePositiveAmount(currency, amountText);
    if (!amt.ok) return amt.code;
    if (!isIsoDate(entryDate)) return 'dateInvalid';
    if (isFuture(entryDate, today)) return 'dateFuture';
    const dueRaw = dueDate.trim();
    if (dueRaw !== '') {
      if (!isIsoDate(dueRaw)) return 'dateInvalid';
      if (dueRaw < entryDate) return 'dueBeforeEntry';
    }
    return null;
  };

  const submit = async (options?: { readonly crossCurrencyConfirmed?: boolean }): Promise<void> => {
    if (limitProjection?.blocked) {
      setLimitError('تم منع الإضافة: المبلغ يتجاوز سقف الائتمان المحدد لهذا العميل.');
      return;
    }
    setLimitError(null);

    const entryProblem = preflightEntry();
    if (entryProblem !== null) {
      setRefusal(entryProblem);
      return;
    }

    // A debt or a payment in a currency this party's balance is not kept in opens a balance of its own. The merchant
    // reads that in one line before anything is written; nothing is converted.
    const chosen = selectedParty;
    if (chosen !== null && !isNew && !crossRead && options?.crossCurrencyConfirmed !== true) {
      const parsedAmount = parsePositiveAmount(currency, amountText);
      if (parsedAmount.ok) {
        const held = partyBalances(entries, chosen.id);
        const notice =
          entryType === 'DEBT'
            ? debtAcrossCurrencies({ balances: held, currency, amountMinor: parsedAmount.value })
            : paymentAcrossCurrencies({ balances: held, currency, amountMinor: parsedAmount.value });
        if (notice !== null) {
          setCrossAsk(notice);
          return;
        }
      }
    }

    let targetParty: Party | null = selectedParty;
    if (isNew) {
      const validParty = validateParty(
        {
          name: newName,
          phone: newPhone,
          isCustomer: mode === 'personal' ? true : side === 'RECEIVABLE',
          isSupplier: mode === 'personal' ? true : side === 'PAYABLE',
        },
        parties,
      );
      if (!validParty.ok) {
        setRefusal(validParty.code);
        return;
      }
    } else if (targetParty === null) {
      setRefusal('partyMissing');
      return;
    }

    setBusy(true);
    try {
      if (isNew) {
        const created = await addParty({
          name: newName,
          phone: newPhone,
          isCustomer: mode === 'personal' ? true : side === 'RECEIVABLE',
          isSupplier: mode === 'personal' ? true : side === 'PAYABLE',
        });
        if (!created.ok) {
          setRefusal(created.code);
          return;
        }
        targetParty = created.value;
      }

      if (targetParty === null) {
        setRefusal('partyMissing');
        return;
      }

      // A collection is placed on the party's open debts as it is saved, the same way the ledger screen and an
      // instalment do it. Without this the payment landed unallocated and the merchant had to go and place it himself.
      const input = {
        partyId: targetParty.id,
        type: entryType,
        side,
        currency,
        amountText,
        entryDate,
        dueDate,
        description,
      };
      const saved = entryType === 'PAYMENT' ? await recordPaymentAndAllocate(input) : await addEntry(input);
      if (!saved.ok) {
        setRefusal(saved.code);
        return;
      }
      setRefusal(null);
      onSaved(saved.value, targetParty);
    } finally {
      setBusy(false);
    }
  };

  const title = entryType === 'DEBT' ? 'إضافة دين' : 'تسجيل سداد';
  const sideRoleNote =
    mode === 'business'
      ? side === 'RECEIVABLE'
        ? 'سيُضاف كعميل (دين لك).'
        : 'سيُضاف كمورّد (دين عليك).'
      : 'يُحفظ مع رقمه اختياريًا لسهولة المتابعة والتذكير عبر واتساب.';

  return (
    <form
      className="qy-stack"
      data-testid="add-debt-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="qy-debts__sheethead">
        <h3>{title}</h3>
        <div className="qy-inline" style={{ gap: 6 }}>
          <VoiceEntryButton onParsed={applyVoice} />
          <button type="button" className="qy-debts__icon-btn" aria-label="إغلاق" onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Entry Type: Debt vs Payment */}
      <div className="qy-debts__seg" role="group" aria-label="نوع الحركة">
        <button
          type="button"
          className="qy-debts__seg-btn"
          aria-pressed={entryType === 'DEBT'}
          data-testid="add-debt-type-debt"
          onClick={() => {
            setEntryType('DEBT');
            setRefusal(null);
            setLimitError(null);
          }}
        >
          دين جديد
        </button>
        <button
          type="button"
          className="qy-debts__seg-btn"
          aria-pressed={entryType === 'PAYMENT'}
          data-testid="add-debt-type-payment"
          onClick={() => {
            setEntryType('PAYMENT');
            setRefusal(null);
            setLimitError(null);
          }}
        >
          سداد / دفعة
        </button>
      </div>

      {/* Side: Receivable vs Payable */}
      <div className="qy-debts__seg" role="group" aria-label="اتجاه الدين">
        <button
          type="button"
          className="qy-debts__seg-btn qy-debts__seg-btn--in"
          aria-pressed={side === 'RECEIVABLE'}
          data-testid="add-debt-side-receivable"
          onClick={() => {
            setSide('RECEIVABLE');
            setLimitError(null);
          }}
        >
          {entryType === 'PAYMENT' ? 'قبضت منه' : 'دين لك'}
        </button>
        <button
          type="button"
          className="qy-debts__seg-btn qy-debts__seg-btn--out"
          aria-pressed={side === 'PAYABLE'}
          data-testid="add-debt-side-payable"
          onClick={() => {
            setSide('PAYABLE');
            setLimitError(null);
          }}
        >
          {entryType === 'PAYMENT' ? 'دفعت له' : 'دين عليك'}
        </button>
      </div>

      {/* Person selector OR inline new person with optional phone */}
      <div className="qy-debts__newparty">
        <div className="qy-row">
          <span className="qy-label">{mode === 'personal' ? 'الشخص' : 'العميل / المورد'}</span>
          {activeParties.length > 0 ? (
            <button
              type="button"
              className="qy-debts__mode-link"
              data-testid="add-debt-toggle-new-party"
              onClick={() => {
                setCreatingParty((prev) => !prev);
                setRefusal(null);
                setLimitError(null);
              }}
            >
              {creatingParty ? (
                <>
                  <Users size={14} aria-hidden="true" />
                  <span>اختيار من القائمة</span>
                </>
              ) : (
                <>
                  <UserPlus size={14} aria-hidden="true" />
                  <span>شخص جديد</span>
                </>
              )}
            </button>
          ) : null}
        </div>

        {isNew ? (
          <div className="qy-stack" style={{ gap: 10 }}>
            <label className="qy-debts__field">
              <span className="qy-label">{S.name}</span>
              <input
                value={newName}
                onChange={(event) => {
                  setNewName(event.target.value);
                  setRefusal(null);
                }}
                placeholder={mode === 'personal' ? 'مثال: محمد علي' : 'اسم العميل أو المورد'}
                autoComplete="off"
                autoFocus
                data-testid="add-debt-new-name"
              />
            </label>
            <label className="qy-debts__field">
              <span className="qy-label">{S.phone}</span>
              <input
                value={newPhone}
                onChange={(event) => {
                  setNewPhone(event.target.value);
                  setRefusal(null);
                }}
                inputMode="tel"
                dir="ltr"
                placeholder="77X XXX XXX"
                autoComplete="off"
                data-testid="add-debt-new-phone"
              />
            </label>
            <p className="qy-debts__meta" style={{ margin: 0 }}>
              {sideRoleNote}
            </p>
          </div>
        ) : (
          <label className="qy-debts__field">
            <select
              value={partyId}
              data-testid="add-debt-party-select"
              onChange={(event) => {
                setPartyId(event.target.value);
                setRefusal(null);
                setLimitError(null);
              }}
            >
              {activeParties.map((party) => (
                <option key={party.id} value={party.id}>
                  {party.name}
                  {party.phone !== null && party.phone.trim() !== '' ? ` — ${party.phone.trim()}` : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* Amount & Currency */}
      <div className="qy-debts__grid">
        <label className="qy-debts__field">
          <span className="qy-label">{S.amount}</span>
          <AmountInput
            value={amountText}
            data-testid="add-debt-amount"
            calculator
            exponent={exponent}
            autoFocus={!isNew}
            onValueChange={(next) => {
              setAmountText(next);
              setRefusal(null);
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
          <input
            type="date"
            value={entryDate}
            onChange={(event) => {
              setEntryDate(event.target.value);
              setRefusal(null);
            }}
          />
        </label>

        <label className="qy-debts__field">
          <span className="qy-label">{S.dueDate}</span>
          <input
            type="date"
            value={dueDate}
            onChange={(event) => {
              setDueDate(event.target.value);
              setRefusal(null);
            }}
          />
        </label>
      </div>

      {limitProjection !== null &&
      (limitProjection.state === 'near' || limitProjection.state === 'exceeded') ? (
        <div
          role="status"
          data-testid="credit-limit-banner"
          className={limitProjection.state === 'exceeded' ? 'qy-debts__refusal' : 'qy-debts__notice'}
        >
          <span>
            {limitProjection.state === 'exceeded'
              ? limitProjection.blocked
                ? 'سقف الائتمان متجاوز — الإضافة ممنوعة حسب سياستك.'
                : 'تنبيه: هذا الدين يتجاوز سقف الائتمان للعميل.'
              : 'تنبيه: رصيد العميل قريب من سقف الائتمان.'}{' '}
            ({formatIn(currency, limitProjection.projectedUsed)} /{' '}
            {formatIn(currency, limitProjection.limitMinor)} {currencyLabel(currency)})
          </span>
        </div>
      ) : null}

      <label className="qy-debts__field">
        <span className="qy-label">{S.description}</span>
        <input
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="مثال: فاتورة بضاعة أو سلفة نقدية"
          autoComplete="off"
        />
      </label>

      {limitError !== null ? (
        <p className="qy-debts__refusal" role="alert" data-testid="credit-limit-refusal">
          {limitError}
        </p>
      ) : null}

      {refusal !== null ? (
        <p className="qy-debts__refusal" role="alert" data-testid="refusal">
          {REFUSALS[refusal]}
        </p>
      ) : null}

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
          data-testid="add-debt-submit"
          style={{ flex: 1 }}
        >
          {busy ? S.saving : entryType === 'DEBT' ? 'حفظ الدين' : 'حفظ السداد'}
        </button>
        <button type="button" className="qy-btn qy-btn--tonal" onClick={onClose}>
          {S.cancel}
        </button>
      </div>
    </form>
  );
}
