/**
 * Plain-Arabic mistake-prevention guidance derived from a parsed voice entry.
 *
 * Whenever the parser sees conflicting intents, multiple amounts, an unclear debt direction, or a missing/partial
 * figure, these messages tell the merchant clearly what needs confirmation before anything is saved.
 */

import type { ParsedVoiceEntry } from './voiceEntry';
import { normalizeSpeech } from './voiceLexicon';

/** Session key used to hand a spoken question from the global microphone directly to «مساعد قيّد» (/ask). */
export const PENDING_ASK_STORAGE_KEY = 'qy.voice.pendingAsk';

/** Saves a spoken question so `/ask` can pick it up and answer immediately upon navigation. */
export function stashPendingAskQuestion(question: string): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(PENDING_ASK_STORAGE_KEY, question.trim());
    }
  } catch {
    // Restricted storage environment — navigation still works.
  }
}

/** Reads and clears any stashed spoken question for `/ask`. */
export function consumePendingAskQuestion(): string | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(PENDING_ASK_STORAGE_KEY);
    if (raw === null) return null;
    window.sessionStorage.removeItem(PENDING_ASK_STORAGE_KEY);
    const trimmed = raw.trim();
    return trimmed === '' ? null : trimmed;
  } catch {
    return null;
  }
}

/** True when the parsed voice entry needs the user to explicitly pick the movement type before saving. */
export function needsKindConfirmation(parsed: ParsedVoiceEntry): boolean {
  return (
    parsed.kind === null ||
    parsed.ambiguityReasons.includes('missing-kind') ||
    parsed.ambiguityReasons.includes('conflicting-intents')
  );
}

/** Builds short, actionable plain-Arabic confirmation notes for any detected ambiguity or conflict. */
export function voiceWarningsFor(parsed: ParsedVoiceEntry): readonly string[] {
  const warnings: string[] = [];

  if (parsed.ambiguityReasons.includes('conflicting-intents')) {
    warnings.push('الجملة تحتوي على أكثر من نوع حركة معاً — اختر النوع الصحيح أولاً لمنع الخطأ.');
  }

  if (parsed.ambiguityReasons.includes('multiple-amounts') && parsed.detectedAmounts.length > 1) {
    warnings.push(
      `سُمِع أكثر من مبلغ (${parsed.detectedAmounts.join(' ، ')}) — اختر المبلغ الصحيح أو استخدم «تقسيم الدفعة».`,
    );
  }

  if (parsed.ambiguityReasons.includes('partial-amount')) {
    warnings.push('ذُكر جزء أو نسبة من المبلغ فقط — أدخل القيمة الدقيقة قبل الحفظ.');
  } else if (parsed.ambiguityReasons.includes('missing-amount')) {
    warnings.push('لم يُسمع مبلغ واضح — أدخل المبلغ يدوياً للتأكيد.');
  }

  if (parsed.ambiguityReasons.includes('multiple-parties')) {
    warnings.push('الجملة فيها أكثر من شخص ومبلغ لكل واحد — سجّل كل واحد في حركة منفصلة قبل الحفظ.');
  }

  if (parsed.ambiguityReasons.includes('currency-mismatch')) {
    warnings.push(
      'المبلغ مذكور بعملة غير عملة الدفتر — تأكد من العملة قبل الحفظ. لن أحوّل بين العملتين من عندي.',
    );
  }

  if (parsed.ambiguityReasons.includes('ambiguous-party')) {
    warnings.push('الاسم ينطبق على أكثر من عميل — اختر العميل الصحيح قبل الحفظ.');
  }

  if (parsed.ambiguityReasons.includes('vague-period')) {
    warnings.push('اليوم غير محدد بدقة («أول الشهر»، «من يوم الخميس») — حدّد التاريخ قبل الحفظ.');
  }

  if (parsed.ambiguityReasons.includes('ambiguous-debt-side')) {
    warnings.push('تأكد من اتجاه الدين: هل هو «دين لك» (عند الناس) أم «دين عليك»؟');
  }

  if (
    parsed.kind === 'DEBT' &&
    parsed.partyName === null &&
    /(?:^|\s)(?:استلفت|اتسلفت|تسلفت)(?=\s|$)/.test(normalizeSpeech(parsed.rawText))
  ) {
    warnings.push('إذا كنت تقصد «اصطرفت» (مصروف)، اضغط «مصروف» أو سجّلها في الصندوق.');
  }

  return warnings;
}

/**
 * True only when a spoken cashbook entry (EXPENSE or INCOME) is completely unambiguous, has a valid amount and
 * category, carries no safety warnings or spending anomalies, and can safely be confirmed with a single tap
 * instead of opening the full multi-field entry sheet. Debts and debt payments always open the full review sheet.
 */
export function canQuickConfirmCashVoice(input: {
  readonly parsed: ParsedVoiceEntry;
  readonly resolvedCategory: string;
  readonly hasValidAmount: boolean;
  readonly hasAnomaly: boolean;
}): boolean {
  const { parsed, resolvedCategory, hasValidAmount, hasAnomaly } = input;
  if (parsed.kind !== 'EXPENSE' && parsed.kind !== 'INCOME') return false;
  if (parsed.confidence !== 'high') return false;
  if (needsKindConfirmation(parsed)) return false;
  if (voiceWarningsFor(parsed).length > 0) return false;
  if (!hasValidAmount) return false;
  if (resolvedCategory.trim() === '') return false;
  if (hasAnomaly) return false;
  return true;
}
