/**
 * Debt Installments & Payment Promises ("جدولة الأقساط ومواعيد السداد").
 *
 * Allows scheduling either a single payment promise date or N equal installments for any party.
 * Splits total integer Minor amounts cleanly without float arithmetic — any remainder minor units
 * are absorbed into the final installment so the sum matches the planned total 100%.
 */

import { minor, parseAmountIn, type Minor } from '../../domain/money';
import type { Side } from '../../domain/types';
import { daysBetween, isIsoDate } from '../../lib/dates';
import { newId } from '../../lib/ids';
import { defineStore } from '../../lib/storage';

export type InstallmentCadence = 'monthly' | 'weekly' | 'single';

export interface DebtInstallment {
  readonly id: string;
  readonly planId: string;
  readonly partyId: string;
  readonly side: Side;
  readonly currency: string;
  readonly amountMinor: Minor;
  readonly dueDateIso: string;
  readonly index: number;
  readonly totalCount: number;
  readonly note: string | null;
  readonly paidAtIso: string | null;
}

function isDebtInstallment(value: unknown): value is DebtInstallment {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    row.id.length > 0 &&
    typeof row.planId === 'string' &&
    row.planId.length > 0 &&
    typeof row.partyId === 'string' &&
    row.partyId.length > 0 &&
    (row.side === 'RECEIVABLE' || row.side === 'PAYABLE') &&
    typeof row.currency === 'string' &&
    row.currency.length > 0 &&
    typeof row.amountMinor === 'number' &&
    Number.isInteger(row.amountMinor) &&
    row.amountMinor > 0 &&
    typeof row.dueDateIso === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(row.dueDateIso) &&
    typeof row.index === 'number' &&
    Number.isInteger(row.index) &&
    row.index >= 1 &&
    typeof row.totalCount === 'number' &&
    Number.isInteger(row.totalCount) &&
    row.totalCount >= 1 &&
    (row.note === null || typeof row.note === 'string') &&
    (row.paidAtIso === null || typeof row.paidAtIso === 'string')
  );
}

export const installmentsStore = defineStore<readonly DebtInstallment[]>('qy.debts.installments', {
  version: 1,
  initial: () => [],
  validate: (value): value is readonly DebtInstallment[] =>
    Array.isArray(value) && value.every(isDebtInstallment),
});

function addCadenceStep(startIso: string, cadence: InstallmentCadence, stepIndex: number): string {
  if (stepIndex === 0 || cadence === 'single') return startIso;
  const [y, m, d] = startIso.split('-').map((n) => Number.parseInt(n, 10));
  if (cadence === 'weekly') {
    const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + stepIndex * 7));
    return dt.toISOString().slice(0, 10);
  }
  // Monthly: clamp day to month's max days (e.g. Jan 31 -> Feb 28/29)
  const targetMonthIndex = (m ?? 1) - 1 + stepIndex;
  const targetYear = (y ?? 2026) + Math.floor(targetMonthIndex / 12);
  const normMonth = ((targetMonthIndex % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, normMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d ?? 1, maxDay);
  return new Date(Date.UTC(targetYear, normMonth, clampedDay)).toISOString().slice(0, 10);
}

export type ScheduleOutcome =
  | { readonly ok: true; readonly items: readonly DebtInstallment[] }
  | { readonly ok: false; readonly reason: string };

export function createInstallmentSchedule(input: {
  readonly partyId: string;
  readonly side: Side;
  readonly currency: string;
  readonly totalAmountText: string;
  readonly firstDueDateIso: string;
  readonly count: number;
  readonly cadence: InstallmentCadence;
  readonly note?: string;
}): ScheduleOutcome {
  if (input.partyId.trim() === '') return { ok: false, reason: 'اختر الطرف أولاً.' };
  if (!isIsoDate(input.firstDueDateIso)) return { ok: false, reason: 'أدخل تاريخ استحقاق صحيح.' };
  const cleanTotalText = input.totalAmountText.replace(/[\u066c,\u00a0\s]/g, '');
  const totalMinor = parseAmountIn(input.currency, cleanTotalText);
  if (totalMinor === null || totalMinor <= 0) return { ok: false, reason: 'أدخل مبلغاً صحيحاً.' };

  const count = input.cadence === 'single' ? 1 : Math.max(1, Math.min(24, Math.floor(input.count)));
  if (totalMinor < count) return { ok: false, reason: 'المبلغ أصغر من عدد الأقساط.' };

  const baseShare = Math.floor(totalMinor / count);
  const remainder = totalMinor - baseShare * count;
  const planId = newId();
  const cleanNote = (input.note ?? '').trim();

  const created: DebtInstallment[] = [];
  for (let i = 0; i < count; i += 1) {
    const share = i === count - 1 ? baseShare + remainder : baseShare;
    created.push({
      id: newId(),
      planId,
      partyId: input.partyId,
      side: input.side,
      currency: input.currency,
      amountMinor: minor(share),
      dueDateIso: addCadenceStep(input.firstDueDateIso, input.cadence, i),
      index: i + 1,
      totalCount: count,
      note: cleanNote === '' ? null : cleanNote.slice(0, 100),
      paidAtIso: null,
    });
  }

  // The same rule as every other money write: a plan written over a table we cannot read would be a plan that is not
  // there, and the merchant would schedule payments against a schedule the device never kept.
  if (!installmentsStore.isWritable()) {
    return {
      ok: false,
      reason:
        'جدول الأقساط على هذا الجهاز غير مقروء، فلن أكتب فوقه. بياناتك القديمة ما زالت على الجهاز؛ استعد نسخة احتياطية أولاً.',
    };
  }
  installmentsStore.update((current) => [...created, ...current]);
  return { ok: true, items: created };
}

/** True when the mark was written; false when the table refused it. */
export function markInstallmentPaid(id: string, dateIso: string): boolean {
  if (!installmentsStore.isWritable()) return false;
  installmentsStore.update((current) =>
    current.map((item) => (item.id === id ? { ...item, paidAtIso: dateIso } : item)),
  );
  return true;
}

export function removeInstallment(id: string): boolean {
  if (!installmentsStore.isWritable()) return false;
  installmentsStore.update((current) => current.filter((item) => item.id !== id));
  return true;
}

export interface UpcomingInstallmentView {
  readonly installment: DebtInstallment;
  readonly status: 'overdue' | 'today' | 'week';
  readonly daysDiff: number;
}

/**
 * Returns unpaid installments that are overdue, due today, or due within `windowDays` (default 7).
 */
export function upcomingInstallments(
  all: readonly DebtInstallment[],
  today: string,
  windowDays = 7,
): readonly UpcomingInstallmentView[] {
  const out: UpcomingInstallmentView[] = [];
  for (const inst of all) {
    if (inst.paidAtIso !== null) continue;
    const diff = daysBetween(today, inst.dueDateIso);
    if (diff < 0) {
      out.push({ installment: inst, status: 'overdue', daysDiff: diff });
    } else if (diff === 0) {
      out.push({ installment: inst, status: 'today', daysDiff: 0 });
    } else if (diff <= windowDays) {
      out.push({ installment: inst, status: 'week', daysDiff: diff });
    }
  }
  return out.sort((a, b) => a.daysDiff - b.daysDiff);
}
