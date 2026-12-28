/**
 * The phone's own alarm clock, for reminders that have to arrive while the app is not running.
 *
 * A reminder that only exists inside the open page is not a reminder: the merchant closes the app and the day goes by.
 * This module hands the plan (`reminderPlan.ts`) to the OS through Capacitor's local-notifications plugin, which schedules
 * with AlarmManager and shows the notification from its own receiver - no page, no WebView, no app process needed.
 *
 * The rules it keeps:
 *  - the app owns every notification it posts, so a sync cancels what it scheduled before and schedules the plan again;
 *    that makes "create", "edit", "delete" and "restore after a reboot" the same operation, not four.
 *  - a browser has no OS alarm, so on web this reports 'unsupported' and the in-app path stays as it was.
 *  - nothing throws: a refused permission or a plugin that is not there is a reason in words, never a silent no.
 */

import { Capacitor } from '@capacitor/core';
import type { PlannedNotification } from './reminderPlan';

/** The channel the reminders arrive on. Android 8+ drops a notification that names no channel. */
const CHANNEL_ID = 'qayyed-reminders';
const CHANNEL_NAME = 'تذكيرات قيّد';

export type DevicePermission = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface DeviceSyncResult {
  readonly ok: boolean;
  readonly scheduled: number;
  readonly reason: string | null;
}

/**
 * True only when the phone's notification plugin is really there: a page in a browser cannot schedule an OS alarm.
 *
 * Two signals, because the first one answered false on the emulator: the reminder saved and no alarm was registered,
 * which is what `isNativePlatform()` returning false inside the packaged app looks like. The plugin registry is the
 * thing that actually decides whether a schedule can happen, so it is asked as well.
 */
export function deviceNotificationsAvailable(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return true;
    return Capacitor.isPluginAvailable('LocalNotifications');
  } catch {
    return false;
  }
}

/** The plugin, loaded only when the app is really on a phone, so a browser build never touches it. */
type NotificationsApi = (typeof import('@capacitor/local-notifications'))['LocalNotifications'];

/**
 * The plugin, wrapped in a plain object.
 *
 * It must not be returned bare from this async function: Capacitor hands out the plugin as a Proxy whose `then` throws
 * «"LocalNotifications.then()" is not implemented on android», and resolving an async function calls `then` on whatever it
 * returns. That is what the device showed - every schedule attempt died there, which is why a saved reminder never became
 * an alarm. Wrapping it means the runtime sees an ordinary object.
 */
async function plugin(): Promise<{ readonly api: NotificationsApi } | null> {
  try {
    const mod = await import('@capacitor/local-notifications');
    return { api: mod.LocalNotifications };
  } catch {
    return null;
  }
}

/**
 * A stable Android notification id for one of our keys.
 *
 * Android identifies a notification by an int, and the app's reminders have string ids. The same key always produces the
 * same int, so a reminder that is scheduled twice replaces itself instead of appearing twice.
 */
export function notificationIdFor(key: string): number {
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = (Math.imul(hash, 31) + key.charCodeAt(index)) | 0;
  }
  // Android wants a positive int; 0 is allowed but a zero id is easy to confuse with "no id".
  return (Math.abs(hash) % 2_000_000_000) + 1;
}

async function ensureChannel(): Promise<void> {
  const loaded = await plugin();
  if (loaded === null) return;
  const api = loaded.api;
  try {
    await api.createChannel({
      id: CHANNEL_ID,
      name: CHANNEL_NAME,
      description: 'تذكيرات الصندوق والديون والمستحقات',
      importance: 4,
      visibility: 1,
      vibration: true,
    });
  } catch {
    // A channel that already exists with another importance is not an error worth failing a sync over.
  }
}

/** What the OS currently says about showing this app's notifications. */
export async function devicePermission(): Promise<DevicePermission> {
  const loaded = await plugin();
  if (loaded === null) return 'unsupported';
  const api = loaded.api;
  try {
    const status = await api.checkPermissions();
    const display = status.display;
    if (display === 'granted') return 'granted';
    if (display === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'unsupported';
  }
}

/**
 * Asks Android for POST_NOTIFICATIONS - the OS dialog, not the WebView's own Notification API. Called when the merchant
 * turns reminders on, because a permission prompt with no context is the one people refuse.
 */
export async function requestDevicePermission(): Promise<DevicePermission> {
  const loaded = await plugin();
  if (loaded === null) return 'unsupported';
  const api = loaded.api;
  try {
    const status = await api.requestPermissions();
    return status.display === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

/**
 * Hands the plan to the OS, replacing whatever the app had scheduled.
 *
 * Cancel-then-schedule is deliberate: the plan is small and fully known, so this is the one operation that makes an
 * edited reminder move, a deleted one disappear, and a reminder restored after a reboot or an app update sit exactly
 * where the book says it should.
 */
export async function syncDeviceReminders(
  plan: readonly PlannedNotification[],
  options: { readonly exact?: boolean } = {},
): Promise<DeviceSyncResult> {
  const loaded = await plugin();
  const api = loaded === null ? null : loaded.api;
  if (api === null)
    return { ok: false, scheduled: 0, reason: 'الجهاز لا يدعم جدولة التنبيهات من هذا التطبيق.' };

  // The alarm is registered whatever the permission says: Android holds it, and the moment the merchant allows
  // notifications the reminder starts arriving. A permission that is missing is reported in words, never by silently
  // scheduling nothing.
  const permission = await devicePermission();
  const permissionReason = permission === 'denied' ? 'إشعارات التطبيق محظورة من إعدادات أندرويد.' : null;

  try {
    await ensureChannel();
    const pending = await api.getPending();
    const ours = pending.notifications
      .map((notification) => notification.id)
      .filter((id) => Number.isInteger(id));
    if (ours.length > 0) {
      await api.cancel({ notifications: ours.map((id) => ({ id })) });
    }

    if (plan.length === 0) return { ok: true, scheduled: 0, reason: permissionReason };

    await api.schedule({
      notifications: plan.map((item) => ({
        id: notificationIdFor(item.key),
        title: item.title,
        body: item.body,
        channelId: CHANNEL_ID,
        schedule: {
          at: new Date(item.atMs),
          allowWhileIdle: true,
          // Exact when the phone has granted «Alarms & reminders», inexact when it has not: an inexact alarm still
          // arrives with the app closed, it can just drift by a few minutes. Asking for exact without the access throws,
          // and a reminder that never exists is worse than one that is a little late.
          exact: options.exact === true,
          ...(item.every === null ? {} : { every: item.every }),
        },
        extra: { reminderKey: item.key },
      })),
    });
    return { ok: true, scheduled: plan.length, reason: permissionReason };
  } catch (error) {
    return {
      ok: false,
      scheduled: 0,
      reason: 'تعذّرت جدولة التنبيه على الجهاز: ' + (error instanceof Error ? error.message : 'خطأ غير معروف'),
    };
  }
}

/** Cancels one reminder's notification, by the same key it was scheduled with. */
export async function cancelDeviceReminder(key: string): Promise<boolean> {
  const loaded = await plugin();
  if (loaded === null) return false;
  const api = loaded.api;
  try {
    await api.cancel({ notifications: [{ id: notificationIdFor(key) }] });
    return true;
  } catch {
    return false;
  }
}

/** The keys the OS is currently holding for this app, for a screen that wants to show what is really scheduled. */
export async function pendingReminderKeys(): Promise<readonly string[]> {
  const loaded = await plugin();
  if (loaded === null) return [];
  const api = loaded.api;
  try {
    const pending = await api.getPending();
    return pending.notifications
      .map((notification) => (notification.extra as { reminderKey?: unknown } | undefined)?.reminderKey)
      .filter((key): key is string => typeof key === 'string');
  } catch {
    return [];
  }
}
