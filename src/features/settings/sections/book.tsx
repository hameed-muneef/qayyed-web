/** The book itself: business or personal, the way into the backup screens, and what this build is. */

import { BookOpen, ChevronLeft, Database, Info } from 'lucide-react';
import { Link } from '../../../app/router';
import { useState } from 'react';
import { Button, Note, Section } from '../fields';
import { useStored } from '../hooks';
import { checkMode } from '../rules';
import { bookExists, setBook } from '../../../lib/storage';
import { prefsStore } from '../store';
import { s } from '../strings';

export function BookSection() {
  const [prefs, writePrefs] = useStored(prefsStore);
  // A book that has never been opened on this device is not created behind the merchant's back: switching to
  // it asks first (MainActivity.kt:491-504). A book that is already there opens straight away.
  const [pending, setPending] = useState<null | 'business' | 'personal'>(null);

  const open = (value: 'business' | 'personal'): void => {
    writePrefs({ ...prefs, mode: value });
    setBook(value);
    // Every store now reads the other book, and the switch returns to Home with an empty stack
    // (MainActivity.kt:549,556).
    window.location.replace(window.location.pathname + '#/');
    window.location.reload();
  };

  const choose = (value: string): void => {
    const checked = checkMode(value);
    if (!checked.ok) return;
    if (checked.value !== prefs.mode && !bookExists(checked.value)) {
      setPending(checked.value);
      return;
    }
    // The two books are isolated, so a switch is always allowed: it opens the other book's own rows and
    // migrates nothing (MainActivity.kt:454-458). The old refusal was a single-book guard.
    // One switch at a time, and switching to the book already open does nothing (MainActivity.kt:464-465).
    if (checked.value === prefs.mode) return;
    open(checked.value);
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
      <Link className="qy-row-link" to="/settings/backup" data-testid="settings-to-backup">
        <span className="qy-inline">
          <Database size={18} aria-hidden="true" />
          <span>{s.dataBackup}</span>
        </span>
        <ChevronLeft size={18} aria-hidden="true" />
      </Link>
      {pending === null ? null : (
        <div className="qy-surface qy-stack" data-testid="settings-mode-confirm">
          <p className="qy-h3">{pending === 'personal' ? s.noPersonalBook : s.noBusinessBook}</p>
          <div className="qy-actions">
            <Button
              tone="primary"
              onClick={() => {
                const target = pending;
                setPending(null);
                if (target !== null) open(target);
              }}
              testId="settings-mode-create"
            >
              {s.createEmptyBook}
            </Button>
            <Button tone="tonal" onClick={() => setPending(null)} testId="settings-mode-cancel">
              {s.cancel}
            </Button>
          </div>
        </div>
      )}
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
