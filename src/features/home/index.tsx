/**
 * Main Dashboard ("لوحة التحكم") — Minimalist Light-Mode RTL screen.
 *
 * Single Source of Truth:
 *  - "+ دخل" and "− مصروف" open the exact same `CashEntryModal` component and write through
 *    `useCashbook().add(...)` into `qy.cashbook.entries` (linking automatically to active budget lines).
 *  - Every number is computed from real stored books in one currency at a time (never summing currencies).
 *  - Privacy toggle masks all amounts across the screen to "•••••".
 */

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Bell,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Eye,
  EyeOff,
  FileBarChart2,
  FileText,
  MessageCircle,
  Minus,
  PieChart,
  Plus,
  Search,
  Settings,
  Store,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { useRouter } from '../../app/router';
import { takeBookOpenedLine } from '../onboarding/public';
import { AmountInput } from '../../components/AmountInput';
import { UnifiedExportSheet } from '../../components/report/UnifiedExportSheet';
import { formatArabicCount, type UnifiedReportKind } from '../../components/report/unifiedReportData';
import { VoiceEntryButton } from '../../components/VoiceEntryButton';
import { CURRENCIES, currencyOf, exponentOf, isKnown } from '../../domain/currencies';
import {
  addAmounts,
  amountTextPlain,
  minor,
  parseAmount,
  type Minor,
  formatDisplayIn,
} from '../../domain/money';
import type { CashKind, Mode, Side } from '../../domain/types';
import { quickSwitchMode } from '../../lib/books';
import { isFuture, isIsoDate, todayIso } from '../../lib/dates';
import { completeCustomReminder, customRemindersStore, reminderConfigStore } from '../../lib/reminders';
import type { ParsedVoiceEntry } from '../../lib/voiceEntry';
import { privacyStore } from '../../lib/privacy';
import { whatsappLink, whatsappPhoneLink } from '../../lib/share';
import { backupStateStore } from '../backup/state';
import { BalanceWord } from '../../components/BalanceWord';
import { UnreadableBook } from '../../components/UnreadableBook';
import { budgetsStore } from '../budgets/store';
import { debtsReadState } from '../debts/public';
import { budgetAlertsStore } from '../budgets/helpers';
import { CashEntryModal } from '../cashbook/CashEntryModal';
import { readTypedSentence } from '../../lib/voiceUnderstand';
import { currencyExchangesStore, exchangeAdjustmentFor } from '../cashbook/exchange';
import { markRecurringPosted, recurringStore, type RecurringTemplate } from '../cashbook/extras';
import { currencyFlag, fullCurrencyName } from '../cashbook/flags';
import { categoriesOf, totalsFor } from '../cashbook/selectors';
import type { CashMethod } from '../cashbook/store';
import { useCashbook } from '../cashbook/useCashbook';
import { installmentsStore, markInstallmentPaid, upcomingInstallments } from '../debts/installments';
import { parsePositiveAmount, validateParty } from '../debts/rules';
import { openDebts, partyBalances } from '../debts/selectors';
import { allocationsStore, entriesStore, partiesStore } from '../debts/store';
import { REFUSALS as DEBT_REFUSALS } from '../debts/strings';
import { useStored } from '../debts/useStored';
import {
  buildReminderMessage,
  creditLimitPolicyStore,
  creditLimitsStore,
  projectCreditLimit,
} from '../debts/whatsapp';
import { addEntry, addParty } from '../debts/write';
import { businessStore, prefsStore, ratesStore } from '../settings/store';
import {
  activeDashboardCurrencies,
  agingBucketsForCurrency,
  budgetSummaryForCurrency,
  setPendingDebtsFilter,
  type DashboardAgingBand,
} from './dashboardHelpers';
import { SmartSearchModal } from './SmartSearchModal';
import { computeSmartNotifications } from './insightsEngines';
import './home.css';

type ActiveModal = null | 'search' | 'notifications' | 'aging' | 'exportHub' | 'export' | 'debt';

const MASK = '•••••';

export default function HomeScreen() {
  const { navigate } = useRouter();
  // The first run's one line: read once when the screen mounts, then gone. It never comes back on a reload.
  const [openedLine, setOpenedLine] = useState<string | null>(() => takeBookOpenedLine());
  const prefs = useStored(prefsStore);
  const business = useStored(businessStore);
  const mode = prefs.mode;
  const hidden = useStored(privacyStore);
  const today = todayIso();

  // The line says the book opened and then fades; it is not a banner and it does not stay.
  useEffect(() => {
    if (openedLine === null) return;
    const timer = setTimeout(() => setOpenedLine(null), 6000);
    return () => clearTimeout(timer);
  }, [openedLine]);

  // Single Source of Truth stores
  const cashbook = useCashbook();
  const parties = useStored(partiesStore);
  const entries = useStored(entriesStore);
  const allocations = useStored(allocationsStore);
  const budgets = useStored(budgetsStore);

  /**
   * The dashboard reads three books: the cashbook, the debts ledger and the budgets. If any of them could not be
   * read, no figure on this screen is a fact, so the screen says so instead of drawing zeros.
   */
  const bookUnreadable =
    cashbook.readState === 'unreadable' ||
    debtsReadState() === 'unreadable' ||
    budgetsStore.readState() === 'unreadable';
  const templates = useStored(recurringStore);
  const alertSettings = useStored(budgetAlertsStore);
  const exchanges = useStored(currencyExchangesStore);
  const installments = useStored(installmentsStore);
  const rates = useStored(ratesStore);
  const limits = useStored(creditLimitsStore);
  const limitPolicy = useStored(creditLimitPolicyStore);
  const customReminders = useStored(customRemindersStore);
  const reminderConfig = useStored(reminderConfigStore);
  const backupState = useStored(backupStateStore);

  const fallbackCurrency = business.defaultCurrency !== '' ? business.defaultCurrency : 'YER';

  // Dynamic currency filter: ONLY currencies with actual transactions or exchanges.
  const currencyOptions = useMemo(() => {
    const base = [
      ...activeDashboardCurrencies({
        cashItems: cashbook.items,
        ledgerEntries: entries,
        budgets,
        fallbackCurrency,
      }),
    ];
    for (const ex of exchanges) {
      if (ex.cancelled) continue;
      if (!base.includes(ex.fromCurrency)) base.push(ex.fromCurrency);
      if (!base.includes(ex.toCurrency)) base.push(ex.toCurrency);
    }
    return base;
  }, [cashbook.items, entries, budgets, exchanges, fallbackCurrency]);

  const [pickedCurrency, setPickedCurrency] = useState<string>(fallbackCurrency);
  const viewCurrency = useMemo(() => {
    if (currencyOptions.includes(pickedCurrency)) return pickedCurrency;
    if (currencyOptions.includes(fallbackCurrency)) return fallbackCurrency;
    return currencyOptions[0] ?? 'YER';
  }, [currencyOptions, pickedCurrency, fallbackCurrency]);
  const curName = fullCurrencyName(viewCurrency);
  const curShort = currencyOf(viewCurrency)?.short ?? viewCurrency;

  const fmt = (amount: Minor): string => (hidden ? MASK : formatDisplayIn(viewCurrency, amount));

  // Real figures strictly for `viewCurrency` (including currency exchange liquidity adjustments)
  const cashTotals = useMemo(() => {
    const t = totalsFor(cashbook.items, viewCurrency);
    const exDelta = exchangeAdjustmentFor(exchanges, viewCurrency).netDelta;
    return { ...t, netMinor: addAmounts(t.netMinor, exDelta) };
  }, [cashbook.items, exchanges, viewCurrency]);
  const open = useMemo(() => openDebts(entries, allocations, today), [entries, allocations, today]);

  const receivableTotal = useMemo(() => {
    let sum = minor(0);
    for (const row of open) {
      if (row.entry.side === 'RECEIVABLE' && row.entry.currency === viewCurrency) {
        sum = addAmounts(sum, row.remaining);
      }
    }
    return sum;
  }, [open, viewCurrency]);

  const payableTotal = useMemo(() => {
    let sum = minor(0);
    for (const row of open) {
      if (row.entry.side === 'PAYABLE' && row.entry.currency === viewCurrency) {
        sum = addAmounts(sum, row.remaining);
      }
    }
    return sum;
  }, [open, viewCurrency]);

  const budgetSummary = useMemo(
    () => budgetSummaryForCurrency(budgets, cashbook.items, viewCurrency, today, alertSettings.nearPercent),
    [budgets, cashbook.items, viewCurrency, today, alertSettings.nearPercent],
  );

  const [agingSide, setAgingSide] = useState<'RECEIVABLE' | 'PAYABLE'>('RECEIVABLE');
  const agingBuckets = useMemo(
    () => agingBucketsForCurrency(open, parties, viewCurrency, today, agingSide),
    [open, parties, viewCurrency, today, agingSide],
  );
  const homeAgingReceivableBuckets = useMemo(
    () => agingBucketsForCurrency(open, parties, viewCurrency, today, 'RECEIVABLE'),
    [open, parties, viewCurrency, today],
  );

  // Active budget line categories for the unified CashEntryModal so expenses auto-link to budget lines
  const activeBudgetCategories = useMemo(
    () => (budgetSummary.budget ? budgetSummary.budget.lines.map((l) => l.category) : []),
    [budgetSummary.budget],
  );

  const existingCategories = useMemo(() => {
    const merged = new Set<string>(categoriesOf(cashbook.items));
    for (const b of budgets) {
      for (const line of b.lines) {
        if (line.category.trim() !== '') merged.add(line.category.trim());
      }
    }
    for (const tpl of templates) {
      if (tpl.category.trim() !== '') merged.add(tpl.category.trim());
    }
    return [...merged].sort((a, b) => a.localeCompare(b, 'ar'));
  }, [cashbook.items, budgets, templates]);

  // Smart Financial Planning & Alerts Engines

  const dueInstallments = useMemo(
    () => upcomingInstallments(installments, today, reminderConfig.leadDays),
    [installments, today, reminderConfig.leadDays],
  );

  const smartAlerts = useMemo(
    () =>
      computeSmartNotifications({
        mode,
        today,
        viewCurrency,
        currencies: currencyOptions,
        baseCurrency: fallbackCurrency,
        rates,
        cashItems: cashbook.items,
        closings: cashbook.closings,
        budgets,
        nearPercent: alertSettings.nearPercent,
        templates,
        parties,
        entries,
        openDebts: open,
        creditLimits: limits,
        installments,
        customReminders,
        reminderConfig,
        backupState,
      }),
    [
      mode,
      today,
      viewCurrency,
      currencyOptions,
      fallbackCurrency,
      rates,
      cashbook.items,
      cashbook.closings,
      budgets,
      alertSettings.nearPercent,
      templates,
      parties,
      entries,
      open,
      limits,
      installments,
      customReminders,
      reminderConfig,
      backupState,
    ],
  );

  const notificationCount = smartAlerts.length;

  // Modals & sheets state
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [selectedAgingBand, setSelectedAgingBand] = useState<DashboardAgingBand | 'all'>('all');
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [cashModalKind, setCashModalKind] = useState<CashKind>('INCOME');
  const [cashModalPrefill, setCashModalPrefill] = useState<{
    readonly category: string;
    readonly amountText: string;
    readonly method: CashMethod;
    readonly party: string;
    readonly note: string;
  }>({ category: '', amountText: '', method: 'cash', party: '', note: '' });
  const [toast, setToast] = useState<string | null>(null);

  // Keyboard shortcut: Ctrl+K / Cmd+K opens Smart Search instantly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveModal((prev) => (prev === 'search' ? null : 'search'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Unified Export Hub selected report kind
  const [exportKind, setExportKind] = useState<UnifiedReportKind>('comprehensive');

  // Quick Debt modal state ("+ دين")
  const [debtEntryType, setDebtEntryType] = useState<'DEBT' | 'PAYMENT'>('DEBT');
  const [debtSide, setDebtSide] = useState<Side>('RECEIVABLE');
  const [debtCurrency, setDebtCurrency] = useState<string>(viewCurrency);
  const [debtPartyId, setDebtPartyId] = useState<string>('');
  const [debtNewParty, setDebtNewParty] = useState<string>('');
  const [debtNewPartyPhone, setDebtNewPartyPhone] = useState<string>('');
  const [debtCreatingParty, setDebtCreatingParty] = useState(false);
  const [debtAmount, setDebtAmount] = useState('');
  // The day the debt was born, not the day it was typed: a merchant entering an old receivable needs the card to
  // age it from September, and the entry date is what the aging reads.
  const [debtEntryDate, setDebtEntryDate] = useState('');
  const [debtDueDate, setDebtDueDate] = useState('');
  const [debtDesc, setDebtDesc] = useState('');
  const [debtError, setDebtError] = useState<string | null>(null);

  const activeParties = useMemo(() => parties.filter((p) => p.archivedAt === null), [parties]);

  const showToast = (msg: string): void => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  };

  const openCashModal = (kind: CashKind): void => {
    setCashModalKind(kind);
    setCashModalPrefill({ category: '', amountText: '', method: 'cash', party: '', note: '' });
    setCashModalOpen(true);
  };

  const openDebtModal = (): void => {
    setDebtEntryType('DEBT');
    setDebtSide('RECEIVABLE');
    setDebtCurrency(viewCurrency);
    // Nothing is chosen until he chooses: the composer opens on «اختر الشخص», never on the first party.
    setDebtPartyId('');
    setDebtCreatingParty(activeParties.length === 0);
    setDebtNewParty('');
    setDebtNewPartyPhone('');
    setDebtAmount('');
    setDebtEntryDate(today);
    setDebtDueDate('');
    setDebtDesc('');
    setDebtError(null);
    setActiveModal('debt');
  };

  const openExportHub = (kind: UnifiedReportKind): void => {
    setExportKind(kind);
    setActiveModal('export');
  };

  const openAgingDashboard = (band: DashboardAgingBand | 'all' = 'all'): void => {
    setSelectedAgingBand(band);
    setActiveModal('aging');
  };

  const postRecurringNow = (tpl: RecurringTemplate): void => {
    const amountText = amountTextPlain(tpl.amountMinor, exponentOf(tpl.currency));
    const res = cashbook.add({
      kind: tpl.kind,
      amountText,
      currency: tpl.currency,
      category: tpl.category,
      method: tpl.method,
      party: '',
      note: 'متكرر · ' + tpl.label,
      dateIso: today,
    });
    if (!res.ok) return;
    markRecurringPosted(tpl.id, today);
    showToast(`تم تسجيل «${tpl.label}» في الصندوق.`);
  };

  const quickDebtLimitProjection = useMemo(() => {
    if (debtSide !== 'RECEIVABLE' || debtCreatingParty || debtPartyId === '') return null;
    const amt = parseAmount(debtAmount, exponentOf(debtCurrency));
    if (amt === null || amt <= 0) return null;
    return projectCreditLimit(
      partyBalances(entries, debtPartyId),
      limits[debtPartyId],
      debtCurrency,
      amt,
      limitPolicy,
    );
  }, [debtSide, debtCreatingParty, debtPartyId, debtAmount, debtCurrency, entries, limits, limitPolicy]);

  const applyVoiceToQuickDebt = (parsed: ParsedVoiceEntry): void => {
    if (parsed.debtSide !== null) setDebtSide(parsed.debtSide);
    if (parsed.amountText !== null) setDebtAmount(parsed.amountText);
    if (parsed.currency !== null && CURRENCIES.some((c) => c.code === parsed.currency)) {
      setDebtCurrency(parsed.currency);
    }
    if (parsed.note.trim() !== '') setDebtDesc(parsed.note);
    if (parsed.partyName !== null) {
      const existing = activeParties.find((p) => p.name.includes(parsed.partyName!));
      if (existing !== undefined) {
        setDebtCreatingParty(false);
        setDebtPartyId(existing.id);
      } else {
        setDebtCreatingParty(true);
        setDebtNewParty(parsed.partyName);
      }
    }
    setDebtError(null);
  };

  const submitQuickDebt = async (): Promise<void> => {
    if (quickDebtLimitProjection?.blocked) {
      setDebtError('تم منع الإضافة: المبلغ يتجاوز سقف الائتمان المحدد لهذا العميل.');
      return;
    }
    const effectiveDate = debtEntryDate === '' ? today : debtEntryDate;
    if (!isKnown(debtCurrency)) {
      setDebtError(DEBT_REFUSALS.currencyUnknown);
      return;
    }
    const amtCheck = parsePositiveAmount(debtCurrency, debtAmount);
    if (!amtCheck.ok) {
      setDebtError(DEBT_REFUSALS[amtCheck.code]);
      return;
    }
    if (!isIsoDate(effectiveDate)) {
      setDebtError(DEBT_REFUSALS.dateInvalid);
      return;
    }
    if (isFuture(effectiveDate, today)) {
      setDebtError(DEBT_REFUSALS.dateFuture);
      return;
    }
    const dueRaw = debtDueDate.trim();
    if (dueRaw !== '') {
      if (!isIsoDate(dueRaw)) {
        setDebtError(DEBT_REFUSALS.dateInvalid);
        return;
      }
      if (dueRaw < effectiveDate) {
        setDebtError(DEBT_REFUSALS.dueBeforeEntry);
        return;
      }
    }

    let targetPartyId = debtPartyId;
    if (debtCreatingParty || activeParties.length === 0) {
      const partyInput = {
        name: debtNewParty,
        phone: debtNewPartyPhone,
        isCustomer: mode === 'personal' ? true : debtSide === 'RECEIVABLE',
        isSupplier: mode === 'personal' ? true : debtSide === 'PAYABLE',
      };
      const partyCheck = validateParty(partyInput, parties);
      if (!partyCheck.ok) {
        setDebtError(DEBT_REFUSALS[partyCheck.code]);
        return;
      }
      const created = await addParty(partyInput);
      if (!created.ok) {
        setDebtError(DEBT_REFUSALS[created.code]);
        return;
      }
      targetPartyId = created.value.id;
    } else if (targetPartyId === '') {
      setDebtError('اختر الشخص أو العميل أولاً.');
      return;
    }
    const saved = await addEntry({
      partyId: targetPartyId,
      type: debtEntryType,
      side: debtSide,
      currency: debtCurrency,
      amountText: debtAmount,
      entryDate: debtEntryDate === '' ? today : debtEntryDate,
      dueDate: debtDueDate,
      description: debtDesc,
    });
    if (!saved.ok) {
      setDebtError(DEBT_REFUSALS[saved.code]);
      return;
    }
    setPickedCurrency(debtCurrency);
    setActiveModal(null);
    showToast('تم تسجيل الدين بنجاح.');
  };

  const homeAgingTotalMinor = useMemo(
    () => homeAgingReceivableBuckets.reduce((acc, b) => addAmounts(acc, b.totalMinor), minor(0)),
    [homeAgingReceivableBuckets],
  );
  const homeAgingTotalParties = useMemo(() => {
    const ids = new Set<string>();
    for (const b of homeAgingReceivableBuckets) {
      for (const p of b.parties) ids.add(p.partyId);
    }
    return ids.size;
  }, [homeAgingReceivableBuckets]);
  const homeAgingOver60Minor = useMemo(
    () =>
      homeAgingReceivableBuckets
        .filter((b) => b.id === 'd60' || b.id === 'd90')
        .reduce((acc, b) => addAmounts(acc, b.totalMinor), minor(0)),
    [homeAgingReceivableBuckets],
  );
  const agingTotalMinor = useMemo(
    () => agingBuckets.reduce((acc, b) => addAmounts(acc, b.totalMinor), minor(0)),
    [agingBuckets],
  );
  const agingOver60Minor = useMemo(
    () =>
      agingBuckets
        .filter((b) => b.id === 'd60' || b.id === 'd90')
        .reduce((acc, b) => addAmounts(acc, b.totalMinor), minor(0)),
    [agingBuckets],
  );
  const agingTotalParties = useMemo(() => {
    const ids = new Set<string>();
    for (const b of agingBuckets) {
      for (const p of b.parties) ids.add(p.partyId);
    }
    return ids.size;
  }, [agingBuckets]);
  const selectedAgingBucket =
    selectedAgingBand === 'all' ? null : (agingBuckets.find((b) => b.id === selectedAgingBand) ?? null);
  const visibleAgingParties = useMemo(() => {
    const collect = (
      bucketList: readonly (typeof agingBuckets)[number][],
    ): {
      readonly partyId: string;
      readonly partyName: string;
      readonly phone: string | null;
      readonly remainingMinor: Minor;
      readonly debtCount: number;
      readonly overdueCount: number;
      readonly oldestAgeDays: number;
      readonly bandId: DashboardAgingBand;
      readonly bandLabel: string;
      readonly statusLabel: string;
    }[] => {
      const list: {
        readonly partyId: string;
        readonly partyName: string;
        readonly phone: string | null;
        readonly remainingMinor: Minor;
        readonly debtCount: number;
        readonly overdueCount: number;
        readonly oldestAgeDays: number;
        readonly bandId: DashboardAgingBand;
        readonly bandLabel: string;
        readonly statusLabel: string;
      }[] = [];
      for (const b of bucketList) {
        for (const p of b.parties) {
          list.push({ ...p, bandId: b.id, bandLabel: b.label, statusLabel: b.statusLabel });
        }
      }
      return list;
    };
    if (selectedAgingBucket !== null) return collect([selectedAgingBucket]);
    return collect(agingBuckets).sort(
      (a, b) => b.oldestAgeDays - a.oldestAgeDays || b.remainingMinor - a.remainingMinor,
    );
  }, [agingBuckets, selectedAgingBucket]);

  const handleQuickModeSwitch = (target: Mode): void => {
    if (target === mode) return;
    const res = quickSwitchMode(target, {
      name: business.name,
      mode,
      country: business.country,
      currency: fallbackCurrency,
      createdAt: business.createdAt,
    });
    if (res.changed) {
      showToast(
        target === 'personal'
          ? res.created
            ? 'تم فتح دفتر شخصي مستقل بنجاح.'
            : 'تم التبديل إلى الوضع الشخصي (دفتر مستقل).'
          : res.created
            ? 'تم فتح دفتر تجاري مستقل بنجاح.'
            : 'تم التبديل إلى الوضع التجاري (دفتر مستقل).',
      );
    }
  };

  return (
    <div className="qy-dash" data-testid="home-screen">
      {openedLine !== null ? (
        <p className="qy-dash__opened" data-testid="home-opened-line">
          {openedLine}
        </p>
      ) : null}
      {/* 1. Minimal Top Bar */}
      <header className="qy-dash__topbar">
        <div className="qy-dash__brand">
          <span className="qy-dash__logo" aria-hidden="true">
            <img src="/icons/icon-192.png" alt="" />
          </span>
          <div className="qy-dash__brand-text">
            <h1 className="qy-dash__title">قيّد</h1>
            <span className="qy-dash__subtitle">
              {business.name.trim() !== '' ? business.name.trim() : 'لوحة التحكم'}
            </span>
          </div>
        </div>

        <div className="qy-dash__topbar-actions">
          <button
            type="button"
            className="qy-dash__icon-btn"
            aria-label="بحث ذكي"
            data-testid="home-search-btn"
            onClick={() => setActiveModal('search')}
          >
            <Search size={19} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="qy-dash__icon-btn"
            aria-label="التنبيهات"
            data-testid="home-notifications-btn"
            onClick={() => setActiveModal('notifications')}
          >
            <Bell size={19} aria-hidden="true" />
            {notificationCount > 0 ? (
              <span className="qy-dash__bell-badge" aria-label={`${String(notificationCount)} تنبيهات`}>
                {notificationCount > 9 ? '9+' : String(notificationCount)}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            className="qy-dash__icon-btn"
            aria-label="الإعدادات"
            data-testid="home-settings-btn"
            onClick={() => navigate('/settings')}
          >
            <Settings size={19} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* 2. Unified Single-Row Control Bar: Mode Switcher + Compact Currency Selector */}
      <div className="qy-dash__currency-bar">
        <div className="qy-dash__mode-switch" role="group" aria-label="التبديل بين الوضع التجاري والشخصي">
          <button
            type="button"
            className="qy-dash__mode-btn"
            aria-pressed={mode === 'business'}
            data-testid="home-mode-business"
            onClick={() => handleQuickModeSwitch('business')}
          >
            <Store size={14} aria-hidden="true" />
            <span>تجاري</span>
          </button>
          <button
            type="button"
            className="qy-dash__mode-btn"
            aria-pressed={mode === 'personal'}
            data-testid="home-mode-personal"
            onClick={() => handleQuickModeSwitch('personal')}
          >
            <User size={14} aria-hidden="true" />
            <span>شخصي</span>
          </button>
        </div>

        <div className="qy-dash__pill">
          <span className="qy-dash__pill-flag" aria-hidden="true">
            {currencyFlag(viewCurrency)}
          </span>
          <span className="qy-dash__pill-name">{curName}</span>
          <ChevronDown size={14} className="qy-dash__pill-chev" aria-hidden="true" />
          <select
            className="qy-dash__pill-select"
            aria-label="عرض العملة"
            data-testid="dashboard-currency"
            value={viewCurrency}
            onChange={(event) => setPickedCurrency(event.target.value)}
          >
            {currencyOptions.map((code) => (
              <option key={code} value={code}>
                {fullCurrencyName(code)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* The dashboard reads three books. If any of them could not be read, it shows the state instead of figures:
          a zero built on an unread book reads as "nothing happened yet", which is the one thing it must not say. */}
      {bookUnreadable ? (
        <UnreadableBook what="دفتر الصندوق أو دفتر الديون أو دفتر الميزانيات" testId="unreadable-book" />
      ) : (
        /* 3. Hero Summary Card (#1E3A5F -> #6D28D9) */
        <section className="qy-dash__hero" data-testid="dashboard-hero">
          <div className="qy-dash__hero-head">
            <span className="qy-dash__hero-label">
              <Wallet size={18} aria-hidden="true" />
              <span>الرصيد</span>
            </span>
            <button
              type="button"
              className="qy-dash__hero-eye"
              aria-label={hidden ? 'إظهار الأرقام' : 'إخفاء الأرقام'}
              aria-pressed={hidden}
              data-testid="home-privacy-toggle"
              onClick={() => privacyStore.set(!hidden)}
            >
              {hidden ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>

          <div className="qy-dash__hero-value-wrap">
            <p className="qy-dash__hero-value" data-testid="dashboard-hero-balance">
              <bdi className="qy-dash__num">{fmt(cashTotals.netMinor)}</bdi>
              <BalanceWord amount={cashTotals.netMinor} testId="dashboard-hero-word" />
            </p>
            <span className="qy-dash__hero-currency">{curName}</span>
          </div>

          <div className="qy-dash__hero-strip">
            <span>{mode === 'personal' ? 'نقدي وبنكي' : 'صندوق وبنك'}</span>
          </div>
        </section>
      )}

      {/* 4. Zero-Scroll Quick Actions Dock (+ دخل / − مصروف / + دين) */}
      <section className="qy-dash__quick-row" data-testid="dashboard-quick-actions" aria-label="تسجيل سريع">
        <button
          type="button"
          className="qy-dash__qbtn qy-dash__qbtn--income"
          data-testid="quick-btn-income"
          onClick={() => openCashModal('INCOME')}
        >
          <span className="qy-dash__qbtn-ico" aria-hidden="true">
            <Plus size={18} />
          </span>
          <span>دخل</span>
        </button>
        <button
          type="button"
          className="qy-dash__qbtn qy-dash__qbtn--expense"
          data-testid="quick-btn-expense"
          onClick={() => openCashModal('EXPENSE')}
        >
          <span className="qy-dash__qbtn-ico" aria-hidden="true">
            <Minus size={18} />
          </span>
          <span>مصروف</span>
        </button>
        <button
          type="button"
          className="qy-dash__qbtn qy-dash__qbtn--debt"
          data-testid="quick-btn-debt"
          onClick={openDebtModal}
        >
          <span className="qy-dash__qbtn-ico" aria-hidden="true">
            <FileText size={17} />
          </span>
          <span>دين</span>
        </button>
      </section>

      {toast !== null ? (
        <p className="qy-dash__notice" role="status">
          {toast}
        </p>
      ) : null}

      {bookUnreadable ? null : (
        <>
          {/* 6. 2x2 Core Financial Overview Grid */}
          <section className="qy-dash__section">
            <h2 className="qy-dash__section-title">نظرة عامة</h2>
            <div className="qy-dash__stats-grid" data-testid="dashboard-stats-grid">
              <button
                type="button"
                className="qy-dash__stat-card"
                data-testid="stat-card-cashbook"
                onClick={() => navigate('/cashbook')}
              >
                <span className="qy-dash__stat-head">
                  <span className="qy-dash__stat-title">الصندوق</span>
                  <span className="qy-dash__stat-ico-box" aria-hidden="true">
                    <Wallet size={16} />
                  </span>
                </span>
                <strong className="qy-dash__stat-val">
                  <bdi className="qy-dash__num">{fmt(cashTotals.netMinor)}</bdi>
                  <BalanceWord amount={cashTotals.netMinor} testId="stat-card-cashbook-word" />
                </strong>
                <span className="qy-dash__stat-cur">{curShort}</span>
              </button>

              <button
                type="button"
                className="qy-dash__stat-card"
                data-testid="stat-card-budgets"
                onClick={() => navigate('/budgets')}
              >
                <span className="qy-dash__stat-head">
                  <span className="qy-dash__stat-title">
                    {budgetSummary.status === 'near' ? (
                      <span className="qy-dash__dot qy-dash__dot--warn" aria-hidden="true" />
                    ) : budgetSummary.status === 'over' ? (
                      <span className="qy-dash__dot qy-dash__dot--danger" aria-hidden="true" />
                    ) : budgetSummary.status === 'ok' ? (
                      <span className="qy-dash__dot qy-dash__dot--ok" aria-hidden="true" />
                    ) : null}
                    <span>الميزانية</span>
                  </span>
                  <span className="qy-dash__stat-ico-box" aria-hidden="true">
                    <PieChart size={16} />
                  </span>
                </span>
                <strong className="qy-dash__stat-val">
                  <bdi className="qy-dash__num">{fmt(budgetSummary.remainingMinor)}</bdi>
                  <BalanceWord amount={budgetSummary.remainingMinor} testId="stat-card-budgets-word" />
                </strong>
                <span className="qy-dash__stat-cur">{curShort}</span>
              </button>

              <button
                type="button"
                className="qy-dash__stat-card"
                data-testid="stat-card-receivable"
                onClick={() => {
                  setPendingDebtsFilter('customers');
                  navigate('/debts');
                }}
              >
                <span className="qy-dash__stat-head">
                  <span className="qy-dash__stat-title">
                    <span className="qy-dash__dot qy-dash__dot--ok" aria-hidden="true" />
                    <span>ديون لك</span>
                  </span>
                  <span className="qy-dash__stat-ico-box qy-dash__stat-ico-box--ok" aria-hidden="true">
                    <ArrowDownLeft size={16} />
                  </span>
                </span>
                <strong className="qy-dash__stat-val">
                  <bdi className="qy-dash__num">{fmt(receivableTotal)}</bdi>
                </strong>
                <span className="qy-dash__stat-cur">{curShort}</span>
              </button>

              <button
                type="button"
                className="qy-dash__stat-card"
                data-testid="stat-card-payable"
                onClick={() => {
                  setPendingDebtsFilter('suppliers');
                  navigate('/debts');
                }}
              >
                <span className="qy-dash__stat-head">
                  <span className="qy-dash__stat-title">
                    <span className="qy-dash__dot qy-dash__dot--danger" aria-hidden="true" />
                    <span>ديون عليك</span>
                  </span>
                  <span className="qy-dash__stat-ico-box qy-dash__stat-ico-box--danger" aria-hidden="true">
                    <ArrowUpRight size={16} />
                  </span>
                </span>
                <strong className="qy-dash__stat-val">
                  <bdi className="qy-dash__num">{fmt(payableTotal)}</bdi>
                </strong>
                <span className="qy-dash__stat-cur">{curShort}</span>
              </button>
            </div>
          </section>

          {/* 7. Due Today & This Week Installments Card */}
          {dueInstallments.length > 0 ? (
            <section className="qy-dash__section" data-testid="dashboard-due-installments">
              <div className="qy-row">
                <h2 className="qy-dash__section-title">مستحقات قريبة</h2>
                <button
                  type="button"
                  className="qy-btn qy-btn--ghost qy-btn--sm"
                  onClick={() => navigate('/debts')}
                >
                  الكل
                </button>
              </div>
              <div className="qy-dash__card">
                <div className="qy-dash__sheet-list">
                  {dueInstallments.slice(0, 3).map((item) => {
                    const pName = parties.find((p) => p.id === item.installment.partyId)?.name ?? 'طرف';
                    const dotClass =
                      item.status === 'overdue'
                        ? 'qy-dash__dot--danger'
                        : item.status === 'today'
                          ? 'qy-dash__dot--warn'
                          : 'qy-dash__dot--ok';
                    const tag =
                      item.status === 'overdue'
                        ? `متأخر ${String(Math.abs(item.daysDiff))} يوم`
                        : item.status === 'today'
                          ? 'مستحق اليوم'
                          : `خلال ${String(item.daysDiff)} أيام`;
                    return (
                      <div
                        key={item.installment.id}
                        className="qy-dash__sheet-row qy-dash__sheet-row--compact"
                      >
                        <div className="qy-dash__row-info">
                          <strong className="qy-dash__row-title qy-dash__row-title--ico">
                            <span className={`qy-dash__dot ${dotClass}`} aria-hidden="true" />
                            <span>{pName}</span>
                          </strong>
                          <span className="qy-dash__row-sub">
                            <bdi className="qy-dash__num">
                              {hidden
                                ? MASK
                                : formatDisplayIn(item.installment.currency, item.installment.amountMinor)}
                            </bdi>{' '}
                            {item.installment.currency} · {tag}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="qy-btn qy-btn--tonal qy-btn--sm"
                          onClick={() => {
                            markInstallmentPaid(item.installment.id, today);
                            showToast(`تم توثيق سداد قسط ${pName}.`);
                          }}
                        >
                          <CheckCircle2 size={14} aria-hidden="true" />
                          <span>تم السداد</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          ) : null}

          {/* 9 & 10. Balanced 2-Column Square Cards: Debt Aging + Export Reports */}
          <section className="qy-dash__section qy-dash__tools-section">
            <div className="qy-dash__square-grid">
              {/* Square Card 1: Debt Aging */}
              <div className="qy-dash__square-slot" data-testid="dashboard-aging">
                <button
                  type="button"
                  className="qy-dash__card qy-dash__square-card qy-dash__aging-trigger"
                  data-testid="aging-dashboard-open"
                  onClick={() => {
                    setAgingSide('RECEIVABLE');
                    openAgingDashboard('all');
                  }}
                >
                  <span className="qy-dash__square-top">
                    <span className="qy-dash__square-ico" aria-hidden="true">
                      <CalendarClock size={19} />
                    </span>
                    <ChevronLeft size={17} className="qy-dash__aging-chev" aria-hidden="true" />
                  </span>

                  <span className="qy-dash__square-body">
                    <strong className="qy-dash__square-title">أعمار الديون</strong>
                    {homeAgingTotalMinor > 0 ? (
                      <>
                        <span className="qy-dash__square-val">
                          <bdi className="qy-dash__num">{fmt(homeAgingTotalMinor)}</bdi>{' '}
                          <span className="qy-dash__square-cur">{curShort}</span>
                        </span>
                        <span className="qy-dash__square-meta">
                          {formatArabicCount(homeAgingTotalParties, mode === 'business' ? 'عملاء' : 'أشخاص')}
                          {homeAgingOver60Minor > 0 ? (
                            <span className="qy-dash__square-warn">
                              {' '}
                              · متأخر <bdi className="qy-dash__num">{fmt(homeAgingOver60Minor)}</bdi>
                            </span>
                          ) : null}
                        </span>
                      </>
                    ) : (
                      <span className="qy-dash__square-meta">لا توجد مستحقات مفتوحة</span>
                    )}
                  </span>

                  <span className="qy-dash__aging-mini-bar" aria-hidden="true">
                    {homeAgingTotalMinor > 0 ? (
                      homeAgingReceivableBuckets.map((bucket) => {
                        const pct = (bucket.totalMinor / homeAgingTotalMinor) * 100;
                        if (pct <= 0) return null;
                        return (
                          <span
                            key={bucket.id}
                            className={`qy-dash__aging-seg qy-dash__aging-seg--${bucket.id}`}
                            style={{ width: `${String(pct)}%` }}
                          />
                        );
                      })
                    ) : (
                      <span
                        className="qy-dash__aging-seg qy-dash__aging-seg--empty"
                        style={{ width: '100%' }}
                      />
                    )}
                  </span>
                </button>
              </div>

              {/* Square Card 2: Export Reports */}
              <div className="qy-dash__square-slot" data-testid="dashboard-export-hub">
                <button
                  type="button"
                  className="qy-dash__card qy-dash__square-card qy-dash__aging-trigger"
                  data-testid="export-hub-toggle"
                  onClick={() => setActiveModal('exportHub')}
                >
                  <span className="qy-dash__square-top">
                    <span className="qy-dash__square-ico" aria-hidden="true">
                      <FileBarChart2 size={19} />
                    </span>
                    <ChevronLeft size={17} className="qy-dash__aging-chev" aria-hidden="true" />
                  </span>

                  <span className="qy-dash__square-body">
                    <strong className="qy-dash__square-title">تصدير التقارير</strong>
                    <span className="qy-dash__square-meta">كشوفات وتقارير فورية</span>
                  </span>

                  <span className="qy-dash__square-foot">
                    <span>PDF</span>
                    <span aria-hidden="true">·</span>
                    <span>Excel</span>
                    <span aria-hidden="true">·</span>
                    <span>صورة</span>
                  </span>
                </button>
              </div>
            </div>
          </section>
        </>
      )}

      {/* SHARED CASHBOOK MODAL (Single Source of Truth across Home, Cashbook & Budget) */}
      <CashEntryModal
        open={cashModalOpen}
        initialKind={cashModalKind}
        initialCategory={cashModalPrefill.category}
        initialAmountText={cashModalPrefill.amountText}
        initialMethod={cashModalPrefill.method}
        initialParty={cashModalPrefill.party}
        initialNote={cashModalPrefill.note}
        currency={viewCurrency}
        mode={mode}
        today={today}
        readState={cashbook.readState}
        suggestions={existingCategories}
        budgetCategories={activeBudgetCategories}
        add={cashbook.add}
        // The same sentence field the voice dock's sheet carries: typing here goes through the one parser, and a
        // sentence that leaves a second movement out says so in the same toast.
        parseSentence={(text) =>
          readTypedSentence(text, {
            knownParties: parties.map((party) => party.name),
            bookCurrency: business.defaultCurrency === '' ? undefined : business.defaultCurrency,
          })
        }
        onClose={() => {
          setCashModalOpen(false);
        }}
        onSaved={(kind, _currency, note) => {
          setCashModalOpen(false);
          const saved = kind === 'INCOME' ? 'تم تسجيل الدخل في الصندوق.' : 'تم تسجيل المصروف في الصندوق.';
          showToast(note === undefined ? saved : saved + ' ' + note);
        }}
      />

      {/* SHEET 1: Calm Monochromatic Debt Aging Dashboard + Direct WhatsApp Reminder */}
      {activeModal === 'aging' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="لوحة أعمار الديون"
          data-testid="aging-dashboard-modal"
          onClick={() => setActiveModal(null)}
        >
          <div
            className="qy-cash__sheet-panel qy-cash__sheet-panel--tall"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="qy-cash__sheet-head">
              <div>
                <h2 className="qy-cash__sheet-title">أعمار الديون</h2>
                <span className="qy-dash__aging-modal-sub">{curName}</span>
              </div>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setActiveModal(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {/* Segmented Side Switcher: ديون لك vs ديون عليك */}
            <div className="qy-dash__aging-side-seg" role="tablist" aria-label="اتجاه الديون">
              <button
                type="button"
                role="tab"
                aria-selected={agingSide === 'RECEIVABLE'}
                className="qy-dash__aging-side-btn"
                data-testid="aging-side-receivable"
                onClick={() => {
                  setAgingSide('RECEIVABLE');
                  setSelectedAgingBand('all');
                }}
              >
                {mode === 'business' ? 'ديون لك (عند العملاء)' : 'ديون لك (عند الناس)'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={agingSide === 'PAYABLE'}
                className="qy-dash__aging-side-btn"
                data-testid="aging-side-payable"
                onClick={() => {
                  setAgingSide('PAYABLE');
                  setSelectedAgingBand('all');
                }}
              >
                {mode === 'business' ? 'ديون عليك (للموردين)' : 'ديون عليك'}
              </button>
            </div>

            {/* Calm Navy-Purple Summary Header + Recent/Overdue Split + Proportional Bar */}
            <div className="qy-dash__aging-hero">
              <div className="qy-dash__aging-hero-row">
                <div className="qy-dash__aging-hero-metric">
                  <span className="qy-dash__aging-hero-label">
                    {agingSide === 'RECEIVABLE' ? 'إجمالي المستحقات لك' : 'إجمالي المستحق عليك'}
                  </span>
                  <strong className="qy-dash__aging-hero-val">
                    <bdi className="qy-dash__num">{fmt(agingTotalMinor)}</bdi>{' '}
                    <span className="qy-dash__aging-hero-cur">{curShort}</span>
                  </strong>
                </div>
                <span className="qy-dash__aging-hero-count">
                  {String(agingTotalParties)}{' '}
                  {agingSide === 'RECEIVABLE'
                    ? mode === 'business'
                      ? 'عملاء'
                      : 'أشخاص'
                    : mode === 'business'
                      ? 'موردين'
                      : 'أشخاص'}
                </span>
              </div>

              {agingTotalMinor > 0 ? (
                <div className="qy-dash__aging-split-meta">
                  <span>
                    أقل من 60 يوم:{' '}
                    <bdi className="qy-dash__num">
                      {String(Math.round(((agingTotalMinor - agingOver60Minor) / agingTotalMinor) * 100))}%
                    </bdi>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    +60 يوم: <bdi className="qy-dash__num">{fmt(agingOver60Minor)}</bdi> {curShort} (
                    <bdi className="qy-dash__num">
                      {String(Math.round((agingOver60Minor / agingTotalMinor) * 100))}%
                    </bdi>
                    )
                  </span>
                </div>
              ) : null}

              <div className="qy-dash__aging-track" aria-hidden="true">
                {agingTotalMinor > 0 ? (
                  agingBuckets.map((bucket) => {
                    const pct = (bucket.totalMinor / agingTotalMinor) * 100;
                    if (pct <= 0) return null;
                    return (
                      <span
                        key={bucket.id}
                        className={`qy-dash__aging-seg qy-dash__aging-seg--${bucket.id}`}
                        style={{ width: `${String(pct)}%` }}
                      />
                    );
                  })
                ) : (
                  <span className="qy-dash__aging-seg qy-dash__aging-seg--empty" style={{ width: '100%' }} />
                )}
              </div>
            </div>

            {/* 2x2 Band Selector Tiles with explicit text status (never colour alone) */}
            <div className="qy-dash__aging-dash-grid" role="group" aria-label="تصفية حسب عمر الدين">
              {agingBuckets.map((bucket) => {
                const isSelected = selectedAgingBand === bucket.id;
                const pct = agingTotalMinor > 0 ? Math.round((bucket.totalMinor / agingTotalMinor) * 100) : 0;
                const unitWord =
                  agingSide === 'RECEIVABLE'
                    ? mode === 'business'
                      ? 'عميل'
                      : 'شخص'
                    : mode === 'business'
                      ? 'مورد'
                      : 'شخص';
                return (
                  <button
                    key={bucket.id}
                    type="button"
                    className="qy-dash__aging-tile"
                    data-band={bucket.id}
                    aria-pressed={isSelected}
                    data-testid={`aging-bucket-${bucket.id}`}
                    onClick={() => setSelectedAgingBand((prev) => (prev === bucket.id ? 'all' : bucket.id))}
                  >
                    <span className="qy-dash__aging-tile-top">
                      <span className="qy-dash__aging-tile-head">
                        <span
                          className={`qy-dash__aging-swatch qy-dash__aging-swatch--${bucket.id}`}
                          aria-hidden="true"
                        />
                        <span className="qy-dash__aging-tile-label">{bucket.label}</span>
                      </span>
                      <span className={`qy-dash__aging-status qy-dash__aging-status--${bucket.id}`}>
                        {bucket.statusLabel}
                      </span>
                    </span>
                    <strong className="qy-dash__aging-tile-val">
                      <bdi className="qy-dash__num">{fmt(bucket.totalMinor)}</bdi>
                    </strong>
                    <span className="qy-dash__aging-tile-meta">
                      {String(pct)}% · {String(bucket.parties.length)} {unitWord}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Filter indicator + reset to all */}
            <div className="qy-dash__aging-list-head">
              <span className="qy-dash__aging-list-title">
                {selectedAgingBucket !== null
                  ? `فئة ${selectedAgingBucket.label} · ${selectedAgingBucket.statusLabel}`
                  : agingSide === 'RECEIVABLE'
                    ? 'الأقدم أولاً — كل المستحقات لك'
                    : 'الأقدم أولاً — كل المستحق عليك'}
              </span>
              {selectedAgingBand !== 'all' ? (
                <button
                  type="button"
                  className="qy-dash__aging-reset"
                  onClick={() => setSelectedAgingBand('all')}
                >
                  عرض الكل
                </button>
              ) : null}
            </div>

            {visibleAgingParties.length === 0 ? (
              <div className="qy-cash__empty">
                <p className="qy-muted">
                  {selectedAgingBucket !== null
                    ? `لا توجد ديون مفتوحة ضمن فئة ${selectedAgingBucket.label}.`
                    : 'لا توجد مستحقات مفتوحة بهذه العملة.'}
                </p>
              </div>
            ) : (
              <div className="qy-dash__sheet-list">
                {visibleAgingParties.map((party) => {
                  const reminder = buildReminderMessage({
                    mode,
                    partyName: party.partyName,
                    businessName: business.name,
                    receivables: [{ currency: viewCurrency, amountMinor: party.remainingMinor }],
                    overdueCount: party.overdueCount,
                  });
                  const waHref =
                    party.phone !== null && party.phone.trim() !== ''
                      ? whatsappPhoneLink(party.phone, reminder)
                      : whatsappLink(reminder);
                  return (
                    <div key={`${party.bandId}-${party.partyId}`} className="qy-dash__sheet-row">
                      <button
                        type="button"
                        className="qy-dash__aging-party-btn"
                        onClick={() => {
                          setPendingDebtsFilter(agingSide === 'RECEIVABLE' ? 'customers' : 'suppliers');
                          setActiveModal(null);
                          navigate('/debts');
                        }}
                      >
                        <strong className="qy-dash__row-title">{party.partyName}</strong>
                        <span className="qy-dash__row-sub">
                          <bdi className="qy-dash__num">{fmt(party.remainingMinor)}</bdi> {curShort} ·{' '}
                          {party.statusLabel}
                          {party.oldestAgeDays > 0 ? ` · منذ ${String(party.oldestAgeDays)} يوم` : ''}
                        </span>
                      </button>
                      {agingSide === 'RECEIVABLE' ? (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noreferrer"
                          className="qy-dash__wa-btn"
                          data-testid={`aging-wa-${party.partyId}`}
                        >
                          <MessageCircle size={15} aria-hidden="true" />
                          <span>واتساب</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          className="qy-dash__aging-open-btn"
                          onClick={() => {
                            setPendingDebtsFilter('suppliers');
                            setActiveModal(null);
                            navigate('/debts');
                          }}
                        >
                          <span>عرض</span>
                          <ChevronLeft size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="qy-dash__aging-footer">
              <button
                type="button"
                className="qy-dash__aging-export-btn"
                data-testid="aging-export-direct"
                onClick={() => openExportHub('aging')}
              >
                <FileText size={16} aria-hidden="true" />
                <span>تصدير تقرير أو بطاقة أعمار الديون</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* SHEET 1B: Export Reports Hub Modal (matches Debt Aging sheet behavior) */}
      {activeModal === 'exportHub' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="تصدير التقارير"
          data-testid="export-hub-modal"
          onClick={() => setActiveModal(null)}
        >
          <div className="qy-cash__sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="qy-cash__sheet-head">
              <div>
                <h2 className="qy-cash__sheet-title">تصدير التقارير</h2>
                <span className="qy-dash__aging-modal-sub">اختر نوع التقرير · PDF · Excel · صورة</span>
              </div>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setActiveModal(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="qy-dash__export-sheet-group">
              <span className="qy-dash__export-sheet-label">التقارير الرئيسية</span>
              <div className="qy-dash__export-sheet-grid">
                <button
                  type="button"
                  className="qy-dash__export-sheet-tile qy-dash__export-sheet-tile--primary"
                  data-testid="export-pill-comprehensive"
                  onClick={() => openExportHub('comprehensive')}
                >
                  <span className="qy-dash__export-sheet-ico" aria-hidden="true">
                    <FileBarChart2 size={18} />
                  </span>
                  <span className="qy-dash__export-sheet-text">
                    <strong className="qy-dash__export-sheet-title">شامل</strong>
                    <span className="qy-dash__export-sheet-sub">كل الأرصدة والحركات</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="qy-dash__export-sheet-tile qy-dash__export-sheet-tile--primary"
                  data-testid="export-pill-executive"
                  onClick={() => openExportHub('executive')}
                >
                  <span className="qy-dash__export-sheet-ico" aria-hidden="true">
                    <BarChart3 size={18} />
                  </span>
                  <span className="qy-dash__export-sheet-text">
                    <strong className="qy-dash__export-sheet-title">تحليل ذكي</strong>
                    <span className="qy-dash__export-sheet-sub">مقارنات ومؤشرات الأداء</span>
                  </span>
                </button>
              </div>
            </div>

            <div className="qy-dash__export-sheet-group">
              <span className="qy-dash__export-sheet-label">تقارير متخصصة</span>
              <div className="qy-dash__export-sheet-grid">
                <button
                  type="button"
                  className="qy-dash__export-sheet-tile"
                  data-testid="export-pill-statement"
                  onClick={() => openExportHub('statement')}
                >
                  <span className="qy-dash__export-sheet-ico" aria-hidden="true">
                    <FileText size={16} />
                  </span>
                  <span className="qy-dash__export-sheet-text">
                    <strong className="qy-dash__export-sheet-title">كشف حساب</strong>
                    <span className="qy-dash__export-sheet-sub">للديون أو لشخص محدد</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="qy-dash__export-sheet-tile"
                  data-testid="export-pill-cashbook"
                  onClick={() => openExportHub('cashbook')}
                >
                  <span className="qy-dash__export-sheet-ico" aria-hidden="true">
                    <Wallet size={16} />
                  </span>
                  <span className="qy-dash__export-sheet-text">
                    <strong className="qy-dash__export-sheet-title">الصندوق</strong>
                    <span className="qy-dash__export-sheet-sub">الدخل والمصروف والرصيد</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="qy-dash__export-sheet-tile"
                  data-testid="export-pill-budget"
                  onClick={() => openExportHub('budget')}
                >
                  <span className="qy-dash__export-sheet-ico" aria-hidden="true">
                    <PieChart size={16} />
                  </span>
                  <span className="qy-dash__export-sheet-text">
                    <strong className="qy-dash__export-sheet-title">الميزانية</strong>
                    <span className="qy-dash__export-sheet-sub">المخصص مقابل الفعلي</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="qy-dash__export-sheet-tile"
                  data-testid="export-pill-aging"
                  onClick={() => openExportHub('aging')}
                >
                  <span className="qy-dash__export-sheet-ico" aria-hidden="true">
                    <CalendarClock size={16} />
                  </span>
                  <span className="qy-dash__export-sheet-text">
                    <strong className="qy-dash__export-sheet-title">أعمار الديون</strong>
                    <span className="qy-dash__export-sheet-sub">توزيع التأخير حسب المدة</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="qy-dash__export-sheet-tile"
                  data-testid="export-pill-debts-intelligence"
                  onClick={() => openExportHub('debts_intelligence')}
                >
                  <span className="qy-dash__export-sheet-ico" aria-hidden="true">
                    <BarChart3 size={16} />
                  </span>
                  <span className="qy-dash__export-sheet-text">
                    <strong className="qy-dash__export-sheet-title">تحليل الديون</strong>
                    <span className="qy-dash__export-sheet-sub">الأطراف والتركّز والتحصيل</span>
                  </span>
                </button>
                {mode === 'business' ? (
                  <button
                    type="button"
                    className="qy-dash__export-sheet-tile"
                    data-testid="export-pill-closure-intelligence"
                    onClick={() => openExportHub('closure_intelligence')}
                  >
                    <span className="qy-dash__export-sheet-ico" aria-hidden="true">
                      <FileBarChart2 size={16} />
                    </span>
                    <span className="qy-dash__export-sheet-text">
                      <strong className="qy-dash__export-sheet-title">الجرد والإغلاق</strong>
                      <span className="qy-dash__export-sheet-sub">مطابقة الصندوق والوردية</span>
                    </span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* SHEET 2: Unified Export System Bottom Sheet (A4 Preview + PDF / Excel CSV + WhatsApp) */}
      <UnifiedExportSheet
        open={activeModal === 'export'}
        onClose={() => setActiveModal(null)}
        initialKind={exportKind}
        initialCurrency={viewCurrency}
      />

      {/* SHEET 3: Executive Smart Search Modal (Full-App Search, Live Totals, CSV Export & WhatsApp) */}
      <SmartSearchModal
        open={activeModal === 'search'}
        onClose={() => setActiveModal(null)}
        onNavigate={(route) => navigate(route)}
        onNotify={(msg) => showToast(msg)}
        today={today}
        mode={mode}
        businessName={business.name}
        hidden={hidden}
        currencyOptions={currencyOptions}
        existingCategories={existingCategories}
        cashItems={cashbook.items}
        parties={parties}
        entries={entries}
        openDebts={open}
        budgets={budgets}
        installments={installments}
        exchanges={exchanges}
        templates={templates}
        customReminders={customReminders}
      />

      {/* SHEET 4: Unified Smart Alerts Center */}
      {activeModal === 'notifications' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="مركز التنبيهات الذكي"
          onClick={() => setActiveModal(null)}
        >
          <div
            className="qy-cash__sheet-panel qy-cash__sheet-panel--tall"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">مركز التنبيهات ({String(notificationCount)})</h2>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setActiveModal(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {smartAlerts.length === 0 ? (
              <div className="qy-cash__empty">
                <p className="qy-muted">كل شيء على ما يرام — لا توجد تنبيهات حالياً.</p>
              </div>
            ) : (
              <div className="qy-dash__sheet-list" data-testid="smart-alerts-list">
                {smartAlerts.map((alert) => {
                  const dotClass =
                    alert.tone === 'danger'
                      ? 'qy-dash__dot--danger'
                      : alert.tone === 'warn'
                        ? 'qy-dash__dot--warn'
                        : 'qy-dash__dot--ok';
                  const waHref =
                    alert.whatsapp !== undefined
                      ? (() => {
                          const text = buildReminderMessage({
                            mode,
                            partyName: alert.whatsapp.partyName,
                            businessName: business.name,
                            receivables: [
                              { currency: alert.whatsapp.currency, amountMinor: alert.whatsapp.amountMinor },
                            ],
                            overdueCount: alert.whatsapp.overdue ? 1 : 0,
                          });
                          return alert.whatsapp.phone !== null && alert.whatsapp.phone.trim() !== ''
                            ? whatsappPhoneLink(alert.whatsapp.phone, text)
                            : whatsappLink(text);
                        })()
                      : null;

                  return (
                    <div key={alert.id} className="qy-dash__sheet-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <div className="qy-dash__row-info">
                        <strong
                          className="qy-dash__row-title"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                        >
                          <span className={`qy-dash__dot ${dotClass}`} aria-hidden="true" />
                          <span>{alert.title}</span>
                        </strong>
                        <span className="qy-dash__row-sub">{alert.subtitle}</span>
                      </div>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        {waHref !== null ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noreferrer"
                            className="qy-dash__wa-btn"
                            aria-label={`تذكير واتساب — ${alert.whatsapp!.partyName}`}
                          >
                            <MessageCircle size={14} aria-hidden="true" />
                            <span>واتساب</span>
                          </a>
                        ) : null}
                        {alert.customReminderId !== undefined ? (
                          <button
                            type="button"
                            className="qy-btn qy-btn--primary qy-btn--sm"
                            onClick={() => {
                              completeCustomReminder(alert.customReminderId!, today);
                              showToast('تم إتمام التذكير بنجاح.');
                            }}
                          >
                            <CheckCircle2 size={14} aria-hidden="true" />
                            <span>{alert.actionLabel}</span>
                          </button>
                        ) : alert.installmentId !== undefined ? (
                          <button
                            type="button"
                            className="qy-btn qy-btn--primary qy-btn--sm"
                            onClick={() => {
                              markInstallmentPaid(alert.installmentId!, today);
                              showToast('تم توثيق سداد القسط.');
                            }}
                          >
                            <CheckCircle2 size={14} aria-hidden="true" />
                            <span>{alert.actionLabel}</span>
                          </button>
                        ) : alert.recurringTemplate !== undefined ? (
                          <button
                            type="button"
                            className="qy-btn qy-btn--primary qy-btn--sm"
                            onClick={() => postRecurringNow(alert.recurringTemplate!)}
                          >
                            <Plus size={14} aria-hidden="true" />
                            <span>{alert.actionLabel}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="qy-btn qy-btn--tonal qy-btn--sm"
                            onClick={() => {
                              setActiveModal(null);
                              navigate(alert.route);
                            }}
                          >
                            {alert.actionLabel}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #e2e8f0' }}>
              <button
                type="button"
                className="qy-btn qy-btn--tonal qy-btn--block"
                onClick={() => {
                  setActiveModal(null);
                  navigate('/settings');
                }}
              >
                <Settings size={15} aria-hidden="true" />
                <span>إعدادات التذكير اليومي وإضافة تذكير مخصص</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* SHEET 5: Quick Debt Entry Modal ("+ دين") */}
      {activeModal === 'debt' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label={debtEntryType === 'PAYMENT' ? 'تسجيل دفعة' : 'إضافة دين جديد'}
          onClick={() => setActiveModal(null)}
        >
          <div className="qy-cash__sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">
                {debtEntryType === 'PAYMENT' ? 'تسجيل دفعة' : 'إضافة دين'}
              </h2>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <VoiceEntryButton onParsed={applyVoiceToQuickDebt} />
                <button
                  type="button"
                  className="qy-cash__close-btn"
                  aria-label="إغلاق"
                  onClick={() => setActiveModal(null)}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>

            <form
              className="qy-cash__form"
              onSubmit={(e) => {
                e.preventDefault();
                void submitQuickDebt();
              }}
            >
              <div className="qy-cash__kind">
                <button
                  type="button"
                  data-kind="INCOME"
                  aria-pressed={debtEntryType === 'DEBT'}
                  onClick={() => setDebtEntryType('DEBT')}
                >
                  <span>دين</span>
                </button>
                <button
                  type="button"
                  data-kind="EXPENSE"
                  aria-pressed={debtEntryType === 'PAYMENT'}
                  onClick={() => setDebtEntryType('PAYMENT')}
                >
                  <span>دفعة</span>
                </button>
              </div>

              <div className="qy-cash__kind">
                <button
                  type="button"
                  data-kind="INCOME"
                  aria-pressed={debtSide === 'RECEIVABLE'}
                  onClick={() => setDebtSide('RECEIVABLE')}
                >
                  <span>{debtEntryType === 'PAYMENT' ? 'قبضت منه' : 'دين لك'}</span>
                </button>
                <button
                  type="button"
                  data-kind="EXPENSE"
                  aria-pressed={debtSide === 'PAYABLE'}
                  onClick={() => setDebtSide('PAYABLE')}
                >
                  <span>{debtEntryType === 'PAYMENT' ? 'دفعت له' : 'دين عليك'}</span>
                </button>
              </div>

              <div className="qy-cash__field">
                <div className="qy-row">
                  <span>{mode === 'business' ? 'العميل / المورد' : 'الشخص'}</span>
                  {activeParties.length > 0 ? (
                    <button
                      type="button"
                      className="qy-btn qy-btn--ghost qy-btn--sm"
                      onClick={() => setDebtCreatingParty((v) => !v)}
                    >
                      {debtCreatingParty ? 'اختيار من القائمة' : '+ شخص جديد'}
                    </button>
                  ) : null}
                </div>
                {debtCreatingParty || activeParties.length === 0 ? (
                  <div className="qy-stack" style={{ gap: 8 }}>
                    <input
                      placeholder={mode === 'business' ? 'اسم العميل أو المورد' : 'اسم الشخص'}
                      data-testid="quick-debt-party"
                      value={debtNewParty}
                      autoFocus
                      onChange={(e) => setDebtNewParty(e.target.value)}
                    />
                    <input
                      placeholder="رقم الهاتف (اختياري)"
                      inputMode="tel"
                      dir="ltr"
                      data-testid="quick-debt-party-phone"
                      value={debtNewPartyPhone}
                      onChange={(e) => setDebtNewPartyPhone(e.target.value)}
                    />
                  </div>
                ) : (
                  <select
                    value={debtPartyId}
                    data-testid="quick-debt-party-select"
                    onChange={(e) => setDebtPartyId(e.target.value)}
                  >
                    {/* A real empty option: without it the browser shows the first party while the state holds none,
                        and the save refuses «اختر الشخص أو العميل أولاً.» over a name he can see on screen. */}
                    <option value="">اختر الشخص</option>
                    {activeParties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="qy-cash__grid">
                <label className="qy-cash__field">
                  <span>المبلغ ({fullCurrencyName(debtCurrency)})</span>
                  <AmountInput
                    value={debtAmount}
                    placeholder="0.00"
                    calculator
                    exponent={exponentOf(debtCurrency)}
                    onValueChange={(next) => {
                      setDebtAmount(next);
                      setDebtError(null);
                    }}
                  />
                </label>
                <label className="qy-cash__field">
                  <span>العملة</span>
                  <select value={debtCurrency} onChange={(e) => setDebtCurrency(e.target.value)}>
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.nameAr}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {quickDebtLimitProjection !== null &&
              (quickDebtLimitProjection.state === 'near' || quickDebtLimitProjection.state === 'exceeded') ? (
                <div
                  role="status"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '8px 12px',
                    borderRadius: 10,
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    fontSize: '0.8rem',
                    color: '#1e3a5f',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: quickDebtLimitProjection.state === 'exceeded' ? '#ef4444' : '#f59e0b',
                      }}
                      aria-hidden="true"
                    />
                    <span>
                      {quickDebtLimitProjection.state === 'exceeded'
                        ? quickDebtLimitProjection.blocked
                          ? 'تجاوز سقف الائتمان — الإضافة ممنوعة'
                          : 'تجاوز سقف الائتمان (تحذير)'
                        : 'قريب من سقف الائتمان'}
                    </span>
                  </span>
                  <strong dir="ltr">
                    {formatDisplayIn(debtCurrency, quickDebtLimitProjection.projectedUsed)} /{' '}
                    {formatDisplayIn(debtCurrency, quickDebtLimitProjection.limitMinor)}
                  </strong>
                </div>
              ) : null}

              <div className="qy-cash__grid">
                <label className="qy-cash__field">
                  <span>تاريخ الدين</span>
                  <input
                    type="date"
                    value={debtEntryDate}
                    data-testid="quick-debt-entry-date"
                    onChange={(e) => setDebtEntryDate(e.target.value)}
                  />
                </label>
                <label className="qy-cash__field">
                  <span>تاريخ الاستحقاق (اختياري)</span>
                  <input type="date" value={debtDueDate} onChange={(e) => setDebtDueDate(e.target.value)} />
                </label>
                <label className="qy-cash__field">
                  <span>ملاحظة (اختياري)</span>
                  <input
                    value={debtDesc}
                    placeholder="البيان"
                    onChange={(e) => setDebtDesc(e.target.value)}
                  />
                </label>
              </div>

              {debtError !== null ? (
                <p className="qy-cash__error" role="alert">
                  {debtError}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={Boolean(quickDebtLimitProjection?.blocked)}
                className="qy-cash__action-btn qy-cash__action-btn--income"
              >
                حفظ الدين
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
