import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, Check, Plus, Undo2, Users, Wallet } from 'lucide-react';
import { absAmount, formatIn } from '../../domain/money';
import { todayIso } from '../../lib/dates';
import type { Allocation, LedgerEntry, Party } from '../../domain/types';
import { Link } from '../../app/router';
import {
  debtsReadState,
  openDebtsToday,
  readAllocations,
  readEntries,
  readParties,
  reverseEntry,
  REFUSALS,
  type OpenDebt,
} from '../debts/public';
import { ageText, H, savedLine } from './strings';
import {
  collectionByParty,
  recentMovements,
  summaryByCurrency,
  type CurrencySummary,
  type MovementRow,
} from './summary';
import { openingCurrency } from './currency';
import { currencyName, currencyShort, dayText } from './format';
import { NewTransaction } from './NewTransaction';
import './ledger.css';

/** How long the saved row can be taken back, in milliseconds. */
const UNDO_MS = 10_000;

interface BookSnapshot {
  readonly damaged: boolean;
  readonly entries: readonly LedgerEntry[];
  readonly parties: readonly Party[];
  readonly allocations: readonly Allocation[];
  readonly open: readonly OpenDebt[];
}

const EMPTY_BOOK: BookSnapshot = { damaged: false, entries: [], parties: [], allocations: [], open: [] };

/**
 * The rows the screen draws, read fresh. `revision` is the trigger and not an input: the stores are not a hook,
 * so the screen reads them again after every write it makes, and a book that cannot be read comes back empty
 * and flagged instead of as a zero.
 */
function readBook(_revision: number, today: string): BookSnapshot {
  if (debtsReadState() === 'unreadable') return { ...EMPTY_BOOK, damaged: true };
  return {
    damaged: false,
    entries: readEntries(),
    parties: readParties(),
    allocations: readAllocations(),
    open: openDebtsToday(today),
  };
}

function movementWord(entry: LedgerEntry): string {
  if (entry.type === 'REVERSAL') return H.rowReversal;
  if (entry.type === 'PAYMENT') return H.rowPayment;
  return entry.side === 'RECEIVABLE' ? H.rowDebtOwed : H.rowDebtOwe;
}

function movementIcon(entry: LedgerEntry): ReactNode {
  if (entry.type === 'PAYMENT') return <Wallet size={18} aria-hidden="true" />;
  if (entry.type === 'REVERSAL') return <Undo2 size={18} aria-hidden="true" />;
  return entry.side === 'RECEIVABLE' ? (
    <ArrowDownLeft size={18} aria-hidden="true" />
  ) : (
    <ArrowUpRight size={18} aria-hidden="true" />
  );
}

/** One currency's two sides and what is left between them. Two currencies are never one card. */
function CurrencyCard({ row }: { readonly row: CurrencySummary }) {
  const even = row.net === 0;
  return (
    <div className="qy-card qy-stack" data-testid={'home-total-' + row.currency}>
      <div className="qy-home__curhead">
        <span className="qy-home__curcode">{row.currency}</span>
        <span className="qy-muted">{currencyName(row.currency)}</span>
      </div>

      <dl className="qy-home__figures">
        <div className="qy-home__figure">
          <dt>{H.owedToMe}</dt>
          <dd>
            <bdi className="qy-amount" dir="ltr">
              {formatIn(row.currency, row.receivable)}
            </bdi>
          </dd>
        </div>
        <div className="qy-home__figure">
          <dt>{H.iOwe}</dt>
          <dd>
            <bdi className="qy-amount" dir="ltr">
              {formatIn(row.currency, row.payable)}
            </bdi>
          </dd>
        </div>
      </dl>

      <hr className="qy-divider" />

      <div className="qy-home__net">
        <span className="qy-caption">{H.net}</span>
        <span className="qy-home__netvalue">
          {even ? (
            H.netEven
          ) : (
            <>
              <bdi className="qy-amount" dir="ltr">
                {formatIn(row.currency, absAmount(row.net))}
              </bdi>{' '}
              <span className="qy-caption">{row.net > 0 ? H.netMine : H.netOurs}</span>
            </>
          )}
        </span>
      </div>
    </div>
  );
}

/**
 * الرئيسية: the book's day in the order a merchant asks it.
 *
 * Every figure is computed from the rows through the debts feature's public selectors and the shared ledger
 * arithmetic, never from a copy kept here. A store that cannot be read says so instead of showing a zero, the
 * two currencies are never added, and the row just saved can be taken back for ten seconds — a reversal in the
 * book, not a deleted row.
 */
export default function HomeScreen() {
  const [revision, setRevision] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [saved, setSaved] = useState<LedgerEntry | null>(null);
  const [undoOpen, setUndoOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const today = todayIso();

  const book = useMemo(() => readBook(revision, today), [revision, today]);
  const { damaged, entries, parties, allocations, open } = book;

  const summary = useMemo(() => summaryByCurrency(entries), [entries]);
  const collection = useMemo(() => collectionByParty(open, parties), [open, parties]);
  const movements = useMemo(
    () => recentMovements(entries, parties, allocations),
    [entries, parties, allocations],
  );
  const openingIn = useMemo(() => openingCurrency(entries), [entries]);

  useEffect(() => {
    if (saved === null) {
      setUndoOpen(false);
      return;
    }
    setUndoOpen(true);
    const timer = window.setTimeout(() => setUndoOpen(false), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [saved]);

  const undo = async (): Promise<void> => {
    if (saved === null) return;
    const result = await reverseEntry(saved.id, H.undoReason);
    setUndoOpen(false);
    if (!result.ok) {
      setNotice(H.undoFailed + REFUSALS[result.code]);
      return;
    }
    setSaved(null);
    setNotice(H.undoDone);
    setRevision((value) => value + 1);
  };

  return (
    <div className="qy-stack qy-stack--loose qy-home" data-testid="home-screen">
      <p className="qy-page-intro">{H.intro}</p>

      {damaged ? (
        <p className="qy-notice qy-notice--warning" role="alert" data-testid="home-damaged">
          {H.damaged}
        </p>
      ) : null}

      {saved === null ? null : (
        <section className="qy-card qy-stack" data-testid="home-saved" role="status">
          <p className="qy-inline">
            <Check size={16} aria-hidden="true" />
            {savedLine(saved.reference)}
          </p>
          <div className="qy-home__actions">
            <button
              type="button"
              className="qy-btn qy-btn--tonal"
              data-testid="home-undo"
              disabled={!undoOpen}
              onClick={() => void undo()}
            >
              <Undo2 size={18} aria-hidden="true" />
              {H.undo}
            </button>
          </div>
          <p className="qy-caption">{undoOpen ? H.undoWindow : H.undoGone}</p>
        </section>
      )}

      {notice === null ? null : (
        <p className="qy-message qy-message--success" role="status" data-testid="home-notice">
          {notice}
        </p>
      )}

      {formOpen ? (
        <NewTransaction
          parties={parties}
          currency={openingIn}
          onClose={() => setFormOpen(false)}
          onSaved={(entry) => {
            setFormOpen(false);
            setNotice(null);
            setSaved(entry);
            setRevision((value) => value + 1);
          }}
        />
      ) : (
        <button
          type="button"
          className="qy-btn qy-btn--primary qy-btn--block"
          data-testid="home-new"
          onClick={() => setFormOpen(true)}
        >
          <Plus size={18} aria-hidden="true" />
          {H.newTransaction}
        </button>
      )}

      <section className="qy-section" data-testid="home-totals">
        <div className="qy-section__head">
          <div className="qy-section__text">
            <h2 className="qy-section__title">{H.totalsTitle}</h2>
            <p className="qy-section__hint">{H.totalsHint}</p>
          </div>
        </div>

        {damaged ? null : summary.length === 0 ? (
          <div className="qy-card qy-stack" data-testid="home-empty">
            <div className="qy-empty">
              <span className="qy-empty__icon" aria-hidden="true">
                <Users size={22} />
              </span>
              <p className="qy-empty__title">{H.emptyTitle}</p>
              <p className="qy-empty__body">{H.emptyBody}</p>
            </div>
          </div>
        ) : (
          summary.map((row) => <CurrencyCard key={row.currency} row={row} />)
        )}
      </section>

      <section className="qy-section" data-testid="home-collect">
        <div className="qy-section__head">
          <div className="qy-section__text">
            <h2 className="qy-section__title">{H.collectTitle}</h2>
            <p className="qy-section__hint">{H.collectHint}</p>
          </div>
          <Link to="/debts" className="qy-link">
            {H.collectAll}
          </Link>
        </div>

        <div className="qy-card">
          {damaged ? null : collection.length === 0 ? (
            <p className="qy-muted" data-testid="home-collect-empty">
              {H.collectEmpty}
            </p>
          ) : (
            <ul className="qy-list-plain">
              {collection.slice(0, 6).map((row) => (
                <li
                  key={row.partyId + row.currency}
                  className="qy-home__collect"
                  data-testid="home-collect-row"
                >
                  <span className="qy-home__collectname">{row.partyName}</span>
                  <span className="qy-home__collectmeta">
                    <bdi className="qy-amount" dir="ltr">
                      {formatIn(row.currency, row.remaining)}
                    </bdi>
                    <span className="qy-caption">{currencyShort(row.currency)}</span>
                    <span className={'qy-chip' + (row.overdue ? ' qy-chip--warning' : '')}>
                      {row.overdue ? H.overdue : ageText(row.oldestAgeDays)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="qy-section" data-testid="home-recent">
        <div className="qy-section__head">
          <div className="qy-section__text">
            <h2 className="qy-section__title">{H.recentTitle}</h2>
            <p className="qy-section__hint">{H.recentHint}</p>
          </div>
        </div>

        <div className="qy-card">
          {damaged ? null : movements.length === 0 ? (
            <p className="qy-muted" data-testid="home-recent-empty">
              {H.recentEmpty}
            </p>
          ) : (
            <ul className="qy-list-plain">
              {movements.map((row: MovementRow) => (
                <li key={row.entry.id} className="qy-home__move" data-testid="home-move">
                  <span className="qy-home__movebody">
                    <span className="qy-home__movetitle">
                      {movementIcon(row.entry)}
                      {movementWord(row.entry)}
                      {row.cancelled ? <span className="qy-chip">{H.cancelled}</span> : null}
                    </span>
                    <span className="qy-caption">
                      {row.partyName === '' ? '' : row.partyName + ' · '}
                      {dayText(row.entry.entryDate)} ·{' '}
                      <span dir="ltr" className="qy-home__ref">
                        {row.entry.reference}
                      </span>
                    </span>
                    {row.allocated === 0 ? null : (
                      <span className="qy-caption">
                        {H.allocated}:{' '}
                        <bdi className="qy-amount" dir="ltr">
                          {formatIn(row.entry.currency, row.allocated)}
                        </bdi>
                      </span>
                    )}
                  </span>
                  <span className="qy-home__amount">
                    <bdi className="qy-amount" dir="ltr">
                      {formatIn(row.entry.currency, row.entry.amountMinor)}
                    </bdi>
                    <span className="qy-caption">{currencyShort(row.entry.currency)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
