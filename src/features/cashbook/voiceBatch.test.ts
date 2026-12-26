import { describe, expect, it } from 'vitest';
import { minor, parseAmountIn } from '../../domain/money';
import {
  commitVoiceBatch,
  planBatchIds,
  type VoiceBatchCommitDeps,
  type VoiceBatchItemInput,
} from './batchSave';
import type { CashRow } from './store';

/**
 * A spoken batch through the staged write, against a mock adapter. Benign and synthetic: the rows are an array in the
 * test and the "device" is a flag, so no real storage failure is induced and no real recording is used.
 *
 * What is pinned is what the merchant is told: no row reaches the book before the staged copy landed, a refused book
 * write moves no total and keeps the batch, and the retry uses the same ids so nothing duplicates.
 */

const TODAY = '2026-12-26';

const ITEMS: readonly VoiceBatchItemInput[] = [
  {
    kind: 'INCOME',
    amountText: '500',
    category: 'مبيعات',
    currency: 'YER',
    method: 'cash',
    dateIso: TODAY,
    partyName: '',
    note: '',
  },
  {
    kind: 'EXPENSE',
    amountText: '200',
    category: 'بضاعة ومخزون',
    currency: 'YER',
    method: 'cash',
    dateIso: TODAY,
    partyName: '',
    note: '',
  },
];

interface Harness {
  readonly deps: VoiceBatchCommitDeps;
  shown(): readonly CashRow[];
  device(): readonly CashRow[];
  stagedIds(): readonly string[] | null;
  refuse(key: string, on: boolean): void;
}

function harness(initial: readonly CashRow[] = []): Harness {
  const BOOK_KEY = 'qy.cashbook.entries';
  const STAGED_KEY = 'qy.cashbook.stagedBatch';
  let shown = initial;
  let device = initial;
  let staged: readonly string[] | null = null;
  const refused = new Set<string>();
  const deps: VoiceBatchCommitDeps = {
    today: TODAY,
    writeStaged: (batch) => {
      if (!refused.has(STAGED_KEY)) staged = batch.ids;
    },
    clearStaged: () => {
      staged = null;
    },
    readBook: () => shown,
    writeBook: (rows) => {
      shown = rows;
      if (!refused.has(BOOK_KEY)) device = rows;
    },
    restoreBook: (rows) => {
      shown = rows;
    },
    settle: async () => undefined,
    failureFor: (key) => (refused.has(key) ? new Error('refused') : null),
    bookKey: BOOK_KEY,
    stagedKey: STAGED_KEY,
  };
  return {
    deps,
    shown: () => shown,
    device: () => device,
    stagedIds: () => staged,
    refuse: (key, on) => {
      if (on) refused.add(key);
      else refused.delete(key);
    },
  };
}

describe('a spoken batch committed through the staged write', () => {
  it('adds every row once, with the planned ids, and clears the staged copy', async () => {
    const h = harness([{ ...baseRow('old'), amountMinor: minor(100) }]);
    const ids = planBatchIds([], 2, () => 'id');
    const outcome = await commitVoiceBatch(ITEMS, ['row-1', 'row-2'], h.deps);

    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') throw new Error('expected a committed batch');
    expect(outcome.count).toBe(2);
    expect(h.device().map((row) => row.id)).toEqual(['old', 'row-1', 'row-2']);
    // The row carries the amount the currency can hold, not the text that was spoken.
    expect(h.device()[1]?.amountMinor).toBe(parseAmountIn('YER', '500'));
    expect(h.device()[2]?.amountMinor).toBe(parseAmountIn('YER', '200'));
    expect(h.stagedIds()).toBeNull();
    expect(ids).toHaveLength(2);
  });

  it('moves no total while the batch is staging, and none after a refused book write', async () => {
    const h = harness();
    h.refuse('qy.cashbook.entries', true);
    const outcome = await commitVoiceBatch(ITEMS, ['row-1', 'row-2'], h.deps);

    expect(outcome.status).toBe('book-refused');
    // The book the screen reads is the book the device has: empty.
    expect(h.shown()).toHaveLength(0);
    expect(h.device()).toHaveLength(0);
    // And the batch is still here for the retry, under the same ids.
    expect(h.stagedIds()).toEqual(['row-1', 'row-2']);
  });

  it('retries the same batch once with the same ids, without duplicating a row', async () => {
    const h = harness();
    h.refuse('qy.cashbook.entries', true);
    const refused = await commitVoiceBatch(ITEMS, ['row-1', 'row-2'], h.deps);
    expect(refused.status).toBe('book-refused');

    h.refuse('qy.cashbook.entries', false);
    const retry = await commitVoiceBatch(ITEMS, ['row-1', 'row-2'], h.deps);

    expect(retry.status).toBe('committed');
    expect(h.device().map((row) => row.id)).toEqual(['row-1', 'row-2']);
  });

  it('keeps a row that was written while the batch was staging', async () => {
    const h = harness();
    const deps: VoiceBatchCommitDeps = {
      ...h.deps,
      readBook: () => [...h.shown(), baseRow('meanwhile')],
    };
    const outcome = await commitVoiceBatch(ITEMS, ['row-1', 'row-2'], deps);

    expect(outcome.status).toBe('committed');
    expect(h.shown().map((row) => row.id)).toEqual(['meanwhile', 'row-1', 'row-2']);
  });

  it('refuses the whole batch before writing anything when one row cannot be read', async () => {
    const h = harness();
    const bad = [ITEMS[0]!, { ...ITEMS[1]!, amountText: '' }];
    const outcome = await commitVoiceBatch(bad, ['row-1', 'row-2'], h.deps);

    expect(outcome).toEqual({ status: 'rejected', index: 1 });
    expect(h.shown()).toHaveLength(0);
    expect(h.stagedIds()).toBeNull();
  });

  it('refuses a batch whose ids and rows do not line up', async () => {
    const h = harness();
    const outcome = await commitVoiceBatch(ITEMS, ['row-1'], h.deps);

    expect(outcome).toEqual({ status: 'rejected', index: 1 });
    expect(h.shown()).toHaveLength(0);
  });
});

function baseRow(id: string): CashRow {
  return {
    id,
    kind: 'INCOME',
    category: 'مبيعات',
    currency: 'YER',
    amountMinor: minor(100),
    dateIso: TODAY,
    note: null,
    party: null,
    method: 'cash',
    cancelled: false,
    cancelledAt: null,
  };
}
