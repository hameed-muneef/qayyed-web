import { useEffect, useMemo, useRef, useState } from 'react';
import { UnreadableBook } from '../../components/UnreadableBook';
import {
  BarChart3,
  Bell,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileBarChart2,
  FileOutput,
  Pencil,
  Plus,
  Search,
  Settings,
  Sparkles,
  Target,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useRouter } from '../../app/router';
import { AmountInput } from '../../components/AmountInput';
import { UnifiedExportSheet } from '../../components/report/UnifiedExportSheet';
import { CURRENCIES, exponentOf } from '../../domain/currencies';
import { absAmount, amountTextPlain, subtractAmounts, type Minor, formatDisplayIn } from '../../domain/money';
import type { Budget, Mode } from '../../domain/types';
import { monthPeriod, todayIso } from '../../lib/dates';
import { bookIdentity } from '../settings/public';
import { prefsStore } from '../settings/store';
import { CashEntryModal } from '../cashbook/CashEntryModal';
import { currencyFlag, fullCurrencyName } from '../cashbook/flags';
import { isReservedCategory } from '../cashbook/reserved';
import { categoriesOf } from '../cashbook/selectors';
import { customCategoriesStore, mergedCategoriesFor, rememberCategory } from '../cashbook/categories';
import { useCashbook } from '../cashbook/useCashbook';
import { currencyName, formatDay } from './format';
import {
  BUDGET_TEMPLATES,
  GOAL_REFUSALS,
  addSavingsGoal,
  contributeSavingsGoal,
  deleteSavingsGoal,
  goalPercent,
  goalRemaining,
  goalsStore,
  type SavingsGoal,
} from './goals';
import {
  addQuickBudgetLine,
  budgetAlertsStore,
  daysRemainingInfo,
  deleteBudgetById,
  formatBudgetPeriodLabel,
  formatMonthYearAr,
  totalOverspendMinor,
} from './helpers';
import {
  budgetProgress,
  elapsedDays,
  periodDays,
  canonicalCategory,
  textKey,
  type BudgetInput,
  type BudgetProgress,
} from './rules';
import { incomeIn, readSpending, subscribeSpending, type SpendingSource } from './spending';
import { budgetsStore } from './store';
import { REFUSALS, S, type BudgetRefusal } from './strings';
import { useStored } from './useStored';
import { saveBudget } from './write';
import './budgets.css';

type ActiveSheet =
  null | 'lines' | 'export' | 'executiveExport' | 'manage' | 'pace' | 'notifications' | 'addLine';
type ManageTab = 'budgets' | 'goals';

interface DraftLine {
  readonly key: string;
  readonly category: string;
  readonly amountText: string;
  readonly responsible: string;
}

let draftSeq = 0;
function newDraft(category = '', amountText = '', responsible = ''): DraftLine {
  draftSeq += 1;
  return { key: 'bd' + String(draftSeq), category, amountText, responsible };
}

function useSpending(): SpendingSource {
  const [source, setSource] = useState<SpendingSource>(readSpending);
  useEffect(() => subscribeSpending(setSource), []);
  return source;
}

export default function BudgetsScreen() {
  const { navigate } = useRouter();
  const books = useStored(budgetsStore);
  const prefs = useStored(prefsStore);
  const alertPrefs = useStored(budgetAlertsStore);
  const mode = prefs.mode;

  // Single Source of Truth: subscribe to the unified cashbook store so any expense recorded here
  // or in the Cashbook immediately recalculates both Cashbook balances and Budget progress.
  const cashbook = useCashbook();
  const spending = useSpending();
  const today = todayIso();
  const damaged = budgetsStore.readState() === 'unreadable';

  const defaultCurrency = useMemo(
    () => bookIdentity().profile.defaultCurrency || (CURRENCIES[0]?.code ?? 'YER'),
    [],
  );

  // Dynamically collect ONLY currencies that actually have budgets or recorded expenses.
  const availableCurrencies = useMemo(() => {
    const set = new Set<string>();
    for (const budget of books) set.add(budget.currency);
    for (const item of cashbook.items) {
      if (!item.cancelled && item.kind === 'EXPENSE' && item.source === 'MANUAL') {
        set.add(item.currency);
      }
    }
    if (set.size === 0) set.add(defaultCurrency);
    return Array.from(set);
  }, [books, cashbook.items, defaultCurrency]);

  const [selectedCurrency, setSelectedCurrency] = useState<string>(defaultCurrency);
  const viewCurrency = useMemo(() => {
    if (availableCurrencies.includes(selectedCurrency)) return selectedCurrency;
    if (availableCurrencies.includes(defaultCurrency)) return defaultCurrency;
    return availableCurrencies[0] ?? defaultCurrency;
  }, [availableCurrencies, selectedCurrency, defaultCurrency]);

  // Budgets belonging to the viewed currency, newest period first.
  const currencyBudgets = useMemo(
    () =>
      books
        .filter((b) => b.currency === viewCurrency)
        .slice()
        .sort((a, b) => b.period.start.localeCompare(a.period.start)),
    [books, viewCurrency],
  );

  const [selectedBudgetId, setSelectedBudgetId] = useState<string>('');
  const activeBudget = useMemo(() => {
    if (currencyBudgets.length === 0) return null;
    const exact = currencyBudgets.find((b) => b.id === selectedBudgetId);
    if (exact !== undefined) return exact;
    const current = currencyBudgets.find((b) => today >= b.period.start && today <= b.period.end);
    return current ?? currencyBudgets[0] ?? null;
  }, [currencyBudgets, selectedBudgetId, today]);

  // Count how many budgets share the same period key so duplicate periods display budget name + month.
  const periodCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of currencyBudgets) {
      const k = `${b.period.start}|${b.period.end}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return counts;
  }, [currencyBudgets]);

  // Recompute spending rows whenever cashbook.rows or activeBudget changes.
  const activeRows = useMemo(() => {
    if (activeBudget === null) return null;
    void cashbook.rows;
    return spending.rowsFor(activeBudget.period);
  }, [activeBudget, spending, cashbook.rows]);

  const progress = useMemo<BudgetProgress | null>(() => {
    if (activeBudget === null) return null;
    return budgetProgress(activeBudget, activeRows, today);
  }, [activeBudget, activeRows, today]);

  // Hero metrics (all strictly computed from activeBudget & real cashbook rows)
  const plannedMinor = progress?.planned ?? (0 as Minor);
  const spentMinor = progress?.spent ?? (0 as Minor);
  const remainingMinor = progress?.remaining ?? (0 as Minor);
  const overspendMinor = useMemo(() => totalOverspendMinor(progress), [progress]);
  const spentPercent = useMemo(() => {
    if (progress === null || progress.planned <= 0 || progress.spent === null) return 0;
    return Math.round((Number(progress.spent) * 100) / Number(progress.planned));
  }, [progress]);

  const activePeriod = activeBudget?.period ?? monthPeriod(today);
  const daysInfo = useMemo(() => daysRemainingInfo(activePeriod, today), [activePeriod, today]);
  const elapsedPct = useMemo(() => {
    const total = periodDays(activePeriod);
    if (total <= 0) return 0;
    return Math.min(100, Math.round((elapsedDays(activePeriod, today) * 100) / total));
  }, [activePeriod, today]);

  const isOver = overspendMinor > 0 || spentPercent > 100;
  const isNear = !isOver && spentPercent >= alertPrefs.nearPercent && plannedMinor > 0;

  const statusBadge = useMemo(() => {
    if (activeBudget === null) return { label: 'بدون ميزانية', dot: 'idle' as const };
    if (progress?.state === 'ENDED') return { label: 'منتهية', dot: 'idle' as const };
    if (progress?.state === 'NOT_STARTED') return { label: 'لم تبدأ', dot: 'idle' as const };
    if (isOver) return { label: 'تجاوز', dot: 'over' as const };
    if (isNear) return { label: 'قريب من الحد', dot: 'near' as const };
    return { label: 'على المسار', dot: 'ok' as const };
  }, [activeBudget, progress?.state, isOver, isNear]);

  // One list for both screens: the merchant's own categories, the app's, and whatever the rows already hold.
  const ownCategories = useStored(customCategoriesStore);
  const cashbookSuggestions = useMemo(() => {
    const out: string[] = [];
    for (const cat of mergedCategoriesFor(mode, 'EXPENSE', ownCategories)) {
      if (!isReservedCategory(cat) && !out.includes(cat)) out.push(cat);
    }
    for (const cat of categoriesOf(cashbook.items)) {
      if (!isReservedCategory(cat) && !out.includes(cat)) out.push(cat);
    }
    return out;
  }, [cashbook.items, mode, ownCategories]);
  const activeBudgetCategories = useMemo(
    () => (activeBudget === null ? [] : activeBudget.lines.map((l) => l.category)),
    [activeBudget],
  );

  // Live alerts computed from real budget lines & alertPrefs
  const alerts = useMemo(() => {
    if (activeBudget === null || progress === null) return [];
    const list: { id: string; text: string; tone: 'over' | 'near' }[] = [];
    for (const row of progress.lines) {
      if (row.spent === null) continue;
      if (alertPrefs.warnOver && row.overLimit) {
        const diff = subtractAmounts(row.spent, row.line.budgetedMinor);
        list.push({
          id: `over-${row.line.category}`,
          text: `تجاوز بند «${row.line.category}» السقف بمقدار ${formatDisplayIn(activeBudget.currency, diff)} ${currencyName(activeBudget.currency)}.`,
          tone: 'over',
        });
      } else if (alertPrefs.warnNear && row.percent >= alertPrefs.nearPercent) {
        list.push({
          id: `near-${row.line.category}`,
          text: `وصل بند «${row.line.category}» إلى ${String(row.percent)}% من السقف المخطط.`,
          tone: 'near',
        });
      }
    }
    if (alertPrefs.warnPace && progress.pacePoints !== null && progress.pacePoints > 10) {
      list.push({
        id: 'pace-fast',
        text: `وتيرة الصرف أسرع من مرور الشهر بـ ${String(progress.pacePoints)} نقطة مئوية.`,
        tone: 'near',
      });
    }
    return list;
  }, [activeBudget, progress, alertPrefs]);

  // Sheets & shared CashEntryModal state
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [manageTab, setManageTab] = useState<ManageTab>('budgets');
  const [editingBudget, setEditingBudget] = useState<Budget | null | 'new'>(null);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expensePresetCategory, setExpensePresetCategory] = useState<string>('');
  const [viewingReceipt, setViewingReceipt] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Quick "+ بند ميزانية" form state
  const [lineCategory, setLineCategory] = useState('');
  const [lineAmount, setLineAmount] = useState('');
  const [lineCurrency, setLineCurrency] = useState(viewCurrency);
  const [lineResponsible, setLineResponsible] = useState('');
  const [lineError, setLineError] = useState<string | null>(null);

  // "بنود الميزانية" search & expanded category state
  const [linesQuery, setLinesQuery] = useState('');
  const [linesMode, setLinesMode] = useState<'browse' | 'search'>('browse');
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const linesSearchRef = useRef<HTMLInputElement | null>(null);

  const openSearch = () => {
    setLinesQuery('');
    setLinesMode('search');
    setActiveSheet('lines');
    window.setTimeout(() => linesSearchRef.current?.focus(), 40);
  };

  const openLinesBrowse = () => {
    setLinesQuery('');
    setLinesMode('browse');
    setActiveSheet('lines');
  };

  const openAddLine = () => {
    setLineCategory('');
    setLineAmount('');
    setLineCurrency(viewCurrency);
    setLineResponsible('');
    setLineError(null);
    setActiveSheet('addLine');
  };

  const openExpenseComposer = (presetCategory = '') => {
    setExpensePresetCategory(presetCategory);
    setSavedNotice(null);
    setExpenseModalOpen(true);
  };

  const submitQuickLine = () => {
    if (damaged) {
      setLineError(S.damagedData);
      return;
    }
    const result = addQuickBudgetLine({
      activeBudget,
      currency: lineCurrency,
      today,
      category: lineCategory,
      amountText: lineAmount,
      responsible: mode === 'business' ? lineResponsible : '',
    });
    if (!result.ok) {
      setLineError(REFUSALS[result.code]);
      return;
    }
    setSelectedCurrency(result.value.currency);
    setSelectedBudgetId(result.value.id);
    setActiveSheet(null);
    // The name he typed on a budget line is his category everywhere, including the expense sheet.
    rememberCategory(lineCategory, 'EXPENSE', mode);
    setSavedNotice(`تمت إضافة البند «${lineCategory.trim()}» إلى الميزانية.`);
  };

  const viewCurName = fullCurrencyName(viewCurrency);
  const currentPeriodLabel =
    activeBudget !== null
      ? formatBudgetPeriodLabel(
          activeBudget,
          periodCounts.get(`${activeBudget.period.start}|${activeBudget.period.end}`) ?? 1,
        )
      : formatMonthYearAr(today);

  const availableTodayDisplay =
    progress?.availableToday !== null && progress?.availableToday !== undefined && progress.availableToday > 0
      ? formatDisplayIn(viewCurrency, progress.availableToday)
      : formatDisplayIn(viewCurrency, 0 as Minor);

  const filteredLines = useMemo(() => {
    if (progress === null) return [];
    const q = textKey(linesQuery);
    if (q === '') return progress.lines;
    return progress.lines.filter(
      (row) => textKey(row.line.category).includes(q) || textKey(row.line.responsible).includes(q),
    );
  }, [progress, linesQuery]);

  // Business-only expected income & surplus/deficit
  const businessIncome = useMemo(() => {
    if (mode !== 'business' || activeBudget === null) return null;
    void cashbook.rows;
    return incomeIn(activeBudget.period, activeBudget.currency);
  }, [mode, activeBudget, cashbook.rows]);

  return (
    <section className="qy-budgets" dir="rtl" data-testid="budgets-screen">
      {/* 1. Minimal Top Bar: Right = Icon + "الميزانية" ONLY | Left = Search + Notifications ONLY */}
      <header className="qy-budgets__topbar">
        <div className="qy-budgets__brand">
          <span className="qy-budgets__brand-icon" aria-hidden="true">
            <FileBarChart2 size={24} strokeWidth={2} />
          </span>
          <h1 className="qy-budgets__heading">الميزانية</h1>
        </div>
        <div className="qy-budgets__topbar-actions">
          <button
            type="button"
            className="qy-budgets__icon-btn"
            aria-label="بحث في بنود الميزانية"
            data-testid="budgets-top-search"
            onClick={openSearch}
          >
            <Search size={21} strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="qy-budgets__icon-btn"
            aria-label="التنبيهات"
            data-testid="budgets-top-notifications"
            onClick={() => setActiveSheet('notifications')}
          >
            <Bell size={21} strokeWidth={2} aria-hidden="true" />
            {alerts.length > 0 ? <span className="qy-budgets__bell-dot" aria-hidden="true" /> : null}
          </button>
          <button
            type="button"
            className="qy-budgets__icon-btn"
            aria-label="الإعدادات"
            data-testid="budgets-top-settings"
            onClick={() => navigate('/settings')}
          >
            <Settings size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* 2. Filter Pill Dropdowns: Right = "عرض" (used currencies) • Left = "الفترة" (periods/budgets) */}
      <div className="qy-budgets__filterbar" role="group" aria-label="فلاتر الميزانية">
        <div className="qy-budgets__filterfield">
          <span className="qy-budgets__filterlabel">عرض</span>
          <div className="qy-budgets__pill">
            <span className="qy-budgets__pill-lead">
              <span className="qy-budgets__pill-flag" aria-hidden="true">
                {currencyFlag(viewCurrency)}
              </span>
              <span className="qy-budgets__pill-text">{viewCurName}</span>
            </span>
            <ChevronDown size={15} className="qy-budgets__pill-chev" aria-hidden="true" />
            <select
              className="qy-budgets__pill-select"
              aria-label="عرض العملة"
              data-testid="budgets-view-currency"
              value={viewCurrency}
              onChange={(event) => {
                setSelectedCurrency(event.target.value);
                setSelectedBudgetId('');
              }}
            >
              {availableCurrencies.map((code) => (
                <option key={code} value={code}>
                  {fullCurrencyName(code)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <span className="qy-budgets__filter-dot" aria-hidden="true" />

        <div className="qy-budgets__filterfield">
          <span className="qy-budgets__filterlabel">الفترة</span>
          <div className="qy-budgets__pill">
            <span className="qy-budgets__pill-lead">
              <Calendar size={15} className="qy-budgets__pill-cal" aria-hidden="true" />
              <span className="qy-budgets__pill-text">{currentPeriodLabel}</span>
            </span>
            <ChevronDown size={15} className="qy-budgets__pill-chev" aria-hidden="true" />
            <select
              className="qy-budgets__pill-select"
              aria-label="فترة الميزانية"
              data-testid="budgets-period-select"
              value={activeBudget?.id ?? ''}
              onChange={(event) => setSelectedBudgetId(event.target.value)}
            >
              {currencyBudgets.length === 0 ? (
                <option value="">{formatMonthYearAr(today)}</option>
              ) : (
                currencyBudgets.map((b) => {
                  const key = `${b.period.start}|${b.period.end}`;
                  return (
                    <option key={b.id} value={b.id}>
                      {formatBudgetPeriodLabel(b, periodCounts.get(key) ?? 1)}
                    </option>
                  );
                })
              )}
            </select>
          </div>
        </div>
      </div>

      {savedNotice !== null ? (
        <p className="qy-budgets__ok" role="status">
          {savedNotice}
        </p>
      ) : null}

      {/* An unreadable budget book has no figures: the state stands where they would be, and every save refuses. */}
      {damaged ? (
        <UnreadableBook what="دفتر الميزانيات" testId="damaged-data" />
      ) : (
        <>
          {/* 3. Hero Budget Card — High-Contrast Deep Blue Gradient, Pure White Numbers, Smart Indicator Dots */}
          <article className="qy-budgets__hero" data-testid="budget-hero-card">
            <div className="qy-budgets__hero-top">
              <span className="qy-budgets__hero-label">
                <Wallet size={17} aria-hidden="true" />
                <span>المتبقي</span>
              </span>
              <button
                type="button"
                className="qy-budgets__hero-status"
                data-testid="budget-status-pill"
                onClick={() => setActiveSheet('pace')}
              >
                <span className={`qy-budgets__dot qy-budgets__dot--${statusBadge.dot}`} aria-hidden="true" />
                <span>{statusBadge.label}</span>
              </button>
            </div>

            <div className="qy-budgets__hero-center">
              <p className="qy-budgets__hero-remaining">
                <bdi className="qy-budgets__num" dir="ltr" data-testid="budget-remaining">
                  {formatDisplayIn(viewCurrency, remainingMinor)}
                </bdi>
              </p>
              <span className="qy-budgets__hero-cur">{viewCurName}</span>
            </div>

            <div className="qy-budgets__progress-wrap">
              <div
                className="qy-budgets__progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(spentPercent, 100)}
                aria-label="نسبة الإنفاق"
              >
                <span
                  className={`qy-budgets__progress-fill qy-budgets__progress-fill--${isOver ? 'over' : isNear ? 'near' : 'ok'}`}
                  style={{ inlineSize: `${String(Math.min(Math.max(spentPercent, 0), 100))}%` }}
                />
              </div>
              <div className="qy-budgets__progress-meta">
                <span>
                  الإنفاق: <bdi dir="ltr">{String(spentPercent)}%</bdi>
                </span>
                <span>
                  المتاح اليوم:{' '}
                  <bdi className="qy-budgets__num" dir="ltr">
                    {availableTodayDisplay}
                  </bdi>{' '}
                  {viewCurName}
                </span>
              </div>
            </div>

            <div className="qy-budgets__hero-grid">
              {/* 1. المخطط */}
              <div className="qy-budgets__hero-cell">
                <span className="qy-budgets__hero-cell-label">المخطط</span>
                <span className="qy-budgets__hero-cell-val">
                  <bdi className="qy-budgets__num" dir="ltr" data-testid="budget-planned">
                    {formatDisplayIn(viewCurrency, plannedMinor)}
                  </bdi>
                </span>
                <span className="qy-budgets__hero-cell-sub">{viewCurName}</span>
              </div>

              {/* 2. المصروف (Smart yellow dot at 80%-99%, red dot at >100%) */}
              <div className="qy-budgets__hero-cell">
                <span className="qy-budgets__hero-cell-label">
                  <span>المصروف</span>
                  {spentPercent > 100 ? (
                    <span className="qy-budgets__dot qy-budgets__dot--over" aria-label="تجاوز السقف" />
                  ) : spentPercent >= alertPrefs.nearPercent && plannedMinor > 0 ? (
                    <span className="qy-budgets__dot qy-budgets__dot--near" aria-label="قريب من السقف" />
                  ) : null}
                </span>
                <span className="qy-budgets__hero-cell-val">
                  <bdi className="qy-budgets__num" dir="ltr" data-testid="budget-spent">
                    {formatDisplayIn(viewCurrency, spentMinor)}
                  </bdi>
                </span>
                <span className="qy-budgets__hero-cell-sub">{viewCurName}</span>
              </div>

              {/* 3. الأيام المتبقية (Days ONLY, NO percentage and NO currency) */}
              <div className="qy-budgets__hero-cell">
                <span className="qy-budgets__hero-cell-label">الأيام المتبقية</span>
                <span className="qy-budgets__hero-cell-val" data-testid="budget-days-left">
                  {daysInfo.label}
                </span>
                <span className="qy-budgets__hero-cell-sub">{daysInfo.subLabel}</span>
              </div>

              {/* 4. التجاوز (Smart red dot ONLY when overspend > 0) */}
              <div className="qy-budgets__hero-cell">
                <span className="qy-budgets__hero-cell-label">
                  <span>التجاوز</span>
                  {overspendMinor > 0 ? (
                    <span className="qy-budgets__dot qy-budgets__dot--over" aria-label="يوجد تجاوز" />
                  ) : null}
                </span>
                <span className="qy-budgets__hero-cell-val">
                  <bdi className="qy-budgets__num" dir="ltr" data-testid="budget-overspend">
                    {formatDisplayIn(viewCurrency, overspendMinor)}
                  </bdi>
                </span>
                <span className="qy-budgets__hero-cell-sub">{viewCurName}</span>
              </div>
            </div>
          </article>

          {/* 4. Quick Actions: Right = "إضافة بند" (#6D28D9) | Left = "− تسجيل مصروف" (#1E3A5F -> Shared Cashbook Modal) */}
          <div className="qy-budgets__quick-actions">
            <button
              type="button"
              className="qy-budgets__action-btn qy-budgets__action-btn--primary"
              data-testid="budget-add-line"
              onClick={openAddLine}
            >
              <Plus size={18} strokeWidth={2.5} aria-hidden="true" />
              <span>إضافة بند</span>
            </button>
            <button
              type="button"
              className="qy-budgets__action-btn qy-budgets__action-btn--expense"
              data-testid="budget-record-expense"
              onClick={() => openExpenseComposer('')}
            >
              <span>− تسجيل مصروف</span>
            </button>
          </div>

          {/* 5. "أدوات الميزانية" (2x2 White Cards Grid, Purple Icons, 2-word titles ONLY, zero subtitles) */}
          <section className="qy-budgets__tools-section" aria-label="أدوات الميزانية">
            <h2 className="qy-budgets__tools-heading">أدوات الميزانية</h2>
            <div className="qy-budgets__tools-grid">
              <button
                type="button"
                className="qy-budgets__tool-card"
                data-testid="budget-tool-lines"
                onClick={openLinesBrowse}
              >
                <span className="qy-budgets__tool-ico" aria-hidden="true">
                  <ClipboardCheck size={22} strokeWidth={2} />
                </span>
                <span className="qy-budgets__tool-title">بنود الميزانية</span>
              </button>

              <button
                type="button"
                className="qy-budgets__tool-card"
                data-testid="budget-tool-export"
                onClick={() => setActiveSheet('export')}
              >
                <span className="qy-budgets__tool-ico" aria-hidden="true">
                  <FileOutput size={22} strokeWidth={2} />
                </span>
                <span className="qy-budgets__tool-title">تصدير ومشاركة</span>
              </button>

              <button
                type="button"
                className="qy-budgets__tool-card"
                data-testid="budget-tool-manage"
                onClick={() => {
                  setEditingBudget(null);
                  setManageTab('budgets');
                  setActiveSheet('manage');
                }}
              >
                <span className="qy-budgets__tool-ico" aria-hidden="true">
                  <Settings size={22} strokeWidth={2} />
                </span>
                <span className="qy-budgets__tool-title">إدارة الميزانيات</span>
              </button>

              <button
                type="button"
                className="qy-budgets__tool-card"
                data-testid="budget-tool-pace"
                onClick={() => setActiveSheet('pace')}
              >
                <span className="qy-budgets__tool-ico" aria-hidden="true">
                  <Bell size={22} strokeWidth={2} />
                </span>
                <span className="qy-budgets__tool-title">الوتيرة والتنبيهات</span>
              </button>
            </div>

            <button
              type="button"
              className="qy-exec__quick-cta"
              data-testid="budget-executive-pdf"
              onClick={() => setActiveSheet('executiveExport')}
            >
              <span className="qy-exec__quick-cta-main">
                <span className="qy-exec__quick-cta-ico" aria-hidden="true">
                  <BarChart3 size={18} strokeWidth={2} />
                </span>
                <span>تصدير تحليل الميزانية (PDF)</span>
              </span>
              <span className="qy-exec__quick-cta-tag">تحليلي ذكي</span>
            </button>
          </section>
        </>
      )}

      {/* SHARED CASHBOOK EXPENSE MODAL (Single Source of Truth!) */}
      <CashEntryModal
        open={expenseModalOpen}
        initialKind="EXPENSE"
        currency={viewCurrency}
        initialCategory={expensePresetCategory}
        budgetCategories={activeBudgetCategories}
        mode={mode}
        today={today}
        readState={cashbook.readState}
        suggestions={cashbookSuggestions}
        add={cashbook.add}
        onClose={() => setExpenseModalOpen(false)}
        onSaved={(savedKind, savedCur) => {
          setSelectedCurrency(savedCur);
          setSavedNotice(
            savedKind === 'EXPENSE'
              ? 'تم تسجيل المصروف وخصمه من الصندوق وبند الميزانية معاً.'
              : 'تم تسجيل الدخل في الصندوق بنجاح.',
          );
        }}
        onPreviewReceipt={(url) => setViewingReceipt(url)}
      />

      {/* MODAL 1: "+ بند ميزانية" Quick Add Budget Line */}
      {activeSheet === 'addLine' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="إضافة بند ميزانية"
          onClick={() => setActiveSheet(null)}
        >
          <div className="qy-cash__sheet-panel" onClick={(event) => event.stopPropagation()}>
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">إضافة بند ميزانية</h2>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <form
              className="qy-cash__form"
              data-testid="quick-line-form"
              onSubmit={(event) => {
                event.preventDefault();
                submitQuickLine();
              }}
            >
              <div className="qy-cash__field">
                <label htmlFor="qy-quick-line-category">اسم البند</label>
                <input
                  id="qy-quick-line-category"
                  value={lineCategory}
                  placeholder="اكتب اسم البند هنا..."
                  data-testid="quick-line-category"
                  list="qy-budget-categories"
                  onChange={(event) => {
                    setLineCategory(event.target.value);
                    setLineError(null);
                  }}
                />
                <datalist id="qy-budget-categories">
                  {cashbookSuggestions.map((category) => (
                    <option key={category} value={category} />
                  ))}
                </datalist>
                <span className="qy-cash__sub">أو اختر سريعاً:</span>
                <div className="qy-chips">
                  {BUDGET_TEMPLATES[mode].categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className="qy-chip"
                      aria-pressed={lineCategory === cat}
                      onClick={() => {
                        setLineCategory(cat);
                        setLineError(null);
                      }}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="qy-cash__grid">
                <label className="qy-cash__field">
                  <span>السقف المخطط</span>
                  <AmountInput
                    placeholder="0.00"
                    value={lineAmount}
                    data-testid="quick-line-amount"
                    onValueChange={(next) => {
                      setLineAmount(next);
                      setLineError(null);
                    }}
                  />
                </label>

                <label className="qy-cash__field">
                  <span>العملة</span>
                  <select
                    value={lineCurrency}
                    data-testid="quick-line-currency"
                    onChange={(event) => setLineCurrency(event.target.value)}
                  >
                    {CURRENCIES.map((cur) => (
                      <option key={cur.code} value={cur.code}>
                        {cur.nameAr}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {mode === 'business' ? (
                <label className="qy-cash__field">
                  <span>المسؤول (اختياري)</span>
                  <input
                    value={lineResponsible}
                    placeholder="اسم المسؤول عن البند"
                    data-testid="quick-line-responsible"
                    onChange={(event) => setLineResponsible(event.target.value)}
                  />
                </label>
              ) : null}

              {lineError === null ? null : (
                <p className="qy-cash__error" role="alert" data-testid="quick-line-error">
                  {lineError}
                </p>
              )}

              <button
                type="submit"
                className="qy-budgets__action-btn qy-budgets__action-btn--primary"
                data-testid="quick-line-submit"
              >
                <Check size={18} aria-hidden="true" />
                <span>حفظ البند</span>
              </button>
            </form>
          </div>
        </div>
      ) : null}

      {/* MODAL 2: "بنود الميزانية" Full Line Details & Linked Cashbook Movements */}
      {activeSheet === 'lines' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="بنود الميزانية"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="qy-cash__sheet-panel qy-cash__sheet-panel--tall"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">
                {linesMode === 'search' ? 'البحث في بنود الميزانية' : 'بنود الميزانية'}
              </h2>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {activeBudget !== null && progress !== null && progress.lines.length > 0 ? (
              <div className="qy-budgets__lines-controls">
                {linesMode === 'browse' ? (
                  <button
                    type="button"
                    className="qy-budgets__action-btn qy-budgets__action-btn--primary"
                    data-testid="lines-add-btn"
                    onClick={openAddLine}
                  >
                    <Plus size={18} strokeWidth={2.5} aria-hidden="true" />
                    <span>إضافة بند جديد</span>
                  </button>
                ) : null}

                {linesMode === 'search' || progress.lines.length >= 2 ? (
                  <div className="qy-cash__search-box">
                    <Search size={16} className="qy-cash__search-icon" aria-hidden="true" />
                    <input
                      ref={linesSearchRef}
                      className="qy-cash__search-input"
                      type="search"
                      placeholder="ابحث باسم البند أو المسؤول..."
                      value={linesQuery}
                      onChange={(event) => setLinesQuery(event.target.value)}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            {activeBudget === null || progress === null || progress.lines.length === 0 ? (
              <div className="qy-budgets__empty-card">
                <span className="qy-budgets__empty-ico" aria-hidden="true">
                  <ClipboardCheck size={24} strokeWidth={2} />
                </span>
                <p className="qy-budgets__empty-title">لا توجد بنود ميزانية بعد</p>
                <p className="qy-cash__sub">أضف أول بند لتحديد السقف الشهري ومتابعة المصروف عليه.</p>
                <button
                  type="button"
                  className="qy-budgets__action-btn qy-budgets__action-btn--primary"
                  data-testid="lines-empty-add-btn"
                  onClick={openAddLine}
                >
                  <Plus size={18} strokeWidth={2.5} aria-hidden="true" />
                  <span>إضافة بند ميزانية</span>
                </button>
              </div>
            ) : filteredLines.length === 0 ? (
              <div className="qy-cash__empty">
                <p className="qy-muted">لا توجد بنود تطابق البحث.</p>
              </div>
            ) : (
              <div className="qy-budgets__lines-list">
                {filteredLines.map((row) => {
                  const spent = row.spent ?? (0 as Minor);
                  const rem = row.remaining ?? row.line.budgetedMinor;
                  const lineOver = row.overLimit;
                  const lineNear = !lineOver && row.percent >= alertPrefs.nearPercent;
                  const isOpen = expandedCategory === row.line.category;
                  const linkedEntries = cashbook.items.filter(
                    (item) =>
                      !item.cancelled &&
                      item.kind === 'EXPENSE' &&
                      item.source === 'MANUAL' &&
                      item.currency === activeBudget.currency &&
                      item.dateIso >= activeBudget.period.start &&
                      item.dateIso <= activeBudget.period.end &&
                      canonicalCategory(item.category) === canonicalCategory(row.line.category),
                  );

                  return (
                    <article
                      key={row.line.category}
                      className="qy-budgets__line-card"
                      data-testid="budget-line-detail"
                    >
                      <div className="qy-budgets__line-top">
                        <div className="qy-budgets__line-title-group">
                          <strong className="qy-budgets__line-name">{row.line.category}</strong>
                          {mode === 'business' && row.line.responsible !== '' ? (
                            <span className="qy-budgets__line-resp">{row.line.responsible}</span>
                          ) : null}
                        </div>
                        <span
                          className={`qy-budgets__line-state qy-budgets__line-state--${lineOver ? 'over' : lineNear ? 'near' : 'ok'}`}
                        >
                          <span
                            className={`qy-budgets__dot qy-budgets__dot--${lineOver ? 'over' : lineNear ? 'near' : 'ok'}`}
                            aria-hidden="true"
                          />
                          <span>
                            {lineOver ? 'تجاوز' : lineNear ? 'قريب من الحد' : `${String(row.percent)}%`}
                          </span>
                        </span>
                      </div>

                      <div className="qy-budgets__line-bar">
                        <span
                          className={`qy-budgets__line-bar-fill qy-budgets__line-bar-fill--${lineOver ? 'over' : lineNear ? 'near' : 'ok'}`}
                          style={{ inlineSize: `${String(Math.min(row.percent, 100))}%` }}
                        />
                      </div>

                      <div className="qy-budgets__line-nums">
                        <div>
                          <span className="qy-budgets__line-num-label">المخطط</span>
                          <strong className="qy-budgets__num" dir="ltr">
                            {formatDisplayIn(activeBudget.currency, row.line.budgetedMinor)}
                          </strong>
                        </div>
                        <div>
                          <span className="qy-budgets__line-num-label">المصروف</span>
                          <strong className="qy-budgets__num" dir="ltr">
                            {formatDisplayIn(activeBudget.currency, spent)}
                          </strong>
                        </div>
                        <div>
                          <span className="qy-budgets__line-num-label">المتبقي</span>
                          <strong className="qy-budgets__num" dir="ltr">
                            {formatDisplayIn(activeBudget.currency, rem)}
                          </strong>
                        </div>
                      </div>

                      <div className="qy-budgets__line-foot">
                        <button
                          type="button"
                          className="qy-budgets__mini-btn qy-budgets__mini-btn--navy"
                          data-testid={`line-expense-${row.line.category}`}
                          onClick={() => openExpenseComposer(row.line.category)}
                        >
                          <span>− تسجيل مصروف</span>
                        </button>
                        <button
                          type="button"
                          className="qy-budgets__mini-btn qy-budgets__mini-btn--ghost"
                          onClick={() => setExpandedCategory(isOpen ? null : row.line.category)}
                        >
                          <span>الحركات ({String(linkedEntries.length)})</span>
                          {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        </button>
                      </div>

                      {isOpen ? (
                        <div className="qy-budgets__linked-list">
                          {linkedEntries.length === 0 ? (
                            <p className="qy-cash__sub">لا توجد مصروفات مسجلة لهذا البند بعد.</p>
                          ) : (
                            linkedEntries.map((entry) => (
                              <div key={entry.id} className="qy-budgets__linked-row">
                                <div className="qy-budgets__linked-info">
                                  <span>{entry.note ?? entry.partyName ?? entry.category}</span>
                                  <span className="qy-cash__sub">{formatDay(entry.dateIso)}</span>
                                </div>
                                <strong className="qy-budgets__num" dir="ltr">
                                  {formatDisplayIn(entry.currency, entry.amountMinor)}{' '}
                                  <span className="qy-cash__sub">{fullCurrencyName(entry.currency)}</span>
                                </strong>
                              </div>
                            ))
                          )}
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* MODAL 3: Unified Export System Bottom Sheet (A4 Preview + PDF / Excel CSV + Executive Analytics + WhatsApp) */}
      <UnifiedExportSheet
        open={activeSheet === 'export' || activeSheet === 'executiveExport'}
        onClose={() => setActiveSheet(null)}
        initialKind={activeSheet === 'executiveExport' ? 'executive' : 'budget'}
        initialExecutiveScope="budget"
        initialCurrency={viewCurrency}
      />

      {/* MODAL 4: "إدارة الميزانيات" (Create/Edit/Delete Budgets + Savings/Reserve Goals Tab) */}
      {activeSheet === 'manage' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="إدارة الميزانيات"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="qy-cash__sheet-panel qy-cash__sheet-panel--tall"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">إدارة الميزانيات</h2>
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
                aria-selected={manageTab === 'budgets'}
                onClick={() => {
                  setManageTab('budgets');
                  setEditingBudget(null);
                }}
              >
                الميزانيات ({String(books.length)})
              </button>
              <button
                type="button"
                role="tab"
                className="qy-cash__sheet-tab"
                aria-selected={manageTab === 'goals'}
                onClick={() => setManageTab('goals')}
              >
                {mode === 'personal' ? 'أهداف الادخار' : 'أهداف الاحتياطي'}
              </button>
            </div>

            {manageTab === 'budgets' ? (
              editingBudget !== null ? (
                <BudgetEditor
                  budget={editingBudget === 'new' ? null : editingBudget}
                  categories={cashbookSuggestions}
                  mode={mode}
                  defaultCurrency={viewCurrency}
                  onCancel={() => setEditingBudget(null)}
                  onSaved={(saved) => {
                    setEditingBudget(null);
                    setSelectedCurrency(saved.currency);
                    setSelectedBudgetId(saved.id);
                    setSavedNotice('تم حفظ الميزانية بنجاح.');
                  }}
                />
              ) : (
                <div className="qy-stack">
                  <button
                    type="button"
                    className="qy-budgets__action-btn qy-budgets__action-btn--primary"
                    data-testid="budget-create-new"
                    onClick={() => setEditingBudget('new')}
                  >
                    <Plus size={18} aria-hidden="true" />
                    <span>إنشاء ميزانية جديدة</span>
                  </button>

                  {books.length === 0 ? (
                    <div className="qy-cash__empty">
                      <p className="qy-muted">لا توجد ميزانيات محفوظة بعد.</p>
                    </div>
                  ) : (
                    <div className="qy-budgets__manage-list">
                      {books.map((b) => (
                        <div key={b.id} className="qy-budgets__manage-item">
                          <div className="qy-budgets__manage-info">
                            <strong>{b.name}</strong>
                            <span className="qy-cash__sub">
                              {fullCurrencyName(b.currency)} · {formatDay(b.period.start)} —{' '}
                              {formatDay(b.period.end)} · {String(b.lines.length)} بنود
                            </span>
                          </div>
                          <div className="qy-budgets__manage-btns">
                            <button
                              type="button"
                              className="qy-budgets__mini-btn qy-budgets__mini-btn--ghost"
                              aria-label={`تعديل ${b.name}`}
                              onClick={() => setEditingBudget(b)}
                            >
                              <Pencil size={15} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="qy-budgets__mini-btn qy-budgets__mini-btn--ghost"
                              aria-label={`حذف ${b.name}`}
                              onClick={() => deleteBudgetById(b.id)}
                            >
                              <Trash2 size={15} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            ) : (
              <SavingsGoalsPanel mode={mode} defaultCurrency={viewCurrency} />
            )}
          </div>
        </div>
      ) : null}

      {/* MODAL 5: "الوتيرة والتنبيهات" (Pace Analytics + Alert Threshold Preferences + Business Surplus/Deficit) */}
      {activeSheet === 'pace' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="الوتيرة والتنبيهات"
          onClick={() => setActiveSheet(null)}
        >
          <div className="qy-cash__sheet-panel" onClick={(event) => event.stopPropagation()}>
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">الوتيرة والتنبيهات</h2>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="qy-budgets__pace-card">
              <div className="qy-budgets__pace-row">
                <span>نسبة الإنفاق الفعلي</span>
                <strong className="qy-budgets__num" dir="ltr">
                  {String(spentPercent)}%
                </strong>
              </div>
              <div className="qy-budgets__pace-row">
                <span>المنقضي من الفترة</span>
                <strong className="qy-budgets__num" dir="ltr">
                  {String(elapsedPct)}%
                </strong>
              </div>
              <div className="qy-budgets__pace-row">
                <span>المتاح اليوم</span>
                <strong>
                  <bdi className="qy-budgets__num" dir="ltr">
                    {availableTodayDisplay}
                  </bdi>{' '}
                  {viewCurName}
                </strong>
              </div>
              {mode === 'business' && businessIncome !== null && activeBudget !== null ? (
                <>
                  <div className="qy-budgets__pace-divider" />
                  <div className="qy-budgets__pace-row">
                    <span>الدخل المسجّل في الفترة</span>
                    <strong>
                      <bdi className="qy-budgets__num" dir="ltr">
                        {formatDisplayIn(activeBudget.currency, businessIncome)}
                      </bdi>{' '}
                      {viewCurName}
                    </strong>
                  </div>
                  <div className="qy-budgets__pace-row">
                    <span>
                      {subtractAmounts(businessIncome, plannedMinor) < 0 ? 'العجز المتوقع' : 'الفائض المتوقع'}
                    </span>
                    <strong>
                      <bdi className="qy-budgets__num" dir="ltr">
                        {formatDisplayIn(
                          activeBudget.currency,
                          absAmount(subtractAmounts(businessIncome, plannedMinor)),
                        )}
                      </bdi>{' '}
                      {viewCurName}
                    </strong>
                  </div>
                </>
              ) : null}
            </div>

            <div className="qy-budgets__alert-settings">
              <label className="qy-budgets__toggle-row">
                <span>تنبيه عند الاقتراب من السقف</span>
                <input
                  type="checkbox"
                  checked={alertPrefs.warnNear}
                  onChange={(event) =>
                    budgetAlertsStore.update((c) => ({ ...c, warnNear: event.target.checked }))
                  }
                />
              </label>

              {alertPrefs.warnNear ? (
                <div className="qy-budgets__threshold-row">
                  <span className="qy-cash__sub">نسبة التنبيه</span>
                  <div className="qy-cash__seg" role="group" aria-label="نسبة التنبيه">
                    {[70, 80, 90].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        aria-pressed={alertPrefs.nearPercent === pct}
                        onClick={() => budgetAlertsStore.update((c) => ({ ...c, nearPercent: pct }))}
                      >
                        {String(pct)}%
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <label className="qy-budgets__toggle-row">
                <span>تنبيه عند تجاوز السقف (100%+)</span>
                <input
                  type="checkbox"
                  checked={alertPrefs.warnOver}
                  onChange={(event) =>
                    budgetAlertsStore.update((c) => ({ ...c, warnOver: event.target.checked }))
                  }
                />
              </label>

              <label className="qy-budgets__toggle-row">
                <span>تنبيه تسارع وتيرة الصرف</span>
                <input
                  type="checkbox"
                  checked={alertPrefs.warnPace}
                  onChange={(event) =>
                    budgetAlertsStore.update((c) => ({ ...c, warnPace: event.target.checked }))
                  }
                />
              </label>
            </div>
          </div>
        </div>
      ) : null}

      {/* MODAL 6: Top Bar Notifications Sheet */}
      {activeSheet === 'notifications' ? (
        <div
          className="qy-cash__sheet"
          role="dialog"
          aria-modal="true"
          aria-label="تنبيهات الميزانية"
          onClick={() => setActiveSheet(null)}
        >
          <div className="qy-cash__sheet-panel" onClick={(event) => event.stopPropagation()}>
            <div className="qy-cash__sheet-head">
              <h2 className="qy-cash__sheet-title">تنبيهات الميزانية</h2>
              <button
                type="button"
                className="qy-cash__close-btn"
                aria-label="إغلاق"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {alerts.length === 0 ? (
              <div className="qy-cash__empty">
                <p className="qy-muted">الصرف على المسار — لا توجد تنبيهات حالياً.</p>
              </div>
            ) : (
              <div className="qy-cash__notif-list">
                {alerts.map((alert) => (
                  <div key={alert.id} className="qy-budgets__alert-item">
                    <span className={`qy-budgets__dot qy-budgets__dot--${alert.tone}`} aria-hidden="true" />
                    <span>{alert.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Receipt Preview Lightbox */}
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
    </section>
  );
}

function BudgetEditor({
  budget,
  categories,
  mode,
  defaultCurrency,
  onCancel,
  onSaved,
}: {
  readonly budget: Budget | null;
  readonly categories: readonly string[];
  readonly mode: Mode;
  readonly defaultCurrency: string;
  readonly onCancel: () => void;
  readonly onSaved: (budget: Budget) => void;
}) {
  const [name, setName] = useState(budget?.name ?? '');
  const [currency, setCurrency] = useState(budget?.currency ?? defaultCurrency);
  const [month, setMonth] = useState((budget?.period.start ?? todayIso()).slice(0, 7));
  const [drafts, setDrafts] = useState<readonly DraftLine[]>(() =>
    budget === null
      ? [newDraft()]
      : budget.lines.map((line) =>
          newDraft(
            line.category,
            amountTextPlain(line.budgetedMinor, exponentOf(budget.currency)),
            line.responsible,
          ),
        ),
  );
  const [refusal, setRefusal] = useState<BudgetRefusal | null>(null);

  const period = month.length === 7 ? monthPeriod(month + '-01') : null;
  const template = BUDGET_TEMPLATES[mode];

  const applyTemplate = (): void => {
    if (name.trim() === '') setName(template.name);
    setDrafts(template.categories.map((cat) => newDraft(cat, '', '')));
    setRefusal(null);
  };

  const update = (key: string, patch: Partial<DraftLine>): void => {
    setDrafts((current) => current.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));
  };

  const submit = (): void => {
    if (period === null) {
      setRefusal('periodInvalid');
      return;
    }
    const input: BudgetInput = {
      name,
      currency,
      start: period.start,
      end: period.end,
      lines: drafts.map((draft) => ({
        category: draft.category,
        amountText: draft.amountText,
        responsible: mode === 'business' ? draft.responsible : '',
      })),
    };
    const result = saveBudget(input, budget?.id ?? null);
    if (!result.ok) {
      setRefusal(result.code);
      return;
    }
    // A line category he typed himself joins the one list the expense sheet reads too.
    for (const line of input.lines) rememberCategory(line.category, 'EXPENSE', mode);
    setRefusal(null);
    onSaved(result.value);
  };

  return (
    <form
      className="qy-cash__form"
      data-testid="budget-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="qy-budgets__sheet-bar">
        <strong className="qy-cash__section-title">{budget === null ? S.add : S.edit}</strong>
        {budget === null ? (
          <button
            type="button"
            className="qy-budgets__mini-btn qy-budgets__mini-btn--purple"
            data-testid="budget-apply-template"
            onClick={applyTemplate}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>{mode === 'personal' ? 'قالب البيت' : 'قالب المتجر'}</span>
          </button>
        ) : null}
      </div>

      <label className="qy-cash__field">
        <span>{S.name}</span>
        <input
          value={name}
          placeholder={mode === 'business' ? 'مثال: ميزانية تشغيلية، رواتب، مشتريات' : 'مثال: ميزانية الشهر'}
          onChange={(event) => setName(event.target.value)}
          autoComplete="off"
        />
      </label>

      <div className="qy-cash__grid">
        <label className="qy-cash__field">
          <span>{S.currency}</span>
          <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {CURRENCIES.map((row) => (
              <option key={row.code} value={row.code}>
                {row.nameAr}
              </option>
            ))}
          </select>
        </label>

        <label className="qy-cash__field">
          <span>{S.month}</span>
          <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        </label>
      </div>

      <div className="qy-budgets__drafts">
        {drafts.map((draft) => (
          <div key={draft.key} className="qy-budgets__draft-card">
            <div className="qy-cash__grid">
              <label className="qy-cash__field">
                <span>{S.lineCategory}</span>
                <input
                  value={draft.category}
                  list="qy-budget-categories"
                  onChange={(event) => update(draft.key, { category: event.target.value })}
                  autoComplete="off"
                />
              </label>
              <label className="qy-cash__field">
                <span>{S.lineAmount}</span>
                <AmountInput
                  value={draft.amountText}
                  placeholder="0"
                  onValueChange={(next) => update(draft.key, { amountText: next })}
                />
              </label>
            </div>
            {mode === 'business' ? (
              <label className="qy-cash__field">
                <span>{S.lineResponsible}</span>
                <input
                  value={draft.responsible}
                  onChange={(event) => update(draft.key, { responsible: event.target.value })}
                  autoComplete="off"
                />
              </label>
            ) : null}
            {drafts.length > 1 ? (
              <button
                type="button"
                className="qy-budgets__mini-btn qy-budgets__mini-btn--ghost"
                onClick={() => setDrafts((current) => current.filter((row) => row.key !== draft.key))}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>{S.removeLine}</span>
              </button>
            ) : null}
          </div>
        ))}
      </div>

      <datalist id="qy-budget-categories">
        {categories.map((category) => (
          <option key={category} value={category} />
        ))}
      </datalist>

      <button
        type="button"
        className="qy-budgets__mini-btn qy-budgets__mini-btn--ghost"
        onClick={() => setDrafts((current) => [...current, newDraft()])}
      >
        <Plus size={15} aria-hidden="true" />
        <span>{S.addLine}</span>
      </button>

      {refusal === null ? null : (
        <p className="qy-cash__error" role="alert" data-testid="refusal">
          {REFUSALS[refusal]}
        </p>
      )}

      <div className="qy-budgets__quick-actions">
        <button type="submit" className="qy-budgets__action-btn qy-budgets__action-btn--primary">
          {S.save}
        </button>
        <button
          type="button"
          className="qy-budgets__action-btn qy-budgets__action-btn--expense"
          onClick={onCancel}
        >
          {S.cancel}
        </button>
      </div>
    </form>
  );
}

function SavingsGoalsPanel({
  mode,
  defaultCurrency,
}: {
  readonly mode: Mode;
  readonly defaultCurrency: string;
}) {
  const goals = useStored(goalsStore);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [targetText, setTargetText] = useState('');
  const [initialText, setInitialText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [contributingId, setContributingId] = useState<string | null>(null);
  const [contribText, setContribText] = useState('');
  const [contribError, setContribError] = useState<string | null>(null);

  const submitGoal = (): void => {
    const res = addSavingsGoal({ name, currency, targetText, initialText, targetDate: '' });
    if (!res.ok) {
      setError(GOAL_REFUSALS[res.code]);
      return;
    }
    setName('');
    setTargetText('');
    setInitialText('');
    setError(null);
    setAdding(false);
  };

  const submitContribution = (goal: SavingsGoal): void => {
    const res = contributeSavingsGoal(goal.id, contribText);
    if (!res.ok) {
      setContribError(GOAL_REFUSALS[res.code]);
      return;
    }
    setContribText('');
    setContribError(null);
    setContributingId(null);
  };

  return (
    <div className="qy-stack" data-testid="savings-goals">
      <div className="qy-budgets__sheet-bar">
        <span className="qy-inline">
          <Target size={17} color="#6D28D9" aria-hidden="true" />
          <strong>{mode === 'personal' ? 'أهداف الادخار' : 'أهداف الاحتياطي'}</strong>
        </span>
        <button
          type="button"
          className="qy-budgets__mini-btn qy-budgets__mini-btn--purple"
          onClick={() => {
            setAdding((v) => !v);
            setError(null);
          }}
        >
          <Plus size={15} aria-hidden="true" />
          <span>{adding ? S.cancel : 'هدف جديد'}</span>
        </button>
      </div>

      {adding ? (
        <form
          className="qy-cash__form"
          onSubmit={(e) => {
            e.preventDefault();
            submitGoal();
          }}
        >
          <label className="qy-cash__field">
            <span>اسم الهدف</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={mode === 'personal' ? 'صندوق طوارئ، سفر...' : 'احتياطي بضاعة، توسّع...'}
              maxLength={60}
            />
          </label>
          <div className="qy-cash__grid">
            <label className="qy-cash__field">
              <span>المستهدف</span>
              <AmountInput value={targetText} onValueChange={setTargetText} placeholder="0" />
            </label>
            <label className="qy-cash__field">
              <span>العملة</span>
              <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((row) => (
                  <option key={row.code} value={row.code}>
                    {row.nameAr}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {error !== null ? <p className="qy-cash__error">{error}</p> : null}
          <button type="submit" className="qy-budgets__action-btn qy-budgets__action-btn--primary">
            حفظ الهدف
          </button>
        </form>
      ) : null}

      {goals.length === 0 ? (
        <div className="qy-cash__empty">
          <p className="qy-muted">لا توجد أهداف محفوظة بعد.</p>
        </div>
      ) : (
        <div className="qy-budgets__lines-list">
          {goals.map((goal) => {
            const pct = goalPercent(goal);
            const rem = goalRemaining(goal);
            return (
              <div key={goal.id} className="qy-budgets__line-card">
                <div className="qy-budgets__line-top">
                  <strong>{goal.name}</strong>
                  <span className="qy-budgets__line-state qy-budgets__line-state--ok">
                    {rem === 0 ? 'مكتمل' : `${String(pct)}%`}
                  </span>
                </div>
                <div className="qy-budgets__line-bar">
                  <span
                    className="qy-budgets__line-bar-fill qy-budgets__line-bar-fill--ok"
                    style={{ inlineSize: `${String(pct)}%` }}
                  />
                </div>
                <div className="qy-budgets__line-foot">
                  <span className="qy-cash__sub">
                    {formatDisplayIn(goal.currency, goal.savedMinor)} /{' '}
                    {formatDisplayIn(goal.currency, goal.targetMinor)} {fullCurrencyName(goal.currency)}
                  </span>
                  <div className="qy-budgets__manage-btns">
                    {rem > 0 ? (
                      <button
                        type="button"
                        className="qy-budgets__mini-btn qy-budgets__mini-btn--purple"
                        onClick={() => setContributingId(goal.id)}
                      >
                        + مبلغ
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="qy-budgets__mini-btn qy-budgets__mini-btn--ghost"
                      aria-label="حذف الهدف"
                      onClick={() => deleteSavingsGoal(goal.id)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                {contributingId === goal.id ? (
                  <form
                    className="qy-budgets__sheet-bar"
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitContribution(goal);
                    }}
                  >
                    <AmountInput
                      className="qy-cash__search-input"
                      style={{ paddingInlineStart: 12 }}
                      value={contribText}
                      placeholder="المبلغ المضاف"
                      onValueChange={setContribText}
                    />
                    <button type="submit" className="qy-budgets__mini-btn qy-budgets__mini-btn--purple">
                      إضافة
                    </button>
                    {contribError !== null ? <p className="qy-cash__error">{contribError}</p> : null}
                  </form>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
