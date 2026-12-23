import { useMemo, useState } from 'react';
import { formatIn } from '../../domain/money';
import { entriesStore, partiesStore } from './store';
import { useStored } from './useStored';
import { partyBalances } from './selectors';
import { setPartyArchived } from './write';
import { debtsWords, REFUSALS, S, type RefusalCode } from './strings';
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

  const party = parties.find((candidate) => candidate.id === partyId);
  const balances = useMemo(() => partyBalances(entries, partyId), [entries, partyId]);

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
                <span className="qy-caption">
                  {row.side === 'RECEIVABLE' ? words.owedToYou : words.owedByYou}
                </span>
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

      <section className="qy-surface qy-stack" data-testid="party-statement">
        <div className="qy-card-head">
          <h2 className="qy-card-head__title">{S.statement}</h2>
        </div>
        <StatementTable party={party} entries={entries} />
      </section>
    </section>
  );
}
