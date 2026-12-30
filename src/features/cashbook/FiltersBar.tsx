import { useState } from 'react';
import { ChevronDown, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { AmountInput } from '../../components/AmountInput';
import {
  NO_FILTER,
  type FeedFilter,
  type KindFilter,
  type PeriodPreset,
  type SourceFilter,
  type StatusFilter,
} from './filters';
import { cashStrings as S } from './strings';
import { fullCurrencyName } from './flags';

export interface FilterPreview {
  readonly count: number;
  readonly error: string | null;
}

interface Props {
  readonly filter: FeedFilter;
  readonly onChange: (next: FeedFilter) => void;
  readonly categories: readonly string[];
  readonly currencies: readonly string[];
  readonly activeCount: number;
  /** Controlled open state so the parent sheet can hide the movements list while filtering. */
  readonly open?: boolean;
  readonly onOpenChange?: (next: boolean) => void;
  /** Computes live match count and validation error for a draft candidate before Apply. */
  readonly getPreview?: (candidate: FeedFilter) => FilterPreview;
}

type ExtraFilterFields = Pick<
  FeedFilter,
  'category' | 'currency' | 'source' | 'status' | 'minAmount' | 'maxAmount'
>;

const EMPTY_EXTRAS: ExtraFilterFields = {
  category: '',
  currency: '',
  source: 'all',
  status: 'all',
  minAmount: '',
  maxAmount: '',
};

function extrasOf(filter: FeedFilter): ExtraFilterFields {
  return {
    category: filter.category,
    currency: filter.currency,
    source: filter.source,
    status: filter.status,
    minAmount: filter.minAmount,
    maxAmount: filter.maxAmount,
  };
}

function options(values: readonly string[], current: string): readonly string[] {
  return current !== '' && !values.includes(current) ? [...values, current] : values;
}

const SOURCE_LABELS: Readonly<Record<Exclude<SourceFilter, 'all'>, string>> = {
  MANUAL: S.sourceManual,
  AUTO_CUSTOMER: S.sourceCustomer,
  AUTO_SUPPLIER: S.sourceSupplier,
};

const STATUS_LABELS: Readonly<Record<Exclude<StatusFilter, 'all'>, string>> = {
  active: S.statusActive,
  cancelled: S.statusCancelled,
};

function formatApplyLabel(preview: FilterPreview | null): string {
  if (preview === null) return 'تطبيق';
  if (preview.error !== null) return 'عرض النتائج';
  if (preview.count === 0) return 'لا نتائج مطابقة';
  if (preview.count === 1) return 'عرض حركة واحدة';
  return `عرض النتائج (${String(preview.count)})`;
}

/**
 * The feed's filter controls:
 * - Essentials (kind, period, date range) stay immediately visible and update the list live.
 * - Secondary filters (category, currency, source, status, amount range) open in a calm, draft-based
 *   panel that hides the movements list temporarily while choosing, showing a live preview count on the
 *   «عرض النتائج» Apply button so changes commit cleanly in one tap.
 */
export function FiltersBar({
  filter,
  onChange,
  categories,
  currencies,
  activeCount,
  open,
  onOpenChange,
  getPreview,
}: Props) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [draftExtras, setDraftExtras] = useState<ExtraFilterFields>(() => extrasOf(filter));

  const isOpen = open ?? internalOpen;

  const setOpenState = (next: boolean): void => {
    if (onOpenChange !== undefined) {
      onOpenChange(next);
    } else {
      setInternalOpen(next);
    }
  };

  const openDrawer = (): void => {
    setDraftExtras(extrasOf(filter));
    setOpenState(true);
  };

  const cancelDrawer = (): void => {
    setDraftExtras(extrasOf(filter));
    setOpenState(false);
  };

  const toggleDrawer = (): void => {
    if (isOpen) {
      cancelDrawer();
    } else {
      openDrawer();
    }
  };

  const setEssential = <K extends keyof FeedFilter>(key: K, value: FeedFilter[K]): void => {
    onChange({ ...filter, [key]: value });
  };

  const setDraft = <K extends keyof ExtraFilterFields>(key: K, value: ExtraFilterFields[K]): void => {
    setDraftExtras((prev) => ({ ...prev, [key]: value }));
  };

  const candidateFilter: FeedFilter = { ...filter, ...draftExtras };
  const preview = isOpen && getPreview !== undefined ? getPreview(candidateFilter) : null;

  const applyDraft = (): void => {
    if (preview !== null && preview.error !== null) return;
    onChange(candidateFilter);
    setOpenState(false);
  };

  const resetAll = (): void => {
    setDraftExtras(EMPTY_EXTRAS);
    onChange(NO_FILTER);
    setOpenState(false);
  };

  const extraActiveParts: string[] = [];
  if (filter.category !== '') extraActiveParts.push(`${S.filterCategory}: ${filter.category}`);
  if (filter.currency !== '')
    extraActiveParts.push(`${S.filterCurrency}: ${fullCurrencyName(filter.currency)}`);
  if (filter.source !== 'all') extraActiveParts.push(`${S.filterSource}: ${SOURCE_LABELS[filter.source]}`);
  if (filter.status !== 'all') extraActiveParts.push(`${S.filterStatus}: ${STATUS_LABELS[filter.status]}`);
  if (filter.minAmount.trim() !== '')
    extraActiveParts.push(`${S.filterMinAmount}: ${filter.minAmount.trim()}`);
  if (filter.maxAmount.trim() !== '')
    extraActiveParts.push(`${S.filterMaxAmount}: ${filter.maxAmount.trim()}`);
  const extraCount = extraActiveParts.length;

  const draftExtraCount =
    (draftExtras.category !== '' ? 1 : 0) +
    (draftExtras.currency !== '' ? 1 : 0) +
    (draftExtras.source !== 'all' ? 1 : 0) +
    (draftExtras.status !== 'all' ? 1 : 0) +
    (draftExtras.minAmount.trim() !== '' || draftExtras.maxAmount.trim() !== '' ? 1 : 0);

  return (
    <div className="qy-mov__filters-wrap" data-testid="cashbook-filters">
      {/* Always-visible essential controls: Kind, Period, and Date Range */}
      <div className="qy-mov__essentials">
        <div className="qy-mov__filter-row qy-mov__filter-row--2">
          <label className="qy-mov__field">
            <span>{S.filterKind}</span>
            <select
              data-testid="cashbook-filter-kind"
              value={filter.kind}
              onChange={(event) => setEssential('kind', event.target.value as KindFilter)}
            >
              <option value="all">{S.all}</option>
              <option value="INCOME">{S.income}</option>
              <option value="EXPENSE">{S.expense}</option>
            </select>
          </label>

          <label className="qy-mov__field">
            <span>{S.filterPeriod}</span>
            <select
              data-testid="cashbook-filter-period"
              value={filter.period}
              onChange={(event) => setEssential('period', event.target.value as PeriodPreset)}
            >
              <option value="all">{S.periodAll}</option>
              <option value="day">{S.periodDay}</option>
              <option value="week">{S.periodWeek}</option>
              <option value="month">{S.periodMonth}</option>
              <option value="year">{S.periodYear}</option>
            </select>
          </label>
        </div>

        <fieldset className="qy-mov__range-box">
          <legend>نطاق التاريخ</legend>
          <div className="qy-mov__range-inputs">
            <label className="qy-mov__field qy-mov__field--compact">
              <span>{S.filterFrom}</span>
              <input
                data-testid="cashbook-filter-from"
                type="date"
                value={filter.from}
                onChange={(event) => setEssential('from', event.target.value)}
              />
            </label>
            <label className="qy-mov__field qy-mov__field--compact">
              <span>{S.filterTo}</span>
              <input
                data-testid="cashbook-filter-to"
                type="date"
                value={filter.to}
                onChange={(event) => setEssential('to', event.target.value)}
              />
            </label>
          </div>
        </fieldset>
      </div>

      {/* Compact filter button + single reset action */}
      <div className="qy-mov__filter-bar">
        <button
          type="button"
          className="qy-mov__filter-trigger"
          data-testid="cashbook-filters-toggle"
          aria-expanded={isOpen}
          data-active={extraCount > 0 ? 'true' : 'false'}
          onClick={toggleDrawer}
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>فلتر</span>
          {extraCount > 0 ? <span className="qy-mov__filter-badge">{String(extraCount)}</span> : null}
          <ChevronDown
            size={15}
            className="qy-mov__filters-chev"
            data-open={isOpen ? 'true' : 'false'}
            aria-hidden="true"
          />
        </button>

        {!isOpen && extraCount > 0 ? (
          <p className="qy-mov__active-summary" title={extraActiveParts.join(' · ')}>
            {extraActiveParts.join(' · ')}
          </p>
        ) : (
          <span className="qy-mov__filters-hint">
            {isOpen
              ? 'اختر الفلاتر ثم اضغط عرض النتائج'
              : activeCount === 0
                ? 'عرض جميع الحركات'
                : `${String(activeCount)} ${activeCount === 1 ? 'فلتر نشط' : 'فلاتر نشطة'}`}
          </span>
        )}

        <button
          type="button"
          className="qy-mov__reset-btn"
          data-testid="cashbook-filter-reset"
          disabled={activeCount === 0 && draftExtraCount === 0}
          onClick={resetAll}
        >
          <RotateCcw size={14} aria-hidden="true" />
          <span>مسح</span>
        </button>
      </div>

      {/* Dedicated Draft Filter Panel — replaces list view cleanly until Apply or Cancel */}
      {isOpen ? (
        <div
          className="qy-mov__filters-drawer"
          data-testid="cashbook-filters-drawer"
          role="region"
          aria-label="فلاتر إضافية"
        >
          <div className="qy-mov__drawer-head">
            <div className="qy-mov__drawer-title-wrap">
              <h3 className="qy-mov__drawer-title">فلاتر إضافية</h3>
              <p className="qy-mov__drawer-sub">تختفي القائمة مؤقتاً لتختار بهدوء قبل التطبيق</p>
            </div>
            <button
              type="button"
              className="qy-mov__drawer-close"
              aria-label="إغلاق الفلاتر دون تطبيق"
              onClick={cancelDrawer}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          <div className="qy-mov__filter-row qy-mov__filter-row--2">
            <label className="qy-mov__field">
              <span>{S.filterCategory}</span>
              <select
                data-testid="cashbook-filter-category"
                value={draftExtras.category}
                onChange={(event) => setDraft('category', event.target.value)}
              >
                <option value="">{S.all}</option>
                {options(categories, draftExtras.category).map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </label>

            <label className="qy-mov__field">
              <span>{S.filterCurrency}</span>
              <select
                data-testid="cashbook-filter-currency"
                value={draftExtras.currency}
                onChange={(event) => setDraft('currency', event.target.value)}
              >
                <option value="">{S.all}</option>
                {options(currencies, draftExtras.currency).map((currency) => (
                  <option key={currency} value={currency}>
                    {fullCurrencyName(currency)}
                  </option>
                ))}
              </select>
            </label>

            <label className="qy-mov__field">
              <span>{S.filterSource}</span>
              <select
                data-testid="cashbook-filter-source"
                value={draftExtras.source}
                onChange={(event) => setDraft('source', event.target.value as SourceFilter)}
              >
                <option value="all">{S.all}</option>
                <option value="MANUAL">{S.sourceManual}</option>
                <option value="AUTO_CUSTOMER">{S.sourceCustomer}</option>
                <option value="AUTO_SUPPLIER">{S.sourceSupplier}</option>
              </select>
            </label>

            <label className="qy-mov__field">
              <span>{S.filterStatus}</span>
              <select
                data-testid="cashbook-filter-status"
                value={draftExtras.status}
                onChange={(event) => setDraft('status', event.target.value as StatusFilter)}
              >
                <option value="all">{S.all}</option>
                <option value="active">{S.statusActive}</option>
                <option value="cancelled">{S.statusCancelled}</option>
              </select>
            </label>
          </div>

          <fieldset className="qy-mov__range-box">
            <legend>نطاق المبلغ</legend>
            <div className="qy-mov__range-inputs">
              <label className="qy-mov__field qy-mov__field--compact">
                <span>{S.filterMinAmount}</span>
                <AmountInput
                  data-testid="cashbook-filter-min"
                  placeholder="0"
                  value={draftExtras.minAmount}
                  onValueChange={(next) => setDraft('minAmount', next)}
                />
              </label>
              <label className="qy-mov__field qy-mov__field--compact">
                <span>{S.filterMaxAmount}</span>
                <AmountInput
                  data-testid="cashbook-filter-max"
                  placeholder="∞"
                  value={draftExtras.maxAmount}
                  onValueChange={(next) => setDraft('maxAmount', next)}
                />
              </label>
            </div>
          </fieldset>

          {preview !== null && preview.error !== null ? (
            <p className="qy-cash__error" role="alert" data-testid="cashbook-filter-preview-error">
              {preview.error}
            </p>
          ) : null}

          <div className="qy-mov__drawer-actions">
            <button
              type="button"
              className="qy-mov__apply-btn"
              data-testid="cashbook-filters-apply"
              disabled={preview !== null && preview.error !== null}
              onClick={applyDraft}
            >
              {formatApplyLabel(preview)}
            </button>

            <div className="qy-mov__drawer-secondary">
              <button
                type="button"
                className="qy-mov__ghost-btn"
                data-testid="cashbook-filters-clear-extra"
                disabled={draftExtraCount === 0}
                onClick={() => setDraftExtras(EMPTY_EXTRAS)}
              >
                مسح الإضافية
              </button>
              <button
                type="button"
                className="qy-mov__ghost-btn"
                data-testid="cashbook-filters-cancel"
                onClick={cancelDrawer}
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
