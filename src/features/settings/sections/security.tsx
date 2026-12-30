/**
 * The screen lock: set a PIN, change it, remove it, or lock the app now.
 *
 * Every path asks for the current PIN before it changes anything, and a wrong PIN counts towards the same
 * lockout the lock screen enforces.
 */

import { Fingerprint, Lock, ShieldCheck, ShieldOff } from 'lucide-react';
import { useState } from 'react';
import { recordAuditEvent } from '../../../lib/auditLog';
import {
  AUTO_LOCK_OPTIONS,
  autoLockStore,
  registerPlatformBiometric,
  setAutoLockTimeout,
  setBiometricState,
  type AutoLockTimeoutSec,
} from '../autoLock';
import { Button, MessageLine, Note, Section, SelectField, TextField, type Message } from '../fields';
import { useNow, useStored } from '../hooks';
import { lockNow, markUnlocked } from '../session';
import {
  checkPin,
  clearFailures,
  createPinRecord,
  lockRemainingMs,
  registerFailure,
  verifyPin,
} from '../pin';
import { prefsStore } from '../store';
import { refusal, s } from '../strings';

type Mode = 'idle' | 'set' | 'change' | 'remove';

export function SecuritySection() {
  const [prefs, writePrefs] = useStored(prefsStore);
  const [autoLock] = useStored(autoLockStore);
  const [mode, setMode] = useState<Mode>('idle');
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [repeat, setRepeat] = useState('');
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(1_000);

  const record = prefs.pin;
  const lockedFor = record === null ? 0 : lockRemainingMs(record, now);

  const reset = (): void => {
    setMode('idle');
    setCurrent('');
    setPin('');
    setRepeat('');
  };

  const fail = (text: string): void => setMessage({ tone: 'error', text });

  const confirmCurrent = async (): Promise<boolean> => {
    if (record === null) return true;
    const ok = await verifyPin(record, current);
    if (ok) {
      writePrefs({ ...prefs, pin: clearFailures(record) });
      return true;
    }
    writePrefs({ ...prefs, pin: registerFailure(record, Date.now()) });
    fail(s.securityWrong);
    setCurrent('');
    return false;
  };

  const save = async (): Promise<void> => {
    if (busy) return;
    if (!prefsStore.isWritable()) {
      fail('إعدادات الجهاز غير مقروءة — لن أكتب فوقها. استعد نسخة احتياطية أو راجع التخزين أولاً.');
      return;
    }
    if (record !== null && lockedFor > 0) {
      fail(refusal['pin-locked']);
      return;
    }
    if (mode !== 'remove') {
      const checked = checkPin(pin);
      if (!checked.ok) {
        fail(refusal[checked.reason]);
        return;
      }
      if (pin !== repeat) {
        fail(s.securityConfirmHint);
        return;
      }
    }
    setBusy(true);
    setMessage(null);
    try {
      if (mode === 'change' || mode === 'remove') {
        const ok = await confirmCurrent();
        if (!ok) return;
      }
      if (mode === 'remove') {
        writePrefs({ ...prefs, pin: null });
        if (prefsStore.get().pin !== null) {
          fail('تعذّر حفظ التغيير على الجهاز.');
          return;
        }
        setBiometricState(false, null);
        recordAuditEvent({
          area: 'settings',
          action: 'CANCEL',
          entityId: 'pin-lock',
          summary: 'إزالة رمز قفل الشاشة (PIN)',
        });
        setMessage({ tone: 'ok', text: s.securityRemoved });
        reset();
        return;
      }
      const created = await createPinRecord(pin, Date.now());
      writePrefs({ ...prefs, pin: { ...created, failedAttempts: 0, lockedUntil: 0 } });
      if (prefsStore.get().pin === null) {
        fail('تعذّر حفظ رمز القفل على الجهاز.');
        return;
      }
      markUnlocked();
      recordAuditEvent({
        area: 'settings',
        action: mode === 'change' ? 'UPDATE' : 'CREATE',
        entityId: 'pin-lock',
        summary: mode === 'change' ? 'تغيير رمز قفل الشاشة (PIN)' : 'تفعيل رمز قفل الشاشة (PIN)',
      });
      setMessage({ tone: 'ok', text: s.securitySaved });
      reset();
    } finally {
      setBusy(false);
    }
  };

  const handleTimeoutChange = (raw: string): void => {
    const parsed = Number(raw);
    const next: AutoLockTimeoutSec =
      parsed === -1 || parsed === 0 || parsed === 30 || parsed === 60 || parsed === 300 ? parsed : 60;
    setAutoLockTimeout(next);
    recordAuditEvent({
      area: 'settings',
      action: 'UPDATE',
      entityId: 'auto-lock',
      summary: 'تعديل مدة القفل التلقائي',
      after: AUTO_LOCK_OPTIONS.find((o) => o.value === next)?.label ?? String(next),
    });
    setMessage({ tone: 'ok', text: 'تم تحديث إعداد القفل التلقائي.' });
  };

  const handleBiometricToggle = async (): Promise<void> => {
    if (autoLock.biometricEnabled) {
      setBiometricState(false, null);
      setMessage({ tone: 'info', text: 'تم إيقاف الفتح بالبصمة.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await registerPlatformBiometric();
      if (result.ok) {
        setBiometricState(true, result.credentialId);
        recordAuditEvent({
          area: 'settings',
          action: 'UPDATE',
          entityId: 'biometric',
          summary: 'تفعيل الفتح بالبصمة الحيوية',
        });
        setMessage({ tone: 'ok', text: 'تم تفعيل الفتح بالبصمة بنجاح.' });
      } else {
        setMessage({ tone: 'info', text: result.reason });
      }
    } finally {
      setBusy(false);
    }
  };

  const open = (next: Mode): void => {
    setMessage(null);
    setCurrent('');
    setPin('');
    setRepeat('');
    setMode(next);
  };

  return (
    <Section
      title={s.securityTitle}
      hint={s.securityExplain}
      icon={<Lock size={18} />}
      testId="settings-security"
    >
      <p
        className={record === null ? 'qy-chip' : 'qy-chip qy-chip--success'}
        data-testid="settings-lock-state"
      >
        {record === null ? (
          <ShieldOff size={14} aria-hidden="true" />
        ) : (
          <ShieldCheck size={14} aria-hidden="true" />
        )}
        {record === null ? s.securityOff : s.securityOn}
      </p>
      {lockedFor > 0 ? (
        <div className="qy-notice qy-notice--warning" role="status">
          <span aria-hidden="true">⏳</span>
          <div>
            {s.securityLockedFor} {String(Math.ceil(lockedFor / 1000))} {s.securitySeconds}
          </div>
        </div>
      ) : null}

      {mode === 'idle' ? (
        <div className="qy-actions">
          {record === null ? (
            <Button onClick={() => open('set')} testId="settings-pin-start">
              {s.securitySet}
            </Button>
          ) : (
            <>
              <Button tone="tonal" onClick={() => open('change')} testId="settings-pin-change">
                {s.securityChange}
              </Button>
              <Button tone="tonal" onClick={() => open('remove')} testId="settings-pin-remove">
                {s.securityRemove}
              </Button>
              <Button
                tone="rust"
                icon={<Lock size={16} aria-hidden="true" />}
                onClick={() => lockNow()}
                testId="settings-pin-lock"
              >
                {s.securityLockNow}
              </Button>
            </>
          )}
        </div>
      ) : (
        <div className="qy-stack">
          {record === null ? null : (
            <TextField
              label={s.securityCurrent}
              value={current}
              onChange={setCurrent}
              type="password"
              inputMode="numeric"
              maxLength={8}
              dir="ltr"
              testId="settings-pin-current"
            />
          )}
          {mode === 'remove' ? null : (
            <>
              <TextField
                label={s.securityNew}
                value={pin}
                onChange={setPin}
                type="password"
                inputMode="numeric"
                maxLength={8}
                dir="ltr"
                testId="settings-pin-new"
              />
              <TextField
                label={s.securityConfirm}
                value={repeat}
                onChange={setRepeat}
                type="password"
                inputMode="numeric"
                maxLength={8}
                dir="ltr"
                testId="settings-pin-repeat"
              />
            </>
          )}
          <div className="qy-actions">
            <Button onClick={() => void save()} disabled={busy} testId="settings-pin-save">
              {busy ? s.securityChecking : mode === 'remove' ? s.securityRemove : s.securitySet}
            </Button>
            <Button tone="tonal" onClick={reset} testId="settings-pin-cancel">
              {s.cancel}
            </Button>
          </div>
        </div>
      )}

      {record !== null ? (
        <div className="qy-stack" style={{ paddingTop: 8, borderTop: '1px solid var(--qy-border)' }}>
          <SelectField
            label="القفل التلقائي للتطبيق"
            value={String(autoLock.timeoutSec)}
            options={AUTO_LOCK_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))}
            onChange={handleTimeoutChange}
            testId="settings-autolock-timeout"
          />
          <div className="qy-row">
            <span className="qy-muted">الفتح بالبصمة (اختياري)</span>
            <Button
              tone="tonal"
              size="sm"
              icon={<Fingerprint size={15} aria-hidden="true" />}
              disabled={busy}
              onClick={() => void handleBiometricToggle()}
              testId="settings-biometric-toggle"
            >
              {autoLock.biometricEnabled ? 'إيقاف البصمة' : 'تفعيل البصمة'}
            </Button>
          </div>
        </div>
      ) : null}

      <MessageLine message={message} testId="settings-pin-message" />
      <Note tone="warn">{s.securityNotEncryption}</Note>
    </Section>
  );
}
