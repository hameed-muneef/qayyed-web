/**
 * Debt Installments & Payment Promises Panel ("جدولة الأقساط ومواعيد السداد").
 *
 * Embedded inside PartyView so merchants/individuals can schedule a payment promise date
 * or divide a balance into N equal weekly/monthly installments, track due dates, and mark paid.
 */

import { CalendarClock, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AmountInput } from '../../components/AmountInput';
import { CURRENCIES, exponentOf } from '../../domain/currencies';
import { formatIn } from '../../domain/money';
import type { Side } from '../../domain/types';
import { daysBetween, todayIso } from '../../lib/dates';
import {
  createInstallmentSchedule,
  installmentsStore,
  removeInstallment,
  type DebtInstallment,
  type InstallmentCadence,
} from './installments';
import { payInstallment } from './payInstallment';
import { useStored } from './useStored';

interface InstallmentsPanelProps {
  readonly partyId: string;
  readonly defaultCurrency: string;
  readonly defaultSide: Side;
}

export function InstallmentsPanel({ partyId, defaultCurrency, defaultSide }: InstallmentsPanelProps) {
  const all = useStored(installmentsStore);
  const today = todayIso();

  const [openForm, setOpenForm] = useState(false);
  const [side, setSide] = useState<Side>(defaultSide);
  const [currency, setCurrency] = useState(defaultCurrency);
  const [totalText, setTotalText] = useState('');
  const [firstDate, setFirstDate] = useState(today);
  const [cadence, setCadence] = useState<InstallmentCadence>('monthly');
  const [countText, setCountText] = useState('3');
  const [note, setNote] = useState('');
  const [payingId, setPayingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ readonly tone: 'ok' | 'error'; readonly text: string } | null>(
    null,
  );

  const settle = async (inst: DebtInstallment): Promise<void> => {
    if (payingId !== null) return;
    setPayingId(inst.id);
    setFeedback(null);
    const res = await payInstallment(inst, today);
    setPayingId(null);
    if (!res.ok) {
      setFeedback({ tone: 'error', text: res.reason });
      return;
    }
    setFeedback({ tone: 'ok', text: `تم تسجيل سداد القسط في الدفتر (${res.entry.reference}).` });
  };

  useEffect(() => {
    setSide(defaultSide);
    setCurrency(defaultCurrency);
    setFeedback(null);
    setOpenForm(false);
  }, [partyId, defaultCurrency, defaultSide]);

  const partyInstallments = useMemo(
    () => all.filter((i) => i.partyId === partyId).sort((a, b) => a.dueDateIso.localeCompare(b.dueDateIso)),
    [all, partyId],
  );

  const savePlan = (): void => {
    const res = createInstallmentSchedule({
      partyId,
      side,
      currency,
      totalAmountText: totalText,
      firstDueDateIso: firstDate,
      count: cadence === 'single' ? 1 : Number.parseInt(countText, 10) || 2,
      cadence,
      note,
    });
    if (!res.ok) {
      setFeedback({ tone: 'error', text: res.reason });
      return;
    }
    setTotalText('');
    setNote('');
    setOpenForm(false);
    setFeedback({
      tone: 'ok',
      text:
        res.items.length === 1
          ? 'تم تسجيل موعد السداد بنجاح.'
          : `تمت جدولة ${String(res.items.length)} أقساط بنجاح.`,
    });
  };

  return (
    <section className="qy-card qy-stack" data-testid="party-installments">
      <div className="qy-row">
        <h3 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <CalendarClock size={17} aria-hidden="true" />
          <span>جدولة الأقساط ومواعيد السداد</span>
        </h3>
        <button
          type="button"
          className="qy-btn qy-btn--tonal qy-btn--sm"
          data-testid="installments-add-toggle"
          onClick={() => {
            setOpenForm((v) => !v);
            setFeedback(null);
          }}
        >
          <Plus size={14} aria-hidden="true" />
          <span>{openForm ? 'إغلاق' : 'جدولة سداد'}</span>
        </button>
      </div>

      {feedback !== null ? (
        <p className={feedback.tone === 'error' ? 'qy-debts__refusal' : 'qy-debts__ok'} role="status">
          {feedback.text}
        </p>
      ) : null}

      {openForm ? (
        <div className="qy-stack" style={{ paddingTop: 8, borderTop: '1px solid var(--qy-border)' }}>
          <div className="qy-grid-2">
            <label className="qy-debts__field">
              <span className="qy-caption">الجهة</span>
              <select className="qy-select" value={side} onChange={(e) => setSide(e.target.value as Side)}>
                <option value="RECEIVABLE">تحصيل لك</option>
                <option value="PAYABLE">سداد عليك</option>
              </select>
            </label>
            <label className="qy-debts__field">
              <span className="qy-caption">نوع الجدولة</span>
              <select
                className="qy-select"
                value={cadence}
                onChange={(e) => setCadence(e.target.value as InstallmentCadence)}
              >
                <option value="monthly">أقساط شهرية</option>
                <option value="weekly">أقساط أسبوعية</option>
                <option value="single">وعد سداد (دفعة واحدة)</option>
              </select>
            </label>
          </div>

          <div className="qy-grid-2">
            <label className="qy-debts__field">
              <span className="qy-caption">إجمالي المبلغ</span>
              <AmountInput
                className="qy-input"
                placeholder="0.00"
                exponent={exponentOf(currency)}
                value={totalText}
                data-testid="installments-amount"
                onValueChange={setTotalText}
              />
            </label>
            <label className="qy-debts__field">
              <span className="qy-caption">العملة</span>
              <select className="qy-select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.nameAr} ({c.code})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="qy-grid-2">
            <label className="qy-debts__field">
              <span className="qy-caption">{cadence === 'single' ? 'تاريخ الوعد' : 'تاريخ أول قسط'}</span>
              <input
                type="date"
                className="qy-input"
                value={firstDate}
                data-testid="installments-date"
                onChange={(e) => setFirstDate(e.target.value)}
              />
            </label>
            {cadence !== 'single' ? (
              <label className="qy-debts__field">
                <span className="qy-caption">عدد الأقساط</span>
                <input
                  type="number"
                  min={2}
                  max={24}
                  className="qy-input"
                  value={countText}
                  data-testid="installments-count"
                  onChange={(e) => setCountText(e.target.value)}
                />
              </label>
            ) : (
              <label className="qy-debts__field">
                <span className="qy-caption">ملاحظة</span>
                <input
                  className="qy-input"
                  placeholder="اختياري"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            )}
          </div>

          <button
            type="button"
            className="qy-btn qy-btn--primary"
            data-testid="installments-save"
            onClick={savePlan}
          >
            حفظ الجدول
          </button>
        </div>
      ) : null}

      {partyInstallments.length === 0 ? (
        <p className="qy-caption" style={{ margin: 0 }}>
          لا توجد أقساط أو مواعيد سداد مجدولة لهذا الطرف بعد.
        </p>
      ) : (
        <div className="qy-stack">
          {partyInstallments.map((inst) => {
            const paid = inst.paidAtIso !== null;
            const diff = daysBetween(today, inst.dueDateIso);
            const dotColor = paid ? '#10b981' : diff < 0 ? '#ef4444' : diff === 0 ? '#f59e0b' : '#6d28d9';
            const statusText = paid
              ? `مسدّد (${inst.paidAtIso})`
              : diff < 0
                ? `متأخر ${String(Math.abs(diff))} يوم`
                : diff === 0
                  ? 'مستحق اليوم'
                  : `بعد ${String(diff)} يوم`;

            return (
              <div key={inst.id} className="qy-debts__row" data-testid={`installment-row-${inst.id}`}>
                <div className="qy-debts__rowmain">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: dotColor,
                        flexShrink: 0,
                      }}
                      aria-hidden="true"
                    />
                    <span className="qy-amount">{formatIn(inst.currency, inst.amountMinor)}</span>{' '}
                    <span>{inst.currency}</span>
                    {inst.totalCount > 1 ? (
                      <span className="qy-caption">
                        (قسط {String(inst.index)}/{String(inst.totalCount)})
                      </span>
                    ) : null}
                  </span>
                  <span className="qy-caption">
                    {inst.dueDateIso} · {statusText}
                  </span>
                </div>

                <div className="qy-inline">
                  {!paid ? (
                    <button
                      type="button"
                      className="qy-btn qy-btn--tonal qy-btn--sm"
                      disabled={payingId === inst.id}
                      onClick={() => void settle(inst)}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      <span>{payingId === inst.id ? 'جارٍ التسجيل…' : 'تم السداد'}</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="qy-btn qy-btn--ghost qy-btn--sm"
                    aria-label="حذف القسط"
                    onClick={() => removeInstallment(inst.id)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
