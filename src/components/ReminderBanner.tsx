/**
 * Global Live Reminder Watcher & Actionable In-App Banner.
 *
 * Mounted inside AppShell so scheduled daily reminders and timed custom reminders actually fire
 * whether the user is on Home, Cashbook, Debts, Budgets, or Settings:
 *  - Fires a real Browser / PWA Service Worker Notification when permitted (once per day/key).
 *  - Displays a clean, dismissible/snoozable RTL in-app banner summarizing real due alerts across
 *    ALL active currencies so reminders work reliably even when browser notifications are blocked.
 */

import { BellRing, Check, Clock, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from '../app/router';
import { todayIso } from '../lib/dates';
import {
  customRemindersStore,
  dismissReminderForToday,
  fireBrowserNotification,
  localClockHHMM,
  markBrowserReminderFired,
  reminderConfigStore,
  reminderRuntimeStore,
  shouldFireDailyReminder,
  snoozeReminder,
} from '../lib/reminders';
import { activeBookId } from '../lib/storage';
import { backupStateStore } from '../features/backup/state';
import { budgetsStore } from '../features/budgets/store';
import { budgetAlertsStore } from '../features/budgets/helpers';
import { recurringStore } from '../features/cashbook/extras';
import { useCashbook } from '../features/cashbook/useCashbook';
import { installmentsStore } from '../features/debts/installments';
import { openDebts } from '../features/debts/selectors';
import { allocationsStore, entriesStore, partiesStore } from '../features/debts/store';
import { useStored } from '../features/debts/useStored';
import { creditLimitsStore } from '../features/debts/whatsapp';
import { activeDashboardCurrencies } from '../features/home/dashboardHelpers';
import { computeSmartNotifications } from '../features/home/insightsEngines';
import { isUnlocked } from '../features/settings/session';
import { businessStore, prefsStore, ratesStore } from '../features/settings/store';

export function ReminderBanner() {
  const { navigate } = useRouter();
  const prefs = useStored(prefsStore);
  const business = useStored(businessStore);
  const config = useStored(reminderConfigStore);
  const runtime = useStored(reminderRuntimeStore);
  const customReminders = useStored(customRemindersStore);
  const cashbook = useCashbook();
  const budgets = useStored(budgetsStore);
  const alertSettings = useStored(budgetAlertsStore);
  const templates = useStored(recurringStore);
  const parties = useStored(partiesStore);
  const entries = useStored(entriesStore);
  const allocations = useStored(allocationsStore);
  const limits = useStored(creditLimitsStore);
  const installments = useStored(installmentsStore);
  const rates = useStored(ratesStore);
  const backupState = useStored(backupStateStore);

  const [tick, setTick] = useState(() => Date.now());
  const [hiddenInSession, setHiddenInSession] = useState(false);

  // Check every 30s and whenever the tab returns to foreground
  useEffect(() => {
    const bump = (): void => setTick(Date.now());
    const id = window.setInterval(bump, 30_000);
    const onVis = (): void => {
      if (document.visibilityState === 'visible') bump();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const now = useMemo(() => new Date(tick), [tick]);
  const today = todayIso();
  const bookId = activeBookId();

  // Reset per-session hide when book changes or scheduled time changes
  useEffect(() => {
    setHiddenInSession(false);
  }, [bookId, prefs.reminder.time, prefs.reminder.enabled]);

  const fallbackCurrency = business.defaultCurrency !== '' ? business.defaultCurrency : 'YER';

  const alerts = useMemo(() => {
    const currencies = activeDashboardCurrencies({
      cashItems: cashbook.items,
      ledgerEntries: entries,
      budgets,
      fallbackCurrency,
    });
    const open = openDebts(entries, allocations, today);
    return computeSmartNotifications({
      mode: prefs.mode,
      today,
      viewCurrency: fallbackCurrency,
      currencies,
      baseCurrency: fallbackCurrency,
      rates,
      cashItems: cashbook.items,
      closings: cashbook.closings,
      budgets,
      nearPercent: alertSettings.nearPercent,
      templates,
      parties,
      entries,
      openDebts: open,
      creditLimits: limits,
      installments,
      customReminders,
      reminderConfig: config,
      backupState,
      nowMs: tick,
    });
  }, [
    prefs.mode,
    today,
    fallbackCurrency,
    rates,
    cashbook.items,
    cashbook.closings,
    budgets,
    alertSettings.nearPercent,
    templates,
    parties,
    entries,
    allocations,
    limits,
    installments,
    customReminders,
    config,
    backupState,
    tick,
  ]);

  const dailyDue = useMemo(
    () =>
      shouldFireDailyReminder({
        enabled: prefs.reminder.enabled,
        time: prefs.reminder.time,
        skipFriday: config.skipFriday,
        now,
        dismissedDateIso: runtime.dismissedDateIso,
        snoozedUntilMs: runtime.snoozedUntilMs,
      }),
    [
      prefs.reminder.enabled,
      prefs.reminder.time,
      config.skipFriday,
      now,
      runtime.dismissedDateIso,
      runtime.snoozedUntilMs,
    ],
  );

  // Also trigger immediately if a custom reminder is scheduled for today at/before current HH:MM
  const currentHHMM = localClockHHMM(now);
  const dueTimedCustom = useMemo(
    () =>
      customReminders.filter(
        (r) =>
          r.doneAtIso === null &&
          r.dueDateIso === today &&
          r.dueTime <= currentHHMM &&
          runtime.snoozedUntilMs <= tick &&
          runtime.dismissedDateIso !== today,
      ),
    [customReminders, today, currentHHMM, runtime.snoozedUntilMs, runtime.dismissedDateIso, tick],
  );

  const shouldShow =
    !hiddenInSession && (prefs.pin === null || isUnlocked()) && (dailyDue || dueTimedCustom.length > 0);

  const urgentCount = alerts.length;
  const bookLabel =
    business.name.trim() !== ''
      ? business.name.trim()
      : prefs.mode === 'personal'
        ? 'الدفتر الشخصي'
        : 'الدفتر التجاري';

  const summaryTitle =
    dueTimedCustom.length > 0 && !dailyDue
      ? `تذكير مجدول: ${dueTimedCustom[0]!.title}`
      : `تذكير قيّد اليومي (${prefs.reminder.time}) — ${bookLabel}`;

  const summaryBody =
    urgentCount > 0
      ? `لديك ${String(urgentCount)} تنبيهات مستحقة للمراجعة (${alerts[0]!.title}).`
      : prefs.mode === 'business'
        ? 'حساباتك منضبطة اليوم — راجع الصندوق والديون عند نهاية الدوام.'
        : 'مصروفاتك منضبطة اليوم — راجع قيد اليوم أو الميزانية.';

  // Fire real Browser / PWA Notification once per book + date + schedule key
  useEffect(() => {
    if (!shouldShow || !config.browserNotify) return;
    const fireKey = `${bookId}:${today}:${prefs.reminder.time}:${String(dueTimedCustom.length)}`;
    if (runtime.lastBrowserFiredKey === fireKey) return;
    markBrowserReminderFired(fireKey);
    void fireBrowserNotification(summaryTitle, summaryBody);
  }, [
    shouldShow,
    config.browserNotify,
    bookId,
    today,
    prefs.reminder.time,
    dueTimedCustom.length,
    runtime.lastBrowserFiredKey,
    summaryTitle,
    summaryBody,
  ]);

  if (!shouldShow) return null;

  const firstRoute = alerts[0]?.route ?? '/';

  return (
    <aside
      role="region"
      aria-label="تنبيه التذكير اليومي"
      data-testid="live-reminder-banner"
      style={{
        position: 'fixed',
        insetBlockEnd: 'calc(var(--qy-nav-h, 72px) + 12px)',
        insetInlineStart: 12,
        insetInlineEnd: 12,
        maxWidth: 520,
        marginInline: 'auto',
        zIndex: 60,
        borderRadius: 16,
        background: '#ffffff',
        border: '1px solid #cbd5e1',
        boxShadow: '0 12px 32px rgba(30, 58, 95, 0.18)',
        padding: '12px 14px',
        direction: 'rtl',
        color: '#1e3a5f',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0 }}>
          <span
            aria-hidden="true"
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: '#f3e8ff',
              color: '#6d28d9',
              display: 'inline-grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <BellRing size={18} />
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <strong style={{ fontSize: '0.88rem', lineHeight: 1.35, color: '#1e3a5f' }}>
              {summaryTitle}
            </strong>
            <span style={{ fontSize: '0.78rem', lineHeight: 1.45, color: '#475569' }}>{summaryBody}</span>
          </div>
        </div>
        <button
          type="button"
          aria-label="إغلاق التذكير مؤقتاً"
          onClick={() => setHiddenInSession(true)}
          style={{
            border: 'none',
            background: 'transparent',
            color: '#64748b',
            cursor: 'pointer',
            padding: 4,
            borderRadius: 8,
            flexShrink: 0,
          }}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="qy-btn qy-btn--primary qy-btn--sm"
          data-testid="reminder-banner-open"
          onClick={() => {
            setHiddenInSession(true);
            navigate(firstRoute);
          }}
        >
          <span>{urgentCount > 0 ? 'مراجعة التنبيهات' : 'فتح الرئيسية'}</span>
        </button>
        <button
          type="button"
          className="qy-btn qy-btn--tonal qy-btn--sm"
          data-testid="reminder-banner-snooze"
          onClick={() => {
            snoozeReminder(60);
            setHiddenInSession(true);
          }}
        >
          <Clock size={14} aria-hidden="true" />
          <span>تأجيل ساعة</span>
        </button>
        <button
          type="button"
          className="qy-btn qy-btn--ghost qy-btn--sm"
          data-testid="reminder-banner-dismiss"
          onClick={() => {
            dismissReminderForToday(today);
            setHiddenInSession(true);
          }}
        >
          <Check size={14} aria-hidden="true" />
          <span>تمت المراجعة اليوم</span>
        </button>
      </div>
    </aside>
  );
}
