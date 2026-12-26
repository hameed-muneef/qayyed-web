import { describe, expect, it } from 'vitest';
import { planBatchIds } from './batchSave';
import { upsertCashRow, type CashRow } from './store';
import { minor, type Minor } from '../../domain/money';

/**
 * The pieces every money-writing path shares: a row is put in by id, a retry reuses the ids it minted, and the
 * durable answer comes from the storage edge. The entry sheet and the voice batch both go through these, so this
 * covers the voice path's rules without a browser and without inducing a real storage failure.
 */

function row(id: string, amountMinor: Minor): CashRow {
  return {
    id,
    kind: 'INCOME',
    category: 'مبيعات',
    currency: 'YER',
    amountMinor,
    dateIso: '2026-12-26',
    note: null,
    party: null,
    method: 'cash',
    cancelled: false,
    cancelledAt: null,
  };
}

describe('a save that can be retried', () => {
  it('replaces the row it already wrote instead of adding a second one', () => {
    const first = upsertCashRow([], row('r1', minor(500)));
    expect(first).toHaveLength(1);

    const retried = upsertCashRow(first, row('r1', minor(500)));
    expect(retried).toHaveLength(1);
    expect(retried[0]?.id).toBe('r1');
  });

  it('keeps other rows untouched when a retry replaces its own', () => {
    const book = upsertCashRow(upsertCashRow([], row('r1', minor(500))), row('r2', minor(700)));
    const retried = upsertCashRow(book, row('r1', minor(900)));

    expect(retried).toHaveLength(2);
    expect(retried.map((r) => r.amountMinor)).toEqual([900, 700]);
  });

  it('mints the batch ids once, so a retried batch cannot duplicate its rows', () => {
    let minted = 0;
    const mint = (): string => {
      minted += 1;
      return 'id-' + String(minted);
    };

    const first = planBatchIds([], 3, mint);
    expect(first).toHaveLength(3);
    expect(minted).toBe(3);

    const retried = planBatchIds(first, 3, mint);
    expect(retried).toEqual(first);
    expect(minted).toBe(3);

    // A batch of a different length is a different batch.
    const changed = planBatchIds(first, 2, mint);
    expect(changed).toHaveLength(2);
    expect(minted).toBe(5);
  });
});
