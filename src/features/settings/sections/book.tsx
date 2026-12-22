/** The book itself: business or personal, the way into the backup screens, and what this build is. */

import { useState } from 'react';
import { Link } from '../../../app/router';
import { MessageLine, Note, Section, type Message } from '../fields';
import { useStored } from '../hooks';
import { checkMode } from '../rules';
import { businessStore, isBookNamed, prefsStore } from '../store';
import { s } from '../strings';

export function BookSection() {
  const [prefs, writePrefs] = useStored(prefsStore);
  const [profile] = useStored(businessStore);
  const [message, setMessage] = useState<Message | null>(null);
  const named = isBookNamed(profile);

  const choose = (value: string): void => {
    const checked = checkMode(value);
    if (!checked.ok) return;
    if (named && checked.value !== prefs.mode) {
      setMessage({ tone: 'error', text: s.bookSwitchRefused });
      return;
    }
    writePrefs({ ...prefs, mode: checked.value });
    setMessage({ tone: 'ok', text: s.bookSwitched });
  };

  return (
    <Section title={s.bookTitle} testId="settings-book">
      <div className="qy-segmented" role="group" aria-label={s.bookMode}>
        <button
          type="button"
          aria-pressed={prefs.mode === 'business'}
          data-testid="settings-mode-business"
          onClick={() => choose('business')}
        >
          {s.bookBusiness}
        </button>
        <button
          type="button"
          aria-pressed={prefs.mode === 'personal'}
          data-testid="settings-mode-personal"
          onClick={() => choose('personal')}
        >
          {s.bookPersonal}
        </button>
      </div>
      <MessageLine message={message} testId="settings-book-message" />
      <Link className="qy-row-link" to="/settings/backup" data-testid="settings-to-backup">
        <span>{s.dataBackup}</span>
        <span aria-hidden="true">←</span>
      </Link>
      <Note tone="warn">{s.dataEraseWarning}</Note>
      <div>
        <Link className="qy-btn qy-btn--tonal" to="/settings/backup">
          {s.dataErase}
        </Link>
      </div>
    </Section>
  );
}

export function AboutSection() {
  return (
    <Section title={s.aboutTitle} testId="settings-about">
      <p className="qy-caption">
        {s.aboutVersion}: <span dir="ltr">{__APP_VERSION__}</span>
      </p>
      <Note>{s.licenseNote}</Note>
    </Section>
  );
}
