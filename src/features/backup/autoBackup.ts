/**
 * The automatic backup on the phone: a dated `.qyb` file the app writes by itself, in its own documents folder.
 *
 * Why this exists: the merchant's phone is the only copy of his book, and a backup he has to remember is a backup that
 * happens after the day he loses the phone. On Android the app can write to its own documents directory without a
 * picker, so the file is made on open and after a batch of new entries, and the screen can say when the last one was.
 *
 * The file is the same container the manual backup writes (AES-256-GCM chunks, a data key wrapped twice). The wrap
 * that opens it is the recovery key: the app generates one when automatic backup is switched on, shows it once, and
 * keeps it on the device so the next file can be wrapped with the same key. The merchant's password is deliberately
 * NOT kept on the device - a password written next to the book it protects is not a password - so an automatic file is
 * opened with that recovery key, which is the same way back into a manual backup whose password is forgotten.
 *
 * Two refusals, both deliberate:
 *  - a book that cannot be read is not backed up, because a file missing a table looks complete and restores as one;
 *  - a file is written under a temporary name and renamed only when the whole thing is on the disk, so a kill halfway
 *    through leaves no half file that looks like a backup.
 */

import { defineStore } from '../../lib/storage';
import { randomBytes, toBase64 } from './crypto';
import { backupRefusalFor, browserBookStorage, describeBook, readBook, type BookStorage } from './book';
import { BackupRefusal, writeBackup, type BackupPayload } from './container';
import { newRecoveryKey, readRecoveryKey } from './recovery';

export const AUTO_DIR = 'auto';
export const AUTO_PREFIX = 'نسخة-تلقائية-';
export const AUTO_SUFFIX = '.qyb';
/** Five files is a week of openings at the usual rate, and small enough that the merchant's storage never notices. */
export const AUTO_KEEP = 5;
/** A backup is due when this much time has passed since the last one... */
export const AUTO_INTERVAL_HOURS = 12;
/** ...or when this many new rows have been recorded since it. */
export const AUTO_ENTRY_THRESHOLD = 25;

export interface AutoBackupState {
  readonly enabled: boolean;
  /** The recovery key the automatic files are wrapped with, shown to the merchant when it is made. */
  readonly keyText: string | null;
  readonly lastAt: number | null;
  readonly lastFileName: string | null;
  readonly lastBytes: number;
  readonly lastRowCount: number;
  readonly lastError: string | null;
  readonly lastErrorAt: number | null;
  readonly entriesAtLastRun: number;
  readonly updatedAt: number;
}

export const EMPTY_AUTO_STATE: AutoBackupState = {
  enabled: false,
  keyText: null,
  lastAt: null,
  lastFileName: null,
  lastBytes: 0,
  lastRowCount: 0,
  lastError: null,
  lastErrorAt: null,
  entriesAtLastRun: 0,
  updatedAt: 0,
};

function isAutoState(value: unknown): value is AutoBackupState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.enabled === 'boolean' &&
    (row.keyText === null || typeof row.keyText === 'string') &&
    (row.lastAt === null || typeof row.lastAt === 'number') &&
    (row.lastFileName === null || typeof row.lastFileName === 'string') &&
    typeof row.lastBytes === 'number' &&
    typeof row.lastRowCount === 'number' &&
    (row.lastError === null || typeof row.lastError === 'string') &&
    (row.lastErrorAt === null || typeof row.lastErrorAt === 'number') &&
    typeof row.entriesAtLastRun === 'number' &&
    typeof row.updatedAt === 'number'
  );
}

export const autoBackupStore = defineStore<AutoBackupState>('qy.backup.auto', {
  version: 1,
  initial: () => EMPTY_AUTO_STATE,
  validate: isAutoState,
});

export type DueReason = 'off' | 'no-key' | 'first' | 'entries' | 'interval' | 'not-yet';

/** Whether a backup should be written now, and why. Kept out of the writer so the rule is testable on its own. */
export function autoBackupDue(
  state: AutoBackupState,
  input: { readonly now: number; readonly rowCount: number },
): DueReason {
  if (!state.enabled) return 'off';
  if (state.keyText === null) return 'no-key';
  if (state.lastAt === null) return 'first';
  if (input.rowCount - state.entriesAtLastRun >= AUTO_ENTRY_THRESHOLD) return 'entries';
  if (input.now - state.lastAt >= AUTO_INTERVAL_HOURS * 60 * 60 * 1000) return 'interval';
  return 'not-yet';
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

/** `qayyed-auto-2026-12-27-2345.qyb`: ASCII, sortable, and it carries its own date on the merchant's own clock. */
export function autoBackupFileName(now: number): string {
  const at = new Date(now);
  return (
    AUTO_PREFIX +
    String(at.getFullYear()) +
    '-' +
    pad(at.getMonth() + 1) +
    '-' +
    pad(at.getDate()) +
    '-' +
    pad(at.getHours()) +
    pad(at.getMinutes()) +
    AUTO_SUFFIX
  );
}

/** The files to delete so at most `keep` remain: oldest first, and never the newest one. */
export function retentionDeletions(names: readonly string[], keep: number = AUTO_KEEP): readonly string[] {
  const effective = keep < 1 ? 1 : keep;
  const ours = names
    .filter((name) => name.startsWith(AUTO_PREFIX) && name.endsWith(AUTO_SUFFIX))
    .sort((left, right) => left.localeCompare(right));
  const excess = ours.length - effective;
  if (excess <= 0) return [];
  return ours.slice(0, excess);
}

/** The phone's own folder, abstracted so the writer can be tested without a device. */
export interface AutoBackupFs {
  /** Write the whole file or throw: a partial file must never appear under the final name. */
  writeFile(name: string, bytes: Uint8Array): Promise<void>;
  list(): Promise<readonly string[]>;
  remove(name: string): Promise<void>;
  /** The bytes of a file already written, so the screen can hand the newest one to the share sheet. */
  readFile(name: string): Promise<Uint8Array>;
}

export type AutoBackupOutcome =
  | {
      readonly ok: true;
      readonly fileName: string;
      readonly bytes: number;
      readonly rowCount: number;
      readonly deleted: readonly string[];
    }
  | {
      readonly ok: false;
      readonly reason: 'off' | 'no-key' | 'unreadable' | 'empty' | 'write-failed';
      readonly message: string | null;
    };

export const AUTO_REFUSAL = {
  off: 'النسخ التلقائي مغلق على هذا الهاتف.',
  noKey: 'النسخ التلقائي يحتاج مفتاح استعادة أولاً: شغّله مرة واحدة ليُنشئ المفتاح ويعرضه لك.',
  unreadable:
    'لن أكتب نسخة تلقائية ناقصة: بعض جداول الدفتر على هذا الجهاز غير مقروءة، والنسخة الناقصة تبدو كاملة وتُستعاد كاملة. بياناتك ما زالت على الجهاز.',
  empty: 'الدفتر فاضي، ولن أكتب نسخة تلقائية فوق نسخة حقيقية.',
  writeFailed: 'تعذّر كتابة النسخة التلقائية على هذا الجهاز. النسخة السابقة كما هي، ولم أكتب ملفًا نصف مكتمل.',
} as const;

/**
 * Write one automatic backup and prune the old ones.
 *
 * The password that seals the file is random and thrown away: the wrap that opens this file is the recovery key, which
 * is the only way in and is the one the screen shows. Nothing about the merchant's own password is used or stored.
 */
export async function runAutoBackup(input: {
  readonly fs: AutoBackupFs;
  readonly state: AutoBackupState;
  readonly now: number;
  readonly rowCount: number;
  readonly storage?: BookStorage;
  readonly producer?: string;
}): Promise<AutoBackupOutcome> {
  const { state } = input;
  if (!state.enabled) return { ok: false, reason: 'off', message: AUTO_REFUSAL.off };
  if (state.keyText === null) return { ok: false, reason: 'no-key', message: AUTO_REFUSAL.noKey };
  const recovery = await readRecoveryKey(state.keyText);
  if (recovery === null) return { ok: false, reason: 'no-key', message: AUTO_REFUSAL.noKey };

  const storage = input.storage ?? browserBookStorage();
  const book = readBook(storage, input.now);
  const refusal = backupRefusalFor(book);
  if (refusal === 'unreadable') return { ok: false, reason: 'unreadable', message: AUTO_REFUSAL.unreadable };
  if (refusal === 'empty') return { ok: false, reason: 'empty', message: AUTO_REFUSAL.empty };

  const payload: BackupPayload = {
    format: 'qybook/1',
    app: input.producer ?? 'qayyed-web',
    createdAt: input.now,
    business: describeBook(book.stores),
    stores: book.stores,
  };

  const fileName = autoBackupFileName(input.now);
  let bytes: Uint8Array;
  try {
    const written = await writeBackup(payload, {
      password: toBase64(randomBytes(24)),
      recoveryKey: recovery,
      now: input.now,
      producer: input.producer,
    });
    bytes = written.bytes;
  } catch (error) {
    const message = error instanceof BackupRefusal ? error.code : String(error);
    return { ok: false, reason: 'write-failed', message: AUTO_REFUSAL.writeFailed + ' (' + message + ')' };
  }

  try {
    await input.fs.writeFile(fileName, bytes);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: 'write-failed', message: AUTO_REFUSAL.writeFailed + ' (' + detail + ')' };
  }

  // Pruning never fails the backup: the new file is on the disk, and an old file that would not delete is a note, not a
  // lost backup.
  let deleted: readonly string[] = [];
  try {
    deleted = retentionDeletions(await input.fs.list());
    for (const name of deleted) await input.fs.remove(name);
  } catch {
    deleted = [];
  }

  return { ok: true, fileName, bytes: bytes.length, rowCount: book.rowCount, deleted };
}

/** The state after a backup landed, so the screen can say when the last one was. */
export function recordAutoBackup(
  state: AutoBackupState,
  info: {
    readonly fileName: string;
    readonly bytes: number;
    readonly rowCount: number;
    readonly rowCountNow: number;
  },
  now: number,
): AutoBackupState {
  return {
    ...state,
    lastAt: now,
    lastFileName: info.fileName,
    lastBytes: info.bytes,
    lastRowCount: info.rowCount,
    lastError: null,
    lastErrorAt: null,
    entriesAtLastRun: info.rowCountNow,
    updatedAt: now,
  };
}

export function recordAutoError(state: AutoBackupState, message: string, now: number): AutoBackupState {
  return { ...state, lastError: message, lastErrorAt: now, updatedAt: now };
}

/** Switching it on: makes the recovery key once, and keeps its text so the next file is wrapped with the same key. */
export async function enableAutoBackup(
  state: AutoBackupState,
  now: number,
): Promise<{ readonly state: AutoBackupState; readonly keyText: string }> {
  const keyText = state.keyText ?? (await newRecoveryKey()).text;
  return { state: { ...state, enabled: true, keyText, updatedAt: now }, keyText };
}

export function disableAutoBackup(state: AutoBackupState, now: number): AutoBackupState {
  return { ...state, enabled: false, updatedAt: now };
}
