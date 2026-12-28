/**
 * Whether this phone will hold an exact alarm, and the one system screen that grants it.
 *
 * Since Android 12 an exact alarm needs the «Alarms & reminders» special access. It is not a runtime permission and there
 * is no dialog for it: the app can only ask the system whether it holds it, and send the merchant to the settings screen
 * that switches it on. Without it the notification plugin throws when asked for an exact alarm, which is a reminder that
 * silently never exists - so the app checks first and schedules exact only when the answer is yes.
 */

import { registerPlugin } from '@capacitor/core';

interface ExactAlarmBridge {
  canScheduleExact(): Promise<{ granted: boolean }>;
  requestExact(): Promise<{ granted: boolean }>;
}

const ExactAlarm = registerPlugin<ExactAlarmBridge>('ExactAlarm');

/** True when the phone will fire an alarm at the stated minute. A phone with no such concept answers true. */
export async function canScheduleExactAlarm(): Promise<boolean> {
  try {
    const answer = await ExactAlarm.canScheduleExact();
    return answer.granted === true;
  } catch {
    return false;
  }
}

/**
 * Opens the system screen that grants the access, and answers with what the phone says right after. The merchant may not
 * come back from that screen straight away, so the answer is re-read on the next sync too - this is not a one-shot.
 */
export async function requestExactAlarmAccess(): Promise<boolean> {
  try {
    const answer = await ExactAlarm.requestExact();
    return answer.granted === true;
  } catch {
    return false;
  }
}
