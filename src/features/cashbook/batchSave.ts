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

export interface VoiceBatchDeps {
  /** Writes one row with the id it is given. False when the row itself was refused before any write. */
  readonly add: (item: VoiceBatchItemInput, rowId: string) => boolean;
  /** Resolves when the device has taken every write so far. */
  readonly settle: () => Promise<void>;
  /** The error for the book's row key, or null when it landed. */
  readonly failure: () => Error | null;
}

export type VoiceBatchOutcome =
  | { readonly status: 'saved'; readonly count: number }
  | { readonly status: 'refused'; readonly count: number }
  | { readonly status: 'rejected'; readonly index: number };

/**
 * Writes a spoken batch. Nothing is reported as saved until the device has the rows: a refused write comes back as
 * 'refused' with the rows still in the book in memory, so the caller can keep the batch on screen and let the
 * merchant retry with the same ids, which is what stops the retry from duplicating anything.
 */
export async function saveVoiceBatch(
  items: readonly VoiceBatchItemInput[],
  rowIds: readonly string[],
  deps: VoiceBatchDeps,
): Promise<VoiceBatchOutcome> {
  let count = 0;
  for (const [index, item] of items.entries()) {
    const rowId = rowIds[index];
    if (rowId === undefined) return { status: 'rejected', index };
    if (!deps.add(item, rowId)) return { status: 'rejected', index };
    count += 1;
  }
  await deps.settle();
  if (deps.failure() !== null) return { status: 'refused', count };
  return { status: 'saved', count };
}
