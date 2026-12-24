/**
 * Currency Exchange Sheet ("المصارفة والتحويل بين العملات").
 *
 * Converts funds between two currencies (Cash Drawer or Bank/Wallet) with exact integer Minor
 * arithmetic, without inflating Income or Expense totals in financial reports.
 */

import { ArrowLeftRight, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AmountInput } from '../../components/AmountInput';
import { CURRENCIES, exponentOf } from '../../domain/currencies';
import { formatIn } from '../../domain/money';
import { useStored } from '../debts/useStored';
import {
  cancelCurrencyExchange,
  currencyExchangesStore,
  recordCurrencyExchange,
} from './exchange';
import type { TransferChannel } from './extras';
import { fullCurrencyName } from './flags';

interface ExchangeModalProps {
  readonly open: boolean;
  readonly today: string;
  readonly defaultFromCurrency: string;
  readonly onClose: () => void;
  readonly onDone?: (toCurrency: string) => void;
}

export function ExchangeModal({
  open,
  today,
  defaultFromCurrency,
  onClose,
  onDone,
}: ExchangeModalProps) {
  const exchanges = useStored(currencyExchangesStore);
  const [fromCurrency, setFromCurrency] = useState(defaultFromCurrency);
  const [toCurrency, setToCurrency] = useState(() =>
    defaultFromCurrency === 'USD' ? 'YER' : 'USD',
  );
  const [fromChannel, setFromChannel] = useState<TransferChannel>('drawer');
  const [toChannel, setToChannel] = useState<TransferChannel>('drawer');
  const [fromAmount, setFromAmount] = useState('');
  const [toAmount, setToAmount] = useState('');
  const [rateNote, setRateNote] = useState('');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<{ readonly text: string; readonly tone: 'ok' | 'error' } | null>(null);

  useEffect(() => {
    if (!open) return;
    setFromCurrency(defaultFromCurrency);
    setToCurrency((cur) => (cur === defaultFromCurrency ? (defaultFromCurrency === 'USD' ? 'YER' : 'USD') : cur));
    setNotice(null);
  }, [open, defaultFromCurrency]);

  if (!open) return null;

  const submit = (): void => {
    const res = recordCurrencyExchange({
      dateIso: today,
      fromCurrency,
      fromAmountText: fromAmount,
      fromChannel,
      toCurrency,
      toAmountText: toAmount,
      toChannel,
      rateNote,
      note,
    });
    if (!res.ok) {
      const msg =
        res.reason === 'sameCurrency'
          ? 'اختر عملتين مختلفتين لإجراء المصارفة.'
          : res.reason === 'fromAmount'
            ? 'أدخل المبلغ المصروف (المحوّل منه) بشكل صحيح.'
            : res.reason === 'toAmount'
              ? 'أدخل المبلغ المستلم (المحوّل إليه) بشكل صحيح.'
              : 'تاريخ غير صالح.';
      setNotice({ text: msg, tone: 'error' });
      return;
    }
    setFromAmount('');
    setToAmount('');
    setRateNote('');
    setNote('');
    setNotice({
      text: `تمت المصارفة من ${fullCurrencyName(fromCurrency)} إلى ${fullCurrencyName(toCurrency)} دون احتسابها كدخل أو مصروف.`,
      tone: 'ok',
    });
    onDone?.(toCurrency);
  };

  const activeExchanges = exchanges.filter((ex) => !ex.cancelled);

  return (
    <div
      className="qy-cash__sheet"
      role="dialog"
      aria-modal="true"
      aria-label="المصارفة والتحويل بين العملات"
      data-testid="currency-exchange-modal"
      onClick={onClose}
    >
      <div className="qy-cash__sheet-panel qy-cash__sheet-panel--tall" onClick={(e) => e.stopPropagation()}>
        <div className="qy-cash__sheet-head">
          <h2 className="qy-cash__sheet-title">المصارفة وتحويل العملات</h2>
          <button type="button" className="qy-cash__close-btn" aria-label="إغلاق" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="qy-stack">
          <p className="qy-cash__sub" style={{ margin: 0 }}>
            تعديل السيولة بين عملتين (نقداً أو بنكاً) بسعر الصرف الفعلي دون تضخيم أرقام الدخل أو المصروف.
          </p>

          <div className="qy-cash__grid">
            <label className="qy-cash__field">
              <span>من عملة</span>
              <select
                value={fromCurrency}
                data-testid="exchange-from-currency"
                onChange={(e) => {
                  setFromCurrency(e.target.value);
                  setNotice(null);
                }}
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.nameAr} ({c.code})
                  </option>
                ))}
              </select>
            </label>

            <label className="qy-cash__field">
              <span>إلى عملة</span>
              <select
                value={toCurrency}
                data-testid="exchange-to-currency"
                onChange={(e) => {
                  setToCurrency(e.target.value);
                  setNotice(null);
                }}
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.nameAr} ({c.code})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="qy-cash__grid">
            <label className="qy-cash__field">
              <span>المبلغ المدفوع ({fromCurrency})</span>
              <AmountInput
                value={fromAmount}
                placeholder="0.00"
                exponent={exponentOf(fromCurrency)}
                data-testid="exchange-from-amount"
                onValueChange={(next) => {
                  setFromAmount(next);
                  setNotice(null);
                }}
              />
            </label>

            <label className="qy-cash__field">
              <span>المبلغ المستلم ({toCurrency})</span>
              <AmountInput
                value={toAmount}
                placeholder="0.00"
                exponent={exponentOf(toCurrency)}
                data-testid="exchange-to-amount"
                onValueChange={(next) => {
                  setToAmount(next);
                  setNotice(null);
                }}
              />
            </label>
          </div>

          <div className="qy-cash__grid">
            <label className="qy-cash__field">
              <span>وعاء الصرف</span>
              <select
                value={fromChannel}
                onChange={(e) => setFromChannel(e.target.value as TransferChannel)}
              >
                <option value="drawer">نقداً (الدرج)</option>
                <option value="bank">بنك / محفظة</option>
              </select>
            </label>
            <label className="qy-cash__field">
              <span>وعاء الاستلام</span>
              <select
                value={toChannel}
                onChange={(e) => setToChannel(e.target.value as TransferChannel)}
              >
                <option value="drawer">نقداً (الدرج)</option>
                <option value="bank">بنك / محفظة</option>
              </select>
            </label>
          </div>

          <div className="qy-cash__grid">
            <label className="qy-cash__field">
              <span>سعر الصرف (توثيق اختياري)</span>
              <input
                value={rateNote}
                placeholder="مثال: 1 دولار = 530 ريال"
                onChange={(e) => setRateNote(e.target.value)}
              />
            </label>
            <label className="qy-cash__field">
              <span>ملاحظة (اختياري)</span>
              <input
                value={note}
                placeholder="اسم الصراف أو البيان"
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </div>

          {notice !== null ? (
            <p className={notice.tone === 'error' ? 'qy-cash__error' : 'qy-cash__ok'} role="status">
              {notice.text}
            </p>
          ) : null}

          <button
            type="button"
            className="qy-cash__action-btn qy-cash__action-btn--income"
            data-testid="exchange-submit"
            onClick={submit}
          >
            <ArrowLeftRight size={17} aria-hidden="true" />
            <span>تنفيذ المصارفة</span>
          </button>

          {activeExchanges.length > 0 ? (
            <div className="qy-stack" style={{ marginTop: 8 }}>
              <strong className="qy-cash__section-title">آخر عمليات المصارفة</strong>
              <div className="qy-cash__tpl-list">
                {activeExchanges.slice(0, 8).map((ex) => (
                  <div key={ex.id} className="qy-cash__tpl-item">
                    <div className="qy-stack" style={{ gap: 2, minWidth: 0 }}>
                      <strong style={{ fontSize: '0.86rem' }}>
                        <bdi dir="ltr">{formatIn(ex.fromCurrency, ex.fromAmountMinor)}</bdi> {ex.fromCurrency}{' '}
                        ← <bdi dir="ltr">{formatIn(ex.toCurrency, ex.toAmountMinor)}</bdi> {ex.toCurrency}
                      </strong>
                      <span className="qy-cash__sub">
                        {ex.dateIso}
                        {ex.rateNote !== null ? ' · ' + ex.rateNote : ''}
                        {ex.note !== null ? ' · ' + ex.note : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="qy-cash__close-btn"
                      aria-label="إلغاء المصارفة"
                      onClick={() => cancelCurrencyExchange(ex.id)}
                    >
                      <RotateCcw size={15} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
