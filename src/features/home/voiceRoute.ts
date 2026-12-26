import type { CashKind, Side } from '../../domain/types';
import type { ParsedVoiceEntry } from '../../lib/voiceEntry';
import type { VoiceMethod } from '../../lib/voiceLexicon';

/**
 * Where a spoken sentence lands. The parser says what the sentence is; this says which sheet opens and what it
 * opens with. Nothing here saves anything - the sheet is filled for review, and he presses save.
 */
export type VoiceRoute =
  | {
      readonly sheet: 'cashbook';
      readonly kind: CashKind;
      readonly amountText: string;
      readonly category: string;
      readonly method: VoiceMethod;
      readonly party: string;
      readonly note: string;
      readonly dateOffsetDays: number;
    }
  | {
      readonly sheet: 'debt';
      readonly entryType: 'DEBT' | 'PAYMENT';
      readonly side: Side;
      readonly amountText: string;
      readonly party: string;
      readonly note: string;
      readonly dateOffsetDays: number;
    };

export function routeForVoice(parsed: ParsedVoiceEntry, fallbackKind: CashKind): VoiceRoute {
  const amountText = parsed.amountText ?? '';
  const party = parsed.partyName ?? '';
  const note = parsed.note;
  const method: VoiceMethod = parsed.method ?? 'cash';
  const dateOffsetDays = parsed.dateOffsetDays;

  if (parsed.kind === 'INCOME' || parsed.kind === 'EXPENSE') {
    return {
      sheet: 'cashbook',
      kind: parsed.kind,
      amountText,
      category: parsed.category ?? '',
      method,
      party,
      note,
      dateOffsetDays,
    };
  }
  if (parsed.kind === 'DEBT' || parsed.kind === 'PAYMENT') {
    return {
      sheet: 'debt',
      entryType: parsed.kind === 'PAYMENT' ? 'PAYMENT' : 'DEBT',
      side: parsed.debtSide ?? 'RECEIVABLE',
      amountText,
      party,
      note,
      dateOffsetDays,
    };
  }
  // Nothing in the sentence decided the kind: the cashbook sheet opens as it always does, with what was heard in it.
  return {
    sheet: 'cashbook',
    kind: fallbackKind,
    amountText,
    category: parsed.category ?? '',
    method,
    party,
    note,
    dateOffsetDays,
  };
}
