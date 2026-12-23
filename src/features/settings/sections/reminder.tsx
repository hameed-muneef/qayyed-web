/**
 * The daily collection reminder.
 *
 * The time is stored here and validated like any other setting. The notification itself needs the phone's
 * notification permission and a plugin the app does not have yet, and the card says so rather than promising
 * a reminder it cannot deliver.
 */

import { Bell } from 'lucide-react';
import { useState } from 'react';
import { Button, CheckboxField, MessageLine, Note, Section, TextField, type Message } from '../fields';
import { clockLabel } from '../format';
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

  const written = clockLabel(time);

  return (
    <Section title={s.reminderTitle} icon={<Bell size={18} />} testId="settings-reminder">
      <CheckboxField
        label={s.reminderEnabled}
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
      <MessageLine message={message} testId="settings-reminder-message" />
      <Button tone="tonal" block onClick={save} testId="settings-reminder-save">
        {s.reminderSave}
      </Button>
      <Note>{s.reminderNote}</Note>
    </Section>
  );
}
