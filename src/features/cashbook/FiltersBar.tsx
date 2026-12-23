import {
  NO_FILTER,
  type FeedFilter,
  type KindFilter,
  type PeriodPreset,
  type SourceFilter,
  type StatusFilter,
} from './filters';
import { cashStrings as S } from './strings';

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
 * The feed's filters.
 *
 * They stay open above the feed, so a merchant on a 360px screen reaches every one of them without hunting for a
 * toggle, and every control is a labelled form field with a 1rem text size, so the phone does not zoom on focus.
 * The grid is `minmax(min(100%, 8rem), 1fr)`: two columns at 360px, four on a desktop, and no control ever wider
 * than the screen. The summary says how many fields are narrowing the view, so a merchant who scrolled past it
 * still knows why the feed is short.
 */
export function FiltersBar({ filter, onChange, categories, currencies, activeCount }: Props) {
  const set = <K extends keyof FeedFilter>(key: K, value: FeedFilter[K]) =>
    onChange({ ...filter, [key]: value });

  return (
    <details className="qy-cash__filters" open data-testid="cashbook-filters">
      <summary className="qy-cash__filters-summary">
        {S.filterTitle}
        {activeCount === 0 ? null : <span className="qy-cash__tag">{String(activeCount)}</span>}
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
                {currency}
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
          {S.filterText}
          <input
            data-testid="cashbook-filter-text"
            type="search"
            value={filter.text}
            onChange={(event) => set('text', event.target.value)}
          />
        </label>

        <label className="qy-cash__field">
          {S.filterMinAmount}
          <input
            data-testid="cashbook-filter-min"
            inputMode="decimal"
            value={filter.minAmount}
            onChange={(event) => set('minAmount', event.target.value)}
          />
        </label>

        <label className="qy-cash__field">
          {S.filterMaxAmount}
          <input
            data-testid="cashbook-filter-max"
            inputMode="decimal"
            value={filter.maxAmount}
            onChange={(event) => set('maxAmount', event.target.value)}
          />
        </label>

        <div className="qy-cash__filter-reset">
          <button type="button" data-testid="cashbook-filter-reset" onClick={() => onChange(NO_FILTER)}>
            {S.filterReset}
          </button>
        </div>
      </div>
    </details>
  );
}
