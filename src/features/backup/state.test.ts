import { describe, expect, it } from 'vitest';
import { EMPTY_STATE, recordBackup, recordExport, recordRestore, staleness } from './state';

const DAY = 86_400_000;

describe('backup staleness', () => {
  it('says a book has never been backed up', () => {
    expect(staleness(EMPTY_STATE, 1_000)).toEqual({ level: 'never', days: null });
  });

  it('moves from ok to due to overdue as the days pass', () => {
    const state = recordBackup(
      EMPTY_STATE,
      { fileName: 'qayyed.qyb', bytes: 10, storeCount: 2, rowCount: 3 },
      1_000,
    );
    expect(staleness(state, 1_000 + 1 * DAY).level).toBe('ok');
    expect(staleness(state, 1_000 + 4 * DAY).level).toBe('due');
    expect(staleness(state, 1_000 + 9 * DAY)).toEqual({ level: 'overdue', days: 9 });
  });

  it('counts the backups and remembers the last one', () => {
    const once = recordBackup(EMPTY_STATE, { fileName: 'a.qyb', bytes: 10, storeCount: 2, rowCount: 3 }, 5);
    const twice = recordBackup(once, { fileName: 'b.qyb', bytes: 20, storeCount: 3, rowCount: 4 }, 6);
    expect(twice.backups).toBe(2);
    expect(twice.lastFileName).toBe('b.qyb');
    expect(twice.lastBytes).toBe(20);
    expect(twice.lastBackupAt).toBe(6);
  });

  it('records a restore and an export without touching the backup date', () => {
    const state = recordBackup(EMPTY_STATE, { fileName: 'a.qyb', bytes: 1, storeCount: 1, rowCount: 1 }, 5);
    const restored = recordRestore(state, 9);
    const exported = recordExport(restored, 11);
    expect(exported.lastBackupAt).toBe(5);
    expect(exported.lastRestoreAt).toBe(9);
    expect(exported.lastExportAt).toBe(11);
  });
});
