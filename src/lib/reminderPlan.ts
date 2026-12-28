/**
 * What the phone should be holding, built from the app's own reminder state.
 *
 * The reminders screen owns the settings; the phone's alarm manager owns the timing. This file is the one place the two
 * meet: it turns the daily reminder and every custom reminder into the notifications to hand the OS, and it is pure, so
 * what will be scheduled can be read and tested without a device.
 *
 * Nothing here reads or writes storage, and nothing here talks to the platform: `deviceNotifications.ts` does that.
 */

import type { CustomReminder } from './reminders';

/** A notification the OS should hold: what to say, when to say it, and whether it comes back. */
export interface PlannedNotification {
  /** Stable across runs, so the same reminder always replaces itself instead of stacking up. */
  readonly key: string;
  readonly title: string;
  readonly body: string;
  /** The next fire, in epoch milliseconds. */
  readonly atMs: number;
  /** How it repeats, or null for once. */
  readonly every: 'day' | 'week' | 'month' | null;
}

/** The daily reminder's key: there is one of it, and it is never a custom reminder's. */
export const DAILY_REMINDER_KEY = 'daily';

const DAILY_TITLE = 'قيّد — تذكير اليوم';
const DAILY_BODY = 'راجع الصندوق والديون والمستحقات قبل ما تقفل اليوم.';
const CUSTOM_TITLE_PREFIX = 'قيّد — ';

function clockMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (match === null) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** The moment a local date and a local clock time meet, in epoch milliseconds. */
function momentOf(iso: string, hhmm: string): number | null {
  const minutes = clockMinutes(hhmm);
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (minutes === null || parts === null) return null;
  const year = Number(parts[1]);
  const month = Number(parts[2]) - 1;
  const day = Number(parts[3]);
  const at = new Date(year, month, day, Math.floor(minutes / 60), minutes % 60, 0, 0);
  return Number.isNaN(at.getTime()) ? null : at.getTime();
}

function addDaysMs(ms: number, days: number): number {
  const next = new Date(ms);
  next.setDate(next.getDate() + days);
  return next.getTime();
}

function addMonthsMs(ms: number, months: number): number {
  const next = new Date(ms);
  const day = next.getDate();
  next.setDate(1);
  next.setMonth(next.getMonth() + months);
  // The 31st of a month that has 30 days lands on the last day of that month, not on the next month's 1st.
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(day, lastDay));
  return next.getTime();
}

/** A repeating reminder whose moment has passed moves forward to the next one that has not. */
function rollForward(atMs: number, every: 'week' | 'month', nowMs: number): number {
  let next = atMs;
  let guard = 0;
  while (next <= nowMs && guard < 400) {
    next = every === 'week' ? addDaysMs(next, 7) : addMonthsMs(next, 1);
    guard += 1;
  }
  return next;
}

/**
 * The notifications the phone should be holding right now.
 *
 * The daily reminder is a real alarm at the stated minute, repeating every day. A custom reminder is one alarm, unless
 * it repeats weekly or monthly, in which case the OS repeats it. A reminder that is done, or a one-off whose moment has
 * passed, is not scheduled: an alarm for the past would either fire at once or never, and both would be a lie.
 */
export function planReminderNotifications(input: {
  readonly enabled: boolean;
  readonly time: string;
  readonly custom: readonly CustomReminder[];
  readonly nowMs: number;
  readonly todayIso: string;
}): readonly PlannedNotification[] {
  const plan: PlannedNotification[] = [];

  if (input.enabled) {
    const today = momentOf(input.todayIso, input.time);
    if (today !== null) {
      const atMs = today > input.nowMs ? today : addDaysMs(today, 1);
      plan.push({ key: DAILY_REMINDER_KEY, title: DAILY_TITLE, body: DAILY_BODY, atMs, every: 'day' });
    }
  }

  for (const reminder of input.custom) {
    if (reminder.doneAtIso !== null) continue;
    const at = momentOf(reminder.dueDateIso, reminder.dueTime);
    if (at === null) continue;
    const every = reminder.repeat === 'weekly' ? 'week' : reminder.repeat === 'monthly' ? 'month' : null;
    if (every === null) {
      // A one-off in the past is history, not a pending alarm.
      if (at <= input.nowMs) continue;
      plan.push({
        key: 'custom:' + reminder.id,
        title: CUSTOM_TITLE_PREFIX + reminder.title,
        body: reminder.note !== null && reminder.note.trim() !== '' ? reminder.note.trim() : reminder.title,
        atMs: at,
        every: null,
      });
      continue;
    }
    plan.push({
      key: 'custom:' + reminder.id,
      title: CUSTOM_TITLE_PREFIX + reminder.title,
      body: reminder.note !== null && reminder.note.trim() !== '' ? reminder.note.trim() : reminder.title,
      atMs: rollForward(at, every, input.nowMs),
      every,
    });
  }

  return plan;
}
