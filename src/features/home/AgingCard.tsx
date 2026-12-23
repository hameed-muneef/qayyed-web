import { formatIn, type Minor } from '../../domain/money';
import { currencyLabel } from '../debts/format';
import type { StringKey } from '../../i18n';

/**
 * The aging card: how long the money owed to the book has been owed.
 *
 * It is built from the open receivables only, and each debt is aged from the date it was entered, not from its
 * due date (Screens.kt:1245,1310 · Store.kt:199-239 on main). The balance of a debt is its remaining part after
 * the live allocations are placed first-in-first-out, which is what openDebts() already answers.
 *
 * Buckets are per currency and never added across currencies. A debt whose stored date cannot be read is not
 * counted as new: it gets its own row and a note saying which field to correct (Strings.kt:170).
 */

export type AgingBucket = 'd0' | 'd30' | 'd60' | 'd90' | 'unknown';

export interface AgingRow {
  readonly bucket: AgingBucket;
  readonly currency: string;
  readonly total: Minor;
  readonly count: number;
}

/** Which bucket one debt falls in, from the days between the day it was entered and today. */
export function bucketOf(entryDate: string, today: string): AgingBucket {
  const entered = Date.parse(entryDate + 'T00:00:00');
  const now = Date.parse(today + 'T00:00:00');
  if (!Number.isFinite(entered) || !Number.isFinite(now)) return 'unknown';
  const days = Math.floor((now - entered) / 86_400_000);
  if (days < 0) return 'unknown';
  if (days <= 30) return 'd0';
  if (days <= 60) return 'd30';
  if (days <= 90) return 'd60';
  return 'd90';
}

/** The order the rows are shown in, oldest money last. */
const ORDER: readonly AgingBucket[] = ['d0', 'd30', 'd60', 'd90', 'unknown'];

export function agingRows(
  debts: readonly {
    readonly entry: { readonly entryDate: string; readonly currency: string };
    readonly remaining: Minor;
  }[],
  today: string,
): readonly AgingRow[] {
  const byKey = new Map<string, { bucket: AgingBucket; currency: string; total: Minor; count: number }>();
  for (const debt of debts) {
    const bucket = bucketOf(debt.entry.entryDate, today);
    const key = bucket + '|' + debt.entry.currency;
    const seen = byKey.get(key);
    byKey.set(key, {
      bucket,
      currency: debt.entry.currency,
      total: ((seen?.total ?? 0) + debt.remaining) as Minor,
      count: (seen?.count ?? 0) + 1,
    });
  }
  return [...byKey.values()].sort((a, b) => {
    if (a.currency !== b.currency) return a.currency < b.currency ? -1 : 1;
    return ORDER.indexOf(a.bucket) - ORDER.indexOf(b.bucket);
  });
}

export function AgingCard({
  rows,
  tx,
  partyColumn,
}: {
  readonly rows: readonly AgingRow[];
  readonly tx: (key: StringKey) => string;
  readonly partyColumn: string;
}) {
  const label = (bucket: AgingBucket): string => {
    if (bucket === 'd0') return tx('home.age0');
    if (bucket === 'd30') return tx('home.age1');
    if (bucket === 'd60') return tx('home.age2');
    if (bucket === 'd90') return tx('home.age3');
    return tx('home.ageUnknown');
  };

  return (
    <section className="qy-surface qy-stack" data-testid="home-aging">
      <div className="qy-card-head">
        <h2 className="qy-card-head__title">{tx('home.agingTitle')}</h2>
      </div>
      <p className="qy-caption">{tx('home.agingNote')}</p>
      {rows.length === 0 ? (
        <p className="qy-hollow__body">{tx('home.agingNone')}</p>
      ) : (
        <table className="qy-aging">
          <thead>
            <tr>
              <th scope="col">{tx('home.agingColPeriod')}</th>
              <th scope="col">{partyColumn}</th>
              <th scope="col">{tx('home.agingColAmount')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.bucket + row.currency} data-testid="aging-row">
                <td>{label(row.bucket)}</td>
                <td>{String(row.count)}</td>
                <td className="num">
                  {/* The currency is on every row: two currencies are never added together, so a bare figure
                      would leave the reader guessing which one it is. */}
                  <span className="qy-aging__currency">{currencyLabel(row.currency)}</span>{' '}
                  {formatIn(row.currency, row.total)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.some((row) => row.bucket === 'unknown') ? (
        <p className="qy-caption">{tx('home.ageUnknownNote')}</p>
      ) : null}
    </section>
  );
}
