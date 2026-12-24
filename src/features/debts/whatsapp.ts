/**
 * WhatsApp communication helpers (polite reminders + payment receipts) and Business credit limits.
 *
 * All money comparisons stay in integer Minor units; balances are listed per currency and never combined.
 */

import { formatIn, type Minor } from '../../domain/money';
import type { Mode } from '../../domain/types';
import { defineStore } from '../../lib/storage';
import { currencyLabel, formatDay } from './format';

export interface CreditLimit {
  readonly currency: string;
  readonly limitMinor: Minor;
}

export type CreditLimitMap = Readonly<Record<string, CreditLimit>>;

function isCreditLimit(value: unknown): value is CreditLimit {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.currency === 'string' &&
    row.currency.length > 0 &&
    typeof row.limitMinor === 'number' &&
    Number.isInteger(row.limitMinor) &&
    row.limitMinor > 0
  );
}

export const creditLimitsStore = defineStore<CreditLimitMap>('qy.debts.limits', {
  version: 1,
  initial: () => ({}),
  validate: (value): value is CreditLimitMap => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    return Object.values(value as Record<string, unknown>).every(isCreditLimit);
  },
});

export function setCreditLimit(partyId: string, limit: CreditLimit | null): void {
  creditLimitsStore.update((current) => {
    const next: Record<string, CreditLimit> = { ...current };
    if (limit === null) {
      delete next[partyId];
    } else {
      next[partyId] = limit;
    }
    return next;
  });
}

export type CreditLimitState = 'none' | 'ok' | 'near' | 'exceeded';
export type CreditLimitPolicy = 'warn' | 'block';

export const creditLimitPolicyStore = defineStore<CreditLimitPolicy>('qy.debts.limitpolicy', {
  version: 1,
  initial: () => 'warn',
  validate: (value): value is CreditLimitPolicy => value === 'warn' || value === 'block',
});

export function setCreditLimitPolicy(policy: CreditLimitPolicy): void {
  creditLimitPolicyStore.set(policy);
}

/** Evaluates a customer's receivable balance in the limit's currency using integer Minor math. */
export function creditLimitState(
  balances: readonly {
    readonly side: 'RECEIVABLE' | 'PAYABLE';
    readonly currency: string;
    readonly balance: Minor;
  }[],
  limit: CreditLimit | undefined,
): CreditLimitState {
  if (limit === undefined || limit.limitMinor <= 0) return 'none';
  const row = balances.find((b) => b.side === 'RECEIVABLE' && b.currency === limit.currency);
  const used = row?.balance ?? (0 as Minor);
  if (used > limit.limitMinor) return 'exceeded';
  if (used * 5 >= limit.limitMinor * 4) return 'near';
  return 'ok';
}

export interface CreditLimitProjection {
  readonly state: CreditLimitState;
  readonly currentUsed: Minor;
  readonly projectedUsed: Minor;
  readonly limitMinor: Minor;
  readonly percent: number;
  readonly policy: CreditLimitPolicy;
  readonly blocked: boolean;
}

/**
 * Evaluates a customer's projected receivable balance AFTER adding a new debt amount in integer Minor units.
 * - 80%–99%: 'near' (amber dot)
 * - >= 100%: 'exceeded' (red dot; blocks save when policy === 'block')
 */
export function projectCreditLimit(
  balances: readonly {
    readonly side: 'RECEIVABLE' | 'PAYABLE';
    readonly currency: string;
    readonly balance: Minor;
  }[],
  limit: CreditLimit | undefined,
  currency: string,
  additionalMinor: Minor,
  policy: CreditLimitPolicy = creditLimitPolicyStore.get(),
): CreditLimitProjection {
  if (limit === undefined || limit.limitMinor <= 0 || limit.currency !== currency || additionalMinor <= 0) {
    return {
      state: 'none',
      currentUsed: 0 as Minor,
      projectedUsed: 0 as Minor,
      limitMinor: 0 as Minor,
      percent: 0,
      policy,
      blocked: false,
    };
  }
  const row = balances.find((b) => b.side === 'RECEIVABLE' && b.currency === limit.currency);
  const currentUsed = Math.max(0, row?.balance ?? 0) as Minor;
  const projectedUsed = (currentUsed + additionalMinor) as Minor;
  const percent = Math.round((projectedUsed * 100) / limit.limitMinor);
  let state: CreditLimitState = 'ok';
  if (projectedUsed >= limit.limitMinor) {
    state = 'exceeded';
  } else if (projectedUsed * 5 >= limit.limitMinor * 4) {
    state = 'near';
  }
  return {
    state,
    currentUsed,
    projectedUsed,
    limitMinor: limit.limitMinor,
    percent,
    policy,
    blocked: state === 'exceeded' && policy === 'block',
  };
}

export interface ReminderInput {
  readonly mode: Mode;
  readonly partyName: string;
  readonly businessName: string;
  readonly receivables: readonly { readonly currency: string; readonly amountMinor: Minor }[];
  readonly overdueCount?: number;
}

/** Builds a polite, natural Arabic reminder message tailored to Business or Personal mode. */
export function buildReminderMessage(input: ReminderInput): string {
  const lines = input.receivables.map(
    (row) => '• ' + formatIn(row.currency, row.amountMinor) + ' ' + currencyLabel(row.currency),
  );
  const amountBlock = lines.join('\n');

  if (input.mode === 'personal') {
    const greeting = 'السلام عليكم ' + input.partyName + '،';
    const body =
      input.overdueCount !== undefined && input.overdueCount > 0
        ? 'حبيت أذكّرك بلطف بالمبلغ المتأخر بيننا:'
        : 'حبيت أذكّرك بلطف بالرصيد القائم بيننا:';
    return [greeting, body, amountBlock, 'شاكر لك تعاونك وتقديرك.'].join('\n');
  }

  const fromShop = input.businessName.trim() !== '' ? ' من ' + input.businessName.trim() : '';
  const greeting = 'السلام عليكم أستاذ/ة ' + input.partyName + '، تحية طيبة' + fromShop + '.';
  const body =
    input.overdueCount !== undefined && input.overdueCount > 0
      ? 'نودّ تذكيركم بلطف بوجود مبلغ مستحق السداد:'
      : 'نودّ إفادتكم بلطف بالرصيد المستحق حاليًا:';
  return [greeting, body, amountBlock, 'شاكرين لكم حسن تعاملكم.'].join('\n');
}

export interface ReceiptMessageInput {
  readonly mode: Mode;
  readonly businessName: string;
  readonly partyName: string;
  readonly reference: string;
  readonly dateIso: string;
  readonly amountMinor: Minor;
  readonly currency: string;
  readonly side: 'RECEIVABLE' | 'PAYABLE';
  readonly note: string | null;
}

/** Builds a clean shareable Arabic Payment Receipt («إيصال سداد») for WhatsApp. */
export function buildPaymentReceiptText(input: ReceiptMessageInput): string {
  const header =
    input.mode === 'business' && input.businessName.trim() !== ''
      ? 'إيصال سداد — ' + input.businessName.trim()
      : 'إيصال سداد';
  const direction = input.side === 'RECEIVABLE' ? 'استلام دفعة من' : 'دفع مبلغ إلى';
  const parts = [
    header,
    'المرجع: ' + input.reference,
    'التاريخ: ' + formatDay(input.dateIso),
    direction + ': ' + input.partyName,
    'المبلغ: ' + formatIn(input.currency, input.amountMinor) + ' ' + currencyLabel(input.currency),
  ];
  if (input.note !== null && input.note.trim() !== '') {
    parts.push('البيان: ' + input.note.trim());
  }
  parts.push('تم التوثيق عبر تطبيق قيّد.');
  return parts.join('\n');
}
