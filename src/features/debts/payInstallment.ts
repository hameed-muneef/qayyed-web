/**
 * Settles a scheduled debt installment against the real debt ledger.
 *
 * Unlike marking `paidAtIso` alone, this records a real `PAYMENT` entry, auto-allocates it to the oldest
 * open debts of the same party, side, and currency, and only then flags the installment as paid.
 */

import { exponentOf } from '../../domain/currencies';
import type { Minor } from '../../domain/money';
import type { LedgerEntry } from '../../domain/types';
import { todayIso } from '../../lib/dates';
import { installmentsStore, markInstallmentPaid, type DebtInstallment } from './installments';
import { recordPaymentAndAllocate } from './public';
import { REFUSALS } from './strings';

export type PayInstallmentOutcome =
  { readonly ok: true; readonly entry: LedgerEntry } | { readonly ok: false; readonly reason: string };

/** Converts integer Minor units to a plain decimal string (no grouping separators, no float math). */
function minorToPlainText(amount: Minor, exponent: number): string {
  const digits = String(Math.abs(amount));
  if (exponent <= 0) return digits;
  const padded = digits.padStart(exponent + 1, '0');
  const whole = padded.slice(0, -exponent);
  const frac = padded.slice(-exponent);
  return `${whole}.${frac}`;
}

export async function payInstallment(
  inst: DebtInstallment,
  today: string = todayIso(),
): Promise<PayInstallmentOutcome> {
  if (inst.paidAtIso !== null) {
    return { ok: false, reason: 'هذا القسط مسدّد بالفعل.' };
  }
  if (!installmentsStore.isWritable()) {
    return {
      ok: false,
      reason:
        'جدول الأقساط على هذا الجهاز غير مقروء، فلن أكتب فوقه. بياناتك القديمة ما زالت على الجهاز؛ استعد نسخة احتياطية أولاً.',
    };
  }

  const label =
    inst.totalCount > 1 ? `سداد قسط ${String(inst.index)} من ${String(inst.totalCount)}` : 'سداد قسط مجدول';
  const description =
    inst.note !== null && inst.note.trim() !== '' ? `${label} — ${inst.note.trim()}` : label;

  const outcome = await recordPaymentAndAllocate({
    type: 'PAYMENT',
    partyId: inst.partyId,
    side: inst.side,
    currency: inst.currency,
    amountText: minorToPlainText(inst.amountMinor, exponentOf(inst.currency)),
    entryDate: today,
    dueDate: '',
    description,
  });

  if (!outcome.ok) {
    return { ok: false, reason: REFUSALS[outcome.code] };
  }

  const marked = markInstallmentPaid(inst.id, today);
  if (!marked) {
    return {
      ok: false,
      reason: 'تم تسجيل السداد في دفتر الديون، لكن تعذّر تحديث حالة القسط في الجدول.',
    };
  }

  return { ok: true, entry: outcome.value };
}
