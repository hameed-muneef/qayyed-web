/**
 * Live Reminders Engine ("نظام التذكير الذكي والعملي").
 *
 * Covers every practical Personal & Business scenario:
 *  - Scheduled daily reminder with catch-up (fires if opened at/after scheduled time, never misses quietly)
 *  - Friday-skip option for shops closed on Fridays
 *  - Per-channel toggles (daily closing/review, debts & installments, recurring bills, budgets, credit limits, backup, stale FX rates)
 *  - Configurable upcoming lead days (1, 3, or 7 days before due date)
 *  - Custom scheduled financial reminders (one-time, weekly, or monthly) with 1-tap completion & auto-advance
 *  - Snooze (30 min / 1 hour) and Dismiss-for-today state persisted cleanly
 *  - Safe Browser / PWA Service Worker Notification delivery with graceful in-app banner fallback
 */

import { daysBetween, isIsoDate } from './dates';
import { newId } from './ids';
import { defineStore } from './storage';

export type ReminderLeadDays = 1 | 3 | 7;
export type CustomReminderRepeat = 'none' | 'weekly' | 'monthly';

export interface ReminderChannels {
  readonly dailyClosing: boolean;
  readonly debtsAndInstallments: boolean;
  readonly recurring: boolean;
  readonly budgets: boolean;
  readonly creditLimits: boolean;
  readonly backup: boolean;
  readonly staleRates: boolean;
}

export interface ReminderConfig {
  readonly leadDays: ReminderLeadDays;
  readonly skipFriday: boolean;
  readonly browserNotify: boolean;
  readonly channels: ReminderChannels;
}

export const DEFAULT_REMINDER_CONFIG: ReminderConfig = {
  leadDays: 7,
  skipFriday: false,
  browserNotify: true,
  channels: {
    dailyClosing: true,
    debtsAndInstallments: true,
    recurring: true,
    budgets: true,
    creditLimits: true,
    backup: true,
    staleRates: true,
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isReminderConfig(value: unknown): value is ReminderConfig {
  if (!isRecord(value)) return false;
  if (value.leadDays !== 1 && value.leadDays !== 3 && value.leadDays !== 7) return false;
  if (typeof value.skipFriday !== 'boolean') return false;
  if (typeof value.browserNotify !== 'boolean') return false;
  const ch = value.channels;
  if (!isRecord(ch)) return false;
  return (
    typeof ch.dailyClosing === 'boolean' &&
    typeof ch.debtsAndInstallments === 'boolean' &&
    typeof ch.recurring === 'boolean' &&
    typeof ch.budgets === 'boolean' &&
    typeof ch.creditLimits === 'boolean' &&
    typeof ch.backup === 'boolean' &&
    typeof ch.staleRates === 'boolean'
  );
}

export const reminderConfigStore = defineStore<ReminderConfig>('qy.reminders.config', {
  version: 1,
  initial: () => DEFAULT_REMINDER_CONFIG,
  validate: isReminderConfig,
});

export interface CustomReminder {
  readonly id: string;
  readonly title: string;
  readonly dueDateIso: string;
  readonly dueTime: string;
  readonly repeat: CustomReminderRepeat;
  readonly note: string | null;
  readonly doneAtIso: string | null;
}

function isCustomReminder(value: unknown): value is CustomReminder {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.title === 'string' &&
    value.title.trim().length > 0 &&
    typeof value.dueDateIso === 'string' &&
    isIsoDate(value.dueDateIso) &&
    typeof value.dueTime === 'string' &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(value.dueTime) &&
    (value.repeat === 'none' || value.repeat === 'weekly' || value.repeat === 'monthly') &&
    (value.note === null || typeof value.note === 'string') &&
    (value.doneAtIso === null || typeof value.doneAtIso === 'string')
  );
}

export const customRemindersStore = defineStore<readonly CustomReminder[]>('qy.reminders.custom', {
  version: 1,
  initial: () => [],
  validate: (value): value is readonly CustomReminder[] =>
    Array.isArray(value) && value.every(isCustomReminder),
});

export interface ReminderRuntimeState {
  readonly lastBrowserFiredKey: string | null;
  readonly dismissedDateIso: string | null;
  readonly snoozedUntilMs: number;
}

export const EMPTY_REMINDER_RUNTIME: ReminderRuntimeState = {
  lastBrowserFiredKey: null,
  dismissedDateIso: null,
  snoozedUntilMs: 0,
};

function isReminderRuntimeState(value: unknown): value is ReminderRuntimeState {
  if (!isRecord(value)) return false;
  return (
    (value.lastBrowserFiredKey === null || typeof value.lastBrowserFiredKey === 'string') &&
    (value.dismissedDateIso === null || typeof value.dismissedDateIso === 'string') &&
    typeof value.snoozedUntilMs === 'number' &&
    Number.isFinite(value.snoozedUntilMs)
  );
}

export const reminderRuntimeStore = defineStore<ReminderRuntimeState>('qy.reminders.runtime', {
  version: 1,
  initial: () => EMPTY_REMINDER_RUNTIME,
  validate: isReminderRuntimeState,
});

export function addCustomReminder(input: {
  readonly title: string;
  readonly dueDateIso: string;
  readonly dueTime?: string;
  readonly repeat?: CustomReminderRepeat;
  readonly note?: string;
}): { readonly ok: true; readonly value: CustomReminder } | { readonly ok: false; readonly reason: string } {
  const title = input.title.replace(/\s+/g, ' ').trim();
  if (title === '') return { ok: false, reason: 'اكتب عنوان التذكير أولاً.' };
  if (title.length > 80) return { ok: false, reason: 'عنوان التذكير أطول من 80 حرفاً.' };
  if (!isIsoDate(input.dueDateIso)) return { ok: false, reason: 'اختر تاريخاً صحيحاً للتذكير.' };
  const dueTime = (input.dueTime ?? '09:00').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)) {
    return { ok: false, reason: 'صيغة وقت التذكير غير صحيحة (مثال 09:00).' };
  }
  const repeat: CustomReminderRepeat = input.repeat ?? 'none';
  const cleanNote = (input.note ?? '').trim();
  const item: CustomReminder = {
    id: newId(),
    title,
    dueDateIso: input.dueDateIso,
    dueTime,
    repeat,
    note: cleanNote === '' ? null : cleanNote.slice(0, 140),
    doneAtIso: null,
  };
  customRemindersStore.update((current) => [item, ...current]);
  return { ok: true, value: item };
}

function advanceDate(iso: string, repeat: 'weekly' | 'monthly'): string {
  const [y, m, d] = iso.split('-').map((n) => Number.parseInt(n, 10));
  if (repeat === 'weekly') {
    return new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + 7)).toISOString().slice(0, 10);
  }
  const nextMonthIndex = (m ?? 1); // (m - 1) + 1
  const targetYear = (y ?? 2026) + Math.floor(nextMonthIndex / 12);
  const normMonth = ((nextMonthIndex % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, normMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d ?? 1, maxDay);
  return new Date(Date.UTC(targetYear, normMonth, clampedDay)).toISOString().slice(0, 10);
}

/** Completes a custom reminder; repeating reminders automatically roll forward to their next due date. */
export function completeCustomReminder(id: string, todayIso: string): void {
  customRemindersStore.update((current) =>
    current.map((item) => {
      if (item.id !== id) return item;
      if (item.repeat === 'none') {
        return { ...item, doneAtIso: todayIso };
      }
      let nextDue = advanceDate(item.dueDateIso, item.repeat);
      // If the reminder was very overdue, advance until strictly after todayIso.
      let guard = 0;
      while (nextDue <= todayIso && guard < 24) {
        nextDue = advanceDate(nextDue, item.repeat);
        guard += 1;
      }
      return { ...item, dueDateIso: nextDue, doneAtIso: null };
    }),
  );
}

export function removeCustomReminder(id: string): void {
  customRemindersStore.update((current) => current.filter((item) => item.id !== id));
}

export interface DueCustomReminderView {
  readonly reminder: CustomReminder;
  readonly status: 'overdue' | 'today' | 'upcoming';
  readonly daysDiff: number;
}

export function dueCustomReminders(
  all: readonly CustomReminder[],
  todayIso: string,
  leadDays: number = 7,
): readonly DueCustomReminderView[] {
  const out: DueCustomReminderView[] = [];
  for (const item of all) {
    if (item.doneAtIso !== null) continue;
    const diff = daysBetween(todayIso, item.dueDateIso);
    if (diff < 0) {
      out.push({ reminder: item, status: 'overdue', daysDiff: diff });
    } else if (diff === 0) {
      out.push({ reminder: item, status: 'today', daysDiff: 0 });
    } else if (diff <= leadDays) {
      out.push({ reminder: item, status: 'upcoming', daysDiff: diff });
    }
  }
  return out.sort((a, b) => a.daysDiff - b.daysDiff || a.reminder.dueTime.localeCompare(b.reminder.dueTime));
}

export function localClockHHMM(now: Date): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function localTodayIso(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${String(y)}-${m}-${d}`;
}

export interface DailyTriggerCheck {
  readonly enabled: boolean;
  readonly time: string;
  readonly skipFriday: boolean;
  readonly now: Date;
  readonly dismissedDateIso: string | null;
  readonly snoozedUntilMs: number;
}

/**
 * Pure schedule evaluator: returns true when the daily reminder is due right now (or missed earlier today
 * before the app was opened), respecting Friday-skip, snooze, and today's dismissal.
 */
export function shouldFireDailyReminder(input: DailyTriggerCheck): boolean {
  if (!input.enabled) return false;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) return false;
  if (input.skipFriday && input.now.getDay() === 5) return false;
  const nowMs = input.now.getTime();
  if (input.snoozedUntilMs > nowMs) return false;
  const today = localTodayIso(input.now);
  if (input.dismissedDateIso === today) return false;
  return localClockHHMM(input.now) >= input.time;
}

export function snoozeReminder(minutes: number, nowMs: number = Date.now()): void {
  reminderRuntimeStore.update((cur) => ({
    ...cur,
    snoozedUntilMs: nowMs + Math.max(1, minutes) * 60_000,
  }));
}

export function dismissReminderForToday(todayIso: string): void {
  reminderRuntimeStore.update((cur) => ({
    ...cur,
    dismissedDateIso: todayIso,
    snoozedUntilMs: 0,
  }));
}

export function markBrowserReminderFired(key: string): void {
  reminderRuntimeStore.update((cur) => ({
    ...cur,
    lastBrowserFiredKey: key,
  }));
}

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export function getNotificationPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

/**
 * Fires a real system/browser notification via the registered PWA Service Worker when available,
 * falling back cleanly to the Web Notifications API. Never throws in sandboxed iframes.
 */
export async function fireBrowserNotification(title: string, body: string): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 800)),
      ]);
      if (reg !== null && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/icons/icon-192.png',
          badge: '/icons/icon-192.png',
          dir: 'rtl',
          lang: 'ar',
          tag: 'qayyed-daily-reminder',
        });
        return true;
      }
    }
  } catch {
    // Fallback to direct Notification constructor below
  }

  try {
    new Notification(title, {
      body,
      icon: '/icons/icon-192.png',
      dir: 'rtl',
      lang: 'ar',
      tag: 'qayyed-daily-reminder',
    });
    return true;
  } catch {
    return false;
  }
}
