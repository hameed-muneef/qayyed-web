import { useCallback, useEffect, useState } from 'react';
import type { CashKind } from '../../domain/types';
import { todayIso } from '../../lib/dates';
import { newId } from '../../lib/ids';
import { cashbookStore, type CashRow } from './store';
import { readDraft, type DraftInput, type DraftResult } from './selectors';

/**
 * The book as the screen sees it: the stored rows, and the three writes the screen may make. A write goes through
 * readDraft() first, so a refusal reaches the screen as a field name and nothing half-written is stored.
 */
export interface CashbookApi {
  readonly rows: readonly CashRow[];
  readonly today: string;
  add(input: DraftInput): DraftResult;
  edit(id: string, input: DraftInput): DraftResult;
  cancel(id: string): void;
}

export function useCashbook(): CashbookApi {
  const [rows, setRows] = useState<readonly CashRow[]>(() => cashbookStore.get());

  useEffect(() => cashbookStore.subscribe((next) => setRows(next)), []);

  const today = todayIso();

  const add = useCallback((input: DraftInput): DraftResult => {
    const result = readDraft(input, todayIso());
    if (!result.ok) return result;
    cashbookStore.update((current) => [
      ...current,
      {
        id: newId(),
        kind: result.value.kind,
        category: result.value.category,
        currency: result.value.currency,
        amountMinor: result.value.amountMinor,
        dateIso: result.value.dateIso,
        note: result.value.note,
        party: result.value.party,
        cancelled: false,
        cancelledAt: null,
      },
    ]);
    return result;
  }, []);

  const edit = useCallback((id: string, input: DraftInput): DraftResult => {
    const result = readDraft(input, todayIso());
    if (!result.ok) return result;
    cashbookStore.update((current) =>
      current.map((row) =>
        row.id === id
          ? {
              ...row,
              kind: result.value.kind,
              category: result.value.category,
              currency: result.value.currency,
              amountMinor: result.value.amountMinor,
              dateIso: result.value.dateIso,
              note: result.value.note,
              party: result.value.party,
            }
          : row,
      ),
    );
    return result;
  }, []);

  /**
   * Cancelling keeps the row: the book is not edited away. The row stops counting toward every total, and it
   * stays on the screen marked as cancelled, which is what the merchant needs to see.
   */
  const cancel = useCallback((id: string) => {
    cashbookStore.update((current) =>
      current.map((row) =>
        row.id === id && !row.cancelled ? { ...row, cancelled: true, cancelledAt: Date.now() } : row,
      ),
    );
  }, []);

  return { rows, today, add, edit, cancel };
}

export type { CashKind };
