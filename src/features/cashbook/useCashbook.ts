import { useCallback, useEffect, useRef, useState } from 'react';
import type { CashKind } from '../../domain/types';
import type { StoreReadState } from '../../lib/storage';
import { todayIso } from '../../lib/dates';
import { newId } from '../../lib/ids';
import { cashbookStore, type CashRow } from './store';
import { rememberCurrency } from './currency';
import { readDraft, type DraftInput, type DraftResult } from './selectors';

/** How long the undo offer stands after a cancel. The original app gives the same ten seconds. */
export const UNDO_WINDOW_MS = 10_000;

/**
 * The book as the screen sees it: the stored rows, what the last read found, and the two writes the screen may
 * make. A write goes through readDraft() first, so a refusal reaches the screen as a field name and nothing
 * half-written is stored. There is no edit: the contract corrects a row by cancelling it and recording a new one.
 */
export interface CashbookApi {
  readonly rows: readonly CashRow[];
  readonly today: string;
  /** 'absent' is a book nobody has written yet, 'ok' a readable one, 'unreadable' a payload we cannot trust. */
  readonly readState: StoreReadState;
  /** The row whose cancel can still be undone, or null once the window has passed or it was undone. */
  readonly undoableId: string | null;
  add(input: DraftInput, rows?: readonly CashRow[]): DraftResult;
  cancel(id: string): void;
  undoCancel(): void;
  dismissUndo(): void;
}

export function useCashbook(): CashbookApi {
  const [rows, setRows] = useState<readonly CashRow[]>(() => cashbookStore.get());
  const [readState, setReadState] = useState<StoreReadState>(() => cashbookStore.readState());
  const [undoableId, setUndoableId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sync = useCallback(() => {
    setRows(cashbookStore.get());
    setReadState(cashbookStore.readState());
  }, []);

  useEffect(() => {
    const unsubscribe = cashbookStore.subscribe(sync);
    sync();
    return unsubscribe;
  }, [sync]);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const today = todayIso();

  const add = useCallback((input: DraftInput, existing?: readonly CashRow[]): DraftResult => {
    const result = readDraft(input, todayIso(), { rows: existing ?? cashbookStore.get() });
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
    // The next form opens in this currency: a merchant who works in one currency never picks it again.
    rememberCurrency(result.value.currency);
    return result;
  }, []);

  /**
   * Cancelling keeps the row: the book is not edited away. The row stops counting toward every total at once, and
   * it stays on the screen marked as cancelled, which is what the merchant needs to see. The offer to undo it
   * stands for ten seconds and then goes; the row stays cancelled either way.
   */
  const cancel = useCallback(
    (id: string) => {
      cashbookStore.update((current) =>
        current.map((row) =>
          row.id === id && !row.cancelled ? { ...row, cancelled: true, cancelledAt: Date.now() } : row,
        ),
      );
      clearTimer();
      setUndoableId(id);
      timer.current = setTimeout(() => {
        timer.current = null;
        setUndoableId(null);
      }, UNDO_WINDOW_MS);
    },
    [clearTimer],
  );

  const undoCancel = useCallback(() => {
    setUndoableId((current) => {
      if (current === null) return null;
      cashbookStore.update((rows2) =>
        rows2.map((row) => (row.id === current ? { ...row, cancelled: false, cancelledAt: null } : row)),
      );
      return null;
    });
    clearTimer();
  }, [clearTimer]);

  const dismissUndo = useCallback(() => {
    clearTimer();
    setUndoableId(null);
  }, [clearTimer]);

  return { rows, today, readState, undoableId, add, cancel, undoCancel, dismissUndo };
}

export type { CashKind };
