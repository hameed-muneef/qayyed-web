import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Check, Plus, X } from 'lucide-react';
import { AmountInput } from '../../components/AmountInput';
import { CURRENCIES, isKnown } from '../../domain/currencies';
import type { CashKind, Mode, Side } from '../../domain/types';
import { isIsoDate, todayIso } from '../../lib/dates';
import { newId } from '../../lib/ids';
import { Link } from '../../app/router';
import { cashbookStore, CASH_METHODS, type CashMethod } from '../cashbook/store';
import { commitCashWrite } from '../cashbook/writeGate';
import { openingCurrency, rememberCurrency } from '../cashbook/currency';
import { readDraft } from '../cashbook/selectors';
import { isReservedCategory } from '../cashbook/reserved';
import { parsePositiveAmount, validateParty } from '../debts/rules';
import { partiesStore } from '../debts/store';
import { addEntry, addParty } from '../debts/write';
import { REFUSALS as DEBT_REFUSALS } from '../debts/strings';
import { prefsStore } from '../settings/store';
import { useStored } from '../debts/useStored';
import type { HomeKey } from './strings';

type QuickAction = null | 'INCOME' | 'EXPENSE' | 'RECEIVABLE' | 'PAYABLE';

const PERSONAL_INCOME_CHIPS = ['راتب', 'مكافأة', 'عمل حر', 'عائد', 'أخرى'] as const;
const PERSONAL_EXPENSE_CHIPS = ['مقاضي', 'فواتير', 'إيجار', 'مواصلات', 'مطاعم', 'صحة', 'ادخار'] as const;
const BUSINESS_INCOME_CHIPS = ['مبيعات يومية', 'مبيعات جملة', 'خدمات', 'إيرادات أخرى'] as const;
const BUSINESS_EXPENSE_CHIPS = [
  'بضاعة',
  'إيجار المحل',
  'رواتب',
  'كهرباء ومياه',
  'شحن وتوصيل',
  'صيانة',
] as const;

const METHOD_LABELS: Record<CashMethod, string> = {
  cash: 'نقدًا',
  transfer: 'تحويل',
  card: 'بطاقة',
  cheque: 'شيك',
  wallet: 'محفظة',
};

function quickCategoriesFor(mode: Mode, kind: CashKind, recent: readonly string[]): string[] {
  const defaults =
    mode === 'personal'
      ? kind === 'INCOME'
        ? PERSONAL_INCOME_CHIPS
        : PERSONAL_EXPENSE_CHIPS
      : kind === 'INCOME'
        ? BUSINESS_INCOME_CHIPS
        : BUSINESS_EXPENSE_CHIPS;
  const merged = new Set<string>([...recent.slice(0, 4), ...defaults]);
  return [...merged].slice(0, 8);
}

/**
 * Under-5-second Quick Add sheet: pick Income, Expense, Debt Owed to Me, or Debt I Owe,
 * enter the amount and 1-tap category/party right inside the sheet without losing your place.
 */
export function QuickAdd({ tx }: { readonly tx: (key: HomeKey) => string }) {
  const prefs = useStored(prefsStore);
  const parties = useStored(partiesStore);
  const cashRows = useStored(cashbookStore);
  const mode = prefs.mode;

  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<QuickAction>(null);
  const [amountText, setAmountText] = useState('');
  const [currency, setCurrency] = useState(() => openingCurrency());
  const [category, setCategory] = useState('');
  const [method, setMethod] = useState<CashMethod>('cash');
  const [partyId, setPartyId] = useState('');
  const [newPartyName, setNewPartyName] = useState('');
  const [newPartyPhone, setNewPartyPhone] = useState('');
  const [creatingParty, setCreatingParty] = useState(false);
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savingCash, setSavingCash] = useState(false);

  const activeParties = useMemo(
    () => parties.filter((party) => party.archivedAt === null).sort((a, b) => b.createdAt - a.createdAt),
    [parties],
  );

  const recentCategories = useMemo(() => {
    const kind: CashKind = action === 'INCOME' ? 'INCOME' : 'EXPENSE';
    const seen = new Set<string>();
    for (let i = cashRows.length - 1; i >= 0; i -= 1) {
      const row = cashRows[i];
      if (row !== undefined && !row.cancelled && row.kind === kind && !isReservedCategory(row.category)) {
        seen.add(row.category);
      }
    }
    return [...seen];
  }, [cashRows, action]);

  const choices: readonly {
    readonly key: HomeKey;
    readonly action: Exclude<QuickAction, null>;
    readonly to: '/debts' | '/cashbook';
    readonly icon: ReactNode;
    readonly tone: string;
  }[] = [
    {
      key: 'home.quickDebtMine',
      action: 'RECEIVABLE',
      to: '/debts',
      icon: <ArrowDownLeft size={20} aria-hidden="true" />,
      tone: 'teal',
    },
    {
      key: 'home.quickDebtOnMe',
      action: 'PAYABLE',
      to: '/debts',
      icon: <ArrowUpRight size={20} aria-hidden="true" />,
      tone: 'rust',
    },
    {
      key: 'home.quickIncome',
      action: 'INCOME',
      to: '/cashbook',
      icon: <Plus size={20} aria-hidden="true" />,
      tone: 'teal',
    },
    {
      key: 'home.quickExpense',
      action: 'EXPENSE',
      to: '/cashbook',
      icon: <Plus size={20} aria-hidden="true" />,
      tone: 'amber',
    },
  ];

  const resetForm = (): void => {
    setAction(null);
    setAmountText('');
    setCategory('');
    setNote('');
    setDueDate('');
    setPartyId('');
    setNewPartyName('');
    setCreatingParty(false);
    setError(null);
    setSavedNote(null);
  };

  const closeAll = (): void => {
    setOpen(false);
    resetForm();
  };

  const openAction = (next: Exclude<QuickAction, null>): void => {
    setAction(next);
    setCurrency(openingCurrency());
    setAmountText('');
    setNote('');
    setDueDate('');
    setError(null);
    setSavedNote(null);
    setCreatingParty(false);
    if (next === 'INCOME' || next === 'EXPENSE') {
      const chips = quickCategoriesFor(mode, next, []);
      setCategory(chips[0] ?? '');
    } else {
      setPartyId(activeParties[0]?.id ?? '');
    }
  };

  const submitCash = async (): Promise<void> => {
    if (action !== 'INCOME' && action !== 'EXPENSE') return;
    if (savingCash) return;
    const result = readDraft(
      {
        kind: action,
        amountText,
        currency,
        category,
        method,
        party: '',
        note,
        dateIso: todayIso(),
      },
      todayIso(),
    );
    if (!result.ok) {
      const messages: Record<typeof result.reason, string> = {
        amountEmpty: 'اكتب المبلغ.',
        amountInvalid: 'المبلغ غير مقروء. اكتب رقمًا، وليس أكثر من عدد الكسور التي تحملها العملة.',
        amountZero: 'المبلغ يجب أن يكون أكبر من صفر.',
        category: 'اختر أو اكتب تصنيفًا للحركة.',
        method: 'اختر طريقة الدفع.',
        reserved: 'هذا الاسم محجوز لصفوف الديون. اختر اسمًا آخر.',
        date: 'التاريخ غير صحيح.',
        future: 'لا يمكن تسجيل حركة بتاريخ في المستقبل.',
      };
      setError(messages[result.reason]);
      return;
    }
    // The same gate the entry sheet, the voice dock and the CSV import use: it refuses an unreadable book, waits for
    // the device to answer, and only then is anything confirmed. Quick add used to confirm in the same tick.
    setSavingCash(true);
    const outcome = await commitCashWrite(() => {
      cashbookStore.update((current) => [
        ...current,
        {
          id: newId(),
          kind: result.value.kind,
          category: result.value.category,
          currency: result.value.currency,
          amountMinor: result.value.amountMinor,
          dateIso: result.value.dateIso,
          note: result.value.note,
          party: result.value.party,
          method: result.value.method,
          cancelled: false,
          cancelledAt: null,
        },
      ]);
    });
    setSavingCash(false);
    if (!outcome.ok) {
      // The amount stays in the field: the retry is the same write, and nothing is cleared under the merchant's hand.
      setSavedNote(null);
      setError(outcome.refusal);
      return;
    }
    rememberCurrency(result.value.currency);
    setError(null);
    setSavedNote('تم حفظ الحركة في الصندوق.');
    setAmountText('');
    setNote('');
  };

  const submitDebt = async (): Promise<void> => {
    if (action !== 'RECEIVABLE' && action !== 'PAYABLE') return;
    setBusy(true);
    setError(null);
    try {
      const today = todayIso();
      if (!isKnown(currency)) {
        setError(DEBT_REFUSALS.currencyUnknown);
        return;
      }
      const amtCheck = parsePositiveAmount(currency, amountText);
      if (!amtCheck.ok) {
        setError(DEBT_REFUSALS[amtCheck.code]);
        return;
      }
      const dueRaw = dueDate.trim();
      if (dueRaw !== '') {
        if (!isIsoDate(dueRaw)) {
          setError(DEBT_REFUSALS.dateInvalid);
          return;
        }
        if (dueRaw < today) {
          setError(DEBT_REFUSALS.dueBeforeEntry);
          return;
        }
      }

      let targetPartyId = partyId;
      if (creatingParty || activeParties.length === 0) {
        const partyInput = {
          name: newPartyName,
          phone: newPartyPhone,
          isCustomer: mode === 'personal' ? true : action === 'RECEIVABLE',
          isSupplier: mode === 'personal' ? true : action === 'PAYABLE',
        };
        const partyCheck = validateParty(partyInput, parties);
        if (!partyCheck.ok) {
          setError(DEBT_REFUSALS[partyCheck.code]);
          return;
        }
        const created = await addParty(partyInput);
        if (!created.ok) {
          setError(DEBT_REFUSALS[created.code]);
          return;
        }
        targetPartyId = created.value.id;
        setPartyId(targetPartyId);
        setNewPartyName('');
        setNewPartyPhone('');
        setCreatingParty(false);
      }

      const side: Side = action;
      const result = await addEntry({
        type: 'DEBT',
        partyId: targetPartyId,
        side,
        currency,
        amountText,
        entryDate: todayIso(),
        dueDate,
        description: note,
      });
      if (!result.ok) {
        setError(DEBT_REFUSALS[result.code]);
        setBusy(false);
        return;
      }
      rememberCurrency(currency);
      setSavedNote('تم تسجيل الدين بنجاح.');
      setAmountText('');
      setNote('');
      setDueDate('');
    } finally {
      setBusy(false);
    }
  };

  const isCash = action === 'INCOME' || action === 'EXPENSE';
  const isDebt = action === 'RECEIVABLE' || action === 'PAYABLE';
  const chips = isCash ? quickCategoriesFor(mode, action, recentCategories) : [];

  return (
    <>
      <button
        type="button"
        className="qy-fab"
        data-testid="home-quick-add"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (open) resetForm();
        }}
      >
        <Plus size={20} aria-hidden="true" />
        <span>{tx('home.quickAdd')}</span>
      </button>

      {open ? (
        <div
          className="qy-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={tx('home.quickAdd')}
          data-testid="home-quick-sheet"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeAll();
          }}
        >
          <div className="qy-sheet__panel">
            <div className="qy-sheet__handle" aria-hidden="true" />
            <div className="qy-sheet__head">
              <div className="qy-inline">
                {action !== null ? (
                  <button
                    type="button"
                    className="qy-homebar__icon"
                    aria-label="رجوع"
                    onClick={() => {
                      setAction(null);
                      setError(null);
                      setSavedNote(null);
                    }}
                  >
                    <ArrowRight size={18} aria-hidden="true" />
                  </button>
                ) : null}
                <h2 className="qy-card__title">
                  {action === null
                    ? tx('home.quickAdd')
                    : action === 'INCOME'
                      ? tx('home.quickIncome')
                      : action === 'EXPENSE'
                        ? tx('home.quickExpense')
                        : action === 'RECEIVABLE'
                          ? tx('home.quickDebtMine')
                          : tx('home.quickDebtOnMe')}
                </h2>
              </div>
              <button
                type="button"
                className="qy-homebar__icon"
                aria-label={tx('home.close')}
                data-testid="home-quick-close"
                onClick={closeAll}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {action === null ? (
              <div className="qy-quick">
                {choices.map((choice) => (
                  <button
                    key={choice.key}
                    type="button"
                    className={'qy-quick__tile qy-quick__tile--' + choice.tone}
                    data-testid={'quick-' + choice.key.split('.')[1]}
                    onClick={() => openAction(choice.action)}
                  >
                    <span className="qy-quick__icon">{choice.icon}</span>
                    <span className="qy-quick__label">{tx(choice.key)}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {isCash ? (
              <div className="qy-stack" data-testid="quick-cash-form">
                <div className="qy-grid-2">
                  <label className="qy-field">
                    <span className="qy-field__label">المبلغ</span>
                    <AmountInput
                      className="qy-input"
                      autoFocus
                      placeholder="0.00"
                      value={amountText}
                      data-testid="quick-amount"
                      onValueChange={setAmountText}
                    />
                  </label>
                  <label className="qy-field">
                    <span className="qy-field__label">العملة</span>
                    <select
                      className="qy-select"
                      value={currency}
                      onChange={(event) => setCurrency(event.target.value)}
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.nameAr}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="qy-field">
                  <span className="qy-field__label">التصنيف</span>
                  <div className="qy-chips">
                    {chips.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        className="qy-chip"
                        aria-pressed={category === chip}
                        onClick={() => setCategory(chip)}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                  <input
                    className="qy-input"
                    value={category}
                    placeholder="أو اكتب تصنيفًا آخر..."
                    data-testid="quick-category"
                    onChange={(event) => setCategory(event.target.value)}
                  />
                </div>

                <div className="qy-field">
                  <span className="qy-field__label">طريقة الدفع</span>
                  <div className="qy-chips">
                    {CASH_METHODS.map((item) => (
                      <button
                        key={item}
                        type="button"
                        className="qy-chip"
                        aria-pressed={method === item}
                        onClick={() => setMethod(item)}
                      >
                        {METHOD_LABELS[item]}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="qy-field">
                  <span className="qy-field__label">ملاحظة (اختياري)</span>
                  <input
                    className="qy-input"
                    value={note}
                    placeholder="تفصيل سريع للحركة"
                    onChange={(event) => setNote(event.target.value)}
                  />
                </label>

                {error !== null ? (
                  <p className="qy-notice qy-notice--error" role="alert">
                    {error}
                  </p>
                ) : null}
                {savedNote !== null ? (
                  <p className="qy-notice qy-notice--ok" role="status">
                    {savedNote}
                  </p>
                ) : null}

                <button
                  type="button"
                  className="qy-btn qy-btn--primary qy-btn--block"
                  data-testid="quick-submit"
                  disabled={savingCash}
                  onClick={() => void submitCash()}
                >
                  <Check size={18} aria-hidden="true" />
                  <span>{savingCash ? 'جارٍ الحفظ...' : 'حفظ سريع'}</span>
                </button>
                <Link to="/cashbook" className="qy-link" onClick={closeAll}>
                  فتح شاشة الصندوق الكاملة
                </Link>
              </div>
            ) : null}

            {isDebt ? (
              <div className="qy-stack" data-testid="quick-debt-form">
                <div className="qy-field">
                  <div className="qy-row">
                    <span className="qy-field__label">
                      {mode === 'personal' ? 'الشخص' : 'العميل / المورد'}
                    </span>
                    {activeParties.length > 0 ? (
                      <button
                        type="button"
                        className="qy-btn qy-btn--ghost qy-btn--sm"
                        onClick={() => setCreatingParty(!creatingParty)}
                      >
                        {creatingParty ? 'اختيار من القائمة' : '+ شخص جديد'}
                      </button>
                    ) : null}
                  </div>
                  {creatingParty || activeParties.length === 0 ? (
                    <div className="qy-stack" style={{ gap: 8 }}>
                      <input
                        className="qy-input"
                        autoFocus
                        placeholder={mode === 'personal' ? 'اكتب اسم الشخص' : 'اكتب اسم العميل أو المورد'}
                        value={newPartyName}
                        data-testid="quick-new-party"
                        onChange={(event) => setNewPartyName(event.target.value)}
                      />
                      <input
                        className="qy-input"
                        inputMode="tel"
                        dir="ltr"
                        placeholder="رقم الهاتف (اختياري)"
                        value={newPartyPhone}
                        data-testid="quick-new-party-phone"
                        onChange={(event) => setNewPartyPhone(event.target.value)}
                      />
                    </div>
                  ) : (
                    <select
                      className="qy-select"
                      value={partyId}
                      data-testid="quick-party-select"
                      onChange={(event) => setPartyId(event.target.value)}
                    >
                      {activeParties.map((party) => (
                        <option key={party.id} value={party.id}>
                          {party.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="qy-grid-2">
                  <label className="qy-field">
                    <span className="qy-field__label">المبلغ</span>
                    <AmountInput
                      className="qy-input"
                      autoFocus={activeParties.length > 0 && !creatingParty}
                      placeholder="0.00"
                      value={amountText}
                      data-testid="quick-amount"
                      onValueChange={setAmountText}
                    />
                  </label>
                  <label className="qy-field">
                    <span className="qy-field__label">العملة</span>
                    <select
                      className="qy-select"
                      value={currency}
                      onChange={(event) => setCurrency(event.target.value)}
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.nameAr}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="qy-grid-2">
                  <label className="qy-field">
                    <span className="qy-field__label">موعد السداد (اختياري)</span>
                    <input
                      className="qy-input"
                      type="date"
                      value={dueDate}
                      onChange={(event) => setDueDate(event.target.value)}
                    />
                  </label>
                  <label className="qy-field">
                    <span className="qy-field__label">ملاحظة (اختياري)</span>
                    <input
                      className="qy-input"
                      value={note}
                      placeholder="مثال: فاتورة رقم 12"
                      onChange={(event) => setNote(event.target.value)}
                    />
                  </label>
                </div>

                {error !== null ? (
                  <p className="qy-notice qy-notice--error" role="alert">
                    {error}
                  </p>
                ) : null}
                {savedNote !== null ? (
                  <p className="qy-notice qy-notice--ok" role="status">
                    {savedNote}
                  </p>
                ) : null}

                <button
                  type="button"
                  className="qy-btn qy-btn--primary qy-btn--block"
                  disabled={busy}
                  data-testid="quick-submit"
                  onClick={() => void submitDebt()}
                >
                  <Check size={18} aria-hidden="true" />
                  <span>{busy ? 'جارٍ الحفظ...' : 'تسجيل الدين'}</span>
                </button>
                <Link to="/debts" className="qy-link" onClick={closeAll}>
                  فتح دفتر الديون الكامل
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
