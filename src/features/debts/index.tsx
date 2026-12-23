import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { formatIn } from '../../domain/money';
import { todayIso } from '../../lib/dates';
import type { Party } from '../../domain/types';
import { auditStore, allocationsStore, entriesStore, partiesStore } from './store';
import { useStored } from './useStored';
import { balancesByParty, openDebts, searchParties } from './selectors';
import { walletBalances } from './wallet';
import { addParty } from './write';
import { firstBroken } from './audit';
import { actionLabel, debtsWords, partyWords, REFUSALS, S, type RefusalCode } from './strings';
import { useMode } from '../../i18n/mode';
import { currencyLabel, formatDay } from './format';
import { PartyView } from './PartyView';
import { EntryView } from './EntryView';
import './debts.css';

type Filter = 'all' | 'customers' | 'suppliers' | 'archived' | 'debtor' | 'creditor' | 'settled';
type Tab = 'mine' | 'theirs' | 'parties' | 'log';

type View =
  | { readonly kind: 'list' }
  | { readonly kind: 'party'; readonly partyId: string }
  | { readonly kind: 'entry'; readonly entryId: string; readonly partyId: string };

/** The filter row, in this book's words: the personal book names the two lists for the debt. */
function filtersFor(personal: boolean): readonly { readonly id: Filter; readonly label: string }[] {
  const words = partyWords(personal);
  // The personal book has one list of people, filtered by which way the balance stands rather than by a
  // customer or a supplier role (PeopleScreen.kt:168: الكل، عليه دين، له دين، الحساب مصفى).
  if (personal) {
    return [
      { id: 'all', label: S.filters.all },
      { id: 'debtor', label: words.partyDebtor },
      { id: 'creditor', label: words.partyCreditor },
      { id: 'settled', label: words.noBalance },
    ];
  }
  return [
    { id: 'all', label: S.filters.all },
    { id: 'customers', label: words.debtors },
    { id: 'suppliers', label: words.creditors },
    { id: 'archived', label: S.filters.archived },
  ];
}

export default function DebtsScreen() {
  const parties = useStored(partiesStore);
  const [view, setView] = useState<View>({ kind: 'list' });

  if (view.kind === 'party') {
    return (
      <PartyView
        partyId={view.partyId}
        onBack={() => setView({ kind: 'list' })}
        onOpenEntry={(entryId) => setView({ kind: 'entry', entryId, partyId: view.partyId })}
      />
    );
  }

  if (view.kind === 'entry') {
    return (
      <EntryScreen entryId={view.entryId} onBack={() => setView({ kind: 'party', partyId: view.partyId })} />
    );
  }

  return <DebtsList parties={parties} onOpenParty={(partyId) => setView({ kind: 'party', partyId })} />;
}

function DebtsList({
  parties,
  onOpenParty,
}: {
  readonly parties: readonly Party[];
  readonly onOpenParty: (partyId: string) => void;
}) {
  const mode = useMode();
  const words = partyWords(mode === 'personal');
  // Every line below comes from this book's own copy: the personal book says «شخص», not «عميل».
  const T = debtsWords(mode === 'personal');
  const entries = useStored(entriesStore);
  const allocations = useStored(allocationsStore);
  const [tab, setTab] = useState<Tab>('mine');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);

  const damaged =
    partiesStore.readState() === 'unreadable' ||
    entriesStore.readState() === 'unreadable' ||
    allocationsStore.readState() === 'unreadable';
  const today = todayIso();
  const balances = useMemo(() => balancesByParty(entries), [entries]);
  // What the shop is holding for each person, which stands as its own line under their balance.
  const held = useMemo(() => walletBalances(entries, allocations), [entries, allocations]);
  const debts = useMemo(() => openDebts(entries, allocations, today), [entries, allocations, today]);

  const visible = useMemo(() => {
    const personal = mode === 'personal';
    const archived = filter === 'archived';
    const byRole = parties.filter((party) => {
      if (archived) return party.archivedAt !== null;
      if (party.archivedAt !== null) return false;
      // In the personal book one person is one row, whatever roles the row carries: the filters ask which way
      // the balance stands, and a person with a balance both ways is never netted into one figure.
      if (personal) {
        const own = balances.get(party.id) ?? [];
        const owed = own.reduce((sum, row) => sum + (row.side === 'RECEIVABLE' ? row.balance : 0), 0);
        const owes = own.reduce((sum, row) => sum + (row.side === 'PAYABLE' ? row.balance : 0), 0);
        if (filter === 'debtor') return owed > 0;
        if (filter === 'creditor') return owes > 0;
        if (filter === 'settled') return owed === 0 && owes === 0;
        return true;
      }
      if (filter === 'customers') return party.isCustomer;
      if (filter === 'suppliers') return party.isSupplier;
      return true;
    });
    return searchParties(byRole, query)
      .slice()
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }, [parties, filter, query, mode, balances]);

  return (
    <section className="qy-debts" data-testid="debts-screen">
      <header className="qy-debts__head">
        <p className="qy-muted">{T.subtitle}</p>
      </header>

      {damaged ? (
        <p className="qy-debts__refusal" role="alert" data-testid="damaged-data">
          {S.damagedData}
        </p>
      ) : null}

      <div className="qy-debts__tabs" role="tablist" aria-label={S.title}>
        {(
          [
            { id: 'mine', label: S.tabs.owedToYou },
            { id: 'theirs', label: S.tabs.owedByYou },
            { id: 'parties', label: S.tabs.parties },
            { id: 'log', label: S.tabs.log },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            className="qy-debts__tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'parties' ? (
        <>
          <div className="qy-debts__filters" data-testid="debts-filters">
            {filtersFor(mode === 'personal').map((item) => (
              <button
                key={item.id}
                type="button"
                className="qy-debts__tab"
                aria-selected={filter === item.id}
                onClick={() => setFilter(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <input
            className="qy-debts__search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={S.search}
            aria-label={S.searchLabel}
          />

          {damaged ? null : adding ? (
            <AddPartyForm
              onClose={() => setAdding(false)}
              onSaved={(party) => {
                setAdding(false);
                onOpenParty(party.id);
              }}
            />
          ) : (
            <button type="button" className="qy-btn qy-btn--primary" onClick={() => setAdding(true)}>
              <Plus size={20} aria-hidden="true" />
              {S.addParty}
            </button>
          )}

          <div className="qy-card">
            {visible.length === 0 ? (
              damaged ? null : (
                <p className="qy-debts__empty">{parties.length === 0 ? S.emptyParties : S.emptyFiltered}</p>
              )
            ) : (
              visible.map((party) => (
                <button
                  key={party.id}
                  type="button"
                  className="qy-debts__row"
                  data-testid="party-row"
                  onClick={() => onOpenParty(party.id)}
                >
                  <span className="qy-debts__rowmain">
                    <span className="qy-debts__name">{party.name}</span>
                    <span className="qy-debts__tags">
                      {party.isCustomer ? <span className="qy-debts__tag">{words.partyDebtor}</span> : null}
                      {party.isSupplier ? <span className="qy-debts__tag">{words.partyCreditor}</span> : null}
                      {party.archivedAt === null ? null : (
                        <span className="qy-debts__tag qy-debts__tag--warn">{S.archivedTag}</span>
                      )}
                    </span>
                  </span>
                  <span className="qy-debts__amounts">
                    {(balances.get(party.id) ?? []).length === 0 ? (
                      <span className="qy-caption">{words.noBalance}</span>
                    ) : (
                      (balances.get(party.id) ?? []).map((row) => (
                        <span
                          key={row.side + row.currency}
                          className={
                            row.side === 'RECEIVABLE'
                              ? 'qy-debts__money qy-debts__money-in'
                              : 'qy-debts__money qy-debts__money-out'
                          }
                          data-testid="party-balance"
                        >
                          <span className="qy-caption">
                            {row.side === 'RECEIVABLE' ? T.owedToYou : T.owedByYou}
                          </span>
                          <span>
                            <bdi className="qy-figure" dir="ltr"><span className="qy-amount">{formatIn(row.currency, row.balance)}</span><span className="qy-cur">{currencyLabel(row.currency)}</span></bdi>
                          </span>
                        </span>
                      ))
                    )}
                    {held
                      .filter((row) => row.partyId === party.id)
                      .map((row) => (
                        <span
                          key={'held' + row.currency + row.side}
                          className="qy-caption"
                          data-testid="party-held"
                        >
                          {T.heldBalance} {formatIn(row.currency, row.balance)} {currencyLabel(row.currency)}
                        </span>
                      ))}
                  </span>
                </button>
              ))
            )}
          </div>
        </>
      ) : null}

      {tab === 'mine' || tab === 'theirs' ? (
        <OpenDebtsView
          debts={debts.filter((debt) => debt.entry.side === (tab === 'mine' ? 'RECEIVABLE' : 'PAYABLE'))}
          parties={parties}
          damaged={damaged}
          onOpenParty={onOpenParty}
          today={today}
        />
      ) : null}
      {tab === 'log' ? <LogView /> : null}
    </section>
  );
}

/** Seven days is "soon": a week is the horizon a merchant can still act on. */
const SOON_DAYS = 7;

function debtGroup(debt: { readonly overdue: boolean; readonly entry: { readonly dueDate: string | null } }, today: string): 'overdue' | 'soon' | 'later' {
  if (debt.overdue) return 'overdue';
  const due = debt.entry.dueDate;
  if (due === null) return 'later';
  const soon = new Date(today + 'T00:00:00');
  soon.setDate(soon.getDate() + SOON_DAYS);
  const limit =
    String(soon.getFullYear()) +
    '-' +
    String(soon.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(soon.getDate()).padStart(2, '0');
  return due <= limit ? 'soon' : 'later';
}

/** The age bands the owner reads, in days: 0–30, 31–60, 61–90, then everything older. */
function ageBand(days: number): string {
  if (days <= 30) return S.band0;
  if (days <= 60) return S.band1;
  if (days <= 90) return S.band2;
  return S.band3;
}

function OpenDebtsView({
  debts,
  parties,
  damaged,
  onOpenParty,
  today,
}: {
  readonly debts: ReturnType<typeof openDebts>;
  readonly parties: readonly Party[];
  readonly damaged: boolean;
  readonly onOpenParty: (partyId: string) => void;
  readonly today: string;
}) {
  const groups = (
    [
      { id: 'overdue', label: S.groupOverdue },
      { id: 'soon', label: S.groupSoon },
      { id: 'later', label: S.groupLater },
    ] as const
  )
    .map((group) => ({ ...group, rows: debts.filter((debt) => debtGroup(debt, today) === group.id) }))
    .filter((group) => group.rows.length > 0);

  return (
    <div className="qy-card qy-stack">
      <p className="qy-caption">{S.openDebtsHint}</p>
      {debts.length === 0 ? (
        damaged ? null : <p className="qy-debts__empty">{S.emptyOpenDebts}</p>
      ) : (
        groups.map((group) => (
          <div key={group.id} className="qy-debts__group" data-testid={'debt-group-' + group.id}>
            <h3 className="qy-debts__grouphead">
              {group.label}
              <span className="qy-debts__groupcount">{String(group.rows.length)}</span>
            </h3>
            {group.rows.map((debt) => {
              const party = parties.find((candidate) => candidate.id === debt.entry.partyId);
              return (
                <button
                  key={debt.entry.id}
                  type="button"
                  className="qy-debts__row"
                  data-testid="open-debt-row"
                  onClick={() => onOpenParty(debt.entry.partyId)}
                >
                  <span className="qy-debts__rowmain">
                    <span className="qy-debts__rowtop">
                      <span className="qy-debts__name">{party?.name ?? debt.entry.partyId}</span>
                      {debt.ageDays === null ? null : (
                        <span className="qy-debts__tag" data-testid="age-band">
                          <bdi dir="ltr">{ageBand(debt.ageDays)}</bdi>
                        </span>
                      )}
                      <span className="qy-debts__rowamount">
                        <bdi className="qy-figure" dir="ltr">
                          <span className="qy-amount">{formatIn(debt.entry.currency, debt.remaining)}</span>
                          <span className="qy-cur">{currencyLabel(debt.entry.currency)}</span>
                        </bdi>
                      </span>
                    </span>
                    <span className="qy-debts__smeta">
                      <span>{formatDay(debt.entry.entryDate)}</span>
                      {debt.entry.dueDate === null ? null : (
                        <span>
                          {S.dueOn} {formatDay(debt.entry.dueDate)}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        ))
      )}
    </div>
  );
}

function LogView() {
  const rows = useStored(auditStore);
  const personal = useMode() === 'personal';
  const T = debtsWords(personal);
  const [broken, setBroken] = useState<number | null>(null);

  return (
    <div className="qy-card qy-stack">
      <h2 className="qy-card-head__title" data-testid="log-title">
        {T.logTitle}
      </h2>
      <p className="qy-caption">{S.logHint}</p>
      <div className="qy-debts__actions">
        <button
          type="button"
          className="qy-btn qy-btn--tonal"
          onClick={() => {
            void firstBroken(rows).then(setBroken);
          }}
        >
          {S.logChainOk}
        </button>
        {broken === null ? null : (
          <span className={broken === -1 ? 'qy-debts__ok' : 'qy-debts__refusal'} data-testid="chain-state">
            {broken === -1 ? S.logChainOk : S.logChainBroken + ' ' + String(broken + 1)}
          </span>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="qy-debts__empty">{S.emptyLog}</p>
      ) : (
        <div className="qy-debts__log">
          {rows
            .slice()
            .reverse()
            .map((row) => (
              <div key={row.seq} className="qy-debts__logrow">
                <span>{String(row.seq)}</span>
                <span>{actionLabel(row.action, personal)}</span>
                <span className="qy-caption">
                  {row.entityType} <code>{row.entityId.slice(0, 8)}</code>
                </span>
                <span className="qy-caption">{new Date(row.at).toLocaleString('ar-EG')}</span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

function AddPartyForm({
  onClose,
  onSaved,
}: {
  readonly onClose: () => void;
  readonly onSaved: (party: Party) => void;
}) {
  const personal = useMode() === 'personal';
  const words = partyWords(personal);
  const T = debtsWords(personal);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [isCustomer, setIsCustomer] = useState(true);
  const [isSupplier, setIsSupplier] = useState(false);
  const [refusal, setRefusal] = useState<RefusalCode | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setBusy(true);
    const result = await addParty({ name, phone, isCustomer, isSupplier });
    setBusy(false);
    if (!result.ok) {
      setRefusal(result.code);
      return;
    }
    setRefusal(null);
    onSaved(result.value);
  };

  return (
    <form
      className="qy-card qy-stack"
      data-testid="party-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3>{S.addParty}</h3>
      <p className="qy-caption">{T.addPartyHint}</p>

      <label className="qy-debts__field">
        <span className="qy-label">{S.name}</span>
        <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
      </label>

      <label className="qy-debts__field">
        <span className="qy-label">{S.phone}</span>
        <input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" dir="ltr" />
      </label>

      <label className="qy-debts__check">
        <input
          type="checkbox"
          checked={isCustomer}
          onChange={(event) => setIsCustomer(event.target.checked)}
        />
        <span>{words.roleDebtor}</span>
      </label>
      <label className="qy-debts__check">
        <input
          type="checkbox"
          checked={isSupplier}
          onChange={(event) => setIsSupplier(event.target.checked)}
        />
        <span>{words.roleCreditor}</span>
      </label>

      {refusal === null ? null : (
        <p className="qy-debts__refusal" role="alert" data-testid="refusal">
          {REFUSALS[refusal]}
        </p>
      )}

      <div className="qy-debts__actions">
        <button type="submit" className="qy-btn qy-btn--primary" disabled={busy}>
          {S.save}
        </button>
        <button type="button" className="qy-btn qy-btn--tonal" onClick={onClose}>
          {S.cancel}
        </button>
      </div>
    </form>
  );
}

function EntryScreen({ entryId, onBack }: { readonly entryId: string; readonly onBack: () => void }) {
  const entries = useStored(entriesStore);
  const entry = entries.find((candidate) => candidate.id === entryId);
  if (entry === undefined) {
    return (
      <section className="qy-debts">
        <p className="qy-debts__refusal">{REFUSALS.entryMissing}</p>
        <button type="button" className="qy-btn qy-btn--tonal" onClick={onBack}>
          {S.back}
        </button>
      </section>
    );
  }
  return <EntryView entry={entry} onBack={onBack} />;
}
