import { useMemo, useState } from 'react';
import { formatIn, type Minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import { statementOf, type StatementRow } from './selectors';
import { currencyLabel, formatDay } from './format';
import { S } from './strings';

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

/** The word beside a running balance, from Unsigned.kt: the role is named, never the reader. */
function balanceWord(side: LedgerEntry['side'], balance: Minor): string {
  if (balance === 0) return '';
  if (side === 'RECEIVABLE') return balance > 0 ? 'دين عنده' : 'رصيد';
  return balance > 0 ? 'دين للمورد' : 'دين على المورد';
}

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

export function StatementTable({ party, entries }: Props) {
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
              { id: 'month', label: 'هذا الشهر' },
              { id: 'all', label: 'كل الفترة' },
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
          <div className="qy-stmt__chips" role="group" aria-label="العملة">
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
              <th scope="col">التاريخ</th>
              <th scope="col">الرقم</th>
              <th scope="col">البيان</th>
              <th scope="col">ما تم دفعه</th>
              <th scope="col">دين</th>
              <th scope="col">الرصيد بعد الحركة</th>
              <th scope="col">حالة الرصيد</th>
              <th scope="col">إلغاء</th>
            </tr>
          </thead>
          <tbody>
            <tr className="qy-stmt__open">
              <td className="num" data-label="التاريخ" />
              <td className="num" data-label="الرقم" />
              <td className="wide" data-label="البيان">
                رصيد سابق
              </td>
              <td className="num" data-label="ما تم دفعه" />
              <td className="num" data-label="دين" />
              <td className="num" data-label="الرصيد بعد الحركة">
                {formatIn(active, opening)}
              </td>
              <td data-label="حالة الرصيد">{balanceWord(side, opening)}</td>
              <td data-label="إلغاء" />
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
                  <td className="num" data-label="التاريخ">
                    {formatDay(entry.entryDate)}
                  </td>
                  <td className="num" data-label="الرقم">
                    {entry.reference}
                  </td>
                  <td className="wide" data-label="البيان">
                    {entry.description === null
                      ? rowLabel(row, entries)
                      : rowLabel(row, entries) + ' · ' + entry.description}
                  </td>
                  <td className="num" data-label="ما تم دفعه">
                    {isPayment ? formatIn(entry.currency, entry.amountMinor) : ''}
                  </td>
                  <td className="num" data-label="دين">
                    {isDebt ? formatIn(entry.currency, entry.amountMinor) : ''}
                  </td>
                  <td className="num" data-label="الرصيد بعد الحركة">
                    {formatIn(entry.currency, row.balance)}
                  </td>
                  <td data-label="حالة الرصيد">{balanceWord(entry.side, row.balance)}</td>
                  <td data-label="إلغاء">{entry.type === 'REVERSAL' ? S.typeReversal : ''}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="qy-stmt__total">
              <td className="wide only-wide" colSpan={5}>
                {'الرصيد النهائي' + ' · ' + currencyLabel(active)}
              </td>
              <td className="num" data-label="الرصيد النهائي">
                {formatIn(active, closing)}
              </td>
              <td colSpan={2}>
                <span className="qy-chip">{balanceWord(side, closing)}</span>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
