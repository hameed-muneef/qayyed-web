import { useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FileText,
  FileType2,
  Image as ImageIcon,
  ShieldAlert,
  Sparkles,
  Table2,
} from 'lucide-react';
import { AmountInput } from '../../components/AmountInput';
import { WhatsAppIcon } from '../../components/WhatsAppIcon';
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
import {
  currencyLabel,
  currencyName,
  defaultCurrencyFor,
  directionOf,
  formatDay,
  statementReference,
} from './format';
import { EntryForm } from './EntryForm';
import { installmentsStore } from './installments';
import { InstallmentsPanel } from './InstallmentsPanel';
import { StatementTable } from './StatementTable';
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
import { whatsappPhoneLink } from '../../lib/share';
import { isIsoDate, todayIso } from '../../lib/dates';
import {
  buildReminderMessage,
  creditLimitPolicyStore,
  creditLimitsStore,
  creditLimitState,
  setCreditLimit,
  setCreditLimitPolicy,
} from './whatsapp';

type ExportRangeMode = 'all' | 'month' | 'last30' | 'custom';
type StatementFormat = 'pdf' | 'png' | 'xlsx' | 'csv' | 'txt';

const STATEMENT_FORMATS: readonly {
  readonly id: StatementFormat;
  readonly label: string;
  readonly short: string;
  readonly sub: string;
  readonly ext: string;
  readonly mime: string;
  readonly fileTitle: string;
}[] = [
  {
    id: 'pdf',
    label: 'PDF',
    short: 'PDF',
    sub: 'تقرير للطباعة',
    ext: '.pdf',
    mime: 'application/pdf',
    fileTitle: 'كشف الحساب PDF',
  },
  {
    id: 'png',
    label: 'صورة PNG',
    short: 'PNG',
    sub: 'بطاقة سريعة',
    ext: '.png',
    mime: 'image/png',
    fileTitle: 'بطاقة كشف الحساب PNG',
  },
  {
    id: 'xlsx',
    label: 'Excel',
    short: 'Excel',
    sub: 'جدول للتعديل',
    ext: '.xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    fileTitle: 'ملف Excel',
  },
  {
    id: 'csv',
    label: 'CSV',
    short: 'CSV',
    sub: 'بيانات خفيفة',
    ext: '.csv',
    mime: 'text/csv;charset=utf-8',
    fileTitle: 'ملف CSV',
  },
  {
    id: 'txt',
    label: 'نص TXT',
    short: 'TXT',
    sub: 'ملخص نصي',
    ext: '.txt',
    mime: 'text/plain;charset=utf-8',
    fileTitle: 'الملف النصي',
  },
];

function shiftIsoDays(iso: string, deltaDays: number): string {
  const dt = new Date(iso + 'T00:00:00Z');
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function monthEndIso(monthPrefix: string): string {
  const dt = new Date(monthPrefix + '-01T00:00:00Z');
  dt.setUTCMonth(dt.getUTCMonth() + 1);
  dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}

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
  const [unifiedExportOpen, setUnifiedExportOpen] = useState(false);
  const today = todayIso();
  // One unified date range drives both the on-screen preview and every exported/shared file.
  const [exportRange, setExportRange] = useState<ExportRangeMode>('all');
  const [customFrom, setCustomFrom] = useState<string>(() => today.slice(0, 7) + '-01');
  const [customTo, setCustomTo] = useState<string>(() => today);
  const [selectedFormat, setSelectedFormat] = useState<StatementFormat>('pdf');
  const [busyAction, setBusyAction] = useState<'download' | 'share' | null>(null);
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

  const resolvedExportRange = useMemo(() => {
    const monthPrefix = today.slice(0, 7);
    if (exportRange === 'month') {
      return {
        valid: true as const,
        from: monthPrefix + '-01',
        to: today.startsWith(monthPrefix) ? today : monthEndIso(monthPrefix),
      };
    }
    if (exportRange === 'last30') {
      return { valid: true as const, from: shiftIsoDays(today, -29), to: today };
    }
    if (exportRange === 'custom') {
      if (!isIsoDate(customFrom) || !isIsoDate(customTo)) {
        return { valid: false as const, reason: 'يرجى تحديد تاريخ البداية والنهاية بشكل صحيح.' };
      }
      if (customFrom > customTo) {
        return { valid: false as const, reason: 'تاريخ البداية يجب أن يكون قبل أو نفس تاريخ النهاية.' };
      }
      return { valid: true as const, from: customFrom, to: customTo };
    }
    return { valid: true as const, from: null, to: null };
  }, [exportRange, customFrom, customTo, today]);

  const exportRows = useMemo(() => {
    const statement = statementOf(entries, partyId);
    if (!resolvedExportRange.valid) return [];
    const { from, to } = resolvedExportRange;
    if (from === null || to === null) return statement;
    return statement.filter((row) => row.entry.entryDate >= from && row.entry.entryDate <= to);
  }, [entries, partyId, resolvedExportRange]);

  const hasAnyEntries = useMemo(() => statementOf(entries, partyId).length > 0, [entries, partyId]);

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
    const rows = exportRows;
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
    // The header names the period the reader asked for: a chosen range prints «من … إلى …», and the whole book
    // runs from its first entry to its last.
    // The period is written the way the header states it: «من … إلى …».
    const span = (from: string, to: string): string =>
      S.stmt.periodFrom + ' ' + formatDay(from) + ' ' + S.stmt.periodTo + ' ' + formatDay(to);
    const periodText =
      resolvedExportRange.valid && resolvedExportRange.from !== null && resolvedExportRange.to !== null
        ? span(resolvedExportRange.from, resolvedExportRange.to)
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
        const last = dates[dates.length - 1] ?? today;
        const anchor = exportRange === 'month' ? today.slice(0, 7) : last.slice(0, 7);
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

  const buildStatementPayload = async (
    format: StatementFormat,
    file: StatementFile,
  ): Promise<{ readonly bytes: Uint8Array; readonly blob: Blob }> => {
    const meta = STATEMENT_FORMATS.find((item) => item.id === format)!;
    if (format === 'pdf') {
      const bytes = await statementPdf(file);
      return { bytes, blob: new Blob([new Uint8Array(bytes)], { type: meta.mime }) };
    }
    if (format === 'png') {
      const blob = await generateStatementCardPng(file);
      const buf = await blob.arrayBuffer();
      return { bytes: new Uint8Array(buf), blob };
    }
    if (format === 'xlsx') {
      const bytes = buildStatementXlsxBytes(file);
      return { bytes, blob: new Blob([new Uint8Array(bytes)], { type: meta.mime }) };
    }
    const body = format === 'csv' ? statementCsv(file) : statementText(file);
    const bytes = new TextEncoder().encode('\ufeff' + body);
    return { bytes, blob: new Blob([new Uint8Array(bytes)], { type: meta.mime }) };
  };

  /**
   * Shares the currently selected format directly through the device share sheet (WhatsApp, etc.).
   * When direct file sharing is unavailable, saves the file honestly and offers WhatsApp with the text summary.
   */
  const shareStatement = async (format: StatementFormat): Promise<void> => {
    if (party === undefined || busyAction !== null) return;
    if (!resolvedExportRange.valid) {
      setShareNote({ text: resolvedExportRange.reason, whatsappUrl: null });
      return;
    }
    const meta = STATEMENT_FORMATS.find((item) => item.id === format)!;
    const file = statementFile();
    const baseName = 'كشف-حساب-' + arabicFileStem(party.name) + '-' + todayIso();
    const fullName = baseName + meta.ext;
    const summary = [
      S.statementTitle + ' — ' + party.name,
      S.summaryDebt + ': ' + file.summary.debt,
      S.summaryPaid + ': ' + file.summary.paid,
      S.summaryBalance + ': ' + file.summary.balance,
    ]
      .map((line) => '\u200F' + line)
      .join('\n');
    setBusyAction('share');
    setShareNote(null);
    try {
      const { bytes, blob } = await buildStatementPayload(format, file);
      const outcome = await shareExportFile({
        blob,
        fileName: fullName,
        title: S.statementTitle + ' — ' + party.name,
        text: summary,
      });
      if (outcome === 'shared') {
        setShareNote({ text: 'تمت مشاركة ' + meta.fileTitle + '.', whatsappUrl: null });
        return;
      }
      if (outcome === 'cancelled') return;
      const saved = await saveBytes(bytes, fullName, meta.mime);
      setShareNote({
        text: saved.ok
          ? 'هاتفك لم يقبل مشاركة الملف مباشرة — ' +
            saveNote(saved, meta.fileTitle).text +
            ' تقدر تفتحه من مدير الملفات، واضغط «فتح واتساب» لإرسال الملخص وإرفاق الملف.'
          : 'هاتفك لم يقبل مشاركة الملف مباشرة، وتعذّر حفظ ' +
            meta.fileTitle +
            ' على جهازك. اضغط «فتح واتساب» لإرسال الملخص.',
        whatsappUrl: whatsappPhoneLink(party.phone, summary),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const exportStatement = async (format: StatementFormat): Promise<void> => {
    if (busyAction !== null) return;
    if (!resolvedExportRange.valid) {
      setShareNote({ text: resolvedExportRange.reason, whatsappUrl: null });
      return;
    }
    const meta = STATEMENT_FORMATS.find((item) => item.id === format)!;
    const file = statementFile();
    const baseName = 'كشف-حساب-' + arabicFileStem(party.name) + '-' + todayIso();
    const fullName = baseName + meta.ext;
    setBusyAction('download');
    setShareNote({
      text: 'جارٍ حفظ «' + fullName + '» في مجلد ' + EXPORT_FOLDER + '…',
      whatsappUrl: null,
    });
    try {
      const { bytes } = await buildStatementPayload(format, file);
      const saved = await saveBytes(bytes, fullName, meta.mime);
      setShareNote({
        text: saveNote(saved, meta.fileTitle).text,
        whatsappUrl:
          format === 'png' ? whatsappPhoneLink(party.phone, `${S.statementTitle} — ${party.name}`) : null,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const activeFormatMeta = STATEMENT_FORMATS.find((item) => item.id === selectedFormat)!;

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
              <WhatsAppIcon size={16} />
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
                {/* The account and its figure together: a payable balance is a positive number too, and a receivable
                    account can carry a negative line after a payment in another currency. */}
                <span className="qy-caption">
                  {directionOf(row.side, row.balance) === 'settled'
                    ? S.stateSettled
                    : directionOf(row.side, row.balance) === 'owedToYou'
                      ? S.owedToYou
                      : S.owedByYou}
                </span>
                <span
                  className={
                    directionOf(row.side, row.balance) === 'owedToYou'
                      ? 'qy-debts__money-in'
                      : 'qy-debts__money-out'
                  }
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
          <div>
            <h3>{S.statement}</h3>
            {hasAnyEntries ? (
              <p className="qy-stmt-bar__meta" style={{ margin: '2px 0 0' }}>
                {resolvedExportRange.valid ? `${exportRows.length} حركة` : 'فترة غير صحيحة'}
              </p>
            ) : null}
          </div>
          {hasAnyEntries ? (
            <button
              type="button"
              className="qy-stmt-bar__studio-btn"
              data-testid="party-unified-export-open"
              onClick={() => setUnifiedExportOpen(true)}
            >
              <Sparkles size={14} aria-hidden="true" />
              <span>تصميم A4 مخصّص</span>
            </button>
          ) : null}
        </div>

        {hasAnyEntries ? (
          <div className="qy-stmt-bar" data-testid="statement-controls">
            {/* Single Date Range Filter driving both preview and exports */}
            <div className="qy-stmt-bar__group">
              <span className="qy-stmt-bar__label">الفترة الزمنية</span>
              <div className="qy-stmt-bar__periods" role="group" aria-label="تخصيص فترة كشف الحساب">
                {(
                  [
                    { id: 'all', label: 'الكل' },
                    { id: 'month', label: 'هذا الشهر' },
                    { id: 'last30', label: 'آخر 30 يوم' },
                    { id: 'custom', label: 'فترة مخصصة' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="qy-stmt-bar__period-btn"
                    aria-pressed={exportRange === item.id}
                    data-testid={`party-export-period-${item.id}`}
                    onClick={() => {
                      setExportRange(item.id);
                      setShareNote(null);
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {exportRange === 'custom' ? (
                <div className="qy-stmt-bar__dates" data-testid="party-export-custom-dates">
                  <label className="qy-stmt-bar__date-field">
                    <span>من تاريخ</span>
                    <input
                      type="date"
                      value={customFrom}
                      data-testid="party-export-from"
                      onChange={(e) => setCustomFrom(e.target.value)}
                    />
                  </label>
                  <label className="qy-stmt-bar__date-field">
                    <span>إلى تاريخ</span>
                    <input
                      type="date"
                      value={customTo}
                      data-testid="party-export-to"
                      onChange={(e) => setCustomTo(e.target.value)}
                    />
                  </label>
                </div>
              ) : null}

              {!resolvedExportRange.valid ? (
                <p className="qy-debts__refusal" role="alert" data-testid="party-export-range-error">
                  {resolvedExportRange.reason}
                </p>
              ) : null}
            </div>

            {/* Step 1: Choose Format/Type */}
            <div className="qy-stmt-bar__group">
              <span className="qy-stmt-bar__label">أولاً: اختر نوع الملف</span>
              <div className="qy-stmt-bar__formats" role="group" aria-label="اختر نوع ملف كشف الحساب">
                {STATEMENT_FORMATS.map((fmt) => {
                  const Icon =
                    fmt.id === 'pdf'
                      ? FileText
                      : fmt.id === 'png'
                        ? ImageIcon
                        : fmt.id === 'xlsx'
                          ? FileSpreadsheet
                          : fmt.id === 'csv'
                            ? Table2
                            : FileType2;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      className="qy-stmt-bar__fmt"
                      aria-pressed={selectedFormat === fmt.id}
                      data-testid={`statement-format-${fmt.id}`}
                      onClick={() => {
                        setSelectedFormat(fmt.id);
                        setShareNote(null);
                      }}
                    >
                      <span className="qy-stmt-bar__fmt-top">
                        <Icon size={15} aria-hidden="true" />
                        <span>{fmt.label}</span>
                      </span>
                      <span className="qy-stmt-bar__fmt-sub">{fmt.sub}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Download or Share the Selected Format */}
            <div className="qy-stmt-bar__group">
              <span className="qy-stmt-bar__label">ثانياً: تحميل أو مشاركة</span>
              <div className="qy-stmt-bar__actions">
                <button
                  type="button"
                  className="qy-stmt-bar__btn qy-stmt-bar__btn--download"
                  disabled={!resolvedExportRange.valid || busyAction !== null}
                  data-testid="statement-action-download"
                  onClick={() => void exportStatement(selectedFormat)}
                >
                  <Download size={17} aria-hidden="true" />
                  <span>
                    {busyAction === 'download'
                      ? `جارٍ تجهيز ${activeFormatMeta.label}…`
                      : `تحميل ${activeFormatMeta.label}`}
                  </span>
                </button>
                <button
                  type="button"
                  className="qy-stmt-bar__btn qy-stmt-bar__btn--wa"
                  disabled={!resolvedExportRange.valid || busyAction !== null}
                  data-testid="statement-action-share"
                  onClick={() => void shareStatement(selectedFormat)}
                >
                  <WhatsAppIcon size={18} />
                  <span>
                    {busyAction === 'share'
                      ? `جارٍ تجهيز ${activeFormatMeta.label}…`
                      : `مشاركة ${activeFormatMeta.label} عبر واتساب`}
                  </span>
                </button>
              </div>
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
                    <WhatsAppIcon size={15} />
                    <span>فتح واتساب</span>
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <StatementTable
          party={party}
          entries={entries}
          range={{
            fromIso: resolvedExportRange.valid ? resolvedExportRange.from : null,
            toIso: resolvedExportRange.valid ? resolvedExportRange.to : null,
            valid: resolvedExportRange.valid,
          }}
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
    </section>
  );
}
