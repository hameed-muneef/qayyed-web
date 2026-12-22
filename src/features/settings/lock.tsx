/**
 * The screen lock, in front of the screens that can read the book out of the phone: settings and backup.
 *
 * The PIN itself is checked against the PBKDF2 hash in the preferences store, and a wrong try counts towards
 * a lockout. Being unlocked is a fact about this run of the app, not something stored: closing the app locks
 * it again.
 */

import { useState, type ReactNode } from 'react';
import { Button, MessageLine, TextField, type Message } from './fields';
import { useNow, useStored } from './hooks';
import { clearFailures, lockRemainingMs, registerFailure, verifyPin } from './pin';
import { isUnlocked, markUnlocked } from './session';
import { prefsStore } from './store';
import { refusal, s } from './strings';

export function LockGate({ children }: { readonly children: ReactNode }) {
  const [prefs, writePrefs] = useStored(prefsStore);
  const [pin, setPin] = useState('');
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(1_000);
  const record = prefs.pin;

  if (record === null || isUnlocked()) return <>{children}</>;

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
      <div>
        <Button onClick={() => void submit()} disabled={locked || busy || pin === ''} testId="lock-open">
          {busy ? s.securityChecking : s.lockedOpen}
        </Button>
      </div>
      <p className="qy-caption">{s.lockedNote}</p>
    </section>
  );
}
