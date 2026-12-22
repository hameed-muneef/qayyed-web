/**
 * The daily collection reminder.
 *
 * The time is stored here and validated like any other setting. The notification itself needs the phone's
 * notification permission and a plugin the app does not have yet, and the card says so rather than promising
 * a reminder it cannot deliver.
 */

import { useState } from 'react';
import { Button, MessageLine, Note, Section, TextField, type Message } from '../fields';
import { useStored } from '../hooks';
import { checkReminderTime } from '../rules';
import { prefsStore } from '../store';
import { refusal, s } from '../strings';

export function ReminderSection() {
  const [prefs, writePrefs] = useStored(prefsStore);
  const [enabled, setEnabled] = useState(prefs.reminder.enabled);
  const [time, setTime] = useState(prefs.reminder.time);
  const [message, setMessage] = useState<Message | null>(null);

  const save = (): void => {
    const checked = checkReminderTime(time);
    if (!checked.ok) {
      setMessage({ tone: 'error', text: refusal[checked.reason] });
      return;
    }
    writePrefs({ ...prefs, reminder: { enabled, time: checked.value } });
    setMessage({ tone: 'ok', text: s.reminderSaved });
  };

  return (
    <Section title={s.reminderTitle} testId="settings-reminder">
      <label className="qy-notice" style={{ alignItems: 'center', gap: 8 }}>
        <input
          type="checkbox"
          checked={enabled}
          data-testid="settings-reminder-enabled"
          onChange={(event) => setEnabled(event.target.checked)}
        />
        <span className="qy-label">{s.reminderEnabled}</span>
      </label>
      <TextField
        label={s.reminderTime}
        value={time}
        onChange={setTime}
        type="time"
        dir="ltr"
        testId="settings-reminder-time"
      />
      <MessageLine message={message} testId="settings-reminder-message" />
      <div>
        <Button tone="tonal" onClick={save} testId="settings-reminder-save">
          {s.reminderSave}
        </Button>
      </div>
      <Note>{s.reminderNote}</Note>
    </Section>
  );
}
