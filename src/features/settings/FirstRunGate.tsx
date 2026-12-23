import { useState } from 'react';
import { bookExists, setBook } from '../../lib/storage';
import { useStored } from './hooks';
import { businessStore, prefsStore } from './store';
import { COUNTRIES } from './countries';
import { s } from './strings';
import { t } from '../../i18n';

/**
 * First run: three screens before any book exists (Screens.kt:134-233).
 *
 * Welcome — the app's name, its one line, and the three promises it keeps. Then which book is created first,
 * because the two books are isolated and this answer decides the one that opens. Then the book's name and its
 * country, which is also its first currency. Nothing is drawn until the three are answered: a book with no name
 * has no licence and no reminder.
 */
type Step = 'welcome' | 'mode' | 'name';

export function FirstRunGate({ children }: { readonly children: React.ReactNode }) {
  const [prefs, writePrefs] = useStored(prefsStore);
  const [business, writeBusiness] = useStored(businessStore);
  const [step, setStep] = useState<Step>('welcome');
  const [mode, setMode] = useState<'business' | 'personal'>('business');
  const [name, setName] = useState('');
  const [country, setCountry] = useState('EG');
  const [refused, setRefused] = useState(false);

  // The question is over as soon as either book has been opened, or a choice has been stored.
  const answered = bookExists('business') || bookExists('personal') || prefsStore.readState() !== 'absent';
  if (answered) return <>{children}</>;

  const finish = (): void => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setRefused(true);
      return;
    }
    const picked = COUNTRIES.find((each) => each.code === country) ?? COUNTRIES[0];
    // The book is chosen before anything is written to it: the store writes into the book that is open.
    setBook(mode);
    writeBusiness({
      ...business,
      name: trimmed,
      country,
      createdAt: Date.now(),
      defaultCurrency: picked?.currency ?? 'USD',
      fxBase: picked?.currency ?? 'USD',
    });
    writePrefs({ ...prefs, mode });
  };

  const personal = mode === 'personal';

  return (
    <main className="qy-main" data-testid="first-run">
      {step === 'welcome' ? (
        <section className="qy-surface qy-stack" data-testid="first-run-welcome">
          <h1 className="qy-h1" data-testid="welcome-name">
            {t('app.name')}
          </h1>
          <p className="qy-muted">{t('app.tagline')}</p>
          <ul className="qy-firstrun__promises">
            <li>✓ {s.welcomeData}</li>
            <li>✓ {s.welcomeOffline}</li>
            <li>✓ {s.welcomeBackup}</li>
          </ul>
          <button
            type="button"
            className="qy-btn qy-btn--primary qy-btn--block qy-btn--cta"
            data-testid="welcome-start"
            onClick={() => setStep('mode')}
          >
            {s.welcomeStart}
          </button>
        </section>
      ) : step === 'mode' ? (
        <section className="qy-surface qy-stack" data-testid="first-run-mode">
          <h1 className="qy-h2">{s.firstRunTitle}</h1>
          <p className="qy-muted">{s.firstRunNote}</p>
          <div className="qy-actions">
            <button
              type="button"
              className="qy-btn qy-btn--primary qy-btn--block qy-btn--cta"
              data-testid="first-run-personal"
              onClick={() => {
                setMode('personal');
                setStep('name');
              }}
            >
              {s.firstRunPersonal}
            </button>
            <button
              type="button"
              className="qy-btn qy-btn--tonal qy-btn--block qy-btn--cta"
              data-testid="first-run-business"
              onClick={() => {
                setMode('business');
                setStep('name');
              }}
            >
              {s.firstRunBusiness}
            </button>
          </div>
          <button
            type="button"
            className="qy-btn qy-btn--text"
            data-testid="first-run-back"
            onClick={() => setStep('welcome')}
          >
            {s.firstRunBack}
          </button>
        </section>
      ) : (
        <section className="qy-surface qy-stack" data-testid="first-run-name">
          <h1 className="qy-h2">{personal ? s.bookNamePersonal : s.shopName}</h1>
          <label className="qy-field">
            <span className="qy-field__label">{personal ? s.bookNamePersonal : s.shopName}</span>
            <input
              data-testid="first-run-name-input"
              value={name}
              onChange={(event) => {
                setName(event.target.value.slice(0, 60));
                setRefused(false);
              }}
              autoFocus
            />
            {refused ? (
              <span className="qy-field__hint" role="alert" data-testid="first-run-name-refused">
                {s.firstRunNameRequired}
              </span>
            ) : null}
          </label>
          <label className="qy-field">
            <span className="qy-field__label">{s.country}</span>
            <select
              data-testid="first-run-country"
              value={country}
              onChange={(event) => setCountry(event.target.value)}
            >
              {COUNTRIES.map((each) => (
                <option key={each.code} value={each.code}>
                  {each.nameAr} — {each.currency}
                </option>
              ))}
            </select>
            <span className="qy-field__hint">{s.firstRunCountryNote}</span>
          </label>
          <button
            type="button"
            className="qy-btn qy-btn--primary qy-btn--block qy-btn--cta"
            data-testid="first-run-next"
            onClick={finish}
          >
            {s.firstRunNext}
          </button>
        </section>
      )}
    </main>
  );
}
