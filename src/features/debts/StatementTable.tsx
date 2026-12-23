import { useMemo, useState } from 'react';
import { formatIn, type Minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import { statementOf, type StatementRow } from './selectors';
import { currencyLabel, formatDay } from './format';
import { S, statementWords } from './strings';
import { useMode } from '../../i18n/mode';

/**
 * The statement, drawn as the document the Compose app exports.
 *
 * The columns are the ones StatementPdf.kt writes (tableHeader(), line 196), in that order and with those
 * words: التاريخ · الرقم · البيان · ما تم دفعه · دين · الرصيد بعد الحركة · حالة الرصيد · إلغاء. The two
 * figures are never signed: direction is carried by the column a number sits in, and the row's balance is
 * named by a word («دين عنده», «رصيد») exactly as Unsigned.kt does it.
 *
 * At 360px eight columns do not fit, so the table scrolls sideways inside its card instead of breaking
 * into stacked rows: a merchant comparing two rows needs the columns to stay columns. The print stylesheet
 * at the end gives the whole width back on paper.
 */

interface Props {
  readonly party: Party;
  readonly entries: readonly LedgerEntry[];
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

export function StatementTable({ party, entries }: Props) {
  // Whose book this statement belongs to. The words follow it; the columns do not, because they are the
  // document's own headers in both books.
  const words = statementWords(useMode() === 'personal');
  const statement = useMemo(() => statementOf(entries, party.id), [entries, party.id]);
  const currencies = useMemo(() => {
    const seen: string[] = [];
    for (const row of statement) if (!seen.includes(row.entry.currency)) seen.push(row.entry.currency);
    return seen;
  }, [statement]);

  const [currency, setCurrency] = useState<string>(currencies[0] ?? '');
  const [period, setPeriod] = useState<Period>('all');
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
              onClick={() => setPeriod(item.id)}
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

      <div className="qy-stmt__scroll">
        <table className="qy-stmt__table">
          <thead>
            <tr>
              <th scope="col">{S.stmt.colDate}</th>
              <th scope="col">{S.stmt.colReference}</th>
              <th scope="col">{S.stmt.colStatement}</th>
              <th scope="col">{S.stmt.colPaid}</th>
              <th scope="col">{S.stmt.colDebt}</th>
              <th scope="col">{S.stmt.colRunning}</th>
              <th scope="col">{S.stmt.colBalanceWord}</th>
              <th scope="col">{S.stmt.colCancel}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="qy-stmt__open">
              <td className="num" data-label={S.stmt.colDate} />
              <td className="num" data-label={S.stmt.colReference} />
              <td className="wide" data-label={S.stmt.colStatement}>
                رصيد سابق
              </td>
              <td className="num" data-label={S.stmt.colPaid} />
              <td className="num" data-label={S.stmt.colDebt} />
              <td className="num" data-label={S.stmt.colRunning}>
                {formatIn(active, opening)}
              </td>
              <td data-label={S.stmt.colBalanceWord}>{words.rowWord(side, opening)}</td>
              <td data-label={S.stmt.colCancel} />
            </tr>
            {rows.map((row) => {
              const entry = row.entry;
              const isDebt = entry.type === 'DEBT';
              const isPayment = entry.type === 'PAYMENT';
              return (
                <tr
                  key={entry.id}
                  data-testid="statement-row"
                  className={row.reversed ? 'is-void' : undefined}
                >
                  <td className="num" data-label={S.stmt.colDate}>
                    {formatDay(entry.entryDate)}
                  </td>
                  <td className="num" data-label={S.stmt.colReference}>
                    {entry.reference}
                  </td>
                  <td className="wide" data-label={S.stmt.colStatement}>
                    {entry.description === null || entry.description.trim() === ''
                      ? rowLabel(row, entries, words)
                      : rowLabel(row, entries, words) + ' · ' + entry.description}
                  </td>
                  <td className="num" data-label={S.stmt.colPaid}>
                    {isPayment ? formatIn(entry.currency, entry.amountMinor) : ''}
                  </td>
                  <td className="num" data-label={S.stmt.colDebt}>
                    {isDebt ? formatIn(entry.currency, entry.amountMinor) : ''}
                  </td>
                  <td className="num" data-label={S.stmt.colRunning}>
                    {formatIn(entry.currency, row.balance)}
                  </td>
                  <td data-label={S.stmt.colBalanceWord}>{words.rowWord(entry.side, row.balance)}</td>
                  <td data-label={S.stmt.colCancel}>{entry.type === 'REVERSAL' ? S.typeReversal : ''}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="qy-stmt__total">
              <td className="wide only-wide" colSpan={5}>
                {S.stmt.closing + ' · ' + currencyLabel(active)}
              </td>
              <td className="num" data-label={S.stmt.closing}>
                {formatIn(active, closing)}
              </td>
              <td colSpan={2}>
                {words.chipWord(side, closing) === '' ? null : (
                  <span className="qy-chip" data-testid="statement-closing-word">
                    {words.chipWord(side, closing)}
                  </span>
                )}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
