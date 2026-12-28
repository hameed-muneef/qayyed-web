/**
 * A collected debt is not income — the requirement, as a probe.
 *
 * Place at src/__collection-income.test.ts and run:
 *   node node_modules/vitest/vitest.mjs run src/__collection-income.test.ts
 *
 * At 9a52166 this fails on five surfaces and passes on one:
 *   unified report 14,000 (want 2,000) · executive 14,000 · closure 14,000 · cashbook in 14,000 · ask 14,000
 *   budget 2,000 (the only surface already right — which is exactly the disagreement)
 *
 * A fix is green when every test below passes, including the two edge cases:
 *   - a collection that is the only income row must leave income at 0 AND still be visible somewhere in the document
 *     (the money did move; dropping it silently would be the opposite error);
 *   - a typed sale must still count as income, so the fix cannot simply zero the line.
 *
 * The cashbook's own «دخل» figure is included on purpose: the user's rule is that a merchant never reads the word
 * income over a collected debt, anywhere.
 */
import { describe, expect, it } from 'vitest';
import { minor } from './domain/money';
import type { CashItem } from './domain/types';
import { buildUnifiedReportDocument, resolveExportPeriod } from './components/report/unifiedReportData';
import { buildExecutiveReportDocument } from './components/report/executiveReportData';
import { buildClosureIntelligenceDocument } from './components/report/closureIntelligenceData';
import { totalsFor } from './features/cashbook/selectors';
import { incomeTotals } from './features/cashbook/public';
import { askLocally } from './lib/ask';
import { createMemoryBackend, setStorageBackend } from './lib/storage';

const COLLECTION = 1_200_000; // 12,000.00 EGP
const SALE = 200_000; // 2,000.00 EGP
const EXPENSE = 50_000; // 500.00 EGP

function collectionRow(): CashItem {
  return {
    id: 'p1',
    kind: 'INCOME',
    source: 'AUTO_CUSTOMER',
    category: 'غير مصنّف من الديون',
    currency: 'EGP',
    amountMinor: minor(COLLECTION),
    dateIso: '2026-12-27',
    note: null,
    partyName: 'محمد',
    linkedEntryId: 'e1',
    cancelled: false,
    reference: 'P-000003',
    transactionType: null,
  };
}
function saleRow(): CashItem {
  return {
    id: 'c1',
    kind: 'INCOME',
    source: 'MANUAL',
    category: 'مبيعات',
    currency: 'EGP',
    amountMinor: minor(SALE),
    dateIso: '2026-12-27',
    note: null,
    partyName: null,
    linkedEntryId: null,
    cancelled: false,
    reference: null,
    transactionType: 'cash',
  };
}
function expenseRow(): CashItem {
  return {
    id: 'c2',
    kind: 'EXPENSE',
    source: 'MANUAL',
    category: 'بضاعة',
    currency: 'EGP',
    amountMinor: minor(EXPENSE),
    dateIso: '2026-12-27',
    note: null,
    partyName: null,
    linkedEntryId: null,
    cancelled: false,
    reference: null,
    transactionType: 'cash',
  };
}

/** "14,000" / "+13,500" / "دخل هذا الشهر 14,000 جنيه مصري" -> 14000 */
function figure(text: string | undefined): number {
  const digits = (text ?? '').replace(/[^\d.]/g, '');
  return digits === '' ? Number.NaN : Number(digits);
}

function unified(items: readonly CashItem[]) {
  return buildUnifiedReportDocument({
    kind: 'comprehensive',
    currencies: ['EGP'],
    period: resolveExportPeriod('month', '2026-12-27', '', ''),
    today: '2026-12-27',
    mode: 'business',
    shopName: 'محل',
    ownerName: 'حميد',
    activity: '',
    phone: '',
    registry: '',
    partyId: '',
    nearPercent: 80,
    options: { showSignature: false, showStamp: false, showQr: false },
    parties: [],
    entries: [],
    openDebts: [],
    cashItems: items,
    transfers: [],
    budgets: [],
    closings: [],
  });
}
function executive(items: readonly CashItem[]) {
  return buildExecutiveReportDocument({
    currencies: ['EGP'],
    comparisonPeriod: 'mom',
    scope: 'general',
    today: '2026-12-27',
    mode: 'business',
    shopName: 'محل',
    ownerName: 'حميد',
    nearPercent: 80,
    showQr: false,
    cashItems: items,
    budgets: [],
  });
}
function closure(items: readonly CashItem[]) {
  return buildClosureIntelligenceDocument({
    currencies: ['EGP'],
    cadence: 'daily',
    today: '2026-12-27',
    shopName: 'محل',
    ownerName: 'حميد',
    showSignature: false,
    showStamp: false,
    showQr: false,
    cashItems: items,
    transfers: [],
    closings: [],
  });
}
function askIncome(items: readonly CashItem[]): string {
  const answer = askLocally('كم دخل هذا الشهر؟', {
    today: '2026-12-27',
    cashRows: items.map((i) => ({
      kind: i.kind,
      category: i.category,
      currency: i.currency,
      amountMinor: i.amountMinor,
      dateIso: i.dateIso,
      note: i.note,
      party: i.partyName,
      cancelled: i.cancelled,
    })),
    entries: [],
    parties: [],
    displayCurrency: 'EGP',
    openDebts: [],
    creditLimits: [],
    closing: null,
    budget: null,
  } as never);
  return answer.headline;
}
function budgetIncome(typed: readonly CashItem[]): number {
  const backend = createMemoryBackend();
  backend.setItem(
    'qy.cashbook.entries',
    JSON.stringify({
      v: 2,
      data: typed.map((i) => ({
        id: i.id,
        kind: i.kind,
        category: i.category,
        currency: i.currency,
        amountMinor: i.amountMinor,
        dateIso: i.dateIso,
        note: i.note,
        party: i.partyName,
        method: i.transactionType ?? 'cash',
        cancelled: i.cancelled,
        cancelledAt: null,
      })),
    }),
  );
  setStorageBackend(backend);
  const lines = incomeTotals({ start: '2026-12-01', end: '2026-12-31' }) ?? [];
  return lines.reduce((sum, line) => sum + line.totalMinor, 0);
}

describe('a collection beside a sale: income is the sale only', () => {
  const items = [saleRow(), expenseRow(), collectionRow()];

  it('unified report', () => {
    const kpi = unified(items).sections[0]!.kpis.find((k) => k.label.includes('الدخل'));
    console.log('unified income:', kpi?.amountText);
    expect(figure(kpi?.amountText)).toBe(2_000);
  });

  it('executive report', () => {
    const kpi = executive(items).sections[0]!.kpis.find((k) => k.label.includes('الدخل'));
    console.log('executive income:', kpi?.amountText);
    expect(figure(kpi?.amountText)).toBe(2_000);
  });

  it('closure report', () => {
    const kpi = closure(items).sections[0]!.kpis.find(
      (k) => k.label.includes('دخل') || k.label.includes('مبيعات'),
    );
    console.log('closure income:', kpi?.amountText);
    expect(figure(kpi?.amountText)).toBe(2_000);
  });

  it('cashbook «الدخل» figure', () => {
    const totals = totalsFor(items, 'EGP');
    console.log('cashbook in:', totals.inMinor);
    expect(totals.inMinor).toBe(SALE);
  });

  it('the ask answer', () => {
    const headline = askIncome(items);
    console.log('ask income:', headline);
    expect(figure(headline)).toBe(2_000);
  });

  it('the budget agrees with every report', () => {
    const total = budgetIncome([saleRow()]);
    console.log('budget income:', total);
    expect(total).toBe(SALE);
  });
});

describe('edge: the collection is the only money in', () => {
  const items = [collectionRow()];

  it('income is zero on every surface', () => {
    const unifiedKpi = unified(items).sections[0]!.kpis.find((k) => k.label.includes('الدخل'));
    const executiveKpi = executive(items).sections[0]!.kpis.find((k) => k.label.includes('الدخل'));
    const closureKpi = closure(items).sections[0]!.kpis.find(
      (k) => k.label.includes('دخل') || k.label.includes('مبيعات'),
    );
    console.log(
      'income-only-collection:',
      unifiedKpi?.amountText,
      executiveKpi?.amountText,
      closureKpi?.amountText,
      askIncome(items),
    );
    expect(figure(unifiedKpi?.amountText)).toBe(0);
    expect(figure(executiveKpi?.amountText)).toBe(0);
    expect(figure(closureKpi?.amountText)).toBe(0);
    expect(figure(askIncome(items))).toBe(0);
  });

  it('the collection is still visible in the report, not silently dropped', () => {
    const text = JSON.stringify(unified(items));
    console.log('collection visible in the document:', text.includes('12,000'));
    expect(text.includes('12,000')).toBe(true);
  });
});

describe('edge: a typed sale still counts as income', () => {
  it('does not zero the income line', () => {
    const items = [saleRow()];
    const kpi = unified(items).sections[0]!.kpis.find((k) => k.label.includes('الدخل'));
    console.log('typed sale only:', kpi?.amountText);
    expect(figure(kpi?.amountText)).toBe(2_000);
  });
});
