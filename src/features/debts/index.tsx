import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  FileOutput,
  History,
  Image as ImageIcon,
  MessageCircle,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useRouter } from '../../app/router';
import { ReceiptShareModal } from '../../components/report/ReceiptShareModal';
import type { ReceiptCardData } from '../../components/report/receiptCard';
import { UnifiedExportSheet } from '../../components/report/UnifiedExportSheet';
import { addAmounts, minor, subtractAmounts, type Minor, formatDisplayIn } from '../../domain/money';
import { directionOf } from './format';
import type { LedgerEntry, Mode, Party } from '../../domain/types';
import { todayIso } from '../../lib/dates';
import { privacyStore } from '../../lib/privacy';
import { whatsappLink, whatsappPhoneLink } from '../../lib/share';
import { currencyFlag, fullCurrencyName } from '../cashbook/flags';
import { consumePendingDebtsFilter } from '../home/dashboardHelpers';
import { businessStore, prefsStore } from '../settings/store';
import { AddDebtForm } from './AddDebtForm';
import { firstBroken } from './audit';
import { EntryView } from './EntryView';
import { currencyLabel, formatDay } from './format';
import { installmentsStore, type DebtInstallment } from './installments';
import { PartyView } from './PartyView';
import { payInstallment } from './payInstallment';
import { balancesByParty, openDebts, partyBalances, searchParties, type OpenDebt } from './selectors';
import { allocationsStore, auditStore, entriesStore, partiesStore } from './store';
import { REFUSALS, S } from './strings';
import { BalanceWord } from '../../components/BalanceWord';
import { UnreadableBook } from '../../components/UnreadableBook';
import { useStored } from './useStored';
import { buildReminderMessage, creditLimitsStore, creditLimitState } from './whatsapp';
import './debts.css';

type Filter = 'all' | 'customers' | 'suppliers' | 'withBalance' | 'overdue' | 'archived';
type Tab = 'parties' | 'open' | 'installments' | 'log';
type SortMode = 'balanceDesc' | 'nameAsc' | 'overdueFirst';
type OpenDebtFilter = 'all' | 'overdue' | 'receivable' | 'payable';

type View =
  | { readonly kind: 'list' }
  | { readonly kind: 'party'; readonly partyId: string }
  | { readonly kind: 'entry'; readonly entryId: string; readonly partyId: string };

const MASK = '•••••';

const BUSINESS_FILTERS: readonly {
  readonly id: Filter;
  readonly label: string;
  readonly danger?: boolean;
}[] = [
  { id: 'all', label: S.filters.all },
  { id: 'customers', label: S.filters.customers },
  { id: 'suppliers', label: S.filters.suppliers },
  { id: 'withBalance', label: 'له أو عليه رصيد' },
  { id: 'overdue', label: 'متأخر', danger: true },
  { id: 'archived', label: S.filters.archived },
];

const PERSONAL_FILTERS: readonly {
  readonly id: Filter;
  readonly label: string;
  readonly danger?: boolean;
}[] = [
  { id: 'all', label: S.filters.all },
  { id: 'withBalance', label: 'لديه رصيد' },
  { id: 'overdue', label: 'متأخر', danger: true },
  { id: 'archived', label: S.filters.archived },
];

const AUDIT_ACTION_LABELS: Record<string, string> = {
  PARTY_ADD: 'إضافة طرف',
  PARTY_ARCHIVE: 'أرشفة طرف',
  PARTY_RESTORE: 'استعادة طرف',
  ENTRY_ADD: 'تسجيل قيد',
  ENTRY_REVERSE: 'عكس قيد',
  ENTRY_CORRECT: 'تصحيح قيد',
  ALLOCATE: 'توزيع سداد',
  ALLOCATION_VOID: 'إلغاء توزيع',
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '؟';
  if (parts.length === 1) return parts[0]!.slice(0, 2);
  return (parts[0]![0] ?? '') + (parts[1]![0] ?? '');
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
  const { navigate } = useRouter();
  const prefs = useStored(prefsStore);
  const business = useStored(businessStore);
  const hidden = useStored(privacyStore);
  const mode = prefs.mode;
  const entries = useStored(entriesStore);
  const allocations = useStored(allocationsStore);
  const limits = useStored(creditLimitsStore);
  const installments = useStored(installmentsStore);

  const [tab, setTab] = useState<Tab>('parties');
  const [filter, setFilter] = useState<Filter>(() => {
    const initial = consumePendingDebtsFilter();
    if (initial === 'customers' && mode === 'business') return 'customers';
    if (initial === 'suppliers' && mode === 'business') return 'suppliers';
    return 'all';
  });
  const [openFilter, setOpenFilter] = useState<OpenDebtFilter>('all');
  const [sortBy, setSortBy] = useState<SortMode>('balanceDesc');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportKind, setExportKind] = useState<'aging' | 'debts_intelligence'>('aging');
  const [toast, setToast] = useState<string | null>(null);
  const [savedReceipt, setSavedReceipt] = useState<{
    readonly message: string;
    readonly data: ReceiptCardData;
  } | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);

  const showToast = (msg: string): void => {
    setSavedReceipt(null);
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  };

  const damaged =
    partiesStore.readState() === 'unreadable' ||
    entriesStore.readState() === 'unreadable' ||
    allocationsStore.readState() === 'unreadable';

  const today = todayIso();
  const balances = useMemo(() => balancesByParty(entries), [entries]);
  const debts = useMemo(() => openDebts(entries, allocations, today), [entries, allocations, today]);

  const fallbackCurrency = business.defaultCurrency !== '' ? business.defaultCurrency : 'YER';

  // Active currencies discovered strictly from stored debt entries & installments
  const currencyOptions = useMemo(() => {
    const seen: string[] = [];
    const push = (code: string): void => {
      if (code !== '' && !seen.includes(code)) seen.push(code);
    };
    for (const e of entries) push(e.currency);
    for (const inst of installments) push(inst.currency);
    if (seen.length === 0) push(fallbackCurrency);
    return seen;
  }, [entries, installments, fallbackCurrency]);

  const [pickedCurrency, setPickedCurrency] = useState<string>(fallbackCurrency);
  const viewCurrency = useMemo(() => {
    if (currencyOptions.includes(pickedCurrency)) return pickedCurrency;
    if (currencyOptions.includes(fallbackCurrency)) return fallbackCurrency;
    return currencyOptions[0] ?? 'YER';
  }, [currencyOptions, pickedCurrency, fallbackCurrency]);

  const curFullName = fullCurrencyName(viewCurrency);
  const fmt = (amount: Minor): string => (hidden ? MASK : formatDisplayIn(viewCurrency, amount));

  // Exact integer Minor KPI summary for viewCurrency
  const kpi = useMemo(() => {
    let recMinor = minor(0);
    let payMinor = minor(0);
    let overdueMinor = minor(0);
    let overdueCount = 0;
    const recParties = new Set<string>();
    const payParties = new Set<string>();
    const overduePartyIds = new Set<string>();

    for (const row of debts) {
      if (row.overdue) overduePartyIds.add(row.entry.partyId);
      if (row.entry.currency !== viewCurrency) continue;
      if (row.entry.side === 'RECEIVABLE') {
        recMinor = addAmounts(recMinor, row.remaining);
        recParties.add(row.entry.partyId);
      } else {
        payMinor = addAmounts(payMinor, row.remaining);
        payParties.add(row.entry.partyId);
      }
      if (row.overdue) {
        overdueMinor = addAmounts(overdueMinor, row.remaining);
        overdueCount += 1;
      }
    }

    let unpaidInstMinor = minor(0);
    let unpaidInstCount = 0;
    for (const inst of installments) {
      if (inst.paidAtIso !== null) continue;
      if (inst.currency === viewCurrency) {
        unpaidInstMinor = addAmounts(unpaidInstMinor, inst.amountMinor);
      }
      unpaidInstCount += 1;
    }

    return {
      recMinor,
      payMinor,
      netMinor: subtractAmounts(recMinor, payMinor),
      recPartyCount: recParties.size,
      payPartyCount: payParties.size,
      overdueMinor,
      overdueCount,
      overduePartyIds,
      unpaidInstMinor,
      unpaidInstCount,
    };
  }, [debts, installments, viewCurrency]);

  const activeFilters = mode === 'personal' ? PERSONAL_FILTERS : BUSINESS_FILTERS;

  const activePartiesCount = useMemo(() => parties.filter((p) => p.archivedAt === null).length, [parties]);

  const visible = useMemo(() => {
    const archived = filter === 'archived';
    const byRole = parties.filter((party) => {
      if (archived) return party.archivedAt !== null;
      if (party.archivedAt !== null) return false;
      if (mode === 'business' && filter === 'customers') return party.isCustomer;
      if (mode === 'business' && filter === 'suppliers') return party.isSupplier;
      if (filter === 'withBalance') return (balances.get(party.id)?.length ?? 0) > 0;
      if (filter === 'overdue') return kpi.overduePartyIds.has(party.id);
      return true;
    });

    const searched = searchParties(byRole, query).slice();

    const magnitudeFor = (partyId: string): number => {
      const rows = balances.get(partyId) ?? [];
      const inView = rows.filter((r) => r.currency === viewCurrency);
      const source = inView.length > 0 ? inView : rows;
      let sum = 0;
      for (const r of source) sum += Math.abs(r.balance);
      return sum;
    };

    return searched.sort((a, b) => {
      if (sortBy === 'overdueFirst') {
        const lateA = kpi.overduePartyIds.has(a.id) ? 1 : 0;
        const lateB = kpi.overduePartyIds.has(b.id) ? 1 : 0;
        if (lateA !== lateB) return lateB - lateA;
      }
      if (sortBy === 'balanceDesc' || sortBy === 'overdueFirst') {
        const diff = magnitudeFor(b.id) - magnitudeFor(a.id);
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name, 'ar');
    });
  }, [parties, filter, query, mode, balances, kpi.overduePartyIds, sortBy, viewCurrency]);

  const netStatusLabel =
    kpi.netMinor > 0 ? 'فائض لصالحك' : kpi.netMinor < 0 ? 'مستحق عليك' : 'الحسابات متوازنة';
  const netStatusDot =
    kpi.netMinor > 0
      ? 'qy-debts__hero-dot--ok'
      : kpi.netMinor < 0
        ? 'qy-debts__hero-dot--bad'
        : 'qy-debts__hero-dot--warn';

  return (
    <section className="qy-debts" data-testid="debts-screen">
      {/* 1. Unified Executive Header */}
      <header className="qy-debts__topbar">
        <div className="qy-debts__topbar-title">
          <h1>{mode === 'personal' ? 'ديوني الشخصية' : S.title}</h1>
          <p className="qy-debts__topbar-sub">
            {mode === 'personal'
              ? 'متابعة ما لك عند الناس وما عليك لهم بوضوح'
              : 'إدارة ديون العملاء والموردين والأقساط'}
          </p>
        </div>
        <div className="qy-debts__topbar-actions">
          <button
            type="button"
            className="qy-debts__icon-btn"
            aria-label={hidden ? 'إظهار المبالغ' : 'إخفاء المبالغ'}
            title={hidden ? 'إظهار المبالغ' : 'إخفاء المبالغ'}
            onClick={() => privacyStore.set(!hidden)}
          >
            {hidden ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>

          <button
            type="button"
            className="qy-debts__icon-btn"
            data-testid="debts-top-settings"
            aria-label="الإعدادات"
            title="الإعدادات"
            onClick={() => navigate('/settings')}
          >
            <Settings size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Currency Switcher (shown when multiple currencies exist) */}
      {currencyOptions.length > 1 ? (
        <div className="qy-debts__cur-strip" role="group" aria-label="العملة المعروضة">
          {currencyOptions.map((code) => (
            <button
              key={code}
              type="button"
              className="qy-debts__cur-btn"
              aria-pressed={viewCurrency === code}
              onClick={() => setPickedCurrency(code)}
            >
              <span aria-hidden="true">{currencyFlag(code)}</span>
              <span>{fullCurrencyName(code)}</span>
            </button>
          ))}
        </div>
      ) : null}

      {/* An unreadable book has no figures and no writes: the state replaces the whole money half of the screen. */}
      {damaged ? (
        <UnreadableBook what="دفتر الديون" testId="damaged-data" />
      ) : (
        <>
          {/* 2. Executive Gradient KPI Hero Card */}
          <section className="qy-debts__hero" aria-label="ملخص الديون">
            <div className="qy-debts__hero-top">
              <div className="qy-debts__hero-main">
                <span className="qy-debts__hero-label">صافي الديون ({curFullName})</span>
                <p className="qy-debts__hero-net" data-testid="debts-hero-net">
                  {/* No sign: the figure stays a figure, and the small word beside it says which way it went. */}
                  {fmt(kpi.netMinor)}
                  <BalanceWord amount={kpi.netMinor} testId="debts-net-word" />
                </p>
                <span className="qy-debts__hero-cur">
                  {currencyFlag(viewCurrency)} {curFullName}
                </span>
              </div>
              <span className="qy-debts__hero-status">
                <span className={`qy-debts__hero-dot ${netStatusDot}`} aria-hidden="true" />
                <span>{netStatusLabel}</span>
              </span>
            </div>

            <div className="qy-debts__hero-grid">
              <button
                type="button"
                className="qy-debts__kpi qy-debts__kpi--btn"
                onClick={() => {
                  setTab('open');
                  setOpenFilter('receivable');
                }}
              >
                <span className="qy-debts__kpi-head">
                  <span>ديون لك (تحصيل)</span>
                  <ArrowDownLeft size={15} color="#86efac" aria-hidden="true" />
                </span>
                <span className="qy-debts__kpi-val">{fmt(kpi.recMinor)}</span>
                <span className="qy-debts__kpi-sub">{kpi.recPartyCount} طرف مفتوح</span>
              </button>

              <button
                type="button"
                className="qy-debts__kpi qy-debts__kpi--btn"
                onClick={() => {
                  setTab('open');
                  setOpenFilter('payable');
                }}
              >
                <span className="qy-debts__kpi-head">
                  <span>ديون عليك (سداد)</span>
                  <ArrowUpRight size={15} color="#fda4af" aria-hidden="true" />
                </span>
                <span className="qy-debts__kpi-val">{fmt(kpi.payMinor)}</span>
                <span className="qy-debts__kpi-sub">{kpi.payPartyCount} طرف مفتوح</span>
              </button>

              {kpi.overdueCount > 0 ? (
                <button
                  type="button"
                  className="qy-debts__kpi qy-debts__kpi--btn"
                  onClick={() => {
                    setTab('open');
                    setOpenFilter('overdue');
                  }}
                >
                  <span className="qy-debts__kpi-head">
                    <span>ديون متأخرة</span>
                    <AlertTriangle size={15} color="#fde68a" aria-hidden="true" />
                  </span>
                  <span className="qy-debts__kpi-val">{fmt(kpi.overdueMinor)}</span>
                  <span className="qy-debts__kpi-sub">{kpi.overdueCount} فاتورة متأخرة</span>
                </button>
              ) : null}

              {kpi.unpaidInstCount > 0 ? (
                <button
                  type="button"
                  className="qy-debts__kpi qy-debts__kpi--btn"
                  onClick={() => setTab('installments')}
                >
                  <span className="qy-debts__kpi-head">
                    <span>أقساط مجدولة</span>
                    <CalendarClock size={15} color="#ddd6fe" aria-hidden="true" />
                  </span>
                  <span className="qy-debts__kpi-val">{fmt(kpi.unpaidInstMinor)}</span>
                  <span className="qy-debts__kpi-sub">{kpi.unpaidInstCount} قسط قادم</span>
                </button>
              ) : null}
            </div>
          </section>

          {/* 3. Primary Add Debt Button + Clear Debts Tools Menu */}
          <div className="qy-debts__quick qy-debts__quick--split">
            <button
              type="button"
              className="qy-debts__qbtn qy-debts__qbtn--primary"
              disabled={damaged}
              data-testid="debts-add-debt"
              onClick={() => setAdding(true)}
            >
              <Plus size={18} aria-hidden="true" />
              <span>إضافة دين</span>
            </button>

            <div className="qy-debts__menu-wrap">
              <button
                type="button"
                className="qy-debts__qbtn qy-debts__qbtn--secondary"
                data-testid="debts-more-menu-btn"
                aria-label="أدوات الديون"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                <span>أدوات الديون</span>
                <ChevronDown size={16} aria-hidden="true" />
              </button>

              {menuOpen ? (
                <>
                  <div
                    className="qy-debts__menu-backdrop"
                    aria-hidden="true"
                    onClick={() => setMenuOpen(false)}
                  />
                  <div
                    className="qy-debts__menu"
                    role="menu"
                    aria-label="أدوات الديون"
                    data-testid="debts-more-menu"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="qy-debts__menu-item"
                      data-testid="debts-menu-installments"
                      onClick={() => {
                        setMenuOpen(false);
                        setTab('installments');
                      }}
                    >
                      <span className="qy-debts__menu-lead">
                        <CalendarClock size={16} aria-hidden="true" />
                        <span>الأقساط المجدولة</span>
                      </span>
                      {kpi.unpaidInstCount > 0 ? (
                        <span className="qy-debts__menu-badge">{kpi.unpaidInstCount}</span>
                      ) : null}
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      className="qy-debts__menu-item"
                      data-testid="debts-menu-archived"
                      onClick={() => {
                        setMenuOpen(false);
                        setTab('parties');
                        setFilter('archived');
                      }}
                    >
                      <span className="qy-debts__menu-lead">
                        <Archive size={16} aria-hidden="true" />
                        <span>المؤرشفون</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      className="qy-debts__menu-item"
                      data-testid="debts-menu-log"
                      onClick={() => {
                        setMenuOpen(false);
                        setTab('log');
                      }}
                    >
                      <span className="qy-debts__menu-lead">
                        <History size={16} aria-hidden="true" />
                        <span>سجل العمليات</span>
                      </span>
                    </button>

                    <div className="qy-debts__menu-sep" aria-hidden="true" />

                    <button
                      type="button"
                      role="menuitem"
                      className="qy-debts__menu-item"
                      data-testid="debts-intelligence-pdf"
                      onClick={() => {
                        setMenuOpen(false);
                        setExportKind('debts_intelligence');
                        setExportOpen(true);
                      }}
                    >
                      <span className="qy-debts__menu-lead">
                        <BarChart3 size={16} aria-hidden="true" />
                        <span>تحليل الديون (PDF)</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      className="qy-debts__menu-item"
                      data-testid="debts-export-open"
                      onClick={() => {
                        setMenuOpen(false);
                        setExportKind('aging');
                        setExportOpen(true);
                      }}
                    >
                      <span className="qy-debts__menu-lead">
                        <FileOutput size={16} aria-hidden="true" />
                        <span>تصدير أعمار الديون</span>
                      </span>
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>

          {savedReceipt !== null ? (
            <div className="qy-debts__saved-bar" role="status" data-testid="debt-saved-receipt-banner">
              <span className="qy-debts__saved-text">
                <CheckCircle2 size={16} aria-hidden="true" />
                <span>{savedReceipt.message}</span>
              </span>
              <span className="qy-debts__saved-actions">
                <button
                  type="button"
                  className="qy-debts__saved-btn"
                  data-testid="open-saved-receipt-image"
                  onClick={() => setReceiptModalOpen(true)}
                >
                  <ImageIcon size={15} aria-hidden="true" />
                  <span>
                    {savedReceipt.data.receiptType === 'debt_receivable' ||
                    savedReceipt.data.receiptType === 'debt_payable'
                      ? 'إرسال الإيصال (صورة)'
                      : 'مشاركة السند (صورة)'}
                  </span>
                </button>
                <button
                  type="button"
                  className="qy-debts__saved-close"
                  aria-label="إغلاق"
                  onClick={() => setSavedReceipt(null)}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </span>
            </div>
          ) : toast !== null ? (
            <p className="qy-debts__toast" role="status">
              {toast}
            </p>
          ) : null}

          {/* 4. Focused Segmented Tabs (Installments only when active/scheduled; Log lives in More menu) */}
          {tab === 'log' ? (
            <div className="qy-debts__subview-bar">
              <span>{S.tabs.log}</span>
              <button type="button" className="qy-debts__subview-back" onClick={() => setTab('parties')}>
                <ArrowRight size={14} aria-hidden="true" />
                <span>العودة إلى {mode === 'personal' ? 'الأشخاص' : S.tabs.parties}</span>
              </button>
            </div>
          ) : (
            <div className="qy-debts__tabs" role="tablist" aria-label={S.title}>
              {(
                [
                  {
                    id: 'parties' as const,
                    label: mode === 'personal' ? 'الأشخاص' : S.tabs.parties,
                    count: activePartiesCount,
                  },
                  { id: 'open' as const, label: 'المفتوحة', count: debts.length },
                  ...(kpi.unpaidInstCount > 0 || tab === 'installments'
                    ? [{ id: 'installments' as const, label: 'الأقساط', count: kpi.unpaidInstCount }]
                    : []),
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
                  <span>{item.label}</span>
                  {item.count > 0 ? <span className="qy-debts__tab-count">({item.count})</span> : null}
                </button>
              ))}
            </div>
          )}

          {/* TAB 1: PARTIES */}
          {tab === 'parties' ? (
            <>
              <div className="qy-debts__toolbar">
                <div className="qy-debts__search-row">
                  <div className="qy-debts__search-wrap">
                    <Search size={16} className="qy-debts__search-ico" aria-hidden="true" />
                    <input
                      className="qy-debts__search"
                      type="text"
                      inputMode="search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={mode === 'personal' ? 'ابحث باسم الشخص أو رقمه...' : S.search}
                      aria-label={S.searchLabel}
                    />
                    {query !== '' ? (
                      <button
                        type="button"
                        className="qy-debts__search-clear"
                        aria-label="مسح البحث"
                        onClick={() => setQuery('')}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    className="qy-debts__filter-toggle"
                    data-testid="debts-filter-toggle"
                    data-active={filter !== 'all' || sortBy !== 'balanceDesc' ? 'true' : undefined}
                    aria-expanded={filtersOpen}
                    onClick={() => setFiltersOpen((prev) => !prev)}
                  >
                    <SlidersHorizontal size={15} aria-hidden="true" />
                    <span>فلتر</span>
                    {filter !== 'all' || sortBy !== 'balanceDesc' ? (
                      <span className="qy-debts__filter-dot" aria-hidden="true" />
                    ) : null}
                  </button>
                </div>

                {filter !== 'all' && !filtersOpen ? (
                  <button
                    type="button"
                    className="qy-debts__active-filter"
                    data-testid="debts-active-filter-chip"
                    onClick={() => setFilter('all')}
                    aria-label="إزالة التصفية الحالية"
                  >
                    <span>تصفية: {activeFilters.find((f) => f.id === filter)?.label ?? filter}</span>
                    <X size={13} aria-hidden="true" />
                  </button>
                ) : null}

                {filtersOpen ? (
                  <div className="qy-debts__filter-panel" data-testid="debts-filter-panel">
                    <div className="qy-debts__filter-panel-row">
                      <span className="qy-debts__filter-panel-label">تصفية القائمة</span>
                      {filter !== 'all' || sortBy !== 'balanceDesc' ? (
                        <button
                          type="button"
                          className="qy-debts__filter-reset"
                          onClick={() => {
                            setFilter('all');
                            setSortBy('balanceDesc');
                          }}
                        >
                          إعادة ضبط
                        </button>
                      ) : null}
                    </div>

                    <div
                      className="qy-debts__filters qy-debts__filters--wrap"
                      role="group"
                      aria-label="تصفية الأطراف"
                    >
                      {activeFilters.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="qy-debts__filter-btn"
                          aria-selected={filter === item.id}
                          data-danger={item.danger ? 'true' : undefined}
                          onClick={() => setFilter(item.id)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>

                    <div className="qy-debts__filter-panel-row">
                      <span className="qy-debts__filter-panel-label">الترتيب</span>
                      <select
                        className="qy-debts__sort"
                        aria-label="ترتيب القائمة"
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as SortMode)}
                      >
                        <option value="balanceDesc">الأعلى رصيداً</option>
                        <option value="overdueFirst">المتأخرون أولاً</option>
                        <option value="nameAsc">الاسم (أ–ي)</option>
                      </select>
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="qy-debts__list-card">
                {visible.length === 0 ? (
                  damaged ? null : (
                    <p className="qy-debts__empty">
                      {parties.length === 0 ? S.emptyParties : S.emptyFiltered}
                    </p>
                  )
                ) : (
                  visible.map((party) => {
                    const partyBalancesList = balances.get(party.id) ?? [];
                    const limitState =
                      mode === 'business' ? creditLimitState(partyBalancesList, limits[party.id]) : 'none';
                    const isOverdueParty = kpi.overduePartyIds.has(party.id);
                    const receivables = partyBalancesList.filter(
                      (r) => r.side === 'RECEIVABLE' && r.balance > 0,
                    );
                    const waHref =
                      receivables.length > 0
                        ? (() => {
                            const text = buildReminderMessage({
                              mode,
                              partyName: party.name,
                              businessName: business.name,
                              receivables: receivables.map((r) => ({
                                currency: r.currency,
                                amountMinor: r.balance,
                              })),
                              overdueCount: isOverdueParty ? 1 : 0,
                            });
                            return party.phone !== null && party.phone.trim() !== ''
                              ? whatsappPhoneLink(party.phone, text)
                              : whatsappLink(text);
                          })()
                        : null;

                    const metaParts: string[] = [];
                    if (mode === 'business' && party.isCustomer) metaParts.push(S.customerTag);
                    if (mode === 'business' && party.isSupplier) metaParts.push(S.supplierTag);
                    if (party.phone !== null && party.phone.trim() !== '') metaParts.push(party.phone.trim());
                    if (party.archivedAt !== null) metaParts.push(S.archivedTag);

                    const avatarTone =
                      isOverdueParty || limitState === 'exceeded'
                        ? 'qy-debts__avatar--danger'
                        : party.isCustomer
                          ? 'qy-debts__avatar--purple'
                          : 'qy-debts__avatar--navy';

                    return (
                      <div key={party.id} className="qy-debts__row" data-testid="party-row">
                        <button
                          type="button"
                          className="qy-debts__row-hit"
                          onClick={() => onOpenParty(party.id)}
                        >
                          <span className={`qy-debts__avatar ${avatarTone}`} aria-hidden="true">
                            {initialsOf(party.name)}
                          </span>
                          <span className="qy-debts__rowmain">
                            <span className="qy-debts__name">{party.name}</span>
                            <span className="qy-debts__meta">
                              {metaParts.join(' · ')}
                              {isOverdueParty ? (
                                <span className="qy-debts__meta-alert">
                                  {metaParts.length > 0 ? ' · ' : ''}متأخر السداد
                                </span>
                              ) : null}
                              {limitState === 'exceeded' ? (
                                <span className="qy-debts__meta-alert"> · تجاوز الحد الائتماني</span>
                              ) : limitState === 'near' ? (
                                <span> · قرب الحد الائتماني</span>
                              ) : null}
                            </span>
                          </span>
                        </button>

                        <div className="qy-debts__row-end">
                          <span className="qy-debts__amounts">
                            {partyBalancesList.length === 0 ? (
                              <span className="qy-caption">{S.noBalance}</span>
                            ) : (
                              partyBalancesList.map((row) => (
                                <span
                                  key={row.side + row.currency}
                                  className={
                                    directionOf(row.side, row.balance) === 'owedToYou'
                                      ? 'qy-debts__money qy-debts__money-in'
                                      : 'qy-debts__money qy-debts__money-out'
                                  }
                                  data-testid="party-balance"
                                >
                                  {/* The word comes from the account and its figure together: the ledger reports a
                                      payable balance as a positive number too, so the sign alone called a debt the shop
                                      owes «لك عنده». */}
                                  <span className="qy-caption">
                                    {directionOf(row.side, row.balance) === 'settled'
                                      ? S.stateSettled
                                      : directionOf(row.side, row.balance) === 'owedToYou'
                                        ? S.owedToYou
                                        : S.owedByYou}
                                  </span>
                                  <span className="qy-debts__money-val">
                                    {hidden
                                      ? MASK
                                      : formatDisplayIn(row.currency, Math.abs(row.balance) as Minor)}{' '}
                                    {currencyLabel(row.currency)}
                                  </span>
                                </span>
                              ))
                            )}
                          </span>

                          {waHref !== null ? (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noreferrer"
                              className="qy-debts__wa-ico"
                              aria-label={`تذكير واتساب إلى ${party.name}`}
                              title="تذكير واتساب"
                            >
                              <MessageCircle size={16} aria-hidden="true" />
                            </a>
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : null}

          {/* TAB 2: OPEN DEBTS */}
          {tab === 'open' ? (
            <OpenDebtsView
              debts={debts}
              parties={parties}
              damaged={damaged}
              mode={mode}
              businessName={business.name}
              hidden={hidden}
              filter={openFilter}
              onFilterChange={setOpenFilter}
              onOpenParty={onOpenParty}
            />
          ) : null}

          {/* TAB 3: INSTALLMENTS OVERVIEW */}
          {tab === 'installments' ? (
            <AllInstallmentsView
              installments={installments}
              parties={parties}
              today={today}
              mode={mode}
              businessName={business.name}
              hidden={hidden}
              onOpenParty={onOpenParty}
              onPaid={(entry, party) => {
                setToast(null);
                const remainingMinor =
                  partyBalances(entriesStore.get(), entry.partyId).find(
                    (row) => row.side === entry.side && row.currency === entry.currency,
                  )?.balance ?? (0 as Minor);
                setSavedReceipt({
                  message: `تم تسجيل سداد القسط في الدفتر — ${party?.name ?? 'الطرف'}.`,
                  data: {
                    receiptType: entry.side === 'RECEIVABLE' ? 'receipt' : 'voucher',
                    businessName: business.name,
                    partyName: party?.name ?? 'طرف',
                    partyPhone: party?.phone ?? null,
                    reference: entry.reference,
                    dateIso: entry.entryDate,
                    dueDateIso: null,
                    paidMinor: entry.amountMinor,
                    remainingMinor,
                    currency: entry.currency,
                    note: entry.description,
                  },
                });
              }}
              onError={(msg) => showToast(msg)}
            />
          ) : null}

          {/* TAB 4: AUDIT LOG */}
          {tab === 'log' ? <LogView /> : null}
        </>
      )}

      {/* MODAL: ADD DEBT (with inline new person + optional phone) */}
      {adding ? (
        <div
          className="qy-debts__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="إضافة دين"
          onClick={() => setAdding(false)}
        >
          <div className="qy-debts__panel" onClick={(e) => e.stopPropagation()}>
            <AddDebtForm
              mode={mode}
              parties={parties}
              defaultCurrency={viewCurrency}
              onClose={() => setAdding(false)}
              onSaved={(entry, party) => {
                setAdding(false);
                setPickedCurrency(entry.currency);
                if (tab === 'log') setTab('parties');
                setToast(null);
                const remainingMinor =
                  partyBalances(entriesStore.get(), entry.partyId).find(
                    (row) => row.side === entry.side && row.currency === entry.currency,
                  )?.balance ?? (0 as Minor);
                setSavedReceipt({
                  message:
                    entry.type === 'PAYMENT'
                      ? `تم تسجيل السداد بنجاح — ${party.name}.`
                      : `تم تسجيل الدين بنجاح — ${party.name}.`,
                  data: {
                    receiptType:
                      entry.type === 'PAYMENT'
                        ? entry.side === 'RECEIVABLE'
                          ? 'receipt'
                          : 'voucher'
                        : entry.side === 'RECEIVABLE'
                          ? 'debt_receivable'
                          : 'debt_payable',
                    businessName: business.name,
                    partyName: party.name,
                    partyPhone: party.phone,
                    reference: entry.reference,
                    dateIso: entry.entryDate,
                    dueDateIso: entry.dueDate,
                    paidMinor: entry.amountMinor,
                    remainingMinor,
                    currency: entry.currency,
                    note: entry.description,
                  },
                });
              }}
            />
          </div>
        </div>
      ) : null}

      {/* MODAL: UNIFIED EXPORT SHEET */}
      <UnifiedExportSheet
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        initialKind={exportKind}
        initialCurrency={viewCurrency}
      />

      {/* MODAL: DEBT / PAYMENT RECEIPT IMAGE */}
      <ReceiptShareModal
        open={receiptModalOpen}
        data={savedReceipt?.data ?? null}
        onClose={() => setReceiptModalOpen(false)}
      />
    </section>
  );
}

function OpenDebtsView({
  debts,
  parties,
  damaged,
  mode,
  businessName,
  hidden,
  filter,
  onFilterChange,
  onOpenParty,
}: {
  readonly debts: readonly OpenDebt[];
  readonly parties: readonly Party[];
  readonly damaged: boolean;
  readonly mode: Mode;
  readonly businessName: string;
  readonly hidden: boolean;
  readonly filter: OpenDebtFilter;
  readonly onFilterChange: (next: OpenDebtFilter) => void;
  readonly onOpenParty: (partyId: string) => void;
}) {
  const filtered = useMemo(() => {
    return debts.filter((debt) => {
      if (filter === 'overdue') return debt.overdue;
      if (filter === 'receivable') return debt.entry.side === 'RECEIVABLE';
      if (filter === 'payable') return debt.entry.side === 'PAYABLE';
      return true;
    });
  }, [debts, filter]);

  return (
    <div className="qy-debts__toolbar">
      <div className="qy-debts__filters" role="group" aria-label="تصفية الديون المفتوحة">
        {(
          [
            { id: 'all', label: `الكل (${debts.length})` },
            {
              id: 'overdue',
              label: `متأخر (${debts.filter((d) => d.overdue).length})`,
              danger: true,
            },
            { id: 'receivable', label: 'ديون لك' },
            { id: 'payable', label: 'ديون عليك' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            className="qy-debts__filter-btn"
            aria-pressed={filter === item.id}
            data-danger={'danger' in item && item.danger ? 'true' : undefined}
            onClick={() => onFilterChange(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="qy-debts__list-card">
        {filtered.length === 0 ? (
          damaged ? null : (
            <p className="qy-debts__empty">
              {debts.length === 0 ? S.emptyOpenDebts : 'لا توجد ديون مفتوحة ضمن هذا الفلتر.'}
            </p>
          )
        ) : (
          filtered.map((debt) => {
            const party = parties.find((candidate) => candidate.id === debt.entry.partyId);
            const partyName = party?.name ?? debt.entry.partyId;
            const reminderText =
              debt.entry.side === 'RECEIVABLE'
                ? buildReminderMessage({
                    mode,
                    partyName,
                    businessName,
                    receivables: [{ currency: debt.entry.currency, amountMinor: debt.remaining }],
                    overdueCount: debt.overdue ? 1 : 0,
                  })
                : null;
            const reminderHref =
              reminderText !== null
                ? party?.phone !== null && party?.phone !== undefined && party.phone.trim() !== ''
                  ? whatsappPhoneLink(party.phone, reminderText)
                  : whatsappLink(reminderText)
                : null;

            const sideLabel = debt.entry.side === 'RECEIVABLE' ? 'دين لك' : 'دين عليك';
            const metaParts = [sideLabel, formatDay(debt.entry.entryDate), `${debt.ageDays} ${S.ageDays}`];
            if (debt.entry.dueDate !== null) {
              metaParts.push(`${S.dueOn} ${formatDay(debt.entry.dueDate)}`);
            }

            return (
              <div key={debt.entry.id} className="qy-debts__row" data-testid="open-debt-row">
                <button
                  type="button"
                  className="qy-debts__row-hit"
                  onClick={() => onOpenParty(debt.entry.partyId)}
                >
                  <span
                    className={`qy-debts__avatar ${
                      debt.overdue
                        ? 'qy-debts__avatar--danger'
                        : debt.entry.side === 'RECEIVABLE'
                          ? 'qy-debts__avatar--ok'
                          : 'qy-debts__avatar--navy'
                    }`}
                    aria-hidden="true"
                  >
                    {debt.overdue ? (
                      <AlertTriangle size={17} />
                    ) : debt.entry.side === 'RECEIVABLE' ? (
                      <ArrowDownLeft size={17} />
                    ) : (
                      <ArrowUpRight size={17} />
                    )}
                  </span>
                  <span className="qy-debts__rowmain">
                    <span className="qy-debts__name">{partyName}</span>
                    <span className="qy-debts__meta">
                      {metaParts.join(' · ')}
                      {debt.overdue ? <span className="qy-debts__meta-alert"> · {S.overdue}</span> : null}
                    </span>
                  </span>
                </button>

                <div className="qy-debts__row-end">
                  <span
                    className={
                      debt.entry.side === 'RECEIVABLE'
                        ? 'qy-debts__money qy-debts__money-in'
                        : 'qy-debts__money qy-debts__money-out'
                    }
                  >
                    <span className="qy-caption">{S.debtRemaining}</span>
                    <span className="qy-debts__money-val">
                      {hidden ? MASK : formatDisplayIn(debt.entry.currency, debt.remaining)}{' '}
                      {currencyLabel(debt.entry.currency)}
                    </span>
                  </span>

                  {reminderHref !== null ? (
                    <a
                      href={reminderHref}
                      target="_blank"
                      rel="noreferrer"
                      className="qy-debts__wa-ico"
                      data-testid={'open-debt-remind-' + debt.entry.id}
                      aria-label={`إرسال تذكير واتساب إلى ${partyName}`}
                      title="تذكير واتساب"
                    >
                      <MessageCircle size={16} aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function AllInstallmentsView({
  installments,
  parties,
  today,
  mode,
  businessName,
  hidden,
  onOpenParty,
  onPaid,
  onError,
}: {
  readonly installments: readonly DebtInstallment[];
  readonly parties: readonly Party[];
  readonly today: string;
  readonly mode: Mode;
  readonly businessName: string;
  readonly hidden: boolean;
  readonly onOpenParty: (partyId: string) => void;
  readonly onPaid: (entry: LedgerEntry, party: Party | undefined) => void;
  readonly onError: (message: string) => void;
}) {
  const [status, setStatus] = useState<'pending' | 'paid'>('pending');
  const [payingId, setPayingId] = useState<string | null>(null);

  const rows = useMemo(() => {
    return installments
      .filter((i) => (status === 'pending' ? i.paidAtIso === null : i.paidAtIso !== null))
      .slice()
      .sort((a, b) => a.dueDateIso.localeCompare(b.dueDateIso));
  }, [installments, status]);

  const pendingCount = installments.filter((i) => i.paidAtIso === null).length;
  const paidCount = installments.length - pendingCount;

  return (
    <div className="qy-debts__toolbar">
      <div className="qy-debts__filters" role="group" aria-label="حالة الأقساط">
        <button
          type="button"
          className="qy-debts__filter-btn"
          aria-pressed={status === 'pending'}
          onClick={() => setStatus('pending')}
        >
          القادمة والمتأخرة ({pendingCount})
        </button>
        <button
          type="button"
          className="qy-debts__filter-btn"
          aria-pressed={status === 'paid'}
          onClick={() => setStatus('paid')}
        >
          المسددة ({paidCount})
        </button>
      </div>

      <div className="qy-debts__list-card">
        {rows.length === 0 ? (
          <p className="qy-debts__empty">
            {status === 'pending'
              ? 'لا توجد أقساط قادمة حالياً. يمكنك جدولة أقساط من داخل صفحة أي طرف.'
              : 'لا توجد أقساط مسددة بعد.'}
          </p>
        ) : (
          rows.map((inst) => {
            const party = parties.find((p) => p.id === inst.partyId);
            const partyName = party?.name ?? 'طرف';
            const isLate = inst.paidAtIso === null && inst.dueDateIso < today;
            const waText =
              inst.paidAtIso === null && inst.side === 'RECEIVABLE'
                ? buildReminderMessage({
                    mode,
                    partyName,
                    businessName,
                    receivables: [{ currency: inst.currency, amountMinor: inst.amountMinor }],
                    overdueCount: isLate ? 1 : 0,
                  })
                : null;
            const waHref =
              waText !== null
                ? party?.phone !== null && party?.phone !== undefined && party.phone.trim() !== ''
                  ? whatsappPhoneLink(party.phone, waText)
                  : whatsappLink(waText)
                : null;

            return (
              <div key={inst.id} className="qy-debts__row">
                <button type="button" className="qy-debts__row-hit" onClick={() => onOpenParty(inst.partyId)}>
                  <span
                    className={`qy-debts__avatar ${
                      inst.paidAtIso !== null
                        ? 'qy-debts__avatar--ok'
                        : isLate
                          ? 'qy-debts__avatar--danger'
                          : 'qy-debts__avatar--purple'
                    }`}
                    aria-hidden="true"
                  >
                    {inst.paidAtIso !== null ? <CheckCircle2 size={17} /> : <CalendarClock size={17} />}
                  </span>
                  <span className="qy-debts__rowmain">
                    <span className="qy-debts__name">{partyName}</span>
                    <span className="qy-debts__meta">
                      قسط {inst.index} من {inst.totalCount} · {inst.side === 'RECEIVABLE' ? 'تحصيل' : 'سداد'}{' '}
                      · {formatDay(inst.dueDateIso)}
                      {isLate ? <span className="qy-debts__meta-alert"> · متأخر</span> : null}
                      {inst.paidAtIso !== null ? ` · سُدّد في ${formatDay(inst.paidAtIso)}` : ''}
                    </span>
                  </span>
                </button>

                <div className="qy-debts__row-end">
                  <span className="qy-debts__money">
                    <span className="qy-debts__money-val">
                      {hidden ? MASK : formatDisplayIn(inst.currency, inst.amountMinor)}{' '}
                      {currencyLabel(inst.currency)}
                    </span>
                  </span>

                  {inst.paidAtIso === null ? (
                    <button
                      type="button"
                      className="qy-debts__pay-btn"
                      disabled={payingId === inst.id}
                      onClick={() => {
                        if (payingId !== null) return;
                        setPayingId(inst.id);
                        void payInstallment(inst, today).then((res) => {
                          setPayingId(null);
                          if (!res.ok) {
                            onError(res.reason);
                            return;
                          }
                          onPaid(res.entry, party);
                        });
                      }}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      <span>{payingId === inst.id ? 'جارٍ…' : 'تسديد'}</span>
                    </button>
                  ) : null}

                  {waHref !== null ? (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noreferrer"
                      className="qy-debts__wa-ico"
                      aria-label={`تذكير واتساب إلى ${partyName}`}
                    >
                      <MessageCircle size={15} aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function LogView() {
  const rows = useStored(auditStore);
  const [broken, setBroken] = useState<number | null>(null);

  return (
    <div className="qy-debts__toolbar">
      <div className="qy-debts__list-card" style={{ padding: '14px' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <strong style={{ fontSize: '0.9rem', color: '#1e3a5f' }}>سجل القيود وسلامة السلسلة</strong>
            <span className="qy-debts__meta">{S.logHint}</span>
          </div>
          <button
            type="button"
            className="qy-debts__pay-btn"
            onClick={() => {
              void firstBroken(rows).then(setBroken);
            }}
          >
            <ShieldCheck size={15} aria-hidden="true" />
            <span>{S.logChainOk}</span>
          </button>
        </div>

        {broken === null ? null : (
          <p
            className={broken === -1 ? 'qy-debts__ok' : 'qy-debts__refusal'}
            data-testid="chain-state"
            style={{ margin: '10px 0 0' }}
          >
            {broken === -1 ? S.logChainOk : S.logChainBroken + ' ' + String(broken + 1)}
          </p>
        )}
      </div>

      <div className="qy-debts__list-card">
        {rows.length === 0 ? (
          <p className="qy-debts__empty">{S.emptyLog}</p>
        ) : (
          <div className="qy-debts__log">
            {rows
              .slice()
              .reverse()
              .map((row) => (
                <div key={row.seq} className="qy-debts__logrow">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <strong style={{ color: '#1e3a5f' }}>
                      #{String(row.seq)} · {AUDIT_ACTION_LABELS[row.action] ?? row.action}
                    </strong>
                    <span className="qy-debts__meta">
                      {row.entityType} <code>{row.entityId.slice(0, 8)}</code>
                    </span>
                  </div>
                  <span className="qy-debts__meta">{new Date(row.at).toLocaleString('ar-EG')}</span>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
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
