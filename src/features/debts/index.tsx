import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  FileOutput,
  MessageCircle,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useRouter } from '../../app/router';
import { UnifiedExportSheet } from '../../components/report/UnifiedExportSheet';
import { addAmounts, minor, subtractAmounts, type Minor, formatDisplayIn } from '../../domain/money';
import { balanceDirection } from './format';
import type { Mode, Party } from '../../domain/types';
import { todayIso } from '../../lib/dates';
import { privacyStore } from '../../lib/privacy';
import { whatsappLink, whatsappPhoneLink } from '../../lib/share';
import { currencyFlag, fullCurrencyName } from '../cashbook/flags';
import { consumePendingDebtsFilter } from '../home/dashboardHelpers';
import { businessStore, prefsStore } from '../settings/store';
import { firstBroken } from './audit';
import { EntryView } from './EntryView';
import { currencyLabel, formatDay } from './format';
import { installmentsStore, markInstallmentPaid, type DebtInstallment } from './installments';
import { PartyView } from './PartyView';
import { balancesByParty, openDebts, searchParties, type OpenDebt } from './selectors';
import { allocationsStore, auditStore, entriesStore, partiesStore } from './store';
import { REFUSALS, S, type RefusalCode } from './strings';
import { BalanceWord } from '../../components/BalanceWord';
import { UnreadableBook } from '../../components/UnreadableBook';
import { useStored } from './useStored';
import { buildReminderMessage, creditLimitsStore, creditLimitState } from './whatsapp';
import { addParty } from './write';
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
  const [exportOpen, setExportOpen] = useState(false);
  const [exportKind, setExportKind] = useState<'aging' | 'debts_intelligence'>('aging');
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string): void => {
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
            data-testid="debts-export-open"
            aria-label="تصدير التقارير"
            title="تصدير التقارير"
            onClick={() => {
              setExportKind('aging');
              setExportOpen(true);
            }}
          >
            <FileOutput size={18} aria-hidden="true" />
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
            </div>
          </section>

          {/* 3. Clean 2-Button Quick Actions Row */}
          <div className="qy-debts__quick">
            <button
              type="button"
              className="qy-debts__qbtn qy-debts__qbtn--primary"
              disabled={damaged}
              onClick={() => setAdding(true)}
            >
              <Plus size={18} aria-hidden="true" />
              <span>{mode === 'personal' ? 'إضافة شخص' : S.addParty}</span>
            </button>
            <button
              type="button"
              className="qy-debts__qbtn qy-debts__qbtn--secondary"
              data-testid="debts-intelligence-pdf"
              onClick={() => {
                setExportKind('debts_intelligence');
                setExportOpen(true);
              }}
            >
              <BarChart3 size={17} aria-hidden="true" />
              <span>تحليل الديون (PDF)</span>
            </button>
          </div>

          {toast !== null ? (
            <p className="qy-debts__toast" role="status">
              {toast}
            </p>
          ) : null}

          {/* 4. Single-Row Segmented Tabs */}
          <div className="qy-debts__tabs" role="tablist" aria-label={S.title}>
            {(
              [
                {
                  id: 'parties',
                  label: mode === 'personal' ? 'الأشخاص' : S.tabs.parties,
                  count: activePartiesCount,
                },
                { id: 'open', label: 'المفتوحة', count: debts.length },
                { id: 'installments', label: 'الأقساط', count: kpi.unpaidInstCount },
                { id: 'log', label: S.tabs.log, count: null },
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
                {item.count !== null && item.count > 0 ? (
                  <span className="qy-debts__tab-count">({item.count})</span>
                ) : null}
              </button>
            ))}
          </div>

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

                <div className="qy-debts__filters" role="group" aria-label="تصفية الأطراف">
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
                                    row.balance >= 0
                                      ? 'qy-debts__money qy-debts__money-in'
                                      : 'qy-debts__money qy-debts__money-out'
                                  }
                                  data-testid="party-balance"
                                >
                                  {/* The words follow the sign of the balance, not the side of the entry that made it: a
                                      payment in another currency leaves a negative line, and calling that «لك عنده»
                                      says the opposite of the figure beside it. */}
                                  <span className="qy-caption">
                                    {balanceDirection(row.balance) === 'settled'
                                      ? S.stateSettled
                                      : balanceDirection(row.balance) === 'owedToYou'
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
              onPaid={() => showToast('تم تسجيل سداد القسط بنجاح.')}
            />
          ) : null}

          {/* TAB 4: AUDIT LOG */}
          {tab === 'log' ? <LogView /> : null}
        </>
      )}

      {/* MODAL: ADD PARTY */}
      {adding ? (
        <div
          className="qy-debts__sheet"
          role="dialog"
          aria-modal="true"
          aria-label={mode === 'personal' ? 'إضافة شخص' : S.addParty}
          onClick={() => setAdding(false)}
        >
          <div className="qy-debts__panel" onClick={(e) => e.stopPropagation()}>
            <AddPartyForm
              mode={mode}
              onClose={() => setAdding(false)}
              onSaved={(party) => {
                setAdding(false);
                onOpenParty(party.id);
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
}: {
  readonly installments: readonly DebtInstallment[];
  readonly parties: readonly Party[];
  readonly today: string;
  readonly mode: Mode;
  readonly businessName: string;
  readonly hidden: boolean;
  readonly onOpenParty: (partyId: string) => void;
  readonly onPaid: () => void;
}) {
  const [status, setStatus] = useState<'pending' | 'paid'>('pending');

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
                      onClick={() => {
                        markInstallmentPaid(inst.id, today);
                        onPaid();
                      }}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      <span>تسديد</span>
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

function AddPartyForm({
  mode,
  onClose,
  onSaved,
}: {
  readonly mode: Mode;
  readonly onClose: () => void;
  readonly onSaved: (party: Party) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [isCustomer, setIsCustomer] = useState(true);
  const [isSupplier, setIsSupplier] = useState(mode === 'personal');
  const [refusal, setRefusal] = useState<RefusalCode | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setBusy(true);
    const result = await addParty({
      name,
      phone,
      isCustomer: mode === 'personal' ? true : isCustomer,
      isSupplier: mode === 'personal' ? true : isSupplier,
    });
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
      className="qy-stack"
      data-testid="party-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="qy-debts__sheethead">
        <h3>{mode === 'personal' ? 'إضافة شخص' : S.addParty}</h3>
        <button type="button" className="qy-debts__icon-btn" aria-label="إغلاق" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </button>
      </div>

      <p className="qy-debts__meta" style={{ margin: 0 }}>
        {mode === 'personal'
          ? 'أضف اسمه ورقم جواله (اختياري) لتسجيل الديون المتبادلة وتذكيره عبر واتساب.'
          : S.addPartyHint}
      </p>

      <label className="qy-debts__field">
        <span className="qy-label">{S.name}</span>
        <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" autoFocus />
      </label>

      <label className="qy-debts__field">
        <span className="qy-label">{S.phone}</span>
        <input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" dir="ltr" />
      </label>

      {mode === 'business' ? (
        <div className="qy-stack" style={{ gap: 4 }}>
          <label className="qy-debts__check">
            <input
              type="checkbox"
              checked={isCustomer}
              onChange={(event) => setIsCustomer(event.target.checked)}
            />
            <span>{S.roleCustomer}</span>
          </label>
          <label className="qy-debts__check">
            <input
              type="checkbox"
              checked={isSupplier}
              onChange={(event) => setIsSupplier(event.target.checked)}
            />
            <span>{S.roleSupplier}</span>
          </label>
        </div>
      ) : null}

      {refusal === null ? null : (
        <p className="qy-debts__refusal" role="alert" data-testid="refusal">
          {REFUSALS[refusal]}
        </p>
      )}

      <div className="qy-debts__actions">
        <button type="submit" className="qy-btn qy-btn--primary" disabled={busy} style={{ flex: 1 }}>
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
