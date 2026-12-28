import { useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  BarChart3,
  Bell,
  ChevronDown,
  CloudUpload,
  FileOutput,
  FileSpreadsheet,
  FileText,
  Landmark,
  Lock,
  NotebookText,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useRouter } from '../../app/router';
import { AmountInput } from '../../components/AmountInput';
import { BalanceWord } from '../../components/BalanceWord';
import { UnreadableBook } from '../../components/UnreadableBook';
import { ReceiptShareModal } from '../../components/report/ReceiptShareModal';
import type { ReceiptCardData } from '../../components/report/receiptCard';
import { UnifiedExportSheet } from '../../components/report/UnifiedExportSheet';
import { CURRENCIES, exponentOf } from '../../domain/currencies';
import { addAmounts, parseAmount, formatDisplayIn } from '../../domain/money';
import type { CashKind } from '../../domain/types';
import { newId } from '../../lib/ids';
import { businessStore, prefsStore } from '../settings/store';
import { useStored } from '../debts/useStored';
import './cashbook.css';
import {
  activeFilterCount,
  filterItems,
  NO_FILTER,
  type FeedFilter,
  type KindFilter,
  type PeriodPreset,
} from './filters';
import { categoriesOf, currenciesOf, feedOf, totalsFor, type FeedLine } from './selectors';
import { openingCurrency } from './currency';
import { CashEntryModal } from './CashEntryModal';
import { isReservedCategory } from './reserved';
import { FiltersBar } from './FiltersBar';
import { ClosingPanel } from './ClosingPanel';
import { cashStrings as S, recurringAlreadyPosted } from './strings';
import { type CashMethod } from './store';
import { useCashbook } from './useCashbook';
import { isStale, latestClosing } from './closing';
import { currencyFlag, fullCurrencyName } from './flags';
import { CsvImportModal } from './CsvImportModal';
import { currencyExchangesStore, exchangeAdjustmentFor } from './exchange';
import { ExchangeModal } from './ExchangeModal';
import {
  cancelInternalTransfer,
  internalTransfersStore,
  liquidityFor,
  postRecurringTemplate,
  receiptsStore,
  recordInternalTransfer,
  recurringStore,
  type RecurringFrequency,
  type RecurringTemplate,
  type TransferChannel,
} from './extras';

type ActiveSheet =
  | null
  | 'movements'
  | 'export'
  | 'executiveExport'
  | 'closureExport'
  | 'closing'
  | 'exchange'
  | 'csvImport'
  | 'notifications';
type MovementsSubTab = 'list' | 'recurring' | 'transfer';

const REASONS: Record<
  'amountEmpty' | 'amountInvalid' | 'amountZero' | 'method' | 'category' | 'reserved' | 'date' | 'future',
  string
> = {
  amountEmpty: S.amountEmpty,
  amountInvalid: S.amountInvalid,
  amountZero: S.amountZero,
  method: S.methodRefused,
  category: S.categoryRefused,
  reserved: S.reservedRefused,
  date: S.dateRefused,
  future: S.futureDateRefused,
};

const METHOD_LABELS: Readonly<Record<CashMethod, string>> = {
  cash: S.methodCash,
  transfer: S.methodTransfer,
  card: S.methodCard,
  cheque: S.methodCheque,
  wallet: S.methodWallet,
};

const QUICK_PERIODS: readonly { readonly value: PeriodPreset; readonly label: string }[] = [
  { value: 'all', label: 'الكل' },
  { value: 'day', label: 'اليوم' },
  { value: 'week', label: 'أسبوع' },
  { value: 'month', label: 'شهر' },
];

const QUICK_KINDS: readonly { readonly value: KindFilter; readonly label: string }[] = [
  { value: 'all', label: 'الكل' },
  { value: 'INCOME', label: S.income },
  { value: 'EXPENSE', label: S.expense },
];

function yesterdayIso(today: string): string {
  const parts = today.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return '';
  const dt = new Date(Date.UTC(parts[0] ?? 2026, (parts[1] ?? 1) - 1, (parts[2] ?? 1) - 1));
  return dt.toISOString().slice(0, 10);
}

function dayHeading(dateIso: string, today: string, yesterday: string): string {
  if (dateIso === today) return 'اليوم';
  if (dateIso === yesterday) return 'أمس';
  return dateIso;
}

interface DayGroup {
  readonly dateIso: string;
  readonly lines: readonly FeedLine[];
}

function groupByDate(lines: readonly FeedLine[]): readonly DayGroup[] {
  const groups: { dateIso: string; lines: FeedLine[] }[] = [];
  for (const line of lines) {
    const prev = groups[groups.length - 1];
    if (prev !== undefined && prev.dateIso === line.item.dateIso) {
      prev.lines.push(line);
    } else {
      groups.push({ dateIso: line.item.dateIso, lines: [line] });
    }
  }
  return groups;
}

export default function CashbookScreen() {
  const { navigate } = useRouter();
  const {
    items,
    today,
    readState,
    undoableId,
    ledgerFailed,
    closings,
    add,
    cancel,
    undoCancel,
    dismissUndo,
    closeDay,
    reviseDay,
  } = useCashbook();

  const prefs = useStored(prefsStore);
  const business = useStored(businessStore);
  const mode = prefs.mode;
  const receipts = useStored(receiptsStore);
  const templates = useStored(recurringStore);
  const transfers = useStored(internalTransfersStore);
  const exchanges = useStored(currencyExchangesStore);

  const defaultCur = useMemo(() => openingCurrency(), []);
  const yesterday = useMemo(() => yesterdayIso(today), [today]);

  // Dynamic "عرض" currencies: currencies with recorded entries or active currency exchanges.
  const usedCurrencies = useMemo(() => {
    const live = items.filter((item) => !item.cancelled);
    const list = [...currenciesOf(live)];
    for (const ex of exchanges) {
      if (ex.cancelled) continue;
      if (!list.includes(ex.fromCurrency)) list.push(ex.fromCurrency);
      if (!list.includes(ex.toCurrency)) list.push(ex.toCurrency);
    }
    return list;
  }, [items, exchanges]);

  // Separate states: "عرض" (view currency) vs "إدخال" (entry currency).
  const [selectedViewCurrency, setSelectedViewCurrency] = useState<string>(defaultCur);
  const [entryCurrency, setEntryCurrency] = useState<string>(defaultCur);

  // Active view currency always resolves to a real used currency when any exist, else defaultCur.
  const viewCurrency = useMemo(() => {
    if (usedCurrencies.length === 0) return defaultCur;
    if (usedCurrencies.includes(selectedViewCurrency)) return selectedViewCurrency;
    if (usedCurrencies.includes(defaultCur)) return defaultCur;
    return usedCurrencies[0]!;
  }, [usedCurrencies, selectedViewCurrency, defaultCur]);

  const viewCurrencyOptions = useMemo(
    () => (usedCurrencies.length > 0 ? usedCurrencies : [viewCurrency]),
    [usedCurrencies, viewCurrency],
  );

  // Hero balance figures strictly computed for viewCurrency only (never mixing currencies).
  const heroSummary = useMemo(() => {
    const t = totalsFor(items, viewCurrency);
    const liq = liquidityFor(items, viewCurrency, transfers, exchanges);
    const exDelta = exchangeAdjustmentFor(exchanges, viewCurrency).netDelta;
    return { ...t, netMinor: addAmounts(t.netMinor, exDelta), liquidity: liq };
  }, [items, viewCurrency, transfers, exchanges]);

  // Business-mode drawer reconciliation badge status for today in viewCurrency.
  const closingBadge = useMemo(() => {
    if (mode !== 'business') return null;
    const todayClosing = latestClosing(closings, today, viewCurrency);
    if (todayClosing === undefined) {
      return { label: 'غير مُغلق', tone: 'idle' as const };
    }
    if (isStale(todayClosing, items)) {
      return { label: 'يحتاج جرد', tone: 'warn' as const };
    }
    const last = todayClosing.revisions[todayClosing.revisions.length - 1];
    if (last === undefined) return { label: 'غير مُغلق', tone: 'idle' as const };
    if (last.status === 'BALANCED') return { label: 'مطابق', tone: 'ok' as const };
    if (last.status === 'SHORTAGE') return { label: 'عجز', tone: 'bad' as const };
    return { label: 'زيادة', tone: 'warn' as const };
  }, [mode, closings, today, viewCurrency, items]);

  // Sheets & Quick-Add Composer state
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [closureExportTarget, setClosureExportTarget] = useState<{
    readonly dateIso: string;
    readonly currency: string;
  } | null>(null);
  const [movementsTab, setMovementsTab] = useState<MovementsSubTab>('list');
  const [composerOpen, setComposerOpen] = useState(false);
  /**
   * Set by a save, so closing the entry sheet lands on the movements list instead of the totals alone. A ref, not
   * state: the sheet calls onSaved and then onClose in the same tick, and the close handler it already holds would
   * still read the old value.
   */
  const revealSavedRow = useRef(false);
  const [composerKind, setComposerKind] = useState<CashKind>('INCOME');
  const [viewingReceipt, setViewingReceipt] = useState<string | null>(null);
  const [voucherData, setVoucherData] = useState<ReceiptCardData | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<FeedFilter>(NO_FILTER);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Recurring template draft state
  const [addingTemplate, setAddingTemplate] = useState(false);
  const [tplLabel, setTplLabel] = useState('');
  const [tplKind, setTplKind] = useState<CashKind>('EXPENSE');
  const [tplAmount, setTplAmount] = useState('');
  const [tplCategory, setTplCategory] = useState('');
  const [tplDay, setTplDay] = useState('1');
  const [tplFreq, setTplFreq] = useState<RecurringFrequency>('monthly');

  // Internal transfer draft state (Cash <-> Bank, never counted as income/expense)
  const [trFrom, setTrFrom] = useState<TransferChannel>('drawer');
  const [trAmount, setTrAmount] = useState('');
  const [trNote, setTrNote] = useState('');
  const [trNotice, setTrNotice] = useState<{ readonly text: string; readonly tone: 'ok' | 'error' } | null>(
    null,
  );
  const [tplNote, setTplNote] = useState<string | null>(null);
  // A refusal is not a success: the note wears the book's own error presentation when the book said no.
  const [tplNoteTone, setTplNoteTone] = useState<'ok' | 'error'>('ok');
  const showTplNote = (text: string, tone: 'ok' | 'error' = 'ok'): void => {
    setTplNote(text);
    setTplNoteTone(tone);
  };

  const filtered = useMemo(() => filterItems(items, filter, today), [items, filter, today]);
  const feed = useMemo(() => feedOf(filtered.items), [filtered.items]);
  const dayGroups = useMemo(() => groupByDate(feed), [feed]);
  const categories = useMemo(() => categoriesOf(items), [items]);
  const suggestions = useMemo(
    () => categories.filter((category) => !isReservedCategory(category)),
    [categories],
  );

  const bookCurrencies = useMemo(() => currenciesOf(items), [items]);
  const activeCount = activeFilterCount(filter);

  // Real notifications derived from book state
  const notifications = useMemo(() => {
    const list: { id: string; text: string; action?: () => void; actionLabel?: string }[] = [];
    if (mode === 'business' && closingBadge !== null && closingBadge.tone !== 'ok' && heroSummary.count > 0) {
      list.push({
        id: 'closing-pending',
        text:
          closingBadge.tone === 'warn'
            ? `تغيّرت حركات اليوم (${fullCurrencyName(viewCurrency)}) بعد آخر جرد.`
            : `لم يُغلق صندوق اليوم (${fullCurrencyName(viewCurrency)}) بعد.`,
        action: () => setActiveSheet('closing'),
        actionLabel: 'جرد وإغلاق',
      });
    }
    if (templates.length > 0) {
      list.push({
        id: 'recurring-ready',
        text: `لديك ${String(templates.length)} ${templates.length === 1 ? 'قالب متكرر' : 'قوالب متكررة'} جاهزة للتسجيل السريع.`,
        action: () => {
          setMovementsTab('recurring');
          setActiveSheet('movements');
        },
        actionLabel: 'عرض القوالب',
      });
    }
    return list;
  }, [mode, closingBadge, heroSummary.count, viewCurrency, templates.length]);

  const openComposer = (kind: CashKind) => {
    setComposerKind(kind);
    setSavedNotice(null);
    setComposerOpen(true);
  };

  const openSearch = () => {
    setMovementsTab('list');
    setActiveSheet('movements');
    window.setTimeout(() => searchInputRef.current?.focus(), 40);
  };

  const saveTemplate = (): void => {
    const label = tplLabel.trim();
    const category = tplCategory.trim() || label;
    if (label === '') {
      showTplNote('اكتب اسمًا للحركة المتكررة.', 'error');
      return;
    }
    if (isReservedCategory(category)) {
      showTplNote(S.reservedRefused, 'error');
      return;
    }
    const parsed = parseAmount(tplAmount, exponentOf(entryCurrency));
    if (parsed === null || parsed <= 0) {
      showTplNote(S.amountRefused, 'error');
      return;
    }
    const dayNum = Math.min(31, Math.max(1, Number.parseInt(tplDay, 10) || 1));
    const next: RecurringTemplate = {
      id: newId(),
      label,
      kind: tplKind,
      category,
      currency: entryCurrency,
      amountMinor: parsed,
      method: 'cash',
      dayOfMonth: dayNum,
      frequency: tplFreq,
      lastPostedIso: null,
    };
    recurringStore.update((current) => [...current, next]);
    setTplLabel('');
    setTplAmount('');
    setTplCategory('');
    setAddingTemplate(false);
    showTplNote('تم حفظ القالب المتكرر.');
  };

  const postTemplate = (tpl: RecurringTemplate): void => {
    // One post per template per period, guarded where the money is written: a double tap, or a tap whose toast
    // was missed, must not put the same expense in the book twice.
    const outcome = postRecurringTemplate({ template: tpl, today, add });
    if (!outcome.ok) {
      showTplNote(
        outcome.reason === 'already' ? recurringAlreadyPosted(tpl.label) : REASONS[outcome.reason],
        'error',
      );
      return;
    }
    setSelectedViewCurrency(tpl.currency);
    showTplNote('تم تسجيل «' + tpl.label + '» في الصندوق.');
  };

  const removeTemplate = (id: string): void => {
    recurringStore.update((current) => current.filter((item) => item.id !== id));
  };

  const submitInternalTransfer = (): void => {
    const to: TransferChannel = trFrom === 'drawer' ? 'bank' : 'drawer';

    // A pocket cannot pay out money it does not hold: the transfer used to go through and leave the drawer below
    // zero, which then printed as a positive figure. It is refused here, naming what is actually available.
    const requested = parseAmount(trAmount, exponentOf(entryCurrency));
    const pockets = liquidityFor(items, entryCurrency, transfers, exchanges);
    const available = trFrom === 'drawer' ? pockets.drawerMinor : pockets.nonCashMinor;
    if (requested !== null && requested > available) {
      setTrNotice({
        text:
          'المبلغ أكبر من المتاح في ' +
          (trFrom === 'drawer' ? 'الدرج' : 'البنك') +
          ': ' +
          formatDisplayIn(entryCurrency, available) +
          ' ' +
          fullCurrencyName(entryCurrency) +
          '.',
        tone: 'error',
      });
      return;
    }

    const outcome = recordInternalTransfer({
      dateIso: today,
      currency: entryCurrency,
      amountText: trAmount,
      from: trFrom,
      to,
      note: trNote,
    });
    if (!outcome.ok) {
      setTrNotice({ text: S.amountRefused, tone: 'error' });
      return;
    }
    setTrAmount('');
    setTrNote('');
    setSelectedViewCurrency(entryCurrency);
    setTrNotice({
      text:
        trFrom === 'drawer'
          ? 'تم تحويل المبلغ من النقد إلى البنك دون احتسابه كمصروف.'
          : 'تم سحب المبلغ من البنك إلى النقد دون احتسابه كدخل.',
      tone: 'ok',
    });
  };

  const viewCurName = fullCurrencyName(viewCurrency);
  const entryCurName = fullCurrencyName(entryCurrency);

  const problemNote =
    filtered.problems.length === 0
      ? null
      : filtered.problems.some((problem) => problem.code === 'range')
        ? S.filterRangeRefused
        : S.filterAmountRefused;

  return (
    <section className="qy-cash" dir="rtl">
      {/* 1. Minimal Top Bar: Right = Icon + "الصندوق" ONLY | Left = Search + Notifications ONLY */}
      <header className="qy-cash__topbar">
        <div className="qy-cash__brand">
          <span className="qy-cash__brand-icon" aria-hidden="true">
            <Wallet size={24} strokeWidth={2} />
          </span>
          <h1 className="qy-cash__heading">{S.heading}</h1>
        </div>
        <div className="qy-cash__topbar-actions">
          <button
            type="button"
            className="qy-cash__icon-btn"
            aria-label="بحث في الحركات"
            data-testid="cashbook-top-search"
            onClick={openSearch}
          >
            <Search size={21} strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="qy-cash__icon-btn"
            aria-label="التنبيهات"
            data-testid="cashbook-top-notifications"
            onClick={() => setActiveSheet('notifications')}
          >
            <Bell size={21} strokeWidth={2} aria-hidden="true" />
            {notifications.length > 0 ? <span className="qy-cash__bell-dot" aria-hidden="true" /> : null}
          </button>
          <button
            type="button"
            className="qy-cash__icon-btn"
            aria-label="الإعدادات"
            data-testid="cashbook-top-settings"
            onClick={() => navigate('/settings')}
          >
            <Settings size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* 2. Dual Currency Selector Bar: Right = "عرض" (used currencies only) • Left = "إدخال" (all currencies) */}
      <div className="qy-cash__curbar" role="group" aria-label="اختيار العملات">
        <div className="qy-cash__curfield">
          <span className="qy-cash__curlabel">عرض</span>
          <div className="qy-cash__curpill">
            <span className="qy-cash__curpill-lead">
              <span className="qy-cash__curpill-flag" aria-hidden="true">
                {currencyFlag(viewCurrency)}
              </span>
              <span className="qy-cash__curpill-text">{viewCurName}</span>
            </span>
            <ChevronDown size={15} className="qy-cash__curpill-chev" aria-hidden="true" />
            <select
              className="qy-cash__curpill-select"
              aria-label="عرض العملة"
              data-testid="cashbook-view-currency"
              value={viewCurrency}
              onChange={(event) => setSelectedViewCurrency(event.target.value)}
            >
              {viewCurrencyOptions.map((code) => (
                <option key={code} value={code}>
                  {fullCurrencyName(code)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <span className="qy-cash__curbar-dot" aria-hidden="true" />

        <div className="qy-cash__curfield">
          <span className="qy-cash__curlabel">إدخال</span>
          <div className="qy-cash__curpill">
            <span className="qy-cash__curpill-lead">
              <span className="qy-cash__curpill-flag" aria-hidden="true">
                {currencyFlag(entryCurrency)}
              </span>
              <span className="qy-cash__curpill-text">{entryCurName}</span>
            </span>
            <ChevronDown size={15} className="qy-cash__curpill-chev" aria-hidden="true" />
            <select
              className="qy-cash__curpill-select"
              aria-label="عملة الإدخال"
              data-testid="cashbook-entry-currency"
              value={entryCurrency}
              onChange={(event) => setEntryCurrency(event.target.value)}
            >
              {CURRENCIES.map((cur) => (
                <option key={cur.code} value={cur.code}>
                  {cur.nameAr}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {readState === 'unreadable' ? (
        <UnreadableBook what="دفتر الصندوق" testId="cashbook-unreadable" />
      ) : null}

      {ledgerFailed ? (
        <UnreadableBook what="دفتر الديون الذي يقرأه الصندوق" testId="cashbook-ledger-unreadable" />
      ) : null}

      {savedNotice !== null ? (
        <p className="qy-cash__ok" role="status">
          {savedNotice}
        </p>
      ) : null}

      {/* A book with nothing in it says so, and offers the one thing there is to do: start the first movement. */}
      {readState === 'unreadable' || ledgerFailed || heroSummary.count > 0 || feed.length > 0 ? null : (
        <section className="qy-cash__invite" data-testid="cashbook-empty-invite">
          <p className="qy-cash__invite-title">لا حركات في الصندوق بعد.</p>
          <p className="qy-cash__invite-text">ابدأ بأول حركة: دخل وصل، أو مصروف خرج. تُحفظ في هذا الجهاز.</p>
          <button
            type="button"
            className="qy-btn qy-btn--primary"
            data-testid="cashbook-empty-start"
            onClick={() => openComposer('INCOME')}
          >
            تسجيل أول حركة
          </button>
        </section>
      )}

      {/* 3. Hero Balance Card (#6D28D9 -> #1E3A5F) */}
      {readState === 'unreadable' || ledgerFailed ? null : (
        <article className="qy-cash__hero">
          <div className="qy-cash__hero-top">
            <span className="qy-cash__hero-label">
              <Wallet size={17} aria-hidden="true" />
              <span>الصافي</span>
            </span>
            <span className="qy-cash__hero-count" data-testid={`cashbook-count-${viewCurrency}`}>
              {String(heroSummary.count)}
            </span>
          </div>

          <div className="qy-cash__hero-center">
            <p className="qy-cash__hero-net">
              <bdi
                className="qy-cash__amount-text"
                dir="ltr"
                data-testid={`cashbook-balance-${viewCurrency}`}
              >
                {formatDisplayIn(viewCurrency, heroSummary.netMinor)}
              </bdi>
              <BalanceWord amount={heroSummary.netMinor} testId={`cashbook-balance-word-${viewCurrency}`} />
            </p>
            <span className="qy-cash__hero-cur-name">{viewCurName}</span>

            {closingBadge !== null ? (
              <button
                type="button"
                className="qy-cash__hero-status"
                data-testid="cashbook-status-badge"
                onClick={() => setActiveSheet('closing')}
              >
                <span
                  className={`qy-cash__status-dot qy-cash__status-dot--${closingBadge.tone}`}
                  aria-hidden="true"
                />
                <span>{closingBadge.label}</span>
              </button>
            ) : null}
          </div>

          <div className="qy-cash__hero-grid">
            <div className="qy-cash__hero-cell">
              <div className="qy-cash__hero-cell-body">
                <span className="qy-cash__hero-cell-label">الدخل</span>
                <span className="qy-cash__hero-cell-val">
                  <bdi className="qy-cash__amount-text" dir="ltr" data-testid={`cashbook-in-${viewCurrency}`}>
                    {formatDisplayIn(viewCurrency, heroSummary.inMinor)}
                  </bdi>
                </span>
                <span className="qy-cash__hero-cell-cur">{viewCurName}</span>
              </div>
              <span className="qy-cash__hero-cell-ico qy-cash__hero-cell-ico--in" aria-hidden="true">
                <ArrowDownLeft size={18} strokeWidth={2.25} />
              </span>
            </div>

            <div className="qy-cash__hero-cell">
              <div className="qy-cash__hero-cell-body">
                <span className="qy-cash__hero-cell-label">المصروف</span>
                <span className="qy-cash__hero-cell-val">
                  <bdi
                    className="qy-cash__amount-text"
                    dir="ltr"
                    data-testid={`cashbook-out-${viewCurrency}`}
                  >
                    {formatDisplayIn(viewCurrency, heroSummary.outMinor)}
                  </bdi>
                </span>
                <span className="qy-cash__hero-cell-cur">{viewCurName}</span>
              </div>
              <span className="qy-cash__hero-cell-ico qy-cash__hero-cell-ico--out" aria-hidden="true">
                <ArrowUpRight size={18} strokeWidth={2.25} />
              </span>
            </div>

            <div className="qy-cash__hero-cell">
              <div className="qy-cash__hero-cell-body">
                <span className="qy-cash__hero-cell-label">نقداً</span>
                <span className="qy-cash__hero-cell-val">
                  <bdi className="qy-cash__amount-text" dir="ltr">
                    {formatDisplayIn(viewCurrency, heroSummary.liquidity.drawerMinor)}
                  </bdi>
                  <BalanceWord amount={heroSummary.liquidity.drawerMinor} testId="cashbook-drawer-word" />
                </span>
                <span className="qy-cash__hero-cell-cur">{viewCurName}</span>
              </div>
              <span className="qy-cash__hero-cell-ico qy-cash__hero-cell-ico--muted" aria-hidden="true">
                <Banknote size={18} strokeWidth={1.9} />
              </span>
            </div>

            <div className="qy-cash__hero-cell">
              <div className="qy-cash__hero-cell-body">
                <span className="qy-cash__hero-cell-label">بنك</span>
                <span className="qy-cash__hero-cell-val">
                  <bdi className="qy-cash__amount-text" dir="ltr">
                    {formatDisplayIn(viewCurrency, heroSummary.liquidity.nonCashMinor)}
                  </bdi>
                  <BalanceWord amount={heroSummary.liquidity.nonCashMinor} testId="cashbook-bank-word" />
                </span>
                <span className="qy-cash__hero-cell-cur">{viewCurName}</span>
              </div>
              <span className="qy-cash__hero-cell-ico qy-cash__hero-cell-ico--muted" aria-hidden="true">
                <Landmark size={18} strokeWidth={1.9} />
              </span>
            </div>
          </div>

          {/* Debt cash moves the drawer without being income or expense: it says so here, so a collection is never read
              as a day's takings. */}
          {heroSummary.collectedMinor > 0 || heroSummary.settledMinor > 0 ? (
            <p className="qy-cash__hero-debtcash" data-testid={`cashbook-debt-cash-${viewCurrency}`}>
              {heroSummary.collectedMinor > 0
                ? `تحصيل ديون ${formatDisplayIn(viewCurrency, heroSummary.collectedMinor)}`
                : null}
              {heroSummary.collectedMinor > 0 && heroSummary.settledMinor > 0 ? ' · ' : null}
              {heroSummary.settledMinor > 0
                ? `سداد ديون ${formatDisplayIn(viewCurrency, heroSummary.settledMinor)}`
                : null}
              <span className="qy-cash__hero-debtcash-note"> ما تُحتسب دخل ولا مصروف</span>
            </p>
          ) : null}
        </article>
      )}

      {/* 4. Quick Actions: Right = "+ دخل" (#6D28D9) | Left = "− مصروف" (#1E3A5F) */}
      <div className="qy-cash__quick-actions">
        <button
          type="button"
          className="qy-cash__action-btn qy-cash__action-btn--income"
          data-testid="cashbook-open-income"
          onClick={() => openComposer('INCOME')}
        >
          <span>+ دخل</span>
        </button>
        <button
          type="button"
          className="qy-cash__action-btn qy-cash__action-btn--expense"
          data-testid="cashbook-open-expense"
          onClick={() => openComposer('EXPENSE')}
        >
          <span>− مصروف</span>
        </button>
      </div>

      {/* 5. "أدوات الصندوق" — Business (2x2 = 4 cards) | Personal (3 cards, NO "جرد وإغلاق") */}
      <section className="qy-cash__tools-section" aria-label="أدوات الصندوق">
        <h2 className="qy-cash__tools-heading">أدوات الصندوق</h2>
        <div className="qy-cash__tools-grid">
          <button
            type="button"
            className={
              mode === 'personal' ? 'qy-cash__tool-card qy-cash__tool-card--wide' : 'qy-cash__tool-card'
            }
            data-testid="cashbook-tool-movements"
            onClick={() => {
              setMovementsTab('list');
              setActiveSheet('movements');
            }}
          >
            <span className="qy-cash__tool-ico qy-cash__tool-ico--purple" aria-hidden="true">
              <NotebookText size={22} strokeWidth={2} />
            </span>
            <span className="qy-cash__tool-title">الحركات المالية</span>
          </button>

          <button
            type="button"
            className="qy-cash__tool-card"
            data-testid="cashbook-tool-export"
            onClick={() => setActiveSheet('export')}
          >
            <span className="qy-cash__tool-ico qy-cash__tool-ico--navy" aria-hidden="true">
              <FileOutput size={22} strokeWidth={2} />
            </span>
            <span className="qy-cash__tool-title">تصدير ومشاركة</span>
          </button>

          {mode === 'business' ? (
            <button
              type="button"
              className="qy-cash__tool-card"
              data-testid="cashbook-tool-closing"
              onClick={() => setActiveSheet('closing')}
            >
              <span className="qy-cash__tool-ico qy-cash__tool-ico--purple" aria-hidden="true">
                <Lock size={22} strokeWidth={2} />
              </span>
              <span className="qy-cash__tool-title">جرد وإغلاق</span>
            </button>
          ) : null}

          <button
            type="button"
            className="qy-cash__tool-card"
            data-testid="cashbook-tool-exchange"
            onClick={() => setActiveSheet('exchange')}
          >
            <span className="qy-cash__tool-ico qy-cash__tool-ico--purple" aria-hidden="true">
              <ArrowLeftRight size={22} strokeWidth={2} />
            </span>
            <span className="qy-cash__tool-title">مصارفة عملات</span>
          </button>

          <button
            type="button"
            className="qy-cash__tool-card"
            data-testid="cashbook-tool-csv-import"
            onClick={() => setActiveSheet('csvImport')}
          >
            <span className="qy-cash__tool-ico qy-cash__tool-ico--navy" aria-hidden="true">
              <FileSpreadsheet size={22} strokeWidth={2} />
            </span>
            <span className="qy-cash__tool-title">استيراد CSV</span>
          </button>

          <button
            type="button"
            className="qy-cash__tool-card"
            data-testid="cashbook-tool-backup"
            onClick={() => navigate('/settings/backup')}
          >
            <span className="qy-cash__tool-ico qy-cash__tool-ico--navy" aria-hidden="true">
              <CloudUpload size={22} strokeWidth={2} />
            </span>
            <span className="qy-cash__tool-title">نسخ احتياطي</span>
          </button>
        </div>

        <button
          type="button"
          className="qy-exec__quick-cta"
          data-testid="cashbook-executive-pdf"
          onClick={() => {
            setClosureExportTarget(null);
            setActiveSheet('executiveExport');
          }}
        >
          <span className="qy-exec__quick-cta-ico" aria-hidden="true">
            <BarChart3 size={18} strokeWidth={2.2} />
          </span>
          <span className="qy-exec__quick-cta-text">
            <strong>تصدير تحليل الصندوق (PDF)</strong>
            <span>تقرير تحليلي ذكي بالرسوم والمقارنات — بدون إنترنت</span>
          </span>
        </button>

        {mode === 'business' ? (
          <button
            type="button"
            className="qy-exec__quick-cta"
            data-testid="cashbook-closure-pdf"
            onClick={() => {
              setClosureExportTarget(null);
              setActiveSheet('closureExport');
            }}
          >
            <span className="qy-exec__quick-cta-ico" aria-hidden="true">
              <Lock size={18} strokeWidth={2.2} />
            </span>
            <span className="qy-exec__quick-cta-text">
              <strong>تقرير الجرد والإغلاق التحليلي (PDF)</strong>
              <span>مطابقة الدرج، توزيع السيولة، ومقارنة الإغلاقات السابقة</span>
            </span>
          </button>
        ) : null}
      </section>

      {/* Undo Snackbar */}
      {undoableId === null ? null : (
        <div className="qy-cash__undo" role="status" data-testid="cashbook-undo-offer">
          <span>{S.cancelledJustNow}</span>
          <div className="qy-cash__undo-actions">
            <button type="button" data-testid="cashbook-undo" onClick={undoCancel}>
              {S.undoAction}
            </button>
            <button type="button" data-testid="cashbook-undo-dismiss" onClick={dismissUndo}>
              {S.undoDismiss}
            </button>
          </div>
        </div>
      )}

      {/* MODAL A: Shared Quick-Add Entry Sheet (Single Source of Truth with Budget screen) */}
      <CashEntryModal
        open={composerOpen}
        initialKind={composerKind}
        currency={entryCurrency}
        mode={mode}
        today={today}
        readState={readState}
        suggestions={suggestions}
        add={add}
        onClose={() => {
          setComposerOpen(false);
          // A saved movement must be visible to the merchant on the screen he lands on. The feed puts the newest
          // row at the top, so the movements list is where he sees what he just entered, without opening
          // «الحركات المالية» himself. The tool stays, and so does his screen.
          if (revealSavedRow.current) {
            revealSavedRow.current = false;
            setMovementsTab('list');
            setActiveSheet('movements');
          }
        }}
        onSaved={(savedKind, savedCurrency) => {
          setSelectedViewCurrency(savedCurrency);
          setSavedNotice(savedKind === 'INCOME' ? 'تم تسجيل الدخل بنجاح.' : 'تم تسجيل المصروف بنجاح.');
          revealSavedRow.current = true;
        }}
        onPreviewReceipt={(url) => setViewingReceipt(url)}
      />

      {/* MODAL B: "الحركات المالية" Sheet (Search, Filters, Full Ledger Feed, Recurring Templates) */}
      {activeSheet === 'movements' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="الحركات المالية"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="qy-cash__sheet-panel qy-cash__sheet-panel--tall"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">الحركات المالية</h2>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="qy-cash__sheet-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                className="qy-cash__sheet-tab"
                aria-selected={movementsTab === 'list'}
                onClick={() => setMovementsTab('list')}
              >
                السجل
              </button>
              <button
                type="button"
                role="tab"
                className="qy-cash__sheet-tab"
                aria-selected={movementsTab === 'recurring'}
                onClick={() => setMovementsTab('recurring')}
              >
                المتكررة ({String(templates.length)})
              </button>
              <button
                type="button"
                role="tab"
                className="qy-cash__sheet-tab"
                aria-selected={movementsTab === 'transfer'}
                onClick={() => setMovementsTab('transfer')}
              >
                تحويل داخلي
              </button>
            </div>

            {movementsTab === 'list' ? (
              <div className="qy-stack">
                <div className="qy-inline" style={{ width: '100%' }}>
                  <div className="qy-cash__search-box">
                    <Search size={16} className="qy-cash__search-icon" aria-hidden="true" />
                    <input
                      ref={searchInputRef}
                      className="qy-cash__search-input"
                      data-testid="cashbook-filter-text"
                      type="search"
                      placeholder="بحث..."
                      value={filter.text}
                      onChange={(event) => setFilter({ ...filter, text: event.target.value })}
                    />
                  </div>
                  {activeCount > 0 ? (
                    <button
                      type="button"
                      className="qy-btn qy-btn--tonal qy-btn--sm"
                      onClick={() => setFilter(NO_FILTER)}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>مسح</span>
                    </button>
                  ) : null}
                </div>

                <div className="qy-cash__quickbar">
                  <div className="qy-cash__seg" role="group" aria-label="الفترة">
                    {QUICK_PERIODS.map((p) => (
                      <button
                        key={p.value}
                        type="button"
                        aria-pressed={filter.period === p.value}
                        onClick={() => setFilter({ ...filter, period: p.value })}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <div className="qy-cash__seg" role="group" aria-label="النوع">
                    {QUICK_KINDS.map((k) => (
                      <button
                        key={k.value}
                        type="button"
                        aria-pressed={filter.kind === k.value}
                        onClick={() => setFilter({ ...filter, kind: k.value })}
                      >
                        {k.label}
                      </button>
                    ))}
                  </div>
                </div>

                <FiltersBar
                  filter={filter}
                  onChange={setFilter}
                  categories={categories}
                  currencies={bookCurrencies}
                  activeCount={activeCount}
                />

                {problemNote !== null ? (
                  <p className="qy-cash__error" role="alert" data-testid="cashbook-filter-error">
                    {problemNote}
                  </p>
                ) : feed.length === 0 ? (
                  <div className="qy-cash__empty" data-testid="cashbook-no-rows">
                    <p className="qy-muted">{items.length === 0 ? S.empty : S.noMatches}</p>
                  </div>
                ) : (
                  <div className="qy-stack">
                    {dayGroups.map((group) => (
                      <div key={group.dateIso} className="qy-cash__day-group">
                        <div className="qy-cash__day-header">
                          <span>{dayHeading(group.dateIso, today, yesterday)}</span>
                          <span>{group.dateIso}</span>
                        </div>
                        <div className="qy-cash__rows">
                          {group.lines.map((line) => {
                            const receipt = receipts[line.item.id];
                            const methodText =
                              line.item.transactionType !== null && line.item.transactionType in METHOD_LABELS
                                ? METHOD_LABELS[line.item.transactionType as CashMethod]
                                : null;
                            return (
                              <article
                                className="qy-cash__row"
                                key={line.item.id}
                                data-testid={`cashbook-row-${line.item.id}`}
                                data-cancelled={line.item.cancelled}
                                data-source={line.item.source}
                              >
                                <div className="qy-cash__row-main">
                                  <span
                                    className="qy-cash__row-icon"
                                    data-kind={line.item.kind}
                                    aria-hidden="true"
                                  >
                                    {line.item.kind === 'INCOME' ? (
                                      <ArrowDownLeft size={17} />
                                    ) : (
                                      <ArrowUpRight size={17} />
                                    )}
                                  </span>
                                  <div className="qy-cash__row-text">
                                    <span className="qy-cash__row-title">{line.item.category}</span>
                                    <div className="qy-cash__row-meta">
                                      {line.item.partyName !== null ? (
                                        <span>{line.item.partyName}</span>
                                      ) : null}
                                      {methodText !== null ? <span>{methodText}</span> : null}
                                      {line.item.note !== null ? <span>{line.item.note}</span> : null}
                                      {line.item.cancelled ? (
                                        <span className="qy-cash__tag--cancelled">{S.cancelledRow}</span>
                                      ) : null}
                                    </div>
                                  </div>
                                </div>

                                <div className="qy-cash__row-end">
                                  {receipt !== undefined ? (
                                    <img
                                      src={receipt}
                                      alt="صورة الإيصال"
                                      className="qy-receipt-thumb"
                                      onClick={() => setViewingReceipt(receipt)}
                                    />
                                  ) : null}
                                  <span className="qy-cash__row-amount" data-kind={line.item.kind}>
                                    <bdi
                                      className="qy-cash__amount-text"
                                      dir="ltr"
                                      data-testid={`cashbook-amount-${line.item.id}`}
                                    >
                                      {line.signedText}
                                    </bdi>
                                    <span className="qy-cash__currency">
                                      {fullCurrencyName(line.item.currency)}
                                    </span>
                                  </span>
                                  {line.item.cancelled ? null : (
                                    <button
                                      type="button"
                                      className="qy-btn qy-btn--ghost qy-btn--sm"
                                      aria-label="إصدار سند PDF"
                                      data-testid={`cashbook-voucher-${line.item.id}`}
                                      onClick={() =>
                                        setVoucherData({
                                          receiptType: line.item.kind === 'INCOME' ? 'receipt' : 'voucher',
                                          businessName: business.name,
                                          partyName: line.item.partyName ?? line.item.category,
                                          reference:
                                            line.item.reference ??
                                            `CSH-${line.item.id.slice(0, 6).toUpperCase()}`,
                                          dateIso: line.item.dateIso,
                                          paidMinor: line.item.amountMinor,
                                          currency: line.item.currency,
                                          methodLabel: methodText,
                                          note: line.item.note ?? line.item.category,
                                        })
                                      }
                                    >
                                      <FileText size={14} aria-hidden="true" />
                                      <span>سند</span>
                                    </button>
                                  )}
                                  {line.item.cancelled ? null : line.item.source === 'MANUAL' ? (
                                    <button
                                      type="button"
                                      className="qy-btn qy-btn--ghost qy-btn--sm"
                                      data-testid={`cashbook-cancel-${line.item.id}`}
                                      onClick={() => cancel(line.item.id)}
                                    >
                                      {S.cancelRow}
                                    </button>
                                  ) : null}
                                </div>

                                {line.item.source === 'MANUAL' ? null : (
                                  <span className="qy-cash__row-source">
                                    <span
                                      className="qy-cash__tag--source"
                                      data-testid={`cashbook-source-${line.item.id}`}
                                    >
                                      {S.fromLedger}
                                      {line.item.reference === null ? '' : ' · ' + line.item.reference}
                                    </span>
                                  </span>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : movementsTab === 'recurring' ? (
              <div className="qy-stack" data-testid="cashbook-recurring">
                <div className="qy-row">
                  <strong className="qy-cash__section-title">قوالب سريعة</strong>
                  <button
                    type="button"
                    className="qy-btn qy-btn--primary qy-btn--sm"
                    data-testid="recurring-add-toggle"
                    onClick={() => setAddingTemplate(!addingTemplate)}
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>{addingTemplate ? 'إغلاق' : 'قالب جديد'}</span>
                  </button>
                </div>

                {tplNote !== null ? (
                  <p
                    className={tplNoteTone === 'error' ? 'qy-cash__error' : 'qy-cash__ok'}
                    role={tplNoteTone === 'error' ? 'alert' : 'status'}
                    data-testid="recurring-note"
                  >
                    {tplNote}
                  </p>
                ) : null}

                {addingTemplate ? (
                  <div className="qy-stack">
                    <div className="qy-cash__kind">
                      <button
                        type="button"
                        data-kind="INCOME"
                        aria-pressed={tplKind === 'INCOME'}
                        onClick={() => setTplKind('INCOME')}
                      >
                        دخل
                      </button>
                      <button
                        type="button"
                        data-kind="EXPENSE"
                        aria-pressed={tplKind === 'EXPENSE'}
                        onClick={() => setTplKind('EXPENSE')}
                      >
                        مصروف
                      </button>
                    </div>
                    <div className="qy-cash__grid">
                      <label className="qy-cash__field">
                        الاسم
                        <input
                          value={tplLabel}
                          placeholder="مثال: إيجار"
                          data-testid="recurring-label"
                          onChange={(event) => setTplLabel(event.target.value)}
                        />
                      </label>
                      <label className="qy-cash__field">
                        المبلغ ({entryCurName})
                        <AmountInput
                          value={tplAmount}
                          placeholder="0.00"
                          data-testid="recurring-amount"
                          onValueChange={setTplAmount}
                        />
                      </label>
                      <label className="qy-cash__field">
                        التصنيف
                        <input
                          value={tplCategory}
                          placeholder="التصنيف"
                          onChange={(event) => setTplCategory(event.target.value)}
                        />
                      </label>
                      <label className="qy-cash__field">
                        التكرار
                        <select
                          value={tplFreq}
                          onChange={(event) => setTplFreq(event.target.value as RecurringFrequency)}
                        >
                          <option value="monthly">شهرياً</option>
                          <option value="weekly">أسبوعياً</option>
                        </select>
                      </label>
                      {tplFreq === 'monthly' ? (
                        <label className="qy-cash__field">
                          يوم الشهر
                          <input
                            type="number"
                            min={1}
                            max={31}
                            value={tplDay}
                            onChange={(event) => setTplDay(event.target.value)}
                          />
                        </label>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="qy-cash__action-btn qy-cash__action-btn--income"
                      data-testid="recurring-save"
                      onClick={saveTemplate}
                    >
                      حفظ القالب
                    </button>
                  </div>
                ) : null}

                {templates.length === 0 ? (
                  <div className="qy-cash__empty">
                    <p className="qy-muted">لا توجد قوالب متكررة بعد.</p>
                  </div>
                ) : (
                  <div className="qy-cash__tpl-list">
                    {templates.map((tpl) => (
                      <div key={tpl.id} className="qy-cash__tpl-item">
                        <div className="qy-stack" style={{ gap: '2px', minWidth: 0 }}>
                          <strong>{tpl.label}</strong>
                          <span className="qy-cash__sub">
                            {tpl.kind === 'INCOME' ? 'دخل' : 'مصروف'} ·{' '}
                            <bdi className="qy-cash__amount-text" dir="ltr">
                              {formatDisplayIn(tpl.currency, tpl.amountMinor)}
                            </bdi>{' '}
                            {fullCurrencyName(tpl.currency)}
                          </span>
                        </div>
                        <div className="qy-inline">
                          <button
                            type="button"
                            className="qy-btn qy-btn--primary qy-btn--sm"
                            data-testid={'recurring-post-' + tpl.id}
                            onClick={() => postTemplate(tpl)}
                          >
                            تسجيل
                          </button>
                          <button
                            type="button"
                            className="qy-cash__close-btn"
                            aria-label={'حذف ' + tpl.label}
                            onClick={() => removeTemplate(tpl.id)}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="qy-stack" data-testid="cashbook-internal-transfer">
                <p className="qy-cash__sub">
                  نقل السيولة بين النقد والبنك/المحفظة دون احتسابه كدخل أو مصروف في التقارير.
                </p>

                <div className="qy-cash__kind">
                  <button
                    type="button"
                    data-kind="INCOME"
                    aria-pressed={trFrom === 'drawer'}
                    onClick={() => setTrFrom('drawer')}
                  >
                    <ArrowLeftRight size={14} aria-hidden="true" />
                    <span>نقداً ← بنك</span>
                  </button>
                  <button
                    type="button"
                    data-kind="EXPENSE"
                    aria-pressed={trFrom === 'bank'}
                    onClick={() => setTrFrom('bank')}
                  >
                    <ArrowLeftRight size={14} aria-hidden="true" />
                    <span>بنك ← نقداً</span>
                  </button>
                </div>

                <div className="qy-cash__grid">
                  <label className="qy-cash__field">
                    المبلغ ({entryCurName})
                    <AmountInput
                      value={trAmount}
                      placeholder="0.00"
                      data-testid="transfer-amount"
                      onValueChange={(next) => {
                        setTrAmount(next);
                        setTrNotice(null);
                      }}
                    />
                  </label>
                  <label className="qy-cash__field">
                    ملاحظة (اختياري)
                    <input
                      value={trNote}
                      placeholder="مثال: إيداع بنكي"
                      onChange={(event) => setTrNote(event.target.value)}
                    />
                  </label>
                </div>

                {trNotice !== null ? (
                  <p className={trNotice.tone === 'error' ? 'qy-cash__error' : 'qy-cash__ok'} role="status">
                    {trNotice.text}
                  </p>
                ) : null}

                <button
                  type="button"
                  className="qy-cash__action-btn qy-cash__action-btn--income"
                  data-testid="transfer-submit"
                  onClick={submitInternalTransfer}
                >
                  تنفيذ التحويل الداخلي
                </button>

                {transfers.filter((t) => !t.cancelled).length > 0 ? (
                  <div className="qy-cash__tpl-list">
                    {transfers
                      .filter((t) => !t.cancelled)
                      .slice(0, 8)
                      .map((tr) => (
                        <div key={tr.id} className="qy-cash__tpl-item">
                          <div className="qy-stack" style={{ gap: '2px', minWidth: 0 }}>
                            <strong>{tr.from === 'drawer' ? 'نقداً ← بنك' : 'بنك ← نقداً'}</strong>
                            <span className="qy-cash__sub">
                              {tr.dateIso} ·{' '}
                              <bdi className="qy-cash__amount-text" dir="ltr">
                                {formatDisplayIn(tr.currency, tr.amountMinor)}
                              </bdi>{' '}
                              {fullCurrencyName(tr.currency)}
                              {tr.note !== null ? ' · ' + tr.note : ''}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="qy-cash__close-btn"
                            aria-label="إلغاء التحويل"
                            onClick={() => cancelInternalTransfer(tr.id)}
                          >
                            <RotateCcw size={15} aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* MODAL C: Unified Export System Bottom Sheet (A4 Preview + PDF / Excel CSV + Executive & Closure Analytics + WhatsApp) */}
      <UnifiedExportSheet
        open={
          activeSheet === 'export' ||
          activeSheet === 'executiveExport' ||
          (activeSheet === 'closureExport' && mode === 'business')
        }
        onClose={() => {
          setActiveSheet(null);
          setClosureExportTarget(null);
        }}
        initialKind={
          activeSheet === 'closureExport' && mode === 'business'
            ? 'closure_intelligence'
            : activeSheet === 'executiveExport'
              ? 'executive'
              : 'cashbook'
        }
        initialExecutiveScope="cashbook"
        initialCurrency={closureExportTarget?.currency ?? viewCurrency}
        initialClosingDateIso={closureExportTarget?.dateIso ?? ''}
      />

      {/* MODAL D: "جرد وإغلاق" Sheet (Business mode only) */}
      {activeSheet === 'closing' && mode === 'business' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="جرد وإغلاق"
          onClick={() => setActiveSheet(null)}
        >
          <div className="qy-cash__sheet-panel" onClick={(event) => event.stopPropagation()}>
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">جرد وإغلاق</h2>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {bookCurrencies.length === 0 ? (
              <div className="qy-cash__empty" data-testid="cashbook-closing-no-currency">
                <p className="qy-muted">{S.closingNoCurrency}</p>
              </div>
            ) : (
              <ClosingPanel
                today={today}
                defaultCurrency={viewCurrency}
                currencies={bookCurrencies}
                items={items}
                transfers={transfers}
                exchanges={exchanges}
                closings={closings}
                closeDay={closeDay}
                reviseDay={reviseDay}
                onExportClosurePdf={(dayIso, cur) => {
                  setClosureExportTarget({ dateIso: dayIso, currency: cur });
                  setActiveSheet('closureExport');
                }}
              />
            )}
          </div>
        </div>
      ) : null}

      {/* MODAL E: Notifications Sheet */}
      {activeSheet === 'notifications' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="التنبيهات"
          onClick={() => setActiveSheet(null)}
        >
          <div className="qy-cash__sheet-panel" onClick={(event) => event.stopPropagation()}>
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">التنبيهات</h2>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {notifications.length === 0 ? (
              <div className="qy-cash__empty">
                <p className="qy-muted">لا توجد تنبيهات جديدة.</p>
              </div>
            ) : (
              <div className="qy-cash__notif-list">
                {notifications.map((n) => (
                  <div key={n.id} className="qy-cash__notif-item">
                    <span>{n.text}</span>
                    {n.action !== undefined && n.actionLabel !== undefined ? (
                      <button type="button" className="qy-btn qy-btn--primary qy-btn--sm" onClick={n.action}>
                        {n.actionLabel}
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Receipt Lightbox */}
      {viewingReceipt !== null ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="معاينة الإيصال"
          onClick={() => setViewingReceipt(null)}
        >
          <div className="qy-cash__sheet-panel" onClick={(event) => event.stopPropagation()}>
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">صورة الفاتورة</h2>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setViewingReceipt(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <img src={viewingReceipt} alt="صورة الإيصال" className="qy-receipt-preview" />
          </div>
        </div>
      ) : null}
      {/* Currency Exchange Modal */}
      <ExchangeModal
        open={activeSheet === 'exchange'}
        today={today}
        defaultFromCurrency={viewCurrency}
        onClose={() => setActiveSheet(null)}
        onDone={(toCur) => setSelectedViewCurrency(toCur)}
      />

      {/* Smart CSV / Excel Importer Modal */}
      <CsvImportModal
        open={activeSheet === 'csvImport'}
        today={today}
        defaultCurrency={entryCurrency}
        add={add}
        onClose={() => setActiveSheet(null)}
        onImported={(count) => setSavedNotice(`تم استيراد ${String(count)} حركة بنجاح إلى الصندوق.`)}
      />

      {/* Instant Voucher PDF / PNG Modal */}
      <ReceiptShareModal
        open={voucherData !== null}
        data={voucherData}
        onClose={() => setVoucherData(null)}
      />
    </section>
  );
}
