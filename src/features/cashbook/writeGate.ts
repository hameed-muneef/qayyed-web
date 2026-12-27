/**
 * The one gate every write to the cashbook goes through.
 *
 * The book lives in SQLite on the phone, where a write is queued and can fail after the screen has already moved on.
 * Four paths used to answer "did that land?" in their own way - the entry sheet, the voice dock, quick add from home,
 * the CSV import - and a fifth (quick add) did not ask at all, which is how «تم حفظ الحركة في الصندوق» could appear
 * in the same tick as a write the device never took.
 *
 * The rule, in one place:
 *   1. a book that could not be read refuses the write outright, so nothing is written over rows we cannot see;
 *   2. the write happens;
 *   3. the gate waits for the device to answer;
 *   4. the gate answers per key, so a movement and its photo can be told apart.
 * Nothing is confirmed to the merchant until this returns ok.
 */
import { settleWrites, writeFailureFor } from '../../lib/storage';
import { cashbookStore } from './store';

export type CashWriteReason = 'saved' | 'unreadable' | 'failed';

export interface CashWriteFailure {
  readonly key: string;
  readonly error: Error;
}

export interface CashWriteOutcome {
  readonly ok: boolean;
  readonly reason: CashWriteReason;
  /** One entry per key that did not reach the device, in the order the caller asked about them. */
  readonly failures: readonly CashWriteFailure[];
  /** The sentence the merchant is shown when the write did not land. Null when it did. */
  readonly refusal: string | null;
}

export const CASH_WRITE_REFUSAL = {
  unreadable:
    'دفتر الصندوق على هذا الجهاز غير مقروء — ما اتسجلش التغيير. حركاتك القديمة ما زالت على الجهاز، ولن أكتب فوقها؛ استعد نسخة احتياطية أولاً.',
  failed: 'ما اتحفظش التغيير على الجهاز. البيانات لسه هنا — جرّب تحفظ تاني.',
} as const;

/**
 * Run a cashbook write and answer whether the device has it.
 *
 * `alsoKeys` are other stores the same action wrote, such as the receipt photo: they are checked separately so the
 * caller can say "the movement is saved, the photo is not" instead of calling the whole thing lost.
 */
export async function commitCashWrite(
  mutate: () => void,
  alsoKeys: readonly string[] = [],
): Promise<CashWriteOutcome> {
  if (cashbookStore.readState() === 'unreadable') {
    return { ok: false, reason: 'unreadable', failures: [], refusal: CASH_WRITE_REFUSAL.unreadable };
  }
  mutate();
  await settleWrites();
  const failures: CashWriteFailure[] = [];
  const bookFailure = writeFailureFor(cashbookStore.key);
  if (bookFailure !== null) failures.push({ key: cashbookStore.key, error: bookFailure });
  for (const key of alsoKeys) {
    if (key === cashbookStore.key) continue;
    const error = writeFailureFor(key);
    if (error !== null) failures.push({ key, error });
  }
  if (failures.length > 0) {
    return { ok: false, reason: 'failed', failures, refusal: CASH_WRITE_REFUSAL.failed };
  }
  return { ok: true, reason: 'saved', failures: [], refusal: null };
}
