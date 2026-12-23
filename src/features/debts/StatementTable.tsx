import { useMemo, useState } from 'react';
import { absAmount, addAmounts, formatIn, type Minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import { statementOf, type StatementRow } from './selectors';
import { allAmountsLabel, currencyLabel, formatDay, statementReference } from './format';
import { S, statementWords } from './strings';
import { useMode } from '../../i18n/mode';
import { useStored } from './useStored';
import { businessStore } from '../settings/store';
import { todayIso } from '../../lib/dates';
import { ReportSheet, type ReportRow } from '../reports/ReportSheet';

/**
 * The statement, drawn as the document it is.
 *
 * The sheet is the same one the PDF draws and the same one the budget report draws: the shop's mark and name on
 * one side, the statement's title and the party's details on the other, three cards, then the rows. Seven
 * columns, in the order a merchant reads them, and the state of a row is a word in a pill rather than a dash in
 * an empty column.
 *
 * At 360px seven columns do not fit, so the table scrolls sideways inside its card instead of breaking into
 * stacked rows: a merchant comparing two rows needs the columns to stay columns.
 */

interface Props {
  readonly party: Party;
  readonly entries: readonly LedgerEntry[];
  /** The period the sheet covers: the reader's choice on screen is the one the export prints. */
  readonly period: Period;
  readonly onPeriod: (period: Period) => void;
}

type Period = 'month' | 'all';

function rowLabel(
  row: StatementRow,
  all: readonly LedgerEntry[],
  words: ReturnType<typeof statementWords>,
): string {
  const entry = row.entry;
  if (entry.type === 'DEBT') return words.debtLabel;
  if (entry.type === 'PAYMENT') return words.paymentLabel;
  const target = all.find((candidate) => candidate.id === entry.reversesEntryId);
  const word = target === undefined ? '' : target.type === 'DEBT' ? words.debtLabel : words.paymentLabel;
  return word === ''
    ? S.typeReversal
    : S.typeReversal + ' ' + word + ' ' + formatDay(target?.entryDate ?? '');
}

export function StatementTable({ party, entries, period, onPeriod }: Props) {
  // Whose book this statement belongs to. The words follow it; the columns do not, because they are the
  // document's own headers in both books.
  const words = statementWords(useMode() === 'personal');
  const business = useStored(businessStore);
  const statement = useMemo(() => statementOf(entries, party.id), [entries, party.id]);
  const currencies = useMemo(() => {
    const seen: string[] = [];
    for (const row of statement) if (!seen.includes(row.entry.currency)) seen.push(row.entry.currency);
    return seen;
  }, [statement]);

  const [currency, setCurrency] = useState<string>(currencies[0] ?? '');

  const active = currencies.includes(currency) ? currency : (currencies[0] ?? '');

  const month = new Date().toISOString().slice(0, 7);

  const inCurrency = statement.filter((row) => row.entry.currency === active);
  const rows = inCurrency.filter((row) => period === 'all' || row.entry.entryDate.startsWith(month));
  // The balance the account stood at before the first row on screen: the figure the first row builds on.
  const firstVisible = rows[0];
  const lastVisible = rows[rows.length - 1];
  const opening =
    firstVisible === undefined
      ? (0 as Minor)
      : inCurrency.indexOf(firstVisible) > 0
        ? (inCurrency[inCurrency.indexOf(firstVisible) - 1]?.balance ?? (0 as Minor))
        : (0 as Minor);
  const closing = lastVisible === undefined ? opening : lastVisible.balance;
  const side = (firstVisible ?? inCurrency[0])?.entry.side ?? 'RECEIVABLE';

  if (statement.length === 0) {
    return <p className="qy-hollow__body">{S.emptyStatement}</p>;
  }

  // The three figures the reader came for, in the currency on screen.
  let debt = 0 as Minor;
  let paid = 0 as Minor;
  for (const row of inCurrency) {
    if (row.reversed) continue;
    if (row.entry.type === 'DEBT') debt = addAmounts(debt, row.entry.amountMinor);
    if (row.entry.type === 'PAYMENT') paid = addAmounts(paid, row.entry.amountMinor);
  }
  // The figure carries no currency: the header names it once, and the cards keep the unit under their own numbers.
  const money = (minor: Minor): string => formatIn(active, minor);
  // The card and the table split the figure from the currency's whole name: the number is what the eye lands on.
  const unit = currencyLabel(active);
  // The window before this one, read the same way: a merchant reads a month against the month before it.
  const previousItem = ((): { label: string; value: string } | null => {
    const anchor = period === 'month' ? month : (rows[rows.length - 1]?.entry.entryDate.slice(0, 7) ?? month);
    const back = new Date(anchor + '-01T00:00:00Z');
    back.setUTCMonth(back.getUTCMonth() - 1);
    const key = back.toISOString().slice(0, 7);
    const before = statement.filter((row) => row.entry.entryDate.startsWith(key) && row.entry.currency === active);
    if (before.length === 0) return null;
    let beforeDebt: Minor = 0 as Minor;
    let beforePaid: Minor = 0 as Minor;
    for (const row of before) {
      if (row.reversed) continue;
      if (row.entry.type === 'DEBT') beforeDebt = addAmounts(beforeDebt, row.entry.amountMinor);
      if (row.entry.type === 'PAYMENT') beforePaid = addAmounts(beforePaid, row.entry.amountMinor);
    }
    return {
      label: S.stmt.previousPeriod,
      value: S.summaryDebt + ' ' + money(beforeDebt) + ' • ' + S.summaryPaid + ' ' + money(beforePaid),
    };
  })();

  // What was cancelled in this window: context, so it sits in the reference box and never touches the totals.
  let cancelledDebt = 0 as Minor;
  let cancelledPayment = 0 as Minor;
  for (const row of inCurrency) {
    if (!row.reversed) continue;
    if (row.entry.type === 'DEBT') cancelledDebt = addAmounts(cancelledDebt, row.entry.amountMinor);
    if (row.entry.type === 'PAYMENT') cancelledPayment = addAmounts(cancelledPayment, row.entry.amountMinor);
  }
  const figure = (minor: Minor): string => formatIn(active, minor);
  // Money owed to the merchant is good news and reads green; money the merchant owes is the red one. A settled
  // account says so in words, not by a missing colour.
  // The sheet is addressed to the party: what they owe the shop is red and says so, what the shop owes them is
  // green, and a settled account says «خالص» rather than showing a colour with no words.
  const chip =
    closing === 0
      ? { text: S.stateSettled, tone: 'ok' as const }
      : side === 'RECEIVABLE'
        ? { text: S.stateDueOnYou, tone: 'due' as const }
        : { text: S.stateDueToYou, tone: 'ok' as const };

  const dates = inCurrency.map((row) => row.entry.entryDate).filter((date) => date !== '').sort();
  // The period reads as a sentence: «من … إلى …», the way the header states it.
  const periodText =
    dates.length === 0
      ? S.stmt.periodAll
      : S.stmt.periodFrom +
        ' ' +
        formatDay(dates[0] ?? '') +
        ' ' +
        S.stmt.periodTo +
        ' ' +
        formatDay(dates[dates.length - 1] ?? '');

  // The sheet's own number: it is printed in the facts and carried by the code in the corner, the way the PDF
  // encodes it, so the paper and the screen point at the same statement.
  const reference = statementReference(party.id, periodText, todayIso());

  // The account as it stood before the first row on the sheet, so the running column has a starting point the
  // reader can check the first figure against.
  const openingRow: ReportRow = {
    cells: ['', S.stmt.carriedBalance, '—', '—', money(opening), ''],
    plain: true,
    note: true,
  };

  const reportRows: ReportRow[] = rows.map((row) => {
    const entry = row.entry;
    const isDebt = entry.type === 'DEBT';
    const isPayment = entry.type === 'PAYMENT';
    const note = entry.description === null || entry.description.trim() === '' ? '' : entry.description.trim();
    const kind = rowLabel(row, entries, words);
    // A cancelled entry and the reversal that cancels it carry their money in the cancelled column, so the
    // running balance never moves by an amount the reader cannot see.
    const original =
      entry.reversesEntryId === null ? undefined : entries.find((candidate) => candidate.id === entry.reversesEntryId);
    const description =
      entry.type === 'REVERSAL'
        ? S.stmt.reversalOf + ' ' + (original?.reference ?? '') + (note === '' ? '' : ' — ' + note)
        : entry.reference + ' · ' + (note === '' ? kind : kind + ' · ' + note);
    return {
      cells: [
        formatDay(entry.entryDate),
        description,
        isDebt ? money(entry.amountMinor) : '—',
        isPayment ? money(entry.amountMinor) : '—',
        money(row.balance),
        entry.type === 'REVERSAL' ? S.stmt.rowReversal : row.reversed ? S.rowCancelled : S.rowActive,
      ],
      tone: row.reversed ? 'due' : entry.type === 'REVERSAL' ? 'warn' : 'ok',
      plain: !(row.reversed || entry.type === 'REVERSAL'),
      struck: row.reversed,
    };
  });

  return (
    <div className="qy-stmt" data-testid="statement-table">
      <div className="qy-stmt__filters">
        <div className="qy-stmt__chips" role="group" aria-label={S.statement}>
          {(
            [
              { id: 'month', label: S.stmt.periodMonth },
              { id: 'all', label: S.stmt.periodAll },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className="qy-chip qy-chip--pick"
              aria-pressed={period === item.id}
              onClick={() => onPeriod(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {currencies.length > 1 ? (
          <div className="qy-stmt__chips" role="group" aria-label={S.stmt.currencyLabel}>
            {currencies.map((code) => (
              <button
                key={code}
                type="button"
                className="qy-chip qy-chip--pick"
                aria-pressed={active === code}
                onClick={() => setCurrency(code)}
              >
                {currencyLabel(code)}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <ReportSheet
        headTone="teal"
        rowTestId="statement-row"
        brand={business.name === '' ? S.title : business.name}
        brandLine={
          business.registry === undefined || business.registry === ''
            ? null
            : 'السجل التجاري: ' + business.registry
        }
        title={S.statementTitle}
        subtitle={null}
        facts={[
          { label: S.stmt.customerLabel, value: party.name },
          ...(party.phone === null ? [] : [{ label: S.phoneLabel, value: party.phone }]),
          { label: S.stmt.referenceLabel, value: reference },
          { label: S.period, value: periodText },
          { label: S.stmt.issuedOn, value: formatDay(todayIso()) },
          { label: allAmountsLabel(active), value: '' },
        ]}
        cards={[
          { label: S.summaryDebt, value: figure(debt), unit: unit },
          { label: S.summaryPaid, value: figure(paid), unit: unit },
          { label: S.summaryBalance, value: figure(absAmount(closing)), unit, chip },
        ]}
        columns={[
          S.stmt.colDate,
          S.stmt.colDescription,
          S.stmt.colNewDebt,
          S.stmt.colPaidShort,
          S.stmt.colNet,
          S.stmt.colBalanceWord,
        ]}
        titleIndex={2}
        rows={[openingRow, ...reportRows]}
        totals={{
          label: S.stmt.closing,
          span: 2,
          cells: [money(debt), money(paid), money(closing)],
          chip,
        }}
        // The blocks sit on the table's own columns: the name on «الوصف», the figure on «صافي الدين».
        blockGuides={{ label: 1, value: 4 }}
        auditTitle={S.stmt.auditTitle}
        audit={rows
          .filter((row) => row.reversed)
          .map((row) => ({
            label: row.entry.reference + ' · ' + formatDay(row.entry.entryDate),
            value:
              money(absAmount(row.entry.amountMinor)) +
              (row.entry.description === null || row.entry.description.trim() === ''
                ? ''
                : ' — ' + row.entry.description.trim()),
          }))}
        info={{
          title: S.stmt.reconciliation + ':',
          items: [
            { label: S.stmt.opening, value: money(opening) },
            { label: S.summaryDebt, value: money(debt) },
            { label: S.summaryPaid, value: money(paid) },
            { label: S.stmt.closing, value: money(closing) },
            ...(previousItem === null ? [] : [previousItem]),
            ...(cancelledDebt > 0
              ? [{ label: S.cancelledDebt, value: money(cancelledDebt) }]
              : []),
            ...(cancelledPayment > 0
              ? [{ label: S.cancelledPayment, value: money(cancelledPayment) }]
              : []),
          ],
        }}
        qr={{ payload: 'QAYYED|STATEMENT|' + reference + '|' + todayIso() }}
        footer={{ line: S.footerLine, page: S.stmt.page + ' 1 ' + S.stmt.pageOf + ' 1' }}
      />
    </div>
  );
}
