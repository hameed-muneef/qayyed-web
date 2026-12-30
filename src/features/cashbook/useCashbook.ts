import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CashKind, CashItem } from '../../domain/types';
import type { StoreReadState } from '../../lib/storage';
import { todayIso } from '../../lib/dates';
import { newId } from '../../lib/ids';
import { cashbookStore, toCashItem, upsertCashRow, type CashRow } from './store';
import { rememberCurrency } from './currency';
import { mergeFeed, readDraft, type DraftInput, type DraftResult } from './selectors';
import { readLedgerItems, type LedgerRead } from './ledgerRows';
import { closingsStore, recordClosing, reviseClosing, type CloseOutcome, type DailyClosing } from './closing';
import { internalTransfersStore } from './extras';
import { currencyExchangesStore } from './exchange';
import { formatIn } from '../../domain/money';
import { recordAuditEvent } from '../../lib/auditLog';
import { attachReceipt } from './extras';

/** How long the undo offer stands after a cancel. The original app gives the same ten seconds. */
export const UNDO_WINDOW_MS = 10_000;

/**
 * The book as the screen sees it: the typed rows, the ledger's payments mirrored in, what the last read found, the
 * closings, and the writes the screen may make.
 *
 * A write goes through readDraft() first, so a refusal reaches the screen as a field name and nothing half-written
 * is stored. There is no edit: the contract corrects a row by cancelling it and recording a new one. A closing is
 * the same shape of promise: a correction is a new revision with a reason, never an overwrite.
 */
export interface CashbookApi {
  readonly rows: readonly CashRow[];
  /** Typed rows and the ledger's payments, ready for the feed, the filters and the totals. */
  readonly items: readonly CashItem[];
  readonly today: string;
  /** 'absent' is a book nobody has written yet, 'ok' a readable one, 'unreadable' a payload we cannot trust. */
  readonly readState: StoreReadState;
  /** The row whose cancel can still be undone, or null once the window has passed or it was undone. */
  readonly undoableId: string | null;
  /** True when the ledger could not be read at all: its payments are missing from the rows and from every figure. */
  readonly ledgerFailed: boolean;
  readonly closings: readonly DailyClosing[];
  add(input: DraftInput, receiptDataUrl?: string | null): DraftResult;
  cancel(id: string): void;
  undoCancel(): void;
  dismissUndo(): void;
  closeDay(day: string, currency: string, countedText: string, note: string): CloseOutcome;
  reviseDay(day: string, currency: string, countedText: string, note: string, reason: string): CloseOutcome;
}

export function useCashbook(): CashbookApi {
  const [rows, setRows] = useState<readonly CashRow[]>(() => cashbookStore.get());
  const [readState, setReadState] = useState<StoreReadState>(() => cashbookStore.readState());
  const [closings, setClosings] = useState<readonly DailyClosing[]>(() => closingsStore.get());
  const [ledger, setLedger] = useState<LedgerRead>(() => readLedgerItems());
  const [undoableId, setUndoableId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sync = useCallback(() => {
    setRows(cashbookStore.get());
    setReadState(cashbookStore.readState());
    setLedger(readLedgerItems());
  }, []);

  useEffect(() => {
    const unsubscribe = cashbookStore.subscribe(sync);
    sync();
    return unsubscribe;
  }, [sync]);

  useEffect(() => {
    const unsubscribe = closingsStore.subscribe(() => setClosings(closingsStore.get()));
    setClosings(closingsStore.get());
    return unsubscribe;
  }, []);

  /**
   * The ledger's rows, re-read when this tab comes back into view.
   *
   * The contract gives this folder no subscription to the debts store (only its selectors), so a payment recorded
   * in the debts screen is picked up when the cashbook mounts again or when the window is focused. A stale list
   * would be a stale figure, so the read is repeated rather than cached across a focus change.
   */
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const refresh = () => setLedger(readLedgerItems());
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const today = todayIso();

  const items = useMemo(() => mergeFeed(rows.map(toCashItem), ledger.items), [rows, ledger]);

  /**
   * Records one row. The caller may pass the id it wants the row to have (input.rowId): a screen that may have to
   * retry after a refused write mints that id once and passes it again, and upsertCashRow then replaces the row
   * instead of adding a second one. Without an id the row gets a fresh one, which is what every other caller wants.
   */
  const add = useCallback((input: DraftInput, receiptDataUrl?: string | null): DraftResult => {
    const result = readDraft(input, todayIso());
    if (!result.ok) return result;
    // The row keeps the id the caller gave it, so a save that is retried after a refused write replaces the row
    // instead of leaving the merchant with two of the same entry.
    const id = input.rowId ?? newId();
    cashbookStore.update((current) =>
      upsertCashRow(current, {
        id,
        kind: result.value.kind,
        category: result.value.category,
        currency: result.value.currency,
        amountMinor: result.value.amountMinor,
        dateIso: result.value.dateIso,
        note: result.value.note,
        party: result.value.party,
        method: result.value.method,
        cancelled: false,
        cancelledAt: null,
      }),
    );
    if (receiptDataUrl !== undefined && receiptDataUrl !== null && receiptDataUrl !== '') {
      attachReceipt(id, receiptDataUrl);
    }
    recordAuditEvent({
      area: 'cashbook',
      action: 'CREATE',
      entityId: id,
      summary:
        (result.value.kind === 'INCOME' ? 'إضافة دخل' : 'تسجيل مصروف') +
        ': ' +
        formatIn(result.value.currency, result.value.amountMinor) +
        ' ' +
        result.value.currency +
        ' (' +
        result.value.category +
        ')',
      after: JSON.stringify({
        kind: result.value.kind,
        amountMinor: result.value.amountMinor,
        currency: result.value.currency,
        category: result.value.category,
      }),
    });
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
      const target = cashbookStore.get().find((row) => row.id === id && !row.cancelled);
      cashbookStore.update((current) =>
        current.map((row) =>
          row.id === id && !row.cancelled ? { ...row, cancelled: true, cancelledAt: Date.now() } : row,
        ),
      );
      if (target !== undefined) {
        recordAuditEvent({
          area: 'cashbook',
          action: 'CANCEL',
          entityId: id,
          summary:
            'إلغاء حركة صندوق: ' +
            formatIn(target.currency, target.amountMinor) +
            ' ' +
            target.currency +
            ' (' +
            target.category +
            ')',
          before: JSON.stringify({
            kind: target.kind,
            amountMinor: target.amountMinor,
            currency: target.currency,
            category: target.category,
          }),
          after: 'ملغي',
        });
      }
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
      const target = cashbookStore.get().find((row) => row.id === current);
      cashbookStore.update((rows2) =>
        rows2.map((row) => (row.id === current ? { ...row, cancelled: false, cancelledAt: null } : row)),
      );
      if (target !== undefined) {
        recordAuditEvent({
          area: 'cashbook',
          action: 'UPDATE',
          entityId: current,
          summary: 'التراجع عن إلغاء حركة صندوق (' + target.category + ')',
          before: 'ملغي',
          after: 'نشط',
        });
      }
      return null;
    });
    clearTimer();
  }, [clearTimer]);

  const dismissUndo = useCallback(() => {
    clearTimer();
    setUndoableId(null);
  }, [clearTimer]);

  /**
   * Closing a day on figures the app could not read would be a closing on a zero it invented, so an unreadable book
   * refuses the closing the same way it refuses the ordinary save.
   */
  const closeDay = useCallback(
    (day: string, currency: string, countedText: string, note: string): CloseOutcome => {
      if (cashbookStore.readState() === 'unreadable') return { ok: false, reason: 'unreadable' };
      // A ledger that cannot be read is a day's payments missing from the expected figure, so no day is closed.
      if (ledger.failed) return { ok: false, reason: 'ledger' };
      // The drawer's expected figure includes the day's transfers: the saved revision must be the one on screen.
      return recordClosing({
        day,
        currency,
        countedText,
        note,
        items,
        today: todayIso(),
        transfers: internalTransfersStore.get(),
        exchanges: currencyExchangesStore.get(),
      });
    },
    [items, ledger.failed],
  );

  const reviseDay = useCallback(
    (day: string, currency: string, countedText: string, note: string, reason: string): CloseOutcome => {
      if (cashbookStore.readState() === 'unreadable') return { ok: false, reason: 'unreadable' };
      if (ledger.failed) return { ok: false, reason: 'ledger' };
      return reviseClosing({
        day,
        currency,
        countedText,
        note,
        reason,
        items,
        today: todayIso(),
        transfers: internalTransfersStore.get(),
        exchanges: currencyExchangesStore.get(),
      });
    },
    [items, ledger.failed],
  );

  return {
    rows,
    items,
    today,
    readState,
    undoableId,
    ledgerFailed: ledger.failed,
    closings,
    add,
    cancel,
    undoCancel,
    dismissUndo,
    closeDay,
    reviseDay,
  };
}

export type { CashKind };
