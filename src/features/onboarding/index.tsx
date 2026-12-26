import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Database, Store, User } from 'lucide-react';
import { CURRENCIES } from '../../domain/currencies';
import { Link, useRouter } from '../../app/router';
import {
  Button,
  MessageLine,
  Note,
  Section,
  SelectField,
  TextField,
  bookIdentity,
  countryList,
  type Message,
} from '../settings/public';
import { RestoreCard } from '../backup/sections/restore';
import { openBook } from './openBook';
import { announceBookOpened } from './public';
import {
  EMPTY_DRAFT,
  canSubmit,
  missingFields,
  nextStep,
  previousStep,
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

/**
 * The first run, in two screens and then the book itself.
 *
 * The first screen is the kind of book, with the way back for a merchant who already has one under the choices as a
 * quiet line. The second is the three fields. There is no welcome screen and no confirmation screen: the book opens on
 * the home screen, with one short line that says it opened and then goes away. A device that already holds a named
 * book never sees either screen - it goes straight to the book, whether the first run was completed on this device or
 * the book was restored onto it.
 */
export default function OnboardingScreen() {
  const { navigate } = useRouter();
  const [identity, setIdentity] = useState(bookIdentity);
  const [step, setStep] = useState<Step>('mode');
  const [restoring, setRestoring] = useState(false);
  const [restoredNow, setRestoredNow] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [message, setMessage] = useState<Message | null>(null);
  const [errorField, setErrorField] = useState<Field | null>(null);
  // A field is only drawn as wrong once he has touched it or tried to send the form: an empty first field is not an
  // error, it is the next thing to fill.
  const [touched, setTouched] = useState(false);

  // A book that already has a name is not a first run: there is nothing to ask, so the screen gets out of the way.
  useEffect(() => {
    if (identity.named && !restoring) navigate('/', { replace: true });
  }, [identity.named, restoring, navigate]);

  const update = (patch: Partial<Draft>): void => {
    setDraft((current) => ({ ...current, ...patch }));
    if (patch.name !== undefined) setTouched(true);
    setMessage(null);
    setErrorField(null);
  };

  const submit = (): void => {
    const input = toInput(draft);
    const result = openBook(input, draft.mode);
    if (!result.ok) {
      // Stay on this screen, keep every value as typed, and put the reason at the field it concerns.
      setMessage({ tone: 'error', text: refusal[result.reason] });
      setErrorField(fieldOf(result.reason));
      setTouched(true);
      return;
    }
    setIdentity({ profile: result.value, mode: draft.mode, named: true });
    // The book is open: the merchant lands on it, with one short line that fades instead of a screen that says so.
    announceBookOpened(result.value.name);
    navigate('/', { replace: true });
  };

  const missing = missingFields(draft);
  const sendable = canSubmit(draft);

  return (
    <section className="qy-onboarding" data-testid="onboarding-screen">
      {restoring ? (
        <div className="qy-stack" data-testid="onboarding-restore">
          <RestoreCard
            refresh={() => {
              const latest = bookIdentity();
              setIdentity(latest);
              if (latest.named) setRestoredNow(true);
            }}
          />
          {/* What a backup file is and what it needs lives here, inside the restore flow, not on the first screen. */}
          <Note>{s.restoreNote}</Note>
          {restoredNow ? (
            <Link
              className="qy-btn qy-btn--primary qy-btn--block"
              to="/"
              data-testid="onboarding-restore-home"
            >
              {s.restoreHome}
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

      {!restoring && step === 'mode' ? (
        <div className="qy-onboarding__hero qy-card qy-stack">
          <h2>{s.modeTitle}</h2>
          <button
            type="button"
            className="qy-onboarding__choice"
            data-testid="onboarding-mode-business"
            onClick={() => {
              update({ mode: 'business' });
              setStep(nextStep('mode') ?? 'identity');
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
              setStep(nextStep('mode') ?? 'identity');
            }}
          >
            <User size={22} aria-hidden="true" />
            <span className="qy-onboarding__choice-text">
              <strong>{s.modePersonal}</strong>
              <span className="qy-caption">{s.modePersonalBody}</span>
            </span>
          </button>
          <p className="qy-caption">{s.modeBody}</p>
          <button
            type="button"
            className="qy-onboarding__quiet"
            data-testid="onboarding-backup"
            onClick={() => setRestoring(true)}
          >
            <Database size={16} aria-hidden="true" />
            {s.welcomeBackup}
          </button>
        </div>
      ) : null}

      {!restoring && step === 'identity' ? (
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
            invalid={(touched && missing.includes('name')) || errorField === 'name'}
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
    </section>
  );
}
