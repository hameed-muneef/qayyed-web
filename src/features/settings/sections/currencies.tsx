/** Which currencies the book keeps, and how many decimals each one is printed with. */

import { Coins, Plus } from 'lucide-react';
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
    <Section
      title={s.currenciesTitle}
      hint={s.currenciesHint}
      icon={<Coins size={18} />}
      testId="settings-currencies"
    >
      <ul className="qy-stack qy-list-plain" style={{ gap: 8 }}>
        {current
          .filter((row) => row.enabled)
          .map((row) => {
            const currency = currencyOf(row.code);
            const isBase = row.code === base;
            return (
              <li
                key={row.code}
                className="qy-more__sub-row qy-more__sub-row--currency"
                data-testid={'settings-currency-' + row.code}
              >
                <div className="qy-more__sub-row-body">
                  <div className="qy-inline" style={{ gap: 6 }}>
                    <strong className="qy-more__sub-row-title">{row.code}</strong>
                    <span className="qy-muted" style={{ fontSize: '0.84rem' }}>
                      {currency?.nameAr ?? ''}
                    </span>
                    {isBase ? (
                      <span className="qy-caption" style={{ color: 'var(--qy-primary)', fontWeight: 700 }}>
                        · {s.currenciesBase}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="qy-inline" style={{ gap: 8, flexShrink: 0 }}>
                  <label className="qy-more__dec-label">
                    <span className="qy-caption">{s.currenciesDecimals}</span>
                    <input
                      className="qy-more__dec-input"
                      type="number"
                      min={0}
                      max={exponentOf(row.code)}
                      value={row.displayDecimals}
                      aria-label={`${s.currenciesDecimals} (${row.code})`}
                      data-testid={'settings-currency-decimals-' + row.code}
                      onChange={(event) => decimals(row.code, event.target.value)}
                    />
                  </label>
                  {isBase ? null : (
                    <Button
                      tone="ghost"
                      size="sm"
                      onClick={() => toggle(row.code, false)}
                      testId={'settings-currency-off-' + row.code}
                    >
                      {s.currenciesTurnOff}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
      </ul>

      {off.length === 0 ? null : (
        <div className="qy-more__add-curr">
          <SelectField
            label={s.currenciesAddLabel}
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
          <Button
            tone="tonal"
            icon={<Plus size={18} aria-hidden="true" />}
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
      )}

      <MessageLine message={message} testId="settings-currency-message" />
    </Section>
  );
}
