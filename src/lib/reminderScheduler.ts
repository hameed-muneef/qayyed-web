/**
 * Keeps the phone's alarms in step with the book.
 *
 * One subscription to each store that can change a reminder, one plan, one sync. That is why there is no "schedule on
 * save" call in the reminders screen to forget: turning the daily reminder on, editing its time, adding a custom
 * reminder, completing it or deleting it all write a store, and every write lands here.
 *
 * It also runs once at app start, which is what restores the alarms after the app itself was updated or the phone
 * rebooted while the app was not running.
 */

import { prefsStore } from '../features/settings/store';
import { canScheduleExactAlarm, requestExactAlarmAccess } from './exactAlarm';
import { deviceNotificationsAvailable, syncDeviceReminders } from './deviceNotifications';
import { customRemindersStore, localTodayIso } from './reminders';
import { planReminderNotifications } from './reminderPlan';

let started = false;
let inFlight: Promise<void> | null = null;

/** The plan the book implies right now. Read fresh on every sync: the stores are the source of truth, not a copy. */
export function currentReminderPlan(
  nowMs: number = Date.now(),
): ReturnType<typeof planReminderNotifications> {
  const prefs = prefsStore.get();
  return planReminderNotifications({
    enabled: prefs.reminder.enabled,
    time: prefs.reminder.time,
    custom: customRemindersStore.get(),
    nowMs,
    todayIso: localTodayIso(new Date(nowMs)),
  });
}

/**
 * Hands the book's reminders to the OS. Safe to call as often as anything changes: the sync replaces what was there, so
 * two calls in a row leave one correct set of alarms, not two.
 */
export async function syncReminderNotifications(nowMs: number = Date.now()): Promise<void> {
  if (!deviceNotificationsAvailable()) return;
  if (inFlight !== null) {
    // A sync is already running: let it finish, then run one more with the latest state.
    await inFlight;
  }
  const run = (async () => {
    try {
      const plan = currentReminderPlan(nowMs);
      // Exact when the phone allows it, inexact when it does not, and the access is asked for once reminders exist: the
      // system screen that grants it is the only way to an alarm that lands on the minute.
      let exact = await canScheduleExactAlarm();
      if (!exact && plan.length > 0) exact = await requestExactAlarmAccess();
      await syncDeviceReminders(plan, { exact });
    } catch {
      // Scheduling is never allowed to break a screen: the book already holds the reminder, and the next sync retries.
    }
  })();
  inFlight = run;
  try {
    await run;
  } finally {
    if (inFlight === run) inFlight = null;
  }
}

/**
 * Starts watching the book. Called once when the app opens; a second call does nothing.
 *
 * On a browser this is a no-op: there is no OS alarm to schedule, and the in-app reminder path is unchanged.
 */
export function startReminderScheduler(): void {
  if (started) return;
  started = true;
  if (!deviceNotificationsAvailable()) return;
  const kick = (): void => {
    void syncReminderNotifications();
  };
  prefsStore.subscribe(kick);
  customRemindersStore.subscribe(kick);
  // The first sync is what a phone that just booted, or an app that just updated, needs: the alarms were wiped with the
  // process, and the book is the only place that knows what they were.
  kick();
}

/** For a test or a screen that wants to know what the book says should be scheduled, without touching the OS. */
export function planSummary(): readonly { key: string; atIso: string }[] {
  return currentReminderPlan().map((item) => ({
    key: item.key,
    atIso: new Date(item.atMs).toISOString(),
  }));
}
