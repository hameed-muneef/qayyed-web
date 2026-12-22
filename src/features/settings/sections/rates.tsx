/** What one unit of each currency is worth in the display currency, and how old that number is. */

import { useState } from 'react';
import { currencyOf } from '../../../domain/currencies';
import { formatIn, minor } from '../../../domain/money';
import type { Business, FxRate } from '../../../domain/types';
import { daysBetween, isIsoDate, todayIso } from '../../../lib/dates';
import { Amount, Button, MessageLine, Section, TextField, type Message } from '../fields';
import { useStored } from '../hooks';
import { convertToBase, oneUnitInBase, parseRate, rateFor, rateText } from '../fx';
import { checkRate, displayCurrencyOf, effectiveCurrencies, upsertRate } from '../rules';
import { businessStore, currenciesStore, ratesStore } from '../store';
import { refusal, s } from '../strings';

const STALE_DAYS = 30;

function RateRow({
  profile,
  code,
  rate,
  testIdPrefix,
}: {
  readonly profile: Business;
  readonly code: string;
  readonly rate: FxRate | undefined;
  readonly testIdPrefix: string;
}) {
  const [rates, writeRates] = useStored(ratesStore);
  const [value, setValue] = useState(rate === undefined ? '' : rateText(rate.scaledRate));
  const [date, setDate] = useState(rate === undefined ? todayIso() : rate.rateDate);
  const [message, setMessage] = useState<Message | null>(null);
  const base = displayCurrencyOf(profile);
  const currency = currencyOf(code);
  const baseCurrency = currencyOf(base);

  const save = (): void => {
    const parsed = parseRate(value);
    if (!parsed.ok) {
      setMessage({ tone: 'error', text: refusal[parsed.reason] });
      return;
    }
    const checked = checkRate(profile, { code, scaledRate: parsed.value, rateDate: date }, todayIso());
    if (!checked.ok) {
      setMessage({ tone: 'error', text: refusal[checked.reason] });
      return;
    }
    writeRates(upsertRate(rates, checked.value));
    setMessage({ tone: 'ok', text: s.ratesSaved });
  };

  const unit = oneUnitInBase(code, base, rates);
  const current = rateFor(rates, code);
  const stale =
    current !== undefined &&
    isIsoDate(current.rateDate) &&
    daysBetween(current.rateDate, todayIso()) > STALE_DAYS;
  const hundred = convertToBase(minor(100), code, base, rates);

  return (
    <div className="qy-stack" data-testid={testIdPrefix}>
      <div className="qy-notice" style={{ justifyContent: 'space-between' }}>
        <strong>
          {code} <span className="qy-muted">{currency?.nameAr ?? ''}</span>
        </strong>
        <span className="qy-caption">
          {current === undefined ? s.ratesMissing : current.rateDate}
          {stale ? ' — ' + s.ratesStale : ''}
        </span>
      </div>
      <TextField
        label={s.ratesValue + ' (' + base + ')'}
        value={value}
        onChange={setValue}
        inputMode="decimal"
        dir="ltr"
        testId={testIdPrefix + '-value'}
      />
      <TextField
        label={s.ratesDate}
        value={date}
        onChange={setDate}
        type="date"
        dir="ltr"
        testId={testIdPrefix + '-date'}
      />
      <p className="qy-caption">
        {s.ratesOneUnit}: <Amount>{unit === null ? '—' : formatIn(base, unit)}</Amount>{' '}
        {baseCurrency?.short ?? base}
        {hundred.ok ? (
          <>
            {' · 100 '}
            {code} = <Amount>{formatIn(base, hundred.value)}</Amount> {baseCurrency?.short ?? base}
          </>
        ) : null}
      </p>
      <MessageLine message={message} testId={testIdPrefix + '-message'} />
      <div>
        <Button tone="tonal" onClick={save} testId={testIdPrefix + '-save'}>
          {s.ratesSave}
        </Button>
      </div>
    </div>
  );
}

export function RatesSection() {
  const [profile] = useStored(businessStore);
  const [rows] = useStored(currenciesStore);
  const [rates] = useStored(ratesStore);
  const base = displayCurrencyOf(profile);
  const others = effectiveCurrencies(profile, rows).filter((row) => row.enabled && row.code !== base);

  return (
    <Section title={s.ratesTitle} hint={s.ratesHint + ' (' + base + ')'} testId="settings-rates">
      {others.length === 0 ? (
        <p className="qy-caption">{s.ratesNoCurrencies}</p>
      ) : (
        others.map((row) => (
          <RateRow
            key={row.code + base}
            profile={profile}
            code={row.code}
            rate={rateFor(rates, row.code)}
            testIdPrefix={'settings-rate-' + row.code}
          />
        ))
      )}
    </Section>
  );
}
