import { beforeAll, describe, expect, it } from 'vitest';
import {
  AUTO_KEEP,
  AUTO_PREFIX,
  AUTO_REFUSAL,
  EMPTY_AUTO_STATE,
  autoBackupDue,
  autoBackupFileName,
  retentionDeletions,
  runAutoBackup,
  type AutoBackupFs,
  type AutoBackupState,
} from './autoBackup';
import { readBackup } from './container';
import { newRecoveryKey } from './recovery';
import { memoryBookStorage, type BookStorage } from './book';

/** A folder in memory: the writer is the same code the phone runs, only the disk is different. */
function folder(): AutoBackupFs & { files: Map<string, Uint8Array>; refuseWrite: boolean } {
  const files = new Map<string, Uint8Array>();
  const state = {
    files,
    refuseWrite: false,
    async writeFile(name: string, bytes: Uint8Array): Promise<void> {
      if (state.refuseWrite) throw new Error('no space left on device');
      files.set(name, bytes);
    },
    async list(): Promise<readonly string[]> {
      return [...files.keys()];
    },
    async remove(name: string): Promise<void> {
      files.delete(name);
    },
    async readFile(name: string): Promise<Uint8Array> {
      const bytes = files.get(name);
      if (bytes === undefined) throw new Error('no such file');
      return bytes;
    },
  };
  return state;
}

const STORE = JSON.stringify({ v: 1, data: [{ id: 'a' }, { id: 'b' }] });

function book(rows = 2): BookStorage {
  return memoryBookStorage({
    'qy.cashbook.entries': STORE,
    'qy.settings.business': JSON.stringify({ v: 1, data: { name: 'بقانة البركة', defaultCurrency: 'YER' } }),
    ...(rows > 2 ? { 'qy.debts.parties': JSON.stringify({ v: 1, data: [{ id: 'p1' }] }) } : {}),
  });
}

/**
 * A real recovery key, made the way the app makes one: the key's check bytes are part of it, so a made-up string would
 * be refused and the test would prove nothing about the writer.
 */
let KEY = '';

beforeAll(async () => {
  KEY = (await newRecoveryKey()).text;
});

const enabledState = (): AutoBackupState => ({
  ...EMPTY_AUTO_STATE,
  enabled: true,
  keyText: KEY,
  updatedAt: 1,
});

describe('when an automatic backup is due', () => {
  it('does nothing while it is switched off', () => {
    expect(autoBackupDue(EMPTY_AUTO_STATE, { now: 1, rowCount: 99 })).toBe('off');
  });

  it('wants a key before it writes anything', () => {
    expect(autoBackupDue({ ...EMPTY_AUTO_STATE, enabled: true }, { now: 1, rowCount: 99 })).toBe('no-key');
  });

  it('takes the first one straight away, then waits', () => {
    const first = autoBackupDue(enabledState(), { now: 1_000, rowCount: 10 });
    expect(first).toBe('first');
    const justDone: AutoBackupState = { ...enabledState(), lastAt: 1_000, entriesAtLastRun: 10 };
    expect(autoBackupDue(justDone, { now: 2_000, rowCount: 10 })).toBe('not-yet');
  });

  it('comes back after a batch of new rows', () => {
    const justDone: AutoBackupState = { ...enabledState(), lastAt: 1_000, entriesAtLastRun: 10 };
    expect(autoBackupDue(justDone, { now: 2_000, rowCount: 40 })).toBe('entries');
  });

  it('comes back after half a day', () => {
    const justDone: AutoBackupState = { ...enabledState(), lastAt: 1_000, entriesAtLastRun: 10 };
    expect(autoBackupDue(justDone, { now: 1_000 + 13 * 60 * 60 * 1000, rowCount: 10 })).toBe('interval');
  });
});

describe('the file name and the retention', () => {
  it('carries its own date and sorts oldest first', () => {
    const early = autoBackupFileName(new Date(2026, 11, 27, 9, 5).getTime());
    const late = autoBackupFileName(new Date(2026, 11, 27, 23, 45).getTime());
    expect(early.startsWith(AUTO_PREFIX)).toBe(true);
    expect(early < late).toBe(true);
    expect(late).toContain('2026-12-27');
  });

  it('deletes the oldest and never the newest', () => {
    const names = Array.from({ length: 8 }, (_, index) => autoBackupFileName(1_000 + index * 60_000));
    const deleted = retentionDeletions(names, 5);
    expect(deleted).toHaveLength(3);
    expect(deleted).not.toContain(names[names.length - 1]);
    expect(deleted).toContain(names[0]);
  });

  it('keeps at least the newest even when asked for zero', () => {
    const names = [autoBackupFileName(1_000), autoBackupFileName(2_000)];
    expect(retentionDeletions(names, 0)).toEqual([names[0]]);
  });

  it('ignores files that are not its own', () => {
    expect(retentionDeletions(['qayyed-statement.pdf', 'notes.txt'], 0)).toEqual([]);
  });

  it('leaves five files after a sixth is written', async () => {
    const fs = folder();
    for (let index = 0; index < AUTO_KEEP + 1; index += 1) {
      const now = 1_000 + index * 60_000;
      const outcome = await runAutoBackup({ fs, state: enabledState(), now, rowCount: 2, storage: book() });
      expect(outcome.ok).toBe(true);
    }
    expect([...fs.files.keys()]).toHaveLength(AUTO_KEEP);
  });
});

describe('what the automatic backup refuses', () => {
  it('refuses a book it cannot read, and writes no file', async () => {
    const fs = folder();
    const broken = memoryBookStorage({ 'qy.cashbook.entries': '{not json' });
    const outcome = await runAutoBackup({ fs, state: enabledState(), now: 1, rowCount: 0, storage: broken });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe('unreadable');
      expect(outcome.message).toBe(AUTO_REFUSAL.unreadable);
    }
    expect(fs.files.size).toBe(0);
  });

  it('refuses an empty book rather than overwriting a real one', async () => {
    const fs = folder();
    const outcome = await runAutoBackup({
      fs,
      state: enabledState(),
      now: 1,
      rowCount: 0,
      storage: memoryBookStorage({}),
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toBe('empty');
    expect(fs.files.size).toBe(0);
  });

  it('says so when the file could not be written, and leaves the old files alone', async () => {
    const fs = folder();
    fs.files.set(autoBackupFileName(1_000), new Uint8Array([1, 2, 3]));
    fs.refuseWrite = true;
    const outcome = await runAutoBackup({
      fs,
      state: enabledState(),
      now: 5_000,
      rowCount: 2,
      storage: book(),
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toBe('write-failed');
    expect([...fs.files.keys()]).toEqual([autoBackupFileName(1_000)]);
  });

  it('refuses before the key exists', async () => {
    const fs = folder();
    const outcome = await runAutoBackup({
      fs,
      state: { ...enabledState(), keyText: null },
      now: 1,
      rowCount: 2,
      storage: book(),
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toBe('no-key');
  });
});

describe('the file it writes', () => {
  it('opens with the recovery key the app kept, and holds the whole book', async () => {
    const fs = folder();
    const outcome = await runAutoBackup({
      fs,
      state: enabledState(),
      now: 10_000,
      rowCount: 2,
      storage: book(),
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const bytes = fs.files.get(outcome.fileName);
    expect(bytes).toBeDefined();
    const payload = await readBackup(bytes as Uint8Array, { recoveryKeyText: KEY });
    expect(payload.stores.map((store) => store.key)).toContain('qy.cashbook.entries');
    expect(payload.createdAt).toBe(10_000);
    expect(payload.business?.name).toBe('بقانة البركة');
  });

  it('does not open with a guessed password', async () => {
    const fs = folder();
    const outcome = await runAutoBackup({
      fs,
      state: enabledState(),
      now: 10_000,
      rowCount: 2,
      storage: book(),
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const bytes = fs.files.get(outcome.fileName);
    await expect(readBackup(bytes as Uint8Array, { password: 'the wrong password' })).rejects.toThrow();
  });
});
