/**
 * SmartSearchModal ("بحث ذكي") — Full-App Financial Search & Quick Analytics Sheet.
 *
 * Features:
 *  - Instant forgiving Arabic & numeric search across Cashbook, Debts, Parties, Budgets,
 *    Installments, Currency Exchanges, Recurring Templates, and Custom Reminders.
 *  - Organized single-row segmented Scope Bar with live match counts (no awkward wrapping).
 *  - Quick Timeframe strip (الكل · اليوم · 7 أيام · هذا الشهر · متأخر) + collapsible Advanced Filters
 *    (Currency, Category, Direction, Sort, Min/Max amount).
 *  - Discovery Home (when idle): Recent Searches + 6 live 1-tap Smart Presets with real counts.
 *  - Live Per-Currency Financial Totals Bar (exact Minor integer math, Privacy-Mode aware).
 *  - 1-tap CSV Export of filtered results + 1-tap WhatsApp reminder directly on open receivables.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  CalendarClock,
  ChevronDown,
  Clock,
  Download,
  History,
  MessageCircle,
  PieChart,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { formatDisplayIn } from '../../domain/money';
import type { Budget, CashItem, LedgerEntry, Mode, Party } from '../../domain/types';
import { saveBytes } from '../../lib/download';
import type { CustomReminder } from '../../lib/reminders';
import { whatsappLink, whatsappPhoneLink } from '../../lib/share';
import type { CurrencyExchange } from '../cashbook/exchange';
import type { RecurringTemplate } from '../cashbook/extras';
import { fullCurrencyName } from '../cashbook/flags';
import type { DebtInstallment } from '../debts/installments';
import type { OpenDebt } from '../debts/selectors';
import { buildReminderMessage } from '../debts/whatsapp';
import { setPendingDebtsFilter } from './dashboardHelpers';
import {
  buildSearchCsv,
  clearRecentSearches,
  computeQuickPresetCounts,
  countAdvancedFilters,
  DEFAULT_SMART_SEARCH_QUERY,
  executeSmartSearch,
  getDateRangeError,
  hasActiveSearchFilters,
  normalizeSearchText,
  readRecentSearches,
  saveRecentSearch,
  type SmartHit,
  type SmartSearchFlow,
  type SmartSearchQuery,
  type SmartSearchScope,
  type SmartSearchSort,
  type SmartSearchTimeframe,
} from './smartSearchEngine';
import './smartSearch.css';

const MASK = '•••••';

export interface SmartSearchModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onNavigate: (route: '/cashbook' | '/debts' | '/budgets' | '/settings') => void;
  readonly onNotify?: (message: string) => void;
  readonly today: string;
  readonly mode: Mode;
  readonly businessName: string;
  readonly hidden: boolean;
  readonly currencyOptions: readonly string[];
  readonly existingCategories: readonly string[];
  readonly cashItems: readonly CashItem[];
  readonly parties: readonly Party[];
  readonly entries: readonly LedgerEntry[];
  readonly openDebts: readonly OpenDebt[];
  readonly budgets: readonly Budget[];
  readonly installments: readonly DebtInstallment[];
  readonly exchanges: readonly CurrencyExchange[];
  readonly templates: readonly RecurringTemplate[];
  readonly customReminders: readonly CustomReminder[];
}

const SCOPES: readonly { readonly id: SmartSearchScope; readonly label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'cash', label: 'الصندوق' },
  { id: 'debts', label: 'الديون' },
  { id: 'budgets', label: 'الميزانية' },
  { id: 'more', label: 'المزيد' },
];

const TIMEFRAMES: readonly {
  readonly id: SmartSearchTimeframe;
  readonly label: string;
  readonly danger?: boolean;
}[] = [
  { id: 'all', label: 'الكل' },
  { id: 'today', label: 'اليوم' },
  { id: 'week', label: '7 أيام' },
  { id: 'month', label: 'الشهر' },
  { id: 'overdue', label: 'متأخر', danger: true },
];

function HitIcon({ hit }: { readonly hit: SmartHit }) {
  if (hit.entity === 'cash') {
    return hit.flow === 'INCOME' ? (
      <ArrowDownLeft size={15} aria-hidden="true" />
    ) : (
      <ArrowUpRight size={15} aria-hidden="true" />
    );
  }
  if (hit.entity === 'debt') return <Wallet size={15} aria-hidden="true" />;
  if (hit.entity === 'party') return <Users size={15} aria-hidden="true" />;
  if (hit.entity === 'budget') return <PieChart size={15} aria-hidden="true" />;
  if (hit.entity === 'installment') return <CalendarClock size={15} aria-hidden="true" />;
  if (hit.entity === 'exchange') return <ArrowLeftRight size={15} aria-hidden="true" />;
  if (hit.entity === 'recurring') return <RefreshCw size={15} aria-hidden="true" />;
  return <Bell size={15} aria-hidden="true" />;
}

/** Highlights simple exact substring match cleanly without innerHTML or XSS risk. */
function HighlightedText({ text, query }: { readonly text: string; readonly query: string }) {
  const trimmed = query.trim();
  if (trimmed.length < 2) return <>{text}</>;
  const normText = normalizeSearchText(text);
  const normQuery = normalizeSearchText(trimmed);
  const idx = normText.indexOf(normQuery);
  if (idx === -1 || normText.length !== text.length) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="qy-ss__mark">{text.slice(idx, idx + normQuery.length)}</mark>
      {text.slice(idx + normQuery.length)}
    </>
  );
}

export function SmartSearchModal(props: SmartSearchModalProps) {
  const {
    open,
    onClose,
    onNavigate,
    onNotify,
    today,
    mode,
    businessName,
    hidden,
    currencyOptions,
    existingCategories,
    cashItems,
    parties,
    entries,
    openDebts,
    budgets,
    installments,
    exchanges,
    templates,
    customReminders,
  } = props;

  const [state, setState] = useState<SmartSearchQuery>(DEFAULT_SMART_SEARCH_QUERY);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [draftAdv, setDraftAdv] = useState<
    Pick<SmartSearchQuery, 'currency' | 'category' | 'flow' | 'sort' | 'minAmountText' | 'maxAmountText'>
  >({
    currency: DEFAULT_SMART_SEARCH_QUERY.currency,
    category: DEFAULT_SMART_SEARCH_QUERY.category,
    flow: DEFAULT_SMART_SEARCH_QUERY.flow,
    sort: DEFAULT_SMART_SEARCH_QUERY.sort,
    minAmountText: DEFAULT_SMART_SEARCH_QUERY.minAmountText,
    maxAmountText: DEFAULT_SMART_SEARCH_QUERY.maxAmountText,
  });
  const [recent, setRecent] = useState<readonly string[]>(() => readRecentSearches());
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync recent searches and focus input whenever modal opens
  useEffect(() => {
    if (!open) return;
    setRecent(readRecentSearches());
    setAdvancedOpen(false);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [open]);

  // Close filter drawer first (if open), otherwise close modal on Escape key
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (advancedOpen) {
          setAdvancedOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, advancedOpen, onClose]);

  const searchData = useMemo(
    () => ({
      today,
      cashItems,
      parties,
      entries,
      openDebts,
      budgets,
      installments,
      exchanges,
      templates,
      customReminders,
    }),
    [
      today,
      cashItems,
      parties,
      entries,
      openDebts,
      budgets,
      installments,
      exchanges,
      templates,
      customReminders,
    ],
  );

  const result = useMemo(() => executeSmartSearch(state, searchData, 80), [state, searchData]);
  const presetCounts = useMemo(() => computeQuickPresetCounts(searchData), [searchData]);
  const candidateState = useMemo<SmartSearchQuery>(() => ({ ...state, ...draftAdv }), [state, draftAdv]);
  const draftPreview = useMemo(
    () => (advancedOpen ? executeSmartSearch(candidateState, searchData, 1) : null),
    [advancedOpen, candidateState, searchData],
  );
  const activeFilterCount = countAdvancedFilters(state);
  const anyActive = hasActiveSearchFilters(state);
  const hasCustomDates = state.fromDate !== '' || state.toDate !== '';
  const dateRangeError = getDateRangeError(state.fromDate, state.toDate);

  if (!open) return null;

  const emptyDraftAdv = {
    currency: DEFAULT_SMART_SEARCH_QUERY.currency,
    category: DEFAULT_SMART_SEARCH_QUERY.category,
    flow: DEFAULT_SMART_SEARCH_QUERY.flow,
    sort: DEFAULT_SMART_SEARCH_QUERY.sort,
    minAmountText: DEFAULT_SMART_SEARCH_QUERY.minAmountText,
    maxAmountText: DEFAULT_SMART_SEARCH_QUERY.maxAmountText,
  };

  const syncDraftFromState = (): void => {
    setDraftAdv({
      currency: state.currency,
      category: state.category,
      flow: state.flow,
      sort: state.sort,
      minAmountText: state.minAmountText,
      maxAmountText: state.maxAmountText,
    });
  };

  const toggleAdvanced = (): void => {
    if (advancedOpen) {
      setAdvancedOpen(false);
    } else {
      syncDraftFromState();
      setAdvancedOpen(true);
    }
  };

  const update = (patch: Partial<SmartSearchQuery>): void => {
    setState((prev) => ({ ...prev, ...patch }));
  };

  const updateDraft = (patch: Partial<typeof draftAdv>): void => {
    setDraftAdv((prev) => ({ ...prev, ...patch }));
  };

  const applyDraft = (): void => {
    setState((prev) => ({ ...prev, ...draftAdv }));
    setAdvancedOpen(false);
  };

  const draftFilterCount = countAdvancedFilters(candidateState);
  const applyLabel =
    draftPreview === null
      ? 'تطبيق'
      : draftPreview.totalMatches === 0
        ? 'لا نتائج مطابقة'
        : draftPreview.totalMatches === 1
          ? 'عرض نتيجة واحدة'
          : `عرض النتائج (${draftPreview.totalMatches})`;

  const resetAll = (): void => {
    setState(DEFAULT_SMART_SEARCH_QUERY);
    setDraftAdv(emptyDraftAdv);
    setAdvancedOpen(false);
    inputRef.current?.focus();
  };

  const commitRecentIfNeeded = (): void => {
    const term = state.query.trim();
    if (term.length >= 2) {
      setRecent(saveRecentSearch(term));
    }
  };

  const handleOpenHit = (hit: SmartHit): void => {
    commitRecentIfNeeded();
    if (hit.route === '/debts' && hit.debtsFilter !== undefined) {
      setPendingDebtsFilter(hit.debtsFilter);
    }
    onClose();
    onNavigate(hit.route);
  };

  const handleExportCsv = (): void => {
    if (result.hits.length === 0) return;
    const bytes = buildSearchCsv(result.hits);
    saveBytes(bytes, `نتائج-البحث-${today}.csv`, 'text/csv;charset=utf-8');
    onNotify?.(`تم تصدير ${result.hits.length} نتيجة إلى ملف CSV.`);
  };

  return (
    <div className="qy-ss__backdrop" role="dialog" aria-modal="true" aria-label="بحث ذكي" onClick={onClose}>
      <div className="qy-ss__panel" onClick={(e) => e.stopPropagation()}>
        {/* ---- TOP STICKY CONTROL ZONE ---- */}
        <div className="qy-ss__top">
          <div className="qy-ss__head">
            <div className="qy-ss__head-main">
              <span className="qy-ss__head-ico" aria-hidden="true">
                <Search size={17} strokeWidth={2.2} />
              </span>
              <div className="qy-ss__head-info">
                <h2 className="qy-ss__title">بحث ذكي</h2>
                <p className="qy-ss__subtitle">بحث في جميع السجلات ({presetCounts.totalRecords})</p>
              </div>
            </div>
            <div className="qy-ss__head-actions">
              {anyActive ? (
                <button
                  type="button"
                  className="qy-ss__reset-btn"
                  data-testid="smart-search-reset"
                  onClick={resetAll}
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>مسح</span>
                </button>
              ) : null}
              <button type="button" className="qy-ss__close-btn" aria-label="إغلاق" onClick={onClose}>
                <X size={17} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Search Input + Filter Trigger Row */}
          <div className="qy-ss__search-row">
            <div className="qy-ss__input-wrap">
              <Search size={16} className="qy-ss__input-ico" aria-hidden="true" />
              <input
                ref={inputRef}
                className="qy-ss__input"
                type="text"
                inputMode="search"
                data-has-value={state.query !== '' ? 'true' : 'false'}
                placeholder="اسم، مبلغ، فئة، أو رقم..."
                data-testid="smart-search-input"
                value={state.query}
                onChange={(e) => update({ query: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRecentIfNeeded();
                }}
              />
              {state.query !== '' ? (
                <button
                  type="button"
                  className="qy-ss__clear-input"
                  aria-label="مسح نص البحث"
                  onClick={() => {
                    update({ query: '' });
                    inputRef.current?.focus();
                  }}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <button
              type="button"
              className="qy-ss__adv-toggle"
              aria-expanded={advancedOpen}
              data-active={activeFilterCount > 0 ? 'true' : 'false'}
              data-testid="smart-search-adv-toggle"
              onClick={toggleAdvanced}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              <span>فلاتر</span>
              {activeFilterCount > 0 ? (
                <span className="qy-ss__adv-badge">{activeFilterCount}</span>
              ) : (
                <ChevronDown
                  size={13}
                  aria-hidden="true"
                  className="qy-ss__adv-chev"
                  data-open={advancedOpen ? 'true' : 'false'}
                />
              )}
            </button>
          </div>

          {/* Full-Width Single-Row Scope Tabs (Zero Clipping) */}
          <div className="qy-ss__scopes" role="tablist" aria-label="نطاق البحث">
            {SCOPES.map((tab) => {
              const count = result.countsByScope[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={state.scope === tab.id}
                  className="qy-ss__scope-btn"
                  data-testid={`smart-scope-${tab.id}`}
                  onClick={() => update({ scope: tab.id })}
                >
                  <span className="qy-ss__scope-label">{tab.label}</span>
                  {result.isActive && count > 0 ? <span className="qy-ss__scope-count">{count}</span> : null}
                </button>
              );
            })}
          </div>

          {/* Full-Width Timeframe Strip (Zero Clipping) */}
          <div className="qy-ss__time-strip" role="group" aria-label="الفترة الزمنية">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.id}
                type="button"
                className="qy-ss__time-btn"
                aria-pressed={!hasCustomDates && state.timeframe === tf.id}
                data-danger={tf.danger ? 'true' : undefined}
                onClick={() => update({ timeframe: tf.id, fromDate: '', toDate: '' })}
              >
                {tf.label}
              </button>
            ))}
          </div>

          {/* Custom Date Range (From / To) */}
          <div className="qy-ss__date-row" role="group" aria-label="تخصيص نطاق التاريخ">
            <label className="qy-ss__date-field" data-filled={state.fromDate !== '' ? 'true' : 'false'}>
              <span className="qy-ss__date-label">من</span>
              <input
                type="date"
                className="qy-ss__date-input"
                data-testid="smart-search-from-date"
                aria-label="من تاريخ"
                max={state.toDate !== '' ? state.toDate : undefined}
                value={state.fromDate}
                onChange={(e) => update({ fromDate: e.target.value, timeframe: 'all' })}
              />
            </label>
            <label className="qy-ss__date-field" data-filled={state.toDate !== '' ? 'true' : 'false'}>
              <span className="qy-ss__date-label">إلى</span>
              <input
                type="date"
                className="qy-ss__date-input"
                data-testid="smart-search-to-date"
                aria-label="إلى تاريخ"
                min={state.fromDate !== '' ? state.fromDate : undefined}
                value={state.toDate}
                onChange={(e) => update({ toDate: e.target.value, timeframe: 'all' })}
              />
            </label>
            {hasCustomDates ? (
              <button
                type="button"
                className="qy-ss__date-clear"
                data-testid="smart-search-clear-dates"
                aria-label="مسح نطاق التاريخ"
                title="مسح التاريخ"
                onClick={() => update({ fromDate: '', toDate: '' })}
              >
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {dateRangeError !== null ? (
            <p className="qy-ss__date-error" role="alert">
              {dateRangeError}
            </p>
          ) : null}
        </div>

        {/* ---- DEDICATED FILTER PANEL OR SCROLLABLE RESULTS / DISCOVERY ---- */}
        <div className="qy-ss__body">
          {advancedOpen ? (
            <div
              className="qy-ss__adv-drawer"
              data-testid="smart-search-adv-drawer"
              role="region"
              aria-label="فلاتر البحث المتقدمة"
            >
              <div className="qy-ss__adv-head">
                <div>
                  <h3 className="qy-ss__adv-title">فلاتر البحث</h3>
                  <p className="qy-ss__adv-sub">اختر ما يناسبك ثم اضغط عرض النتائج</p>
                </div>
                <button
                  type="button"
                  className="qy-ss__adv-close"
                  aria-label="إغلاق الفلاتر دون تطبيق"
                  onClick={() => setAdvancedOpen(false)}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>

              <div className="qy-ss__adv-grid">
                <label className="qy-ss__field">
                  <span>العملة</span>
                  <select
                    className="qy-ss__select"
                    value={draftAdv.currency}
                    onChange={(e) => updateDraft({ currency: e.target.value })}
                  >
                    <option value="">كل العملات</option>
                    {currencyOptions.map((code) => (
                      <option key={code} value={code}>
                        {fullCurrencyName(code)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="qy-ss__field">
                  <span>الفئة</span>
                  <select
                    className="qy-ss__select"
                    value={draftAdv.category}
                    onChange={(e) => updateDraft({ category: e.target.value })}
                  >
                    <option value="">كل الفئات</option>
                    {existingCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="qy-ss__field">
                  <span>الاتجاه المالي</span>
                  <select
                    className="qy-ss__select"
                    value={draftAdv.flow}
                    onChange={(e) => updateDraft({ flow: e.target.value as SmartSearchFlow })}
                  >
                    <option value="all">الكل</option>
                    <option value="INCOME">دخل فقط (+)</option>
                    <option value="EXPENSE">مصروف فقط (−)</option>
                    <option value="RECEIVABLE">ديون لك (تحصيل)</option>
                    <option value="PAYABLE">ديون عليك (سداد)</option>
                  </select>
                </label>

                <label className="qy-ss__field">
                  <span>الترتيب</span>
                  <select
                    className="qy-ss__select"
                    value={draftAdv.sort}
                    onChange={(e) => updateDraft({ sort: e.target.value as SmartSearchSort })}
                  >
                    <option value="newest">الأحدث تاريخاً</option>
                    <option value="amountDesc">الأعلى مبلغاً</option>
                    <option value="amountAsc">الأقل مبلغاً</option>
                  </select>
                </label>

                <label className="qy-ss__field">
                  <span>من مبلغ</span>
                  <input
                    className="qy-ss__num-input"
                    type="text"
                    inputMode="decimal"
                    placeholder="0"
                    value={draftAdv.minAmountText}
                    onChange={(e) => updateDraft({ minAmountText: e.target.value })}
                  />
                </label>

                <label className="qy-ss__field">
                  <span>إلى مبلغ</span>
                  <input
                    className="qy-ss__num-input"
                    type="text"
                    inputMode="decimal"
                    placeholder="بدون حد"
                    value={draftAdv.maxAmountText}
                    onChange={(e) => updateDraft({ maxAmountText: e.target.value })}
                  />
                </label>
              </div>

              <div className="qy-ss__adv-actions">
                <button
                  type="button"
                  className="qy-ss__adv-apply"
                  data-testid="smart-search-adv-apply"
                  onClick={applyDraft}
                >
                  {applyLabel}
                </button>
                <div className="qy-ss__adv-secondary">
                  <button
                    type="button"
                    className="qy-ss__adv-ghost"
                    data-testid="smart-search-adv-clear"
                    disabled={draftFilterCount === 0}
                    onClick={() => setDraftAdv(emptyDraftAdv)}
                  >
                    مسح الفلاتر
                  </button>
                  <button
                    type="button"
                    className="qy-ss__adv-ghost"
                    data-testid="smart-search-adv-cancel"
                    onClick={() => setAdvancedOpen(false)}
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            </div>
          ) : !result.isActive ? (
            <>
              {/* Recent Searches */}
              {recent.length > 0 ? (
                <section className="qy-ss__section" aria-label="عمليات البحث الأخيرة">
                  <div className="qy-ss__section-head">
                    <h3 className="qy-ss__section-label">عمليات البحث الأخيرة</h3>
                    <button
                      type="button"
                      className="qy-ss__text-btn"
                      onClick={() => setRecent(clearRecentSearches())}
                    >
                      مسح السجل
                    </button>
                  </div>
                  <div className="qy-ss__recent-list">
                    {recent.map((term) => (
                      <button
                        key={term}
                        type="button"
                        className="qy-ss__recent-item"
                        onClick={() => update({ query: term })}
                      >
                        <History size={13} aria-hidden="true" />
                        <span>{term}</span>
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}

              {/* 1-Tap Smart Presets with Live Book Counts */}
              <section className="qy-ss__section" aria-label="وصول سريع">
                <div className="qy-ss__section-head">
                  <h3 className="qy-ss__section-label">وصول سريع وفلاتر جاهزة</h3>
                </div>
                <div className="qy-ss__presets-grid">
                  <button
                    type="button"
                    className="qy-ss__preset-card"
                    data-testid="preset-today-cash"
                    onClick={() =>
                      setState({
                        ...DEFAULT_SMART_SEARCH_QUERY,
                        scope: 'cash',
                        timeframe: 'today',
                      })
                    }
                  >
                    <span className="qy-ss__preset-ico qy-ss__preset-ico--purple">
                      <Clock size={15} aria-hidden="true" />
                    </span>
                    <span className="qy-ss__preset-body">
                      <span className="qy-ss__preset-title">حركات اليوم</span>
                      <span className="qy-ss__preset-meta">{presetCounts.todayCash} عملية</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="qy-ss__preset-card"
                    data-testid="preset-overdue"
                    onClick={() =>
                      setState({
                        ...DEFAULT_SMART_SEARCH_QUERY,
                        scope: 'all',
                        timeframe: 'overdue',
                      })
                    }
                  >
                    <span className="qy-ss__preset-ico qy-ss__preset-ico--danger">
                      <AlertTriangle size={15} aria-hidden="true" />
                    </span>
                    <span className="qy-ss__preset-body">
                      <span className="qy-ss__preset-title">المتأخرات والديون</span>
                      <span className="qy-ss__preset-meta">{presetCounts.overdueTotal} متأخر</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="qy-ss__preset-card"
                    data-testid="preset-month-expenses"
                    onClick={() =>
                      setState({
                        ...DEFAULT_SMART_SEARCH_QUERY,
                        scope: 'cash',
                        timeframe: 'month',
                        flow: 'EXPENSE',
                      })
                    }
                  >
                    <span className="qy-ss__preset-ico qy-ss__preset-ico--warn">
                      <TrendingDown size={15} aria-hidden="true" />
                    </span>
                    <span className="qy-ss__preset-body">
                      <span className="qy-ss__preset-title">مصروفات هذا الشهر</span>
                      <span className="qy-ss__preset-meta">{presetCounts.monthExpenses} عملية</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="qy-ss__preset-card"
                    data-testid="preset-largest"
                    onClick={() =>
                      setState({
                        ...DEFAULT_SMART_SEARCH_QUERY,
                        scope: 'all',
                        sort: 'amountDesc',
                      })
                    }
                  >
                    <span className="qy-ss__preset-ico qy-ss__preset-ico--ok">
                      <TrendingUp size={15} aria-hidden="true" />
                    </span>
                    <span className="qy-ss__preset-body">
                      <span className="qy-ss__preset-title">أكبر المبالغ</span>
                      <span className="qy-ss__preset-meta">ترتيب تنازلي</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="qy-ss__preset-card"
                    data-testid="preset-installments"
                    onClick={() =>
                      setState({
                        ...DEFAULT_SMART_SEARCH_QUERY,
                        scope: 'more',
                      })
                    }
                  >
                    <span className="qy-ss__preset-ico qy-ss__preset-ico--purple">
                      <CalendarClock size={15} aria-hidden="true" />
                    </span>
                    <span className="qy-ss__preset-body">
                      <span className="qy-ss__preset-title">الأقساط والتذكيرات</span>
                      <span className="qy-ss__preset-meta">{presetCounts.upcomingMore} نشط</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="qy-ss__preset-card"
                    data-testid="preset-exchanges"
                    onClick={() =>
                      setState({
                        ...DEFAULT_SMART_SEARCH_QUERY,
                        scope: 'more',
                        query: 'مصارفة',
                      })
                    }
                  >
                    <span className="qy-ss__preset-ico qy-ss__preset-ico--navy">
                      <ArrowLeftRight size={15} aria-hidden="true" />
                    </span>
                    <span className="qy-ss__preset-body">
                      <span className="qy-ss__preset-title">عمليات المصارفة</span>
                      <span className="qy-ss__preset-meta">{presetCounts.exchangesCount} عملية</span>
                    </span>
                  </button>
                </div>
              </section>

              <p className="qy-ss__tip">
                تلميح: يدعم البحث الأرقام العربية والإنجليزية (مثل ٥٠٠٠ أو 5000)، وأسماء العملاء وأرقام
                هواتفهم، والرقم المرجعي للفواتير.
              </p>
            </>
          ) : (
            <>
              {/* Active Results Header + CSV Export */}
              <div className="qy-ss__results-bar">
                <span className="qy-ss__results-count" data-testid="smart-search-count">
                  {result.totalMatches === 0
                    ? 'لا توجد نتائج مطابقة'
                    : result.totalMatches > result.hits.length
                      ? `عرض ${result.hits.length} من أصل ${result.totalMatches} نتيجة`
                      : `${result.totalMatches} نتيجة مطابقة`}
                </span>
                {result.hits.length > 0 ? (
                  <button
                    type="button"
                    className="qy-ss__export-btn"
                    data-testid="smart-search-export-csv"
                    onClick={handleExportCsv}
                  >
                    <Download size={14} aria-hidden="true" />
                    <span>تصدير CSV</span>
                  </button>
                ) : null}
              </div>

              {/* Per-Currency Live Financial Totals Bar (Exact Integer Minor Math) */}
              {result.summaries.length > 0 ? (
                <div className="qy-ss__summary-stack" data-testid="smart-search-summary">
                  {result.summaries.map((sum) => (
                    <div key={sum.currency} className="qy-ss__summary-card">
                      <span className="qy-ss__summary-cur">
                        إجمالي {fullCurrencyName(sum.currency)} ({sum.count})
                      </span>
                      <div className="qy-ss__summary-metrics">
                        {sum.incomeMinor > 0 ? (
                          <span className="qy-ss__metric qy-ss__metric--in">
                            <span>دخل</span>
                            <bdi>{hidden ? MASK : formatDisplayIn(sum.currency, sum.incomeMinor)}</bdi>
                          </span>
                        ) : null}
                        {sum.expenseMinor > 0 ? (
                          <span className="qy-ss__metric qy-ss__metric--out">
                            <span>مصروف</span>
                            <bdi>{hidden ? MASK : formatDisplayIn(sum.currency, sum.expenseMinor)}</bdi>
                          </span>
                        ) : null}
                        {sum.receivableMinor > 0 ? (
                          <span className="qy-ss__metric qy-ss__metric--rec">
                            <span>لك</span>
                            <bdi>{hidden ? MASK : formatDisplayIn(sum.currency, sum.receivableMinor)}</bdi>
                          </span>
                        ) : null}
                        {sum.payableMinor > 0 ? (
                          <span className="qy-ss__metric qy-ss__metric--pay">
                            <span>عليك</span>
                            <bdi>{hidden ? MASK : formatDisplayIn(sum.currency, sum.payableMinor)}</bdi>
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Results List or Empty State */}
              {result.hits.length === 0 ? (
                <div className="qy-ss__empty">
                  <Search size={24} color="#94a3b8" aria-hidden="true" />
                  <p className="qy-ss__empty-title">
                    {dateRangeError !== null ? 'نطاق التاريخ غير صحيح' : 'لم نعثر على نتائج مطابقة'}
                  </p>
                  <p className="qy-ss__empty-sub">
                    {dateRangeError !== null
                      ? dateRangeError
                      : 'جرّب تغيير الكلمة المفتاحية أو توسيع الفترة الزمنية أو إعادة ضبط الفلاتر.'}
                  </p>
                  <button type="button" className="qy-ss__empty-btn" onClick={resetAll}>
                    مسح الفلاتر والبدء من جديد
                  </button>
                </div>
              ) : (
                <div className="qy-ss__list" data-testid="smart-search-results">
                  {result.hits.map((hit) => {
                    const waHref =
                      hit.whatsapp !== undefined
                        ? (() => {
                            const text = buildReminderMessage({
                              mode,
                              partyName: hit.whatsapp.partyName,
                              businessName,
                              receivables: [
                                {
                                  currency: hit.whatsapp.currency,
                                  amountMinor: hit.whatsapp.amountMinor,
                                },
                              ],
                              overdueCount: hit.whatsapp.overdue ? 1 : 0,
                            });
                            return hit.whatsapp.phone !== null && hit.whatsapp.phone.trim() !== ''
                              ? whatsappPhoneLink(hit.whatsapp.phone, text)
                              : whatsappLink(text);
                          })()
                        : null;

                    const amountToneClass =
                      hit.flow === 'INCOME'
                        ? 'qy-ss__amount-val--ok'
                        : hit.flow === 'EXPENSE' || hit.overdue
                          ? 'qy-ss__amount-val--danger'
                          : '';

                    return (
                      <div key={hit.id} className="qy-ss__row">
                        <button type="button" className="qy-ss__row-main" onClick={() => handleOpenHit(hit)}>
                          <span className={`qy-ss__row-ico qy-ss__row-ico--${hit.tone}`}>
                            <HitIcon hit={hit} />
                          </span>
                          <span className="qy-ss__row-content">
                            <span className="qy-ss__row-head">
                              <span className="qy-ss__row-title">
                                <HighlightedText text={hit.title} query={state.query} />
                              </span>
                              {hit.amountText !== null && hit.currency !== null ? (
                                <span className="qy-ss__row-amount">
                                  <span className={`qy-ss__amount-val ${amountToneClass}`}>
                                    {hidden ? MASK : `${hit.amountPrefix}${hit.amountText}`}
                                  </span>
                                  <span className="qy-ss__amount-cur">{fullCurrencyName(hit.currency)}</span>
                                </span>
                              ) : null}
                            </span>
                            <span className="qy-ss__row-meta">{hit.metaParts.join(' · ')}</span>
                          </span>
                        </button>

                        {waHref !== null ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noreferrer"
                            className="qy-ss__wa-btn"
                            aria-label={`إرسال تذكير واتساب إلى ${hit.whatsapp?.partyName ?? ''}`}
                            title="تذكير واتساب"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MessageCircle size={15} aria-hidden="true" />
                          </a>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
