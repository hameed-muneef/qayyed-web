import { MessageCircle, Phone } from 'lucide-react';
import { useMemo, useState } from 'react';
import { todayIso } from '../../lib/dates';
import { formatIn } from '../../domain/money';
import { allocationsStore, entriesStore, partiesStore } from './store';
import { useStored } from './useStored';
import { partyBalances, statementOf } from './selectors';
import { saveBytes } from '../backup/download';
import { whatsappLink } from '../../lib/share';
import { statementPdf, statementXlsx, type StatementFile, type StatementTotal } from './statementFiles';
import type { Minor } from '../../domain/money';
import { depositToWallet, setPartyArchived } from './write';
import { walletBalances } from './wallet';
import { debtsWords, PERSONAL, REFUSALS, S, type RefusalCode } from './strings';
import { useMode } from '../../i18n/mode';
import { currencyLabel, defaultCurrencyFor, formatDay, statementReference } from './format';
import { EntryForm } from './EntryForm';
import { StatementTable } from './StatementTable';
import { businessStore } from '../settings/store';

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
  const [exporting, setExporting] = useState(false);
  // The sheet covers the period the reader picked on screen: the export must not quietly print a different one.
  const [sheetPeriod, setSheetPeriod] = useState<'all' | 'month'>('all');
  const business = useStored(businessStore);

  const allocations = useStored(allocationsStore);
  const party = parties.find((candidate) => candidate.id === partyId);
  const balances = useMemo(() => partyBalances(entries, partyId), [entries, partyId]);
  // What the statement leaves with: per currency, what was paid, what was charged, and where it stands.
  const preview = useMemo(() => {
    const statement = statementOf(entries, partyId);
    const codes: string[] = [];
    for (const row of statement) if (!codes.includes(row.entry.currency)) codes.push(row.entry.currency);
    return codes.map((currency) => {
      let paid = 0;
      let debt = 0;
      for (const row of statement) {
        // A cancelled entry is not money: the cards count what still stands, and the sheet names the rest.
        if (row.entry.currency !== currency || row.reversed) continue;
        if (row.entry.type === 'PAYMENT') paid += row.entry.amountMinor;
        if (row.entry.type === 'DEBT') debt += row.entry.amountMinor;
      }
      const net = balances.find((row) => row.currency === currency)?.balance ?? 0;
      return { currency, paid: paid as Minor, debt: debt as Minor, net: Math.abs(net) as Minor };
    });
  }, [entries, partyId, balances]);

  const statementFile = (): StatementFile => {
    // The seven columns the document draws: the cancel column the old sheet carried is gone, and the state
    // of a row is a word in its own column instead of a dash in an empty one.
    const columns = [
      S.stmt.colDate,
      S.stmt.colDescription,
      S.stmt.colNewDebt,
      S.stmt.colPaidShort,
      S.stmt.colNet,
      S.stmt.colBalanceWord,
    ];
    const everything = statementOf(entries, partyId);
    const month = todayIso().slice(0, 7);
    const rows =
      sheetPeriod === 'all' ? everything : everything.filter((row) => row.entry.entryDate.startsWith(month));
    // What the account stood at when the period opened: the balance of the last row before it, in that currency.
    const openingFor = (currency: string): number => {
      const first = rows.find((row) => row.entry.currency === currency);
      if (first === undefined) return 0;
      for (let index = everything.indexOf(first) - 1; index >= 0; index -= 1) {
        const previous = everything[index];
        if (previous !== undefined && previous.entry.currency === currency) return previous.balance;
      }
      return 0;
    };
    // And where it stood when the period closed, which is the figure the sheet is about.
    const closingFor = (currency: string): number => {
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        const row = rows[index];
        if (row !== undefined && row.entry.currency === currency) return row.balance;
      }
      return openingFor(currency);
    };
    // A cell carries the figure; the currency's whole name sits once, in the column's heading.
    const figure = (currency: string, amount: number): string => formatIn(currency, Math.abs(amount) as Minor);
    // The figure carries no currency: the header names it once, and the cards keep the unit under their numbers.
    const money = (currency: string, amount: number): string => formatIn(currency, Math.abs(amount) as Minor);
    const codes: string[] = [];
    for (const row of rows) if (!codes.includes(row.entry.currency)) codes.push(row.entry.currency);
    const totals: StatementTotal[] = codes.map((currency) => {
      let debt = 0;
      let paid = 0;
      for (const row of rows) {
        // A cancelled entry is not money any more: it is counted on its own line, never in the totals.
        if (row.entry.currency !== currency || row.reversed) continue;
        if (row.entry.type === 'DEBT') debt += row.entry.amountMinor;
        if (row.entry.type === 'PAYMENT') paid += row.entry.amountMinor;
      }
      const balance = closingFor(currency);
      return {
        currency,
        label: S.stmt.balanceNowFull,
        debt: money(currency, debt),
        paid: money(currency, paid),
        balance: money(currency, balance),
      };
    });
    const dates = rows.map((row) => row.entry.entryDate).filter((date) => date !== '').sort();
    const today = todayIso();
    // The header names the period the reader asked for: a month runs from its first day to today (or its last
    // day, if the month is already behind us), and the whole book runs from its first entry to its last.
    const monthEnd = (): string => {
      const first = month + '-01';
      const next = new Date(first + 'T00:00:00Z');
      next.setUTCMonth(next.getUTCMonth() + 1);
      next.setUTCDate(0);
      return next.toISOString().slice(0, 10);
    };
    // The period is written the way the header states it: «من … إلى …».
    const span = (from: string, to: string): string =>
      S.stmt.periodFrom + ' ' + formatDay(from) + ' ' + S.stmt.periodTo + ' ' + formatDay(to);
    const period =
      sheetPeriod === 'month'
        ? span(month + '-01', today.startsWith(month) ? today : monthEnd())
        : dates.length === 0
          ? S.stmt.periodAll
          : span(dates[0] ?? '', dates[dates.length - 1] ?? '');
    const issued = today;
    const headCurrency = totals[0]?.currency ?? 'YER';
    // Only the period's own entries: the opening balance is a line of its own, so counting it here as well
    // would enter it in the equation twice.
    let headPaid = 0;
    let headDebt = 0;
    for (const row of rows) {
      if (row.entry.currency !== headCurrency || row.reversed) continue;
      if (row.entry.type === 'DEBT') headDebt += row.entry.amountMinor;
      if (row.entry.type === 'PAYMENT') headPaid += row.entry.amountMinor;
    }
    const headBalance = closingFor(headCurrency);
    const headSide = headBalance > 0 ? 'RECEIVABLE' : headBalance < 0 ? 'PAYABLE' : 'RECEIVABLE';
    // What a cancellation took away, split by what it took: a cancelled debt and a cancelled payment are two
    // different facts, and a reader adding one column would count both rows of the same pair twice.
    const cancelledByType = (type: 'DEBT' | 'PAYMENT'): number => {
      let total = 0;
      for (const row of rows) {
        if (row.entry.currency !== headCurrency) continue;
        // The cancelled original is the money that went away; the reversal row records the act, not a second
        // amount, so counting both would report 9,000 for a 4,500 cancellation.
        if (row.reversed && row.entry.type === type) total += row.entry.amountMinor;
      }
      return total;
    };
    const cancelledMinor = cancelledByType('DEBT') + cancelledByType('PAYMENT');
    // The account as it stood before the first entry on the sheet. The sheet lists every entry from the start,
    // so this is zero unless the book itself began with a balance; the reconciliation names it either way.
    const openingMinor = openingFor(headCurrency);
    return {
      heading: S.statementTitle,
      reference: statementReference(partyId, period, issued),
      referenceLabel: S.stmt.referenceLabel,
      qrCaption: S.stmt.qrCaption,
      customerLabel: S.stmt.customerLabel,
      totalWord: S.stmt.totalWord,
      shopName: business.name === '' ? S.title : business.name,
      registry:
        business.registry === undefined || business.registry === ''
          ? null
          : 'السجل التجاري: ' + business.registry,
      partyName: party?.name ?? '',
      partyPhone: party?.phone ?? null,
      phoneLabel: S.phoneLabel,
      periodLabel: S.period,
      period,
      issuedLabel: S.stmt.issuedOn,
      issued,
      columns,
      cancelled: cancelledMinor,
      cancelledDebt: cancelledByType('DEBT'),
      cancelledPayment: cancelledByType('PAYMENT'),
      cancelledDebtLabel: S.cancelledDebt,
      cancelledPaymentLabel: S.cancelledPayment,
      cancelledLabel: S.cancelledTotal,
      opening: money(headCurrency, openingMinor),
      reconciliation: [
        { label: S.stmt.opening, value: money(headCurrency, openingMinor) },
        { label: S.summaryDebt, value: money(headCurrency, headDebt) },
        { label: S.summaryPaid, value: money(headCurrency, headPaid) },
        { label: S.stmt.closing, value: money(headCurrency, Math.abs(headBalance)) },
      ],
      cancelledFigure: formatIn(headCurrency, Math.abs(cancelledMinor) as Minor),
      auditTitle: S.stmt.auditTitle,
      reconciliationTitle: S.stmt.reconciliation + ':',
      // One line per cancelled entry: its number, its day, what it was worth and why it went. The book keeps no
      // actor on an entry, so the line does not invent one.
      audit: rows
        .filter((row) => row.reversed && row.entry.currency === headCurrency)
        .map((row) => ({
          label: row.entry.reference + ' · ' + formatDay(row.entry.entryDate),
          value:
            money(headCurrency, row.entry.amountMinor) +
            (row.entry.description === null || row.entry.description.trim() === ''
              ? ''
              : ' — ' + row.entry.description.trim()),
        })),
      previousPeriod: ((): { label: string; value: string } | null => {
        // The month before this one, read the same way: the sheet's own month, or the month the entries end in.
        const last = dates[dates.length - 1] ?? todayIso();
        const anchor = sheetPeriod === 'month' ? month : last.slice(0, 7);
        const back = new Date(anchor + '-01T00:00:00Z');
        back.setUTCMonth(back.getUTCMonth() - 1);
        const key = back.toISOString().slice(0, 7);
        const before = everything.filter((row) => row.entry.entryDate.startsWith(key));
        if (before.length === 0) return null;
        let debt = 0;
        let paid = 0;
        for (const row of before) {
          if (row.entry.currency !== headCurrency || row.reversed) continue;
          if (row.entry.type === 'DEBT') debt += row.entry.amountMinor;
          if (row.entry.type === 'PAYMENT') paid += row.entry.amountMinor;
        }
        return {
          label: S.stmt.previousPeriod,
          value: S.summaryDebt + ' ' + money(headCurrency, debt) + ' • ' + S.summaryPaid + ' ' + money(headCurrency, paid),
        };
      })(),
      rows: [
        ['', S.stmt.carriedBalance, '—', '—', figure(headCurrency, openingMinor), '—'],
        ...rows.map((row): readonly string[] => {
          const entry = row.entry;
          const note = entry.description?.trim() ?? '';
          const original =
            entry.reversesEntryId === null ? undefined : entries.find((candidate) => candidate.id === entry.reversesEntryId);
          const kind = entry.type === 'DEBT' ? S.typeDebt : entry.type === 'PAYMENT' ? S.typePayment : S.typeReversal;
          const description =
            entry.type === 'REVERSAL'
              ? S.stmt.reversalOf + ' ' + (original?.reference ?? '') + (note === '' ? '' : ' — ' + note)
              : entry.reference + ' · ' + (note === '' ? kind : kind + ' · ' + note);
          // A reversal moves no money of its own: the amount that went away is the cancelled entry's, struck above.
          const debtCell = entry.type === 'DEBT' ? figure(entry.currency, entry.amountMinor) : '-';
          const paidCell = entry.type === 'PAYMENT' ? figure(entry.currency, entry.amountMinor) : '-';
          const state = entry.type === 'REVERSAL' ? S.stmt.rowReversal : row.reversed ? S.rowCancelled : S.rowActive;
          return [
            formatDay(entry.entryDate),
            description,
            debtCell,
            paidCell,
            figure(entry.currency, row.balance),
            state,
          ];
        }),
      ],
      summary: {
        debt: money(headCurrency, headDebt),
        paid: money(headCurrency, headPaid),
        balance: money(headCurrency, Math.abs(headBalance)),
        state: headBalance === 0 ? S.stateSettled : headSide === 'RECEIVABLE' ? S.stateDueOnYou : S.stateDueToYou,
        stateTone: headBalance === 0 || headSide !== 'RECEIVABLE' ? ('ok' as const) : ('due' as const),
        settled: headBalance === 0,
      },
      summaryLabels: [S.summaryDebt, S.summaryPaid, S.summaryBalance],
      totals,
      pageLabel: S.stmt.page,
      activeWord: S.rowActive,
      cancelledWord: S.rowCancelled,
      reversalWord: S.stmt.rowReversal,
      footerLine: S.footerLine,
      signature: S.signature,
    };
  };

  const exportStatement = (format: 'csv' | 'txt' | 'pdf' | 'xlsx'): void => {
    const file = statementFile();
    const name = 'qayyed-statement-' + (party?.name ?? '').replace(/\s+/g, '-');
    if (format === 'pdf') {
      void statementPdf(file).then((bytes) => saveBytes(bytes, name + '.pdf', 'application/pdf'));
      return;
    }
    if (format === 'xlsx') {
      saveBytes(
        statementXlsx(file),
        name + '.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      return;
    }
    const body =
      format === 'csv'
        ? [file.columns as string[], ...file.rows.map((row) => [...row])]
            .map((row) => row.map((cell) => '"' + cell.split('"').join('""') + '"').join(','))
            .join('\n')
        : [file.columns.join(' | '), ...file.rows.map((row) => row.join(' | '))].join('\n');
    const bytes = new TextEncoder().encode('\ufeff' + body);
    saveBytes(bytes, name + (format === 'csv' ? '.csv' : '.txt'), format === 'csv' ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8');
  };

  const shareStatement = async (): Promise<void> => {
    const text = [S.exportTitle + ' · ' + (party?.name ?? ''), ...preview.map((row) => currencyLabel(row.currency) + ': ' + row.net)]
      .join('\n');
    const nav = navigator as Navigator & { share?: (data: { text: string; title: string }) => Promise<void> };
    if (typeof nav.share === 'function') {
      try {
        await nav.share({ title: S.exportTitle, text });
      } catch {
        // A cancelled share is not an error.
      }
      return;
    }
    saveBytes(new TextEncoder().encode(text), 'qayyed-statement.txt', 'text/plain;charset=utf-8');
  };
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
          <button
            type="button"
            className="qy-btn qy-btn--tonal qy-btn--sm"
            data-testid="party-export-open"
            onClick={() => setExporting(true)}
          >
            {S.exportOpen}
          </button>
        </div>
        <StatementTable party={party} entries={entries} period={sheetPeriod} onPeriod={setSheetPeriod} />
      </section>

      {exporting ? (
        <div
          className="qy-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={S.exportTitle}
          data-testid="party-export-sheet"
        >
          <div className="qy-sheet__panel">
            <div className="qy-sheet__head">
              <h2 className="qy-card__title">{S.exportTitle}</h2>
              <button
                type="button"
                className="qy-btn qy-btn--ghost"
                data-testid="party-export-close"
                onClick={() => setExporting(false)}
              >
                {S.exportClose}
              </button>
            </div>

            <table className="qy-export__preview" data-testid="party-export-preview">
              <thead>
                <tr>
                  <th scope="col">{S.currency}</th>
                  <th scope="col">{S.stmt.colPaid}</th>
                  <th scope="col">{S.stmt.colDebt}</th>
                  <th scope="col">{S.colNet}</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((row) => (
                  <tr key={row.currency}>
                    <td>{currencyLabel(row.currency)}</td>
                    <td>
                      <bdi className="qy-figure" dir="ltr">
                        <span className="qy-amount">{formatIn(row.currency, row.paid)}</span>
                      </bdi>
                    </td>
                    <td>
                      <bdi className="qy-figure" dir="ltr">
                        <span className="qy-amount">{formatIn(row.currency, row.debt)}</span>
                      </bdi>
                    </td>
                    <td>
                      <bdi className="qy-figure" dir="ltr">
                        <span className="qy-amount">{formatIn(row.currency, row.net)}</span>
                      </bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="qy-export__formats">
              <button type="button" className="qy-btn qy-btn--tonal" data-testid="party-export-pdf" onClick={() => exportStatement('pdf')}>
                PDF
              </button>
              <button type="button" className="qy-btn qy-btn--tonal" data-testid="party-export-xlsx" onClick={() => exportStatement('xlsx')}>
                Excel
              </button>
              <button type="button" className="qy-btn qy-btn--tonal" data-testid="party-export-csv" onClick={() => exportStatement('csv')}>
                CSV
              </button>
              <button type="button" className="qy-btn qy-btn--tonal" data-testid="party-export-txt" onClick={() => exportStatement('txt')}>
                {S.exportTxt}
              </button>
              {/* The words are handed to WhatsApp; who receives them is the merchant's own choice. */}
              <a
                className="qy-btn qy-btn--tonal"
                data-testid="party-share-whatsapp"
                href={whatsappLink(
                  S.statementTitle +
                    ' — ' +
                    (party?.name ?? '') +
                    '\n' +
                    S.summaryDebt +
                    ': ' +
                    statementFile().summary.debt +
                    '\n' +
                    S.summaryPaid +
                    ': ' +
                    statementFile().summary.paid +
                    '\n' +
                    S.summaryBalance +
                    ': ' +
                    statementFile().summary.balance,
                )}
                target="_blank"
                rel="noreferrer"
              >
                {S.share}
              </a>
            </div>

            <button type="button" className="qy-btn qy-btn--primary" data-testid="party-export-share" onClick={() => void shareStatement()}>
              {S.exportShare}
            </button>
          </div>
        </div>
      ) : null}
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
              className="qy-select qy-select--currency"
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
