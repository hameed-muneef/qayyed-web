import { useMemo, useState } from 'react';
import { formatIn, type Minor } from '../../domain/money';
import { allocationsStore, entriesStore, partiesStore } from './store';
import { useStored } from './useStored';
import { liveAllocations, partyBalances, statementOf } from './selectors';
import { setPartyArchived } from './write';
import { REFUSALS, S, type RefusalCode } from './strings';
import { currencyLabel, defaultCurrencyFor, formatDay } from './format';
import { EntryForm } from './EntryForm';

interface Props {
  readonly partyId: string;
  readonly onBack: () => void;
  readonly onOpenEntry: (entryId: string) => void;
}

type FormState = { readonly side: 'RECEIVABLE' | 'PAYABLE'; readonly type: 'DEBT' | 'PAYMENT' } | null;

/** One person: their balances, their rows, and the buttons that add to either. */
export function PartyView({ partyId, onBack, onOpenEntry }: Props) {
  const parties = useStored(partiesStore);
  const entries = useStored(entriesStore);
  const allocations = useStored(allocationsStore);
  const [form, setForm] = useState<FormState>(null);
  const [refusal, setRefusal] = useState<RefusalCode | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const party = parties.find((candidate) => candidate.id === partyId);
  const balances = useMemo(() => partyBalances(entries, partyId), [entries, partyId]);
  const statement = useMemo(() => statementOf(entries, partyId), [entries, partyId]);
  const live = useMemo(() => liveAllocations(entries, allocations), [entries, allocations]);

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
          <p className="qy-caption" dir="ltr">
            {party.phone}
          </p>
        )}
        {party.archivedAt === null ? null : <p className="qy-caption">{S.archivedNotice}</p>}

        {balances.length === 0 ? (
          <p className="qy-caption">{S.noBalance}</p>
        ) : (
          <div className="qy-debts__grid">
            {balances.map((row) => (
              <div key={row.side + row.currency} className="qy-debts__money">
                <span className="qy-caption">{row.side === 'RECEIVABLE' ? S.owedToYou : S.owedByYou}</span>
                <span
                  className={row.side === 'RECEIVABLE' ? 'qy-debts__money-in' : 'qy-debts__money-out'}
                  data-testid="party-total"
                >
                  <span className="qy-amount">{formatIn(row.currency, row.balance)}</span>{' '}
                  {currencyLabel(row.currency)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {party.archivedAt === null ? (
        <div className="qy-debts__actions">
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

      <div className="qy-card qy-stack">
        <h3>{S.statement}</h3>
        {statement.length === 0 ? (
          <p className="qy-debts__empty">{S.emptyStatement}</p>
        ) : (
          <div className="qy-debts__statement">
            {statement
              .slice()
              .reverse()
              .map((row) => {
                const entry = row.entry;
                const label =
                  entry.type === 'DEBT'
                    ? S.typeDebt
                    : entry.type === 'PAYMENT'
                      ? S.typePayment
                      : S.typeReversal;
                const allocated = live
                  .filter((allocation) => allocation.debtEntryId === entry.id)
                  .reduce<Minor>(
                    (total, allocation) => (total + allocation.amountMinor) as Minor,
                    0 as Minor,
                  );
                return (
                  <div key={entry.id} className="qy-debts__srow">
                    <div className="qy-debts__rowmain">
                      <button
                        type="button"
                        className="qy-debts__linkish"
                        onClick={() => onOpenEntry(entry.id)}
                        data-testid="statement-row"
                      >
                        <span>{label}</span>{' '}
                        <span className="qy-debts__date">{formatDay(entry.entryDate)}</span>
                      </button>
                      <span className="qy-debts__smeta">
                        <span>{entry.side === 'RECEIVABLE' ? S.owedToYou : S.owedByYou}</span>
                        {entry.reference === '' ? null : <span dir="ltr">{entry.reference}</span>}
                        {entry.description === null ? null : <span>{entry.description}</span>}
                        {row.reversed ? (
                          <span className="qy-debts__tag qy-debts__tag--warn">{S.typeReversal}</span>
                        ) : null}
                        {allocated === 0 ? null : (
                          <span>
                            {S.allocatedTo}:{' '}
                            <span className="qy-amount">{formatIn(entry.currency, allocated)}</span>
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="qy-debts__money">
                      <span className="qy-amount">{formatIn(entry.currency, entry.amountMinor)}</span>
                      <span className="qy-caption">
                        {S.runningBalance}:{' '}
                        <span className="qy-amount">{formatIn(entry.currency, row.balance)}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </section>
  );
}
