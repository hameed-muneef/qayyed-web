/**
 * What this device remembers about backups: when the last one was made, how big it was, and how long ago.
 *
 * It lives under qy.backup.state, is part of no book, and is never restored: a backup made on another phone
 * says nothing about this one's last backup. The screen turns this into a warning long before the merchant
 * needs the file.
 */

import { localDaysBetween } from '../../lib/dates';
import { defineStore } from '../../lib/storage';

export interface BackupState {
  readonly lastBackupAt: number | null;
  readonly lastFileName: string | null;
  readonly lastBytes: number;
  readonly lastStoreCount: number;
  readonly lastRowCount: number;
  readonly backups: number;
  readonly lastRestoreAt: number | null;
  readonly lastExportAt: number | null;
}

export const EMPTY_STATE: BackupState = {
  lastBackupAt: null,
  lastFileName: null,
  lastBytes: 0,
  lastStoreCount: 0,
  lastRowCount: 0,
  backups: 0,
  lastRestoreAt: null,
  lastExportAt: null,
};

/** Three days is "worth doing"; a week is "do it now". Both are the merchant's time, not the app's. */
export const DUE_DAYS = 3;
export const OVERDUE_DAYS = 7;

export type StalenessLevel = 'never' | 'ok' | 'due' | 'overdue';

export interface Staleness {
  readonly level: StalenessLevel;
  readonly days: number | null;
}

export function staleness(state: BackupState, now: number): Staleness {
  if (state.lastBackupAt === null) return { level: 'never', days: null };
  // Calendar days in the device's zone, not a raw millisecond difference: a backup taken at 01:49 read as "-1 يوم"
  // the next morning because the difference was measured against a day boundary in UTC.
  const days = Math.max(0, localDaysBetween(state.lastBackupAt, now));
  if (days >= OVERDUE_DAYS) return { level: 'overdue', days };
  if (days >= DUE_DAYS) return { level: 'due', days };
  return { level: 'ok', days };
}

export function recordBackup(
  state: BackupState,
  info: { fileName: string; bytes: number; storeCount: number; rowCount: number },
  now: number,
): BackupState {
  return {
    ...state,
    lastBackupAt: now,
    lastFileName: info.fileName,
    lastBytes: info.bytes,
    lastStoreCount: info.storeCount,
    lastRowCount: info.rowCount,
    backups: state.backups + 1,
  };
}

export function recordRestore(state: BackupState, now: number): BackupState {
  return { ...state, lastRestoreAt: now };
}

export function recordExport(state: BackupState, now: number): BackupState {
  return { ...state, lastExportAt: now };
}

function isState(value: unknown): value is BackupState {
  if (typeof value !== 'object' || value === null) return false;
  const state = value as BackupState;
  return (
    (state.lastBackupAt === null || typeof state.lastBackupAt === 'number') &&
    (state.lastFileName === null || typeof state.lastFileName === 'string') &&
    typeof state.lastBytes === 'number' &&
    typeof state.lastStoreCount === 'number' &&
    typeof state.lastRowCount === 'number' &&
    typeof state.backups === 'number' &&
    (state.lastRestoreAt === null || typeof state.lastRestoreAt === 'number') &&
    (state.lastExportAt === null || typeof state.lastExportAt === 'number')
  );
}

export const backupStateStore = defineStore<BackupState>('qy.backup.state', {
  version: 1,
  initial: () => EMPTY_STATE,
  validate: isState,
});
