/**
 * Smart Financial Planning & Daily Productivity Engines (100% Offline, Exact Minor Arithmetic):
 *  1. End-of-Month Cashflow Forecast ("توقّع الرصيد لنهاية الشهر")
 *  2. Consolidated Net Worth in Base Display Currency ("صافي المركز المالي الموحّد")
 *  3. Frequent Operations Shortcuts ("اختصارات سريعة لأكثر العمليات تكراراً")
 *  4. Unified Smart Alerts Center ("مركز التنبيهات الذكي")
 */

import { addAmounts, minor, subtractAmounts, type Minor, formatDisplayIn } from '../../domain/money';
import type { Budget, CashItem, CashKind, FxRate, LedgerEntry, Mode, Party } from '../../domain/types';
import { daysBetween } from '../../lib/dates';
import {
  DEFAULT_REMINDER_CONFIG,
  dueCustomReminders,
  type CustomReminder,
  type ReminderConfig,
} from '../../lib/reminders';
import { staleness, type BackupState } from '../backup/state';
import { isStale, latestClosing, type DailyClosing } from '../cashbook/closing';
import { exchangeAdjustmentFor, type CurrencyExchange } from '../cashbook/exchange';
import { dueRecurringTemplates, type RecurringTemplate } from '../cashbook/extras';
import { totalsFor } from '../cashbook/selectors';
import type { CashMethod } from '../cashbook/store';
import { upcomingInstallments, type DebtInstallment } from '../debts/installments';
import type { OpenDebt } from '../debts/selectors';
import { partyBalances } from '../debts/selectors';
import { creditLimitState, type CreditLimit } from '../debts/whatsapp';
import { convertToBase } from '../settings/fx';
import { rateIsCurrent } from '../settings/rules';
import { budgetSummaryForCurrency } from './dashboardHelpers';

/* --------------------------------------------------------------------------------------------
 * 1. End-of-Month Cashflow Forecast
 * -------------------------------------------------------------------------------------------- */

export interface CashflowForecast {
  readonly currency: string;
  readonly currentBalanceMinor: Minor;
  readonly upcomingRecurringIncomeMinor: Minor;
  readonly upcomingRecurringExpenseMinor: Minor;
  readonly upcomingReceivablesMinor: Minor;
  readonly upcomingPayablesMinor: Minor;
  readonly projectedBalanceMinor: Minor;
  readonly projectedDeltaMinor: Minor;
  readonly itemCount: number;
  readonly warning: 'shortfall' | 'tight' | 'healthy';
}

export function computeCashflowForecast(input: {
  readonly currency: string;
  readonly today: string;
  readonly currentBalanceMinor: Minor;
  readonly templates: readonly RecurringTemplate[];
  readonly installments: readonly DebtInstallment[];
}): CashflowForecast {
  const ym = input.today.slice(0, 7);
  const year = Number(input.today.slice(0, 4));
  const month = Number(input.today.slice(5, 7));
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthEndIso = `${ym}-${String(lastDayOfMonth).padStart(2, '0')}`;
  const remainingDays = Math.max(0, daysBetween(input.today, monthEndIso));

  let recIn = minor(0);
  let recOut = minor(0);
  let itemCount = 0;

  for (const tpl of input.templates) {
    if (tpl.currency !== input.currency) continue;
    const freq = tpl.frequency ?? 'monthly';
    const last = tpl.lastPostedIso ?? null;

    if (freq === 'monthly') {
      if (last !== null && last.startsWith(ym)) continue;
      if (tpl.kind === 'INCOME') recIn = addAmounts(recIn, tpl.amountMinor);
      else recOut = addAmounts(recOut, tpl.amountMinor);
      itemCount += 1;
    } else {
      // Weekly occurrences left until month end (minimum 1 if currently due)
      const occurrences = Math.max(1, Math.floor(remainingDays / 7));
      for (let i = 0; i < occurrences; i += 1) {
        if (tpl.kind === 'INCOME') recIn = addAmounts(recIn, tpl.amountMinor);
        else recOut = addAmounts(recOut, tpl.amountMinor);
        itemCount += 1;
      }
    }
  }

  let instIn = minor(0);
  let instOut = minor(0);
  for (const inst of input.installments) {
    if (inst.paidAtIso !== null || inst.currency !== input.currency) continue;
    if (inst.dueDateIso <= monthEndIso) {
      if (inst.side === 'RECEIVABLE') instIn = addAmounts(instIn, inst.amountMinor);
      else instOut = addAmounts(instOut, inst.amountMinor);
      itemCount += 1;
    }
  }

  const totalIn = addAmounts(recIn, instIn);
  const totalOut = addAmounts(recOut, instOut);
  const delta = subtractAmounts(totalIn, totalOut);
  const projected = addAmounts(input.currentBalanceMinor, delta);

  const warning: CashflowForecast['warning'] =
    projected < 0
      ? 'shortfall'
      : input.currentBalanceMinor > 0 && projected < Math.floor(input.currentBalanceMinor * 0.2)
        ? 'tight'
        : 'healthy';

  return {
    currency: input.currency,
    currentBalanceMinor: input.currentBalanceMinor,
    upcomingRecurringIncomeMinor: recIn,
    upcomingRecurringExpenseMinor: recOut,
    upcomingReceivablesMinor: instIn,
    upcomingPayablesMinor: instOut,
    projectedBalanceMinor: projected,
    projectedDeltaMinor: delta,
    itemCount,
    warning,
  };
}

/* --------------------------------------------------------------------------------------------
 * 2. Consolidated Net Worth in Base Display Currency
 * -------------------------------------------------------------------------------------------- */

export interface CurrencyNetBreakdown {
  readonly currency: string;
  readonly cashMinor: Minor;
  readonly receivableMinor: Minor;
  readonly payableMinor: Minor;
  readonly netMinor: Minor;
  readonly convertedToBaseMinor: Minor | null;
}

export interface ConsolidatedNetWorth {
  readonly baseCurrency: string;
  readonly totalCashBaseMinor: Minor;
  readonly totalReceivableBaseMinor: Minor;
  readonly totalPayableBaseMinor: Minor;
  readonly totalNetBaseMinor: Minor;
  readonly breakdown: readonly CurrencyNetBreakdown[];
  readonly missingRateCurrencies: readonly string[];
}

export function computeConsolidatedNetWorth(input: {
  readonly currencies: readonly string[];
  readonly baseCurrency: string;
  readonly rates: readonly FxRate[];
  readonly cashItems: readonly CashItem[];
  readonly exchanges: readonly CurrencyExchange[];
  readonly openDebts: readonly OpenDebt[];
}): ConsolidatedNetWorth {
  let totalCash = minor(0);
  let totalRec = minor(0);
  let totalPay = minor(0);
  const breakdown: CurrencyNetBreakdown[] = [];
  const missingRateCurrencies: string[] = [];

  for (const cur of input.currencies) {
    const t = totalsFor(input.cashItems, cur);
    const exAdj = exchangeAdjustmentFor(input.exchanges, cur);
    const cashMinor = addAmounts(t.netMinor, exAdj.netDelta);

    let rec = minor(0);
    let pay = minor(0);
    for (const row of input.openDebts) {
      if (row.entry.currency !== cur) continue;
      if (row.entry.side === 'RECEIVABLE') rec = addAmounts(rec, row.remaining);
      else pay = addAmounts(pay, row.remaining);
    }

    const netMinor = subtractAmounts(addAmounts(cashMinor, rec), pay);
    const cCash = convertToBase(cashMinor, cur, input.baseCurrency, input.rates);
    const cRec = convertToBase(rec, cur, input.baseCurrency, input.rates);
    const cPay = convertToBase(pay, cur, input.baseCurrency, input.rates);

    if (cCash.ok && cRec.ok && cPay.ok) {
      totalCash = addAmounts(totalCash, cCash.value);
      totalRec = addAmounts(totalRec, cRec.value);
      totalPay = addAmounts(totalPay, cPay.value);
      const cNet = subtractAmounts(addAmounts(cCash.value, cRec.value), cPay.value);
      breakdown.push({
        currency: cur,
        cashMinor,
        receivableMinor: rec,
        payableMinor: pay,
        netMinor,
        convertedToBaseMinor: cNet,
      });
    } else {
      missingRateCurrencies.push(cur);
      breakdown.push({
        currency: cur,
        cashMinor,
        receivableMinor: rec,
        payableMinor: pay,
        netMinor,
        convertedToBaseMinor: null,
      });
    }
  }

  return {
    baseCurrency: input.baseCurrency,
    totalCashBaseMinor: totalCash,
    totalReceivableBaseMinor: totalRec,
    totalPayableBaseMinor: totalPay,
    totalNetBaseMinor: subtractAmounts(addAmounts(totalCash, totalRec), totalPay),
    breakdown,
    missingRateCurrencies,
  };
}

/* --------------------------------------------------------------------------------------------
 * 3. Top Frequent Operations Shortcuts (1-tap Dashboard recording)
 * -------------------------------------------------------------------------------------------- */

export interface FrequentOpShortcut {
  readonly key: string;
  readonly kind: CashKind;
  readonly category: string;
  readonly currency: string;
  readonly method: CashMethod;
  readonly amountMinor: Minor;
  readonly count: number;
}

export function computeFrequentOps(
  items: readonly CashItem[],
  currency: string,
  limit = 4,
): readonly FrequentOpShortcut[] {
  const buckets = new Map<
    string,
    {
      kind: CashKind;
      category: string;
      currency: string;
      method: CashMethod;
      latestMinor: Minor;
      latestDate: string;
      count: number;
    }
  >();

  for (const item of items) {
    if (item.cancelled || item.source !== 'MANUAL' || item.currency !== currency) continue;
    const cat = item.category.trim();
    if (cat === '') continue;
    const method = (item.transactionType ?? 'cash') as CashMethod;
    const key = `${item.kind}|${cat}`;
    const prev = buckets.get(key);
    if (prev === undefined) {
      buckets.set(key, {
        kind: item.kind,
        category: cat,
        currency: item.currency,
        method,
        latestMinor: item.amountMinor,
        latestDate: item.dateIso,
        count: 1,
      });
    } else {
      prev.count += 1;
      if (item.dateIso >= prev.latestDate) {
        prev.latestMinor = item.amountMinor;
        prev.latestDate = item.dateIso;
        prev.method = method;
      }
    }
  }

  return Array.from(buckets.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, limit)
    .map(([key, v]) => ({
      key,
      kind: v.kind,
      category: v.category,
      currency: v.currency,
      method: v.method,
      amountMinor: v.latestMinor,
      count: v.count,
    }));
}

/* --------------------------------------------------------------------------------------------
 * 4. Unified Smart Alerts Center (All Practical Business & Personal Scenarios)
 * -------------------------------------------------------------------------------------------- */

export interface SmartAlertItem {
  readonly id: string;
  readonly category:
    | 'budget'
    | 'recurring'
    | 'credit_limit'
    | 'installment'
    | 'closing'
    | 'overdue'
    | 'upcoming_debt'
    | 'custom'
    | 'backup'
    | 'fx_rate';
  readonly tone: 'danger' | 'warn' | 'info';
  readonly title: string;
  readonly subtitle: string;
  readonly route: '/budgets' | '/cashbook' | '/debts' | '/settings' | '/settings/backup';
  readonly actionLabel: string;
  readonly recurringTemplate?: RecurringTemplate;
  readonly installmentId?: string;
  readonly customReminderId?: string;
  readonly whatsapp?: {
    readonly partyId: string;
    readonly partyName: string;
    readonly phone: string | null;
    readonly currency: string;
    readonly amountMinor: Minor;
    readonly overdue: boolean;
  };
}

export function computeSmartNotifications(input: {
  readonly mode: Mode;
  readonly today: string;
  readonly viewCurrency: string;
  readonly currencies?: readonly string[];
  readonly baseCurrency?: string;
  readonly rates?: readonly FxRate[];
  readonly cashItems: readonly CashItem[];
  readonly closings: readonly DailyClosing[];
  readonly budgets: readonly Budget[];
  readonly nearPercent: number;
  readonly templates: readonly RecurringTemplate[];
  readonly parties: readonly Party[];
  readonly entries: readonly LedgerEntry[];
  readonly openDebts: readonly OpenDebt[];
  readonly creditLimits: Readonly<Record<string, CreditLimit>>;
  readonly installments: readonly DebtInstallment[];
  readonly customReminders?: readonly CustomReminder[];
  readonly reminderConfig?: ReminderConfig;
  readonly backupState?: BackupState;
  readonly nowMs?: number;
}): readonly SmartAlertItem[] {
  const alerts: SmartAlertItem[] = [];
  const cfg = input.reminderConfig ?? DEFAULT_REMINDER_CONFIG;
  const ch = cfg.channels;
  const leadDays = cfg.leadDays;

  const activeCurrencies = new Set<string>(
    input.currencies && input.currencies.length > 0 ? input.currencies : [input.viewCurrency],
  );
  activeCurrencies.add(input.viewCurrency);
  for (const item of input.cashItems) {
    if (!item.cancelled && item.dateIso === input.today) activeCurrencies.add(item.currency);
  }
  for (const b of input.budgets) {
    activeCurrencies.add(b.currency);
  }

  // 1. Custom Scheduled Financial Reminders (one-time, weekly, or monthly)
  if (input.customReminders && input.customReminders.length > 0) {
    const dueCustom = dueCustomReminders(input.customReminders, input.today, leadDays);
    for (const item of dueCustom.slice(0, 6)) {
      alerts.push({
        id: `custom-${item.reminder.id}`,
        category: 'custom',
        tone: item.status === 'overdue' ? 'danger' : item.status === 'today' ? 'warn' : 'info',
        title:
          item.status === 'overdue'
            ? `تذكير متأخر: ${item.reminder.title}`
            : item.status === 'today'
              ? `تذكير اليوم (${item.reminder.dueTime}): ${item.reminder.title}`
              : `تذكير خلال ${String(item.daysDiff)} أيام: ${item.reminder.title}`,
        subtitle:
          item.reminder.note !== null
            ? `${item.reminder.dueDateIso} · ${item.reminder.note}`
            : `موعد الاستحقاق ${item.reminder.dueDateIso}`,
        route: '/settings',
        actionLabel: 'تم التنفيذ',
        customReminderId: item.reminder.id,
      });
    }
  }

  // 2. Daily Closing / Review Reminder (Multi-currency in Business Mode)
  if (ch.dailyClosing && input.mode === 'business') {
    for (const cur of activeCurrencies) {
      const hasTodayEntries = input.cashItems.some(
        (i) => !i.cancelled && i.currency === cur && i.dateIso === input.today,
      );
      if (!hasTodayEntries) continue;
      const todayClosing = latestClosing(input.closings, input.today, cur);
      if (todayClosing === undefined) {
        alerts.push({
          id: `closing-due-${cur}`,
          category: 'closing',
          tone: 'warn',
          title: `تذكير بإغلاق وجرد الصندوق (${cur})`,
          subtitle: `لديك حركات اليوم بعملة ${cur} ولم يُعتمد الجرد بعد.`,
          route: '/cashbook',
          actionLabel: 'فتح الجرد',
        });
      } else if (isStale(todayClosing, input.cashItems)) {
        alerts.push({
          id: `closing-stale-${cur}`,
          category: 'closing',
          tone: 'warn',
          title: `تغيّرت حركات اليوم (${cur}) بعد آخر إغلاق`,
          subtitle: 'يُفضّل مراجعة وتحديث جرد الصندوق للمطابقة.',
          route: '/cashbook',
          actionLabel: 'مراجعة الجرد',
        });
      }
    }
  }

  // 3. Budgets >= nearPercent (Checked across ALL active currencies)
  if (ch.budgets) {
    const seenBudgetIds = new Set<string>();
    for (const cur of activeCurrencies) {
      const bSum = budgetSummaryForCurrency(
        input.budgets,
        input.cashItems,
        cur,
        input.today,
        input.nearPercent,
      );
      if (
        bSum.hasBudget &&
        bSum.budget !== null &&
        !seenBudgetIds.has(bSum.budget.id) &&
        (bSum.status === 'over' || bSum.status === 'near')
      ) {
        seenBudgetIds.add(bSum.budget.id);
        alerts.push({
          id: `budget-${bSum.budget.id}`,
          category: 'budget',
          tone: bSum.status === 'over' ? 'danger' : 'warn',
          title:
            bSum.status === 'over'
              ? `تجاوزت ميزانية «${bSum.budget.name}» (${String(bSum.percent)}%)`
              : `اقتربت ميزانية «${bSum.budget.name}» من الحد (${String(bSum.percent)}%)`,
          subtitle: `عملة الميزانية: ${cur} · راجع بنود الصرف لضبط المصروفات.`,
          route: '/budgets',
          actionLabel: 'الميزانية',
        });
      }
    }
  }

  // 4. Customers Near or Over Credit Limit (Business Mode)
  if (ch.creditLimits && input.mode === 'business') {
    for (const party of input.parties) {
      if (party.archivedAt !== null) continue;
      const lim = input.creditLimits[party.id];
      if (lim === undefined) continue;
      const st = creditLimitState(partyBalances(input.entries, party.id), lim);
      if (st === 'exceeded' || st === 'near') {
        alerts.push({
          id: `credit-${party.id}`,
          category: 'credit_limit',
          tone: st === 'exceeded' ? 'danger' : 'warn',
          title:
            st === 'exceeded' ? `تجاوز سقف الائتمان: ${party.name}` : `اقتراب من سقف الائتمان: ${party.name}`,
          subtitle: 'يُستحسن المتابعة والتحصيل قبل منح آجل جديد.',
          route: '/debts',
          actionLabel: 'الديون',
        });
      }
    }
  }

  // 5. Upcoming & Overdue Debt Installments (Receivable & Payable)
  if (ch.debtsAndInstallments) {
    const dueInst = upcomingInstallments(input.installments, input.today, leadDays);
    for (const u of dueInst.slice(0, 6)) {
      const party = input.parties.find((p) => p.id === u.installment.partyId);
      const partyName = party?.name ?? (input.mode === 'business' ? 'عميل' : 'شخص');
      const sideWord = u.installment.side === 'RECEIVABLE' ? 'تحصيل لك' : 'سداد عليك';
      alerts.push({
        id: `inst-${u.installment.id}`,
        category: 'installment',
        tone: u.status === 'overdue' ? 'danger' : u.status === 'today' ? 'warn' : 'info',
        title:
          u.status === 'overdue'
            ? `قسط متأخر (${sideWord}): ${partyName}`
            : u.status === 'today'
              ? `قسط مستحق اليوم (${sideWord}): ${partyName}`
              : `قسط خلال ${String(u.daysDiff)} أيام (${sideWord}): ${partyName}`,
        subtitle: `المبلغ ${formatDisplayIn(u.installment.currency, u.installment.amountMinor)} ${u.installment.currency} · الاستحقاق ${u.installment.dueDateIso}`,
        route: '/debts',
        actionLabel: 'تم السداد',
        installmentId: u.installment.id,
        whatsapp:
          u.installment.side === 'RECEIVABLE'
            ? {
                partyId: u.installment.partyId,
                partyName,
                phone: party?.phone ?? null,
                currency: u.installment.currency,
                amountMinor: u.installment.amountMinor,
                overdue: u.status === 'overdue',
              }
            : undefined,
      });
    }
  }

  // 6. Due Recurring Templates (Rent, Salaries, Bills, Subscriptions)
  if (ch.recurring) {
    const dueRec = dueRecurringTemplates(input.templates, input.today);
    for (const tpl of dueRec) {
      alerts.push({
        id: `rec-${tpl.id}`,
        category: 'recurring',
        tone: 'warn',
        title: `التزام متكرر مستحق: ${tpl.label}`,
        subtitle: `${formatDisplayIn(tpl.currency, tpl.amountMinor)} ${tpl.currency} · ${tpl.frequency === 'weekly' ? 'أسبوعي' : 'شهري'}`,
        route: '/cashbook',
        actionLabel: 'سجّل الآن',
        recurringTemplate: tpl,
      });
    }
  }

  // 7. Overdue & Upcoming Due Open Debts (Both Receivable and Payable)
  if (ch.debtsAndInstallments) {
    const overdueDebts = input.openDebts.filter((row) => row.overdue);
    for (const row of overdueDebts.slice(0, 5)) {
      const party = input.parties.find((p) => p.id === row.entry.partyId);
      const partyName = party?.name ?? (input.mode === 'business' ? 'طرف' : 'شخص');
      const sideLabel = row.entry.side === 'RECEIVABLE' ? 'لك' : 'عليك';
      alerts.push({
        id: `overdue-${row.entry.id}`,
        category: 'overdue',
        tone: 'danger',
        title: `دين متأخر (${sideLabel}): ${partyName}`,
        subtitle: `${formatDisplayIn(row.entry.currency, row.remaining)} ${row.entry.currency} · استحق في ${row.entry.dueDate ?? row.entry.entryDate}`,
        route: '/debts',
        actionLabel: 'متابعة',
        whatsapp:
          row.entry.side === 'RECEIVABLE'
            ? {
                partyId: row.entry.partyId,
                partyName,
                phone: party?.phone ?? null,
                currency: row.entry.currency,
                amountMinor: row.remaining,
                overdue: true,
              }
            : undefined,
      });
    }

    // Also warn about open debts due TODAY or within `leadDays` (not yet overdue)
    const upcomingDebts = input.openDebts
      .filter((row) => {
        if (row.overdue || row.entry.dueDate === null) return false;
        const diff = daysBetween(input.today, row.entry.dueDate);
        return diff >= 0 && diff <= leadDays;
      })
      .sort((a, b) => (a.entry.dueDate ?? '').localeCompare(b.entry.dueDate ?? ''));

    for (const row of upcomingDebts.slice(0, 4)) {
      const party = input.parties.find((p) => p.id === row.entry.partyId);
      const partyName = party?.name ?? (input.mode === 'business' ? 'طرف' : 'شخص');
      const diff = daysBetween(input.today, row.entry.dueDate!);
      const sideLabel = row.entry.side === 'RECEIVABLE' ? 'تحصيل لك' : 'سداد عليك';
      alerts.push({
        id: `upcoming-debt-${row.entry.id}`,
        category: 'upcoming_debt',
        tone: diff === 0 ? 'warn' : 'info',
        title:
          diff === 0
            ? `دين مستحق اليوم (${sideLabel}): ${partyName}`
            : `دين يستحق خلال ${String(diff)} أيام (${sideLabel}): ${partyName}`,
        subtitle: `${formatDisplayIn(row.entry.currency, row.remaining)} ${row.entry.currency} · الموعد ${row.entry.dueDate!}`,
        route: '/debts',
        actionLabel: 'عرض',
        whatsapp:
          row.entry.side === 'RECEIVABLE'
            ? {
                partyId: row.entry.partyId,
                partyName,
                phone: party?.phone ?? null,
                currency: row.entry.currency,
                amountMinor: row.remaining,
                overdue: false,
              }
            : undefined,
      });
    }
  }

  // 8. Stale / Missing Exchange Rates Reminder (Multi-currency practical safeguard)
  if (ch.staleRates && input.baseCurrency && input.rates && activeCurrencies.size > 1) {
    const missingOrStale: string[] = [];
    for (const cur of activeCurrencies) {
      if (cur === input.baseCurrency) continue;
      const rate = input.rates.find((r) => r.code === cur);
      if (!rateIsCurrent(rate, input.today, 7)) {
        missingOrStale.push(cur);
      }
    }
    if (missingOrStale.length > 0) {
      alerts.push({
        id: 'fx-rates-stale',
        category: 'fx_rate',
        tone: 'info',
        title: `تحديث أسعار الصرف (${missingOrStale.join('، ')})`,
        subtitle: `لم يُحدّث سعر الصرف مقابل ${input.baseCurrency} خلال آخر 7 أيام.`,
        route: '/settings',
        actionLabel: 'الأسعار',
      });
    }
  }

  // 9. Encrypted Local Backup Reminder (when the book has real entries and backup is overdue/never)
  if (ch.backup && input.backupState !== undefined) {
    const hasActivity = input.cashItems.some((c) => !c.cancelled) || input.entries.length > 0;
    if (hasActivity) {
      const st = staleness(input.backupState, input.nowMs ?? Date.now());
      if (st.level === 'never' || st.level === 'overdue') {
        alerts.push({
          id: 'backup-reminder',
          category: 'backup',
          tone: 'warn',
          title: st.level === 'never' ? 'احفظ أول نسخة احتياطية مشفّرة' : 'حان موعد النسخة الاحتياطية',
          subtitle:
            st.level === 'never'
              ? 'بياناتك محفوظة على هذا الجهاز فقط — احفظ نسخة محلية أو إلى Google Drive.'
              : `مضى ${String(st.days ?? 7)} يوماً منذ آخر نسخة احتياطية.`,
          route: '/settings/backup',
          actionLabel: 'نسخ الآن',
        });
      }
    }
  }

  return alerts;
}
