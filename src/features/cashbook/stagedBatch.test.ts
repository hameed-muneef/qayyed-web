import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import { commitBatch, type BatchCommitDeps, type StagedBatch } from './stagedBatch';
import { upsertCashRow, type CashRow } from './store';

/**
 * The staged batch, against a mock adapter. Benign: the "device" is a set of flags, no real write fails, and the book
 * is an array in the test. The fake keeps two books on purpose, because the store does: `shown()` is what the screen
 * reads (memory), `device()` is what actually reached the disk. A refused write leaves them apart, and the batch is
 * only called committed when they agree.
 */

const BOOK_KEY = 'qy.cashbook.entries';
const STAGED_KEY = 'qy.cashbook.stagedBatch';

function row(id: string, amount: number): CashRow {
  return {
    id,
    kind: 'INCOME',
    category: 'مبيعات',
    currency: 'YER',
    amountMinor: minor(amount),
    dateIso: '2026-12-26',
    note: null,
    party: null,
    method: 'cash',
    cancelled: false,
    cancelledAt: null,
  };
}

interface Harness {
  readonly deps: BatchCommitDeps;
  shown(): readonly CashRow[];
  device(): readonly CashRow[];
  staged(): StagedBatch | null;
  bookWrites(): number;
  refuse(key: string, on: boolean): void;
}

function harness(initial: readonly CashRow[] = []): Harness {
  let shown = initial;
  let device = initial;
  let staged: StagedBatch | null = null;
  let writes = 0;
  const refused = new Set<string>();
  const deps: BatchCommitDeps = {
    writeStaged: (batch) => {
      if (!refused.has(STAGED_KEY)) staged = batch;
    },
    clearStaged: () => {
      staged = null;
    },
    readBook: () => shown,
    // The store hands the new rows to memory first and to the device after; a refusal only stops the second.
    writeBook: (rows) => {
      writes += 1;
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
    staged: () => staged,
    bookWrites: () => writes,
    refuse: (key, on) => {
      if (on) refused.add(key);
      else refused.delete(key);
    },
  };
}

describe('committing a batch in one staged write', () => {
  it('puts the whole batch in the book once, and clears the staged copy', async () => {
    const h = harness([row('old', 100)]);
    const outcome = await commitBatch([row('a', 500), row('b', 200)], h.deps);

    expect(outcome.status).toBe('committed');
    expect(outcome.count).toBe(2);
    expect(h.bookWrites()).toBe(1);
    expect(h.shown().map((r) => r.id)).toEqual(['old', 'a', 'b']);
    expect(h.device().map((r) => r.id)).toEqual(['old', 'a', 'b']);
    expect(h.staged()).toBeNull();
  });

  it('writes nothing to the book when the staged write is refused', async () => {
    const h = harness([row('old', 100)]);
    h.refuse(STAGED_KEY, true);
    const outcome = await commitBatch([row('a', 500)], h.deps);

    expect(outcome.status).toBe('staging-refused');
    expect(h.bookWrites()).toBe(0);
    expect(h.shown().map((r) => r.id)).toEqual(['old']);
  });

  it('puts the book back when the book write is refused, and keeps the batch for retry', async () => {
    const h = harness([row('old', 100)]);
    h.refuse(BOOK_KEY, true);
    const first = await commitBatch([row('a', 500), row('b', 200)], h.deps);

    expect(first.status).toBe('book-refused');
    // Nothing on screen moved: the book shows, and the device holds, the row it had before the batch.
    expect(h.shown().map((r) => r.id)).toEqual(['old']);
    expect(h.device().map((r) => r.id)).toEqual(['old']);
    // Still staged, so the retry writes the same rows.
    expect(h.staged()?.ids).toEqual(['a', 'b']);

    h.refuse(BOOK_KEY, false);
    const retry = await commitBatch([row('a', 500), row('b', 200)], h.deps);
    expect(retry.status).toBe('committed');
    expect(h.device().map((r) => r.id)).toEqual(['old', 'a', 'b']);
  });

  it('keeps a row that was written while the batch was staging', async () => {
    const h = harness([row('old', 100)]);
    const deps: BatchCommitDeps = {
      ...h.deps,
      readBook: () => [...h.shown(), row('meanwhile', 300)],
    };
    const outcome = await commitBatch([row('a', 500)], deps);

    expect(outcome.status).toBe('committed');
    expect(h.shown().map((r) => r.id)).toEqual(['old', 'meanwhile', 'a']);
  });

  it('does not duplicate the batch when the same ids are committed twice', async () => {
    const h = harness();
    await commitBatch([row('a', 500)], h.deps);
    await commitBatch([row('a', 500)], h.deps);

    expect(h.shown().map((r) => r.id)).toEqual(['a']);
  });

  it('keeps a row that was already in the book when the batch replaces its id', async () => {
    const h = harness([row('a', 100)]);
    const outcome = await commitBatch([row('a', 900)], h.deps);

    expect(outcome.status).toBe('committed');
    expect(h.shown()).toHaveLength(1);
    expect(h.shown()[0]?.amountMinor).toBe(900);
    expect(upsertCashRow(h.shown(), row('a', 900))).toHaveLength(1);
  });
});
