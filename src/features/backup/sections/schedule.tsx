/**
 * Scheduled Automatic Encrypted Backup (`.qyb`) card inside the Backup screen.
 */

import { isoDayOf } from '../../../lib/dates';
import { CalendarClock, FolderOpen, Play } from 'lucide-react';
import { useState } from 'react';
import { recordAuditEvent } from '../../../lib/auditLog';
import {
  Button,
  MessageLine,
  Note,
  Section,
  SelectField,
  TextField,
  useNow,
  useStored,
  type Message,
} from '../../settings/public';
import { browserBookStorage, describeBook, readBook } from '../book';
import { MIN_PASSWORD, writeBackup, type BackupPayload } from '../container';
import { saveBytes } from '../download';
import {
  backupScheduleStore,
  getActiveBackupDirectory,
  isScheduledBackupDue,
  markScheduledBackupCompleted,
  pickBackupDirectory,
  setBackupScheduleCadence,
  writeBytesToBackupDirectory,
  type BackupCadence,
} from '../schedule';
import { backupStateStore, recordBackup } from '../state';

const CADENCE_OPTIONS: readonly { readonly value: BackupCadence; readonly label: string }[] = [
  { value: 'off', label: 'معطّل' },
  { value: 'daily', label: 'يومي (كل 24 ساعة)' },
  { value: 'weekly', label: 'أسبوعي (كل 7 أيام)' },
  { value: 'monthly', label: 'شهري (كل 30 يوماً)' },
];

function formatDateAr(ms: number | null): string {
  if (ms === null) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return isoDayOf(ms);
  }
}

export function ScheduleCard({ refresh }: { readonly refresh: () => void }) {
  const [schedule] = useStored(backupScheduleStore);
  const [state, writeState] = useStored(backupStateStore);
  const now = useNow(60_000);

  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const due = isScheduledBackupDue(schedule, now);

  const handleCadence = (value: string): void => {
    const cadence: BackupCadence =
      value === 'daily' || value === 'weekly' || value === 'monthly' ? value : 'off';
    setBackupScheduleCadence(cadence, Date.now());
    recordAuditEvent({
      area: 'backup',
      action: 'UPDATE',
      entityId: 'schedule',
      summary:
        'تحديث جدولة النسخ الاحتياطي التلقائي إلى: ' +
        (CADENCE_OPTIONS.find((o) => o.value === cadence)?.label ?? cadence),
      after: cadence,
    });
    setMessage({
      tone: 'ok',
      text: cadence === 'off' ? 'تم إيقاف جدولة النسخ التلقائي.' : 'تم تفعيل جدولة النسخ الاحتياطي (.qyb).',
    });
  };

  const handlePickFolder = async (): Promise<void> => {
    const result = await pickBackupDirectory();
    if (result.ok) {
      setMessage({ tone: 'ok', text: 'تم اختيار المجلد المحلي: ' + result.folderName });
    } else {
      setMessage({ tone: 'info', text: result.reason });
    }
  };

  const runNow = async (): Promise<void> => {
    if (busy) return;
    if (password.length < MIN_PASSWORD) {
      setMessage({
        tone: 'error',
        text:
          'أدخل كلمة سر للنسخة المشفّرة (' + String(MIN_PASSWORD) + ' أحرف على الأقل) لتنفيذ النسخ المجدول.',
      });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const ts = Date.now();
      const book = readBook(browserBookStorage(), ts);
      if (book.stores.length === 0) {
        setMessage({ tone: 'error', text: 'الدفتر فارغ حالياً ولا توجد بيانات لنسخها.' });
        return;
      }
      const payload: BackupPayload = {
        format: 'qybook/1',
        app: 'qayyed-web/' + __APP_VERSION__,
        createdAt: ts,
        business: describeBook(book.stores),
        stores: book.stores,
      };
      const written = await writeBackup(payload, { password, producer: 'qayyed-web/' + __APP_VERSION__ });
      const dir = getActiveBackupDirectory();
      let savedInFolder = false;
      if (dir !== null) {
        savedInFolder = await writeBytesToBackupDirectory(dir, written.bytes, written.fileName);
      }
      if (!savedInFolder) {
        saveBytes(written.bytes, written.fileName, 'application/octet-stream');
      }
      writeState(
        recordBackup(
          state,
          {
            fileName: written.fileName,
            bytes: written.bytes.length,
            storeCount: written.storeCount,
            rowCount: written.rowCount,
          },
          ts,
        ),
      );
      markScheduledBackupCompleted(ts);
      recordAuditEvent({
        area: 'backup',
        action: 'CREATE',
        entityId: written.fileName,
        summary: 'إنشاء نسخة احتياطية مشفّرة مجدولة (' + written.fileName + ')',
        after: savedInFolder ? 'المجلد المحلي' : 'التنزيلات',
      });
      setPassword('');
      setMessage({
        tone: 'ok',
        text: savedInFolder
          ? 'تم حفظ النسخة المشفّرة (.qyb) داخل المجلد المحدد بنجاح.'
          : 'تم حفظ النسخة المشفّرة (.qyb) في الجهاز بنجاح.',
      });
      refresh();
    } catch {
      setMessage({ tone: 'error', text: 'تعذّر إنشاء النسخة المجدولة حالياً.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="جدولة النسخ التلقائي (.qyb)"
      hint="احفظ نسخة مشفّرة دورياً في مجلد محلي تختاره على جهازك دون الحاجة للإنترنت."
      icon={<CalendarClock size={18} />}
      testId="backup-schedule"
    >
      <div className="qy-row">
        <span className="qy-muted">حالة الجدولة</span>
        <span
          className={
            schedule.cadence === 'off'
              ? 'qy-chip'
              : due
                ? 'qy-chip qy-chip--warning'
                : 'qy-chip qy-chip--success'
          }
          data-testid="backup-schedule-status"
        >
          {schedule.cadence === 'off' ? 'معطّلة' : due ? 'نسخة مجدولة مستحقة الآن' : 'نشطة ومحدّثة'}
        </span>
      </div>

      <SelectField
        label="التكرار التلقائي"
        value={schedule.cadence}
        options={CADENCE_OPTIONS}
        onChange={handleCadence}
        testId="backup-schedule-cadence"
      />

      <div className="qy-row">
        <span className="qy-muted">المجلد المحفوظ</span>
        <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#1e3a5f' }}>
          {schedule.folderName ?? 'مجلد التنزيلات الافتراضي'}
        </span>
      </div>

      {schedule.cadence !== 'off' ? (
        <div className="qy-row">
          <span className="qy-muted">موعد النسخة القادمة</span>
          <span style={{ fontSize: '0.82rem', color: '#1e3a5f' }}>{formatDateAr(schedule.nextDueAt)}</span>
        </div>
      ) : null}

      <div className="qy-actions">
        <Button
          tone="tonal"
          icon={<FolderOpen size={15} aria-hidden="true" />}
          onClick={() => void handlePickFolder()}
          testId="backup-schedule-folder"
        >
          اختيار مجلد محلي
        </Button>
      </div>

      {schedule.cadence !== 'off' ? (
        <div className="qy-stack" style={{ paddingTop: 6, borderTop: '1px solid #e2e8f0' }}>
          <TextField
            label="كلمة سر تشفير النسخة (.qyb)"
            value={password}
            onChange={setPassword}
            type="password"
            dir="ltr"
            testId="backup-schedule-password"
          />
          <Button
            icon={<Play size={15} aria-hidden="true" />}
            onClick={() => void runNow()}
            disabled={busy}
            testId="backup-schedule-run"
          >
            {busy ? 'جارٍ التشفير والحفظ…' : 'تنفيذ النسخ المجدول الآن'}
          </Button>
        </div>
      ) : null}

      <MessageLine message={message} testId="backup-schedule-message" />
      <Note>
        لا تُحفظ كلمة سر النسخة الاحتياطية على الجهاز أبداً — تُطلب عند إنشاء الملف المشفّر لحماية بياناتك.
      </Note>
    </Section>
  );
}
