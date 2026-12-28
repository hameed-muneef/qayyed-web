/**
 * Smart Daily & Custom Reminders Manager ("التذكيرات والتنبيهات").
 *
 * Clean default view: Daily toggle + Time + Save & Test.
 * Granular notification scenarios and custom scheduled reminders sit in tidy collapsible drawers
 * so the screen stays calm and easy to understand while preserving every practical scenario.
 */

import { Bell, BellRing, CalendarPlus, CheckCircle2, ChevronDown, Play, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { todayIso } from '../../../lib/dates';
import {
  deviceNotificationsAvailable,
  devicePermission,
  pendingReminderKeys,
  requestDevicePermission,
} from '../../../lib/deviceNotifications';
import { syncReminderNotifications } from '../../../lib/reminderScheduler';
import {
  addCustomReminder,
  completeCustomReminder,
  customRemindersStore,
  fireBrowserNotification,
  getNotificationPermission,
  reminderConfigStore,
  reminderRuntimeStore,
  removeCustomReminder,
  requestNotificationPermission,
  type CustomReminderRepeat,
  type NotificationPermissionState,
  type ReminderChannels,
  type ReminderLeadDays,
} from '../../../lib/reminders';
import { Button, CheckboxField, MessageLine, Section, TextField, type Message } from '../fields';
import { clockLabel } from '../format';
import { useStored } from '../hooks';
import { checkReminderTime } from '../rules';
import { prefsStore } from '../store';
import { refusal, s } from '../strings';

const REPEAT_LABEL: Record<CustomReminderRepeat, string> = {
  none: 'مرة واحدة',
  weekly: 'أسبوعي',
  monthly: 'شهري',
};

export function ReminderSection() {
  const [prefs, writePrefs] = useStored(prefsStore);
  const [config, writeConfig] = useStored(reminderConfigStore);
  const [customList] = useStored(customRemindersStore);

  const [enabled, setEnabled] = useState(prefs.reminder.enabled);
  const [time, setTime] = useState(prefs.reminder.time);
  const [message, setMessage] = useState<Message | null>(null);
  const [perm, setPerm] = useState<NotificationPermissionState>(() => getNotificationPermission());
  // What the phone says about showing this app's notifications, read on open: a reminders screen that cannot say whether a
  // banner will ever arrive lets a merchant believe his reminder is set when the OS is holding nothing.
  const [devicePerm, setDevicePerm] = useState<'granted' | 'denied' | 'prompt' | 'unsupported' | null>(null);

  const today = todayIso();
  const [customTitle, setCustomTitle] = useState('');
  const [customDate, setCustomDate] = useState(today);
  const [customTime, setCustomTime] = useState('09:00');
  const [customRepeat, setCustomRepeat] = useState<CustomReminderRepeat>('none');
  const [customNote, setCustomNote] = useState('');
  const [customMsg, setCustomMsg] = useState<Message | null>(null);

  useEffect(() => {
    setEnabled(prefs.reminder.enabled);
    setTime(prefs.reminder.time);
    setMessage(null);
  }, [prefs.reminder.enabled, prefs.reminder.time]);

  useEffect(() => {
    if (!deviceNotificationsAvailable()) return;
    let live = true;
    void devicePermission().then((answer) => {
      if (live) setDevicePerm(answer);
    });
    return () => {
      live = false;
    };
  }, []);

  const isBusiness = prefs.mode === 'business';

  const save = async (): Promise<void> => {
    const checked = checkReminderTime(time);
    if (!checked.ok) {
      setMessage({ tone: 'error', text: refusal[checked.reason] });
      return;
    }
    writePrefs({ ...prefs, reminder: { enabled, time: checked.value } });
    reminderRuntimeStore.update((cur) => ({ ...cur, dismissedDateIso: null, snoozedUntilMs: 0 }));
    setMessage({ tone: 'ok', text: s.reminderSaved });
    if (!deviceNotificationsAvailable()) return;
    // Switching reminders on is the moment to ask Android for POST_NOTIFICATIONS: the alarm will fire either way, but
    // without the permission the phone shows nothing, which is the failure the merchant would blame on the app.
    const before = await devicePermission();
    const next = before === 'prompt' ? await requestDevicePermission() : before;
    setPerm(next === 'granted' ? 'granted' : next === 'denied' ? 'denied' : 'default');
    // The stores above changed, so the scheduler has already picked it up; this call is what makes the screen's own
    // save the moment the alarm exists, rather than the next time the app opens.
    await syncReminderNotifications();
    if (next === 'denied') {
      setMessage({
        tone: 'info',
        text: 'التنبيه محفوظ داخل التطبيق، لكن إشعارات التطبيق محظورة من إعدادات أندرويد — لن يظهر تنبيه على الجهاز حتى تسمح بها.',
      });
    } else {
      // The sentence follows the device, not the intent: it says what is actually scheduled, and if nothing is, it says
      // so instead of promising a notification that will never arrive.
      const scheduled = await pendingReminderKeys();
      setMessage(
        scheduled.length > 0
          ? { tone: 'ok', text: 'تم الحفظ، والتذكير مجدول على جهازك — سيصلك إشعار حتى لو كان التطبيق مغلقاً.' }
          : {
              tone: 'error',
              text: 'حُفظ التذكير داخل التطبيق، لكن ما قدرت أجدول تنبيهاً على الجهاز — سيظهر داخل التطبيق فقط.',
            },
      );
    }
  };

  const askPermission = async (): Promise<void> => {
    // On the phone the OS permission is the one that matters: the WebView's own Notification API can never produce a
    // notification from the app's alarm, so it is not what is asked for here.
    if (deviceNotificationsAvailable()) {
      const answer = await requestDevicePermission();
      setPerm(answer === 'granted' ? 'granted' : answer === 'denied' ? 'denied' : 'default');
      if (answer === 'granted') {
        writeConfig({ ...config, browserNotify: true });
        setMessage({ tone: 'ok', text: 'تم تفعيل إشعارات الجهاز بنجاح.' });
      } else {
        setMessage({
          tone: 'info',
          text: 'إشعارات التطبيق محظورة من إعدادات أندرويد — ستستمر التذكيرات داخل التطبيق، لكن لن يظهر تنبيه على الجهاز.',
        });
      }
      return;
    }
    const next = await requestNotificationPermission();
    setPerm(next);
    if (next === 'granted') {
      writeConfig({ ...config, browserNotify: true });
      setMessage({ tone: 'ok', text: 'تم تفعيل إشعارات الجهاز بنجاح.' });
    } else if (next === 'denied') {
      setMessage({
        tone: 'info',
        text: 'إشعارات المتصفح محظورة من إعداداته — ستستمر التذكيرات بالعمل داخل التطبيق بشكل كامل.',
      });
    } else {
      setMessage({
        tone: 'info',
        text: 'المتصفح الحالي لا يدعم إشعارات النظام — ستصلك التذكيرات مباشرة داخل التطبيق.',
      });
    }
  };

  const testNow = async (): Promise<void> => {
    const title = isBusiness ? 'تذكير تجريبي — قيّد التجاري' : 'تذكير تجريبي — قيّد الشخصي';
    const body = isBusiness
      ? 'نظام التذكير يعمل بنجاح! سيذكّرك بمواعيد التحصيل، الأقساط، جرد الصندوق، والميزانية.'
      : 'نظام التذكير يعمل بنجاح! سيذكّرك بمواعيد الفواتير، الديون، الميزانية، والنسخ الاحتياطي.';
    const sentNative = await fireBrowserNotification(title, body);
    setMessage({
      tone: 'ok',
      text: sentNative
        ? 'تم إرسال إشعار تجريبي إلى جهازك بنجاح.'
        : 'نظام التذكير يعمل — سيظهر التذكير التفاعلي داخل التطبيق تلقائياً عند حلول الموعد.',
    });
  };

  const toggleChannel = (key: keyof ReminderChannels, checked: boolean): void => {
    writeConfig({
      ...config,
      channels: { ...config.channels, [key]: checked },
    });
  };

  const setLeadDays = (days: ReminderLeadDays): void => {
    writeConfig({ ...config, leadDays: days });
  };

  const onAddCustom = (): void => {
    const res = addCustomReminder({
      title: customTitle,
      dueDateIso: customDate,
      dueTime: customTime,
      repeat: customRepeat,
      note: customNote,
    });
    if (!res.ok) {
      setCustomMsg({ tone: 'error', text: res.reason });
      return;
    }
    setCustomTitle('');
    setCustomNote('');
    // The reminder exists in the book either way; whether a banner ever arrives is the phone's answer, and the sentence
    // says it instead of leaving the merchant to find out at the due minute.
    const blocked = devicePerm !== null && devicePerm !== 'granted';
    setCustomMsg({
      tone: blocked ? 'info' : 'ok',
      text: blocked
        ? `تمت إضافة التذكير «${res.value.title}» داخل التطبيق، لكن إشعارات التطبيق محظورة — لن يصل تنبيه على الجهاز حتى تسمح بها من: الإعدادات ← التطبيقات ← قيّد ← الإشعارات.`
        : `تمت إضافة التذكير «${res.value.title}».`,
    });
  };

  const activeCustom = customList
    .filter((item) => item.doneAtIso === null)
    .sort((a, b) => a.dueDateIso.localeCompare(b.dueDateIso) || a.dueTime.localeCompare(b.dueTime));

  const enabledChannelsCount = [
    isBusiness ? config.channels.dailyClosing : false,
    config.channels.debtsAndInstallments,
    config.channels.recurring,
    config.channels.budgets,
    isBusiness ? config.channels.creditLimits : false,
    config.channels.backup,
    config.channels.staleRates,
  ].filter(Boolean).length;

  const written = clockLabel(time);

  return (
    <Section title="التذكيرات والتنبيهات" icon={<Bell size={18} />} testId="settings-reminder">
      <CheckboxField
        label={
          isBusiness
            ? 'تفعيل التذكير اليومي للتحصيل وجرد الصندوق'
            : 'تفعيل التذكير اليومي للمصروفات والالتزامات'
        }
        checked={enabled}
        onChange={setEnabled}
        testId="settings-reminder-enabled"
      />

      <TextField
        label={s.reminderTime}
        value={time}
        onChange={setTime}
        type="time"
        dir="ltr"
        hint={written === '' ? undefined : written}
        testId="settings-reminder-time"
      />

      {devicePerm === null || devicePerm === 'granted' ? null : (
        <div className="qy-notice" data-testid="settings-reminder-permission-state">
          <div>
            {devicePerm === 'denied'
              ? 'إشعارات التطبيق محظورة من إعدادات أندرويد — لن يصل تذكير على الجهاز حتى تسمح بها من: الإعدادات ← التطبيقات ← قيّد ← الإشعارات.'
              : 'لم يُسمح بإشعارات التطبيق بعد — لن يصل تذكير على الجهاز حتى تسمح بها.'}
          </div>
          <Button
            tone="tonal"
            onClick={() => void askPermission()}
            testId="settings-reminder-permission-allow"
          >
            السماح بالإشعارات
          </Button>
        </div>
      )}

      <MessageLine message={message} testId="settings-reminder-message" />

      <div className="qy-inline" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Button tone="primary" onClick={save} testId="settings-reminder-save">
          {s.reminderSave}
        </Button>
        <Button
          tone="tonal"
          icon={<Play size={15} aria-hidden="true" />}
          onClick={() => void testNow()}
          testId="settings-reminder-test"
        >
          تجربة التذكير
        </Button>
        {perm !== 'granted' && perm !== 'unsupported' ? (
          <Button
            tone="tonal"
            icon={<BellRing size={15} aria-hidden="true" />}
            onClick={() => void askPermission()}
            testId="settings-reminder-permission"
          >
            إشعارات الجهاز
          </Button>
        ) : null}
      </div>

      {/* Collapsible Drawer 1: Smart Scenarios & Lead Time */}
      <details className="qy-more__details">
        <summary className="qy-more__details-summary">
          <span>تخصيص أنواع التنبيهات ({enabledChannelsCount} مفعّلة)</span>
          <ChevronDown size={16} className="qy-more__details-chev" aria-hidden="true" />
        </summary>
        <div className="qy-more__details-body">
          <div className="qy-stack" style={{ gap: 8 }}>
            <span className="qy-label">التنبيه المسبق قبل الاستحقاق</span>
            <div className="qy-segmented" role="group" aria-label="التنبيه المسبق قبل الاستحقاق">
              {([1, 3, 7] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  aria-pressed={config.leadDays === days}
                  data-testid={`reminder-lead-${String(days)}`}
                  onClick={() => setLeadDays(days)}
                >
                  {days === 1 ? 'قبل يوم' : `قبل ${String(days)} أيام`}
                </button>
              ))}
            </div>
          </div>

          <CheckboxField
            label="استثناء يوم الجمعة من التذكير اليومي"
            checked={config.skipFriday}
            onChange={(checked) => writeConfig({ ...config, skipFriday: checked })}
            testId="settings-reminder-skip-friday"
          />

          <div
            className="qy-stack"
            style={{ gap: 6, paddingTop: 6, borderTop: '1px solid var(--qy-border)' }}
          >
            <span className="qy-label">السيناريوهات المشمولة</span>
            {isBusiness ? (
              <CheckboxField
                label="إغلاق وجرد الصندوق اليومي"
                checked={config.channels.dailyClosing}
                onChange={(v) => toggleChannel('dailyClosing', v)}
              />
            ) : null}
            <CheckboxField
              label={isBusiness ? 'الديون المتأخرة والمستحقة والأقساط' : 'الديون المستحقة والأقساط القادمة'}
              checked={config.channels.debtsAndInstallments}
              onChange={(v) => toggleChannel('debtsAndInstallments', v)}
            />
            <CheckboxField
              label={
                isBusiness
                  ? 'الالتزامات المتكررة (إيجار، رواتب، فواتير)'
                  : 'الالتزامات المتكررة (إيجار، راتب، فواتير)'
              }
              checked={config.channels.recurring}
              onChange={(v) => toggleChannel('recurring', v)}
            />
            <CheckboxField
              label="تنبيه اقتراب أو تجاوز الميزانية الشهرية"
              checked={config.channels.budgets}
              onChange={(v) => toggleChannel('budgets', v)}
            />
            {isBusiness ? (
              <CheckboxField
                label="تنبيه سقف الائتمان للعملاء"
                checked={config.channels.creditLimits}
                onChange={(v) => toggleChannel('creditLimits', v)}
              />
            ) : null}
            <CheckboxField
              label="تذكير النسخة الاحتياطية (كل 7 أيام)"
              checked={config.channels.backup}
              onChange={(v) => toggleChannel('backup', v)}
            />
            <CheckboxField
              label="تنبيه تحديث أسعار الصرف"
              checked={config.channels.staleRates}
              onChange={(v) => toggleChannel('staleRates', v)}
            />
          </div>
        </div>
      </details>

      {/* Collapsible Drawer 2: Custom Scheduled Reminders */}
      <details className="qy-more__details" open={activeCustom.length > 0}>
        <summary className="qy-more__details-summary">
          <span className="qy-inline" style={{ gap: 6 }}>
            <CalendarPlus size={15} aria-hidden="true" />
            <span>
              تذكيرات مخصصة
              {activeCustom.length > 0 ? ` (${activeCustom.length})` : ''}
            </span>
          </span>
          <ChevronDown size={16} className="qy-more__details-chev" aria-hidden="true" />
        </summary>
        <div className="qy-more__details-body" data-testid="custom-reminders-box">
          <TextField
            label="عنوان التذكير"
            value={customTitle}
            onChange={(v) => {
              setCustomTitle(v);
              setCustomMsg(null);
            }}
            placeholder={
              isBusiness
                ? 'مثال: سداد فاتورة المورد أو تجديد الإيجار'
                : 'مثال: دفع فاتورة الإنترنت أو قسط السيارة'
            }
            maxLength={80}
            testId="custom-reminder-title"
          />

          <div className="qy-grid-2">
            <TextField
              label="التاريخ"
              value={customDate}
              onChange={setCustomDate}
              type="date"
              dir="ltr"
              testId="custom-reminder-date"
            />
            <TextField
              label="الوقت"
              value={customTime}
              onChange={setCustomTime}
              type="time"
              dir="ltr"
              testId="custom-reminder-time"
            />
          </div>

          <div className="qy-segmented" role="group" aria-label="تكرار التذكير">
            {(['none', 'weekly', 'monthly'] as const).map((rep) => (
              <button
                key={rep}
                type="button"
                aria-pressed={customRepeat === rep}
                onClick={() => setCustomRepeat(rep)}
              >
                {REPEAT_LABEL[rep]}
              </button>
            ))}
          </div>

          <TextField
            label="ملاحظة (اختياري)"
            value={customNote}
            onChange={setCustomNote}
            placeholder="تفاصيل إضافية أو مبلغ متوقع"
            maxLength={140}
          />

          <MessageLine message={customMsg} testId="custom-reminder-message" />

          <Button tone="tonal" block onClick={onAddCustom} testId="custom-reminder-add">
            إضافة تذكير مخصص
          </Button>

          {activeCustom.length > 0 ? (
            <div className="qy-stack" style={{ gap: 6 }} data-testid="custom-reminders-list">
              {activeCustom.map((item) => (
                <div key={item.id} className="qy-more__sub-row">
                  <div className="qy-more__sub-row-body">
                    <strong className="qy-more__sub-row-title">{item.title}</strong>
                    <span className="qy-caption">
                      {item.dueDateIso} · {item.dueTime} · {REPEAT_LABEL[item.repeat]}
                      {item.note !== null ? ` · ${item.note}` : ''}
                    </span>
                  </div>
                  <div className="qy-inline" style={{ gap: 4, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="qy-btn qy-btn--tonal qy-btn--sm"
                      onClick={() => completeCustomReminder(item.id, today)}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      <span>تم</span>
                    </button>
                    <button
                      type="button"
                      className="qy-btn qy-btn--ghost qy-btn--sm"
                      aria-label={'حذف ' + item.title}
                      onClick={() => removeCustomReminder(item.id)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </details>
    </Section>
  );
}
