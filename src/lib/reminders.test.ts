import { beforeEach, describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import type { Budget, CashItem, LedgerEntry, Party } from '../domain/types';
import { EMPTY_STATE } from '../features/backup/state';
import { computeSmartNotifications } from '../features/home/insightsEngines';
import { createBook, quickSwitchMode, booksRegistryStore } from './books';
import {
  DEFAULT_REMINDER_CONFIG,
  addCustomReminder,
  completeCustomReminder,
  customRemindersStore,
  dismissReminderForToday,
  dueCustomReminders,
  reminderRuntimeStore,
  shouldFireDailyReminder,
  snoozeReminder,
} from './reminders';
import {
  DEFAULT_BOOK_ID,
  activeBookId,
  setActiveBookId,
  setStorageBackend,
  type StorageBackend,
} from './storage';

function makeMemoryBackend(): StorageBackend {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    keys: () => Array.from(map.keys()),
  };
}

describe('Live Reminders Engine & Practical Scenarios', () => {
  beforeEach(() => {
    setStorageBackend(makeMemoryBackend());
    setActiveBookId(DEFAULT_BOOK_ID);
    booksRegistryStore.set([]);
    customRemindersStore.set([]);
    reminderRuntimeStore.set({ lastBrowserFiredKey: null, dismissedDateIso: null, snoozedUntilMs: 0 });
  });

  it('fires daily reminder at or after scheduled time, skips Friday when enabled, and respects snooze & dismissal', () => {
    // Thursday 2026-04-09 08:30 (local)
    const thuMorning = new Date(2026, 3, 9, 8, 30, 0);
    // Before 09:00 -> false
    expect(
      shouldFireDailyReminder({
        enabled: true,
        time: '09:00',
        skipFriday: false,
        now: thuMorning,
        dismissedDateIso: null,
        snoozedUntilMs: 0,
      }),
    ).toBe(false);

    // At/after 08:00 (catch-up when opened at 08:30) -> true
    expect(
      shouldFireDailyReminder({
        enabled: true,
        time: '08:00',
        skipFriday: false,
        now: thuMorning,
        dismissedDateIso: null,
        snoozedUntilMs: 0,
      }),
    ).toBe(true);

    // Friday 2026-04-10 10:00 with skipFriday: true -> false
    const friMorning = new Date(2026, 3, 10, 10, 0, 0);
    expect(
      shouldFireDailyReminder({
        enabled: true,
        time: '08:00',
        skipFriday: true,
        now: friMorning,
        dismissedDateIso: null,
        snoozedUntilMs: 0,
      }),
    ).toBe(false);

    // Snoozed for 60 minutes -> false until snooze passes
    snoozeReminder(60, thuMorning.getTime());
    expect(
      shouldFireDailyReminder({
        enabled: true,
        time: '08:00',
        skipFriday: false,
        now: thuMorning,
        dismissedDateIso: null,
        snoozedUntilMs: reminderRuntimeStore.get().snoozedUntilMs,
      }),
    ).toBe(false);

    // Dismissed for today -> false
    dismissReminderForToday('2026-04-09');
    expect(
      shouldFireDailyReminder({
        enabled: true,
        time: '08:00',
        skipFriday: false,
        now: thuMorning,
        dismissedDateIso: reminderRuntimeStore.get().dismissedDateIso,
        snoozedUntilMs: 0,
      }),
    ).toBe(false);
  });

  it('adds custom reminders and automatically rolls monthly repeating reminders forward across short months', () => {
    const added = addCustomReminder({
      title: 'إيجار المحل',
      dueDateIso: '2026-01-31',
      dueTime: '10:00',
      repeat: 'monthly',
      note: 'تحويل للمالك',
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    const due = dueCustomReminders(customRemindersStore.get(), '2026-01-31', 3);
    expect(due).toHaveLength(1);
    expect(due[0]!.status).toBe('today');

    completeCustomReminder(added.value.id, '2026-01-31');
    const updated = customRemindersStore.get().find((r) => r.id === added.value.id);
    expect(updated?.doneAtIso).toBeNull();
    // Jan 31 + 1 month clamps cleanly to Feb 28, 2026
    expect(updated?.dueDateIso).toBe('2026-02-28');
  });

  it('computes multi-currency closings, upcoming debts, backup, stale FX rates, and custom reminders in Smart Alerts', () => {
    const party: Party = {
      id: 'p1',
      name: 'شركة النور',
      phone: '777123456',
      isCustomer: false,
      isSupplier: true,
      archivedAt: null,
      createdAt: 1,
    };
    const cashItems: CashItem[] = [
      {
        id: 'c1',
        kind: 'INCOME',
        source: 'MANUAL',
        category: 'مبيعات',
        currency: 'SAR',
        amountMinor: minor(50000),
        dateIso: '2026-04-10',
        note: null,
        partyName: null,
        linkedEntryId: null,
        cancelled: false,
        reference: null,
        transactionType: 'cash',
      },
    ];
    const budgets: Budget[] = [
      {
        id: 'b1',
        name: 'ميزانية أبريل',
        currency: 'SAR',
        period: { start: '2026-04-01', end: '2026-04-30' },
        lines: [{ category: 'مشتريات', budgetedMinor: minor(10000), responsible: '', partyId: null }],
      },
    ];
    const entry: LedgerEntry = {
      id: 'e1',
      reference: 'D-000001',
      partyId: 'p1',
      type: 'DEBT',
      side: 'PAYABLE',
      currency: 'SAR',
      amountMinor: minor(20000),
      entryDate: '2026-04-01',
      dueDate: '2026-04-12',
      description: 'فاتورة بضاعة',
      createdAt: 1,
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'owner',
      purpose: '',
    };

    const alerts = computeSmartNotifications({
      mode: 'business',
      today: '2026-04-10',
      viewCurrency: 'YER', // intentionally viewing YER while SAR has closing + upcoming debt
      currencies: ['YER', 'SAR'],
      baseCurrency: 'YER',
      rates: [], // missing SAR rate -> stale FX alert
      cashItems,
      closings: [],
      budgets,
      nearPercent: 80,
      templates: [],
      parties: [party],
      entries: [entry],
      openDebts: [{ entry, allocated: minor(0), remaining: minor(20000), ageDays: 9, overdue: false }],
      creditLimits: {},
      installments: [],
      customReminders: [
        {
          id: 'cr1',
          title: 'تجديد اشتراك الإنترنت',
          dueDateIso: '2026-04-10',
          dueTime: '09:00',
          repeat: 'monthly',
          note: null,
          doneAtIso: null,
        },
      ],
      reminderConfig: DEFAULT_REMINDER_CONFIG,
      backupState: EMPTY_STATE,
      nowMs: Date.parse('2026-04-10T10:00:00Z'),
    });

    const categories = alerts.map((a) => a.category);
    expect(categories).toContain('custom');
    expect(categories).toContain('closing'); // caught SAR closing even when viewing YER!
    expect(categories).toContain('upcoming_debt'); // caught payable debt due in 2 days!
    expect(categories).toContain('fx_rate'); // caught missing SAR exchange rate!
    expect(categories).toContain('backup'); // caught missing first backup!
  });

  it('switches between isolated Personal and Business books in 1 tap without mixing data', () => {
    const baseMeta = {
      name: 'بقالة الأمل',
      mode: 'business' as const,
      country: 'YE',
      currency: 'YER',
      createdAt: 1000,
    };

    // First tap to Personal auto-creates an isolated Personal book
    const toPersonal = quickSwitchMode('personal', baseMeta, 2000);
    expect(toPersonal.changed).toBe(true);
    expect(toPersonal.created).toBe(true);
    expect(toPersonal.mode).toBe('personal');
    expect(activeBookId()).toBe(toPersonal.bookId);
    expect(activeBookId()).not.toBe(DEFAULT_BOOK_ID);

    // Tapping back to Business returns to the existing default Business book without creating duplicates
    const backToBiz = quickSwitchMode(
      'business',
      { name: 'الدفتر الشخصي', mode: 'personal', country: 'YE', currency: 'YER', createdAt: 2000 },
      3000,
    );
    expect(backToBiz.changed).toBe(true);
    expect(backToBiz.created).toBe(false);
    expect(activeBookId()).toBe(DEFAULT_BOOK_ID);

    // Ensure createBook still works alongside quickSwitchMode
    const extra = createBook({ name: 'فرع عدن', mode: 'business', country: 'YE', currency: 'YER' }, 4000);
    expect(extra.ok).toBe(true);
  });
});
