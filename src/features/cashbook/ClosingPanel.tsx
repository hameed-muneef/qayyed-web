import { useState } from 'react';
import { BarChart3, CheckCircle2, ClipboardCheck } from 'lucide-react';
import { AmountInput } from '../../components/AmountInput';
import {
  parseAmountIn,
  subtractAmounts,
  type Minor,
  formatDisplayIn,
  formatMarkedIn,
} from '../../domain/money';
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
import type { InternalTransfer } from './extras';
import type { CurrencyExchange } from './exchange';
import { cashStrings as S } from './strings';
import { fullCurrencyName } from './flags';

interface Props {
  readonly today: string;
  readonly defaultCurrency: string;
  readonly currencies: readonly string[];
  /** The whole book, unfiltered: a closing is about the day's cash, not about the feed the merchant is looking at. */
  readonly items: readonly CashItem[];
  /** The book's transfers: money moved to or from the drawer is part of what should be in it. */
  readonly transfers: readonly InternalTransfer[];
  /** The book's currency exchanges: money changed at the drawer leaves it, and the count must not read as a shortage. */
  readonly exchanges: readonly CurrencyExchange[];
  readonly closings: readonly DailyClosing[];
  readonly closeDay: (day: string, currency: string, countedText: string, note: string) => CloseOutcome;
  readonly reviseDay: (
    day: string,
    currency: string,
    countedText: string,
    note: string,
    reason: string,
  ) => CloseOutcome;
  readonly onExportClosurePdf?: (dayIso: string, currency: string) => void;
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
 */
export function ClosingPanel({
  today,
  defaultCurrency,
  currencies,
  items,
  transfers,
  exchanges,
  closings,
  closeDay,
  reviseDay,
  onExportClosurePdf,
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
  const figures = blocked ? null : figuresFor(items, day, currency, undefined, transfers, exchanges);
  const stale = closing === undefined ? false : isStale(closing, items, transfers, exchanges);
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
      <div className="qy-stack" style={{ gap: '4px' }}>
        <div className="qy-inline">
          <ClipboardCheck size={18} aria-hidden="true" />
          <h2 className="qy-cash__section-title">{S.closingTitle}</h2>
        </div>
        <p className="qy-caption">{S.closingIntro}</p>
      </div>

      <div className="qy-cash__grid">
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
                {fullCurrencyName(code)}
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
                  {formatDisplayIn(blocker.currency, blocker.amountMinor)}
                </bdi>{' '}
                <span className="qy-cash__currency">{fullCurrencyName(blocker.currency)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <div className="qy-cash__closing-compare">
            <div className="qy-cash__field">
              <span>{S.closingExpected}</span>
              <p className="qy-cash__figure" data-testid="cashbook-closing-expected">
                {/* The expected figure can honestly be below zero, and the app prints no sign: the word «عجز» carries
                    it, the same way every other total in the book says it. Without the word, a drawer that is 500 short
                    reads as a drawer that should hold 500. */}
                <bdi className="qy-cash__amount-text" dir="ltr">
                  {formatMarkedIn(currency, figures === null ? (0 as Minor) : figures.expectedMinor)}
                </bdi>{' '}
                <span className="qy-cash__currency">{fullCurrencyName(currency)}</span>
              </p>
            </div>

            <label className="qy-cash__field">
              {S.closingCounted}
              <AmountInput
                data-testid="cashbook-closing-counted"
                placeholder="0.00"
                value={countedText}
                onValueChange={(next) => {
                  setCountedText(next);
                  setError(null);
                }}
              />
            </label>
          </div>

          <div className="qy-cash__grid">
            <label className="qy-cash__field">
              {S.closingNote}
              <input
                data-testid="cashbook-closing-note"
                placeholder="مثال: درج المساء"
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>

            {closing === undefined ? null : (
              <label className="qy-cash__field">
                {S.closingReason}
                <input
                  data-testid="cashbook-closing-reason"
                  placeholder="اذكر سبب التصحيح"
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
                {formatDisplayIn(currency, figures.nonCashMinor)}
              </bdi>{' '}
              · {String(figures.nonCashRows)} {figures.nonCashRows === 1 ? 'حركة' : 'حركات'}
            </p>
          ) : null}

          {previewDifference === null ? null : (
            <p className="qy-cash__sub" data-testid="cashbook-closing-preview">
              {S.closingDifference}:{' '}
              <strong>
                <bdi className="qy-cash__amount-text" dir="ltr">
                  {formatDisplayIn(currency, previewDifference)}
                </bdi>
              </strong>{' '}
              · <span className="qy-cash__tag">{statusLabel(statusOf(previewDifference))}</span>
            </p>
          )}

          {last === undefined ? (
            <p className="qy-caption" data-testid="cashbook-closing-none">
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
                  {formatDisplayIn(currency, last.countedMinor)}
                </bdi>
                {' · '}
                {S.closingDifference}:{' '}
                <bdi className="qy-cash__amount-text" dir="ltr" data-testid="cashbook-closing-difference">
                  {formatDisplayIn(currency, last.differenceMinor)}
                </bdi>{' '}
                ·{' '}
                <strong className="qy-cash__tag" data-testid="cashbook-closing-status">
                  {statusLabel(last.status)}
                </strong>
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
                className="qy-btn qy-btn--primary"
                data-testid="cashbook-closing-save"
                onClick={() => accept(closeDay(day, currency, countedText, note))}
              >
                <CheckCircle2 size={17} aria-hidden="true" />
                <span>{S.closingSave}</span>
              </button>
            ) : (
              <button
                type="button"
                className="qy-btn qy-btn--primary"
                data-testid="cashbook-closing-revise"
                onClick={() => accept(reviseDay(day, currency, countedText, note, reason))}
              >
                <CheckCircle2 size={17} aria-hidden="true" />
                <span>{S.closingRevise}</span>
              </button>
            )}
          </div>

          {onExportClosurePdf !== undefined && last !== undefined ? (
            <button
              type="button"
              className="qy-exec__quick-cta"
              data-testid="closing-export-intelligence-pdf"
              onClick={() => onExportClosurePdf(day, currency)}
            >
              <span className="qy-exec__quick-cta-ico" aria-hidden="true">
                <BarChart3 size={18} strokeWidth={2.2} />
              </span>
              <span className="qy-exec__quick-cta-text">
                <strong>تصدير تقرير الجرد والإغلاق (PDF)</strong>
                <span>مطابقة الدرج، توزيع السيولة، ومقارنة الإغلاقات — جاهز للاعتماد</span>
              </span>
            </button>
          ) : null}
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
