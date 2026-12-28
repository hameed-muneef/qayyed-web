/**
 * What the phone is asked to hold: the daily reminder and every custom one, with the moment they fire.
 *
 * These are the cases a merchant would notice: the daily reminder is the next occurrence and not one in the past, a
 * one-off that has already passed is not scheduled (an alarm for the past either fires at once or never), a repeating
 * one moves forward, and a completed reminder is gone.
 */
import { describe, expect, it } from 'vitest';
import { DAILY_REMINDER_KEY, planReminderNotifications } from './reminderPlan';
import type { CustomReminder } from './reminders';

const NOW = new Date(2026, 11, 27, 9, 30, 0, 0).getTime(); // 27 Dec 2026, 09:30 local
const TODAY = '2026-12-27';

function custom(over: Partial<CustomReminder> = {}): CustomReminder {
  return {
    id: 'r1',
    title: 'سداد فاتورة المورد',
    dueDateIso: TODAY,
    dueTime: '10:00',
    repeat: 'none',
    note: null,
    doneAtIso: null,
    ...over,
  };
}

describe('the plan the phone is given', () => {
  it('schedules the daily reminder at the stated minute, every day', () => {
    const plan = planReminderNotifications({
      enabled: true,
      time: '10:00',
      custom: [],
      nowMs: NOW,
      todayIso: TODAY,
    });
    expect(plan).toHaveLength(1);
    expect(plan[0]!.key).toBe(DAILY_REMINDER_KEY);
    expect(plan[0]!.every).toBe('day');
    expect(new Date(plan[0]!.atMs).getHours()).toBe(10);
    expect(new Date(plan[0]!.atMs).getDate()).toBe(27);
  });

  it('moves a daily time that has already passed to tomorrow', () => {
    const plan = planReminderNotifications({
      enabled: true,
      time: '08:00',
      custom: [],
      nowMs: NOW,
      todayIso: TODAY,
    });
    expect(new Date(plan[0]!.atMs).getDate()).toBe(28);
  });

  it('schedules nothing when the daily reminder is off', () => {
    expect(
      planReminderNotifications({ enabled: false, time: '10:00', custom: [], nowMs: NOW, todayIso: TODAY }),
    ).toEqual([]);
  });

  it('schedules a custom reminder once, at its own moment', () => {
    const plan = planReminderNotifications({
      enabled: false,
      time: '10:00',
      custom: [custom()],
      nowMs: NOW,
      todayIso: TODAY,
    });
    expect(plan).toHaveLength(1);
    expect(plan[0]!.key).toBe('custom:r1');
    expect(plan[0]!.every).toBeNull();
    expect(plan[0]!.title).toContain('سداد فاتورة المورد');
  });

  it('leaves a one-off that has already passed out of the plan', () => {
    const plan = planReminderNotifications({
      enabled: false,
      time: '10:00',
      custom: [custom({ dueTime: '08:00' })],
      nowMs: NOW,
      todayIso: TODAY,
    });
    expect(plan).toEqual([]);
  });

  it('leaves a completed reminder out, and moves a repeating one forward', () => {
    const done = planReminderNotifications({
      enabled: false,
      time: '10:00',
      custom: [custom({ doneAtIso: TODAY })],
      nowMs: NOW,
      todayIso: TODAY,
    });
    expect(done).toEqual([]);

    const weekly = planReminderNotifications({
      enabled: false,
      time: '10:00',
      custom: [custom({ dueDateIso: '2026-12-20', repeat: 'weekly' })],
      nowMs: NOW,
      todayIso: TODAY,
    });
    expect(weekly).toHaveLength(1);
    expect(weekly[0]!.every).toBe('week');
    expect(weekly[0]!.atMs).toBeGreaterThan(NOW);
  });

  it('keeps a reminder note as the body, and falls back to the title', () => {
    const withNote = planReminderNotifications({
      enabled: false,
      time: '10:00',
      custom: [custom({ note: 'اتصل قبل ما تروح' })],
      nowMs: NOW,
      todayIso: TODAY,
    });
    expect(withNote[0]!.body).toBe('اتصل قبل ما تروح');
    const without = planReminderNotifications({
      enabled: false,
      time: '10:00',
      custom: [custom()],
      nowMs: NOW,
      todayIso: TODAY,
    });
    expect(without[0]!.body).toBe('سداد فاتورة المورد');
  });
});
