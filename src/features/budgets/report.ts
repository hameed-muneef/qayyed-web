import type { Budget, BudgetState } from '../../domain/types';
import { absAmount, formatIn, type Minor } from '../../domain/money';
import type { BudgetProgress } from './rules';
import { S } from './strings';
import { currencyLabel, formatDay } from './format';

/**
 * A budget as one report: the three figures the reader came for, the pace against the calendar, one row per
 * line, and the closing totals. The screen and the PDF are drawn from this one shape, so the sheet a merchant
 * prints and the sheet a merchant sees can never disagree.
 */

export type ReportTone = 'ok' | 'due' | 'info' | 'grey' | 'teal';

export interface BudgetReportRow {
  readonly category: string;
  readonly responsible: string;
  readonly planned: string;
  readonly spent: string;
  readonly remaining: string;
  readonly percent: string;
  readonly state: string;
  readonly tone: ReportTone;
}

export interface BudgetReport {
  readonly title: string;
  readonly name: string;
  readonly currencyLabel: string;
  readonly facts: readonly { readonly label: string; readonly value: string }[];
  readonly cards: {
    readonly planned: string;
    readonly spent: string;
    readonly remaining: string;
    readonly chipText: string;
    readonly chipTone: ReportTone;
  };
  readonly labels: { readonly planned: string; readonly spent: string; readonly remaining: string };
  readonly pace: {
    readonly spentPercent: number;
    readonly elapsedPercent: number;
    readonly availableToday: string | null;
    readonly unclassified: string;
  };
  readonly columns: readonly string[];
  readonly rows: readonly BudgetReportRow[];
  readonly totals: {
    readonly label: string;
    readonly planned: string;
    readonly spent: string;
    readonly remaining: string;
    readonly percent: string;
    readonly state: string;
    readonly tone: ReportTone;
  };
  readonly info: readonly string[];
  readonly footerLine: string;
  readonly signature: string;
  readonly pageLabel: string;
}

/** The words the app already uses for a state, and the colour that goes with each one. */
export function stateWord(state: BudgetState | null): { text: string; tone: ReportTone } {
  if (state === 'ON_PACE') return { text: S.stateOnPace, tone: 'ok' };
  if (state === 'AHEAD') return { text: S.stateAhead, tone: 'due' };
  if (state === 'OVER') return { text: S.stateOver, tone: 'due' };
  if (state === 'ENDED') return { text: S.stateEnded, tone: 'info' };
  if (state === 'NOT_STARTED') return { text: S.stateNotStarted, tone: 'grey' };
  return { text: S.stateUnknown, tone: 'grey' };
}

function percentOf(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part * 100) / whole);
}

export function budgetReport(budget: Budget, progress: BudgetProgress, today: string): BudgetReport {
  const money = (minor: Minor): string => formatIn(budget.currency, minor) + ' ' + currencyLabel(budget.currency);
  const spent = progress.spent;
  const remaining = progress.remaining;
  const state = stateWord(progress.state);
  const spentPercent = spent === null ? 0 : percentOf(spent, progress.planned);
  const elapsedPercent = Math.min(Math.max(spentPercent - (progress.pacePoints ?? 0), 0), 100);

  const rows: BudgetReportRow[] = progress.lines.map((row) => {
    const word = stateWord(row.state);
    return {
      category: row.line.category,
      responsible: row.line.responsible === '' ? S.noResponsible : row.line.responsible,
      planned: money(row.line.budgetedMinor),
      spent: row.spent === null ? S.stateUnknown : money(row.spent),
      remaining: row.remaining === null ? S.stateUnknown : money(absAmount(row.remaining)),
      percent: row.spent === null ? '' : String(row.percent) + '%',
      state: word.text,
      tone: word.tone,
    };
  });

  // The percent sign has no glyph in the Arabic face, so an Arabic line carries the Arabic one (٪) and the
  // Latin cells keep the plain one.
  const pace =
    progress.pacePoints === null
      ? ''
      : progress.pacePoints > 2
        ? S.paceAhead
        : progress.pacePoints < -2
          ? S.paceBehind
          : S.paceOnTime;
  const info: string[] = [];
  info.push(S.elapsedLabel + ': ' + String(elapsedPercent) + '٪');
  if (pace !== '') info.push(pace);

  return {
    title: S.reportTitle,
    name: budget.name,
    currencyLabel: currencyLabel(budget.currency),
    facts: [
      { label: S.currencyLabel, value: currencyLabel(budget.currency) },
      { label: S.period, value: formatDay(budget.period.start) + ' — ' + formatDay(budget.period.end) },
      { label: S.issuedOn, value: formatDay(today) },
    ],
    cards: {
      planned: money(progress.planned),
      spent: spent === null ? S.stateUnknown : money(spent),
      remaining: remaining === null ? S.stateUnknown : money(absAmount(remaining)),
      chipText: state.text,
      chipTone: state.tone,
    },
    labels: { planned: S.plannedLong, spent: S.spentLong, remaining: S.remaining },
    pace: {
      spentPercent,
      elapsedPercent,
      availableToday: progress.availableToday === null ? null : money(progress.availableToday),
      unclassified: progress.unclassified === null ? S.stateUnknown : money(progress.unclassified),
    },
    columns: [S.colItem, S.colPlanned, S.colSpent, S.colRemaining, S.colPercent, S.colState],
    rows,
    totals: {
      label: S.totalRow,
      planned: money(progress.planned),
      spent: spent === null ? S.stateUnknown : money(spent),
      remaining: remaining === null ? S.stateUnknown : money(absAmount(remaining)),
      percent: String(spentPercent) + '%',
      state: state.text,
      tone: state.tone,
    },
    info,
    footerLine: S.footerLine,
    signature: S.reportSignature,
    pageLabel: S.pageLabel,
  };
}
