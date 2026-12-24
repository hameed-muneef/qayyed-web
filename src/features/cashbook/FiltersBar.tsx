import { RotateCcw, SlidersHorizontal } from 'lucide-react';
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

interface Props {
  readonly filter: FeedFilter;
  readonly onChange: (next: FeedFilter) => void;
  readonly categories: readonly string[];
  readonly currencies: readonly string[];
  readonly activeCount: number;
}

function options(values: readonly string[], current: string): readonly string[] {
  return current !== '' && !values.includes(current) ? [...values, current] : values;
}

/**
 * The feed's filter bar: kind, period, category, currency, source, state, a from and a to day, and an amount
 * range, on top of the free-text box above it.
 *
 * It opens with the list rather than hiding behind a summary: a merchant who is told the screen filters has to be
 * able to see the controls that do it, and the owner asked for the bar back after it went behind a collapsed
 * drawer that read as "there is only the search box".
 */
export function FiltersBar({ filter, onChange, categories, currencies, activeCount }: Props) {
  const set = <K extends keyof FeedFilter>(key: K, value: FeedFilter[K]) =>
    onChange({ ...filter, [key]: value });

  return (
    <details className="qy-cash__filters" data-testid="cashbook-filters" open>
      <summary className="qy-cash__filters-summary">
        <span className="qy-cash__filters-summary-left">
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>فلاتر متقدمة (التصنيف، التاريخ، المبلغ، المصدر)</span>
        </span>
        {activeCount === 0 ? (
          <span className="qy-caption">عرض المزيد</span>
        ) : (
          <span className="qy-cash__filter-count">
            {String(activeCount)} {activeCount === 1 ? 'فلتر نشط' : 'فلاتر نشطة'}
          </span>
        )}
      </summary>

      <div className="qy-cash__filter-grid">
        <label className="qy-cash__field">
          {S.filterKind}
          <select
            data-testid="cashbook-filter-kind"
            value={filter.kind}
            onChange={(event) => set('kind', event.target.value as KindFilter)}
          >
            <option value="all">{S.all}</option>
            <option value="INCOME">{S.income}</option>
            <option value="EXPENSE">{S.expense}</option>
          </select>
        </label>

        <label className="qy-cash__field">
          {S.filterPeriod}
          <select
            data-testid="cashbook-filter-period"
            value={filter.period}
            onChange={(event) => set('period', event.target.value as PeriodPreset)}
          >
            <option value="all">{S.periodAll}</option>
            <option value="day">{S.periodDay}</option>
            <option value="week">{S.periodWeek}</option>
            <option value="month">{S.periodMonth}</option>
            <option value="year">{S.periodYear}</option>
          </select>
        </label>

        <label className="qy-cash__field">
          {S.filterCategory}
          <select
            data-testid="cashbook-filter-category"
            value={filter.category}
            onChange={(event) => set('category', event.target.value)}
          >
            <option value="">{S.all}</option>
            {options(categories, filter.category).map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </label>

        <label className="qy-cash__field">
          {S.filterCurrency}
          <select
            data-testid="cashbook-filter-currency"
            value={filter.currency}
            onChange={(event) => set('currency', event.target.value)}
          >
            <option value="">{S.all}</option>
            {options(currencies, filter.currency).map((currency) => (
              <option key={currency} value={currency}>
                {fullCurrencyName(currency)}
              </option>
            ))}
          </select>
        </label>

        <label className="qy-cash__field">
          {S.filterSource}
          <select
            data-testid="cashbook-filter-source"
            value={filter.source}
            onChange={(event) => set('source', event.target.value as SourceFilter)}
          >
            <option value="all">{S.all}</option>
            <option value="MANUAL">{S.sourceManual}</option>
            <option value="AUTO_CUSTOMER">{S.sourceCustomer}</option>
            <option value="AUTO_SUPPLIER">{S.sourceSupplier}</option>
          </select>
        </label>

        <label className="qy-cash__field">
          {S.filterStatus}
          <select
            data-testid="cashbook-filter-status"
            value={filter.status}
            onChange={(event) => set('status', event.target.value as StatusFilter)}
          >
            <option value="all">{S.all}</option>
            <option value="active">{S.statusActive}</option>
            <option value="cancelled">{S.statusCancelled}</option>
          </select>
        </label>

        <label className="qy-cash__field">
          {S.filterFrom}
          <input
            data-testid="cashbook-filter-from"
            type="date"
            value={filter.from}
            onChange={(event) => set('from', event.target.value)}
          />
        </label>

        <label className="qy-cash__field">
          {S.filterTo}
          <input
            data-testid="cashbook-filter-to"
            type="date"
            value={filter.to}
            onChange={(event) => set('to', event.target.value)}
          />
        </label>

        <label className="qy-cash__field">
          {S.filterMinAmount}
          <AmountInput
            data-testid="cashbook-filter-min"
            placeholder="0"
            value={filter.minAmount}
            onValueChange={(next) => set('minAmount', next)}
          />
        </label>

        <label className="qy-cash__field">
          {S.filterMaxAmount}
          <AmountInput
            data-testid="cashbook-filter-max"
            placeholder="∞"
            value={filter.maxAmount}
            onValueChange={(next) => set('maxAmount', next)}
          />
        </label>

        <div className="qy-cash__filter-reset">
          <button
            type="button"
            className="qy-btn qy-btn--tonal qy-btn--sm"
            data-testid="cashbook-filter-reset"
            onClick={() => onChange(NO_FILTER)}
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>{S.filterReset}</span>
          </button>
        </div>
      </div>
    </details>
  );
}
