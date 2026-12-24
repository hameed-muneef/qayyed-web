/**
 * Scheduled Automatic Encrypted Backup (`.qyb`) store, due-date calculation, and optional
 * File System Access API folder picker (web equivalent of Android SAF) with safe download fallback.
 */

import { defineStore } from '../../lib/storage';

export type BackupCadence = 'off' | 'daily' | 'weekly' | 'monthly';

export interface BackupSchedule {
  readonly cadence: BackupCadence;
  readonly folderName: string | null;
  readonly lastRunAt: number | null;
  readonly nextDueAt: number | null;
  readonly updatedAt: number;
}

export const DEFAULT_BACKUP_SCHEDULE: BackupSchedule = {
  cadence: 'off',
  folderName: null,
  lastRunAt: null,
  nextDueAt: null,
  updatedAt: 0,
};

function isCadence(v: unknown): v is BackupCadence {
  return v === 'off' || v === 'daily' || v === 'weekly' || v === 'monthly';
}

function isBackupSchedule(v: unknown): v is BackupSchedule {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return (
    isCadence(r.cadence) &&
    (r.folderName === null || typeof r.folderName === 'string') &&
    (r.lastRunAt === null || typeof r.lastRunAt === 'number') &&
    (r.nextDueAt === null || typeof r.nextDueAt === 'number') &&
    typeof r.updatedAt === 'number'
  );
}

export const backupScheduleStore = defineStore<BackupSchedule>('qy.backup.schedule', {
  version: 1,
  initial: () => DEFAULT_BACKUP_SCHEDULE,
  validate: isBackupSchedule,
});

const DAY_MS = 24 * 60 * 60 * 1000;

/** Computes the next due epoch ms for a given cadence starting from `fromMs`. */
export function computeNextBackupDue(cadence: BackupCadence, fromMs: number): number | null {
  if (cadence === 'off') return null;
  if (cadence === 'daily') return fromMs + DAY_MS;
  if (cadence === 'weekly') return fromMs + 7 * DAY_MS;
  return fromMs + 30 * DAY_MS;
}

/** True when a scheduled backup is active and due at `now`. */
export function isScheduledBackupDue(schedule: BackupSchedule, now: number): boolean {
  if (schedule.cadence === 'off') return false;
  if (schedule.nextDueAt === null) return true;
  return now >= schedule.nextDueAt;
}

export function setBackupScheduleCadence(cadence: BackupCadence, now: number = Date.now()): BackupSchedule {
  const current = backupScheduleStore.get();
  const base = current.lastRunAt ?? now;
  const next: BackupSchedule = {
    ...current,
    cadence,
    nextDueAt: computeNextBackupDue(cadence, base),
    updatedAt: now,
  };
  backupScheduleStore.set(next);
  return next;
}

export function markScheduledBackupCompleted(now: number = Date.now()): BackupSchedule {
  const current = backupScheduleStore.get();
  const next: BackupSchedule = {
    ...current,
    lastRunAt: now,
    nextDueAt: computeNextBackupDue(current.cadence, now),
    updatedAt: now,
  };
  backupScheduleStore.set(next);
  return next;
}

export interface DirectoryHandleLike {
  readonly name: string;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<{
    createWritable(): Promise<{
      write(data: Blob | Uint8Array<ArrayBuffer>): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
}

let activeDirectoryHandle: DirectoryHandleLike | null = null;

export function getActiveBackupDirectory(): DirectoryHandleLike | null {
  return activeDirectoryHandle;
}

export function isDirectoryPickerSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

export async function pickBackupDirectory(): Promise<
  { readonly ok: true; readonly folderName: string } | { readonly ok: false; readonly reason: string }
> {
  if (!isDirectoryPickerSupported()) {
    return {
      ok: false,
      reason: 'اختيار مجلد مباشر غير مدعوم في هذا المتصفح؛ سيتم حفظ ملف .qyb في مجلد التنزيلات تلقائياً.',
    };
  }
  try {
    const picker = (window as unknown as { showDirectoryPicker: () => Promise<DirectoryHandleLike> })
      .showDirectoryPicker;
    const handle = await picker();
    activeDirectoryHandle = handle;
    const current = backupScheduleStore.get();
    backupScheduleStore.set({ ...current, folderName: handle.name, updatedAt: Date.now() });
    return { ok: true, folderName: handle.name };
  } catch {
    return { ok: false, reason: 'تم إلغاء اختيار المجلد.' };
  }
}

export async function writeBytesToBackupDirectory(
  handle: DirectoryHandleLike,
  bytes: Uint8Array,
  fileName: string,
): Promise<boolean> {
  try {
    const fileHandle = await handle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
    copy.set(bytes);
    await writable.write(copy);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}
