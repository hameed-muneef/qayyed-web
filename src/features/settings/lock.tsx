/**
 * The screen lock gate: PIN verification (PBKDF2-SHA256) + optional WebAuthn Platform Biometric unlock.
 *
 * Subscribes to `subscribeLock` so locking from Settings or the Smart Auto-Lock timer locks immediately.
 */

import { Fingerprint } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { autoLockStore, verifyPlatformBiometric } from './autoLock';
import { Button, MessageLine, TextField, type Message } from './fields';
import { useNow, useStored } from './hooks';
import { clearFailures, lockRemainingMs, registerFailure, verifyPin } from './pin';
import { isUnlocked, markUnlocked, subscribeLock } from './session';
import { prefsStore } from './store';
import { refusal, s } from './strings';

export function LockGate({ children }: { readonly children: ReactNode }) {
  const [prefs, writePrefs] = useStored(prefsStore);
  const [autoLock] = useStored(autoLockStore);
  const [unlockedState, setUnlockedState] = useState(() => isUnlocked());
  const [pin, setPin] = useState('');
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(1_000);
  const record = prefs.pin;

  useEffect(() => {
    setUnlockedState(isUnlocked());
    return subscribeLock(() => setUnlockedState(isUnlocked()));
  }, []);

  if (record === null || unlockedState) return <>{children}</>;

  const remaining = lockRemainingMs(record, now);
  const locked = remaining > 0;

  const submit = async (): Promise<void> => {
    if (locked || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const ok = await verifyPin(record, pin);
      if (ok) {
        writePrefs({ ...prefs, pin: clearFailures(record) });
        markUnlocked();
        setPin('');
        setMessage(null);
      } else {
        const next = registerFailure(record, Date.now());
        writePrefs({ ...prefs, pin: next });
        setPin('');
        const until = lockRemainingMs(next, Date.now());
        setMessage({
          tone: 'error',
          text:
            until > 0
              ? refusal['pin-locked'] + ' — ' + String(Math.ceil(until / 1000)) + ' ' + s.securitySeconds
              : s.securityWrong,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const unlockBiometric = async (): Promise<void> => {
    if (locked || busy || !autoLock.biometricEnabled) return;
    setBusy(true);
    setMessage(null);
    try {
      const ok = await verifyPlatformBiometric(autoLock.biometricCredentialId);
      if (ok) {
        writePrefs({ ...prefs, pin: clearFailures(record) });
        markUnlocked();
        setPin('');
      } else {
        setMessage({ tone: 'error', text: 'تعذّر التحقق بالبصمة. أدخل رمز PIN للمتابعة.' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="qy-card qy-stack" data-testid="lock-gate">
      <h2>{s.lockedTitle}</h2>
      <p className="qy-caption">{s.lockedHint}</p>
      <TextField
        label={s.securityCurrent}
        value={pin}
        onChange={setPin}
        type="password"
        inputMode="numeric"
        maxLength={8}
        dir="ltr"
        testId="lock-pin"
      />
      {locked ? (
        <p className="qy-warning" role="status">
          {s.securityLockedFor} {String(Math.ceil(remaining / 1000))} {s.securitySeconds}
        </p>
      ) : null}
      <MessageLine message={message} testId="lock-message" />
      <div className="qy-actions">
        <Button onClick={() => void submit()} disabled={locked || busy || pin === ''} testId="lock-open">
          {busy ? s.securityChecking : s.lockedOpen}
        </Button>
        {autoLock.biometricEnabled && autoLock.biometricCredentialId !== null ? (
          <Button
            tone="tonal"
            icon={<Fingerprint size={16} aria-hidden="true" />}
            disabled={locked || busy}
            onClick={() => void unlockBiometric()}
            testId="lock-biometric"
          >
            فتح بالبصمة
          </Button>
        ) : null}
      </div>
      <p className="qy-caption">{s.lockedNote}</p>
    </section>
  );
}
