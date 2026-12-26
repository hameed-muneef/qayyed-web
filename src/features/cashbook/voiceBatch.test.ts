import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import { planBatchIds, saveVoiceBatch, type VoiceBatchItemInput } from './batchSave';
import { upsertCashRow, type CashRow } from './store';

/**
 * A spoken batch that the device refuses. Benign and synthetic: the rows are written into an in-memory book by the
 * test's own `add`, and the "device" is a flag, so no real storage failure is induced and no real recording is used.
 *
 * What is pinned is the promise the merchant hears: nothing is announced as saved before the device has the rows,
 * the rows stay in the book so the batch can be retried, and the retry writes the same ids so nothing duplicates.
 */

const ITEMS: readonly VoiceBatchItemInput[] = [
  {
    kind: 'INCOME',
    amountText: '500',
    category: 'مبيعات',
    currency: 'YER',
    method: 'cash',
    dateIso: '2026-12-26',
    partyName: '',
    note: '',
  },
  {
    kind: 'EXPENSE',
    amountText: '200',
    category: 'بضاعة ومخزون',
    currency: 'YER',
    method: 'cash',
    dateIso: '2026-12-26',
    partyName: '',
    note: '',
  },
  {
    kind: 'INCOME',
    amountText: '700',
    category: 'مبيعات',
    currency: 'YER',
    method: 'cash',
    dateIso: '2026-12-26',
    partyName: '',
    note: '',
  },
];

function row(item: VoiceBatchItemInput, id: string): CashRow {
  return {
    id,
    kind: item.kind,
    category: item.category,
    currency: item.currency,
    amountMinor: minor(Number(item.amountText)),
    dateIso: item.dateIso,
    note: null,
    party: null,
    method: 'cash',
    cancelled: false,
    cancelledAt: null,
  };
}

describe('a spoken batch the device refuses', () => {
  it('is not reported as saved, keeps its rows, and retries without duplicating', async () => {
    let book: CashRow[] = [];
    let refused = true;
    const deps = {
      add: (item: VoiceBatchItemInput, rowId: string): boolean => {
        book = upsertCashRow(book, row(item, rowId));
        return true;
      },
      settle: async (): Promise<void> => undefined,
      failure: () => (refused ? new Error('the device refused the write') : null),
    };
    let n = 0;
    const ids = planBatchIds([], ITEMS.length, () => {
      n += 1;
      return 'row-' + String(n);
    });

    const first = await saveVoiceBatch(ITEMS, ids, deps);
    expect(first).toEqual({ status: 'refused', count: 3 });
    // The rows are still in the book, which is what lets the merchant see and retry them.
    expect(book).toHaveLength(3);

    refused = false;
    const retry = await saveVoiceBatch(ITEMS, ids, deps);
    expect(retry).toEqual({ status: 'saved', count: 3 });
    // Same ids, so the retry replaced the rows instead of writing a second set.
    expect(book).toHaveLength(3);
    expect(book.map((r) => r.id)).toEqual(['row-1', 'row-2', 'row-3']);
  });

  it('stops at a row the book itself refuses, before it says anything was saved', async () => {
    const deps = {
      add: (_item: VoiceBatchItemInput, rowId: string): boolean => rowId !== 'row-2',
      settle: async (): Promise<void> => undefined,
      failure: () => null,
    };
    const outcome = await saveVoiceBatch(ITEMS, ['row-1', 'row-2', 'row-3'], deps);
    expect(outcome).toEqual({ status: 'rejected', index: 1 });
  });
});
