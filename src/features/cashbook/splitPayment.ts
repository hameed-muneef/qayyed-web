/**
 * Atomic Split Payment ("تقسيم الدفعة") across Cashbook and Debts (Single Source of Truth).
 *
 * Allows splitting a single business transaction into multiple legs:
 * e.g., Cash + Bank/Wallet, OR Paid (Cash/Bank) + Remaining Credit/Debt on a Customer/Supplier.
 *
 * Invariants:
 * - All arithmetic stays in integer Minor units.
 * - Sum of all legs MUST equal totalMinor exactly (100% match).
 * - If a credit leg targets a customer with a blocking credit limit, the entire transaction is refused.
 * - If the ledger write fails for any reason, cashbookStore is rolled back synchronously so no partial state persists.
 */

import { exponentOf } from '../../domain/currencies';
import { amountTextPlain, formatIn, type Minor } from '../../domain/money';
import type { CashKind } from '../../domain/types';
import { recordAuditEvent } from '../../lib/auditLog';
import { newId } from '../../lib/ids';
import { partyBalances } from '../debts/selectors';
import { entriesStore, partiesStore } from '../debts/store';
import { creditLimitPolicyStore, creditLimitsStore, projectCreditLimit } from '../debts/whatsapp';
import { addEntry, reverseEntry } from '../debts/write';
import { rememberCurrency } from './currency';
import { cashbookStore, type CashMethod, type CashRow } from './store';

export interface SplitLegInput {
  readonly id: string;
  readonly channel: CashMethod | 'credit';
  readonly amountMinor: Minor;
  /** Required when channel === 'credit'. */
  readonly partyId?: string;
}

export interface SplitPaymentInput {
  readonly kind: CashKind;
  readonly category: string;
  readonly currency: string;
  readonly totalMinor: Minor;
  readonly dateIso: string;
  readonly note: string;
  readonly legs: readonly SplitLegInput[];
}

export type SplitPaymentOutcome =
  | {
      readonly ok: true;
      readonly cashIds: readonly string[];
      readonly debtEntryId: string | null;
      readonly reference: string;
    }
  | { readonly ok: false; readonly reason: string };

/** Pure validation of split payment legs in integer Minor units. */
export function validateSplitLegs(
  totalMinor: Minor,
  legs: readonly SplitLegInput[],
): { ok: true } | { ok: false; reason: string } {
  if (!Number.isInteger(totalMinor) || totalMinor <= 0) {
    return { ok: false, reason: 'أدخل المبلغ الإجمالي بشكل صحيح أولاً.' };
  }
  const activeLegs = legs.filter((leg) => leg.amountMinor > 0);
  if (activeLegs.length < 2) {
    return { ok: false, reason: 'يتطلب تقسيم الدفعة جزأين بمبالغ أكبر من صفر على الأقل.' };
  }
  let sum = 0;
  for (const leg of activeLegs) {
    if (!Number.isInteger(leg.amountMinor) || leg.amountMinor <= 0) {
      return { ok: false, reason: 'جميع مبالغ التقسيم يجب أن تكون أرقاماً موجبة صحيحة.' };
    }
    sum += leg.amountMinor;
    if (leg.channel === 'credit' && (!leg.partyId || leg.partyId.trim() === '')) {
      return { ok: false, reason: 'اختر العميل أو المورد للجزء الآجل (الدين).' };
    }
  }
  if (sum !== totalMinor) {
    return { ok: false, reason: 'مجموع الأجزاء لا يطابق المبلغ الإجمالي بدقة.' };
  }
  return { ok: true };
}

/**
 * Atomically commits a split payment across `qy.cashbook.entries` and `qy.debts.entries`.
 * Rolls back cashbook entries if any debt leg fails.
 */
export async function commitSplitPayment(input: SplitPaymentInput): Promise<SplitPaymentOutcome> {
  const valid = validateSplitLegs(input.totalMinor, input.legs);
  if (!valid.ok) return valid;

  const activeLegs = input.legs.filter((l) => l.amountMinor > 0);
  const creditLegs = activeLegs.filter((l) => l.channel === 'credit');
  const cashLegs = activeLegs.filter((l) => l.channel !== 'credit');

  const parties = partiesStore.get();
  const entries = entriesStore.get();
  const limits = creditLimitsStore.get();
  const policy = creditLimitPolicyStore.get();

  // Pre-validate all credit legs & credit limits BEFORE writing anything
  for (const leg of creditLegs) {
    const party = parties.find((p) => p.id === leg.partyId && p.archivedAt === null);
    if (party === undefined) {
      return { ok: false, reason: 'الطرف المختار للجزء الآجل غير موجود أو مؤرشف.' };
    }
    if (input.kind === 'INCOME') {
      const balances = partyBalances(entries, party.id);
      const projection = projectCreditLimit(
        balances,
        limits[party.id],
        input.currency,
        leg.amountMinor,
        policy,
      );
      if (projection.blocked) {
        return {
          ok: false,
          reason: 'تم منع العملية: الجزء الآجل يتجاوز سقف الائتمان المسموح للعميل (' + party.name + ').',
        };
      }
    }
  }

  if (cashLegs.length > 0 && !cashbookStore.isWritable()) {
    return {
      ok: false,
      reason: 'سجل الصندوق على هذا الجهاز غير مقروء — لم تُحفظ العملية لحماية بياناتك.',
    };
  }

  const prevCashRows = cashbookStore.get();
  const newCashRows: CashRow[] = [];
  const cashIds: string[] = [];
  const groupRef = 'SP-' + String(Date.now()).slice(-6);
  const baseNote = input.note.trim();

  for (const leg of cashLegs) {
    const id = newId();
    cashIds.push(id);
    const channelLabel =
      leg.channel === 'cash'
        ? 'نقداً'
        : leg.channel === 'transfer'
          ? 'تحويل بنكي'
          : leg.channel === 'wallet'
            ? 'محفظة'
            : leg.channel === 'cheque'
              ? 'شيك'
              : 'بطاقة';
    const legNote =
      baseNote === ''
        ? 'دفعة مقسّمة (' + channelLabel + ')'
        : baseNote + ' · دفعة مقسّمة (' + channelLabel + ')';

    newCashRows.push({
      id,
      kind: input.kind,
      category: input.category,
      currency: input.currency,
      amountMinor: leg.amountMinor,
      dateIso: input.dateIso,
      note: legNote,
      party: null,
      method: leg.channel as CashMethod,
      cancelled: false,
      cancelledAt: null,
    });
  }

  // Write cash legs first, then debt legs — rollback cash legs if any debt leg fails
  if (newCashRows.length > 0) {
    cashbookStore.set([...prevCashRows, ...newCashRows]);
  }

  let debtEntryId: string | null = null;
  let reference = groupRef;
  const committedDebtIds: string[] = [];
  const rollbackAll = async (): Promise<void> => {
    cashbookStore.set(prevCashRows);
    for (const id of committedDebtIds) {
      try {
        await reverseEntry(id, 'تراجع تلقائي عن دفعة مقسّمة غير مكتملة');
      } catch {
        // Best-effort rollback of already committed debt leg
      }
    }
  };
  try {
    for (const leg of creditLegs) {
      const side = input.kind === 'INCOME' ? 'RECEIVABLE' : 'PAYABLE';
      const exp = exponentOf(input.currency);
      const desc =
        baseNote === ''
          ? 'متبقي آجل من دفعة مقسّمة (' + groupRef + ')'
          : baseNote + ' · متبقي آجل (' + groupRef + ')';
      const res = await addEntry({
        partyId: leg.partyId!,
        type: 'DEBT',
        side,
        currency: input.currency,
        amountText: amountTextPlain(leg.amountMinor, exp),
        entryDate: input.dateIso,
        dueDate: '',
        description: desc,
      });
      if (!res.ok) {
        await rollbackAll();
        return {
          ok: false,
          reason: 'تعذّر حفظ الجزء الآجل، وتم التراجع عن العملية بالكامل لضمان دقة الحساب.',
        };
      }
      committedDebtIds.push(res.value.id);
      debtEntryId = res.value.id;
      reference = res.value.reference;
    }
  } catch {
    await rollbackAll();
    return { ok: false, reason: 'حدث خطأ أثناء حفظ الدفعة المقسّمة وتم التراجع تلقائياً.' };
  }

  rememberCurrency(input.currency);
  recordAuditEvent({
    area: 'cashbook',
    action: 'CREATE',
    entityId: cashIds[0] ?? debtEntryId ?? groupRef,
    summary:
      'دفعة مقسّمة (' +
      (input.kind === 'INCOME' ? 'دخل' : 'مصروف') +
      '): ' +
      formatIn(input.currency, input.totalMinor) +
      ' ' +
      input.currency +
      ' (' +
      String(activeLegs.length) +
      ' أجزاء)',
    after: JSON.stringify({
      totalMinor: input.totalMinor,
      currency: input.currency,
      legs: activeLegs.map((l) => ({ channel: l.channel, amountMinor: l.amountMinor })),
    }),
  });

  return { ok: true, cashIds, debtEntryId, reference };
}
