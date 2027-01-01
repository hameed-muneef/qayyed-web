import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Pencil, Sparkles, Trash2, X } from 'lucide-react';
import { useRouter } from '../app/router';
import { AmountInput } from './AmountInput';
import { VoiceStatus } from './VoiceStatus';
import { readTypedSentence as readTypedSentenceFromLib } from '../lib/voiceUnderstand';
import { useVoiceCapture, type VoiceCapture } from './useVoiceCapture';
import { CURRENCIES, exponentOf } from '../domain/currencies';
import { formatDisplayIn, formatIn, parseAmount } from '../domain/money';
import type { CashKind, Side } from '../domain/types';
import { addDays, todayIso } from '../lib/dates';
import type { ParsedVoiceEntry } from '../lib/voiceEntry';
import {
  canQuickConfirmCashVoice,
  needsKindConfirmation,
  stashPendingAskQuestion,
  voiceWarningsFor,
} from '../lib/voiceGuidance';
import { normalizeSpeech } from '../lib/voiceLexicon';
import { subscribeVoiceHandoff } from '../lib/voiceHandoff';
import { crossCurrencyGuard, type CrossCurrencyNotice } from '../lib/crossCurrency';
import { CrossCurrencyAsk } from './CrossCurrencyAsk';
import {
  applyLocalVoiceLearning,
  checkAmountAnomaly,
  detectSplitProposal,
  extractVoiceDueDate,
  inspectPartyLedgerContext,
  parseBatchVoiceEntries,
  recordVoiceLearning,
  resolveVoiceCategoryForUI,
  suggestSmartCategory,
  type VoiceBatchItem,
  type VoiceSplitProposal,
} from '../lib/voiceSmart';
import { CashEntryModal } from '../features/cashbook/CashEntryModal';
import { customCategoriesStore, mergedCategoriesFor } from '../features/cashbook/categories';
import { fullCurrencyName } from '../features/cashbook/flags';
import { categoriesOf } from '../features/cashbook/selectors';
import { CASH_METHODS, cashbookStore, type CashMethod } from '../features/cashbook/store';
import { stagedBatchStore } from '../features/cashbook/stagedStore';
import { newId } from '../lib/ids';
import { commitVoiceBatch, planBatchIds } from '../features/cashbook/batchSave';
import { recordAuditEvent } from '../lib/auditLog';
import { settleWrites, writeFailureFor } from '../lib/storage';
import { useCashbook } from '../features/cashbook/useCashbook';
import { budgetAlertsStore } from '../features/budgets/helpers';
import { budgetsStore } from '../features/budgets/store';
import { partyBalances } from '../features/debts/selectors';
import { entriesStore, partiesStore } from '../features/debts/store';
import { REFUSALS as DEBT_REFUSALS } from '../features/debts/strings';
import { useStored } from '../features/debts/useStored';
import { creditLimitPolicyStore, creditLimitsStore, projectCreditLimit } from '../features/debts/whatsapp';
import { addEntry, addParty } from '../features/debts/write';
import { budgetSummaryForCurrency } from '../features/home/dashboardHelpers';
import { routeForVoice } from '../features/home/voiceRoute';
import { businessStore, prefsStore } from '../features/settings/store';
import '../features/cashbook/cashbook.css';

export interface GlobalVoiceController {
  readonly voice: VoiceCapture;
  readonly overlay: React.ReactElement | null;
}

const BATCH_METHOD_LABELS: Readonly<Record<CashMethod, string>> = {
  cash: 'نقداً',
  transfer: 'تحويل / بنك',
  wallet: 'محفظة',
  card: 'بطاقة',
  cheque: 'شيك',
};

/**
 * Global Voice-to-Entry controller mounted in AppShell so the center bottom-bar microphone works identically from
 * every screen (Home, Cashbook, Debts, Budgets, Settings). Supports single entries, auto-split payments, multi-entry
 * batches, ledger-aware party direction, due dates, local learning, anomaly alerts, and spoken questions — and NEVER
 * saves silently without merchant confirmation.
 */
export function useGlobalVoiceDock(): GlobalVoiceController {
  const { navigate } = useRouter();
  const cashbook = useCashbook();
  const business = useStored(businessStore);
  const prefs = useStored(prefsStore);
  const parties = useStored(partiesStore);
  const entries = useStored(entriesStore);
  const budgets = useStored(budgetsStore);
  const alertSettings = useStored(budgetAlertsStore);
  const creditLimits = useStored(creditLimitsStore);
  const limitPolicy = useStored(creditLimitPolicyStore);
  const customCategories = useStored(customCategoriesStore);

  const today = todayIso();
  const mode = prefs.mode;
  const defaultCurrency = business.defaultCurrency !== '' ? business.defaultCurrency : 'YER';

  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [cashModalKind, setCashModalKind] = useState<CashKind>('EXPENSE');
  const [cashModalCurrency, setCashModalCurrency] = useState(defaultCurrency);
  const [cashModalPrefill, setCashModalPrefill] = useState<{
    readonly category: string;
    readonly amountText: string;
    readonly method: CashMethod;
    readonly dateIso: string;
    readonly party: string;
    readonly note: string;
    readonly transcript: string | null;
    readonly warnings: readonly string[];
    readonly detectedAmounts: readonly string[];
    readonly infoNote: string | null;
    readonly splitProposal: VoiceSplitProposal | null;
  }>({
    category: '',
    amountText: '',
    method: 'cash',
    dateIso: today,
    party: '',
    note: '',
    transcript: null,
    warnings: [],
    detectedAmounts: [],
    infoNote: null,
    splitProposal: null,
  });
  const [pendingVoice, setPendingVoice] = useState<ParsedVoiceEntry | null>(null);
  const [questionPrompt, setQuestionPrompt] = useState<ParsedVoiceEntry | null>(null);
  const [quickConfirm, setQuickConfirm] = useState<{
    readonly kind: CashKind;
    readonly currency: string;
    readonly category: string;
    readonly amountText: string;
    readonly method: CashMethod;
    readonly dateIso: string;
    readonly party: string;
    readonly note: string;
    readonly transcript: string;
    readonly infoNote: string | null;
    /** False when the sentence named no day: the card then prints the default date instead of leaving it implicit. */
    readonly dateWasSaid: boolean;
  } | null>(null);
  const [quickConfirmError, setQuickConfirmError] = useState<string | null>(null);

  // Batch multi-entry review state («صرفت 2000 بنزين و3000 غداء و1500 قهوة»)
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchTranscript, setBatchTranscript] = useState('');
  const [batchItems, setBatchItems] = useState<readonly VoiceBatchItem[]>([]);
  const [batchError, setBatchError] = useState<string | null>(null);
  // A save in flight: the button says so and cannot be pressed twice, and no figure on screen moves until the
  // device has the rows.
  const [batchSaving, setBatchSaving] = useState(false);

  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const [debtEntryType, setDebtEntryType] = useState<'DEBT' | 'PAYMENT'>('DEBT');
  const [debtSide, setDebtSide] = useState<Side | null>('RECEIVABLE');
  const [debtCurrency, setDebtCurrency] = useState(defaultCurrency);
  const [debtPartyId, setDebtPartyId] = useState('');
  const [debtNewParty, setDebtNewParty] = useState('');
  const [debtCreatingParty, setDebtCreatingParty] = useState(false);
  const [debtAmount, setDebtAmount] = useState('');
  const [debtEntryDate, setDebtEntryDate] = useState(today);
  const [debtDueDate, setDebtDueDate] = useState('');
  const [debtDesc, setDebtDesc] = useState('');
  const [debtError, setDebtError] = useState<string | null>(null);
  /** The cross-currency line for the debt sheet's draft, once it has been shown; cleared when the draft changes. */
  const [debtCrossAsk, setDebtCrossAsk] = useState<CrossCurrencyNotice | null>(null);
  const [debtCrossRead, setDebtCrossRead] = useState(false);
  const [debtVoiceMeta, setDebtVoiceMeta] = useState<{
    readonly transcript: string | null;
    readonly warnings: readonly string[];
    readonly detectedAmounts: readonly string[];
    readonly infoNote: string | null;
    readonly hasSpokenExtras: boolean;
  }>({ transcript: null, warnings: [], detectedAmounts: [], infoNote: null, hasSpokenExtras: false });

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  // One id per row of the batch, kept across a retry so a refused write cannot leave duplicates behind.
  const batchRowIds = useRef<string[]>([]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const activeParties = useMemo(() => parties.filter((p) => p.archivedAt === null), [parties]);
  const activePartyNames = useMemo(() => activeParties.map((p) => p.name), [activeParties]);
  const existingCategories = useMemo(() => categoriesOf(cashbook.items), [cashbook.items]);
  const activeBudgetCategories = useMemo(() => {
    const summary = budgetSummaryForCurrency(
      budgets,
      cashbook.items,
      cashModalCurrency,
      today,
      alertSettings.nearPercent,
    );
    return summary.budget ? summary.budget.lines.map((l) => l.category) : [];
  }, [budgets, cashbook.items, cashModalCurrency, today, alertSettings.nearPercent]);

  const showToast = (msg: string): void => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 2800);
  };

  const resolveSpokenCurrency = (parsed: ParsedVoiceEntry): string => {
    if (parsed.currency !== null && CURRENCIES.some((c) => c.code === parsed.currency)) {
      return parsed.currency;
    }
    return defaultCurrency;
  };

  const resolveSpokenDate = (offsetDays: number): string => {
    if (offsetDays === 0) return today;
    const candidate = addDays(today, offsetDays);
    return candidate <= today ? candidate : today;
  };

  const openDebtFromVoice = (
    parsed: ParsedVoiceEntry,
    entryType: 'DEBT' | 'PAYMENT',
    side: Side,
    extraInfo?: string | null,
    extraWarning?: string | null,
  ): void => {
    const cur = resolveSpokenCurrency(parsed);
    const extractedDue = entryType === 'DEBT' ? extractVoiceDueDate(parsed.rawText, today) : null;
    const baseWarnings = voiceWarningsFor(parsed);
    const mergedWarnings =
      extraWarning !== undefined && extraWarning !== null ? [...baseWarnings, extraWarning] : baseWarnings;

    const resolvedEntryDate = resolveSpokenDate(parsed.dateOffsetDays);
    setDebtEntryType(entryType);
    setDebtSide(
      needsKindConfirmation(parsed) || parsed.ambiguityReasons.includes('ambiguous-debt-side') ? null : side,
    );
    setDebtCurrency(cur);
    setDebtAmount(parsed.amountText ?? '');
    setDebtDesc(parsed.note);
    setDebtEntryDate(resolvedEntryDate);
    setDebtDueDate(extractedDue ?? '');
    setDebtError(null);
    const defaultVoiceInfo =
      extractedDue !== null
        ? `تم تعبئة تاريخ الاستحقاق تلقائياً (${extractedDue}).`
        : parsed.rawText.trim() !== ''
          ? `سمعت: «${parsed.rawText.trim()}»`
          : null;

    setDebtVoiceMeta({
      transcript: parsed.rawText,
      warnings: mergedWarnings,
      detectedAmounts: parsed.detectedAmounts,
      infoNote: extraInfo ?? defaultVoiceInfo,
      hasSpokenExtras: resolvedEntryDate !== today || extractedDue !== null,
    });
    setDebtNewParty('');
    const name = parsed.partyName ?? '';
    if (name !== '') {
      const normName = normalizeSpeech(name).trim();
      const existing = activeParties.find((p) => normalizeSpeech(p.name).trim() === normName);
      if (existing !== undefined) {
        setDebtCreatingParty(false);
        setDebtPartyId(existing.id);
      } else {
        setDebtCreatingParty(true);
        setDebtNewParty(name);
      }
    } else {
      setDebtPartyId(parsed.ambiguityReasons.includes('ambiguous-party') ? '' : (activeParties[0]?.id ?? ''));
      setDebtCreatingParty(activeParties.length === 0);
      setDebtNewParty('');
    }
    setDebtModalOpen(true);
  };

  const openEntryFromVoice = (rawParsed: ParsedVoiceEntry): void => {
    // 1) Apply user's on-device learned preferences (category / method).
    const learned = applyLocalVoiceLearning(rawParsed);
    const parsed = learned.parsed;
    const cur = resolveSpokenCurrency(parsed);

    // 2) Auto-Split Payment detection («بعت لأحمد بضاعة بـ 50 ألف دفع 30 ألف كاش والباقي دين»).
    const availableCatsFor = (k: CashKind): readonly string[] => {
      const merged: string[] = [];
      if (k === 'EXPENSE') {
        for (const cat of activeBudgetCategories) {
          if (!merged.includes(cat)) merged.push(cat);
        }
      }
      for (const cat of mergedCategoriesFor(mode, k, customCategories)) {
        if (!merged.includes(cat)) merged.push(cat);
      }
      for (const cat of existingCategories) {
        if (!merged.includes(cat)) merged.push(cat);
      }
      return merged;
    };

    const splitProposal = detectSplitProposal(parsed, cur);
    if (splitProposal !== null) {
      const resolvedSplitCat = resolveVoiceCategoryForUI({
        rawText: parsed.rawText,
        parsedCategory: splitProposal.category,
        kind: splitProposal.kind,
        mode,
        availableCategories: availableCatsFor(splitProposal.kind),
      });
      setPendingVoice(null);
      setCashModalKind(splitProposal.kind);
      setCashModalCurrency(cur);
      setCashModalPrefill({
        category: resolvedSplitCat !== '' ? resolvedSplitCat : splitProposal.category,
        amountText: splitProposal.totalText,
        method: splitProposal.paidChannel,
        dateIso: resolveSpokenDate(parsed.dateOffsetDays),
        party: splitProposal.partyName ?? '',
        note: parsed.note,
        transcript: parsed.rawText,
        warnings: [],
        detectedAmounts: [],
        infoNote: splitProposal.summaryAr,
        splitProposal,
      });
      setCashModalOpen(true);
      return;
    }

    // 3) Multi-Entry Batch Voice detection («صرفت 2000 بنزين و3000 غداء و1500 قهوة»).
    const batch = parseBatchVoiceEntries(parsed.rawText, defaultCurrency, {
      knownParties: activePartyNames,
    });
    if (batch !== null && batch.length >= 2) {
      const enrichedBatch = batch.map((item) => {
        const itemLearned = applyLocalVoiceLearning({
          ...parsed,
          rawText: item.rawClause,
          category: item.category !== '' ? item.category : null,
          method: item.method,
        });
        const uiCategory = resolveVoiceCategoryForUI({
          rawText: item.rawClause,
          parsedCategory: itemLearned.parsed.category,
          kind: item.kind,
          mode,
          availableCategories: availableCatsFor(item.kind),
        });
        return {
          ...item,
          category: uiCategory !== '' ? uiCategory : item.kind === 'INCOME' ? 'مبيعات' : 'مصروفات عامة',
        };
      });
      setBatchTranscript(parsed.rawText);
      setBatchItems(enrichedBatch);
      setBatchError(null);
      setBatchModalOpen(true);
      return;
    }

    // 4) Ledger-aware party context (reads real open debt balances for named party).
    const ledgerInsight = inspectPartyLedgerContext(parsed, parties, entries, cur);
    const landed = routeForVoice(parsed, 'EXPENSE');
    const askKind = needsKindConfirmation(parsed);
    setPendingVoice(askKind ? parsed : null);

    if (landed.sheet === 'cashbook' || askKind) {
      const resolvedKind: CashKind = landed.sheet === 'cashbook' ? landed.kind : 'EXPENSE';
      const rawCat = landed.sheet === 'cashbook' ? landed.category : (parsed.category ?? '');
      const categorySuggestion = suggestSmartCategory({
        rawText: parsed.rawText,
        parsedCategory: rawCat !== '' ? rawCat : null,
        kind: resolvedKind,
        mode,
        availableCategories: availableCatsFor(resolvedKind),
      });
      const resolvedCategory = categorySuggestion.category;
      const categoryInfoNote = categorySuggestion.infoNote;
      const resolvedMethod: CashMethod =
        landed.sheet === 'cashbook' ? landed.method : (parsed.method ?? 'cash');
      const resolvedDate = resolveSpokenDate(landed.dateOffsetDays);
      const parsedMinor = parseAmount(landed.amountText, exponentOf(cur));
      const anomaly = checkAmountAnomaly({
        items: cashbook.items,
        kind: resolvedKind,
        category: resolvedCategory,
        currency: cur,
        amountText: landed.amountText,
      });

      const useQuickCard =
        landed.sheet === 'cashbook' &&
        !askKind &&
        canQuickConfirmCashVoice({
          parsed,
          resolvedCategory,
          hasValidAmount: parsedMinor !== null && parsedMinor > 0,
          hasAnomaly: anomaly !== null,
        });

      if (useQuickCard) {
        setQuickConfirmError(null);
        setQuickConfirm({
          kind: resolvedKind,
          currency: cur,
          category: resolvedCategory,
          amountText: landed.amountText,
          method: resolvedMethod,
          dateIso: resolvedDate,
          party: landed.party,
          note: landed.note,
          transcript: parsed.rawText,
          infoNote: learned.learnedNote ?? ledgerInsight?.contextNote ?? categoryInfoNote,
          dateWasSaid: parsed.dateWasSaid,
        });
        return;
      }

      setQuickConfirm(null);
      setCashModalKind(resolvedKind);
      setCashModalCurrency(cur);
      setCashModalPrefill({
        category: resolvedCategory,
        amountText: landed.amountText,
        method: resolvedMethod,
        dateIso: resolvedDate,
        party: landed.party,
        note: landed.note,
        transcript: parsed.rawText,
        warnings: voiceWarningsFor(parsed),
        detectedAmounts: parsed.detectedAmounts,
        infoNote: learned.learnedNote ?? ledgerInsight?.contextNote ?? categoryInfoNote,
        splitProposal: null,
      });
      setCashModalOpen(true);
      return;
    }

    setQuickConfirm(null);

    openDebtFromVoice(
      parsed,
      landed.entryType,
      ledgerInsight?.suggestedSide ?? landed.side,
      ledgerInsight?.contextNote ?? null,
      ledgerInsight?.overpaymentWarning ?? null,
    );
  };

  const applyVoice = (parsed: ParsedVoiceEntry): void => {
    setQuickConfirm(null);
    setQuickConfirmError(null);
    if (parsed.isQuestion) {
      setQuestionPrompt(parsed);
      return;
    }
    setQuestionPrompt(null);
    openEntryFromVoice(parsed);
  };

  // A movement understood on the ask screen arrives here and opens the same review sheet, so the screen that answers
  // questions never becomes a second place that writes.
  const applyVoiceRef = useRef(applyVoice);
  applyVoiceRef.current = applyVoice;
  useEffect(() => subscribeVoiceHandoff((parsed) => applyVoiceRef.current(parsed)), []);

  const confirmQuickVoiceSave = (): void => {
    if (quickConfirm === null) return;
    setQuickConfirmError(null);
    const result = cashbook.add(
      {
        kind: quickConfirm.kind,
        amountText: quickConfirm.amountText,
        category: quickConfirm.category.trim(),
        currency: quickConfirm.currency,
        method: quickConfirm.method,
        dateIso: quickConfirm.dateIso,
        party: quickConfirm.party,
        note: quickConfirm.note,
      },
      null,
    );
    if (!result.ok) {
      setQuickConfirmError('تعذّر الحفظ مباشرة — اضغط «تعديل» لمراجعة التفاصيل.');
      return;
    }
    recordVoiceLearning({
      transcript: quickConfirm.transcript,
      kind: quickConfirm.kind,
      category: quickConfirm.category.trim(),
      method: quickConfirm.method,
    });
    const savedKind = quickConfirm.kind;
    setQuickConfirm(null);
    voice.dismiss();
    showToast(savedKind === 'INCOME' ? 'تم تسجيل الدخل في الصندوق.' : 'تم تسجيل المصروف في الصندوق.');
  };

  const openQuickVoiceInFullModal = (): void => {
    if (quickConfirm === null) return;
    const item = quickConfirm;
    setQuickConfirm(null);
    setQuickConfirmError(null);
    setPendingVoice(null);
    setCashModalKind(item.kind);
    setCashModalCurrency(item.currency);
    setCashModalPrefill({
      category: item.category,
      amountText: item.amountText,
      method: item.method,
      dateIso: item.dateIso,
      party: item.party,
      note: item.note,
      transcript: item.transcript,
      warnings: [],
      detectedAmounts: [],
      infoNote: item.infoNote,
      splitProposal: null,
    });
    setCashModalOpen(true);
  };

  const voice = useVoiceCapture(applyVoice);

  /**
   * A typed sentence goes through the same understanding the microphone uses, so a fix to the parser benefits both and
   * there is never a second implementation. It only reads: the sheet fills and the merchant saves.
   */
  const readTypedSentence = (text: string): Promise<ParsedVoiceEntry | null> =>
    readTypedSentenceFromLib(text, {
      knownParties: activeParties.map((party) => party.name),
      bookCurrency: business.defaultCurrency === '' ? undefined : business.defaultCurrency,
    });

  useEffect(() => {
    // A different amount, currency, party or entry type is a different sentence: the line is read again.
    setDebtCrossRead(false);
    setDebtCrossAsk(null);
  }, [debtAmount, debtCurrency, debtPartyId, debtEntryType]);

  const debtLimitProjection = useMemo(() => {
    if (debtSide !== 'RECEIVABLE' || debtEntryType !== 'DEBT' || debtCreatingParty || debtPartyId === '') {
      return null;
    }
    const amt = parseAmount(debtAmount, exponentOf(debtCurrency));
    if (amt === null || amt <= 0) return null;
    return projectCreditLimit(
      partyBalances(entries, debtPartyId),
      creditLimits[debtPartyId],
      debtCurrency,
      amt,
      limitPolicy,
    );
  }, [
    debtSide,
    debtEntryType,
    debtCreatingParty,
    debtPartyId,
    debtAmount,
    debtCurrency,
    entries,
    creditLimits,
    limitPolicy,
  ]);

  const submitDebt = async (
    event?: React.FormEvent,
    options?: { readonly crossCurrencyConfirmed?: boolean },
  ): Promise<void> => {
    event?.preventDefault();
    setDebtError(null);
    if (debtSide === null) {
      setDebtError(
        debtEntryType === 'PAYMENT' ? 'اختر هل قبضت منه أو دفعت له.' : 'اختر هل الدين لك أو عليك.',
      );
      return;
    }
    if (debtLimitProjection?.blocked) {
      setDebtError('تجاوز هذا المبلغ سقف الائتمان المحدد لهذا العميل.');
      return;
    }
    let targetPartyId = debtPartyId;
    if (debtCreatingParty || activeParties.length === 0) {
      const pRes = await addParty({
        name: debtNewParty,
        phone: '',
        isCustomer: debtSide === 'RECEIVABLE',
        isSupplier: debtSide === 'PAYABLE',
      });
      if (!pRes.ok) {
        setDebtError(DEBT_REFUSALS[pRes.code]);
        return;
      }
      targetPartyId = pRes.value.id;
    } else if (targetPartyId === '') {
      setDebtError('اختر الشخص أولاً.');
      return;
    }

    // A debt or a payment in a currency this party's balance is not kept in opens a balance of its own. The voice sheet
    // is how most of these are entered, so it asks the same question the typed forms ask.
    if (
      !debtCreatingParty &&
      activeParties.length > 0 &&
      !debtCrossRead &&
      options?.crossCurrencyConfirmed !== true
    ) {
      const spokenAmount = parseAmount(debtAmount, exponentOf(debtCurrency));
      if (spokenAmount !== null && spokenAmount > 0) {
        const notice = crossCurrencyGuard(debtEntryType, {
          balances: partyBalances(entries, targetPartyId),
          currency: debtCurrency,
          amountMinor: spokenAmount,
        });
        if (notice !== null) {
          setDebtCrossAsk(notice);
          return;
        }
      }
    }

    const res = await addEntry({
      type: debtEntryType,
      partyId: targetPartyId,
      side: debtSide,
      currency: debtCurrency,
      amountText: debtAmount,
      entryDate: debtEntryDate === '' ? today : debtEntryDate,
      dueDate: debtEntryType === 'DEBT' ? debtDueDate : '',
      description: debtDesc,
    });
    if (!res.ok) {
      setDebtError(DEBT_REFUSALS[res.code]);
      return;
    }

    setDebtModalOpen(false);
    voice.dismiss();
    showToast(debtEntryType === 'PAYMENT' ? 'تم تسجيل الدفعة بنجاح.' : 'تم تسجيل الدين بنجاح.');
  };

  const updateBatchItem = (id: string, patch: Partial<VoiceBatchItem>): void => {
    setBatchItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    setBatchError(null);
  };

  /**
   * Closing the review without saving abandons the retry. The staged copy is cleared, so no half-batch stays in this
   * book's storage waiting for a retry nobody can make, and the next batch mints its own ids.
   */
  const closeBatch = (): void => {
    stagedBatchStore.clear();
    batchRowIds.current = [];
    setBatchModalOpen(false);
  };

  const removeBatchItem = (id: string): void => {
    setBatchItems((prev) => {
      const next = prev.filter((it) => it.id !== id);
      if (next.length === 0) closeBatch();
      return next;
    });
  };

  const submitBatch = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBatchError(null);
    if (batchItems.length === 0) return;

    // Validate all rows before committing so partial bad entries never slip in.
    for (let i = 0; i < batchItems.length; i += 1) {
      const item = batchItems[i]!;
      const amt = parseAmount(item.amountText, exponentOf(item.currency));
      if (amt === null || amt <= 0) {
        setBatchError(`تأكد من مبلغ الحركة رقم ${String(i + 1)}.`);
        return;
      }
      if (item.category.trim() === '') {
        setBatchError(`أدخل التصنيف للحركة رقم ${String(i + 1)}.`);
        return;
      }
    }

    // Ids minted once per batch: a retry after a refused write replaces the rows instead of duplicating them.
    batchRowIds.current = [...planBatchIds(batchRowIds.current, batchItems.length, () => newId())];

    setBatchSaving(true);
    const outcome = await commitVoiceBatch(
      batchItems.map((item) => ({
        kind: item.kind,
        amountText: item.amountText,
        category: item.category.trim(),
        currency: item.currency,
        method: item.method,
        dateIso: resolveSpokenDate(item.dateOffsetDays),
        partyName: item.partyName,
        note: item.note,
      })),
      batchRowIds.current,
      {
        today,
        writeStaged: (batch) => {
          stagedBatchStore.update(() => batch);
        },
        clearStaged: () => {
          stagedBatchStore.clear();
        },
        readBook: () => cashbookStore.get(),
        writeBook: (rows) => {
          cashbookStore.update(() => [...rows]);
        },
        restoreBook: (rows) => {
          cashbookStore.update(() => [...rows]);
        },
        settle: settleWrites,
        failureFor: writeFailureFor,
        bookKey: cashbookStore.key,
        stagedKey: stagedBatchStore.key,
      },
    );
    setBatchSaving(false);

    if (outcome.status === 'rejected') {
      setBatchError('تعذّر حفظ إحدى الحركات — راجع القيم ثم أعد المحاولة.');
      return;
    }
    if (outcome.status === 'staging-refused' || outcome.status === 'book-refused') {
      // Nothing reached the book, and the batch is still here with the ids it already has: the retry replaces the
      // rows instead of adding a second copy of each.
      setBatchError('ما اتسجلتش الحركات على الجهاز. لسه هنا — جرّب تحفظ تاني.');
      return;
    }

    for (const row of outcome.rows) {
      recordAuditEvent({
        area: 'cashbook',
        action: 'CREATE',
        entityId: row.id,
        summary:
          (row.kind === 'INCOME' ? 'إضافة دخل' : 'تسجيل مصروف') +
          ': ' +
          formatIn(row.currency, row.amountMinor) +
          ' ' +
          row.currency +
          ' (' +
          row.category +
          ')',
        after: JSON.stringify({
          kind: row.kind,
          amountMinor: row.amountMinor,
          currency: row.currency,
          category: row.category,
          method: row.method ?? 'cash',
        }),
      });
    }
    const savedCount = outcome.count;
    batchRowIds.current = [];
    setBatchModalOpen(false);
    setBatchItems([]);
    voice.dismiss();
    showToast(`تم حفظ ${String(savedCount)} حركات في الصندوق بنجاح.`);
  };

  const overlay = (
    <>
      {questionPrompt !== null ? (
        <div className="qy-global-voice-toast" aria-live="polite" data-testid="voice-question-handoff">
          <div className="qy-global-question-card">
            <div className="qy-global-question-head">
              <span className="qy-global-question-title">
                <Sparkles size={15} aria-hidden="true" />
                <span>يبدو أنك تسأل عن أرقامك</span>
              </span>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => {
                  setQuestionPrompt(null);
                  voice.dismiss();
                }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <p className="qy-global-question-quote">«{questionPrompt.rawText}»</p>
            <div className="qy-global-question-actions">
              <button
                type="button"
                className="qy-btn qy-btn--primary qy-btn--sm"
                data-testid="voice-send-to-ask"
                onClick={() => {
                  stashPendingAskQuestion(questionPrompt.rawText);
                  setQuestionPrompt(null);
                  voice.dismiss();
                  navigate('/ask');
                }}
              >
                اسأل مساعد قيّد الآن
              </button>
              <button
                type="button"
                className="qy-btn qy-btn--tonal qy-btn--sm"
                onClick={() => {
                  const raw = questionPrompt;
                  setQuestionPrompt(null);
                  openEntryFromVoice({ ...raw, isQuestion: false });
                }}
              >
                تسجيل كحركة
              </button>
            </div>
          </div>
        </div>
      ) : quickConfirm !== null && !voice.active && !cashModalOpen && !debtModalOpen && !batchModalOpen ? (
        <div className="qy-global-voice-toast" aria-live="polite" data-testid="voice-quick-confirm">
          <div className="qy-global-quick-card">
            <div className="qy-global-quick-head">
              <span
                className={
                  quickConfirm.kind === 'INCOME'
                    ? 'qy-global-quick-kind qy-global-quick-kind--income'
                    : 'qy-global-quick-kind qy-global-quick-kind--expense'
                }
              >
                {quickConfirm.kind === 'INCOME' ? '+ دخل' : '− مصروف'}
              </span>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => {
                  setQuickConfirm(null);
                  setQuickConfirmError(null);
                  voice.dismiss();
                }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="qy-global-quick-summary">
              <strong className="qy-global-quick-amount" data-testid="voice-quick-amount">
                <bdi dir="ltr">
                  {(() => {
                    const m = parseAmount(quickConfirm.amountText, exponentOf(quickConfirm.currency));
                    return m !== null
                      ? formatDisplayIn(quickConfirm.currency, m)
                      : `${quickConfirm.amountText} ${fullCurrencyName(quickConfirm.currency)}`;
                  })()}
                </bdi>
              </strong>
              <span className="qy-global-quick-meta" data-testid="voice-quick-meta">
                {[
                  quickConfirm.category,
                  quickConfirm.party.trim() !== '' ? quickConfirm.party.trim() : null,
                  quickConfirm.method !== 'cash' ? BATCH_METHOD_LABELS[quickConfirm.method] : null,
                  // The day is always printed: a sentence that named no day must not land on today silently.
                  quickConfirm.dateWasSaid
                    ? quickConfirm.dateIso
                    : 'اليوم ' + quickConfirm.dateIso + ' (لم يُذكر تاريخ)',
                ]
                  .filter((part): part is string => part !== null && part !== '')
                  .join(' · ')}
              </span>
            </div>

            {quickConfirmError !== null ? (
              <p className="qy-cash__error" role="alert" style={{ margin: 0 }}>
                {quickConfirmError}
              </p>
            ) : null}

            <div className="qy-global-quick-actions">
              <button
                type="button"
                className={
                  quickConfirm.kind === 'INCOME'
                    ? 'qy-global-quick-save qy-global-quick-save--income'
                    : 'qy-global-quick-save qy-global-quick-save--expense'
                }
                data-testid="voice-quick-save"
                onClick={confirmQuickVoiceSave}
              >
                <Check size={17} aria-hidden="true" />
                <span>حفظ</span>
              </button>
              <button
                type="button"
                className="qy-global-quick-edit"
                data-testid="voice-quick-edit"
                onClick={openQuickVoiceInFullModal}
              >
                <Pencil size={15} aria-hidden="true" />
                <span>تعديل</span>
              </button>
            </div>
          </div>
        </div>
      ) : voice.phase !== 'idle' && !cashModalOpen && !debtModalOpen && !batchModalOpen ? (
        <div className="qy-global-voice-toast" aria-live="polite">
          <VoiceStatus
            voice={voice}
            hint="مثلاً: صرفت ألف ونص بنزين، أو صرفت 2000 بنزين و3000 غداء، أو دين على أحمد 5000 بعد أسبوع"
          />
        </div>
      ) : null}

      {toast !== null ? (
        <div className="qy-global-toast" role="status">
          {toast}
        </div>
      ) : null}

      <CashEntryModal
        open={cashModalOpen}
        initialKind={cashModalKind}
        initialCategory={cashModalPrefill.category}
        initialAmountText={cashModalPrefill.amountText}
        initialMethod={cashModalPrefill.method}
        initialDateIso={cashModalPrefill.dateIso}
        initialParty={cashModalPrefill.party}
        initialNote={cashModalPrefill.note}
        voiceTranscript={cashModalPrefill.transcript}
        voiceWarnings={cashModalPrefill.warnings}
        voiceDetectedAmounts={cashModalPrefill.detectedAmounts}
        voiceInfoNote={cashModalPrefill.infoNote}
        initialSplitProposal={cashModalPrefill.splitProposal}
        askKind={pendingVoice !== null}
        parseSentence={async (text) => {
          const parsed = await readTypedSentence(text);
          if (parsed !== null) setPendingVoice(needsKindConfirmation(parsed) ? parsed : null);
          return parsed;
        }}
        onPickKindDebt={() => {
          const parsed = pendingVoice;
          setPendingVoice(null);
          setCashModalOpen(false);
          if (parsed !== null) openDebtFromVoice(parsed, 'DEBT', parsed.debtSide ?? 'RECEIVABLE');
        }}
        onPickKindPayment={() => {
          const parsed = pendingVoice;
          setPendingVoice(null);
          setCashModalOpen(false);
          if (parsed !== null) openDebtFromVoice(parsed, 'PAYMENT', parsed.debtSide ?? 'RECEIVABLE');
        }}
        onRouteToDebt={(parsed) => {
          setPendingVoice(null);
          setCashModalOpen(false);
          openDebtFromVoice(
            parsed,
            parsed.kind === 'PAYMENT' ? 'PAYMENT' : 'DEBT',
            parsed.debtSide ?? 'RECEIVABLE',
          );
        }}
        currency={cashModalCurrency}
        mode={mode}
        today={today}
        readState={cashbook.readState}
        suggestions={existingCategories}
        budgetCategories={activeBudgetCategories}
        add={cashbook.add}
        onClose={() => {
          setCashModalOpen(false);
          setPendingVoice(null);
        }}
        onSaved={(kind, _currency, note) => {
          setCashModalOpen(false);
          setPendingVoice(null);
          voice.dismiss();
          const saved = kind === 'INCOME' ? 'تم تسجيل الدخل في الصندوق.' : 'تم تسجيل المصروف في الصندوق.';
          showToast(note === undefined ? saved : saved + ' ' + note);
        }}
      />

      {batchModalOpen ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="مراجعة الحركات الصوتية"
          data-testid="voice-batch-modal"
          onClick={closeBatch}
        >
          <div className="qy-cash__sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">مراجعة الحركات الصوتية ({String(batchItems.length)})</h2>
              <button type="button" className="qy-cash__close-btn" aria-label="إغلاق" onClick={closeBatch}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="qy-cash__voice-info" role="status">
              <Sparkles size={14} aria-hidden="true" />
              <span>تم فصل جملتك تلقائياً إلى {String(batchItems.length)} حركات — راجعها ثم احفظ الكل.</span>
            </div>

            {batchTranscript !== '' ? (
              <p className="qy-cash__batch-quote">سمعت: «{batchTranscript}»</p>
            ) : null}

            <form className="qy-cash__form" onSubmit={submitBatch}>
              <div className="qy-cash__batch-list">
                {batchItems.map((item, idx) => {
                  const anomaly = checkAmountAnomaly({
                    items: cashbook.items,
                    kind: item.kind,
                    category: item.category,
                    currency: item.currency,
                    amountText: item.amountText,
                  });
                  return (
                    <div
                      key={item.id}
                      className="qy-cash__batch-card"
                      data-testid={`voice-batch-item-${idx}`}
                    >
                      <div className="qy-cash__batch-card-head">
                        <div className="qy-cash__batch-kind-group">
                          <button
                            type="button"
                            className="qy-chip"
                            aria-pressed={item.kind === 'EXPENSE'}
                            onClick={() => updateBatchItem(item.id, { kind: 'EXPENSE' })}
                          >
                            مصروف
                          </button>
                          <button
                            type="button"
                            className="qy-chip"
                            aria-pressed={item.kind === 'INCOME'}
                            onClick={() => updateBatchItem(item.id, { kind: 'INCOME' })}
                          >
                            دخل
                          </button>
                        </div>
                        <button
                          type="button"
                          className="qy-cash__batch-remove"
                          aria-label={'حذف الحركة ' + String(idx + 1)}
                          onClick={() => removeBatchItem(item.id)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>

                      <div className="qy-cash__grid">
                        <label className="qy-cash__field">
                          <span>المبلغ ({fullCurrencyName(item.currency)})</span>
                          <AmountInput
                            value={item.amountText}
                            exponent={exponentOf(item.currency)}
                            onValueChange={(next) => updateBatchItem(item.id, { amountText: next })}
                          />
                        </label>
                        <label className="qy-cash__field">
                          <span>التصنيف</span>
                          <input
                            value={item.category}
                            placeholder="التصنيف…"
                            onChange={(e) => updateBatchItem(item.id, { category: e.target.value })}
                          />
                        </label>
                      </div>

                      <div className="qy-cash__grid">
                        <label className="qy-cash__field">
                          <span>طريقة الدفع</span>
                          <select
                            value={item.method}
                            onChange={(e) =>
                              updateBatchItem(item.id, { method: e.target.value as CashMethod })
                            }
                          >
                            {CASH_METHODS.map((m) => (
                              <option key={m} value={m}>
                                {BATCH_METHOD_LABELS[m]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="qy-cash__field">
                          <span>ملاحظة</span>
                          <input
                            value={item.note}
                            onChange={(e) => updateBatchItem(item.id, { note: e.target.value })}
                          />
                        </label>
                      </div>

                      {anomaly !== null ? (
                        <p className="qy-cash__batch-anomaly" role="status">
                          <AlertTriangle size={13} aria-hidden="true" />
                          <span>{anomaly.message}</span>
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {batchError !== null ? (
                <p className="qy-cash__error" role="alert">
                  {batchError}
                </p>
              ) : null}

              <button
                type="submit"
                className="qy-cash__action-btn qy-cash__action-btn--income"
                data-testid="voice-batch-save"
                disabled={batchSaving}
                aria-busy={batchSaving}
              >
                <Check size={18} aria-hidden="true" />
                <span>{batchSaving ? 'بيتحفظ…' : `حفظ الكل (${String(batchItems.length)} حركات)`}</span>
              </button>
              {batchSaving ? (
                <p className="qy-cash__batch-anomaly" role="status" data-testid="voice-batch-saving">
                  <span>بنحفظ الحركات على الجهاز. ما تقفلش الشاشة.</span>
                </p>
              ) : null}
            </form>
          </div>
        </div>
      ) : null}

      {debtModalOpen ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="إضافة دين جديد"
          onClick={() => setDebtModalOpen(false)}
        >
          <div className="qy-cash__sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">
                {debtEntryType === 'PAYMENT' ? 'تسجيل دفعة بالصوت' : 'تسجيل دين بالصوت'}
              </h2>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setDebtModalOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {debtVoiceMeta.infoNote !== null ? (
              <div className="qy-cash__voice-info" role="status" data-testid="debt-voice-smart-info">
                <Sparkles size={14} aria-hidden="true" />
                <span>{debtVoiceMeta.infoNote}</span>
              </div>
            ) : null}

            {debtVoiceMeta.warnings.length > 0 ? (
              <div className="qy-cash__voice-guard" role="status" data-testid="debt-voice-safety-banner">
                <div className="qy-cash__voice-guard-head">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>تأكد قبل الحفظ</span>
                </div>
                {debtVoiceMeta.transcript !== null && debtVoiceMeta.transcript !== '' ? (
                  <p className="qy-cash__voice-guard-quote">سمعت: «{debtVoiceMeta.transcript}»</p>
                ) : null}
                <ul className="qy-cash__voice-guard-list">
                  {debtVoiceMeta.warnings.map((warn) => (
                    <li key={warn}>{warn}</li>
                  ))}
                </ul>
                {debtVoiceMeta.detectedAmounts.length > 1 ? (
                  <div className="qy-cash__voice-amounts">
                    <span className="qy-cash__voice-amounts-label">اختر المبلغ الصحيح:</span>
                    {debtVoiceMeta.detectedAmounts.map((amt, idx) => (
                      <button
                        key={`${amt}-${idx}`}
                        type="button"
                        className="qy-chip"
                        aria-pressed={debtAmount === amt}
                        onClick={() => setDebtAmount(amt)}
                      >
                        <bdi dir="ltr">{amt}</bdi>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <form
              className="qy-cash__form"
              onSubmit={(event) => {
                void submitDebt(event);
              }}
            >
              <div className="qy-cash__kind">
                <button
                  type="button"
                  data-kind="INCOME"
                  aria-pressed={debtEntryType === 'DEBT'}
                  onClick={() => setDebtEntryType('DEBT')}
                >
                  <span>دين</span>
                </button>
                <button
                  type="button"
                  data-kind="EXPENSE"
                  aria-pressed={debtEntryType === 'PAYMENT'}
                  onClick={() => setDebtEntryType('PAYMENT')}
                >
                  <span>دفعة</span>
                </button>
              </div>

              <div className="qy-cash__kind">
                <button
                  type="button"
                  data-kind="INCOME"
                  aria-pressed={debtSide === 'RECEIVABLE'}
                  onClick={() => setDebtSide('RECEIVABLE')}
                >
                  <span>{debtEntryType === 'PAYMENT' ? 'قبضت منه' : 'دين لك'}</span>
                </button>
                <button
                  type="button"
                  data-kind="EXPENSE"
                  aria-pressed={debtSide === 'PAYABLE'}
                  onClick={() => setDebtSide('PAYABLE')}
                >
                  <span>{debtEntryType === 'PAYMENT' ? 'دفعت له' : 'دين عليك'}</span>
                </button>
              </div>
              {debtSide === null ? (
                <p className="qy-cash__voice-info" role="status">
                  {debtEntryType === 'PAYMENT' ? 'اختر هل قبضت منه أو دفعت له.' : 'اختر هل الدين لك أو عليك.'}
                </p>
              ) : null}

              <div className="qy-cash__field">
                <div className="qy-row">
                  <span>{mode === 'business' ? 'العميل / المورد' : 'الشخص'}</span>
                  {activeParties.length > 0 ? (
                    <button
                      type="button"
                      className="qy-btn qy-btn--ghost qy-btn--sm"
                      onClick={() => setDebtCreatingParty((v) => !v)}
                    >
                      {debtCreatingParty ? 'اختيار من القائمة' : '+ شخص جديد'}
                    </button>
                  ) : null}
                </div>
                {debtCreatingParty || activeParties.length === 0 ? (
                  <input
                    placeholder={mode === 'business' ? 'اسم العميل أو المورد' : 'اسم الشخص'}
                    data-testid="quick-debt-party"
                    value={debtNewParty}
                    autoFocus
                    onChange={(e) => setDebtNewParty(e.target.value)}
                  />
                ) : (
                  <select value={debtPartyId} onChange={(e) => setDebtPartyId(e.target.value)}>
                    <option value="">اختر الشخص</option>
                    {activeParties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="qy-cash__grid">
                <label className="qy-cash__field">
                  <span>المبلغ ({fullCurrencyName(debtCurrency)})</span>
                  <AmountInput
                    value={debtAmount}
                    placeholder="0.00"
                    calculator
                    exponent={exponentOf(debtCurrency)}
                    onValueChange={(next) => {
                      setDebtAmount(next);
                      setDebtError(null);
                    }}
                  />
                </label>
                <label className="qy-cash__field">
                  <span>العملة</span>
                  <select value={debtCurrency} onChange={(e) => setDebtCurrency(e.target.value)}>
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.nameAr}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {debtLimitProjection !== null &&
              (debtLimitProjection.state === 'near' || debtLimitProjection.state === 'exceeded') ? (
                <div className="qy-global-limit-warn" role="status">
                  <span>
                    {debtLimitProjection.state === 'exceeded'
                      ? debtLimitProjection.blocked
                        ? 'تجاوز سقف الائتمان — الإضافة ممنوعة'
                        : 'تجاوز سقف الائتمان (تحذير)'
                      : 'قريب من سقف الائتمان'}
                  </span>
                  <strong dir="ltr">
                    {formatDisplayIn(debtCurrency, debtLimitProjection.projectedUsed)} /{' '}
                    {formatDisplayIn(debtCurrency, debtLimitProjection.limitMinor)}
                  </strong>
                </div>
              ) : null}

              <details
                key={`debt-more-${debtVoiceMeta.transcript ?? ''}-${debtVoiceMeta.hasSpokenExtras ? 'open' : 'closed'}`}
                className="qy-cash__more"
                open={debtVoiceMeta.hasSpokenExtras}
              >
                <summary>
                  <span>تفاصيل إضافية</span>
                  <span className="qy-cash__sub">
                    {debtEntryDate === today ? 'اليوم' : debtEntryDate}
                    {debtEntryType === 'DEBT' && debtDueDate !== '' ? ` · استحقاق ${debtDueDate}` : ''}
                  </span>
                </summary>
                <div className="qy-cash__more-body">
                  <div className="qy-cash__grid">
                    <label className="qy-cash__field">
                      <span>تاريخ الدين</span>
                      <input
                        type="date"
                        value={debtEntryDate}
                        max={today}
                        onChange={(e) => setDebtEntryDate(e.target.value)}
                      />
                    </label>
                    {debtEntryType === 'DEBT' ? (
                      <label className="qy-cash__field">
                        <span>تاريخ الاستحقاق (اختياري)</span>
                        <input
                          type="date"
                          value={debtDueDate}
                          onChange={(e) => setDebtDueDate(e.target.value)}
                        />
                      </label>
                    ) : null}
                  </div>

                  <label className="qy-cash__field">
                    <span>ملاحظة (اختياري)</span>
                    <input
                      value={debtDesc}
                      onChange={(e) => setDebtDesc(e.target.value)}
                      placeholder="تفاصيل إضافية…"
                    />
                  </label>
                </div>
              </details>

              {debtError !== null ? (
                <p className="qy-cash__error" role="alert">
                  {debtError}
                </p>
              ) : null}

              {debtCrossAsk !== null ? (
                <CrossCurrencyAsk
                  notice={debtCrossAsk}
                  onConfirm={() => {
                    setDebtCrossRead(true);
                    setDebtCrossAsk(null);
                    void submitDebt(undefined, { crossCurrencyConfirmed: true });
                  }}
                  onCancel={() => setDebtCrossAsk(null)}
                />
              ) : null}

              <button
                type="submit"
                className={
                  debtSide === 'RECEIVABLE'
                    ? 'qy-cash__action-btn qy-cash__action-btn--income'
                    : 'qy-cash__action-btn qy-cash__action-btn--expense'
                }
                data-testid="quick-debt-save"
              >
                <Check size={18} aria-hidden="true" />
                <span>{debtEntryType === 'PAYMENT' ? 'حفظ الدفعة' : 'حفظ الدين'}</span>
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );

  return { voice, overlay };
}
