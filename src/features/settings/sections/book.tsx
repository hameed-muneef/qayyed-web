/** The book itself: business or personal, the way into the backup screens, and what this build is. */

import { BookOpen, ChevronLeft, Database, Info } from 'lucide-react';
import { Link } from '../../../app/router';
import { Note, Section } from '../fields';
import { useStored } from '../hooks';
import { checkMode } from '../rules';
import { setBook } from '../../../lib/storage';
import { prefsStore } from '../store';
import { s } from '../strings';

export function BookSection() {
  const [prefs, writePrefs] = useStored(prefsStore);

  const choose = (value: string): void => {
    const checked = checkMode(value);
    if (!checked.ok) return;
    // The two books are isolated, so a switch is always allowed: it opens the other book's own rows and
    // migrates nothing (MainActivity.kt:454-458). The old refusal was a single-book guard.
    // One switch at a time, and switching to the book already open does nothing (MainActivity.kt:464-465).
    if (checked.value === prefs.mode) return;
    // The target book is opened first: its stores are created empty if it has never been opened, and the book
    // that was open keeps its rows untouched (MainActivity.kt:454-458). Nothing is migrated between books.
    writePrefs({ ...prefs, mode: checked.value });
    setBook(checked.value);
    // Every store now reads the other book, and the switch returns to Home with an empty stack
    // (MainActivity.kt:549,556).
    window.location.replace(window.location.pathname + '#/');
    window.location.reload();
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
