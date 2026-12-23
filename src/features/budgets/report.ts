import type { Budget, BudgetState } from '../../domain/types';
import { absAmount, formatIn, subtractAmounts, type Minor } from '../../domain/money';
import { incomeIn } from './spending';
import type { BudgetProgress } from './rules';
import { S } from './strings';
import { allAmountsLabel, currencyLabel, formatDay } from './format';

/**
 * A budget as one report: the three figures the reader came for, the pace against the calendar, one row per
 * line, and the closing totals. The screen and the PDF are drawn from this one shape, so the sheet a merchant
 * prints and the sheet a merchant sees can never disagree.
 */

export type ReportTone = 'ok' | 'due' | 'info' | 'grey' | 'teal' | 'near';

export interface BudgetReportRow {
  readonly category: string;
  readonly responsible: string;
  readonly planned: string;
  readonly spent: string;
  readonly remaining: string;
  readonly over: string;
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
  readonly underBar: string;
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
    readonly over: string;
    readonly percent: string;
    readonly state: string;
    readonly tone: ReportTone;
  };
  readonly info: readonly { readonly label: string; readonly value: string }[];
  /** The three lines that took the most money: what a merchant checks first when the month runs hot. */
  readonly top: readonly { readonly category: string; readonly amount: string }[];
  readonly footerLine: string;
  readonly signature: string;
  readonly pageLabel: string;
  /** The word between the page number and the count: «صفحة 1 من 1». */
  readonly pageOf: string;
}

/** The words the app already uses for a state, and the colour that goes with each one. */
export function stateWord(state: BudgetState | null): { text: string; tone: ReportTone } {
  if (state === 'ON_PACE') return { text: S.stateOnPace, tone: 'ok' };
  if (state === 'AHEAD') return { text: S.stateAhead, tone: 'near' };
  if (state === 'OVER') return { text: S.stateOver, tone: 'due' };
  if (state === 'ENDED') return { text: S.stateEnded, tone: 'info' };
  if (state === 'NOT_STARTED') return { text: S.stateNotStarted, tone: 'grey' };
  return { text: S.stateUnknown, tone: 'grey' };
}

/**
 * What the sheet says about a line, read off its own figures rather than off the worst state in the book.
 *
 * A line at 100% is complete, not "spending ahead"; a line past 100% is over; a line with no plan but money
 * spent has no plan to be measured against at all. A book that cannot be read says so instead of showing a zero
 * it cannot stand behind.
 */
export function lineWord(
  planned: number,
  spent: number | null,
  state: BudgetState | null,
): { text: string; tone: ReportTone } {
  if (spent === null) return { text: S.stateUnreadable, tone: 'grey' };
  if (planned === 0) return spent > 0 ? { text: S.stateNoPlan, tone: 'due' } : { text: S.stateNotStarted, tone: 'grey' };
  const percent = Math.round((spent * 100) / planned);
  if (state === 'ENDED') return { text: S.stateEnded, tone: 'info' };
  if (percent > 100) return { text: S.stateOver, tone: 'due' };
  if (percent === 100) return { text: S.stateComplete, tone: 'info' };
  if (percent >= 80) return { text: S.stateNear, tone: 'near' };
  if (state === 'NOT_STARTED') return { text: S.stateNotStarted, tone: 'grey' };
  return { text: S.stateOnPace, tone: 'ok' };
}

function percentOf(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part * 100) / whole);
}

export function budgetReport(
  budget: Budget,
  progress: BudgetProgress,
  today: string,
  /** What the same budget spent over the window before this one, or null when that window cannot be read. */
  previousSpent: number | null = null,
): BudgetReport {
  // The figure carries no currency: the header names it once, and the cards keep the unit under their own numbers.
  const money = (minor: Minor): string => formatIn(budget.currency, minor);
  const spent = progress.spent;
  const remaining = progress.remaining;
  const state = lineWord(progress.planned, spent, progress.state);
  const spentPercent = spent === null ? 0 : percentOf(spent, progress.planned);
  const elapsedPercent = Math.min(Math.max(spentPercent - (progress.pacePoints ?? 0), 0), 100);

  let overspentTotal = 0;
  const rows: BudgetReportRow[] = progress.lines.map((row) => {
    const word = lineWord(row.line.budgetedMinor, row.spent, row.state);
    const over = (row.spent === null ? 0 : Math.max(row.spent - row.line.budgetedMinor, 0)) as Minor;
    overspentTotal += over;
    return {
      category: row.line.category,
      // A dash, not a sentence: the column is about who answers for the line, and nobody does.
      responsible: row.line.responsible === '' ? '—' : row.line.responsible,
      planned: money(row.line.budgetedMinor),
      spent: row.spent === null ? S.unavailableMark : money(row.spent),
      // What is left never goes below zero: the overspend has a column of its own, so nothing is hidden.
      remaining:
        row.remaining === null ? S.unavailableMark : row.remaining > 0 ? money(row.remaining) : money(0 as Minor),
      over: over === 0 ? '—' : money(over),
      percent: row.spent === null || row.line.budgetedMinor === 0 ? S.unavailableMark : String(row.percent) + '%',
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
  // The reference box answers what the cards do not: what came in, and what the plan leaves of it. When the
  // book cannot state the income, the line is left out rather than filled with a zero nobody measured.
  const income = incomeIn(budget.period, budget.currency);
  // Each figure is its own line: an Arabic label and a Latin figure are drawn in different faces, so they are
  // never glued into one string the shaper would rewrite.
  const info: { label: string; value: string }[] = [];
  if (income !== null) {
    info.push({ label: S.incomeExpected, value: money(income) });
    // No figure carries a sign: a plan that spends more than the income is a shortfall, said in words.
    const surplus = subtractAmounts(income, progress.planned);
    info.push(
      surplus < 0
        ? { label: S.deficitExpected, value: money(absAmount(surplus)) }
        : { label: S.surplusExpected, value: money(surplus) },
    );
  }
  // The window before this one, the same length: the reader's own yardstick for whether the month is hot.
  if (previousSpent !== null) {
    info.push({ label: S.previousPeriod, value: money(previousSpent as Minor) });
  }
  const under = [
    S.elapsedLabel + ': ' + String(elapsedPercent) + '%',
    pace,
    progress.availableToday === null ? '' : S.availableToday + ': ' + money(progress.availableToday),
    progress.unclassified === null || progress.unclassified === 0
      ? ''
      : S.unclassified + ': ' + money(progress.unclassified),
  ].filter((part) => part !== '');
  void under;

  return {
    title: S.reportTitle,
    name: budget.name,
    currencyLabel: currencyLabel(budget.currency),
    facts: [
      { label: allAmountsLabel(budget.currency), value: '' },
      { label: S.period, value: formatDay(budget.period.start) + ' — ' + formatDay(budget.period.end) },
      { label: S.issuedOn, value: formatDay(today) },
    ],
    cards: {
      planned: money(progress.planned),
      spent: spent === null ? S.unavailableMark : money(spent),
      remaining: remaining === null ? S.unavailableMark : money(absAmount(remaining)),
      chipText: state.text,
      chipTone: state.tone,
    },
    labels: { planned: S.plannedLong, spent: S.spentLong, remaining: S.remaining },
    underBar: [
      S.elapsedLabel + ': ' + String(elapsedPercent) + '%',
      pace,
      progress.availableToday === null ? '' : S.availableToday + ': ' + money(progress.availableToday),
      progress.unclassified === null || progress.unclassified === 0
        ? ''
        : S.unclassified + ': ' + money(progress.unclassified),
    ]
      .filter((part) => part !== '')
      .join('  •  '),
    pace: {
      spentPercent,
      elapsedPercent,
      availableToday: progress.availableToday === null ? null : money(progress.availableToday),
      unclassified: progress.unclassified === null ? S.stateUnknown : money(progress.unclassified),
    },
    columns: [S.colItem, S.colResponsible, S.colPlanned, S.colSpent, S.colRemaining, S.colOver, S.colPercent, S.colState],
    rows,
    totals: {
      label: S.totalRow,
      planned: money(progress.planned),
      spent: spent === null ? S.unavailableMark : money(spent),
      remaining: remaining === null ? S.unavailableMark : money(absAmount(remaining)),
      // Every column is summed: a reader checking the total should not have to add a column himself.
      over: overspentTotal === 0 ? '—' : money(overspentTotal as Minor),
      percent: String(spentPercent) + '%',
      state: state.text,
      tone: state.tone,
    },
    info,
    // The three biggest spenders, biggest first: a line with no money spent is not one of them.
    top: progress.lines
      .filter((row) => row.spent !== null && row.spent > 0)
      .slice()
      .sort((left, right) => (right.spent ?? 0) - (left.spent ?? 0))
      .slice(0, 3)
      .map((row) => ({ category: row.line.category, amount: money((row.spent ?? 0) as Minor) })),
    footerLine: S.footerLine,
    signature: S.reportSignature,
    pageLabel: S.pageLabel,
    pageOf: S.pageOf,
  };
}
