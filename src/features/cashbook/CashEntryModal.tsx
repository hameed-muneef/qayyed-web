/**
 * Shared Quick-Add Modal for Cashbook entries ("+ دخل" / "− مصروف").
 *
 * Single Source of Truth: Both the Cashbook ("الصندوق"), Dashboard ("الرئيسية"), and Budget ("الميزانية")
 * screens render this exact component and submit through `useCashbook().add(...)` (or `commitSplitPayment`
 * when splitting across Cash/Bank/Credit), writing unified transactions to `qy.cashbook.entries` and `qy.debts.entries`.
 *
 * Includes:
 * - Hybrid Multi-Layer Voice-to-Entry (BYOK Groq -> System SpeechRecognizer -> Manual Fallback)
 * - Swipeable Quick Presets strip + Save/Delete custom presets
 * - Inline Calculator inside AmountInput (Minor-safe BigInt arithmetic)
 * - Business Split Payment ("تقسيم الدفعة") across Cash + Bank/Wallet + Credit/Debt with atomicity
 * - Instant Mini Receipt Card Image ("مشاركة سند صورة") right after saving
 */

import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookmarkPlus,
  Camera,
  Check,
  Image as ImageIcon,
  Plus,
  ScanLine,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import { AmountInput } from '../../components/AmountInput';
import { ReceiptShareModal } from '../../components/report/ReceiptShareModal';
import type { ReceiptCardData } from '../../components/report/receiptCard';
import { VoiceEntryButton } from '../../components/VoiceEntryButton';
import { exponentOf } from '../../domain/currencies';
import { amountTextPlain, formatIn, parseAmount, type Minor } from '../../domain/money';
import type { CashKind, Mode } from '../../domain/types';
import type { StoreReadState } from '../../lib/storage';
import type { ParsedVoiceEntry } from '../../lib/voiceEntry';
import { newId } from '../../lib/ids';
import { partyBalances } from '../debts/selectors';
import { entriesStore, partiesStore } from '../debts/store';
import { useStored as useDebtsStored } from '../debts/useStored';
import { creditLimitPolicyStore, creditLimitsStore, projectCreditLimit } from '../debts/whatsapp';
import { businessStore } from '../settings/store';
import { useStored as useSettingsStored } from '../settings/hooks';
import { customCategoriesStore, mergedCategoriesFor } from './categories';
import { compressImageFile } from './extras';
import { currencyFlag, fullCurrencyName } from './flags';
import {
  addQuickPreset,
  quickPresetsStore,
  removeQuickPreset,
  starterPresets,
  type QuickPreset,
} from './presets';
import type { DraftInput } from './selectors';
import { commitSplitPayment, type SplitLegInput } from './splitPayment';
import { CASH_METHODS, type CashMethod } from './store';
import { cashStrings as S } from './strings';
import type { CashbookApi } from './useCashbook';
import './cashbook.css';

const REASONS: Record<
  'amountEmpty' | 'amountInvalid' | 'amountZero' | 'method' | 'category' | 'reserved' | 'date' | 'future',
  string
> = {
  amountEmpty: S.amountEmpty,
  amountInvalid: S.amountInvalid,
  amountZero: S.amountZero,
  method: S.methodRefused,
  category: S.categoryRefused,
  reserved: S.reservedRefused,
  date: S.dateRefused,
  future: S.futureDateRefused,
};

const METHOD_LABELS: Readonly<Record<CashMethod, string>> = {
  cash: S.methodCash,
  transfer: S.methodTransfer,
  card: S.methodCard,
  cheque: S.methodCheque,
  wallet: S.methodWallet,
};

interface FormState {
  readonly kind: CashKind;
  readonly amountText: string;
  readonly category: string;
  readonly method: CashMethod;
  readonly party: string;
  readonly note: string;
  readonly dateIso: string;
}

interface SplitLegDraft {
  readonly id: string;
  readonly channel: CashMethod | 'credit';
  readonly amountText: string;
  readonly partyId: string;
}

export interface CashEntryModalProps {
  readonly open: boolean;
  readonly initialKind: CashKind;
  readonly currency: string;
  readonly initialCategory?: string;
  readonly initialAmountText?: string;
  readonly initialMethod?: CashMethod;
  /** A name and a note the sheet opens with, for a sentence that was spoken rather than typed. */
  readonly initialParty?: string;
  readonly initialNote?: string;
  /** True when the spoken sentence decided no kind: the sheet asks «النوع؟» instead of guessing one. */
  readonly askKind?: boolean;
  /** Chosen «دين» from that prompt: the debt sheet takes over with what the sentence already gave. */
  readonly onPickKindDebt?: () => void;
  readonly budgetCategories?: readonly string[];
  readonly mode: Mode;
  readonly today: string;
  readonly readState: StoreReadState;
  readonly suggestions: readonly string[];
  readonly add: CashbookApi['add'];
  readonly onClose: () => void;
  readonly onSaved: (kind: CashKind, currency: string) => void;
  readonly onPreviewReceipt?: (dataUrl: string) => void;
}

export function CashEntryModal({
  open,
  initialKind,
  currency,
  initialCategory = '',
  initialAmountText = '',
  initialMethod = 'cash',
  initialParty = '',
  initialNote = '',
  askKind = false,
  onPickKindDebt,
  budgetCategories,
  mode,
  today,
  readState,
  suggestions,
  add,
  onClose,
  onSaved,
  onPreviewReceipt,
}: CashEntryModalProps) {
  const [form, setForm] = useState<FormState>(() => ({
    kind: initialKind,
    amountText: initialAmountText,
    category: initialCategory,
    method: initialMethod,
    party: initialParty,
    note: initialNote,
    dateIso: today,
  }));
  const [askingKind, setAskingKind] = useState<boolean>(askKind);
  const [receiptDraft, setReceiptDraft] = useState<string | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [presetMsg, setPresetMsg] = useState<string | null>(null);

  // Split payment state
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitLegs, setSplitLegs] = useState<readonly SplitLegDraft[]>([]);
  const [savingSplit, setSavingSplit] = useState(false);

  // Post-save Mini Receipt Card prompt
  const [savedReceipt, setSavedReceipt] = useState<ReceiptCardData | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);

  const [savedPresets] = useSettingsStored(quickPresetsStore);
  const [customCategories] = useSettingsStored(customCategoriesStore);
  const [business] = useSettingsStored(businessStore);
  const parties = useDebtsStored(partiesStore);
  const debtEntries = useDebtsStored(entriesStore);
  const limits = useDebtsStored(creditLimitsStore);
  const limitPolicy = useDebtsStored(creditLimitPolicyStore);

  const activeParties = useMemo(() => parties.filter((p) => p.archivedAt === null), [parties]);

  useEffect(() => {
    if (!open) return;
    setForm({
      kind: initialKind,
      amountText: initialAmountText,
      category: initialCategory,
      party: initialParty,
      note: initialNote,
      method: initialMethod,
      dateIso: today,
    });
    setAskingKind(askKind);
    setReceiptDraft(null);
    setOcrBusy(false);
    setOcrNotice(null);
    setError(null);
    setPresetMsg(null);
    setSplitEnabled(false);
    setSplitLegs([]);
    setSavedReceipt(null);
    setReceiptModalOpen(false);
  }, [
    open,
    initialKind,
    initialCategory,
    initialAmountText,
    initialMethod,
    initialParty,
    initialNote,
    today,
  ]);

  const presetChips = useMemo(() => {
    const merged: string[] = [];
    if (form.kind === 'EXPENSE' && budgetCategories !== undefined) {
      for (const cat of budgetCategories) {
        if (!merged.includes(cat)) merged.push(cat);
      }
    }
    const base = mergedCategoriesFor(mode, form.kind, customCategories);
    for (const cat of base) {
      if (!merged.includes(cat) && merged.length < 12) merged.push(cat);
    }
    for (const cat of suggestions) {
      if (!merged.includes(cat) && merged.length < 14) merged.push(cat);
    }
    return merged;
  }, [mode, form.kind, budgetCategories, customCategories, suggestions]);

  const exponent = exponentOf(currency);
  const totalMinor = useMemo(() => {
    const parsed = parseAmount(form.amountText, exponent);
    return parsed !== null && parsed > 0 ? parsed : (0 as Minor);
  }, [form.amountText, exponent]);

  const splitSummary = useMemo(() => {
    let sum = 0;
    for (const leg of splitLegs) {
      const m = parseAmount(leg.amountText, exponent);
      if (m !== null && m > 0) sum += m;
    }
    const remaining = (totalMinor - sum) as Minor;
    return { sum: sum as Minor, remaining, matched: totalMinor > 0 && remaining === 0 };
  }, [splitLegs, totalMinor, exponent]);

  if (!open) return null;

  const curName = fullCurrencyName(currency);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (error !== null) setError(null);
  };

  const applyVoiceParsed = (parsed: ParsedVoiceEntry): void => {
    setForm((current) => ({
      ...current,
      kind: parsed.kind === 'INCOME' || parsed.kind === 'EXPENSE' ? parsed.kind : current.kind,
      amountText: parsed.amountText ?? current.amountText,
      category: parsed.category ?? current.category,
      party: parsed.partyName ?? current.party,
      note: parsed.note,
    }));
    setError(null);
  };

  /** A kind picked by button or by a single spoken word. Only the kind moves; the fields stay as the parse left them. */
  const pickKind = (kind: CashKind): void => {
    setForm((current) => ({ ...current, kind }));
    setAskingKind(false);
  };

  const applyKindByVoice = (parsed: ParsedVoiceEntry): void => {
    if (parsed.kind === 'INCOME' || parsed.kind === 'EXPENSE') {
      pickKind(parsed.kind);
      return;
    }
    if (parsed.kind === 'DEBT' || parsed.kind === 'PAYMENT') {
      onPickKindDebt?.();
    }
  };

  const applyQuickPreset = (preset: Omit<QuickPreset, 'id'>): void => {
    setForm((current) => ({
      ...current,
      kind: preset.kind,
      category: preset.category || current.category,
      method: preset.method,
      note: preset.note || current.note,
      amountText:
        preset.amountMinor > 0
          ? amountTextPlain(preset.amountMinor, exponentOf(preset.currency))
          : current.amountText,
    }));
    setError(null);
  };

  const saveCurrentAsPreset = (): void => {
    const label = (form.note.trim() || form.category.trim()).slice(0, 28);
    if (label === '') {
      setPresetMsg('اختر تصنيفاً أو اكتب ملاحظة أولاً لحفظها كقالب سريع.');
      return;
    }
    const minor = parseAmount(form.amountText, exponent) ?? (0 as Minor);
    const created = addQuickPreset({
      label: minor > 0 ? `${label} (${formatIn(currency, minor)})` : label,
      kind: form.kind,
      amountMinor: minor > 0 ? minor : (0 as Minor),
      currency,
      category: form.category.trim() || label,
      method: form.method,
      note: form.note.trim(),
    });
    if (created !== null) {
      setPresetMsg('تم حفظ القالب السريع «' + created.label + '».');
    }
  };

  const toggleSplit = (): void => {
    if (splitEnabled) {
      setSplitEnabled(false);
      setSplitLegs([]);
      setError(null);
      return;
    }
    const half = totalMinor > 1 ? Math.floor(totalMinor / 2) : 0;
    const rest = totalMinor > 1 ? totalMinor - half : 0;
    const defaultPartyId = activeParties[0]?.id ?? '';
    setSplitEnabled(true);
    setSplitLegs([
      {
        id: newId(),
        channel: 'cash',
        amountText: half > 0 ? amountTextPlain(half as Minor, exponent) : '',
        partyId: '',
      },
      {
        id: newId(),
        channel: activeParties.length > 0 ? 'credit' : 'transfer',
        amountText: rest > 0 ? amountTextPlain(rest as Minor, exponent) : '',
        partyId: defaultPartyId,
      },
    ]);
    setError(null);
  };

  const updateLeg = (id: string, patch: Partial<SplitLegDraft>): void => {
    setSplitLegs((current) => current.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    if (error !== null) setError(null);
  };

  const addLeg = (): void => {
    setSplitLegs((current) => [
      ...current,
      {
        id: newId(),
        channel: 'transfer',
        amountText: splitSummary.remaining > 0 ? amountTextPlain(splitSummary.remaining, exponent) : '',
        partyId: activeParties[0]?.id ?? '',
      },
    ]);
  };

  const removeLeg = (id: string): void => {
    setSplitLegs((current) => (current.length <= 2 ? current : current.filter((l) => l.id !== id)));
  };

  const onReceiptFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    if (file === undefined) return;
    setOcrNotice(null);
    try {
      const compressed = await compressImageFile(file);
      setReceiptDraft(compressed);
    } catch {
      setError('تعذّرت قراءة صورة الإيصال. اختر صورة صالحة.');
    }
  };

  const scanReceiptWithOcr = async (): Promise<void> => {
    if (receiptDraft === null || ocrBusy) return;
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(receiptDraft);
    if (!match) {
      setOcrNotice('صيغة الصورة غير مدعومة للمسح التلقائي.');
      return;
    }
    setOcrBusy(true);
    setOcrNotice(null);
    try {
      const res = await fetch('/api/ocr/receipt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: match[2],
          mimeType: match[1],
          defaultCurrency: currency,
          categories: presetChips,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          amount?: string | number | null;
          dateIso?: string | null;
          category?: string | null;
          merchant?: string | null;
          note?: string | null;
          kind?: 'INCOME' | 'EXPENSE' | null;
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        setOcrNotice(json.error ?? 'تعذّرت قراءة بيانات الفاتورة. تأكد من الاتصال بالإنترنت.');
        return;
      }
      const d = json.data;
      const rawAmount =
        typeof d.amount === 'number'
          ? d.amount > 0
            ? String(d.amount)
            : ''
          : typeof d.amount === 'string'
            ? d.amount.replace(/[^\d.]/g, '').trim()
            : '';
      const validAmount = /^\d+(\.\d+)?$/.test(rawAmount) && Number(rawAmount) > 0 ? rawAmount : '';
      setForm((cur) => ({
        ...cur,
        kind: d.kind === 'INCOME' || d.kind === 'EXPENSE' ? d.kind : cur.kind,
        amountText: validAmount !== '' ? validAmount : cur.amountText,
        dateIso:
          typeof d.dateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.dateIso) && d.dateIso <= today
            ? d.dateIso
            : cur.dateIso,
        category:
          typeof d.category === 'string' && d.category.trim() !== '' ? d.category.trim() : cur.category,
        party: typeof d.merchant === 'string' && d.merchant.trim() !== '' ? d.merchant.trim() : cur.party,
        note: typeof d.note === 'string' && d.note.trim() !== '' ? d.note.trim() : cur.note,
      }));
      setOcrNotice('تم استخراج بيانات الفاتورة تلقائياً — راجعها ثم اضغط حفظ.');
    } catch {
      setOcrNotice('تعذّر الاتصال بخدمة قراءة الفواتير (يعمل القيد اليدوي أوفلاين بالكامل).');
    } finally {
      setOcrBusy(false);
    }
  };

  const submit = async () => {
    if (readState === 'unreadable') {
      setError(S.unreadable);
      return;
    }

    if (splitEnabled) {
      if (form.category.trim() === '') {
        setError(REASONS.category);
        return;
      }
      if (totalMinor <= 0) {
        setError(REASONS.amountInvalid);
        return;
      }
      const legs: SplitLegInput[] = [];
      for (const draft of splitLegs) {
        const m = parseAmount(draft.amountText, exponent);
        if (m === null || m <= 0) continue;
        legs.push({
          id: draft.id,
          channel: draft.channel,
          amountMinor: m,
          partyId: draft.channel === 'credit' ? draft.partyId : undefined,
        });
      }
      setSavingSplit(true);
      const outcome = await commitSplitPayment({
        kind: form.kind,
        category: form.category.trim(),
        currency,
        totalMinor,
        dateIso: form.dateIso,
        note: form.note,
        legs,
      });
      setSavingSplit(false);
      if (!outcome.ok) {
        setError(outcome.reason);
        return;
      }
      const creditLeg = legs.find((l) => l.channel === 'credit');
      const creditParty = creditLeg ? activeParties.find((p) => p.id === creditLeg.partyId) : undefined;
      const paidNowMinor = (totalMinor - (creditLeg?.amountMinor ?? 0)) as Minor;
      setSavedReceipt({
        receiptType: form.kind === 'INCOME' ? 'receipt' : 'voucher',
        businessName: business.name,
        partyName: creditParty?.name ?? (form.party.trim() || form.category.trim()),
        reference: outcome.reference,
        dateIso: form.dateIso,
        paidMinor: paidNowMinor > 0 ? paidNowMinor : totalMinor,
        remainingMinor: creditLeg ? creditLeg.amountMinor : null,
        currency,
        methodLabel: 'دفعة مقسّمة',
        note: form.note.trim() || form.category.trim(),
      });
      setError(null);
      onSaved(form.kind, currency);
      return;
    }

    const result = add({ ...form, currency } satisfies DraftInput, receiptDraft);
    if (!result.ok) {
      setError(REASONS[result.reason]);
      return;
    }
    setError(null);
    setReceiptDraft(null);
    onSaved(form.kind, currency);
    onClose();
  };

  const hasBudgetCats = budgetCategories !== undefined && budgetCategories.length > 0;
  const presetsToRender =
    savedPresets.length > 0
      ? savedPresets
      : starterPresets(mode, currency).map((p, idx) => ({ ...p, id: `starter-${idx}` }));
  const usingStarters = savedPresets.length === 0;

  return (
    <>
      <div
        className="qy-cash__sheet"
        role="dialog"
        aria-modal="true"
        aria-label={form.kind === 'INCOME' ? 'إضافة دخل' : 'تسجيل مصروف'}
        onClick={onClose}
      >
        <div className="qy-cash__sheet-panel" onClick={(event) => event.stopPropagation()}>
          <div className="qy-cash__sheet-head">
            <h2 className="qy-cash__sheet-title">{form.kind === 'INCOME' ? '+ دخل' : '− مصروف'}</h2>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <VoiceEntryButton onParsed={applyVoiceParsed} />
              <button type="button" className="qy-cash__close-btn" aria-label="إغلاق" onClick={onClose}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </div>

          {askingKind ? (
            <div className="qy-cash__kind-prompt" data-testid="voice-kind-prompt">
              <span className="qy-cash__kind-question">النوع؟</span>
              <div className="qy-cash__kind-prompt-row">
                <button
                  type="button"
                  className="qy-btn qy-btn--tonal qy-btn--sm"
                  data-testid="voice-kind-expense"
                  onClick={() => pickKind('EXPENSE')}
                >
                  مصروف
                </button>
                <button
                  type="button"
                  className="qy-btn qy-btn--tonal qy-btn--sm"
                  data-testid="voice-kind-income"
                  onClick={() => pickKind('INCOME')}
                >
                  دخل
                </button>
                <button
                  type="button"
                  className="qy-btn qy-btn--tonal qy-btn--sm"
                  data-testid="voice-kind-debt"
                  onClick={() => onPickKindDebt?.()}
                >
                  دين
                </button>
                {/* It listens only when pressed: no open microphone while the question is on screen. */}
                <VoiceEntryButton onParsed={applyKindByVoice} compact />
              </div>
            </div>
          ) : null}

          {savedReceipt !== null ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                padding: '12px 4px',
                textAlign: 'center',
              }}
              data-testid="split-saved-success"
            >
              <p style={{ margin: 0, fontWeight: 800, color: '#1e3a5f', fontSize: '0.96rem' }}>
                تم تسجيل الدفعة المقسّمة بنجاح في الصندوق والديون
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  type="button"
                  className="qy-btn qy-btn--primary"
                  style={{ background: '#6d28d9', borderColor: '#6d28d9' }}
                  onClick={() => setReceiptModalOpen(true)}
                  data-testid="open-receipt-card-btn"
                >
                  <ImageIcon size={16} aria-hidden="true" />
                  <span>مشاركة سند (صورة)</span>
                </button>
                <button type="button" className="qy-btn qy-btn--tonal" onClick={onClose}>
                  تم
                </button>
              </div>
            </div>
          ) : (
            <form
              className="qy-cash__form"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              {/* Quick Presets Swipeable Strip */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}
                >
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>
                    القوالب السريعة
                  </span>
                  <button
                    type="button"
                    onClick={saveCurrentAsPreset}
                    data-testid="save-quick-preset-btn"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: '#6d28d9',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      cursor: 'pointer',
                    }}
                  >
                    <BookmarkPlus size={13} aria-hidden="true" />
                    <span>حفظ كقالب سريع</span>
                  </button>
                </div>
                <div
                  style={{
                    display: 'flex',
                    gap: 6,
                    overflowX: 'auto',
                    paddingBottom: 2,
                    scrollbarWidth: 'none',
                  }}
                  data-testid="quick-presets-strip"
                >
                  {presetsToRender.map((preset) => (
                    <span
                      key={preset.id}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        flexShrink: 0,
                        borderRadius: 999,
                        border: '1px solid #e2e8f0',
                        background: '#f8fafc',
                        padding: '4px 10px',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => applyQuickPreset(preset)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#1e3a5f',
                          fontSize: '0.77rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          padding: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                      >
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: '50%',
                            background: preset.kind === 'INCOME' ? '#10b981' : '#ef4444',
                          }}
                          aria-hidden="true"
                        />
                        <span>{preset.label}</span>
                      </button>
                      {!usingStarters ? (
                        <button
                          type="button"
                          aria-label={'حذف القالب ' + preset.label}
                          onClick={() => removeQuickPreset(preset.id)}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: '#94a3b8',
                            cursor: 'pointer',
                            padding: 0,
                            display: 'inline-flex',
                          }}
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      ) : null}
                    </span>
                  ))}
                </div>
                {presetMsg !== null ? (
                  <span style={{ fontSize: '0.74rem', color: '#6d28d9', fontWeight: 600 }}>{presetMsg}</span>
                ) : null}
              </div>

              <div className="qy-cash__kind" role="group" aria-label="نوع الحركة">
                <button
                  type="button"
                  data-kind="INCOME"
                  aria-pressed={form.kind === 'INCOME'}
                  data-testid="cashbook-kind-income"
                  onClick={() => set('kind', 'INCOME')}
                >
                  <ArrowDownLeft size={16} aria-hidden="true" />
                  <span>{S.income}</span>
                </button>
                <button
                  type="button"
                  data-kind="EXPENSE"
                  aria-pressed={form.kind === 'EXPENSE'}
                  data-testid="cashbook-kind-expense"
                  onClick={() => set('kind', 'EXPENSE')}
                >
                  <ArrowUpRight size={16} aria-hidden="true" />
                  <span>{S.expense}</span>
                </button>
              </div>

              <div className="qy-cash__amount-hero">
                <AmountInput
                  className="qy-cash__amount-input"
                  data-testid="cashbook-amount"
                  placeholder="0.00"
                  autoFocus
                  calculator
                  exponent={exponent}
                  aria-label={S.amount}
                  value={form.amountText}
                  onValueChange={(next) => set('amountText', next)}
                />
                <span className="qy-cash__entry-cur-tag" data-testid="cashbook-active-entry-currency">
                  <span aria-hidden="true">{currencyFlag(currency)}</span>
                  <span>{curName}</span>
                </span>
              </div>

              <div className="qy-cash__field">
                <span>
                  {hasBudgetCats && form.kind === 'EXPENSE' ? 'بند الميزانية / التصنيف' : S.category}
                </span>
                <div className="qy-chips">
                  {presetChips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      className="qy-chip"
                      aria-pressed={form.category === chip}
                      onClick={() => set('category', chip)}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
                <input
                  data-testid="cashbook-category"
                  list="cashbook-categories"
                  placeholder={
                    hasBudgetCats && form.kind === 'EXPENSE'
                      ? 'اختر بند الميزانية أو اكتب التصنيف...'
                      : 'اختر أو اكتب التصنيف...'
                  }
                  value={form.category}
                  onChange={(event) => set('category', event.target.value)}
                />
                <datalist id="cashbook-categories">
                  {presetChips.map((category) => (
                    <option key={category} value={category} />
                  ))}
                </datalist>
              </div>

              {/* Payment method OR Split Payment Toggle (Business-focused) */}
              <div className="qy-cash__field">
                <div
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
                >
                  <span>{S.method}</span>
                  {mode === 'business' ? (
                    <button
                      type="button"
                      onClick={toggleSplit}
                      aria-pressed={splitEnabled}
                      data-testid="cashbook-split-toggle"
                      style={{
                        border: '1px solid ' + (splitEnabled ? '#6d28d9' : '#e2e8f0'),
                        background: splitEnabled ? '#f3e8ff' : '#f8fafc',
                        color: splitEnabled ? '#6d28d9' : '#1e3a5f',
                        borderRadius: 999,
                        padding: '3px 10px',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        cursor: 'pointer',
                      }}
                    >
                      <Split size={13} aria-hidden="true" />
                      <span>تقسيم الدفعة</span>
                    </button>
                  ) : null}
                </div>

                {!splitEnabled ? (
                  <div className="qy-chips" role="group" aria-label={S.method}>
                    {CASH_METHODS.map((method) => (
                      <button
                        key={method}
                        type="button"
                        className="qy-chip"
                        aria-pressed={form.method === method}
                        onClick={() => set('method', method)}
                      >
                        {METHOD_LABELS[method]}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      padding: 10,
                      borderRadius: 12,
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                    }}
                    data-testid="split-payment-box"
                  >
                    {splitLegs.map((leg, idx) => {
                      const legMinor = parseAmount(leg.amountText, exponent) ?? (0 as Minor);
                      const creditProjection =
                        leg.channel === 'credit' &&
                        form.kind === 'INCOME' &&
                        leg.partyId !== '' &&
                        legMinor > 0
                          ? projectCreditLimit(
                              partyBalances(debtEntries, leg.partyId),
                              limits[leg.partyId],
                              currency,
                              legMinor,
                              limitPolicy,
                            )
                          : null;

                      return (
                        <div
                          key={leg.id}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                            padding: 8,
                            borderRadius: 10,
                            background: '#ffffff',
                            border: '1px solid #e2e8f0',
                          }}
                        >
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '1fr 1fr auto',
                              gap: 6,
                              alignItems: 'center',
                            }}
                          >
                            <select
                              value={leg.channel}
                              aria-label={'طريقة الجزء ' + String(idx + 1)}
                              onChange={(e) =>
                                updateLeg(leg.id, { channel: e.target.value as CashMethod | 'credit' })
                              }
                            >
                              <option value="cash">نقداً</option>
                              <option value="transfer">بنك / تحويل</option>
                              <option value="wallet">محفظة</option>
                              <option value="card">بطاقة</option>
                              <option value="credit">آجل (دين)</option>
                            </select>

                            <AmountInput
                              value={leg.amountText}
                              placeholder="المبلغ"
                              data-testid={`split-leg-amount-${idx}`}
                              onValueChange={(next) => updateLeg(leg.id, { amountText: next })}
                            />

                            {splitLegs.length > 2 ? (
                              <button
                                type="button"
                                aria-label="حذف الجزء"
                                onClick={() => removeLeg(leg.id)}
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  color: '#94a3b8',
                                  cursor: 'pointer',
                                  padding: 4,
                                }}
                              >
                                <Trash2 size={15} aria-hidden="true" />
                              </button>
                            ) : (
                              <span />
                            )}
                          </div>

                          {leg.channel === 'credit' ? (
                            <select
                              value={leg.partyId}
                              aria-label="الطرف للجزء الآجل"
                              data-testid={`split-leg-party-${idx}`}
                              onChange={(e) => updateLeg(leg.id, { partyId: e.target.value })}
                            >
                              <option value="">اختر العميل / المورد…</option>
                              {activeParties.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          ) : null}

                          {creditProjection !== null &&
                          (creditProjection.state === 'near' || creditProjection.state === 'exceeded') ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                fontSize: '0.75rem',
                                fontWeight: 700,
                                color: '#1e3a5f',
                              }}
                            >
                              <span
                                style={{
                                  width: 7,
                                  height: 7,
                                  borderRadius: '50%',
                                  background: creditProjection.state === 'exceeded' ? '#ef4444' : '#f59e0b',
                                }}
                                aria-hidden="true"
                              />
                              <span>
                                {creditProjection.state === 'exceeded'
                                  ? creditProjection.blocked
                                    ? 'تجاوز سقف الائتمان (ممنوع حسب الإعداد)'
                                    : 'تجاوز سقف الائتمان (' + String(creditProjection.percent) + '%)'
                                  : 'قريب من سقف الائتمان (' + String(creditProjection.percent) + '%)'}
                              </span>
                            </span>
                          ) : null}
                        </div>
                      );
                    })}

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '0.78rem',
                        color: '#1e3a5f',
                      }}
                    >
                      <button
                        type="button"
                        onClick={addLeg}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#6d28d9',
                          fontWeight: 700,
                          fontSize: '0.76rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          cursor: 'pointer',
                        }}
                      >
                        <Plus size={14} aria-hidden="true" />
                        <span>إضافة جزء آخر</span>
                      </button>

                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: splitSummary.matched ? '#10b981' : '#f59e0b',
                          }}
                          aria-hidden="true"
                        />
                        {splitSummary.matched ? (
                          <span>المجموع مطابق 100%</span>
                        ) : (
                          <span>
                            المتبقي للتوزيع:{' '}
                            <bdi dir="ltr">
                              {formatIn(currency, Math.abs(splitSummary.remaining) as Minor)}
                            </bdi>
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <details className="qy-cash__more">
                <summary>
                  <span>تفاصيل إضافية</span>
                  <span className="qy-cash__sub">اختياري</span>
                </summary>
                <div className="qy-cash__more-body">
                  <div className="qy-cash__grid">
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
                    <label className="qy-cash__field">
                      {mode === 'personal' ? 'المكان أو الشخص' : S.party}
                      <input
                        data-testid="cashbook-party"
                        placeholder="اختياري"
                        value={form.party}
                        onChange={(event) => set('party', event.target.value)}
                      />
                    </label>
                  </div>

                  <label className="qy-cash__field">
                    {S.note}
                    <input
                      data-testid="cashbook-note"
                      placeholder="ملاحظة..."
                      value={form.note}
                      onChange={(event) => set('note', event.target.value)}
                    />
                  </label>

                  <div className="qy-receipt-row">
                    <label className="qy-btn qy-btn--tonal qy-btn--sm" style={{ cursor: 'pointer' }}>
                      <Camera size={16} aria-hidden="true" />
                      <span>{receiptDraft === null ? 'صورة فاتورة' : 'تغيير الصورة'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        data-testid="cashbook-receipt-input"
                        onChange={(event) => void onReceiptFile(event)}
                      />
                    </label>
                    {receiptDraft !== null ? (
                      <>
                        <img
                          src={receiptDraft}
                          alt="معاينة الإيصال"
                          className="qy-receipt-thumb"
                          onClick={() => onPreviewReceipt?.(receiptDraft)}
                        />
                        <button
                          type="button"
                          className="qy-btn qy-btn--primary qy-btn--sm"
                          disabled={ocrBusy}
                          data-testid="cashbook-ocr-scan"
                          onClick={() => void scanReceiptWithOcr()}
                        >
                          <ScanLine size={14} aria-hidden="true" />
                          <span>{ocrBusy ? 'جارٍ القراءة…' : 'قراءة الفاتورة'}</span>
                        </button>
                        <button
                          type="button"
                          className="qy-btn qy-btn--ghost qy-btn--sm"
                          onClick={() => {
                            setReceiptDraft(null);
                            setOcrNotice(null);
                          }}
                        >
                          إزالة
                        </button>
                      </>
                    ) : null}
                  </div>
                  {ocrNotice !== null ? (
                    <span style={{ fontSize: '0.76rem', color: '#6d28d9', fontWeight: 700 }} role="status">
                      {ocrNotice}
                    </span>
                  ) : null}
                </div>
              </details>

              {error === null ? null : (
                <p className="qy-cash__error" role="alert" data-testid="cashbook-error">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={savingSplit}
                className={
                  form.kind === 'INCOME'
                    ? 'qy-cash__action-btn qy-cash__action-btn--income'
                    : 'qy-cash__action-btn qy-cash__action-btn--expense'
                }
                data-testid="cashbook-save"
                aria-disabled={readState === 'unreadable'}
              >
                <Check size={18} aria-hidden="true" />
                <span>
                  {splitEnabled ? 'حفظ الدفعة المقسّمة' : form.kind === 'INCOME' ? 'حفظ الدخل' : 'حفظ المصروف'}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>

      <ReceiptShareModal
        open={receiptModalOpen}
        data={savedReceipt}
        onClose={() => {
          setReceiptModalOpen(false);
          onClose();
        }}
      />
    </>
  );
}
