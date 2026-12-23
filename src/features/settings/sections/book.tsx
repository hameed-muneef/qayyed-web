/** The book itself: business or personal, the way into the backup screens, and what this build is. */

import { BookOpen, ChevronLeft, Database, Info } from 'lucide-react';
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
    <Section title={s.bookTitle} icon={<BookOpen size={18} />} testId="settings-book">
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
        <span className="qy-inline">
          <Database size={18} aria-hidden="true" />
          <span>{s.dataBackup}</span>
        </span>
        <ChevronLeft size={18} aria-hidden="true" />
      </Link>
      <Note>{s.dataNote}</Note>
    </Section>
  );
}

export function AboutSection() {
  return (
    <Section title={s.aboutTitle} icon={<Info size={18} />} testId="settings-about">
      <div className="qy-row">
        <span className="qy-muted">{s.aboutVersion}</span>
        <span className="qy-code" dir="ltr">
          {__APP_VERSION__}
        </span>
      </div>
      <Note>{s.licenseNote}</Note>
    </Section>
  );
}
