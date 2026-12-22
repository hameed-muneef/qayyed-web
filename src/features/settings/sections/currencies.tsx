/** Which currencies the book keeps, and how many decimals each one is printed with. */

import { useState } from 'react';
import { CURRENCIES, currencyOf, exponentOf } from '../../../domain/currencies';
import { Button, MessageLine, Section, SelectField, type Message } from '../fields';
import { useStored } from '../hooks';
import { baseCurrencyOf, effectiveCurrencies, setCurrencyOn, setDisplayDecimals } from '../rules';
import { businessStore, currenciesStore } from '../store';
import { refusal, s } from '../strings';

export function CurrenciesSection() {
  const [profile] = useStored(businessStore);
  const [rows, writeRows] = useStored(currenciesStore);
  const [message, setMessage] = useState<Message | null>(null);
  const [pick, setPick] = useState('');

  const current = effectiveCurrencies(profile, rows);
  const base = baseCurrencyOf(profile);
  const off = CURRENCIES.filter(
    (currency) => !current.some((row) => row.code === currency.code && row.enabled),
  );

  const toggle = (code: string, on: boolean): void => {
    const next = setCurrencyOn(profile, current, code, on);
    if (!next.ok) {
      setMessage({ tone: 'error', text: refusal[next.reason] });
      return;
    }
    writeRows(next.value);
    setMessage({ tone: 'ok', text: s.currenciesSaved });
  };

  const decimals = (code: string, text: string): void => {
    const value = Number(text);
    const next = setDisplayDecimals(profile, current, code, Number.isInteger(value) ? value : -1);
    if (!next.ok) {
      setMessage({ tone: 'error', text: refusal[next.reason] });
      return;
    }
    writeRows(next.value);
    setMessage({ tone: 'ok', text: s.currenciesSaved });
  };

  return (
    <Section title={s.currenciesTitle} hint={s.currenciesHint} testId="settings-currencies">
      <ul className="qy-stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {current
          .filter((row) => row.enabled)
          .map((row) => {
            const currency = currencyOf(row.code);
            const isBase = row.code === base;
            return (
              <li key={row.code} className="qy-stack" style={{ gap: 4 }}>
                <div className="qy-notice" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>
                    <strong>{row.code}</strong> <span className="qy-muted">{currency?.nameAr ?? ''}</span>
                    {isBase ? <span className="qy-chip">{s.currenciesBase}</span> : null}
                  </span>
                  {isBase ? null : (
                    <Button
                      tone="tonal"
                      onClick={() => toggle(row.code, false)}
                      testId={'settings-currency-off-' + row.code}
                    >
                      {s.currenciesTurnOff}
                    </Button>
                  )}
                </div>
                <label className="qy-field">
                  <span className="qy-label">
                    {s.currenciesDecimals} ({row.code})
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={exponentOf(row.code)}
                    value={row.displayDecimals}
                    data-testid={'settings-currency-decimals-' + row.code}
                    onChange={(event) => decimals(row.code, event.target.value)}
                  />
                </label>
              </li>
            );
          })}
      </ul>

      {off.length === 0 ? null : (
        <div className="qy-stack">
          <SelectField
            label={s.currenciesTitle}
            value={pick}
            options={[
              { value: '', label: '— اختر عملة —' },
              ...off.map((currency) => ({
                value: currency.code,
                label: currency.code + ' — ' + currency.nameAr,
              })),
            ]}
            onChange={setPick}
            testId="settings-currency-pick"
          />
          <div>
            <Button
              tone="tonal"
              disabled={pick === ''}
              onClick={() => {
                if (pick === '') return;
                toggle(pick, true);
                setPick('');
              }}
              testId="settings-currency-add"
            >
              {s.currenciesTurnOn}
            </Button>
          </div>
        </div>
      )}

      <MessageLine message={message} testId="settings-currency-message" />
    </Section>
  );
}
