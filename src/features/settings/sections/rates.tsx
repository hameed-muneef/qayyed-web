/** What one unit of each currency is worth in the display currency, and how old that number is. */

import { ArrowLeftRight } from 'lucide-react';
import { useState } from 'react';
import { currencyOf } from '../../../domain/currencies';
import { minor, formatDisplayIn } from '../../../domain/money';
import type { Business, FxRate } from '../../../domain/types';
import { daysBetween, isIsoDate, todayIso } from '../../../lib/dates';
import { Amount, Button, MessageLine, Section, TextField, type Message } from '../fields';
import { longDate } from '../format';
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
  const written = longDate(date);

  return (
    <div className="qy-card qy-card--flat qy-stack" data-testid={testIdPrefix}>
      <div className="qy-row">
        <span className="qy-inline">
          <strong>{code}</strong>
          <span className="qy-muted">{currency?.nameAr ?? ''}</span>
        </span>
        {current === undefined ? (
          <span className="qy-caption">{s.ratesMissing}</span>
        ) : stale ? (
          <span className="qy-caption" style={{ color: 'var(--qy-warning-text)', fontWeight: 700 }}>
            {s.ratesStale}
          </span>
        ) : (
          <span className="qy-caption" dir="ltr">
            {current.rateDate}
          </span>
        )}
      </div>
      <div className="qy-grid-2">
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
          hint={written}
          testId={testIdPrefix + '-date'}
        />
      </div>
      <p className="qy-caption">
        {s.ratesOneUnit}: <Amount>{unit === null ? '—' : formatDisplayIn(base, unit)}</Amount>{' '}
        {baseCurrency?.short ?? base}
        {hundred.ok ? (
          <>
            {' · 100 '}
            {code} = <Amount>{formatDisplayIn(base, hundred.value)}</Amount> {baseCurrency?.short ?? base}
          </>
        ) : null}
      </p>
      <MessageLine message={message} testId={testIdPrefix + '-message'} />
      <Button tone="tonal" block onClick={save} testId={testIdPrefix + '-save'}>
        {s.ratesSave}
      </Button>
    </div>
  );
}

export function RatesSection() {
  const [profile] = useStored(businessStore);
  const [rows] = useStored(currenciesStore);
  const [rates] = useStored(ratesStore);
  const base = displayCurrencyOf(profile);
  const others = effectiveCurrencies(profile, rows).filter((row) => row.enabled && row.code !== base);

  // Only show exchange rates when the user actually has more than one active currency.
  if (others.length === 0) return null;

  return (
    <Section
      title={s.ratesTitle}
      hint={s.ratesHint + ' (' + base + ')'}
      icon={<ArrowLeftRight size={18} />}
      testId="settings-rates"
    >
      {others.map((row) => (
        <RateRow
          key={row.code + base}
          profile={profile}
          code={row.code}
          rate={rateFor(rates, row.code)}
          testIdPrefix={'settings-rate-' + row.code}
        />
      ))}
    </Section>
  );
}
