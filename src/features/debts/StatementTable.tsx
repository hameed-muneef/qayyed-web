import { useMemo, useState } from 'react';
import { absAmount, addAmounts, type Minor, formatDisplayIn } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import { statementOf, type StatementRow } from './selectors';
import { allAmountsLabel, currencyName, formatDay, statementReference } from './format';
import { S } from './strings';
import { todayIso } from '../../lib/dates';
import { ReportSheet, type ReportRow } from '../../components/report/ReportSheet';

/**
 * The statement, drawn as the document it is.
 *
 * The sheet is the same one the PDF draws and the same one the budget report draws: the shop's mark and name on
 * one side, the statement's title and the party's details on the other, three cards, then the rows. Six columns,
 * in the order a merchant reads them, and the state of a row is a word in its own column rather than a dash in
 * an empty one.
 *
 * The currency is named once, in the header and under each money column's heading: a cell carries the figure
 * alone, so a column of figures can be added by eye. A figure ends on its column's right guide, which is the same
 * edge the blocks under the table end on.
 *
 * At a narrow width the sheet becomes one card per row, so a phone reads the same document without scrolling
 * sideways; the PDF keeps the table.
 */

export type StatementPeriod = 'month' | 'all';

interface Props {
  readonly party: Party;
  readonly entries: readonly LedgerEntry[];
  /** The period the sheet covers: the reader's choice on screen is the one the export prints. */
  readonly period: StatementPeriod;
  readonly onPeriod: (period: StatementPeriod) => void;
  /** The book's own name and registry, printed at the top of the sheet. */
  readonly brand: string;
  readonly brandLine: string | null;
  /** Opening one row's entry: the statement is where a merchant finds the row to cancel. */
  readonly onOpenEntry: (entryId: string) => void;
}

/** What a row is, in the words the rest of the screen uses. A reversal names the entry it cancelled. */
function rowLabel(row: StatementRow, all: readonly LedgerEntry[]): string {
  const entry = row.entry;
  if (entry.type === 'DEBT') return S.typeDebt;
  if (entry.type === 'PAYMENT') return S.typePayment;
  const target = all.find((candidate) => candidate.id === entry.reversesEntryId);
  const word = target === undefined ? '' : target.type === 'DEBT' ? S.typeDebt : S.typePayment;
  return word === ''
    ? S.typeReversal
    : S.typeReversal + ' ' + word + ' ' + formatDay(target?.entryDate ?? '');
}

export function StatementTable({ party, entries, period, onPeriod, brand, brandLine, onOpenEntry }: Props) {
  const statement = useMemo(() => statementOf(entries, party.id), [entries, party.id]);
  const currencies = useMemo(() => {
    const seen: string[] = [];
    for (const row of statement) if (!seen.includes(row.entry.currency)) seen.push(row.entry.currency);
    return seen;
  }, [statement]);

  const [currency, setCurrency] = useState<string>(currencies[0] ?? '');

  const active = currencies.includes(currency) ? currency : (currencies[0] ?? '');

  const month = todayIso().slice(0, 7);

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
    return <p className="qy-caption">{S.emptyStatement}</p>;
  }

  // The three figures the reader came for, in the currency on screen. A cancelled entry is not money: it is
  // named in the block under the table, and it never moves these.
  let debt = 0 as Minor;
  let paid = 0 as Minor;
  for (const row of inCurrency) {
    if (row.reversed) continue;
    if (row.entry.type === 'DEBT') debt = addAmounts(debt, row.entry.amountMinor);
    if (row.entry.type === 'PAYMENT') paid = addAmounts(paid, row.entry.amountMinor);
  }
  const money = (minor: Minor): string => formatDisplayIn(active, minor);
  // The card and the table split the figure from the currency's whole name: the number is what the eye lands on.
  const unit = currencyName(active);
  // The window before this one, read the same way: a merchant reads a month against the month before it.
  const previousItem = ((): { label: string; value: string } | null => {
    const anchor = period === 'month' ? month : (rows[rows.length - 1]?.entry.entryDate.slice(0, 7) ?? month);
    const back = new Date(anchor + '-01T00:00:00Z');
    back.setUTCMonth(back.getUTCMonth() - 1);
    const key = back.toISOString().slice(0, 7);
    const before = statement.filter(
      (row) => row.entry.entryDate.startsWith(key) && row.entry.currency === active,
    );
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

  // What was cancelled in this window: context, so it sits in the block under the table and never touches the
  // totals. The cancelled entry is the money that went away; the reversal beside it records the act, not a
  // second amount, so counting both would report 9,000 for a 4,500 cancellation.
  let cancelledDebt = 0 as Minor;
  let cancelledPayment = 0 as Minor;
  for (const row of inCurrency) {
    if (!row.reversed) continue;
    if (row.entry.type === 'DEBT') cancelledDebt = addAmounts(cancelledDebt, row.entry.amountMinor);
    if (row.entry.type === 'PAYMENT') cancelledPayment = addAmounts(cancelledPayment, row.entry.amountMinor);
  }
  const figure = (minor: Minor): string => formatDisplayIn(active, minor);
  // The sheet is addressed to the party: what they owe the shop is the red one and says so, what the shop owes
  // them is the green one, and a settled account says «خالص» rather than showing a colour with no words.
  const chip =
    closing === 0
      ? { text: S.stateSettled, tone: 'ok' as const }
      : side === 'RECEIVABLE'
        ? { text: S.stateDueOnYou, tone: 'due' as const }
        : { text: S.stateDueToYou, tone: 'ok' as const };

  const dates = inCurrency
    .map((row) => row.entry.entryDate)
    .filter((date) => date !== '')
    .sort();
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
    const note =
      entry.description === null || entry.description.trim() === '' ? '' : entry.description.trim();
    const kind = rowLabel(row, entries);
    const original =
      entry.reversesEntryId === null
        ? undefined
        : entries.find((candidate) => candidate.id === entry.reversesEntryId);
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

  const cancelled = [
    ...(cancelledDebt > 0 ? [{ label: S.cancelledDebt, value: money(cancelledDebt) }] : []),
    ...(cancelledPayment > 0 ? [{ label: S.cancelledPayment, value: money(cancelledPayment) }] : []),
  ];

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
              className="qy-stmt__pick"
              aria-pressed={period === item.id}
              onClick={() => onPeriod(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {currencies.length > 1 ? (
          <div className="qy-stmt__chips" role="group" aria-label={S.stmt.currencyColumn}>
            {currencies.map((code) => (
              <button
                key={code}
                type="button"
                className="qy-stmt__pick"
                aria-pressed={active === code}
                onClick={() => setCurrency(code)}
              >
                {currencyName(code)}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="qy-stmt__sheet">
        <ReportSheet
          headTone="teal"
          rowTestId="statement-row"
          brand={brand}
          brandLine={brandLine}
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
            { label: S.summaryDebt, value: figure(debt), unit },
            { label: S.summaryPaid, value: figure(paid), unit },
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
          columnUnits={[undefined, undefined, unit, unit, unit, undefined]}
          // On a phone the date leads the card, the description is its title, and the three figures are labelled
          // facts under it: the same document, read one row at a time.
          titleIndex={1}
          // A cancellation is drawn through what went away: the description and the two money columns. The running
          // balance did not move, and the date and the state word are not what was cancelled.
          strikeColumns={[1, 2, 3]}
          rows={[openingRow, ...reportRows]}
          onOpenRow={(index) => {
            const row = rows[index - 1];
            if (row !== undefined) onOpenEntry(row.entry.id);
          }}
          totals={{
            label: S.stmt.closing,
            span: 2,
            cells: [money(debt), money(paid), money(closing)],
            chip,
          }}
          // The blocks sit on the table's own columns: the name on «الوصف», the figure on «صافي الدين».
          blockGuides={{ label: 1, value: 4 }}
          info={{
            title: S.stmt.reconciliation + ':',
            items: [
              { label: S.stmt.opening, value: money(opening) },
              { label: S.summaryDebt, value: money(debt) },
              { label: S.summaryPaid, value: money(paid) },
              { label: S.stmt.closing, value: money(closing) },
              ...(previousItem === null ? [] : [previousItem]),
            ],
          }}
          // What was cancelled keeps its own block: it is not money any more, and it is not silent either.
          audit={cancelled}
          auditTitle={S.stmt.auditTitle}
          qr={{ payload: 'QAYYED|STATEMENT|' + reference + '|' + todayIso() }}
          footer={{ line: S.footerLine, page: S.stmt.page + ' 1 ' + S.stmt.pageOf + ' 1' }}
        />
      </div>
    </div>
  );
}
