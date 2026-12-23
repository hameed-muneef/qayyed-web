import { useState } from 'react';
import { formatIn, parseAmountIn, subtractAmounts, type Minor } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import {
  blockingEntries,
  figuresFor,
  isStale,
  latestClosing,
  statusOf,
  type CloseOutcome,
  type ClosingStatus,
  type DailyClosing,
} from './closing';
import { cashStrings as S } from './strings';

interface Props {
  readonly today: string;
  readonly defaultCurrency: string;
  readonly currencies: readonly string[];
  /** The whole book, unfiltered: a closing is about the day's cash, not about the feed the merchant is looking at. */
  readonly items: readonly CashItem[];
  readonly closings: readonly DailyClosing[];
  readonly closeDay: (day: string, currency: string, countedText: string, note: string) => CloseOutcome;
  readonly reviseDay: (
    day: string,
    currency: string,
    countedText: string,
    note: string,
    reason: string,
  ) => CloseOutcome;
}

function currencyOptions(currencies: readonly string[], fallback: string): readonly string[] {
  if (fallback === '' || currencies.includes(fallback)) return currencies;
  return [fallback, ...currencies];
}

function statusLabel(status: ClosingStatus): string {
  if (status === 'BALANCED') return S.closingBalanced;
  return status === 'SHORTAGE' ? S.closingShortage : S.closingSurplus;
}

/**
 * إغلاق اليوم: what the book says should be in the drawer, what the merchant counted, and the difference.
 *
 * The expected figure is computed from the whole book on every render, never from the filtered feed: a merchant
 * who narrowed the feed to one category is still closing the day's cash. When the day's rows changed after it was
 * closed, the panel says so and offers a correction, which is a new revision with a reason.
 *
 * A day that holds a payment from the ledger whose payment method is not recorded cannot be closed at all. The
 * panel does not compute an expected figure for it, shows no difference, and offers no button: an expected figure
 * built on "this payment was probably cash" is an assumption, and a closing is the one row a merchant would trust
 * as the day's truth. It names the payment that blocks the save instead, party and reference, the way the feed
 * shows it, so he knows what to fix in the debts screen.
 */
export function ClosingPanel({
  today,
  defaultCurrency,
  currencies,
  items,
  closings,
  closeDay,
  reviseDay,
}: Props) {
  const options = currencyOptions(currencies, defaultCurrency);
  const [day, setDay] = useState(today);
  const [currency, setCurrency] = useState(defaultCurrency === '' ? (options[0] ?? '') : defaultCurrency);
  const [countedText, setCountedText] = useState('');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const blockers = blockingEntries(items, day, currency);
  const blocked = blockers.length > 0;

  const closing = blocked ? undefined : latestClosing(closings, day, currency);
  const last = closing === undefined ? undefined : closing.revisions[closing.revisions.length - 1];
  // Nothing is computed for a blocked day, so no figure on this panel can be read as the day's expected cash.
  const figures = blocked ? null : figuresFor(items, day, currency);
  const stale = closing === undefined ? false : isStale(closing, items);
  const previewCounted: Minor | null =
    blocked || countedText.trim() === '' ? null : parseAmountIn(currency, countedText.trim());
  const previewDifference: Minor | null =
    previewCounted === null || figures === null
      ? null
      : subtractAmounts(previewCounted, figures.expectedMinor);

  const accept = (outcome: CloseOutcome) => {
    if (outcome.ok) {
      setError(null);
      setCountedText('');
      setReason('');
      return;
    }
    setError(S.closingRefusals[outcome.reason]);
  };

  return (
    <section className="qy-cash__closing" data-testid="cashbook-closing" aria-label={S.closingTitle}>
      <h2 className="qy-cash__heading">{S.closingTitle}</h2>
      <p className="qy-muted">{S.closingIntro}</p>

      <div className="qy-cash__filter-grid">
        <label className="qy-cash__field">
          {S.closingDay}
          <input
            data-testid="cashbook-closing-day"
            type="date"
            max={today}
            value={day}
            onChange={(event) => {
              setDay(event.target.value);
              setError(null);
            }}
          />
        </label>

        <label className="qy-cash__field">
          {S.closingCurrency}
          <select
            data-testid="cashbook-closing-currency"
            value={currency}
            onChange={(event) => {
              setCurrency(event.target.value);
              setError(null);
            }}
          >
            {options.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>
      </div>

      {blocked ? (
        <div className="qy-cash__closing-blocked" data-testid="cashbook-closing-blocked">
          <p className="qy-cash__error" role="alert">
            {S.closingBlocked}
          </p>
          <p className="qy-cash__sub">{S.closingBlockedEntry}:</p>
          <ul className="qy-cash__closing-blockers">
            {blockers.map((blocker) => (
              <li key={blocker.id} data-testid={`cashbook-closing-blocker-${blocker.id}`}>
                <span>{blocker.partyName ?? S.closingBlockedUnknownParty}</span>
                {blocker.reference === null ? null : <span className="qy-muted"> · {blocker.reference}</span>}
                {' · '}
                <bdi className="qy-cash__amount-text" dir="ltr">
                  {formatIn(blocker.currency, blocker.amountMinor)}
                </bdi>{' '}
                <span className="qy-cash__currency">{blocker.currency}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <div className="qy-cash__filter-grid">
            <div className="qy-cash__field">
              <span>{S.closingExpected}</span>
              <p className="qy-cash__figure" data-testid="cashbook-closing-expected">
                <bdi className="qy-cash__amount-text" dir="ltr">
                  {formatIn(currency, figures === null ? (0 as Minor) : figures.expectedMinor)}
                </bdi>{' '}
                <span className="qy-cash__currency">{currency}</span>
              </p>
            </div>

            <label className="qy-cash__field">
              {S.closingCounted}
              <input
                data-testid="cashbook-closing-counted"
                inputMode="decimal"
                value={countedText}
                onChange={(event) => {
                  setCountedText(event.target.value);
                  setError(null);
                }}
              />
            </label>

            <label className="qy-cash__field">
              {S.closingNote}
              <input
                data-testid="cashbook-closing-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>

            {closing === undefined ? null : (
              <label className="qy-cash__field">
                {S.closingReason}
                <input
                  data-testid="cashbook-closing-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
            )}
          </div>

          {figures !== null && figures.nonCashRows > 0 ? (
            <p className="qy-cash__sub" data-testid="cashbook-closing-noncash">
              {S.closingNonCash}:{' '}
              <bdi className="qy-cash__amount-text" dir="ltr">
                {formatIn(currency, figures.nonCashMinor)}
              </bdi>{' '}
              <span className="qy-cash__tag">{String(figures.nonCashRows)}</span>
            </p>
          ) : null}

          {previewDifference === null ? null : (
            <p className="qy-cash__sub" data-testid="cashbook-closing-preview">
              {S.closingDifference}:{' '}
              <bdi className="qy-cash__amount-text" dir="ltr">
                {formatIn(currency, previewDifference)}
              </bdi>{' '}
              <span className="qy-cash__tag">{statusLabel(statusOf(previewDifference))}</span>
            </p>
          )}

          {last === undefined ? (
            <p className="qy-muted" data-testid="cashbook-closing-none">
              {S.closingNone}
            </p>
          ) : (
            <div className="qy-cash__closing-last" data-testid="cashbook-closing-last">
              <p className="qy-cash__sub">
                {S.closingRevision}{' '}
                <bdi className="qy-cash__amount-text" dir="ltr" data-testid="cashbook-closing-revision">
                  {String(last.revision)}
                </bdi>
                {' · '}
                {S.closingCounted}:{' '}
                <bdi className="qy-cash__amount-text" dir="ltr" data-testid="cashbook-closing-counted-value">
                  {formatIn(currency, last.countedMinor)}
                </bdi>
                {' · '}
                {S.closingDifference}:{' '}
                <bdi className="qy-cash__amount-text" dir="ltr" data-testid="cashbook-closing-difference">
                  {formatIn(currency, last.differenceMinor)}
                </bdi>{' '}
                <span className="qy-cash__tag" data-testid="cashbook-closing-status">
                  {statusLabel(last.status)}
                </span>
              </p>
              {last.correctionReason === null ? null : (
                <p className="qy-cash__sub" data-testid="cashbook-closing-reason-shown">
                  {last.correctionReason}
                </p>
              )}
            </div>
          )}

          {stale ? (
            <p className="qy-cash__error" role="alert" data-testid="cashbook-closing-stale">
              {S.closingStale}
            </p>
          ) : null}

          <div className="qy-cash__actions">
            {closing === undefined ? (
              <button
                type="button"
                data-testid="cashbook-closing-save"
                onClick={() => accept(closeDay(day, currency, countedText, note))}
              >
                {S.closingSave}
              </button>
            ) : (
              <button
                type="button"
                data-testid="cashbook-closing-revise"
                onClick={() => accept(reviseDay(day, currency, countedText, note, reason))}
              >
                {S.closingRevise}
              </button>
            )}
          </div>
        </>
      )}

      {error === null ? null : (
        <p className="qy-cash__error" role="alert" data-testid="cashbook-closing-error">
          {error}
        </p>
      )}
    </section>
  );
}
