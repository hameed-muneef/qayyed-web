import { beforeEach, describe, expect, it } from 'vitest';
import { generateVoucherPdf } from '../../components/report/voucherPdf';
import { minor } from '../../domain/money';
import type { CashItem, FxRate } from '../../domain/types';
import {
  addCustomCategory,
  customCategoriesStore,
  mergedCategoriesFor,
  removeCustomCategory,
} from '../cashbook/categories';
import { buildCsvImportCandidates, guessCsvMapping, parseCsvText } from '../cashbook/csvImport';
import {
  cancelCurrencyExchange,
  currencyExchangesStore,
  exchangeAdjustmentFor,
  recordCurrencyExchange,
} from '../cashbook/exchange';
import { liquidityFor, type RecurringTemplate } from '../cashbook/extras';
import {
  createInstallmentSchedule,
  installmentsStore,
  markInstallmentPaid,
  upcomingInstallments,
} from '../debts/installments';
import {
  computeCashflowForecast,
  computeConsolidatedNetWorth,
  computeFrequentOps,
  computeSmartNotifications,
} from './insightsEngines';

describe('New Qayyed Financial Engines', () => {
  beforeEach(() => {
    currencyExchangesStore.set([]);
    customCategoriesStore.set([]);
    installmentsStore.set([]);
  });

  it('records and cancels currency exchanges with exact Minor liquidity adjustments', () => {
    const refused = recordCurrencyExchange({
      dateIso: '2026-04-10',
      fromCurrency: 'USD',
      fromAmountText: '100',
      fromChannel: 'drawer',
      toCurrency: 'USD',
      toAmountText: '100',
      toChannel: 'drawer',
    });
    expect(refused.ok).toBe(false);

    const ok = recordCurrencyExchange({
      dateIso: '2026-04-10',
      fromCurrency: 'USD',
      fromAmountText: '100',
      fromChannel: 'drawer',
      toCurrency: 'YER',
      toAmountText: '53000',
      toChannel: 'bank',
      rateNote: '1 USD = 530 YER',
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;

    const list = currencyExchangesStore.get();
    expect(exchangeAdjustmentFor(list, 'USD')).toEqual({
      drawerDelta: -10000,
      bankDelta: 0,
      netDelta: -10000,
    });
    expect(exchangeAdjustmentFor(list, 'YER')).toEqual({
      drawerDelta: 0,
      bankDelta: 5_300_000,
      netDelta: 5_300_000,
    });

    const liq = liquidityFor([], 'YER', [], list);
    expect(liq.nonCashMinor).toBe(5_300_000);
    expect(liq.drawerMinor).toBe(0);

    cancelCurrencyExchange(ok.value.id);
    expect(exchangeAdjustmentFor(currencyExchangesStore.get(), 'YER').netDelta).toBe(0);
  });

  it('parses Arabic CSV with BOM, maps headers automatically, and validates rows', () => {
    const csv = '\uFEFFالتاريخ,النوع,المبلغ,التصنيف,العملة,ملاحظة\n2026-04-10,دخل,15000,مبيعات يومية,YER,"نقدي, صباحي"\n2026-04-11,مصروف,0,إيجار,YER,قيمة صفر';
    const parsed = parseCsvText(csv);
    expect(parsed.headers).toHaveLength(6);
    expect(parsed.rows).toHaveLength(2);

    const mapping = guessCsvMapping(parsed.headers);
    expect(mapping.dateCol).toBe(0);
    expect(mapping.kindCol).toBe(1);
    expect(mapping.amountCol).toBe(2);
    expect(mapping.categoryCol).toBe(3);

    const candidates = buildCsvImportCandidates({
      rows: parsed.rows,
      mapping,
      defaultCurrency: 'YER',
      defaultDateIso: '2026-04-15',
    });
    expect(candidates[0]?.valid).toBe(true);
    expect(candidates[0]?.kind).toBe('INCOME');
    expect(candidates[0]?.amountMinor).toBe(1_500_000);
    expect(candidates[0]?.note).toBe('نقدي, صباحي');
    expect(candidates[1]?.valid).toBe(false);
  });

  it('manages custom categories and merges them ahead of mode presets', () => {
    const added = addCustomCategory({ name: 'وقود', kind: 'EXPENSE', color: '#6D28D9' });
    expect(added.ok).toBe(true);
    const dup = addCustomCategory({ name: 'وقود', kind: 'EXPENSE', color: '#10B981' });
    expect(dup.ok).toBe(false);

    const merged = mergedCategoriesFor('business', 'EXPENSE', customCategoriesStore.get());
    expect(merged[0]).toBe('وقود');
    expect(merged).toContain('بضاعة');

    if (added.ok) removeCustomCategory(added.value.id);
    expect(customCategoriesStore.get()).toHaveLength(0);
  });

  it('schedules debt installments with exact Minor remainder distribution and upcoming detection', () => {
    const res = createInstallmentSchedule({
      partyId: 'p1',
      side: 'RECEIVABLE',
      currency: 'YER',
      totalAmountText: '100',
      firstDueDateIso: '2026-04-10',
      count: 3,
      cadence: 'monthly',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.items.map((i) => i.amountMinor)).toEqual([3333, 3333, 3334]);
    expect(res.items.map((i) => i.dueDateIso)).toEqual(['2026-04-10', '2026-05-10', '2026-06-10']);

    const due = upcomingInstallments(installmentsStore.get(), '2026-04-10', 7);
    expect(due).toHaveLength(1);
    expect(due[0]?.status).toBe('today');

    markInstallmentPaid(res.items[0]!.id, '2026-04-10');
    expect(upcomingInstallments(installmentsStore.get(), '2026-04-10', 7)).toHaveLength(0);
  });

  it('computes End-of-Month Cashflow Forecast, Consolidated Net Worth, Frequent Ops, and Smart Alerts', () => {
    const templates: RecurringTemplate[] = [
      {
        id: 't1',
        label: 'إيجار',
        kind: 'EXPENSE',
        category: 'إيجار المحل',
        currency: 'YER',
        amountMinor: minor(50000),
        method: 'cash',
        dayOfMonth: 15,
        frequency: 'monthly',
        lastPostedIso: null,
      },
    ];
    const forecast = computeCashflowForecast({
      currency: 'YER',
      today: '2026-04-10',
      currentBalanceMinor: minor(30000),
      templates,
      installments: [],
    });
    expect(forecast.projectedBalanceMinor).toBe(-20000);
    expect(forecast.warning).toBe('shortfall');

    const cashItems: CashItem[] = [
      {
        id: 'c1',
        source: 'MANUAL',
        kind: 'INCOME',
        category: 'مبيعات يومية',
        amountMinor: minor(10000),
        currency: 'YER',
        dateIso: '2026-04-10',
        transactionType: 'cash',
        partyName: null,
        reference: null,
        note: null,
        linkedEntryId: null,
        cancelled: false,
      },
      {
        id: 'c2',
        source: 'MANUAL',
        kind: 'INCOME',
        category: 'مبيعات يومية',
        amountMinor: minor(12000),
        currency: 'YER',
        dateIso: '2026-04-11',
        transactionType: 'cash',
        partyName: null,
        reference: null,
        note: null,
        linkedEntryId: null,
        cancelled: false,
      },
      {
        id: 'c3',
        source: 'MANUAL',
        kind: 'INCOME',
        category: 'مبيعات دولار',
        amountMinor: minor(10000), // $100.00
        currency: 'USD',
        dateIso: '2026-04-11',
        transactionType: 'cash',
        partyName: null,
        reference: null,
        note: null,
        linkedEntryId: null,
        cancelled: false,
      },
    ];

    const rates: FxRate[] = [
      { code: 'USD', scaledRate: 530_000_000, rateDate: '2026-04-11' },
    ];
    const netWorth = computeConsolidatedNetWorth({
      currencies: ['YER', 'USD', 'SAR'],
      baseCurrency: 'YER',
      rates,
      cashItems,
      exchanges: [],
      openDebts: [],
    });
    expect(netWorth.totalCashBaseMinor).toBe(22000 + 5_300_000);
    expect(netWorth.missingRateCurrencies).toEqual(['SAR']);

    const freq = computeFrequentOps(cashItems, 'YER', 4);
    expect(freq[0]?.category).toBe('مبيعات يومية');
    expect(freq[0]?.count).toBe(2);
    expect(freq[0]?.amountMinor).toBe(12000);

    const alerts = computeSmartNotifications({
      mode: 'business',
      today: '2026-04-11',
      viewCurrency: 'YER',
      cashItems,
      closings: [],
      budgets: [],
      nearPercent: 80,
      templates,
      parties: [],
      entries: [],
      openDebts: [],
      creditLimits: {},
      installments: [],
    });
    expect(alerts.some((a) => a.category === 'closing')).toBe(true);
  });

  it('generates a valid offline A5 Voucher PDF starting with %PDF-', async () => {
    const result = await generateVoucherPdf({
      receiptType: 'receipt',
      businessName: 'محل الأمانة',
      partyName: 'أحمد صالح',
      reference: 'QYD-VCH-001',
      dateIso: '2026-04-11',
      paidMinor: minor(25000),
      remainingMinor: minor(5000),
      currency: 'YER',
      methodLabel: 'نقداً',
      note: 'دفعة من الحساب',
    });
    const header = new TextDecoder().decode(result.bytes.slice(0, 5));
    expect(header).toBe('%PDF-');
    expect(result.fileName).toContain('QYD-VCH-001');
  });
});
