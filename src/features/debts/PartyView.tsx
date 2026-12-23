import { MessageCircle, Phone } from 'lucide-react';
import { useMemo, useState } from 'react';
import { todayIso } from '../../lib/dates';
import { formatIn } from '../../domain/money';
import { allocationsStore, entriesStore, partiesStore } from './store';
import { useStored } from './useStored';
import { partyBalances } from './selectors';
import { depositToWallet, setPartyArchived } from './write';
import { walletBalances } from './wallet';
import { debtsWords, PERSONAL, REFUSALS, S, type RefusalCode } from './strings';
import { useMode } from '../../i18n/mode';
import { currencyLabel, defaultCurrencyFor } from './format';
import { EntryForm } from './EntryForm';
import { StatementTable } from './StatementTable';

interface Props {
  readonly partyId: string;
  readonly onBack: () => void;
  readonly onOpenEntry: (entryId: string) => void;
}

type FormState = { readonly side: 'RECEIVABLE' | 'PAYABLE'; readonly type: 'DEBT' | 'PAYMENT' } | null;

/** One person: their balances, their rows, and the buttons that add to either. */
export function PartyView({ partyId, onBack, onOpenEntry }: Props) {
  // The book's own words for the two directions (object P: «عليه دين» / «له دين»).
  const words = debtsWords(useMode() === 'personal');
  const parties = useStored(partiesStore);
  const entries = useStored(entriesStore);
  const [form, setForm] = useState<FormState>(null);
  const [refusal, setRefusal] = useState<RefusalCode | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const allocations = useStored(allocationsStore);
  const party = parties.find((candidate) => candidate.id === partyId);
  const balances = useMemo(() => partyBalances(entries, partyId), [entries, partyId]);
  // The prepaid wallet: what this person has handed over that no debt is using yet (Store.kt:295-388).
  const held = useMemo(
    () => walletBalances(entries, allocations).filter((row) => row.partyId === partyId),
    [entries, allocations, partyId],
  );

  if (party === undefined) {
    return (
      <section className="qy-debts">
        <p className="qy-debts__refusal">{REFUSALS.partyMissing}</p>
        <button type="button" className="qy-btn qy-btn--tonal" onClick={onBack}>
          {S.back}
        </button>
      </section>
    );
  }

  const archive = async (archived: boolean): Promise<void> => {
    const result = await setPartyArchived(party.id, archived);
    if (!result.ok) {
      setRefusal(result.code);
      return;
    }
    setRefusal(null);
    setMessage(archived ? S.archiveDone : S.restoreDone);
  };

  return (
    <section className="qy-debts" data-testid="party-view">
      <div className="qy-debts__actions">
        <button type="button" className="qy-btn qy-btn--tonal" onClick={onBack}>
          {S.back}
        </button>
      </div>

      <div className="qy-card qy-stack">
        <h2 className="qy-debts__name">{party.name}</h2>
        <div className="qy-debts__tags">
          {party.isCustomer ? <span className="qy-debts__tag">{S.customerTag}</span> : null}
          {party.isSupplier ? <span className="qy-debts__tag">{S.supplierTag}</span> : null}
          {party.archivedAt === null ? null : (
            <span className="qy-debts__tag qy-debts__tag--warn">{S.archivedTag}</span>
          )}
        </div>
        {party.phone === null ? null : (
          <div className="qy-debts__reach">
            <p className="qy-caption" dir="ltr">
              {party.phone}
            </p>
            <div className="qy-debts__actions qy-debts__actions--grid">
              <a
                className="qy-btn qy-btn--tonal"
                href={'tel:' + party.phone.replace(/[^+\d]/g, '')}
                data-testid="party-call"
              >
                <Phone size={18} aria-hidden="true" />
                {S.call}
              </a>
              <a
                className="qy-btn qy-btn--tonal"
                href={'https://wa.me/' + party.phone.replace(/\D/g, '')}
                target="_blank"
                rel="noreferrer"
                data-testid="party-whatsapp"
              >
                <MessageCircle size={18} aria-hidden="true" />
                {S.whatsapp}
              </a>
            </div>
          </div>
        )}
        {party.archivedAt === null ? null : <p className="qy-caption">{S.archivedNotice}</p>}

        {balances.length === 0 ? (
          <p className="qy-caption">{S.noBalance}</p>
        ) : (
          <div className="qy-debts__grid">
            {balances.map((row) => (
              <div key={row.side + row.currency} className="qy-debts__money">
                <span className="qy-caption">
                  {row.side === 'RECEIVABLE' ? words.owedToYou : words.owedByYou}
                </span>
                <span
                  className={row.side === 'RECEIVABLE' ? 'qy-debts__money-in' : 'qy-debts__money-out'}
                  data-testid="party-total"
                >
                  <bdi className="qy-figure" dir="ltr"><span className="qy-amount">{formatIn(row.currency, row.balance)}</span><span className="qy-cur">{currencyLabel(row.currency)}</span></bdi>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {party.archivedAt === null ? (
        <div className="qy-debts__actions qy-debts__actions--grid">
          {party.isCustomer ? (
            <>
              <button
                type="button"
                className="qy-btn qy-btn--primary"
                onClick={() => setForm({ side: 'RECEIVABLE', type: 'DEBT' })}
              >
                {S.formDebtYou}
              </button>
              <button
                type="button"
                className="qy-btn qy-btn--tonal"
                onClick={() => setForm({ side: 'RECEIVABLE', type: 'PAYMENT' })}
              >
                {S.addPaymentFor}
              </button>
            </>
          ) : null}
          {party.isSupplier ? (
            <>
              <button
                type="button"
                className="qy-btn qy-btn--primary"
                onClick={() => setForm({ side: 'PAYABLE', type: 'DEBT' })}
              >
                {S.formDebtOn}
              </button>
              <button
                type="button"
                className="qy-btn qy-btn--tonal"
                onClick={() => setForm({ side: 'PAYABLE', type: 'PAYMENT' })}
              >
                {S.addPaymentFor}
              </button>
            </>
          ) : null}
          <button type="button" className="qy-btn qy-btn--tonal" onClick={() => void archive(true)}>
            {S.archive}
          </button>
        </div>
      ) : (
        <div className="qy-debts__actions">
          <button type="button" className="qy-btn qy-btn--tonal" onClick={() => void archive(false)}>
            {S.restore}
          </button>
        </div>
      )}

      {refusal === null ? null : (
        <p className="qy-debts__refusal" role="alert">
          {REFUSALS[refusal]}
        </p>
      )}
      {message === null ? null : <p className="qy-debts__ok">{message}</p>}

      {form === null ? null : (
        <EntryForm
          party={party}
          side={form.side}
          type={form.type}
          defaultCurrency={defaultCurrencyFor(entries, party.id)}
          onCancel={() => setForm(null)}
          onSaved={(entry) => {
            setForm(null);
            setMessage(S.savedEntry);
            onOpenEntry(entry.id);
          }}
        />
      )}

      <WalletCard
        partyId={party.id}
        held={held}
        side={held[0]?.side ?? (party.isCustomer ? 'RECEIVABLE' : 'PAYABLE')}
        defaultCurrency={defaultCurrencyFor(entries, party.id)}
        onSaved={() => setMessage(S.savedEntry)}
      />

      <section className="qy-surface qy-stack" data-testid="party-statement">
        <div className="qy-card-head">
          <h2 className="qy-card-head__title">{S.statement}</h2>
        </div>
        <StatementTable party={party} entries={entries} />
      </section>
    </section>
  );
}

/**
 * The prepaid wallet on one person's page: what is held for them, and the deposit that puts money in it
 * (Screens.kt:2451-2515). A deposit is an ordinary payment marked as one, so it spreads over their debts oldest
 * first and the part no debt uses stays here.
 */
function WalletCard({
  partyId,
  held,
  side,
  defaultCurrency,
  onSaved,
}: {
  readonly partyId: string;
  readonly held: readonly { readonly currency: string; readonly side: 'RECEIVABLE' | 'PAYABLE'; readonly balance: number }[];
  readonly side: 'RECEIVABLE' | 'PAYABLE';
  readonly defaultCurrency: string;
  readonly onSaved: () => void;
}) {
  const [amountText, setAmountText] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [refusal, setRefusal] = useState<RefusalCode | null>(null);
  const [busy, setBusy] = useState(false);
  const currencies = [...new Set(held.map((row) => row.currency))];
  const shown = currencies.length > 0 ? currencies : defaultCurrency === '' ? [] : [defaultCurrency];

  const submit = async (): Promise<void> => {
    setBusy(true);
    const result = await depositToWallet({
      partyId,
      type: 'PAYMENT',
      side,
      currency,
      amountText,
      entryDate: todayIso(),
      dueDate: '',
      description: '',
    });
    setBusy(false);
    if (!result.ok) {
      setRefusal(result.code);
      return;
    }
    setRefusal(null);
    setAmountText('');
    onSaved();
  };

  return (
    <section className="qy-surface qy-stack" data-testid="party-wallet">
      <div className="qy-card-head">
        <h2 className="qy-card-head__title">{PERSONAL.walletBalance}</h2>
      </div>
      {shown.length === 0 ? null : (
        <div className="qy-stats">
          {shown.map((code) => {
            const row = held.find((each) => each.currency === code);
            return (
              <div className="qy-stats__figure" key={code} data-testid="party-wallet-balance">
                <span className="qy-caption">{currencyLabel(code)}</span>
                <strong className="qy-stats__value">{formatIn(code, (row?.balance ?? 0) as never)}</strong>
              </div>
            );
          })}
        </div>
      )}
      <form
        className="qy-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="qy-field">
          <span className="qy-caption">{PERSONAL.walletDepositAmount}</span>
          <span className="qy-wallet__amount">
            <input
              className="qy-input"
              inputMode="numeric"
              data-testid="wallet-amount"
              aria-label={PERSONAL.walletDepositAmount + ' ' + currencyLabel(currency)}
              placeholder="0"
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
            />
            {/* The currency sits in the field: the same digits are a different sum in a currency with another exponent. */}
            <span className="qy-wallet__currency" data-testid="wallet-amount-currency">
              {currencyLabel(currency)}
            </span>
          </span>
        </label>
        {shown.length > 1 ? (
          <label className="qy-field">
            <span className="qy-caption">{S.currency}</span>
            <select
              className="qy-input"
              data-testid="wallet-currency"
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
            >
              {shown.map((code) => (
                <option key={code} value={code}>
                  {currencyLabel(code)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {refusal === null ? null : (
          <p className="qy-debts__refusal" role="alert">
            {REFUSALS[refusal]}
          </p>
        )}
        <button
          type="submit"
          className="qy-btn qy-btn--primary"
          data-testid="wallet-deposit"
          disabled={busy || amountText.trim() === ''}
        >
          {busy ? S.saving : PERSONAL.walletDeposit}
        </button>
      </form>
    </section>
  );
}
