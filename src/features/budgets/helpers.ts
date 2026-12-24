/**
 * Budget presentation, alert settings, quick line-creation, and export helpers.
 * All monetary figures remain integer Minor units via `domain/money.ts`.
 */

import { exponentOf } from '../../domain/currencies';
import {
  absAmount,
  addAmounts,
  amountTextPlain,
  subtractAmounts,
  type Minor,
  formatDisplayIn,
} from '../../domain/money';
import type { Budget, BudgetPeriod } from '../../domain/types';
import { csvCell } from '../../components/report/files';
import { monthPeriod } from '../../lib/dates';
import { defineStore } from '../../lib/storage';
import { currencyName } from './format';
import type { BudgetReport } from './report';
import { elapsedDays, periodDays, type BudgetProgress, type Outcome } from './rules';
import { incomeIn } from './spending';
import { budgetsStore } from './store';
import { saveBudget } from './write';

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
] as const;

export interface BudgetAlertPrefs {
  readonly warnNear: boolean;
  readonly nearPercent: number;
  readonly warnOver: boolean;
  readonly warnPace: boolean;
}

export const DEFAULT_ALERT_PREFS: BudgetAlertPrefs = {
  warnNear: true,
  nearPercent: 80,
  warnOver: true,
  warnPace: true,
};

function isAlertPrefs(value: unknown): value is BudgetAlertPrefs {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r['warnNear'] === 'boolean' &&
    typeof r['nearPercent'] === 'number' &&
    Number.isInteger(r['nearPercent']) &&
    r['nearPercent'] >= 50 &&
    r['nearPercent'] <= 99 &&
    typeof r['warnOver'] === 'boolean' &&
    typeof r['warnPace'] === 'boolean'
  );
}

export const budgetAlertsStore = defineStore<BudgetAlertPrefs>('qy.budgets.alerts', {
  version: 1,
  initial: () => DEFAULT_ALERT_PREFS,
  validate: isAlertPrefs,
});

export function isCalendarMonthPeriod(period: BudgetPeriod): boolean {
  const mp = monthPeriod(period.start);
  return mp.start === period.start && mp.end === period.end;
}

export function formatMonthYearAr(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length < 2) return isoDate;
  const year = parts[0] ?? '';
  const monthIndex = Number.parseInt(parts[1] ?? '1', 10) - 1;
  const monthName = ARABIC_MONTHS[monthIndex] ?? parts[1] ?? '';
  return `${monthName} ${year}`;
}

export function formatBudgetPeriodLabel(budget: Budget, duplicatePeriodCount: number): string {
  const periodLabel = isCalendarMonthPeriod(budget.period)
    ? formatMonthYearAr(budget.period.start)
    : `${budget.period.start} — ${budget.period.end}`;
  if (duplicatePeriodCount > 1) {
    return `${budget.name} · ${periodLabel}`;
  }
  return periodLabel;
}

export function formatArabicDays(days: number): string {
  const n = Math.max(0, Math.floor(days));
  if (n === 0) return '0 أيام';
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  if (n <= 10) return `${String(n)} أيام`;
  return `${String(n)} يوماً`;
}

export function daysRemainingInfo(
  period: BudgetPeriod,
  today: string,
): { readonly count: number; readonly label: string; readonly subLabel: string } {
  const total = periodDays(period);
  const count =
    today < period.start ? total : today > period.end ? 0 : Math.max(0, total - elapsedDays(period, today));
  return {
    count,
    label: formatArabicDays(count),
    subLabel: isCalendarMonthPeriod(period) ? 'من الشهر' : 'من الفترة',
  };
}

/**
 * Total overspend across lines in the active budget (in Minor units).
 * Even if the overall budget still has positive remaining money, a line that exceeded its cap
 * contributes to the overspend metric so nothing is hidden.
 */
export function totalOverspendMinor(progress: BudgetProgress | null): Minor {
  if (progress === null) return 0 as Minor;
  let total = 0 as Minor;
  for (const row of progress.lines) {
    if (row.spent === null) continue;
    const diff = subtractAmounts(row.spent, row.line.budgetedMinor);
    if (diff > 0) {
      total = addAmounts(total, diff);
    }
  }
  if (total === 0 && progress.overBy !== null && progress.overBy > 0) {
    return progress.overBy;
  }
  return total;
}

/**
 * Appends a new budget line to an existing budget (when one matches the chosen currency)
 * or creates the current month's budget with that first line.
 */
export function addQuickBudgetLine(input: {
  readonly activeBudget: Budget | null;
  readonly currency: string;
  readonly today: string;
  readonly category: string;
  readonly amountText: string;
  readonly responsible: string;
}): Outcome<Budget> {
  const target =
    input.activeBudget !== null && input.activeBudget.currency === input.currency ? input.activeBudget : null;

  if (target !== null) {
    const exp = exponentOf(target.currency);
    const existingLines = target.lines.map((line) => ({
      category: line.category,
      amountText: amountTextPlain(line.budgetedMinor, exp),
      responsible: line.responsible,
    }));
    return saveBudget(
      {
        name: target.name,
        currency: target.currency,
        start: target.period.start,
        end: target.period.end,
        lines: [
          ...existingLines,
          {
            category: input.category,
            amountText: input.amountText,
            responsible: input.responsible,
          },
        ],
      },
      target.id,
    );
  }

  const period = monthPeriod(input.today);
  const baseName = `ميزانية ${formatMonthYearAr(input.today)}`;
  const existing = budgetsStore.get();
  let candidateName = baseName;
  let suffix = 2;
  while (existing.some((b) => b.name === candidateName)) {
    candidateName = `${baseName} (${String(suffix)})`;
    suffix += 1;
  }

  return saveBudget(
    {
      name: candidateName,
      currency: input.currency,
      start: period.start,
      end: period.end,
      lines: [
        {
          category: input.category,
          amountText: input.amountText,
          responsible: input.responsible,
        },
      ],
    },
    null,
  );
}

export function deleteBudgetById(id: string): void {
  budgetsStore.update((current) => current.filter((b) => b.id !== id));
}

export function budgetCsvFileName(budgetName: string, today: string): string {
  const slug = budgetName.trim().replace(/\s+/g, '-') || 'budget';
  return `budget-${slug}-${today}.csv`;
}

export function budgetPdfFileName(budgetName: string, today: string): string {
  const slug = budgetName.trim().replace(/\s+/g, '-') || 'budget';
  return `budget-${slug}-${today}.pdf`;
}

export function buildBudgetCsvBlob(report: BudgetReport, includeResponsible: boolean): Blob {
  const headers = includeResponsible
    ? ['البند', 'المسؤول', 'المخطط', 'المصروف', 'المتبقي', 'التجاوز', 'النسبة', 'الحالة', 'العملة']
    : ['البند', 'المخطط', 'المصروف', 'المتبقي', 'التجاوز', 'النسبة', 'الحالة', 'العملة'];

  const rows: string[] = [headers.map(csvCell).join(',')];
  for (const row of report.rows) {
    const cells = includeResponsible
      ? [
          row.category,
          row.responsible,
          row.planned,
          row.spent,
          row.remaining,
          row.over,
          row.percent,
          row.state,
          report.currencyLabel,
        ]
      : [
          row.category,
          row.planned,
          row.spent,
          row.remaining,
          row.over,
          row.percent,
          row.state,
          report.currencyLabel,
        ];
    rows.push(cells.map(csvCell).join(','));
  }

  const totalCells = includeResponsible
    ? [
        report.totals.label,
        '',
        report.totals.planned,
        report.totals.spent,
        report.totals.remaining,
        report.totals.over,
        report.totals.percent,
        report.totals.state,
        report.currencyLabel,
      ]
    : [
        report.totals.label,
        report.totals.planned,
        report.totals.spent,
        report.totals.remaining,
        report.totals.over,
        report.totals.percent,
        report.totals.state,
        report.currencyLabel,
      ];
  rows.push(totalCells.map(csvCell).join(','));

  return new Blob(['\uFEFF' + rows.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
}

export function buildBudgetSummaryText(
  budget: Budget,
  progress: BudgetProgress,
  includeBusinessSummary: boolean,
): string {
  const curName = currencyName(budget.currency);
  const spent = progress.spent ?? (0 as Minor);
  const remaining = progress.remaining ?? progress.planned;
  const overspend = totalOverspendMinor(progress);
  const pct = progress.planned > 0 ? Math.round((Number(spent) * 100) / Number(progress.planned)) : 0;

  const lines = [
    `تقرير الميزانية — ${budget.name} (${curName})`,
    `المخطط: ${formatDisplayIn(budget.currency, progress.planned)} ${curName}`,
    `المصروف: ${formatDisplayIn(budget.currency, spent)} ${curName} (${String(pct)}%)`,
    `المتبقي: ${formatDisplayIn(budget.currency, remaining)} ${curName}`,
  ];
  if (overspend > 0) {
    lines.push(`التجاوز: ${formatDisplayIn(budget.currency, overspend)} ${curName}`);
  }
  if (includeBusinessSummary) {
    const income = incomeIn(budget.period, budget.currency);
    if (income !== null) {
      lines.push(`الدخل المسجّل: ${formatDisplayIn(budget.currency, income)} ${curName}`);
      const diff = subtractAmounts(income, progress.planned);
      lines.push(
        diff < 0
          ? `العجز المتوقع: ${formatDisplayIn(budget.currency, absAmount(diff))} ${curName}`
          : `الفائض المتوقع: ${formatDisplayIn(budget.currency, diff)} ${curName}`,
      );
    }
  }
  return lines.join('\n');
}
