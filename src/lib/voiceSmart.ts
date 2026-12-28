/**
 * Higher-order local voice intelligence for Qayyed:
 * 1) Auto-Split Payment detection («بعت لأحمد بـ 50 ألف دفع 30 ألف كاش والباقي دين»)
 * 2) Ledger-aware party context (reads real open balances to infer payment direction & catch overpayments)
 * 3) On-device personal habit learning (remembers user's own keywords -> category / method / kind locally)
 * 4) Multi-entry Batch Voice parsing («صرفت 2000 بنزين و3000 غداء و1500 قهوة»)
 * 5) Debt due-date extraction («بعد أسبوع», «آخر الشهر», «بعد 10 أيام») + Unusual-amount zero-mistake alert
 *
 * Every calculation uses integer Minor money arithmetic and real book rows — never invented values.
 */

import { exponentOf } from '../domain/currencies';
import { amountTextPlain, formatIn, parseAmount, subtractAmounts, type Minor } from '../domain/money';
import type { CashItem, CashKind, LedgerEntry, Party, Side } from '../domain/types';
import { addDays, monthPeriod } from './dates';
import { defineStore } from './storage';
import { parseArabicVoiceEntry, type ParsedVoiceEntry, type ParseVoiceOptions } from './voiceEntry';
import {
  HALF_WORDS,
  MILLION_WORDS,
  PARTY_STOP_WORDS,
  QUARTER_WORDS,
  SMALL_NUMBERS,
  THOUSAND_WORDS,
  VOICE_CURRENCIES,
  VOICE_SCALES,
  isPhraseIn,
  normalizeSpeech,
  type VoiceMethod,
} from './voiceLexicon';
import { normalizeAmountDigits } from '../components/amountFormat';
import { partyBalances } from '../features/debts/selectors';
import { classifyExpenseCategory, extractUnknownItemLabel, type CategoryNluLabel } from './nlu';

/* ------------------------------------------------------------------------------------------------
 * 1. Debt Due-Date Extraction («بكرة», «بعد أسبوع», «بعد 5 أيام», «آخر الشهر»)
 * ---------------------------------------------------------------------------------------------- */

const SMALL_DAYS_MAP: ReadonlyMap<string, number> = new Map(
  SMALL_NUMBERS.flatMap((s) => s.phrases.map((p) => [p, s.value] as const)),
);

/**
 * Extracts a spoken debt due date as YYYY-MM-DD relative to `todayIso`, or null when the sentence
 * states no due date. Never invents a date.
 */
export function extractVoiceDueDate(rawText: string, todayIso: string): string | null {
  const normalized = normalizeSpeech(normalizeAmountDigits(rawText));

  // End of current month: «آخر الشهر», «نهايه الشهر»
  if (isPhraseIn(normalized, 'اخر الشهر') || isPhraseIn(normalized, 'نهايه الشهر')) {
    return monthPeriod(todayIso).end;
  }

  // Tomorrow: «بكره», «غدا», «بكرى»
  if (isPhraseIn(normalized, 'بكره') || isPhraseIn(normalized, 'بكرى') || isPhraseIn(normalized, 'غدا')) {
    return addDays(todayIso, 1);
  }

  // «بعد يومين»
  if (isPhraseIn(normalized, 'بعد يومين') || isPhraseIn(normalized, 'خلال يومين')) {
    return addDays(todayIso, 2);
  }

  // «بعد أسبوعين» / «خلال أسبوعين»
  if (isPhraseIn(normalized, 'بعد اسبوعين') || isPhraseIn(normalized, 'خلال اسبوعين')) {
    return addDays(todayIso, 14);
  }

  // «بعد أسبوع» / «الأسبوع الجاي» / «الأسبوع القادم»
  if (
    isPhraseIn(normalized, 'بعد اسبوع') ||
    isPhraseIn(normalized, 'خلال اسبوع') ||
    isPhraseIn(normalized, 'الاسبوع الجاي') ||
    isPhraseIn(normalized, 'الاسبوع القادم')
  ) {
    return addDays(todayIso, 7);
  }

  // «بعد شهرين»
  if (isPhraseIn(normalized, 'بعد شهرين') || isPhraseIn(normalized, 'خلال شهرين')) {
    return addDays(todayIso, 60);
  }

  // «بعد شهر» / «الشهر الجاي» / «الشهر القادم»
  if (
    isPhraseIn(normalized, 'بعد شهر') ||
    isPhraseIn(normalized, 'خلال شهر') ||
    isPhraseIn(normalized, 'الشهر الجاي') ||
    isPhraseIn(normalized, 'الشهر القادم')
  ) {
    return addDays(todayIso, 30);
  }

  // «بعد 5 أيام» / «خلال 10 أيام» (digits)
  const digitDays = normalized.match(/(?:بعد|خلال)\s+(\d{1,3})\s*(?:ايام|يوم)/);
  if (digitDays?.[1] !== undefined) {
    const n = Number(digitDays[1]);
    if (Number.isInteger(n) && n > 0 && n <= 365) return addDays(todayIso, n);
  }

  // «بعد ثلاثة أيام» / «بعد عشرة أيام» (spoken words)
  const spokenDays = normalized.match(/(?:بعد|خلال)\s+([\u0621-\u064A]+)\s+(?:ايام|يوم)/);
  if (spokenDays?.[1] !== undefined) {
    const n = SMALL_DAYS_MAP.get(spokenDays[1]);
    if (n !== undefined && n > 0) return addDays(todayIso, n);
  }

  // «بعد 3 أسابيع»
  const digitWeeks = normalized.match(/(?:بعد|خلال)\s+(\d{1,2})\s*(?:اسابيع|اسبوع)/);
  if (digitWeeks?.[1] !== undefined) {
    const n = Number(digitWeeks[1]);
    if (Number.isInteger(n) && n > 0 && n <= 52) return addDays(todayIso, n * 7);
  }

  // «بعد 3 شهور» / «بعد 3 أشهر»
  const digitMonths = normalized.match(/(?:بعد|خلال)\s+(\d{1,2})\s*(?:شهور|اشهر|شهر)/);
  if (digitMonths?.[1] !== undefined) {
    const n = Number(digitMonths[1]);
    if (Number.isInteger(n) && n > 0 && n <= 24) return addDays(todayIso, n * 30);
  }

  return null;
}

/* ------------------------------------------------------------------------------------------------
 * 2. Auto-Split Payment Detection («بعت لأحمد بـ 50 ألف دفع 30 ألف كاش والباقي دين»)
 * ---------------------------------------------------------------------------------------------- */

export interface VoiceSplitProposal {
  readonly kind: CashKind;
  readonly totalText: string;
  readonly paidNowText: string;
  readonly creditText: string;
  readonly paidChannel: VoiceMethod;
  readonly partyName: string | null;
  readonly category: string;
  readonly summaryAr: string;
}

const SPLIT_REMAINDER_CUES: readonly string[] = [
  'والباقي',
  'الباقي',
  'باقي دين',
  'باقي اجل',
  'باقي عليه',
  'باقي له',
  'دفع منها',
  'دفعت منها',
  'سدد منها',
  'ودفع لي',
  'ودفع',
  'دفع لي',
  'كاش والباقي',
  'نقد والباقي',
  'حواله والباقي',
];

const SPLIT_INCOME_CUES: readonly string[] = [
  'بعت',
  'بعنا',
  'مبيعات',
  'دفع لي',
  'ودفع لي',
  'سلمني',
  'قبضت',
  'استلمت',
];

const SPLIT_EXPENSE_CUES: readonly string[] = ['اشتريت', 'اشترينا', 'شريت', 'شرينا', 'دفعت منها', 'للمورد'];

/**
 * Detects a single commercial transaction paid partially now + partially on credit (آجل),
 * computing the exact credit remainder in integer Minor units so CashEntryModal can open with
 * «تقسيم الدفعة» already configured for 1-tap review.
 */
export function detectSplitProposal(parsed: ParsedVoiceEntry, currency: string): VoiceSplitProposal | null {
  if (parsed.isQuestion || parsed.detectedAmounts.length !== 2) return null;

  const normalized = normalizeSpeech(normalizeAmountDigits(parsed.rawText));
  const hasSplitCue = SPLIT_REMAINDER_CUES.some((cue) => isPhraseIn(normalized, cue));
  if (!hasSplitCue) return null;

  const exp = exponentOf(currency);
  const firstMinor = parseAmount(parsed.detectedAmounts[0]!, exp);
  const secondMinor = parseAmount(parsed.detectedAmounts[1]!, exp);
  if (firstMinor === null || secondMinor === null || firstMinor <= 0 || secondMinor <= 0) return null;

  // Total must be strictly greater than the partial payment made now.
  if (firstMinor <= secondMinor) return null;

  const creditMinor = subtractAmounts(firstMinor, secondMinor);
  if (creditMinor <= 0) return null;

  const isExpense =
    SPLIT_EXPENSE_CUES.some((c) => isPhraseIn(normalized, c)) &&
    !SPLIT_INCOME_CUES.some((c) => isPhraseIn(normalized, c));
  const kind: CashKind = isExpense ? 'EXPENSE' : 'INCOME';

  const paidChannel: VoiceMethod = parsed.method ?? 'cash';
  const totalText = amountTextPlain(firstMinor, exp);
  const paidNowText = amountTextPlain(secondMinor, exp);
  const creditText = amountTextPlain(creditMinor, exp);
  const category = parsed.category ?? (kind === 'INCOME' ? 'مبيعات' : 'بضاعة ومخزون');

  return {
    kind,
    totalText,
    paidNowText,
    creditText,
    paidChannel,
    partyName: parsed.partyName,
    category,
    summaryAr: `تم تجهيز تقسيم الدفعة: ${formatIn(currency, secondMinor)} الآن + ${formatIn(currency, creditMinor)} آجل${parsed.partyName ? ` (${parsed.partyName})` : ''}.`,
  };
}

/* ------------------------------------------------------------------------------------------------
 * 3. Multi-Entry Batch Voice Parsing («صرفت 2000 بنزين و3000 غداء و1500 قهوة»)
 * ---------------------------------------------------------------------------------------------- */

export interface VoiceBatchItem {
  readonly id: string;
  readonly rawClause: string;
  readonly kind: CashKind;
  readonly amountText: string;
  readonly category: string;
  readonly method: VoiceMethod;
  readonly currency: string;
  readonly partyName: string;
  readonly dateOffsetDays: number;
  readonly note: string;
}

const COMPOUND_NUMBER_FOLLOWERS: ReadonlySet<string> = new Set([
  ...HALF_WORDS,
  ...QUARTER_WORDS,
  ...THOUSAND_WORDS,
  ...MILLION_WORDS,
  ...VOICE_SCALES.flatMap((s) => s.phrases),
  ...SMALL_NUMBERS.flatMap((s) => s.phrases.filter((p) => !p.includes(' '))),
]);

const LEADING_MOVEMENT_VERBS: ReadonlySet<string> = new Set([
  'صرفت',
  'صرفنا',
  'دفعت',
  'دفعنا',
  'اشتريت',
  'اشترينا',
  'شريت',
  'شرينا',
  'قبضت',
  'قبضنا',
  'استلمت',
  'استلمنا',
  'حصلت',
  'حصلنا',
  'بعت',
  'بعنا',
  'دخل',
]);

function isNumericToken(tok: string): boolean {
  const clean = tok.replace(/,/g, '');
  if (/^\d+(?:\.\d+)?$/.test(clean)) return true;
  return COMPOUND_NUMBER_FOLLOWERS.has(tok);
}

/**
 * Splits a spoken sentence into multiple independent cashbook movements when the merchant lists
 * several expenses/incomes in one breath («صرفت 2000 بنزين و3000 غداء و1500 قهوة»).
 * Returns null if the sentence is a single movement, a split payment, a debt/payment, or a question.
 */
export function parseBatchVoiceEntries(
  rawText: string,
  defaultCurrency: string,
  options?: ParseVoiceOptions,
): readonly VoiceBatchItem[] | null {
  const whole = parseArabicVoiceEntry(rawText, options);
  if (whole.isQuestion || whole.detectedAmounts.length < 2) return null;

  const baseCurrency = whole.currency ?? defaultCurrency;
  // A single sale/purchase with a partial payment + remainder belongs to Split Payment, not Batch.
  if (detectSplitProposal(whole, baseCurrency) !== null) return null;

  // Don't batch debt/payment sentences — those belong to the debt review sheet.
  if (whole.kind === 'DEBT' || whole.kind === 'PAYMENT') return null;

  const cleaned = normalizeAmountDigits(rawText.trim().replace(/\s+/g, ' '));
  // First split on explicit punctuation or «ثم»
  const roughParts = cleaned.split(/\s*(?:[،,;]|ثم)\s*/).filter((s) => s.trim() !== '');

  // Then split each part on Arabic «و» boundaries that start a NEW movement (not a compound number like «ألف وخمسمائة»).
  const clauses: string[] = [];
  for (const part of roughParts) {
    const tokens = part.split(' ').filter((t) => t !== '');
    let current: string[] = [];
    let currentHasAmount = false;

    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i]!;
      const normTok = normalizeSpeech(tok);
      const prevNorm = current.length > 0 ? normalizeSpeech(current[current.length - 1]!) : '';

      // Detect boundary at standalone «و» or attached «و...» AFTER the current clause already has an amount.
      let startsNewClause = false;
      let strippedFirstToken: string | null = null;

      if (currentHasAmount && current.length >= 2) {
        if (normTok === 'و' && i + 1 < tokens.length) {
          const nextNorm = normalizeSpeech(tokens[i + 1]!);
          const prevIsMultiplier =
            THOUSAND_WORDS.includes(prevNorm) ||
            MILLION_WORDS.includes(prevNorm) ||
            VOICE_SCALES.some((s) => s.phrases.includes(prevNorm)) ||
            SMALL_NUMBERS.some((s) => s.phrases.includes(prevNorm));
          if (!prevIsMultiplier && (LEADING_MOVEMENT_VERBS.has(nextNorm) || isNumericToken(nextNorm))) {
            startsNewClause = true;
            strippedFirstToken = null; // consume standalone «و»
          }
        } else if (normTok.startsWith('و') && normTok.length > 1) {
          const restRaw = tok.slice(1);
          const restNorm = normalizeSpeech(restRaw);
          const prevIsMultiplier =
            THOUSAND_WORDS.includes(prevNorm) ||
            MILLION_WORDS.includes(prevNorm) ||
            VOICE_SCALES.some((s) => s.phrases.includes(prevNorm)) ||
            SMALL_NUMBERS.some((s) => s.phrases.includes(prevNorm));
          if (!prevIsMultiplier && (LEADING_MOVEMENT_VERBS.has(restNorm) || isNumericToken(restNorm))) {
            startsNewClause = true;
            strippedFirstToken = restRaw;
          }
        }
      }

      if (startsNewClause) {
        clauses.push(current.join(' ').trim());
        current = strippedFirstToken !== null ? [strippedFirstToken] : [];
        currentHasAmount = strippedFirstToken !== null && isNumericToken(normalizeSpeech(strippedFirstToken));
        continue;
      }

      current.push(tok);
      if (isNumericToken(normTok)) {
        // Also check attached «بـ» numbers like «بألف»
        currentHasAmount = true;
      } else if (normTok.startsWith('ب') && isNumericToken(normTok.slice(1))) {
        currentHasAmount = true;
      }
    }

    if (current.length > 0) {
      clauses.push(current.join(' ').trim());
    }
  }

  if (clauses.length < 2 || clauses.length > 6) return null;

  const inheritedKind: CashKind = whole.kind === 'INCOME' ? 'INCOME' : 'EXPENSE';
  const inheritedMethod: VoiceMethod = whole.method ?? 'cash';
  const inheritedDateOffset = whole.dateOffsetDays;

  const items: VoiceBatchItem[] = [];
  for (let idx = 0; idx < clauses.length; idx += 1) {
    const clause = clauses[idx]!;
    const parsedClause = parseArabicVoiceEntry(clause, options);
    if (parsedClause.amountText === null) continue;
    const itemKind: CashKind =
      parsedClause.kind === 'INCOME' || parsedClause.kind === 'EXPENSE' ? parsedClause.kind : inheritedKind;
    items.push({
      id: `vb-${String(idx + 1)}`,
      rawClause: clause,
      kind: itemKind,
      amountText: parsedClause.amountText,
      category: parsedClause.category ?? '',
      method: parsedClause.method ?? inheritedMethod,
      currency: parsedClause.currency ?? baseCurrency,
      partyName: parsedClause.partyName ?? '',
      dateOffsetDays: parsedClause.dateOffsetDays !== 0 ? parsedClause.dateOffsetDays : inheritedDateOffset,
      note: clause,
    });
  }

  return items.length >= 2 ? items : null;
}

/* ------------------------------------------------------------------------------------------------
 * 4. Ledger-Aware Party Context (Real Open Balances Guide Direction & Prevent Overpayment)
 * ---------------------------------------------------------------------------------------------- */

export interface LedgerPartyInsight {
  readonly partyId: string;
  readonly partyName: string;
  readonly suggestedKind: 'PAYMENT' | 'DEBT' | null;
  readonly suggestedSide: Side | null;
  readonly contextNote: string | null;
  readonly overpaymentWarning: string | null;
}

const OUTGOING_PAYMENT_CUES: readonly string[] = ['اديت', 'عطيت', 'اعطيت', 'سلمت', 'حولت', 'دفعت', 'سددت'];

const INCOMING_PAYMENT_CUES: readonly string[] = [
  'ادى لي',
  'اداني',
  'عطاني',
  'سلمني',
  'دفع لي',
  'حول لي',
  'سدد',
  'دفع',
];

/**
 * Consults the merchant's real debt ledger for the named party:
 * - If the sentence is ambiguous («سالم 10000», «أديت لسالم 5000») and سالم has an active open debt on one side,
 *   proposes the matching settlement side with a clear factual balance note.
 * - If the party has 0 balance, never invents a debt settlement (returns null suggestion so the user chooses).
 * - If the spoken payment exceeds the party's open balance, surfaces an overpayment warning.
 */
export function inspectPartyLedgerContext(
  parsed: ParsedVoiceEntry,
  parties: readonly Party[],
  entries: readonly LedgerEntry[],
  currency: string,
): LedgerPartyInsight | null {
  if (parsed.partyName === null || parsed.partyName.trim() === '') return null;

  const normSpoken = normalizeSpeech(parsed.partyName);
  const party = parties.find((p) => {
    if (p.archivedAt !== null) return false;
    const normP = normalizeSpeech(p.name);
    return p.name.includes(parsed.partyName!) || normP.includes(normSpoken) || normSpoken.includes(normP);
  });
  if (party === undefined) return null;

  const balances = partyBalances(entries, party.id);
  const sameCurrency = balances.filter((b) => b.currency === currency);
  const targetRows = sameCurrency.length > 0 ? sameCurrency : balances;

  const recRow = targetRows.find((b) => b.side === 'RECEIVABLE' && b.balance > 0);
  const payRow = targetRows.find((b) => b.side === 'PAYABLE' && b.balance > 0);

  if (recRow === undefined && payRow === undefined) {
    return {
      partyId: party.id,
      partyName: party.name,
      suggestedKind: null,
      suggestedSide: null,
      contextNote: null,
      overpaymentWarning: null,
    };
  }

  const normalized = normalizeSpeech(parsed.rawText);
  const saysOutgoing = OUTGOING_PAYMENT_CUES.some((c) => isPhraseIn(normalized, c));
  const saysIncoming = INCOMING_PAYMENT_CUES.some((c) => isPhraseIn(normalized, c));

  let suggestedKind: 'PAYMENT' | 'DEBT' | null = null;
  let suggestedSide: Side | null = null;
  let contextNote: string | null = null;

  // Case A: Undecided sentence naming a party with an open debt -> smartly suggest settling that real debt.
  if (parsed.kind === null) {
    if (payRow !== undefined && recRow === undefined && saysOutgoing) {
      suggestedKind = 'PAYMENT';
      suggestedSide = 'PAYABLE';
      contextNote = `عليك رصيد قائم لـ ${party.name} (${formatIn(payRow.currency, payRow.balance)}) — يُرجّح أنها دفعة سداد له.`;
    } else if (recRow !== undefined && payRow === undefined && (saysIncoming || !saysOutgoing)) {
      suggestedKind = 'PAYMENT';
      suggestedSide = 'RECEIVABLE';
      contextNote = `على ${party.name} رصيد قائم لك (${formatIn(recRow.currency, recRow.balance)}) — يُرجّح أنها دفعة سداد منه.`;
    }
  } else if (parsed.kind === 'DEBT' && parsed.ambiguityReasons.includes('ambiguous-debt-side')) {
    // Case B: Directionless debt word («سلفة») for a known party with a single-side balance -> surface factual context.
    if (recRow !== undefined && payRow === undefined) {
      suggestedSide = 'RECEIVABLE';
      contextNote = `على ${party.name} دين حالي لك بقيمة ${formatIn(recRow.currency, recRow.balance)}.`;
    } else if (payRow !== undefined && recRow === undefined) {
      suggestedSide = 'PAYABLE';
      contextNote = `لك دين مسجل على نفسك لـ ${party.name} بقيمة ${formatIn(payRow.currency, payRow.balance)}.`;
    }
  }

  // Case C: Overpayment guard on PAYMENT entries.
  let overpaymentWarning: string | null = null;
  const effectiveKind = parsed.kind ?? suggestedKind;
  const effectiveSide = parsed.debtSide ?? suggestedSide;
  if (effectiveKind === 'PAYMENT' && effectiveSide !== null && parsed.amountText !== null) {
    const activeRow = effectiveSide === 'RECEIVABLE' ? recRow : payRow;
    if (activeRow !== undefined) {
      const spokenMinor = parseAmount(parsed.amountText, exponentOf(activeRow.currency));
      if (spokenMinor !== null && spokenMinor > activeRow.balance) {
        overpaymentWarning = `تنبيه: المبلغ المدخل أكبر من الرصيد المتبقي لـ ${party.name} (${formatIn(activeRow.currency, activeRow.balance)}) — تأكد قبل الحفظ.`;
      }
    }
  }

  return {
    partyId: party.id,
    partyName: party.name,
    suggestedKind,
    suggestedSide,
    contextNote,
    overpaymentWarning,
  };
}

/* ------------------------------------------------------------------------------------------------
 * 5. Local On-Device Personal Voice Learning (Remembers User's Own Vocabulary Locally)
 * ---------------------------------------------------------------------------------------------- */

export interface LearnedVoiceToken {
  readonly category: string | null;
  readonly method: VoiceMethod | null;
  readonly kind: CashKind | null;
  readonly count: number;
  readonly updatedAt: number;
}

export type VoiceLearningMap = Readonly<Record<string, LearnedVoiceToken>>;

function isVoiceLearningMap(value: unknown): value is VoiceLearningMap {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  for (const entry of Object.values(value as Record<string, unknown>)) {
    if (typeof entry !== 'object' || entry === null) return false;
    const r = entry as Record<string, unknown>;
    if (
      (r.category !== null && typeof r.category !== 'string') ||
      (r.method !== null && typeof r.method !== 'string') ||
      (r.kind !== null && r.kind !== 'INCOME' && r.kind !== 'EXPENSE') ||
      typeof r.count !== 'number' ||
      typeof r.updatedAt !== 'number'
    ) {
      return false;
    }
  }
  return true;
}

export const voiceLearningStore = defineStore<VoiceLearningMap>('qy.voice.learning', {
  version: 1,
  initial: () => ({}),
  validate: isVoiceLearningMap,
});

const LEARNING_IGNORE: ReadonlySet<string> = new Set([
  ...PARTY_STOP_WORDS.map(normalizeSpeech),
  ...THOUSAND_WORDS,
  ...MILLION_WORDS,
  ...HALF_WORDS,
  ...QUARTER_WORDS,
  ...VOICE_SCALES.flatMap((s) => s.phrases),
  ...SMALL_NUMBERS.flatMap((s) => s.phrases.filter((p) => !p.includes(' '))),
  ...VOICE_CURRENCIES.flatMap((c) => c.phrases.flatMap((p) => p.split(' '))),
  'صرفت',
  'صرفنا',
  'دفعت',
  'دفعنا',
  'اشتريت',
  'شريت',
  'قبضت',
  'استلمت',
  'بعت',
  'بعنا',
  'حصلت',
  'سددت',
  'حولت',
  'من',
  'على',
  'عند',
  'في',
  'الى',
  'عن',
  'مع',
  'حق',
  'عشان',
  'للعميل',
  'للمورد',
]);

/** Extracts distinctive content tokens from a spoken transcript for personal habit learning. */
export function extractLearningTokens(transcript: string): readonly string[] {
  const normalized = normalizeSpeech(normalizeAmountDigits(transcript));
  const tokens = normalized.split(' ').filter((tok) => {
    if (tok.length < 3) return false;
    if (/^\d/.test(tok)) return false;
    const bare = tok.length > 3 && tok.startsWith('ال') ? tok.slice(2) : tok;
    return !LEARNING_IGNORE.has(tok) && !LEARNING_IGNORE.has(bare);
  });
  return [...new Set(tokens)].slice(0, 4);
}

const MAX_LEARNED_TOKENS = 150;

/** Records the merchant's confirmed voice-entry choice locally on this device so future speech adapts to their habits. */
export function recordVoiceLearning(input: {
  readonly transcript: string;
  readonly kind: CashKind;
  readonly category: string;
  readonly method: VoiceMethod;
}): void {
  const tokens = extractLearningTokens(input.transcript);
  if (tokens.length === 0) return;

  const current = { ...voiceLearningStore.get() };
  const now = Date.now();
  const cleanCat = input.category.trim();

  for (const tok of tokens) {
    const prev = current[tok];
    current[tok] = {
      category: cleanCat !== '' ? cleanCat : (prev?.category ?? null),
      method: input.method,
      kind: input.kind,
      count: (prev?.count ?? 0) + 1,
      updatedAt: now,
    };
  }

  // Keep storage bounded to the most recent 150 learned keywords.
  const entries = Object.entries(current).sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const bounded: Record<string, LearnedVoiceToken> = {};
  for (const [key, val] of entries.slice(0, MAX_LEARNED_TOKENS)) {
    bounded[key] = val;
  }
  voiceLearningStore.set(bounded);
}

export interface AppliedLearningResult {
  readonly parsed: ParsedVoiceEntry;
  readonly learnedNote: string | null;
}

/** Enriches a parsed voice entry with the user's own locally-learned category/method preferences. */
export function applyLocalVoiceLearning(
  parsed: ParsedVoiceEntry,
  learningMap: VoiceLearningMap = voiceLearningStore.get(),
): AppliedLearningResult {
  if (parsed.isQuestion) return { parsed, learnedNote: null };
  const tokens = extractLearningTokens(parsed.rawText);
  if (tokens.length === 0) return { parsed, learnedNote: null };

  let best: LearnedVoiceToken | null = null;
  for (const tok of tokens) {
    const found = learningMap[tok];
    if (found === undefined) continue;
    if (best === null || found.count > best.count) best = found;
  }
  if (best === null) return { parsed, learnedNote: null };

  let next = parsed;
  const applied: string[] = [];

  if (next.category === null && best.category !== null) {
    next = { ...next, category: best.category };
    applied.push(`التصنيف «${best.category}»`);
  }
  if (next.method === null && best.method !== null && best.method !== 'cash' && best.count >= 2) {
    next = { ...next, method: best.method };
    applied.push('طريقة الدفع المعتادة');
  }

  return {
    parsed: next,
    learnedNote: applied.length > 0 ? `تم اقتراح ${applied.join(' و')} بناءً على عاداتك السابقة.` : null,
  };
}

/* ------------------------------------------------------------------------------------------------
 * 6. Unusual-Amount Anomaly Alert (Catches Extra-Zero Mic Mistakes Against Real Book History)
 * ---------------------------------------------------------------------------------------------- */

export interface AmountAnomalyAlert {
  readonly averageMinor: Minor;
  readonly sampleCount: number;
  readonly message: string;
}

/**
 * Compares a spoken amount against the user's real non-cancelled history in the same (kind, category, currency).
 * Requires at least 3 past entries to compute a trustworthy baseline; triggers when the spoken figure is
 * >= 5x the merchant's typical average (classic extra-zero speech recognition slip).
 */
export function checkAmountAnomaly(input: {
  readonly items: readonly CashItem[];
  readonly kind: CashKind;
  readonly category: string;
  readonly currency: string;
  readonly amountText: string;
}): AmountAnomalyAlert | null {
  const cleanCat = input.category.trim();
  if (cleanCat === '' || input.amountText.trim() === '') return null;

  const exp = exponentOf(input.currency);
  const spokenMinor = parseAmount(input.amountText, exp);
  if (spokenMinor === null || spokenMinor <= 0) return null;

  const normCat = normalizeSpeech(cleanCat);
  const history = input.items.filter(
    (row) =>
      !row.cancelled &&
      row.kind === input.kind &&
      row.currency === input.currency &&
      row.amountMinor > 0 &&
      normalizeSpeech(row.category) === normCat,
  );

  if (history.length < 3) return null;

  let sum = 0;
  for (const row of history) sum += row.amountMinor;
  const avgMinor = Math.round(sum / history.length) as Minor;
  if (avgMinor <= 0) return null;

  // Trigger alert when spoken amount is at least 5x the historical average.
  if (spokenMinor >= avgMinor * 5) {
    return {
      averageMinor: avgMinor,
      sampleCount: history.length,
      message: `تنبيه: المبلغ أكبر بكثير من المعتاد لبند «${cleanCat}» (المتوسط المعتاد: ${formatIn(input.currency, avgMinor)}) — تأكد من عدد الأصفار.`,
    };
  }

  return null;
}

/* ------------------------------------------------------------------------------------------------
 * 7. Mode- & Budget-Aware Category Resolution (Matches Active UI Chips + Custom/Budget Lines)
 * ---------------------------------------------------------------------------------------------- */

interface ModeCategoryRule {
  readonly target: string;
  readonly phrases: readonly string[];
}

const PERSONAL_EXPENSE_CATEGORY_RULES: readonly ModeCategoryRule[] = [
  {
    target: 'فواتير',
    phrases: [
      'فواتير كهرباء',
      'فواتير كهربا',
      'فاتوره كهرباء',
      'فاتوره كهربا',
      'فاتوره النور',
      'فاتوره نور',
      'فاتوره ميه',
      'فواتير ميه',
      'كهربا وميه',
      'ميه ونور',
      'فواتير',
      'فاتوره',
      'كهرباء',
      'كهربا',
      'مياه',
      'مويه',
      'ماي',
      'غاز',
      'انترنت',
      'واي فاي',
      'نت',
      'باقه',
      'اشتراك',
      'اتصالات',
      'تليفون',
      'تلفون',
      'موبايل',
      'جوال',
      'رصيد',
      'شحن',
    ],
  },
  {
    target: 'إيجار',
    phrases: ['ايجار', 'اجار', 'ايجار الشقه', 'ايجار البيت', 'ايجار السكن'],
  },
  {
    target: 'بقالة',
    phrases: [
      'بقاله',
      'سوبرماركت',
      'سوبر ماركت',
      'هايبر',
      'تموين',
      'خضار',
      'خضره',
      'فواكه',
      'فاكهه',
      'لحم',
      'لحمه',
      'دجاج',
      'فراخ',
      'سمك',
      'خبز',
      'عيش',
      'لبن',
      'حليب',
      'جبنه',
      'منظفات',
    ],
  },
  {
    target: 'مقاضي',
    phrases: ['مقاضي', 'مقاضي البيت', 'اغراض البيت', 'طلبات البيت', 'بيت', 'منزل'],
  },
  {
    target: 'أكل وشرب',
    phrases: [
      'اكل وشرب',
      'اكل',
      'شرب',
      'مشروبات',
      'طعام',
      'مطعم',
      'مطاعم',
      'غداء',
      'غدا',
      'عشاء',
      'عشا',
      'فطور',
      'فطار',
      'افطار',
      'قهوه',
      'كافيه',
      'كوفي',
      'نسكافيه',
      'شاي',
      'عصير',
      'وجبه',
      'شاورما',
      'بيتزا',
      'برجر',
      'ساندوتش',
      'فول',
      'طعميه',
      'كشري',
      'حلويات',
      'ماء',
    ],
  },
  {
    target: 'ملابس',
    phrases: [
      'ملابس',
      'هدوم',
      'لبس',
      'حذاء',
      'جزمه',
      'شنطه',
      'جاكيت',
      'قميص',
      'بنطلون',
      'ثوب',
      'ثياب',
      'عبايه',
    ],
  },
  {
    target: 'تسوق',
    phrases: [
      'تسوق',
      'شوبنج',
      'شوبينج',
      'مول',
      'عطر',
      'هديه',
      'هدايا',
      'اكسسوار',
      'اثاث',
      'اجهزه',
      'مشتريات',
    ],
  },
  {
    target: 'مواصلات',
    phrases: [
      'بنزين',
      'بترول',
      'ديزل',
      'سولار',
      'وقود',
      'مواصلات',
      'تاكسي',
      'اجره',
      'باص',
      'اتوبيس',
      'ميكروباص',
      'مترو',
      'سياره',
      'عربيه',
      'اوبر',
      'اندرايف',
      'مشوار كريم',
      'توصيل',
      'دليفري',
      'موقف',
      'باركنج',
      'غسيل سياره',
      'زيت سياره',
    ],
  },
  {
    target: 'صحة',
    phrases: [
      'صحه',
      'دواء',
      'دوا',
      'علاج',
      'صيدليه',
      'دكتور',
      'طبيب',
      'عياده',
      'مستشفى',
      'مستشفي',
      'كشف',
      'تحليل',
      'تحاليل',
      'اشعه',
      'اسنان',
      'عمليه',
      'نظاره',
    ],
  },
  {
    target: 'تعليم',
    phrases: ['تعليم', 'مدرسه', 'جامعه', 'دروس', 'كورس', 'دورات', 'كتب', 'قرطاسيه'],
  },
  {
    target: 'ادخار',
    phrases: ['ادخار', 'توفير', 'جمعيه', 'حصاله', 'استثمار'],
  },
];

const PERSONAL_INCOME_CATEGORY_RULES: readonly ModeCategoryRule[] = [
  { target: 'راتب', phrases: ['راتب', 'مرتب', 'معاش', 'نزل الراتب', 'نزل المرتب', 'نزل المعاش'] },
  { target: 'مكافأة', phrases: ['مكافاه', 'بونص', 'حافز', 'عموله'] },
  { target: 'عمل حر', phrases: ['عمل حر', 'فريلانس'] },
  { target: 'عائد', phrases: ['عائد', 'ارباح', 'ربحت', 'كسبت'] },
];

const BUSINESS_EXPENSE_CATEGORY_RULES: readonly ModeCategoryRule[] = [
  {
    target: 'كهرباء ومياه',
    phrases: [
      'فواتير كهرباء',
      'فواتير كهربا',
      'فاتوره كهرباء',
      'فاتوره كهربا',
      'فاتوره النور',
      'فاتوره نور',
      'فاتوره ميه',
      'كهربا وميه',
      'كهرباء',
      'كهربا',
      'مياه',
      'مويه',
      'غاز',
      'انترنت',
      'واي فاي',
      'نت',
      'فواتير',
      'فاتوره',
      'اتصالات',
      'رصيد',
    ],
  },
  { target: 'إيجار المحل', phrases: ['ايجار', 'اجار', 'ايجار المحل', 'ايجار المخزن'] },
  { target: 'رواتب', phrases: ['راتب', 'رواتب', 'مرتب', 'يوميه', 'عامل', 'عمال', 'موظفين', 'اجور'] },
  { target: 'بضاعة', phrases: ['بضاعه', 'مخزون', 'توريد', 'مشتريات', 'جمله', 'خامات', 'تغليف'] },
  {
    target: 'مواصلات',
    phrases: ['بنزين', 'بترول', 'ديزل', 'سولار', 'وقود', 'مواصلات', 'سياره', 'مشاوير', 'تاكسي', 'اجره'],
  },
  {
    target: 'شحن وتوصيل',
    phrases: ['شحن', 'توصيل', 'دليفري', 'شحن بضاعه'],
  },
  { target: 'صيانة', phrases: ['صيانه', 'تصليح', 'اصلاح', 'ورشه', 'كهربائي', 'سباك', 'نجار'] },
];

const BUSINESS_INCOME_CATEGORY_RULES: readonly ModeCategoryRule[] = [
  { target: 'مبيعات جملة', phrases: ['مبيعات جمله', 'جمله'] },
  { target: 'خدمات', phrases: ['خدمات', 'خدمه', 'صيانه', 'تصليح'] },
  { target: 'مبيعات يومية', phrases: ['مبيعات', 'بيع', 'بعت', 'نقديه', 'ايراد', 'ايرادات'] },
];

const ML_CATEGORY_ALIASES: Readonly<Record<CategoryNluLabel, readonly string[]>> = {
  'طعام وشراب': ['طعام وشراب', 'طعام', 'أكل ومقاضي', 'أكل', 'مقاضي', 'مطاعم', 'ضيافة'],
  'مواصلات ووقود': ['مواصلات ووقود', 'مواصلات', 'وقود', 'بنزين', 'سيارة', 'تنقل'],
  'إيجار وسكن': ['إيجار وسكن', 'إيجار', 'إيجار ومرافق', 'سكن'],
  'فواتير وخدمات': ['فواتير وخدمات', 'فواتير', 'كهرباء ومياه', 'إيجار ومرافق', 'مرافق', 'خدمات'],
  'اتصالات وإنترنت': ['اتصالات وإنترنت', 'اتصالات', 'إنترنت', 'فواتير'],
  'بضاعة ومخزون': ['بضاعة ومخزون', 'بضاعة', 'مخزون', 'مشتريات'],
  'صيانة وتجهيزات': ['صيانة وتجهيزات', 'صيانة', 'تجهيزات', 'معدات', 'أجهزة'],
  'رواتب وعمالة': ['رواتب وعمالة', 'رواتب وأجور', 'رواتب', 'أجور', 'عمالة'],
  'تسويق وتغليف': ['تسويق وتغليف', 'تسويق', 'تغليف', 'إعلانات', 'دعاية'],
  'شحن وتوصيل': ['شحن وتوصيل', 'شحن', 'توصيل', 'نقل'],
  'صحة وعلاج': ['صحة وعلاج', 'صحة', 'علاج', 'طب', 'أدوية'],
  'تعليم واشتراكات': ['تعليم واشتراكات', 'تعليم', 'اشتراكات', 'قرطاسية'],
  مبيعات: ['مبيعات', 'دخل', 'إيرادات'],
  أخرى: ['مصروفات عامة', 'مصاريف عامة', 'أخرى', 'نثريات', 'متفرقات'],
};

function findMatchingAvailableAlias(label: CategoryNluLabel, available: readonly string[]): string | null {
  const aliases = ML_CATEGORY_ALIASES[label];
  for (const alias of aliases) {
    const normAlias = normalizeSpeech(alias);
    const match = available.find((cat) => {
      const nc = normalizeSpeech(cat);
      return (
        nc === normAlias ||
        (nc.length >= 3 && normAlias.length >= 3 && (nc.includes(normAlias) || normAlias.includes(nc)))
      );
    });
    if (match !== undefined) return match;
  }
  return null;
}

export interface SmartCategorySuggestion {
  readonly category: string;
  readonly source: 'direct' | 'rule' | 'learned' | 'ml' | 'extracted' | 'none';
  readonly isNew: boolean;
  readonly infoNote: string | null;
}

/**
 * Full 5-stage offline category resolver handling BOTH known categories and brand-new items:
 * 1) Exact / longest direct match against the user's own budget lines, custom categories, or active chips.
 * 2) Mode-aware semantic rules.
 * 3) On-device learned keyword mapping (`parsedCategory` from `applyLocalVoiceLearning`).
 * 4) Embedded offline ML semantic category classifier (`categoryIntentModel.json`).
 * 5) Open-ended unknown-item label extractor (`extractUnknownItemLabel`) so brand-new items
 *    like «كاميرا مراقبة» or «علف غنم» still get a clean suggested category and are learned once saved.
 */
export function suggestSmartCategory(input: {
  readonly rawText: string;
  readonly parsedCategory: string | null;
  readonly kind: CashKind;
  readonly mode: 'personal' | 'business';
  readonly availableCategories?: readonly string[];
}): SmartCategorySuggestion {
  const normalized = normalizeSpeech(normalizeAmountDigits(input.rawText));
  const available = input.availableCategories ?? [];

  // 1) Direct match against the user's actual visible categories / budget lines (longest phrase wins).
  let directMatch: { name: string; weight: number } | null = null;
  for (const cat of available) {
    const clean = cat.trim();
    if (clean === '') continue;
    const normCat = normalizeSpeech(clean);
    if (normCat === '') continue;
    if (isPhraseIn(normalized, normCat)) {
      const weight = normCat.split(' ').length * 100 + normCat.length;
      if (directMatch === null || weight > directMatch.weight) {
        directMatch = { name: clean, weight };
      }
    }
  }
  if (directMatch !== null) {
    return { category: directMatch.name, source: 'direct', isNew: false, infoNote: null };
  }

  // 2) Mode-aware semantic rules mapped directly to the active mode's preset chips.
  const rules =
    input.mode === 'personal'
      ? input.kind === 'INCOME'
        ? PERSONAL_INCOME_CATEGORY_RULES
        : PERSONAL_EXPENSE_CATEGORY_RULES
      : input.kind === 'INCOME'
        ? BUSINESS_INCOME_CATEGORY_RULES
        : BUSINESS_EXPENSE_CATEGORY_RULES;

  let bestRule: { target: string; weight: number } | null = null;
  for (const rule of rules) {
    for (const phrase of rule.phrases) {
      if (!isPhraseIn(normalized, phrase)) continue;
      const weight = phrase.split(' ').length * 100 + phrase.length;
      if (bestRule === null || weight > bestRule.weight) {
        bestRule = { target: rule.target, weight };
      }
    }
  }
  if (bestRule !== null) {
    return { category: bestRule.target, source: 'rule', isNew: false, infoNote: null };
  }

  // 3) User's own on-device learned preference or parser's canonical category.
  if (input.parsedCategory !== null && input.parsedCategory.trim() !== '') {
    const cleanParsed = input.parsedCategory.trim();
    const isAlreadyKnown = available.some((c) => normalizeSpeech(c) === normalizeSpeech(cleanParsed));
    return { category: cleanParsed, source: 'learned', isNew: !isAlreadyKnown, infoNote: null };
  }

  // 4) Embedded offline ML semantic category classifier (generalizes to unseen Arabic/English items).
  const mlCat = classifyExpenseCategory(input.rawText);
  if (mlCat !== null && mlCat.label !== 'أخرى' && mlCat.confidence >= 0.42 && mlCat.margin >= 0.1) {
    // Avoid classifying an EXPENSE as «مبيعات» or an INCOME into an expense bucket on weak signal
    const kindCompatible = input.kind === 'INCOME' ? mlCat.label === 'مبيعات' : mlCat.label !== 'مبيعات';
    if (kindCompatible) {
      const mapped = findMatchingAvailableAlias(mlCat.label, available);
      if (mapped !== null) {
        return {
          category: mapped,
          source: 'ml',
          isNew: false,
          infoNote: `تم تصنيفها تلقائياً ضمن «${mapped}».`,
        };
      }
      return {
        category: mlCat.label,
        source: 'ml',
        isNew: true,
        infoNote: `تصنيف جديد مقترح: «${mlCat.label}» — سيُحفظ تلقائياً عند التأكيد.`,
      };
    }
  }

  // 5) Open-ended unknown-item extractor («صرفت 600 على علف غنم» -> «علف غنم»).
  const extracted = extractUnknownItemLabel(input.rawText);
  if (extracted !== null) {
    const isKnown = available.some((c) => normalizeSpeech(c) === normalizeSpeech(extracted));
    return {
      category: extracted,
      source: 'extracted',
      isNew: !isKnown,
      infoNote: isKnown ? null : `بند جديد مقترح: «${extracted}» — سيُحفظ ويتذكّره التطبيق للمرة القادمة.`,
    };
  }

  return { category: '', source: 'none', isNew: false, infoNote: null };
}

/**
 * Resolves the best visible UI category for a spoken cashbook entry across direct matches,
 * mode-aware rules, personal learning, offline ML classification, and open-ended item extraction.
 */
export function resolveVoiceCategoryForUI(input: {
  readonly rawText: string;
  readonly parsedCategory: string | null;
  readonly kind: CashKind;
  readonly mode: 'personal' | 'business';
  readonly availableCategories?: readonly string[];
}): string {
  return suggestSmartCategory(input).category;
}
