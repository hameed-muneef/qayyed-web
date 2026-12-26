/**
 * A batch of rows, committed to the book in one staged write.
 *
 * A spoken batch can be several rows at once. Writing them one by one into the book means the merchant can end up with
 * a book that holds half a batch, and every total then reads a figure the device may not have. So the batch is staged
 * under its own key first, and the book is only touched once the adapter has confirmed the staged write:
 *
 *   1. stage the rows, wait for the device, and stop if it refused them;
 *   2. build the new book from the book as it is *now*, so a write that happened in between is kept, and write it once;
 *   3. wait again, and only then clear the staged copy and call the batch committed.
 *
 * If step 2 fails, the book is untouched and the staged copy is still there, so the merchant retries the same batch
 * with the same ids. Nothing is written twice and nothing is lost. What this does not claim: that a merge which lands
 * while another screen is writing the same key cannot interleave. That needs the single-writer guarantee the store's
 * queue gives in one tab, and is not verified across two.
 */
import type { CashRow } from './store';
import { upsertCashRow } from './store';

export interface StagedBatch {
  /** The row ids this batch is responsible for, in the order the merchant reviewed them. */
  readonly ids: readonly string[];
  readonly rows: readonly CashRow[];
}

export interface BatchCommitDeps {
  /** Writes the staged copy. */
  readonly writeStaged: (batch: StagedBatch) => void;
  /** Forgets the staged copy, once the book has it. */
  readonly clearStaged: () => void;
  /** The book as it stands right now. */
  readonly readBook: () => readonly CashRow[];
  /** Writes the whole book once. */
  readonly writeBook: (rows: readonly CashRow[]) => void;
  /**
   * Puts the book back to what the device actually has, after a refused book write left the new rows in memory.
   * A refused batch must not move a single total on screen.
   */
  readonly restoreBook: (rows: readonly CashRow[]) => void;
  /** Resolves when the device has taken every write so far. */
  readonly settle: () => Promise<void>;
  /** The failure for one key, or null when its last write landed. */
  readonly failureFor: (key: string) => Error | null;
  readonly bookKey: string;
  readonly stagedKey: string;
}

export type BatchCommitOutcome =
  | { readonly status: 'committed'; readonly count: number; readonly rows: readonly CashRow[] }
  | { readonly status: 'staging-refused'; readonly count: number }
  | { readonly status: 'book-refused'; readonly count: number };

export async function commitBatch(
  rows: readonly CashRow[],
  deps: BatchCommitDeps,
): Promise<BatchCommitOutcome> {
  const batch: StagedBatch = { ids: rows.map((row) => row.id), rows };
  deps.writeStaged(batch);
  await deps.settle();
  if (deps.failureFor(deps.stagedKey) !== null) {
    return { status: 'staging-refused', count: rows.length };
  }

  // Read the book at merge time, so a row written while the batch was staging is not overwritten.
  const before = deps.readBook();
  const merged = rows.reduce<readonly CashRow[]>((book, row) => upsertCashRow(book, row), before);
  deps.writeBook(merged);
  await deps.settle();
  if (deps.failureFor(deps.bookKey) !== null) {
    // The store keeps what it was given even when the device refused it, so the book is put back: the merchant sees
    // the book the device actually has, and the batch stays staged for the retry.
    deps.restoreBook(before);
    await deps.settle();
    return { status: 'book-refused', count: rows.length };
  }

  deps.clearStaged();
  await deps.settle();
  return { status: 'committed', count: rows.length, rows };
}
