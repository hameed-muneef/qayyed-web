import { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { amountTextPlain, formatIn } from '../../domain/money';
import { CURRENCIES, exponentOf } from '../../domain/currencies';
import { monthPeriod, todayIso } from '../../lib/dates';
import type { Budget, BudgetState } from '../../domain/types';
import { budgetsStore } from './store';
import { useStored } from './useStored';
import { readSpending, subscribeSpending, type SpendingSource } from './spending';
import { budgetProgress, type BudgetInput, type BudgetProgress } from './rules';
import { saveBudget } from './write';
import { budgetReport } from './report';
import { budgetReportPdf } from './reportFiles';
import { ReportSheet } from '../../components/report/ReportSheet';
import { bookIdentity } from '../settings/public';
import { saveBytes } from '../../lib/download';
import { whatsappLink } from '../../lib/share';
import { REFUSALS, S, type BudgetRefusal } from './strings';
import { currencyLabel, formatDay } from './format';
import './budgets.css';

const STATE_LABEL: Record<BudgetState, string> = {
  NOT_STARTED: S.stateNotStarted,
  ON_PACE: S.stateOnPace,
  AHEAD: S.stateAhead,
  OVER: S.stateOver,
  ENDED: S.stateEnded,
};

/** A calendar day in the page's own direction: an LTR isolate, so a range never reads backwards. */
function Day({ iso }: { readonly iso: string }) {
  return <span className="qy-budgets__date">{formatDay(iso)}</span>;
}

function stateClass(state: BudgetState | null): string {
  if (state === 'ON_PACE') return 'qy-budgets__tag qy-budgets__tag--ok';
  if (state === 'OVER') return 'qy-budgets__tag qy-budgets__tag--over';
  if (state === 'AHEAD') return 'qy-budgets__tag qy-budgets__tag--warn';
  return 'qy-budgets__tag';
}

interface DraftLine {
  readonly key: string;
  readonly category: string;
  readonly amountText: string;
  readonly responsible: string;
}

/** The spending source, re-rendered when the cashbook (or a test) registers one. */
function useSpending(): SpendingSource {
  const [source, setSource] = useState<SpendingSource>(readSpending);
  useEffect(() => subscribeSpending(setSource), []);
  return source;
}

let draftSeq = 0;
function newDraft(category = '', amountText = '', responsible = ''): DraftLine {
  draftSeq += 1;
  return { key: 'd' + String(draftSeq), category, amountText, responsible };
}

export default function BudgetsScreen() {
  const books = useStored(budgetsStore);
  const [editing, setEditing] = useState<{ readonly id: string | null } | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const damaged = budgetsStore.readState() === 'unreadable';
  const today = todayIso();
  const spending = useSpending();
  // The suggestions come from this month's movement in the cashbook, not from the period of the budget being
  // edited: a budget whose period has not started yet would otherwise suggest nothing at all.
  const monthRows = spending.rowsFor(monthPeriod(today));
  const categories = useMemo(
    () => [...new Set((monthRows ?? []).map((row) => row.category))].sort(),
    [monthRows],
  );

  const editingBudget = editing === null ? null : (books.find((budget) => budget.id === editing.id) ?? null);

  return (
    <section className="qy-budgets" data-testid="budgets-screen">
      <header className="qy-budgets__head">
        <h2>{S.title}</h2>
        <p className="qy-muted">{S.subtitle}</p>
      </header>

      {damaged ? (
        <p className="qy-budgets__refusal" role="alert" data-testid="damaged-data">
          {S.damagedData}
        </p>
      ) : null}

      {monthRows !== null ? (
        <p className="qy-caption">{S.spendingHint}</p>
      ) : (
        <p className="qy-budgets__notice" data-testid="spending-unavailable">
          {S.spendingUnavailable}
        </p>
      )}

      {message === null ? null : <p className="qy-budgets__ok">{message}</p>}

      {damaged ? null : editing === null ? (
        <button type="button" className="qy-btn qy-btn--primary" onClick={() => setEditing({ id: null })}>
          <Plus size={20} aria-hidden="true" />
          {S.add}
        </button>
      ) : (
        <BudgetEditor
          budget={editingBudget}
          categories={categories}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setMessage(S.saved);
          }}
        />
      )}

      {reporting === null ? null : (
        <BudgetReportView
          budget={books.find((candidate) => candidate.id === reporting) ?? null}
          progress={(() => {
            const found = books.find((candidate) => candidate.id === reporting);
            return found === undefined ? null : budgetProgress(found, spending.rowsFor(found.period), today);
          })()}
          today={today}
          spending={spending}
          onClose={() => setReporting(null)}
        />
      )}

      {books.length === 0 ? (
        damaged ? null : (
          <p className="qy-budgets__empty">{S.empty}</p>
        )
      ) : (
        books.map((budget) => (
          <BudgetCard
            key={budget.id}
            budget={budget}
            progress={budgetProgress(budget, spending.rowsFor(budget.period), today)}
            onEdit={() => setEditing({ id: budget.id })}
            onReport={() => setReporting(budget.id)}
          />
        ))
      )}
    </section>
  );
}

/**
 * One budget as the sheet the merchant prints: the same components the statement uses, so the two documents look
 * like they came from the same product.
 */
function BudgetReportView({
  budget,
  progress,
  today,
  spending,
  onClose,
}: {
  readonly budget: Budget | null;
  readonly progress: BudgetProgress | null;
  readonly today: string;
  readonly spending: SpendingSource;
  readonly onClose: () => void;
}) {
  if (budget === null || progress === null) return null;
  // The window before this one, the same length: the reader's own yardstick for whether the month is hot.
  const length = Math.max(
    1,
    Math.round(
      (Date.parse(budget.period.end + 'T00:00:00Z') - Date.parse(budget.period.start + 'T00:00:00Z')) /
        86400000,
    ) + 1,
  );
  const beforeEnd = new Date(Date.parse(budget.period.start + 'T00:00:00Z') - 86400000);
  const beforeStart = new Date(beforeEnd.getTime() - (length - 1) * 86400000);
  const previous = spending.rowsFor({
    start: beforeStart.toISOString().slice(0, 10),
    end: beforeEnd.toISOString().slice(0, 10),
  });
  const previousSpent =
    previous === null
      ? null
      : previous.reduce<number>(
          (sum, row) => (row.currency === budget.currency ? sum + row.amountMinor : sum),
          0,
        );
  const report = budgetReport(budget, progress, today, previousSpent);
  const identity = bookIdentity();
  const brand = identity.profile.name === '' ? S.title : identity.profile.name;
  const brandLine =
    identity.profile.registry === undefined || identity.profile.registry === ''
      ? null
      : S.registryPrefix + ' ' + identity.profile.registry;
  const bare = (text: string): string => text.replace(' ' + report.currencyLabel, '');

  return (
    <section className="qy-budgets__report" data-testid="budget-report">
      <ReportSheet
        brand={brand}
        brandLine={brandLine}
        title={report.title}
        subtitle={report.name}
        facts={report.facts}
        cards={[
          { label: report.labels.planned, value: bare(report.cards.planned), unit: report.currencyLabel },
          { label: report.labels.spent, value: bare(report.cards.spent), unit: report.currencyLabel },
          {
            label: report.labels.remaining,
            value: bare(report.cards.remaining),
            unit: report.currencyLabel,
            chip: { text: report.cards.chipText, tone: report.cards.chipTone },
          },
        ]}
        bar={{ caption: S.spentCaption, percent: report.pace.spentPercent, subline: report.underBar }}
        columns={[...report.columns]}
        titleIndex={0}
        rows={report.rows.map((row) => ({
          cells: [
            row.category,
            row.responsible,
            row.planned,
            row.spent,
            row.remaining,
            row.over,
            row.percent,
            row.state,
          ],
          tone: row.tone,
        }))}
        totals={{
          label: report.totals.label,
          cells: [
            report.totals.planned,
            report.totals.spent,
            report.totals.remaining,
            report.totals.over,
            report.totals.percent,
          ],
          span: 2,
          chip: { text: report.totals.state, tone: report.totals.tone },
        }}
        // The money columns carry the currency's whole name under their heading, the way the PDF sets the band.
        columnUnits={[
          undefined,
          undefined,
          report.currencyLabel,
          report.currencyLabel,
          report.currencyLabel,
          report.currencyLabel,
          undefined,
          undefined,
        ]}
        // The blocks sit on the table's own columns: the name on «البند», the figure on «المصروف الفعلي».
        blockGuides={{ label: 0, value: 3 }}
        info={{ title: S.infoPrefix, items: report.info }}
        // The three lines that took the most money, as rows: the item on the right, its figure on the left.
        infoExtra={
          report.top.length === 0
            ? undefined
            : {
                title: S.topLines + ':',
                items: report.top.map((line) => ({ label: line.category, value: line.amount })),
              }
        }
        footer={{ line: report.footerLine, page: report.pageLabel + ' 1 ' + report.pageOf + ' 1' }}
        actions={
          <>
            <button
              type="button"
              className="qy-btn qy-btn--primary qy-btn--sm"
              data-testid="budget-report-pdf"
              onClick={() => {
                void budgetReportPdf(report, brand, brandLine).then((bytes) =>
                  saveBytes(
                    bytes,
                    'qayyed-budget-' + budget.name.replace(/\s+/g, '-') + '.pdf',
                    'application/pdf',
                  ),
                );
              }}
            >
              PDF
            </button>
            <a
              className="qy-btn qy-btn--ghost qy-btn--sm"
              href={whatsappLink(
                S.reportTitle +
                  ' — ' +
                  report.name +
                  '\n' +
                  report.labels.planned +
                  ': ' +
                  report.cards.planned +
                  '\n' +
                  report.labels.spent +
                  ': ' +
                  report.cards.spent +
                  '\n' +
                  report.labels.remaining +
                  ': ' +
                  report.cards.remaining +
                  ' (' +
                  String(report.pace.spentPercent) +
                  '%)',
              )}
              target="_blank"
              rel="noreferrer"
            >
              {S.share}
            </a>
            <button type="button" className="qy-btn qy-btn--ghost qy-btn--sm" onClick={onClose}>
              {S.close}
            </button>
          </>
        }
      />
    </section>
  );
}

function BudgetCard({
  budget,
  progress,
  onEdit,
  onReport,
}: {
  readonly budget: Budget;
  readonly progress: BudgetProgress;
  readonly onEdit: () => void;
  readonly onReport: () => void;
}) {
  return (
    <article className="qy-card qy-budgets__card" data-testid="budget-card">
      <div className="qy-budgets__title">
        <h3 className="qy-budgets__name">{budget.name}</h3>
        {progress.state === null ? (
          <span className="qy-budgets__tag">{S.stateUnknown}</span>
        ) : (
          <span className={stateClass(progress.state)}>{STATE_LABEL[progress.state]}</span>
        )}
      </div>

      <p className="qy-budgets__meta">
        <span>
          {S.period}: {S.from} <Day iso={budget.period.start} /> {S.to} <Day iso={budget.period.end} />
        </span>
        <span>{currencyLabel(budget.currency)}</span>
        {progress.overLimit ? (
          <span className="qy-budgets__tag qy-budgets__tag--over">{S.warnOver}</span>
        ) : progress.nearLimit ? (
          <span className="qy-budgets__tag qy-budgets__tag--warn">{S.warnNear}</span>
        ) : null}
      </p>

      <div className="qy-budgets__totals">
        <div className="qy-budgets__total">
          <span className="qy-caption">{S.planned}</span>
          <span className="qy-budgets__total-value" data-testid="budget-planned">
            <span className="qy-amount">{formatIn(budget.currency, progress.planned)}</span>{' '}
            {currencyLabel(budget.currency)}
          </span>
        </div>
        <div className="qy-budgets__total">
          <span className="qy-caption">{S.spent}</span>
          <span className="qy-budgets__total-value" data-testid="budget-spent">
            {progress.spent === null ? (
              S.stateUnknown
            ) : (
              <>
                <span className="qy-amount">{formatIn(budget.currency, progress.spent)}</span>{' '}
                {currencyLabel(budget.currency)}
              </>
            )}
          </span>
        </div>
        <div className="qy-budgets__total">
          <span className="qy-caption">{S.remaining}</span>
          <span className="qy-budgets__total-value" data-testid="budget-remaining">
            {progress.remaining === null ? (
              S.stateUnknown
            ) : (
              <>
                <span className="qy-amount">{formatIn(budget.currency, progress.remaining)}</span>{' '}
                {currencyLabel(budget.currency)}
              </>
            )}
          </span>
        </div>
      </div>

      <div className="qy-budgets__lines">
        {progress.lines.map((row) => (
          <div key={row.line.category} className="qy-budgets__line" data-testid="budget-line">
            <div className="qy-budgets__linehead">
              <span className="qy-budgets__category">{row.line.category}</span>
              <span className="qy-budgets__meta">
                {row.line.responsible === '' ? S.noResponsible : row.line.responsible}
              </span>
              {row.state === null ? (
                <span className="qy-budgets__tag">{S.stateUnknown}</span>
              ) : (
                <span className={stateClass(row.state)}>{STATE_LABEL[row.state]}</span>
              )}
            </div>

            {row.spent === null ? null : (
              <div
                className="qy-budgets__bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(row.percent, 100)}
                aria-label={row.line.category}
              >
                <span
                  className={
                    row.overLimit
                      ? 'qy-budgets__fill qy-budgets__fill--over'
                      : row.nearLimit
                        ? 'qy-budgets__fill qy-budgets__fill--warn'
                        : 'qy-budgets__fill'
                  }
                  style={{ inlineSize: Math.min(row.percent, 100) + '%' }}
                />
              </div>
            )}

            <div className="qy-budgets__meta">
              <span>
                {S.planned}:{' '}
                <span className="qy-amount">{formatIn(budget.currency, row.line.budgetedMinor)}</span>
              </span>
              {row.spent === null ? (
                <span>
                  {S.spent}: {S.stateUnknown}
                </span>
              ) : (
                <>
                  <span>
                    {S.spent}: <span className="qy-amount">{formatIn(budget.currency, row.spent)}</span>
                  </span>
                  <span>
                    {S.remainingShort}:{' '}
                    <span className="qy-amount">
                      {formatIn(budget.currency, row.remaining ?? row.line.budgetedMinor)}
                    </span>
                  </span>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="qy-budgets__actions">
        <button type="button" className="qy-btn qy-btn--tonal" onClick={onEdit}>
          {S.edit}
        </button>
        <button
          type="button"
          className="qy-btn qy-btn--tonal"
          data-testid="budget-report-open"
          onClick={onReport}
        >
          {S.reportOpen}
        </button>
      </div>
    </article>
  );
}

function BudgetEditor({
  budget,
  categories,
  onCancel,
  onSaved,
}: {
  readonly budget: Budget | null;
  readonly categories: readonly string[];
  readonly onCancel: () => void;
  readonly onSaved: (budget: Budget) => void;
}) {
  const [name, setName] = useState(budget?.name ?? '');
  const [currency, setCurrency] = useState(budget?.currency ?? CURRENCIES[0]?.code ?? 'YER');
  const [month, setMonth] = useState((budget?.period.start ?? todayIso()).slice(0, 7));
  const [drafts, setDrafts] = useState<readonly DraftLine[]>(() =>
    budget === null
      ? [newDraft()]
      : budget.lines.map((line) =>
          newDraft(
            line.category,
            amountTextPlain(line.budgetedMinor, exponentOf(budget.currency)),
            line.responsible,
          ),
        ),
  );
  const [refusal, setRefusal] = useState<BudgetRefusal | null>(null);

  const period = month.length === 7 ? monthPeriod(month + '-01') : null;

  const update = (key: string, patch: Partial<DraftLine>): void => {
    setDrafts((current) => current.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));
  };

  const submit = (): void => {
    if (period === null) {
      setRefusal('periodInvalid');
      return;
    }
    const input: BudgetInput = {
      name,
      currency,
      start: period.start,
      end: period.end,
      lines: drafts.map((draft) => ({
        category: draft.category,
        amountText: draft.amountText,
        responsible: draft.responsible,
      })),
    };
    const result = saveBudget(input, budget?.id ?? null);
    if (!result.ok) {
      setRefusal(result.code);
      return;
    }
    setRefusal(null);
    onSaved(result.value);
  };

  return (
    <form
      className="qy-card qy-budgets__card"
      data-testid="budget-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h3>{budget === null ? S.add : S.edit}</h3>

      <div className="qy-budgets__grid">
        <label className="qy-budgets__field">
          <span className="qy-label">{S.name}</span>
          <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
        </label>

        <label className="qy-budgets__field">
          <span className="qy-label">{S.currency}</span>
          <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {CURRENCIES.map((row) => (
              <option key={row.code} value={row.code}>
                {row.nameAr} ({row.short})
              </option>
            ))}
          </select>
        </label>

        <label className="qy-budgets__field">
          <span className="qy-label">{S.month}</span>
          <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        </label>
      </div>

      {period === null ? null : (
        <p className="qy-caption">
          {S.from} <Day iso={period.start} /> {S.to} <Day iso={period.end} />
        </p>
      )}

      <h4>{S.lines}</h4>
      <p className="qy-caption">{S.lineHint}</p>

      {drafts.map((draft) => (
        <div key={draft.key} className="qy-budgets__draft">
          <label className="qy-budgets__field">
            <span className="qy-label">{S.lineCategory}</span>
            <input
              value={draft.category}
              list="qy-budget-categories"
              onChange={(event) => update(draft.key, { category: event.target.value })}
              autoComplete="off"
            />
            <span className="qy-caption">{S.categoryHint}</span>
          </label>
          <label className="qy-budgets__field">
            <span className="qy-label">{S.lineAmount}</span>
            <input
              value={draft.amountText}
              inputMode="decimal"
              onChange={(event) => update(draft.key, { amountText: event.target.value })}
              autoComplete="off"
              placeholder="0"
            />
          </label>
          <label className="qy-budgets__field">
            <span className="qy-label">{S.lineResponsible}</span>
            <input
              value={draft.responsible}
              onChange={(event) => update(draft.key, { responsible: event.target.value })}
              autoComplete="off"
            />
          </label>
          <div className="qy-budgets__actions">
            <button
              type="button"
              className="qy-btn qy-btn--tonal"
              disabled={drafts.length === 1}
              onClick={() => setDrafts((current) => current.filter((row) => row.key !== draft.key))}
            >
              {S.removeLine}
            </button>
          </div>
        </div>
      ))}

      <datalist id="qy-budget-categories">
        {categories.map((category) => (
          <option key={category} value={category} />
        ))}
      </datalist>

      <div className="qy-budgets__actions">
        <button
          type="button"
          className="qy-btn qy-btn--tonal"
          onClick={() => setDrafts((current) => [...current, newDraft()])}
        >
          {S.addLine}
        </button>
      </div>

      {refusal === null ? null : (
        <p className="qy-budgets__refusal" role="alert" data-testid="refusal">
          {REFUSALS[refusal]}
        </p>
      )}

      <div className="qy-budgets__actions">
        <button type="submit" className="qy-btn qy-btn--primary">
          {S.save}
        </button>
        <button type="button" className="qy-btn qy-btn--tonal" onClick={onCancel}>
          {S.cancel}
        </button>
      </div>
    </form>
  );
}
