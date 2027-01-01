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
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BookmarkPlus,
  Camera,
  Check,
  Image as ImageIcon,
  Plus,
  Sparkles,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import { AmountInput } from '../../components/AmountInput';
import { ReceiptShareModal } from '../../components/report/ReceiptShareModal';
import type { ReceiptCardData } from '../../components/report/receiptCard';
import { VoiceEntryButton } from '../../components/VoiceEntryButton';
import { handoverDirection } from '../../lib/voiceEntry';
import { deliverVoiceHandoff } from '../../lib/voiceHandoff';
import { exponentOf } from '../../domain/currencies';
import { amountTextPlain, formatIn, parseAmount, type Minor } from '../../domain/money';
import type { CashKind, Mode } from '../../domain/types';
import { addDays } from '../../lib/dates';
import { reportReceiptFailure } from '../../lib/receiptNotice';
import { clearSaveHealth } from '../../lib/saveHealth';
import type { StoreReadState } from '../../lib/storage';
import type { ParsedVoiceEntry } from '../../lib/voiceEntry';
import { needsKindConfirmation, voiceWarningsFor } from '../../lib/voiceGuidance';
import { normalizeSpeech } from '../../lib/voiceLexicon';
import {
  applyLocalVoiceLearning,
  checkAmountAnomaly,
  detectSplitProposal,
  recordVoiceLearning,
  suggestSmartCategory,
  type VoiceSplitProposal,
} from '../../lib/voiceSmart';
import { newId } from '../../lib/ids';
import { CrossCurrencyAsk } from '../../components/CrossCurrencyAsk';
import { crossCurrencyGuard } from '../../lib/crossCurrency';
import { partyBalances } from '../debts/selectors';
import { addEntry } from '../debts/write';
import { REFUSALS as DEBT_REFUSALS } from '../debts/strings';
import { entriesStore, partiesStore } from '../debts/store';
import { useStored as useDebtsStored } from '../debts/useStored';
import { creditLimitPolicyStore, creditLimitsStore, projectCreditLimit } from '../debts/whatsapp';
import { businessStore } from '../settings/store';
import { useStored as useSettingsStored } from '../settings/hooks';
import {
  classifyCategory,
  customCategoriesStore,
  mergedCategoriesFor,
  rememberCategory,
  removeCustomCategory,
} from './categories';
import { compressImageFile, receiptsStore } from './extras';
import { currencyFlag, fullCurrencyName } from './flags';
import {
  addQuickPreset,
  quickPresetsStore,
  removeQuickPreset,
  starterPresets,
  type QuickPreset,
} from './presets';
import { saveOutcome } from './saveOutcome';
import type { DraftInput, DraftResult } from './selectors';
import { commitSplitPayment, type SplitLegInput } from './splitPayment';
import { CASH_METHODS, cashbookStore, toCashItem, type CashMethod } from './store';
import { commitCashWrite } from './writeGate';
import { cashStrings as S } from './strings';
import type { CashbookApi } from './useCashbook';
import './cashbook.css';

/**
 * One shared empty list for the two voice props.
 *
 * They are dependencies of the effect that fills the form when the sheet opens, so a fresh `[]` default made that
 * effect see new arrays on every render: it re-ran, reset the form, and wiped whatever the merchant had typed before
 * he could save it. A single frozen array keeps the effect still until a real transcript arrives.
 */
const NO_STRINGS: readonly string[] = Object.freeze([]);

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
  readonly initialDateIso?: string;
  /** A name and a note the sheet opens with, for a sentence that was spoken rather than typed. */
  readonly initialParty?: string;
  readonly initialNote?: string;
  /** Spoken transcript & safety warnings when opened from voice input. */
  readonly voiceTranscript?: string | null;
  readonly voiceWarnings?: readonly string[];
  readonly voiceDetectedAmounts?: readonly string[];
  readonly voiceInfoNote?: string | null;
  /** Pre-computed split payment proposal when voice describes a sale/purchase with partial payment + credit. */
  readonly initialSplitProposal?: VoiceSplitProposal | null;
  /** True when the spoken sentence decided no kind: the sheet asks «النوع؟» instead of guessing one. */
  readonly askKind?: boolean;
  /** Chosen «دين» from that prompt: the debt sheet takes over with what the sentence already gave. */
  readonly onPickKindDebt?: () => void;
  /** Chosen «سداد دين» from that prompt: the debt payment sheet takes over. */
  readonly onPickKindPayment?: () => void;
  /** Optional handoff when the in-modal mic hears a clear DEBT or PAYMENT sentence. */
  readonly onRouteToDebt?: (parsed: ParsedVoiceEntry) => void;
  /**
   * The same parse the microphone uses, for a sentence he types instead of says. It fills the same fields and nothing
   * saves on its own; when it is absent the field is not shown at all.
   */
  readonly parseSentence?: (text: string) => Promise<ParsedVoiceEntry | null>;
  readonly budgetCategories?: readonly string[];
  readonly mode: Mode;
  readonly today: string;
  readonly readState: StoreReadState;
  readonly suggestions: readonly string[];
  readonly add: CashbookApi['add'];
  readonly onClose: () => void;
  /**
   * Called after a row is stored. `note` is set when the sentence that filled the sheet carried more than one
   * movement, so the confirmation can say what was left rather than letting him think both were saved.
   */
  readonly onSaved: (kind: CashKind, currency: string, note?: string) => void;
  readonly onPreviewReceipt?: (dataUrl: string) => void;
}

export function CashEntryModal({
  open,
  initialKind,
  currency,
  initialCategory = '',
  initialAmountText = '',
  initialMethod = 'cash',
  initialDateIso,
  initialParty = '',
  initialNote = '',
  voiceTranscript = null,
  voiceWarnings = NO_STRINGS,
  voiceDetectedAmounts = NO_STRINGS,
  voiceInfoNote = null,
  initialSplitProposal = null,
  askKind = false,
  onPickKindDebt,
  onPickKindPayment,
  onRouteToDebt,
  parseSentence,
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
    dateIso: initialDateIso ?? today,
  }));
  const [askingKind, setAskingKind] = useState<boolean>(askKind);
  const [activeVoiceTranscript, setActiveVoiceTranscript] = useState<string | null>(voiceTranscript);
  // A hand-over sentence («اديت العالي ٣٠ الف») is money out of his hand: the two kinds that fit come first and are named
  // as the likely ones, and دخل stops being an equal choice, because a merchant who says «اديت» and presses «دخل» books
  // money that never came in.
  const handoverOut = activeVoiceTranscript !== null && handoverDirection(activeVoiceTranscript) === 'OUT';
  const kindChoices: { id: string; label: string; onPick: () => void; first?: boolean }[] = (() => {
    const debt = { id: 'voice-kind-debt', label: 'دين', onPick: () => onPickKindDebt?.() };
    const payment =
      onPickKindPayment === undefined
        ? null
        : { id: 'voice-kind-payment', label: 'سداد دين', onPick: () => onPickKindPayment() };
    const expense = { id: 'voice-kind-expense', label: 'مصروف', onPick: () => pickKind('EXPENSE') };
    const income = { id: 'voice-kind-income', label: 'دخل', onPick: () => pickKind('INCOME') };
    if (!handoverOut) return payment === null ? [debt, expense, income] : [debt, payment, expense, income];
    const out =
      payment === null
        ? [expense]
        : [
            { ...payment, first: true },
            { ...expense, first: true },
          ];
    return [...out, debt, income];
  })();
  const [activeVoiceWarnings, setActiveVoiceWarnings] = useState<readonly string[]>(voiceWarnings);
  const [activeVoiceAmounts, setActiveVoiceAmounts] = useState<readonly string[]>(voiceDetectedAmounts);
  const [activeVoiceInfo, setActiveVoiceInfo] = useState<string | null>(voiceInfoNote);
  const [receiptDraft, setReceiptDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [presetMsg, setPresetMsg] = useState<string | null>(null);

  /** What the sentence carried and this one row did not: said on the confirmation, not left to memory. */
  const leftoverNote = (): string | undefined =>
    activeVoiceWarnings.some((line) => line.includes('أكثر من شخص'))
      ? 'بقي مبلغ ثانٍ في الجملة لم يُسجَّل — سجّله في حركة منفصلة.'
      : undefined;
  // A sentence typed into the sheet, read by the same parser as a spoken one.
  const [typedSentence, setTypedSentence] = useState('');
  const [readingSentence, setReadingSentence] = useState(false);

  // Split payment state
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitLegs, setSplitLegs] = useState<readonly SplitLegDraft[]>([]);
  const [savingSplit, setSavingSplit] = useState(false);
  // Minted once per draft: a save that is retried after a refused write must replace this row, not add another.
  const [draftRowId, setDraftRowId] = useState(() => newId());

  // Post-save Mini Receipt Card prompt
  const [savedReceipt, setSavedReceipt] = useState<ReceiptCardData | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);

  const [savedPresets] = useSettingsStored(quickPresetsStore);
  const [customCategories] = useSettingsStored(customCategoriesStore);
  const [business] = useSettingsStored(businessStore);
  const [cashRows] = useSettingsStored(cashbookStore);
  const parties = useDebtsStored(partiesStore);
  const debtEntries = useDebtsStored(entriesStore);
  const limits = useDebtsStored(creditLimitsStore);
  const limitPolicy = useDebtsStored(creditLimitPolicyStore);

  const activeParties = useMemo(() => parties.filter((p) => p.archivedAt === null), [parties]);

  /**
   * A name on an expense is two-way: it can be money paid to that person, or a payment against his account. The sheet
   * must ask rather than pick, because the two move different figures and one of them is the merchant's debt.
   */
  const [debtRoute, setDebtRoute] = useState<'ask' | 'expense' | 'payment'>('ask');
  /** The merchant has read the cross-currency line for this draft; it is asked again whenever the draft changes. */
  const [crossCurrencyRead, setCrossCurrencyRead] = useState(false);
  const [crossCurrencyAsk, setCrossCurrencyAsk] = useState(false);
  const namedParty = useMemo(() => {
    const name = form.party.trim();
    if (name === '' || form.kind !== 'EXPENSE') return null;
    return activeParties.find((party) => party.name.trim() === name) ?? null;
  }, [form.party, form.kind, activeParties]);
  const needsDebtRoute = namedParty !== null && !splitEnabled && !askingKind;
  const debtRouteChosen = !needsDebtRoute || debtRoute !== 'ask';

  useEffect(() => {
    // A different name, or a different kind, is a different sentence: the question is asked again.
    setDebtRoute('ask');
  }, [form.party, form.kind]);
  const historyCashItems = useMemo(() => cashRows.map(toCashItem), [cashRows]);

  const matchPartyId = (spokenName: string | null): string => {
    if (spokenName === null || spokenName.trim() === '') return activeParties[0]?.id ?? '';
    const norm = normalizeSpeech(spokenName);
    const found = activeParties.find((p) => {
      const normP = normalizeSpeech(p.name);
      return p.name.includes(spokenName) || normP.includes(norm) || norm.includes(normP);
    });
    return found?.id ?? activeParties[0]?.id ?? '';
  };

  useEffect(() => {
    if (!open) return;
    setForm({
      kind: initialSplitProposal?.kind ?? initialKind,
      amountText: initialSplitProposal?.totalText ?? initialAmountText,
      category: initialSplitProposal?.category ?? initialCategory,
      party: initialSplitProposal?.partyName ?? initialParty,
      note: initialNote,
      method: initialSplitProposal?.paidChannel ?? initialMethod,
      dateIso: initialDateIso ?? today,
    });
    setAskingKind(initialSplitProposal !== null ? false : askKind);
    setActiveVoiceTranscript(voiceTranscript);
    setActiveVoiceWarnings(voiceWarnings);
    setActiveVoiceAmounts(voiceDetectedAmounts);
    setActiveVoiceInfo(initialSplitProposal?.summaryAr ?? voiceInfoNote);
    setReceiptDraft(null);
    setError(null);
    setPresetMsg(null);
    if (initialSplitProposal !== null) {
      const spokenName = initialSplitProposal.partyName;
      const norm = spokenName ? normalizeSpeech(spokenName) : '';
      const matched =
        norm !== ''
          ? activeParties.find((p) => {
              const normP = normalizeSpeech(p.name);
              return p.name.includes(spokenName!) || normP.includes(norm) || norm.includes(normP);
            })
          : undefined;
      setSplitEnabled(true);
      setSplitLegs([
        {
          id: newId(),
          channel: initialSplitProposal.paidChannel,
          amountText: initialSplitProposal.paidNowText,
          partyId: '',
        },
        {
          id: newId(),
          channel: 'credit',
          amountText: initialSplitProposal.creditText,
          partyId: matched?.id ?? activeParties[0]?.id ?? '',
        },
      ]);
    } else {
      setSplitEnabled(false);
      setSplitLegs([]);
    }
    setSavedReceipt(null);
    setReceiptModalOpen(false);
  }, [
    open,
    askKind,
    initialKind,
    initialCategory,
    initialAmountText,
    initialMethod,
    initialDateIso,
    initialParty,
    initialNote,
    voiceTranscript,
    voiceWarnings,
    voiceDetectedAmounts,
    voiceInfoNote,
    initialSplitProposal,
    activeParties,
    today,
  ]);

  // Which chips are his own categories: they are drawn differently, and one of them can be removed from the list
  // without touching a row that already uses its text.
  const ownCategoryNames = useMemo(
    () => new Set(customCategories.filter((row) => row.kind === form.kind).map((row) => row.name)),
    [customCategories, form.kind],
  );
  const ownCategoryId = useMemo(() => {
    const name = form.category.trim();
    const row = customCategories.find((item) => item.kind === form.kind && item.name === name);
    return row === undefined ? null : row.id;
  }, [customCategories, form.kind, form.category]);

  // A name he typed is settled when he leaves the field: the same category under another spelling becomes that
  // category, and a near miss lands on the existing one with one short line saying so. Nothing here renames a row.
  const [categoryNote, setCategoryNote] = useState<string | null>(null);
  const settleCategoryName = (): void => {
    const typed = form.category.trim();
    if (typed === '') {
      setCategoryNote(null);
      return;
    }
    const match = classifyCategory(typed, form.kind, mode);
    if (match.kind === 'near') {
      set('category', match.name);
      setCategoryNote('«' + typed + '» قريبة من «' + match.name + '» — ثبتت على الموجودة.');
      return;
    }
    if (match.kind === 'preset' || match.kind === 'own') {
      if (match.name !== typed) {
        set('category', match.name);
        setCategoryNote('«' + typed + '» نفس «' + match.name + '» — ثبتت على الموجودة.');
        return;
      }
    }
    setCategoryNote(null);
  };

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
    const selected = form.category.trim();
    if (selected !== '' && !merged.includes(selected)) {
      merged.unshift(selected);
    }
    return merged;
  }, [mode, form.kind, form.category, budgetCategories, customCategories, suggestions]);

  const exponent = exponentOf(currency);

  /**
   * The party's balances in the currencies this entry is not in. A payment in another currency does not reduce them: it
   * opens a balance of its own, and the merchant is told so in one line before anything is written.
   */
  const crossCurrencyNotice = useMemo(() => {
    if (namedParty === null || debtRoute !== 'payment') return null;
    const amount = parseAmount(form.amountText, exponent);
    if (amount === null || amount <= 0) return null;
    return crossCurrencyGuard('PAYMENT', {
      balances: partyBalances(debtEntries, namedParty.id),
      currency,
      amountMinor: amount,
    });
  }, [namedParty, debtRoute, form.amountText, exponent, currency, debtEntries]);

  useEffect(() => {
    // A different amount, currency, party or route is a different sentence: the line is read again.
    setCrossCurrencyRead(false);
    setCrossCurrencyAsk(false);
  }, [form.amountText, currency, form.party, debtRoute]);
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

  const amountAnomaly = useMemo(
    () =>
      checkAmountAnomaly({
        items: historyCashItems,
        kind: form.kind,
        category: form.category,
        currency,
        amountText: form.amountText,
      }),
    [historyCashItems, form.kind, form.category, currency, form.amountText],
  );

  if (!open) return null;

  const curName = fullCurrencyName(currency);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (error !== null) setError(null);
  };

  /** Reads a typed sentence with the same parser the microphone uses, then fills the sheet. Never saves. */
  const readTypedSentence = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (parseSentence === undefined || readingSentence) return;
    const text = typedSentence.trim();
    if (text === '') return;
    setReadingSentence(true);
    try {
      const parsed = await parseSentence(text);
      if (parsed !== null) {
        applyVoiceParsed(parsed);
        setTypedSentence('');
      }
    } finally {
      setReadingSentence(false);
    }
  };

  const applyVoiceParsed = (rawParsed: ParsedVoiceEntry): void => {
    const learned = applyLocalVoiceLearning(rawParsed);
    const parsed = learned.parsed;
    const resolvedDate = parsed.dateOffsetDays !== 0 ? addDays(today, parsed.dateOffsetDays) : null;
    const splitProposal = detectSplitProposal(parsed, currency);

    if (splitProposal !== null) {
      setForm((current) => ({
        ...current,
        kind: splitProposal.kind,
        amountText: splitProposal.totalText,
        category: splitProposal.category,
        method: splitProposal.paidChannel,
        party: splitProposal.partyName ?? current.party,
        dateIso: resolvedDate !== null && resolvedDate <= today ? resolvedDate : current.dateIso,
        note: parsed.note,
      }));
      setSplitEnabled(true);
      setSplitLegs([
        {
          id: newId(),
          channel: splitProposal.paidChannel,
          amountText: splitProposal.paidNowText,
          partyId: '',
        },
        {
          id: newId(),
          channel: 'credit',
          amountText: splitProposal.creditText,
          partyId: matchPartyId(splitProposal.partyName),
        },
      ]);
      setActiveVoiceTranscript(parsed.rawText);
      setActiveVoiceWarnings([]);
      setActiveVoiceAmounts([]);
      setActiveVoiceInfo(splitProposal.summaryAr);
      setAskingKind(false);
      setError(null);
      return;
    }

    if (parsed.kind === 'DEBT' || parsed.kind === 'PAYMENT') {
      if (onRouteToDebt !== undefined) {
        onRouteToDebt(parsed);
        return;
      }
      // A debt is not a cash row. When this sheet was opened without a debt route of its own, the sentence goes to the
      // dock's debt sheet through the same handoff the ask screen uses, and this sheet closes instead of filling itself
      // with a movement it cannot record.
      if (deliverVoiceHandoff(parsed)) {
        onClose();
        return;
      }
    }

    const nextKind: CashKind =
      parsed.kind === 'INCOME' || parsed.kind === 'EXPENSE' ? parsed.kind : form.kind;
    const availableForKind: string[] = [];
    if (nextKind === 'EXPENSE' && budgetCategories !== undefined) {
      for (const c of budgetCategories) {
        if (!availableForKind.includes(c)) availableForKind.push(c);
      }
    }
    for (const c of mergedCategoriesFor(mode, nextKind, customCategories)) {
      if (!availableForKind.includes(c)) availableForKind.push(c);
    }
    for (const c of suggestions) {
      if (!availableForKind.includes(c)) availableForKind.push(c);
    }
    const catSuggestion = suggestSmartCategory({
      rawText: parsed.rawText,
      parsedCategory: parsed.category,
      kind: nextKind,
      mode,
      availableCategories: availableForKind,
    });
    const resolvedUiCat = catSuggestion.category;

    setForm((current) => ({
      ...current,
      kind: parsed.kind === 'INCOME' || parsed.kind === 'EXPENSE' ? parsed.kind : current.kind,
      amountText: parsed.amountText ?? current.amountText,
      category: resolvedUiCat !== '' ? resolvedUiCat : current.category,
      method: parsed.method ?? current.method,
      party: parsed.partyName ?? current.party,
      dateIso: resolvedDate !== null && resolvedDate <= today ? resolvedDate : current.dateIso,
      note: parsed.note,
    }));
    setActiveVoiceTranscript(parsed.rawText);
    setActiveVoiceWarnings(voiceWarningsFor(parsed));
    setActiveVoiceAmounts(parsed.detectedAmounts);
    setActiveVoiceInfo(learned.learnedNote ?? catSuggestion.infoNote);
    if (needsKindConfirmation(parsed)) {
      setAskingKind(true);
    } else {
      setAskingKind(false);
    }
    setError(null);
  };

  /** A kind picked by button or by a single spoken word. Only the kind moves; the fields stay as the parse left them. */
  const pickKind = (kind: CashKind): void => {
    setForm((current) => ({ ...current, kind }));
    setAskingKind(false);
    if (error !== null) setError(null);
  };

  const applyKindByVoice = (parsed: ParsedVoiceEntry): void => {
    if (parsed.kind === 'INCOME' || parsed.kind === 'EXPENSE') {
      pickKind(parsed.kind);
      return;
    }
    if (parsed.kind === 'PAYMENT') {
      if (onPickKindPayment !== undefined) {
        onPickKindPayment();
      } else {
        onPickKindDebt?.();
      }
      return;
    }
    if (parsed.kind === 'DEBT') {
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
    try {
      const compressed = await compressImageFile(file);
      setReceiptDraft(compressed);
    } catch {
      setError('تعذّرت قراءة صورة الإيصال. اختر صورة صالحة.');
    }
  };

  const submit = async (options?: { readonly crossCurrencyConfirmed?: boolean }) => {
    if (readState === 'unreadable') {
      setError(S.unreadable);
      return;
    }
    if (askingKind) {
      setError('اختر نوع الحركة أولاً (مصروف / دخل / دين) لمنع التسجيل بالخطأ.');
      return;
    }
    if (!debtRouteChosen) {
      // Nothing is written until the merchant says which of the two he meant.
      setError('حدّد أولاً: دفعة على حساب ' + (namedParty?.name ?? '') + '، ولا مصروف مدفوع له؟');
      return;
    }
    if (needsDebtRoute && debtRoute === 'payment' && namedParty !== null) {
      const amount = parseAmount(form.amountText, exponent);
      if (amount === null || amount <= 0) {
        setError(REASONS.amountInvalid);
        return;
      }
      // Nothing is written until the merchant has read what a payment in this currency does to a balance kept in
      // another: it does not reduce it, and nothing here converts.
      if (crossCurrencyNotice !== null && !crossCurrencyRead && options?.crossCurrencyConfirmed !== true) {
        setCrossCurrencyAsk(true);
        return;
      }
      const paid = await addEntry({
        type: 'PAYMENT',
        partyId: namedParty.id,
        side: 'RECEIVABLE',
        currency,
        amountText: form.amountText,
        entryDate: form.dateIso,
        dueDate: '',
        description: form.note.trim() || 'دفعة على الحساب',
      });
      if (!paid.ok) {
        setError(DEBT_REFUSALS[paid.code]);
        return;
      }
      setError(null);
      setReceiptDraft(null);
      setDraftRowId(newId());
      onSaved(form.kind, currency, 'تم تسجيل دفعة على حساب ' + namedParty.name + '.');
      onClose();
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
      if (activeVoiceTranscript !== null && activeVoiceTranscript !== '') {
        recordVoiceLearning({
          transcript: activeVoiceTranscript,
          kind: form.kind,
          category: form.category,
          method: form.method,
        });
      }
      setError(null);
      // A name he typed and the app did not offer is his category from now on, in every screen that reads the list.
      rememberCategory(form.category, form.kind);
      onSaved(form.kind, currency, leftoverNote());
      return;
    }

    rememberCategory(form.category, form.kind);
    // One gate for every cashbook write: it refuses an unreadable book, waits for the device, and answers per key so a
    // movement and its photo are never confused. Nothing is confirmed to the merchant before it returns.
    const box: { result: DraftResult | null } = { result: null };
    const write = await commitCashWrite(
      () => {
        box.result = add({ ...form, currency, rowId: draftRowId } satisfies DraftInput, receiptDraft);
      },
      receiptDraft !== null ? [receiptsStore.key] : [],
    );
    const result = box.result;
    if (write.reason === 'unreadable') {
      setError(write.refusal);
      return;
    }
    if (result === null) return;
    if (!result.ok) {
      setError(REASONS[result.reason]);
      return;
    }
    const failureIn = (key: string): Error | null =>
      write.failures.find((failure) => failure.key === key)?.error ?? null;
    const outcome = saveOutcome(
      failureIn(cashbookStore.key),
      receiptDraft !== null ? failureIn(receiptsStore.key) : null,
    );
    if (outcome === 'movement-refused') {
      // The sheet's own sentence: the merchant is looking at a movement, not at a book.
      setError('ما اتحفظتش الحركة على الجهاز. البيانات لسه هنا — جرّب تحفظ تاني.');
      return;
    }
    if (outcome === 'photo-refused') {
      // The movement itself is on the device. Only its photo is not, and calling that "not saved" would be wrong:
      // the merchant would record it again. The photo's own notice says which half failed, and the book-wide one
      // stops claiming the movement is lost.
      setDraftRowId(newId());
      setError(null);
      setReceiptDraft(null);
      clearSaveHealth();
      reportReceiptFailure();
      onSaved(form.kind, currency, leftoverNote());
      onClose();
      return;
    }
    setDraftRowId(newId());
    if (activeVoiceTranscript !== null && activeVoiceTranscript !== '') {
      recordVoiceLearning({
        transcript: activeVoiceTranscript,
        kind: form.kind,
        category: form.category,
        method: form.method,
      });
    }
    setError(null);
    setReceiptDraft(null);
    onSaved(form.kind, currency, leftoverNote());
    onClose();
  };

  const hasBudgetCats = budgetCategories !== undefined && budgetCategories.length > 0;
  const presetsToRender =
    savedPresets.length > 0
      ? savedPresets
      : starterPresets(mode, currency).map((p, idx) => ({ ...p, id: `starter-${idx}` }));
  const usingStarters = savedPresets.length === 0;
  const isVoiceFlow = activeVoiceTranscript !== null && activeVoiceTranscript.trim() !== '';
  const voiceHasNonDefaultExtras = isVoiceFlow && (form.dateIso !== today || form.method !== 'cash');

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
            <h2 className="qy-cash__sheet-title">
              {askingKind ? 'اختر نوع الحركة' : form.kind === 'INCOME' ? '+ دخل' : '− مصروف'}
            </h2>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <VoiceEntryButton onParsed={applyVoiceParsed} />
              <button type="button" className="qy-cash__close-btn" aria-label="إغلاق" onClick={onClose}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </div>

          {parseSentence !== undefined ? (
            <form className="qy-cash__sentence" onSubmit={(event) => void readTypedSentence(event)}>
              <label className="qy-cash__sentence-label" htmlFor="qy-cash-sentence">
                اكتب الحركة بجملة واحدة
              </label>
              <div className="qy-cash__sentence-row">
                <input
                  id="qy-cash-sentence"
                  className="qy-input"
                  type="text"
                  dir="auto"
                  value={typedSentence}
                  placeholder="صرفت 500 بنزين"
                  onChange={(event) => setTypedSentence(event.target.value)}
                  data-testid="cash-sentence-input"
                />
                <button
                  type="submit"
                  className="qy-btn qy-btn--tonal qy-btn--sm"
                  disabled={readingSentence || typedSentence.trim() === ''}
                  data-testid="cash-sentence-apply"
                >
                  {readingSentence ? '…' : 'املأ'}
                </button>
              </div>
            </form>
          ) : null}

          {askingKind ? (
            <div className="qy-cash__kind-prompt" data-testid="voice-kind-prompt">
              <div className="qy-cash__kind-prompt-head">
                <span className="qy-cash__kind-question">النوع؟</span>
                <span className="qy-cash__kind-sub">
                  {handoverOut
                    ? '«اديت»: مال خرج من يدك — سداد دين أم مصروف؟'
                    : 'اختر نوع العملية لتعبئة الشاشة المناسبة'}
                </span>
              </div>
              {activeVoiceTranscript !== null && activeVoiceTranscript !== '' ? (
                <p className="qy-cash__voice-guard-quote">سمعت: «{activeVoiceTranscript}»</p>
              ) : null}
              {form.amountText !== '' || form.party.trim() !== '' ? (
                <div className="qy-cash__voice-amounts">
                  {form.amountText !== '' ? (
                    <span className="qy-chip" aria-pressed="true">
                      <bdi dir="ltr">{form.amountText}</bdi> {curName}
                    </span>
                  ) : null}
                  {form.party.trim() !== '' ? <span className="qy-chip">{form.party.trim()}</span> : null}
                </div>
              ) : null}
              <div className="qy-cash__kind-prompt-row">
                {kindChoices.map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    className={
                      choice.first === true
                        ? 'qy-btn qy-btn--primary qy-btn--sm'
                        : 'qy-btn qy-btn--tonal qy-btn--sm'
                    }
                    data-testid={choice.id}
                    onClick={choice.onPick}
                  >
                    {choice.label}
                  </button>
                ))}
                {/* It listens only when pressed: no open microphone while the question is on screen. */}
                <VoiceEntryButton onParsed={applyKindByVoice} compact />
              </div>
            </div>
          ) : null}

          {activeVoiceInfo !== null ? (
            <div className="qy-cash__voice-info" role="status" data-testid="voice-smart-info">
              <Sparkles size={14} aria-hidden="true" />
              <span>{activeVoiceInfo}</span>
            </div>
          ) : null}

          {activeVoiceWarnings.length > 0 || amountAnomaly !== null ? (
            <div className="qy-cash__voice-guard" role="status" data-testid="voice-safety-banner">
              <div className="qy-cash__voice-guard-head">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>تأكد قبل الحفظ</span>
              </div>
              {activeVoiceTranscript !== null && activeVoiceTranscript !== '' ? (
                <p className="qy-cash__voice-guard-quote">سمعت: «{activeVoiceTranscript}»</p>
              ) : null}
              <ul className="qy-cash__voice-guard-list">
                {activeVoiceWarnings.map((warn) => (
                  <li key={warn}>{warn}</li>
                ))}
                {amountAnomaly !== null ? (
                  <li data-testid="voice-anomaly-warn">{amountAnomaly.message}</li>
                ) : null}
              </ul>
              {activeVoiceAmounts.length > 1 ? (
                <div className="qy-cash__voice-amounts">
                  <span className="qy-cash__voice-amounts-label">اختر المبلغ الصحيح:</span>
                  {activeVoiceAmounts.map((amt, idx) => (
                    <button
                      key={`${amt}-${idx}`}
                      type="button"
                      className="qy-chip"
                      aria-pressed={form.amountText === amt}
                      onClick={() => set('amountText', amt)}
                    >
                      <bdi dir="ltr">{amt}</bdi>
                    </button>
                  ))}
                </div>
              ) : null}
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
          ) : askingKind ? null : (
            <form
              className="qy-cash__form"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              {isVoiceFlow && activeVoiceWarnings.length === 0 && amountAnomaly === null ? (
                <p className="qy-cash__batch-quote">سمعت: «{activeVoiceTranscript}»</p>
              ) : null}

              {/* Quick Presets Swipeable Strip (hidden in voice flow to keep confirmation clean and focused) */}
              {!isVoiceFlow ? (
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
                    <span style={{ fontSize: '0.74rem', color: '#6d28d9', fontWeight: 600 }}>
                      {presetMsg}
                    </span>
                  ) : null}
                </div>
              ) : null}

              <div className="qy-cash__kind" role="group" aria-label="نوع الحركة">
                <button
                  type="button"
                  data-kind="INCOME"
                  aria-pressed={form.kind === 'INCOME'}
                  data-testid="cashbook-kind-income"
                  onClick={() => pickKind('INCOME')}
                >
                  <ArrowDownLeft size={16} aria-hidden="true" />
                  <span>{S.income}</span>
                </button>
                <button
                  type="button"
                  data-kind="EXPENSE"
                  aria-pressed={form.kind === 'EXPENSE'}
                  data-testid="cashbook-kind-expense"
                  onClick={() => pickKind('EXPENSE')}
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
                      className={ownCategoryNames.has(chip) ? 'qy-chip qy-chip--own' : 'qy-chip'}
                      aria-pressed={form.category === chip}
                      title={ownCategoryNames.has(chip) ? 'فئة خاصة بك' : undefined}
                      onClick={() => set('category', chip)}
                    >
                      {ownCategoryNames.has(chip) ? (
                        <span className="qy-chip__own-mark" aria-hidden="true">
                          •
                        </span>
                      ) : null}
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
                  onChange={(event) => {
                    setCategoryNote(null);
                    set('category', event.target.value);
                  }}
                  onBlur={settleCategoryName}
                />
                {categoryNote === null ? null : (
                  <p className="qy-field__hint" role="status" data-testid="cashbook-category-note">
                    {categoryNote}
                  </p>
                )}
                <datalist id="cashbook-categories">
                  {presetChips.map((category) => (
                    <option key={category} value={category} />
                  ))}
                </datalist>
                {ownCategoryId === null ? null : (
                  <button
                    type="button"
                    className="qy-budgets__mini-btn qy-budgets__mini-btn--ghost"
                    data-testid="cashbook-category-forget"
                    onClick={() => {
                      // The list forgets the name; rows that already carry it keep their text.
                      removeCustomCategory(ownCategoryId);
                    }}
                  >
                    حذف «{form.category.trim()}» من قائمتي
                  </button>
                )}
              </div>

              {/* Payment method OR Split Payment Toggle (shown inline for manual/split; tucked into details for clean voice confirmation) */}
              {!isVoiceFlow || splitEnabled ? (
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

                        <span
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
                        >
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
              ) : null}

              <details
                key={`cash-more-${activeVoiceTranscript ?? 'manual'}-${voiceHasNonDefaultExtras ? 'open' : 'closed'}`}
                className="qy-cash__more"
                open={voiceHasNonDefaultExtras}
              >
                <summary>
                  <span>تفاصيل إضافية</span>
                  <span className="qy-cash__sub">
                    {isVoiceFlow
                      ? `${METHOD_LABELS[form.method]} · ${form.dateIso === today ? 'اليوم' : form.dateIso}`
                      : 'اختياري'}
                  </span>
                </summary>
                <div className="qy-cash__more-body">
                  {isVoiceFlow && !splitEnabled ? (
                    <div className="qy-cash__field">
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <span>{S.method}</span>
                        {mode === 'business' ? (
                          <button
                            type="button"
                            onClick={toggleSplit}
                            aria-pressed={splitEnabled}
                            data-testid="cashbook-split-toggle"
                            style={{
                              border: '1px solid #e2e8f0',
                              background: '#f8fafc',
                              color: '#1e3a5f',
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
                    </div>
                  ) : null}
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
                    {needsDebtRoute ? (
                      <div className="qy-notice" data-testid="cashbook-debt-route">
                        <div className="qy-stack">
                          <p style={{ margin: 0, fontWeight: 600 }}>
                            دفعة على حساب {namedParty?.name}، ولا مصروف مدفوع له؟
                          </p>
                          <button
                            type="button"
                            className="qy-btn qy-btn--ghost qy-btn--sm"
                            aria-pressed={debtRoute === 'expense'}
                            data-testid="cashbook-route-expense"
                            onClick={() => setDebtRoute('expense')}
                          >
                            <span>
                              مصروف مدفوع له — الصندوق ينقص{' '}
                              {form.amountText === '' ? 'المبلغ' : form.amountText}، ورصيد {namedParty?.name}{' '}
                              ما يتغير
                            </span>
                          </button>
                          <button
                            type="button"
                            className="qy-btn qy-btn--ghost qy-btn--sm"
                            aria-pressed={debtRoute === 'payment'}
                            data-testid="cashbook-route-payment"
                            onClick={() => setDebtRoute('payment')}
                          >
                            <span>
                              دفعة على حسابه — رصيد {namedParty?.name} ينقص{' '}
                              {form.amountText === '' ? 'بالمبلغ' : form.amountText}، وتظهر في الصندوق كسداد
                            </span>
                          </button>
                          {debtRoute === 'ask' ? (
                            <p
                              className="qy-caption"
                              style={{ margin: 0 }}
                              data-testid="cashbook-debt-route-waiting"
                            >
                              اختر واحدًا قبل الحفظ: الحركتان تختلفان في الصندوق وفي رصيده.
                            </p>
                          ) : null}
                        </div>
                      </div>
                    ) : null}

                    {crossCurrencyAsk && crossCurrencyNotice !== null ? (
                      <CrossCurrencyAsk
                        notice={crossCurrencyNotice}
                        onConfirm={() => {
                          setCrossCurrencyRead(true);
                          setCrossCurrencyAsk(false);
                          void submit({ crossCurrencyConfirmed: true });
                        }}
                        onCancel={() => setCrossCurrencyAsk(false)}
                      />
                    ) : null}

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
                          className="qy-btn qy-btn--ghost qy-btn--sm"
                          onClick={() => {
                            setReceiptDraft(null);
                          }}
                        >
                          إزالة
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              </details>

              {error === null ? null : (
                <p className="qy-cash__error" role="alert" data-testid="cashbook-error">
                  {error}
                </p>
              )}

              <button
                type="submit"
                className={
                  form.kind === 'INCOME'
                    ? 'qy-cash__action-btn qy-cash__action-btn--income'
                    : 'qy-cash__action-btn qy-cash__action-btn--expense'
                }
                data-testid="cashbook-save"
                aria-disabled={readState === 'unreadable' || !debtRouteChosen}
                disabled={savingSplit || !debtRouteChosen}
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
