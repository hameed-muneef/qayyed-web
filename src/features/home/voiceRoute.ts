import type { CashKind, Side } from '../../domain/types';
import type { ParsedVoiceEntry } from '../../lib/voiceEntry';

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
      readonly party: string;
      readonly note: string;
    }
  | {
      readonly sheet: 'debt';
      readonly entryType: 'DEBT' | 'PAYMENT';
      readonly side: Side;
      readonly amountText: string;
      readonly party: string;
      readonly note: string;
    };

export function routeForVoice(parsed: ParsedVoiceEntry, fallbackKind: CashKind): VoiceRoute {
  const amountText = parsed.amountText ?? '';
  const party = parsed.partyName ?? '';
  const note = parsed.note;

  if (parsed.kind === 'INCOME' || parsed.kind === 'EXPENSE') {
    return { sheet: 'cashbook', kind: parsed.kind, amountText, category: parsed.category ?? '', party, note };
  }
  if (parsed.kind === 'DEBT' || parsed.kind === 'PAYMENT') {
    return {
      sheet: 'debt',
      entryType: parsed.kind === 'PAYMENT' ? 'PAYMENT' : 'DEBT',
      side: parsed.debtSide ?? 'RECEIVABLE',
      amountText,
      party,
      note,
    };
  }
  // Nothing in the sentence decided the kind: the cashbook sheet opens as it always does, with what was heard in it.
  return { sheet: 'cashbook', kind: fallbackKind, amountText, category: parsed.category ?? '', party, note };
}
