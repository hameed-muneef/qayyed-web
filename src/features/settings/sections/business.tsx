/** The shop's identity: its name, the country it sells in, its own currency and the currency it also shows. */

import { Save, Store } from 'lucide-react';
import { useState } from 'react';
import { CURRENCIES, currencyOf } from '../../../domain/currencies';
import { COUNTRIES, countryName } from '../countries';
import { Button, MessageLine, Section, SelectField, TextField, type Message } from '../fields';
import { useStored } from '../hooks';
import { baseCurrencyOf, buildProfile } from '../rules';
import { businessStore } from '../store';
import { refusal, s, settingsWords } from '../strings';
import { useMode } from '../../../i18n/mode';

const COUNTRY_OPTIONS = [
  { value: '', label: '— اختر البلد —' },
  ...COUNTRIES.map((country) => ({ value: country.code, label: country.nameAr })),
];

const BOOK_CURRENCY_OPTIONS = [
  { value: '', label: 'عملة البلد' },
  ...CURRENCIES.map((currency) => ({ value: currency.code, label: currency.code + ' — ' + currency.nameAr })),
];

const DISPLAY_CURRENCY_OPTIONS = [
  { value: '', label: 'عملة الدفتر' },
  ...CURRENCIES.map((currency) => ({ value: currency.code, label: currency.code + ' — ' + currency.nameAr })),
];

export function BusinessSection() {
  // The book's own name: a shop in the business book, a book in the personal one (Strings.kt:1475-1476).
  const T = settingsWords(useMode() === 'personal');
  const [profile, writeProfile] = useStored(businessStore);
  const [name, setName] = useState(profile.name);
  const [registry, setRegistry] = useState(profile.registry ?? '');
  const [country, setCountry] = useState(profile.country);
  const [defaultCurrency, setDefaultCurrency] = useState(profile.defaultCurrency);
  const [fxBase, setFxBase] = useState(profile.fxBase);
  const [message, setMessage] = useState<Message | null>(null);

  const save = (): void => {
    const result = buildProfile(profile, { name, registry, country, defaultCurrency, fxBase }, Date.now());
    if (!result.ok) {
      setMessage({ tone: 'error', text: refusal[result.reason] });
      return;
    }
    writeProfile(result.value);
    setName(result.value.name);
    setRegistry(result.value.registry ?? '');
    setMessage({ tone: 'ok', text: s.profileSaved });
  };

  const bookCurrency = currencyOf(baseCurrencyOf(profile));

  return (
    <Section title={T.profileTitle} icon={<Store size={18} />} testId="settings-business">
      <TextField
        label={T.profileName}
        value={name}
        onChange={setName}
        maxLength={60}
        testId="settings-business-name"
      />
      <TextField
        label={T.profileRegistry}
        hint={s.profileRegistryHint}
        value={registry}
        onChange={setRegistry}
        maxLength={25}
        testId="settings-business-registry"
      />
      <SelectField
        label={s.profileCountry}
        value={country}
        options={COUNTRY_OPTIONS}
        onChange={setCountry}
        testId="settings-business-country"
      />
      <SelectField
        label={s.profileDefaultCurrency}
        value={defaultCurrency}
        options={BOOK_CURRENCY_OPTIONS}
        onChange={setDefaultCurrency}
        testId="settings-business-currency"
      />
      <SelectField
        label={s.profileDisplayCurrency}
        hint={s.profileDisplayHint}
        value={fxBase}
        options={DISPLAY_CURRENCY_OPTIONS}
        onChange={setFxBase}
        testId="settings-business-display"
      />
      {profile.createdAt > 0 && bookCurrency !== undefined ? (
        <p className="qy-caption">
          {countryName(profile.country)} — {bookCurrency.nameAr}
        </p>
      ) : null}
      <MessageLine message={message} testId="settings-business-message" />
      <Button
        onClick={save}
        block
        icon={<Save size={18} aria-hidden="true" />}
        testId="settings-business-save"
      >
        {s.profileSave}
      </Button>
    </Section>
  );
}
