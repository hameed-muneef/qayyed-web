import { useMemo, useState } from 'react';
import { FileOutput, MessageCircle, ShieldAlert } from 'lucide-react';
import { AmountInput } from '../../components/AmountInput';
import { UnifiedExportSheet } from '../../components/report/UnifiedExportSheet';
import { amountInArabicWords } from '../../components/report/arabicTafqeet';
import { generateStatementCardPng } from '../../components/report/statementCardPng';
import { buildStatementXlsxBytes } from '../../components/report/xlsxBuilder';
import { CURRENCIES, exponentOf } from '../../domain/currencies';
import { amountTextPlain, parseAmount, type Minor, formatDisplayIn } from '../../domain/money';
import type { Side } from '../../domain/types';
import { entriesStore, partiesStore } from './store';
import { useStored } from './useStored';
import { partyBalances, statementOf } from './selectors';
import { setPartyArchived } from './write';
import { REFUSALS, S, type RefusalCode } from './strings';
import { currencyLabel, currencyName, defaultCurrencyFor, formatDay, statementReference } from './format';
import { EntryForm } from './EntryForm';
import { installmentsStore } from './installments';
import { InstallmentsPanel } from './InstallmentsPanel';
import { StatementTable, type StatementPeriod } from './StatementTable';
import {
  statementCsv,
  statementPdf,
  statementText,
  type StatementFile,
  type StatementTotal,
} from './statementFiles';
import { brandingStore } from '../settings/branding';
import { bookIdentity } from '../settings/public';
import { prefsStore } from '../settings/store';
import { EXPORT_FOLDER, saveBytes, saveNote } from '../../lib/download';
import { arabicFileStem } from '../../lib/fileNames';
import { shareExportFile } from '../cashbook/exportFiles';
import { whatsappLink, whatsappPhoneLink } from '../../lib/share';
import { todayIso } from '../../lib/dates';
import {
  buildReminderMessage,
  creditLimitPolicyStore,
  creditLimitsStore,
  creditLimitState,
  setCreditLimit,
  setCreditLimitPolicy,
} from './whatsapp';

interface Props {
  readonly partyId: string;
  readonly onBack: () => void;
  readonly onOpenEntry: (entryId: string) => void;
}

type FormState = { readonly side: 'RECEIVABLE' | 'PAYABLE'; readonly type: 'DEBT' | 'PAYMENT' } | null;

/** One person: their balances, the statement the shop hands them, and the buttons that add to either. */
export function PartyView({ partyId, onBack, onOpenEntry }: Props) {
  const parties = useStored(partiesStore);
  const entries = useStored(entriesStore);
  const prefs = useStored(prefsStore);
  const branding = useStored(brandingStore);
  const allInstallments = useStored(installmentsStore);
  const limits = useStored(creditLimitsStore);
  const limitPolicy = useStored(creditLimitPolicyStore);
  const [form, setForm] = useState<FormState>(null);
  const [shareNote, setShareNote] = useState<{
    readonly text: string;
    readonly whatsappUrl: string | null;
  } | null>(null);
  const [refusal, setRefusal] = useState<RefusalCode | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [unifiedExportOpen, setUnifiedExportOpen] = useState(false);
  // The sheet covers the period the reader picked on screen: the export must not quietly print a different one.
  const [period, setPeriod] = useState<StatementPeriod>('all');
  const [editingLimit, setEditingLimit] = useState(false);
  const [limitText, setLimitText] = useState('');
  const [limitCurrency, setLimitCurrency] = useState(
    () => limits[partyId]?.currency ?? defaultCurrencyFor(entries, partyId),
  );

  // The book's own name and registry, printed at the top of the sheet. Read once per render: the identity is
  // written on another screen, and this one is rebuilt from the book whenever an entry changes.
  const identity = bookIdentity();
  // The book's own name, or nothing: a section title is not a shop, and a customer's paper must not carry one.
  const brand = identity.profile.name.trim() === '' ? null : identity.profile.name.trim();
  // The registry number alone: the sheet prints its own label beside it, and a label written here as well would
  // come out twice («السجل التجاري: السجل التجاري: 5512»).
  const registry =
    identity.profile.registry === undefined || identity.profile.registry.trim() === ''
      ? null
      : identity.profile.registry.trim();

  const party = parties.find((candidate) => candidate.id === partyId);
  const balances = useMemo(() => partyBalances(entries, partyId), [entries, partyId]);

  // What the export preview shows: per currency, what was charged, what was paid, and where it stands.
  const preview = useMemo(() => {
    const statement = statementOf(entries, partyId);
    const codes: string[] = [];
    for (const row of statement) if (!codes.includes(row.entry.currency)) codes.push(row.entry.currency);
    return codes.map((code) => {
      let paid = 0;
      let debt = 0;
      for (const row of statement) {
        // A cancelled entry is not money: the cards count what still stands, and the sheet names the rest.
        if (row.entry.currency !== code || row.reversed) continue;
        if (row.entry.type === 'PAYMENT') paid += row.entry.amountMinor;
        if (row.entry.type === 'DEBT') debt += row.entry.amountMinor;
      }
      const net = balances.find((row) => row.currency === code)?.balance ?? 0;
      return { currency: code, paid: paid as Minor, debt: debt as Minor, net: Math.abs(net) as Minor };
    });
  }, [entries, partyId, balances]);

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

  const statementFile = (): StatementFile => {
    const everything = statementOf(entries, partyId);
    const month = todayIso().slice(0, 7);
    const rows =
      period === 'all' ? everything : everything.filter((row) => row.entry.entryDate.startsWith(month));
    // Each side is its own account. A person can owe the shop and be owed by it at the same time, and one running
    // balance taken from whichever row came last would drop the other side out of the closing figure.
    const openingFor = (currency: string, side: Side): number => {
      const first = rows.find((row) => row.entry.currency === currency && row.entry.side === side);
      if (first === undefined) return 0;
      for (let index = everything.indexOf(first) - 1; index >= 0; index -= 1) {
        const previous = everything[index];
        if (previous !== undefined && previous.entry.currency === currency && previous.entry.side === side) {
          return previous.balance;
        }
      }
      return 0;
    };
    // And where it stood when the period closed, which is the figure the sheet is about.
    const closingFor = (currency: string, side: Side): number => {
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        const row = rows[index];
        if (row !== undefined && row.entry.currency === currency && row.entry.side === side)
          return row.balance;
      }
      return openingFor(currency, side);
    };
    // A cell carries the figure; the currency's whole name sits once, in the column's heading.
    const money = (currency: string, amount: number): string =>
      formatDisplayIn(currency, Math.abs(amount) as Minor);
    const codes: string[] = [];
    for (const row of rows) if (!codes.includes(row.entry.currency)) codes.push(row.entry.currency);
    const sidesOf = (currency: string): Side[] => {
      const out: Side[] = [];
      for (const row of rows) {
        if (row.entry.currency !== currency) continue;
        if (!out.includes(row.entry.side)) out.push(row.entry.side);
      }
      return out;
    };
    // One closing per side, and a net when both sides are in play: the debt column, the paid column and the closing
    // then add up on the page for each account, which is the whole point of printing them.
    const totals: StatementTotal[] = [];
    for (const currency of codes) {
      const sides = sidesOf(currency);
      let receivableClosing = 0;
      let payableClosing = 0;
      for (const side of sides) {
        let debt = 0;
        let paid = 0;
        for (const row of rows) {
          // A cancelled entry is not money any more: it is counted on its own line, never in the totals.
          if (row.entry.currency !== currency || row.reversed || row.entry.side !== side) continue;
          if (row.entry.type === 'DEBT') debt += row.entry.amountMinor;
          if (row.entry.type === 'PAYMENT') paid += row.entry.amountMinor;
        }
        const closing = closingFor(currency, side);
        if (side === 'RECEIVABLE') receivableClosing += closing;
        else payableClosing += closing;
        totals.push({
          currency,
          // One side is the ordinary statement and keeps the plain closing label. Two sides need to say which account
          // each row closes, or the reader cannot tell them apart.
          label:
            sides.length === 1
              ? S.stmt.closing
              : (side === 'RECEIVABLE' ? S.stmt.sideReceivable : S.stmt.sidePayable) + ' — ' + S.stmt.closing,
          debt: money(currency, debt),
          paid: money(currency, paid),
          balance: money(currency, closing),
          // The chip follows the row it sits on, not the net: a payable row wearing «مستحق لك» tells the merchant the
          // opposite of what the row says.
          state: closing === 0 ? S.stateSettled : side === 'RECEIVABLE' ? S.stateDueToYou : S.stateDueOnYou,
          stateTone: closing === 0 ? ('ok' as const) : ('due' as const),
        });
      }
      if (sides.length > 1) {
        const net = receivableClosing - payableClosing;
        totals.push({
          currency,
          label: net >= 0 ? S.stmt.netForMe : S.stmt.netOnMe,
          debt: '',
          paid: '',
          balance: money(currency, net),
          state: net === 0 ? S.stateSettled : net > 0 ? S.stateDueToYou : S.stateDueOnYou,
          stateTone: net === 0 ? ('ok' as const) : ('due' as const),
        });
      }
    }
    const dates = rows
      .map((row) => row.entry.entryDate)
      .filter((date) => date !== '')
      .sort();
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
    const periodText =
      period === 'month'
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
    const headSides = sidesOf(headCurrency);
    const headBalance = headSides.reduce(
      (total, side) =>
        total + (side === 'RECEIVABLE' ? closingFor(headCurrency, side) : -closingFor(headCurrency, side)),
      0,
    );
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
    // The account as it stood before the first entry on the sheet.
    // The sheet's opening is the net of the two accounts' openings, the same way its closing is the net of their
    // closings, so a reader can subtract one from the other and land on the figure in the summary.
    const openingMinor = headSides.reduce(
      (total, side) =>
        total + (side === 'RECEIVABLE' ? openingFor(headCurrency, side) : -openingFor(headCurrency, side)),
      0,
    );
    return {
      heading: S.statementTitle,
      reference: statementReference(partyId, periodText, issued),
      referenceLabel: S.stmt.referenceLabel,
      qrCaption: '',
      customerLabel: S.stmt.customerLabel,
      shopName: brand ?? '',
      registry,
      partyName: party.name,
      partyPhone: party.phone,
      phoneLabel: S.phoneLabel,
      periodLabel: S.period,
      period: periodText,
      issuedLabel: S.stmt.issuedOn,
      issued,
      columns: [
        S.stmt.colDate,
        S.stmt.colDescription,
        S.stmt.colNewDebt,
        S.stmt.colPaidShort,
        S.stmt.colNet,
        S.stmt.colBalanceWord,
      ],
      cancelledDebt: cancelledByType('DEBT'),
      cancelledPayment: cancelledByType('PAYMENT'),
      cancelledDebtLabel: S.cancelledDebt,
      cancelledPaymentLabel: S.cancelledPayment,
      opening: money(headCurrency, openingMinor),
      reconciliation: [
        { label: S.stmt.opening, value: money(headCurrency, openingMinor) },
        { label: S.summaryDebt, value: money(headCurrency, headDebt) },
        { label: S.summaryPaid, value: money(headCurrency, headPaid) },
        { label: S.stmt.closing, value: money(headCurrency, Math.abs(headBalance)) },
      ],
      reconciliationTitle: S.stmt.reconciliation + ':',
      // One line per cancelled entry: its number, its day, what it was worth and why it went.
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
      auditTitle: S.stmt.auditTitle,
      previousPeriod: ((): { label: string; value: string } | null => {
        // The month before this one, read the same way: the sheet's own month, or the month the entries end in.
        const last = dates[dates.length - 1] ?? todayIso();
        const anchor = period === 'month' ? month : last.slice(0, 7);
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
          value:
            S.summaryDebt +
            ' ' +
            money(headCurrency, debt) +
            ' • ' +
            S.summaryPaid +
            ' ' +
            money(headCurrency, paid),
        };
      })(),
      rows: [
        ['', S.stmt.carriedBalance, '—', '—', money(headCurrency, openingMinor), ''],
        ...rows.map((row): readonly string[] => {
          const entry = row.entry;
          const note = entry.description?.trim() ?? '';
          const original =
            entry.reversesEntryId === null
              ? undefined
              : entries.find((candidate) => candidate.id === entry.reversesEntryId);
          const kind =
            entry.type === 'DEBT'
              ? S.stmt.rowDebt
              : entry.type === 'PAYMENT'
                ? S.stmt.rowPayment
                : S.stmt.stateReversal;
          const description =
            entry.type === 'REVERSAL'
              ? S.stmt.reversalOf + ' ' + (original?.reference ?? '') + (note === '' ? '' : ' — ' + note)
              : entry.reference + ' · ' + (note === '' ? kind : kind + ' · ' + note);
          // A reversal moves no money of its own: the amount that went away is the cancelled entry's, struck above.
          const debtCell = entry.type === 'DEBT' ? money(entry.currency, entry.amountMinor) : '—';
          const paidCell = entry.type === 'PAYMENT' ? money(entry.currency, entry.amountMinor) : '—';
          const state =
            entry.type === 'REVERSAL'
              ? S.stmt.stateReversal
              : row.reversed
                ? S.stmt.stateCancelled
                : entry.type === 'DEBT'
                  ? S.stmt.stateOpen
                  : S.stmt.statePaid;
          return [
            formatDay(entry.entryDate),
            description,
            debtCell,
            paidCell,
            money(entry.currency, row.balance),
            state,
          ];
        }),
      ],
      summary: {
        debt: money(headCurrency, headDebt),
        paid: money(headCurrency, headPaid),
        balance: money(headCurrency, Math.abs(headBalance)),
        // A positive balance is money the customer still owes the shop (see headBalance: receivable closes are added,
        // payable ones subtracted), so it is «مستحق لك» - the same word the receivable row above wears.
        state: headBalance === 0 ? S.stateSettled : headBalance > 0 ? S.stateDueToYou : S.stateDueOnYou,
        stateTone: headBalance > 0 ? ('ok' as const) : headBalance < 0 ? ('due' as const) : ('ok' as const),
        settled: headBalance === 0,
      },
      summaryLabels: [S.summaryDebt, S.summaryPaid, S.summaryBalance],
      totals,
      pageLabel: S.stmt.page,
      pageOf: S.stmt.pageOf,
      activeWord: S.stmt.stateOpen,
      cancelledWord: S.rowCancelled,
      reversalWord: S.stmt.rowReversal,
      signature: S.signature,
      balanceInWords: amountInArabicWords(Math.abs(headBalance) as Minor, headCurrency),
      installments: allInstallments
        .filter((inst) => inst.partyId === partyId && inst.currency === headCurrency)
        .slice()
        .sort((a, b) => (a.dueDateIso < b.dueDateIso ? -1 : a.dueDateIso > b.dueDateIso ? 1 : 0))
        .map((inst, idx) => ({
          label: inst.note && inst.note.trim() !== '' ? inst.note.trim() : `قسط رقم ${String(idx + 1)}`,
          dueDateIso: inst.dueDateIso,
          amountText: money(inst.currency, inst.amountMinor) + ' ' + currencyName(inst.currency),
          statusLabel: inst.paidAtIso !== null ? 'مدفوع' : inst.dueDateIso < today ? 'متأخر' : 'مستحق قريباً',
        })),
      footerNote: [branding.paymentDetails ?? '', branding.defaultFooterNote ?? '']
        .map((s) => s.trim())
        .filter((s) => s !== '')
        .join('\n'),
      customLogoDataUrl: prefs.mode === 'business' ? branding.logoDataUrl : null,
      stampDataUrl: prefs.mode === 'business' ? (branding.stampDataUrl ?? null) : null,
      signatureDataUrl: branding.signatureDataUrl ?? null,
      showBalanceConfirmation: prefs.mode === 'business',
    };
  };

  /**
   * The share button hands the phone the statement itself, as the PDF we already build, so what arrives in WhatsApp is
   * the document and not a message about it. When the phone will not take a file, the PDF is saved and the summary text
   * is offered beside it, which is the only honest fallback: we cannot attach a file the share sheet refused.
   */
  const shareStatementPdf = async (): Promise<void> => {
    if (party === undefined) return;
    const file = statementFile();
    const baseName = 'كشف-حساب-' + arabicFileStem(party.name) + '-' + todayIso();
    const summary =
      S.statementTitle +
      ' — ' +
      party.name +
      '\n' +
      S.summaryDebt +
      ': ' +
      file.summary.debt +
      '\n' +
      S.summaryPaid +
      ': ' +
      file.summary.paid +
      '\n' +
      S.summaryBalance +
      ': ' +
      file.summary.balance;
    setShareNote(null);
    const bytes = await statementPdf(file);
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
    const outcome = await shareExportFile({
      blob,
      fileName: baseName + '.pdf',
      title: S.statementTitle + ' — ' + party.name,
      text: summary,
    });
    if (outcome === 'shared') {
      setShareNote({ text: 'تمت مشاركة كشف الحساب PDF.', whatsappUrl: null });
      return;
    }
    if (outcome === 'cancelled') return;
    // The share was refused. Say where the file really is: on the phone it is written to a folder a file manager can
    // open, and if even that failed the sentence says so instead of claiming a statement the merchant cannot find.
    setShareNote({
      text: 'هاتفك لم يقبل مشاركة الملف مباشرة — جارٍ حفظ «' + baseName + '.pdf»…',
      whatsappUrl: null,
    });
    const saved = await saveBytes(bytes, baseName + '.pdf', 'application/pdf');
    setShareNote({
      text: saved.ok
        ? 'هاتفك لم يقبل مشاركة الملف مباشرة — ' +
          saveNote(saved, 'كشف الحساب PDF').text +
          ' تقدر تفتحه من مدير الملفات، واضغط «فتح واتساب» لإرسال الملخص وإرفاق الملف.'
        : 'هاتفك لم يقبل مشاركة الملف مباشرة، وتعذّر حفظ الكشف على جهازك — ما في نسخة تقدر تفتحها من ملفات الهاتف. اضغط «فتح واتساب» لإرسال الملخص.',
      whatsappUrl: whatsappLink(summary),
    });
  };

  const exportStatement = (format: 'csv' | 'txt' | 'pdf' | 'xlsx' | 'png'): void => {
    const file = statementFile();
    // Arabic on the phone, which is the name he reads in his file manager and the name he asked for.
    const name = 'كشف-حساب-' + arabicFileStem(party.name) + '-' + todayIso();
    if (format === 'pdf') {
      setShareNote({ text: 'جارٍ حفظ «' + name + '.pdf» في مجلد ' + EXPORT_FOLDER + '…', whatsappUrl: null });
      void statementPdf(file).then(async (bytes) => {
        const saved = await saveBytes(bytes, name + '.pdf', 'application/pdf');
        setShareNote({ text: saveNote(saved, 'كشف الحساب PDF').text, whatsappUrl: null });
      });
      return;
    }
    if (format === 'xlsx') {
      const bytes = buildStatementXlsxBytes(file);
      saveBytes(bytes, name + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      return;
    }
    if (format === 'png') {
      void generateStatementCardPng(file).then((blob) =>
        blob.arrayBuffer().then((buf) => saveBytes(new Uint8Array(buf), name + '.png', 'image/png')),
      );
      return;
    }
    const body = format === 'csv' ? statementCsv(file) : statementText(file);
    saveBytes(
      new TextEncoder().encode('\ufeff' + body),
      name + (format === 'csv' ? '.csv' : '.txt'),
      format === 'csv' ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8',
    );
  };

  const currentLimit = limits[party.id];
  const receivables = balances
    .filter((row) => row.side === 'RECEIVABLE' && row.balance > 0)
    .map((row) => ({ currency: row.currency, amountMinor: row.balance }));
  const limitStatus = prefs.mode === 'business' ? creditLimitState(balances, currentLimit) : 'none';
  const reminderHref =
    receivables.length > 0
      ? whatsappPhoneLink(
          party.phone,
          buildReminderMessage({
            mode: prefs.mode,
            partyName: party.name,
            businessName: identity.profile.name,
            receivables,
          }),
        )
      : null;

  const saveLimit = (): void => {
    const trimmed = limitText.trim();
    if (trimmed === '') {
      setCreditLimit(party.id, null);
      setEditingLimit(false);
      setMessage('تم إلغاء الحد الائتماني لهذا العميل.');
      return;
    }
    const minor = parseAmount(trimmed, exponentOf(limitCurrency));
    if (minor === null || minor <= 0) {
      setRefusal('amountInvalid');
      return;
    }
    setCreditLimit(party.id, { currency: limitCurrency, limitMinor: minor });
    setEditingLimit(false);
    setRefusal(null);
    setMessage('تم حفظ الحد الائتماني.');
  };

  return (
    <section className="qy-debts" data-testid="party-view">
      <div className="qy-debts__actions">
        <button type="button" className="qy-btn qy-btn--tonal" onClick={onBack}>
          {S.back}
        </button>
      </div>

      <div className="qy-card qy-stack">
        <div className="qy-row">
          <h2 className="qy-debts__name">{party.name}</h2>
          {reminderHref !== null ? (
            <a
              href={reminderHref}
              target="_blank"
              rel="noreferrer"
              className="qy-btn qy-btn--tonal qy-btn--sm"
              data-testid="party-whatsapp-remind"
            >
              <MessageCircle size={16} aria-hidden="true" />
              <span>تذكير عبر واتساب</span>
            </a>
          ) : null}
        </div>
        <div className="qy-debts__tags">
          {prefs.mode === 'business' && party.isCustomer ? (
            <span className="qy-debts__tag">{S.customerTag}</span>
          ) : null}
          {prefs.mode === 'business' && party.isSupplier ? (
            <span className="qy-debts__tag">{S.supplierTag}</span>
          ) : null}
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
                {/* The word comes from the side the balance is on, not from the sign of the number: balancesOf reports a
                    payable balance as a positive figure too, so the sign alone called a debt the shop owes «لك عنده». */}
                <span className="qy-caption">
                  {row.balance === 0 ? S.stateSettled : row.side === 'RECEIVABLE' ? S.owedToYou : S.owedByYou}
                </span>
                <span
                  className={row.side === 'RECEIVABLE' ? 'qy-debts__money-in' : 'qy-debts__money-out'}
                  data-testid="party-total"
                >
                  <span className="qy-amount">
                    {formatDisplayIn(row.currency, Math.abs(row.balance) as Minor)}
                  </span>{' '}
                  {currencyLabel(row.currency)}
                </span>
              </div>
            ))}
          </div>
        )}

        {prefs.mode === 'business' && party.isCustomer ? (
          <div className="qy-stack" style={{ paddingTop: '8px', borderTop: '1px solid var(--qy-border)' }}>
            <div className="qy-row">
              <span className="qy-inline qy-caption">
                <ShieldAlert size={15} aria-hidden="true" />
                <span>
                  الحد الائتماني:{' '}
                  {currentLimit === undefined ? (
                    'غير محدد'
                  ) : (
                    <>
                      <span className="qy-amount">
                        {formatDisplayIn(currentLimit.currency, currentLimit.limitMinor)}
                      </span>{' '}
                      {currencyLabel(currentLimit.currency)}
                      {limitStatus === 'exceeded'
                        ? ' · متجاوز!'
                        : limitStatus === 'near'
                          ? ' · قريب من الحد'
                          : ' · ضمن الحد'}
                    </>
                  )}
                </span>
              </span>
              <button
                type="button"
                className="qy-btn qy-btn--ghost qy-btn--sm"
                data-testid="party-limit-toggle"
                onClick={() => {
                  setEditingLimit(!editingLimit);
                  setLimitText(
                    currentLimit === undefined
                      ? ''
                      : amountTextPlain(currentLimit.limitMinor, exponentOf(currentLimit.currency)),
                  );
                }}
              >
                {editingLimit ? 'إغلاق' : currentLimit === undefined ? 'تحديد حد' : 'تعديل الحد'}
              </button>
            </div>
            {editingLimit ? (
              <div className="qy-stack">
                <div className="qy-grid-2">
                  <AmountInput
                    className="qy-input"
                    placeholder="اتركه فارغًا لإلغاء الحد"
                    value={limitText}
                    data-testid="party-limit-input"
                    onValueChange={setLimitText}
                  />
                  <div className="qy-inline">
                    <select
                      className="qy-select"
                      value={limitCurrency}
                      onChange={(event) => setLimitCurrency(event.target.value)}
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="qy-btn qy-btn--primary qy-btn--sm"
                      data-testid="party-limit-save"
                      onClick={saveLimit}
                    >
                      حفظ
                    </button>
                  </div>
                </div>
                <label className="qy-debts__field">
                  <span className="qy-caption">الإجراء عند تجاوز السقف (100%):</span>
                  <select
                    className="qy-select"
                    value={limitPolicy}
                    data-testid="party-limit-policy"
                    onChange={(event) =>
                      setCreditLimitPolicy(event.target.value === 'block' ? 'block' : 'warn')
                    }
                  >
                    <option value="warn">تحذير مع السماح بالتأكيد</option>
                    <option value="block">منع إضافة دين جديد عند التجاوز</option>
                  </select>
                </label>
              </div>
            ) : null}
          </div>
        ) : null}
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

      <InstallmentsPanel
        partyId={party.id}
        defaultCurrency={defaultCurrencyFor(entries, party.id)}
        defaultSide={party.isCustomer ? 'RECEIVABLE' : 'PAYABLE'}
      />

      <section className="qy-card qy-stack" data-testid="party-statement">
        <div className="qy-debts__statementhead">
          <h3>{S.statement}</h3>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="qy-btn qy-btn--primary qy-btn--sm"
              data-testid="party-unified-export-open"
              onClick={() => setUnifiedExportOpen(true)}
            >
              <FileOutput size={14} aria-hidden="true" />
              <span>تصدير A4</span>
            </button>
            <button
              type="button"
              className="qy-btn qy-btn--tonal qy-btn--sm"
              data-testid="party-export-open"
              onClick={() => setExporting(true)}
            >
              {S.exportOpen}
            </button>
          </div>
        </div>
        <StatementTable
          party={party}
          entries={entries}
          period={period}
          onPeriod={setPeriod}
          brand={brand}
          brandLine={registry}
          onOpenEntry={onOpenEntry}
        />
      </section>

      <UnifiedExportSheet
        open={unifiedExportOpen}
        onClose={() => setUnifiedExportOpen(false)}
        initialKind="statement"
        initialCurrency={defaultCurrencyFor(entries, party.id)}
        initialPartyId={party.id}
      />

      {exporting ? (
        <div
          className="qy-debts__sheet"
          role="dialog"
          aria-modal="true"
          aria-label={S.exportTitle}
          data-testid="party-export-sheet"
        >
          <div className="qy-debts__panel">
            <div className="qy-debts__sheethead">
              <h2>{S.exportTitle}</h2>
              <button
                type="button"
                className="qy-btn qy-btn--ghost"
                data-testid="party-export-close"
                onClick={() => setExporting(false)}
              >
                {S.exportClose}
              </button>
            </div>

            <table className="qy-debts__preview" data-testid="party-export-preview">
              <thead>
                <tr>
                  <th scope="col">{S.stmt.currencyColumn}</th>
                  <th scope="col">{S.summaryPaid}</th>
                  <th scope="col">{S.summaryDebt}</th>
                  <th scope="col">{S.colNet}</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((row) => (
                  <tr key={row.currency}>
                    <td>{currencyName(row.currency)}</td>
                    <td>{formatDisplayIn(row.currency, row.paid)}</td>
                    <td>{formatDisplayIn(row.currency, row.debt)}</td>
                    <td>{formatDisplayIn(row.currency, row.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="qy-debts__formats">
              <button
                type="button"
                className="qy-btn qy-btn--tonal"
                data-testid="party-export-pdf"
                onClick={() => exportStatement('pdf')}
              >
                {S.exportPdf}
              </button>
              <button
                type="button"
                className="qy-btn qy-btn--tonal"
                data-testid="party-export-xlsx"
                onClick={() => exportStatement('xlsx')}
              >
                Excel (.xlsx)
              </button>
              <button
                type="button"
                className="qy-btn qy-btn--tonal"
                data-testid="party-export-png"
                onClick={() => exportStatement('png')}
              >
                بطاقة واتساب (PNG)
              </button>
              <button
                type="button"
                className="qy-btn qy-btn--tonal"
                data-testid="party-export-csv"
                onClick={() => exportStatement('csv')}
              >
                {S.exportCsv}
              </button>
              <button
                type="button"
                className="qy-btn qy-btn--tonal"
                data-testid="party-export-txt"
                onClick={() => exportStatement('txt')}
              >
                {S.exportTxt}
              </button>
              {/* The statement itself is handed to the phone's share sheet, so a PDF is what gets attached. */}
              <button
                type="button"
                className="qy-btn qy-btn--tonal"
                data-testid="party-share-whatsapp"
                onClick={() => void shareStatementPdf()}
              >
                {S.share}
              </button>
            </div>
            {shareNote !== null ? (
              <div className="qy-debt__share-note" role="status" data-testid="party-share-note">
                <span>{shareNote.text}</span>
                {shareNote.whatsappUrl !== null ? (
                  <a
                    href={shareNote.whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="qy-debt__share-link"
                  >
                    فتح واتساب
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
