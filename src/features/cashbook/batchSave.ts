import { readDraft } from './selectors';
import { commitBatch, type BatchCommitDeps } from './stagedBatch';
import type { CashMethod, CashRow } from './store';

/**
 * The ids a voice batch writes with.
 *
 * A batch can be retried after a refused write, and the retry has to replace the rows it already wrote rather than
 * add a second copy of each. So the ids are minted once for a batch of a given length and reused on the retry; only a
 * batch of a different length is a different batch and gets new ids.
 */
export function planBatchIds(
  previous: readonly string[],
  count: number,
  mint: () => string,
): readonly string[] {
  if (previous.length === count && count > 0) return previous;
  return Array.from({ length: count }, () => mint());
}

export interface VoiceBatchItemInput {
  readonly kind: 'INCOME' | 'EXPENSE';
  readonly amountText: string;
  readonly category: string;
  readonly currency: string;
  readonly method: string;
  readonly dateIso: string;
  readonly partyName: string;
  readonly note: string;
}

export interface VoiceBatchCommitDeps extends BatchCommitDeps {
  /** The day a spoken date is resolved against, so the unit tests and the browser agree. */
  readonly today: string;
}

export type VoiceBatchOutcome =
  | { readonly status: 'committed'; readonly count: number; readonly rows: readonly CashRow[] }
  | { readonly status: 'rejected'; readonly index: number }
  | { readonly status: 'staging-refused'; readonly count: number }
  | { readonly status: 'book-refused'; readonly count: number };

/**
 * Commits a spoken batch through the staged write. Every row is checked before anything is written, so a bad third
 * row cannot leave the first two in the book; the rows are then staged, the book is written once from the book as it
 * is at that moment, and only a device-confirmed book write is called committed.
 *
 * What the caller can say to the merchant: 'committed' means the device has every row. 'staging-refused' and
 * 'book-refused' mean nothing was added to the book, the batch is still here, and the retry uses the same ids.
 */
export async function commitVoiceBatch(
  items: readonly VoiceBatchItemInput[],
  rowIds: readonly string[],
  deps: VoiceBatchCommitDeps,
): Promise<VoiceBatchOutcome> {
  const rows: CashRow[] = [];
  for (const [index, item] of items.entries()) {
    const rowId = rowIds[index];
    if (rowId === undefined) return { status: 'rejected', index };
    const draft = readDraft(
      {
        kind: item.kind,
        amountText: item.amountText,
        currency: item.currency,
        category: item.category,
        party: item.partyName,
        note: item.note,
        dateIso: item.dateIso,
        method: item.method as CashMethod,
        rowId,
      },
      deps.today,
    );
    if (!draft.ok) return { status: 'rejected', index };
    rows.push({
      id: rowId,
      kind: draft.value.kind,
      category: draft.value.category,
      currency: draft.value.currency,
      amountMinor: draft.value.amountMinor,
      dateIso: draft.value.dateIso,
      note: draft.value.note,
      party: draft.value.party,
      method: draft.value.method,
      cancelled: false,
      cancelledAt: null,
    });
  }
  return commitBatch(rows, deps);
}
