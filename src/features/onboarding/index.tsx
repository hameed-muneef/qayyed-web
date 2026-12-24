import { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Database,
  Home,
  Settings as SettingsIcon,
  Store,
  User,
} from 'lucide-react';
import { CURRENCIES, currencyOf } from '../../domain/currencies';
import { Link } from '../../app/router';
import {
  Button,
  MessageLine,
  Note,
  Section,
  SelectField,
  TextField,
  bookIdentity,
  countryLabel,
  countryList,
  type Message,
} from '../settings/public';
import { RestoreCard } from '../backup/sections/restore';
import { openBook } from './openBook';
import {
  EMPTY_DRAFT,
  canSubmit,
  missingFields,
  nextStep,
  previousStep,
  stepNumber,
  toInput,
  type Draft,
  type Step,
} from './steps';
import { fieldOf, refusal, s, type Field } from './strings';
import './onboarding.css';

const COUNTRIES = countryList();

const COUNTRY_OPTIONS = [
  { value: '', label: s.countryChoose },
  ...COUNTRIES.map((country) => ({ value: country.code, label: country.nameAr })),
];

const CURRENCY_OPTIONS = [
  { value: '', label: s.currencyChoose },
  ...CURRENCIES.map((currency: { readonly code: string; readonly nameAr: string }) => ({
    value: currency.code,
    label: currency.nameAr,
  })),
];

/** A currency the way a merchant reads it: its Arabic name, never the ISO code. */
function currencyName(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}

/**
 * The first run: welcome, then the kind of book, then its identity. The saved identity is the completion
 * marker, so a book that already has a name opens on the "already open" card instead of asking again.
 */
export default function OnboardingScreen() {
  const [identity, setIdentity] = useState(bookIdentity);
  const [step, setStep] = useState<Step>('welcome');
  const [restoring, setRestoring] = useState(false);
  const [restoredNow, setRestoredNow] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [message, setMessage] = useState<Message | null>(null);
  const [errorField, setErrorField] = useState<Field | null>(null);

  // A book that already exists opens on the card below, unless this run just saved or restored it.
  if (identity.named && step !== 'done' && !restoring) {
    return (
      <section className="qy-onboarding" data-testid="onboarding-screen">
        <div className="qy-onboarding__hero qy-card qy-stack" data-testid="onboarding-already-open">
          <h1>{s.alreadyTitle}</h1>
          <p className="qy-muted">{s.alreadyBody}</p>
          <p className="qy-caption">
            {identity.profile.name} — {countryLabel(identity.profile.country)} —{' '}
            {identity.profile.defaultCurrency}
          </p>
          <div className="qy-onboarding__actions">
            <Link className="qy-btn qy-btn--primary" to="/">
              {s.alreadyHome}
            </Link>
            <Link className="qy-btn qy-btn--tonal" to="/settings">
              {s.alreadySettings}
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const update = (patch: Partial<Draft>): void => {
    setDraft((current) => ({ ...current, ...patch }));
    setMessage(null);
    setErrorField(null);
  };

  const submit = (): void => {
    const input = toInput(draft);
    const result = openBook(input, draft.mode);
    if (!result.ok) {
      // Stay on this step, keep every value as typed, and put the reason at the field it concerns.
      setMessage({ tone: 'error', text: refusal[result.reason] });
      setErrorField(fieldOf(result.reason));
      return;
    }
    setMessage({ tone: 'ok', text: s.saved });
    setErrorField(null);
    setIdentity({ profile: result.value, mode: draft.mode, named: true });
    setStep('done');
  };

  const missing = missingFields(draft);
  const sendable = canSubmit(draft);

  return (
    <section className="qy-onboarding" data-testid="onboarding-screen">
      <header className="qy-onboarding__head">
        <p className="qy-caption" data-testid="onboarding-step">
          {restoring ? s.welcomeBackup : step === 'done' ? s.doneTitle : s.stepOf(stepNumber(step))}
        </p>
      </header>

      {restoring ? (
        <div className="qy-stack" data-testid="onboarding-restore">
          <RestoreCard
            refresh={() => {
              const latest = bookIdentity();
              setIdentity(latest);
              if (latest.named) setRestoredNow(true);
            }}
          />
          {restoredNow ? (
            <Link
              className="qy-btn qy-btn--primary qy-btn--block"
              to="/"
              data-testid="onboarding-restore-home"
            >
              <Home size={18} aria-hidden="true" />
              {s.doneHome}
            </Link>
          ) : null}
          <Button
            tone="ghost"
            onClick={() => {
              setRestoring(false);
              setRestoredNow(false);
            }}
            testId="onboarding-back"
            icon={<ArrowLeft size={18} />}
          >
            {s.back}
          </Button>
        </div>
      ) : null}

      {!restoring && step === 'welcome' ? (
        <div className="qy-onboarding__hero qy-card qy-stack">
          <h2>{s.welcomeTitle}</h2>
          <p className="qy-muted">{s.welcomeBody}</p>
          <Button
            onClick={() => setStep('mode')}
            block
            testId="onboarding-start"
            icon={<BookOpen size={18} />}
          >
            {s.welcomeStart}
          </Button>
          <button
            type="button"
            className="qy-btn qy-btn--tonal qy-btn--block"
            data-testid="onboarding-backup"
            onClick={() => setRestoring(true)}
          >
            <Database size={18} aria-hidden="true" />
            {s.welcomeBackup}
          </button>
          <Note>{s.welcomeBackupNote}</Note>
        </div>
      ) : null}

      {!restoring && step === 'mode' ? (
        <div className="qy-onboarding__hero qy-card qy-stack">
          <h2>{s.modeTitle}</h2>
          <p className="qy-muted">{s.modeBody}</p>
          <button
            type="button"
            className="qy-onboarding__choice"
            data-testid="onboarding-mode-business"
            onClick={() => {
              update({ mode: 'business' });
              setStep(nextStep('mode'));
            }}
          >
            <Store size={22} aria-hidden="true" />
            <span className="qy-onboarding__choice-text">
              <strong>{s.modeBusiness}</strong>
              <span className="qy-caption">{s.modeBusinessBody}</span>
            </span>
          </button>
          <button
            type="button"
            className="qy-onboarding__choice"
            data-testid="onboarding-mode-personal"
            onClick={() => {
              update({ mode: 'personal' });
              setStep(nextStep('mode'));
            }}
          >
            <User size={22} aria-hidden="true" />
            <span className="qy-onboarding__choice-text">
              <strong>{s.modePersonal}</strong>
              <span className="qy-caption">{s.modePersonalBody}</span>
            </span>
          </button>
          <Button
            tone="ghost"
            onClick={() => setStep(previousStep('mode') ?? 'welcome')}
            testId="onboarding-back"
            icon={<ArrowLeft size={18} />}
          >
            {s.back}
          </Button>
        </div>
      ) : null}

      {step === 'identity' ? (
        <Section
          title={s.identityTitle}
          hint={s.identityBody}
          icon={<Store size={18} />}
          testId="onboarding-identity"
        >
          <TextField
            label={draft.mode === 'personal' ? s.namePersonal : s.nameBusiness}
            value={draft.name}
            onChange={(name) => update({ name })}
            maxLength={60}
            hint={missing.includes('name') ? s.nameMissing : s.nameHint}
            invalid={missing.includes('name') || errorField === 'name'}
            testId="onboarding-name"
          />
          <SelectField
            label={s.country}
            value={draft.country}
            options={COUNTRY_OPTIONS}
            onChange={(country) => update({ country })}
            hint={missing.includes('country') ? s.countryMissing : ''}
            testId="onboarding-country"
          />
          <SelectField
            label={s.currency}
            value={draft.currency}
            options={CURRENCY_OPTIONS}
            onChange={(currency) => update({ currency })}
            hint={missing.includes('currency') ? s.currencyMissing : ''}
            testId="onboarding-currency"
          />
          <MessageLine message={message} testId="onboarding-message" />
          <Button
            onClick={submit}
            block
            disabled={!sendable}
            testId="onboarding-submit"
            icon={<Check size={18} aria-hidden="true" />}
          >
            {s.submit}
          </Button>
          <Button
            tone="ghost"
            onClick={() => setStep(previousStep('identity') ?? 'mode')}
            testId="onboarding-back"
            icon={<ArrowLeft size={18} />}
          >
            {s.back}
          </Button>
        </Section>
      ) : null}

      {step === 'done' ? (
        <div className="qy-onboarding__hero qy-card qy-stack" data-testid="onboarding-done">
          <h2>{s.doneTitle}</h2>
          <p className="qy-muted">{s.doneBody}</p>
          <dl className="qy-onboarding__summary">
            <div>
              <dt className="qy-caption">{s.doneName}</dt>
              <dd data-testid="onboarding-done-name">{identity.profile.name}</dd>
            </div>
            <div>
              <dt className="qy-caption">{s.doneCountry}</dt>
              <dd>{countryLabel(identity.profile.country)}</dd>
            </div>
            <div>
              <dt className="qy-caption">{s.doneCurrency}</dt>
              <dd data-testid="onboarding-done-currency">{currencyName(identity.profile.defaultCurrency)}</dd>
            </div>
          </dl>
          <Note>{s.doneBackupNote}</Note>
          <div className="qy-onboarding__actions">
            <Link className="qy-btn qy-btn--primary" to="/" data-testid="onboarding-done-home">
              <Home size={18} aria-hidden="true" />
              {s.doneHome}
            </Link>
            <Link className="qy-btn qy-btn--tonal" to="/settings" data-testid="onboarding-done-settings">
              <SettingsIcon size={18} aria-hidden="true" />
              {s.doneSettings}
            </Link>
          </div>
        </div>
      ) : null}
    </section>
  );
}
