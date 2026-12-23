import { bookExists, setBook } from '../../lib/storage';
import { useStored } from './hooks';
import { prefsStore } from './store';
import { s } from './strings';

/**
 * First run: which book is created first (Screens.kt:154-177).
 *
 * The two books are isolated, so this answer decides which one is created and opened. It is asked once, before
 * any screen has a book to draw: it shows only when neither book has ever been opened on this device, and the
 * answer is written to the install-level preferences, so it is not asked again. Switching books later is a
 * different action, and it never migrates a row between them.
 */
export function FirstRunGate({ children }: { readonly children: React.ReactNode }) {
  const [prefs, writePrefs] = useStored(prefsStore);
  // The question is over as soon as either book has been opened, or as soon as a choice has been stored: the
  // answer is the first thing this device writes to its preferences.
  const answered = bookExists('business') || bookExists('personal') || prefsStore.readState() !== 'absent';

  if (answered) return <>{children}</>;

  const choose = (mode: 'business' | 'personal'): void => {
    writePrefs({ ...prefs, mode });
    setBook(mode);
  };

  return (
    <main className="qy-main" data-testid="first-run">
      <section className="qy-surface qy-stack">
        <h1 className="qy-h2">{s.firstRunTitle}</h1>
        <p className="qy-muted">{s.firstRunNote}</p>
        <div className="qy-actions">
          <button
            type="button"
            className="qy-btn qy-btn--primary qy-btn--block qy-btn--cta"
            data-testid="first-run-business"
            onClick={() => choose('business')}
          >
            {s.firstRunBusiness}
          </button>
          <button
            type="button"
            className="qy-btn qy-btn--tonal qy-btn--block qy-btn--cta"
            data-testid="first-run-personal"
            onClick={() => choose('personal')}
          >
            {s.firstRunPersonal}
          </button>
        </div>
      </section>
    </main>
  );
}
