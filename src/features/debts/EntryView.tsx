import { useMemo, useState } from 'react';
import { isoDayOf } from '../../lib/dates';
import { Image as ImageIcon, MessageCircle } from 'lucide-react';
import { AmountInput } from '../../components/AmountInput';
import { ReceiptShareModal } from '../../components/report/ReceiptShareModal';
import type { ReceiptCardData } from '../../components/report/receiptCard';
import { type Minor, formatDisplayIn } from '../../domain/money';
import type { LedgerEntry } from '../../domain/types';
import { whatsappPhoneLink } from '../../lib/share';
import { businessStore, prefsStore } from '../settings/store';
import { allocationsStore, entriesStore, partiesStore } from './store';
import { useStored } from './useStored';
import { liveAllocations, partyBalances, paymentRemaining } from './selectors';
import { allocatePayment, autoSplit, oldestOpenDebts, reverseEntry, voidAllocation } from './write';
import { parsePositiveAmount } from './rules';
import { REFUSALS, S, type RefusalCode } from './strings';
import { amountForInput, currencyLabel, formatDay } from './format';
import { buildPaymentReceiptText } from './whatsapp';

interface Props {
  readonly entry: LedgerEntry;
  readonly onBack: () => void;
}

/** One entry: what it is, what it covered, and the two ways it can still change (allocate, cancel). */
export function EntryView({ entry, onBack }: Props) {
  const entries = useStored(entriesStore);
  const allocations = useStored(allocationsStore);
  const parties = useStored(partiesStore);
  const prefs = useStored(prefsStore);
  const business = useStored(businessStore);

  const [reason, setReason] = useState('');
  const [confirmReverse, setConfirmReverse] = useState(false);
  const [split, setSplit] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<RefusalCode | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);

  const live = useMemo(() => liveAllocations(entries, allocations), [entries, allocations]);
  const reversed = entries.some(
    (candidate) => candidate.type === 'REVERSAL' && candidate.reversesEntryId === entry.id,
  );
  const party = parties.find((candidate) => candidate.id === entry.partyId);
  const remaining =
    entry.type === 'PAYMENT' ? paymentRemaining(entries, allocations, entry.id) : (0 as Minor);
  const openDebts =
    entry.type === 'PAYMENT' && !reversed ? oldestOpenDebts(entry.partyId, entry.side, entry.currency) : [];

  const mine = live.filter(
    (allocation) => allocation.paymentEntryId === entry.id || allocation.debtEntryId === entry.id,
  );

  const doAutoSplit = (): void => {
    const rows = autoSplit(entry, openDebts);
    const next: Record<string, string> = {};
    for (const row of rows) next[row.debtEntryId] = amountForInput(row.amountMinor, entry.currency);
    setSplit(next);
  };

  const saveSplit = async (): Promise<void> => {
    const rows: { debtEntryId: string; amountMinor: Minor }[] = [];
    for (const debt of openDebts) {
      const text = (split[debt.entry.id] ?? '').trim();
      if (text === '') continue;
      const parsed = parsePositiveAmount(entry.currency, text);
      if (!parsed.ok) {
        setRefusal(parsed.code);
        return;
      }
      rows.push({ debtEntryId: debt.entry.id, amountMinor: parsed.value });
    }
    if (rows.length === 0) {
      setRefusal('allocationNothing');
      return;
    }
    setBusy(true);
    const result = await allocatePayment(entry.id, rows);
    setBusy(false);
    if (!result.ok) {
      setRefusal(result.code);
      return;
    }
    setRefusal(null);
    setSplit({});
    setMessage(S.savedAllocation);
  };

  const doReverse = async (): Promise<void> => {
    setBusy(true);
    const result = await reverseEntry(entry.id, reason);
    setBusy(false);
    if (!result.ok) {
      setRefusal(result.code);
      return;
    }
    setRefusal(null);
    setConfirmReverse(false);
    setMessage(S.reverseDone);
  };

  const typeLabel =
    entry.type === 'DEBT' ? S.typeDebt : entry.type === 'PAYMENT' ? S.typePayment : S.typeReversal;

  const receiptHref =
    entry.type === 'PAYMENT' && !reversed && party !== undefined
      ? whatsappPhoneLink(
          party.phone,
          buildPaymentReceiptText({
            mode: prefs.mode,
            businessName: business.name,
            partyName: party.name,
            reference: entry.reference,
            dateIso: entry.entryDate,
            amountMinor: entry.amountMinor,
            currency: entry.currency,
            side: entry.side,
            note: entry.description,
          }),
        )
      : null;

  const partyBalanceAfter = useMemo(() => {
    if (party === undefined) return null;
    const rows = partyBalances(entries, party.id);
    const match = rows.find((r) => r.side === entry.side && r.currency === entry.currency);
    return match ? match.balance : (0 as Minor);
  }, [entries, party, entry.side, entry.currency]);

  const receiptCardData: ReceiptCardData | null =
    (entry.type === 'PAYMENT' || entry.type === 'DEBT') && !reversed && party !== undefined
      ? {
          receiptType:
            entry.type === 'PAYMENT'
              ? entry.side === 'RECEIVABLE'
                ? 'receipt'
                : 'voucher'
              : entry.side === 'RECEIVABLE'
                ? 'debt_receivable'
                : 'debt_payable',
          businessName: business.name,
          partyName: party.name,
          partyPhone: party.phone,
          reference: entry.reference,
          dateIso: entry.entryDate,
          dueDateIso: entry.dueDate,
          paidMinor: entry.amountMinor,
          remainingMinor: partyBalanceAfter,
          currency: entry.currency,
          note: entry.description,
        }
      : null;

  return (
    <section className="qy-debts" data-testid="entry-view">
      <div className="qy-debts__actions">
        <button type="button" className="qy-btn qy-btn--tonal" onClick={onBack}>
          {S.back}
        </button>
        {receiptCardData !== null ? (
          <button
            type="button"
            className="qy-btn qy-btn--primary"
            style={{ background: '#6d28d9', borderColor: '#6d28d9' }}
            data-testid={
              entry.type === 'PAYMENT' ? 'entry-payment-receipt-image' : 'entry-debt-receipt-image'
            }
            onClick={() => setReceiptModalOpen(true)}
          >
            <ImageIcon size={16} aria-hidden="true" />
            <span>{entry.type === 'PAYMENT' ? 'سند قبض / صرف (صورة وPDF)' : 'إيصال دين (صورة وواتساب)'}</span>
          </button>
        ) : null}
        {receiptHref !== null ? (
          <a
            href={receiptHref}
            target="_blank"
            rel="noreferrer"
            className="qy-btn qy-btn--tonal"
            data-testid="entry-payment-receipt"
          >
            <MessageCircle size={16} aria-hidden="true" />
            <span>إيصال نصي واتساب</span>
          </a>
        ) : null}
      </div>

      <ReceiptShareModal
        open={receiptModalOpen}
        data={receiptCardData}
        onClose={() => setReceiptModalOpen(false)}
      />

      <div className="qy-card qy-stack">
        <h2>
          {typeLabel} — {party?.name ?? ''}
        </h2>
        <div className="qy-debts__grid">
          <div className="qy-debts__money">
            <span className="qy-caption">{S.entryAmount}</span>
            <span>
              <span className="qy-amount">{formatDisplayIn(entry.currency, entry.amountMinor)}</span>{' '}
              {currencyLabel(entry.currency)}
            </span>
          </div>
          <div className="qy-debts__money">
            <span className="qy-caption">{S.entryDate}</span>
            <span>{formatDay(entry.entryDate)}</span>
          </div>
          <div className="qy-debts__money">
            <span className="qy-caption">{S.entryReference}</span>
            <span dir="ltr">{entry.reference}</span>
          </div>
          <div className="qy-debts__money">
            <span className="qy-caption">{entry.side === 'RECEIVABLE' ? S.owedToYou : S.owedByYou}</span>
            <span>{entry.dueDate === null ? '—' : formatDay(entry.dueDate)}</span>
          </div>
        </div>
        {entry.description === null ? null : <p className="qy-muted">{entry.description}</p>}
        {reversed ? <p className="qy-debts__refusal">{S.reversedNotice}</p> : null}
        {entry.type === 'PAYMENT' && !reversed ? (
          <p className="qy-caption">
            {S.unallocated}:{' '}
            <span className="qy-amount" data-testid="payment-remaining">
              {formatDisplayIn(entry.currency, remaining)}
            </span>{' '}
            {currencyLabel(entry.currency)}
          </p>
        ) : null}
      </div>

      {refusal === null ? null : (
        <p className="qy-debts__refusal" role="alert" data-testid="refusal">
          {REFUSALS[refusal]}
        </p>
      )}
      {message === null ? null : <p className="qy-debts__ok">{message}</p>}

      <div className="qy-card qy-stack">
        <h3>{S.allocations}</h3>
        {mine.length === 0 ? (
          <p className="qy-debts__empty">{S.allocateHint}</p>
        ) : (
          mine.map((allocation) => (
            <div key={allocation.id} className="qy-debts__row">
              <span className="qy-debts__rowmain">
                <span>
                  <span className="qy-amount">{formatDisplayIn(entry.currency, allocation.amountMinor)}</span>{' '}
                  {currencyLabel(entry.currency)}
                </span>
                <span className="qy-caption">{formatDay(isoDayOf(allocation.createdAt))}</span>
              </span>
              {allocation.voidedAt === null && !reversed ? (
                <button
                  type="button"
                  className="qy-btn qy-btn--tonal"
                  onClick={() => {
                    void voidAllocation(allocation.id).then((result) => {
                      if (!result.ok) setRefusal(result.code);
                    });
                  }}
                >
                  {S.cancel}
                </button>
              ) : (
                <span className="qy-debts__tag">{S.cancel}</span>
              )}
            </div>
          ))
        )}
      </div>

      {openDebts.length > 0 && remaining > 0 ? (
        <div className="qy-card qy-stack" data-testid="allocate-form">
          <h3>{S.allocateTitle}</h3>
          <p className="qy-caption">{S.allocateHint}</p>
          <div className="qy-debts__actions">
            <button type="button" className="qy-btn qy-btn--tonal" onClick={doAutoSplit}>
              {S.allocateAuto}
            </button>
          </div>
          {openDebts.map((debt) => (
            <label key={debt.entry.id} className="qy-debts__field">
              <span className="qy-label">
                {formatDay(debt.entry.entryDate)} · {S.debtRemaining}{' '}
                <span className="qy-amount">{formatDisplayIn(entry.currency, debt.remaining)}</span>
              </span>
              <AmountInput
                value={split[debt.entry.id] ?? ''}
                onValueChange={(next) => setSplit((current) => ({ ...current, [debt.entry.id]: next }))}
              />
            </label>
          ))}
          <div className="qy-debts__actions">
            <button
              type="button"
              className="qy-btn qy-btn--primary"
              disabled={busy}
              onClick={() => void saveSplit()}
            >
              {S.allocateSave}
            </button>
          </div>
        </div>
      ) : null}

      {entry.type === 'REVERSAL' || reversed ? null : (
        <div className="qy-card qy-stack">
          <h3>{S.reverse}</h3>
          {confirmReverse ? (
            <>
              <p>{S.reverseConfirm}</p>
              <label className="qy-debts__field">
                <span className="qy-label">{S.reverseReason}</span>
                <input value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
              <div className="qy-debts__actions">
                <button
                  type="button"
                  className="qy-btn qy-btn--rust"
                  disabled={busy}
                  onClick={() => void doReverse()}
                >
                  {S.reverse}
                </button>
                <button
                  type="button"
                  className="qy-btn qy-btn--tonal"
                  onClick={() => setConfirmReverse(false)}
                >
                  {S.cancel}
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="qy-btn qy-btn--tonal" onClick={() => setConfirmReverse(true)}>
              {S.reverse}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
