import { useMemo, useState } from 'react';
import { Eye, EyeOff, Search, X } from 'lucide-react';
import { useRouter } from '../../app/router';
import { BookSwitcher } from '../../components/BookSwitcher';
import { useStored } from '../debts/useStored';
import { useStored as useWritable } from '../settings/hooks';
import { entriesStore, partiesStore } from '../debts/store';
import { cashbookStore } from '../cashbook/store';
import { budgetsStore } from '../budgets/store';
import { businessStore, prefsStore } from '../settings/store';
import { privacyStore } from '../../lib/privacy';
import { currencyLabel } from '../debts/format';
import { searchBook } from './globalSearch';
import type { HomeKey } from './strings';

/**
 * The home screen's own bar: whose book this is, multi-book switcher, quick mode toggle,
 * the privacy toggle, and global search across the whole book.
 */
export function HomeBar({ tx }: { readonly tx: (key: HomeKey) => string }) {
  const hidden = useStored(privacyStore);
  const [privacy, setPrivacy] = useWritable(privacyStore);
  const [prefs, writePrefs] = useWritable(prefsStore);
  const mode = prefs.mode;
  const book = useStored(businessStore);
  const parties = useStored(partiesStore);
  const entries = useStored(entriesStore);
  const cashRows = useStored(cashbookStore);
  const budgets = useStored(budgetsStore);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const router = useRouter();

  const name =
    book.name !== '' ? book.name : mode === 'personal' ? tx('home.barPersonal') : tx('home.barBusiness');

  const results = useMemo(
    () =>
      searchBook(query, {
        parties,
        cash: cashRows,
        entries,
        budgets,
      }),
    [query, parties, cashRows, entries, budgets],
  );

  const switchTo = (next: 'business' | 'personal'): void => {
    if (next === prefs.mode) return;
    writePrefs({ ...prefs, mode: next });
  };

  const closeSearch = (): void => {
    setSearching(false);
    setQuery('');
  };

  return (
    <section className="qy-homebar" data-testid="home-bar">
      <div className="qy-homebar__row">
        <div className="qy-inline" style={{ minWidth: 0 }}>
          <h1 className="qy-homebar__name" data-testid="home-bar-name">
            {name}
          </h1>
          <BookSwitcher variant="compact" />
        </div>
        <div className="qy-homebar__tools">
          <button
            type="button"
            className="qy-homebar__icon"
            aria-label={hidden ? tx('home.showAmounts') : tx('home.hideAmounts')}
            aria-pressed={privacy}
            data-testid="home-privacy"
            onClick={() => setPrivacy(!privacy)}
          >
            {hidden ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="qy-homebar__icon"
            aria-label={tx('home.search')}
            data-testid="home-search"
            onClick={() => setSearching(true)}
          >
            <Search size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="qy-segmented qy-homebar__mode" role="group" aria-label={tx('home.barMode')}>
        <button
          type="button"
          aria-pressed={mode === 'business'}
          data-testid="home-mode-business"
          onClick={() => switchTo('business')}
        >
          {tx('home.modeBusiness')}
        </button>
        <button
          type="button"
          aria-pressed={mode === 'personal'}
          data-testid="home-mode-personal"
          onClick={() => switchTo('personal')}
        >
          {tx('home.modePersonal')}
        </button>
      </div>

      {searching ? (
        <div
          className="qy-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={tx('home.search')}
          data-testid="home-search-sheet"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeSearch();
          }}
        >
          <div className="qy-sheet__panel">
            <div className="qy-sheet__handle" aria-hidden="true" />
            <div className="qy-sheet__head">
              <h2 className="qy-card__title">{tx('home.search')}</h2>
              <button
                type="button"
                className="qy-homebar__icon"
                aria-label={tx('home.close')}
                onClick={closeSearch}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <input
              className="qy-input"
              autoFocus
              placeholder="ابحث باسم شخص، تصنيف، ملاحظة، مبلغ، أو ميزانية"
              aria-label={tx('home.searchPlaceholder')}
              data-testid="home-search-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />

            {results.total === 0 ? (
              <p className="qy-caption">
                {query.trim() === '' ? tx('home.searchHint') : 'لا توجد نتائج مطابقة في دفترك.'}
              </p>
            ) : (
              <div className="qy-stack">
                {results.parties.length > 0 ? (
                  <div className="qy-search-group">
                    <span className="qy-search-group__title">
                      {mode === 'personal' ? 'الأشخاص' : 'العملاء والموردون'}
                    </span>
                    <ul className="qy-lines">
                      {results.parties.map((party) => (
                        <li key={party.id}>
                          <button
                            type="button"
                            className="qy-row qy-row--button"
                            onClick={() => {
                              closeSearch();
                              router.navigate('/debts');
                            }}
                          >
                            <span>{party.name}</span>
                            {party.phone ? (
                              <span className="qy-caption" dir="ltr">
                                {party.phone}
                              </span>
                            ) : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {results.cash.length > 0 ? (
                  <div className="qy-search-group">
                    <span className="qy-search-group__title">حركات الصندوق</span>
                    <ul className="qy-lines">
                      {results.cash.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            className="qy-row qy-row--button"
                            onClick={() => {
                              closeSearch();
                              router.navigate('/cashbook');
                            }}
                          >
                            <span>
                              {item.category}
                              {item.note ? ' · ' + item.note : ''}
                            </span>
                            <span className="qy-amount">
                              {hidden ? '••••' : item.amountText + ' ' + currencyLabel(item.currency)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {results.entries.length > 0 ? (
                  <div className="qy-search-group">
                    <span className="qy-search-group__title">قيود الديون</span>
                    <ul className="qy-lines">
                      {results.entries.map((entry) => (
                        <li key={entry.id}>
                          <button
                            type="button"
                            className="qy-row qy-row--button"
                            onClick={() => {
                              closeSearch();
                              router.navigate('/debts');
                            }}
                          >
                            <span>
                              {entry.partyName} · <span dir="ltr">{entry.reference}</span>
                            </span>
                            <span className="qy-amount">
                              {hidden ? '••••' : entry.amountText + ' ' + currencyLabel(entry.currency)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {results.budgets.length > 0 ? (
                  <div className="qy-search-group">
                    <span className="qy-search-group__title">الميزانيات</span>
                    <ul className="qy-lines">
                      {results.budgets.map((budget) => (
                        <li key={budget.id}>
                          <button
                            type="button"
                            className="qy-row qy-row--button"
                            onClick={() => {
                              closeSearch();
                              router.navigate('/budgets');
                            }}
                          >
                            <span>
                              {budget.name}
                              {budget.matchedCategory ? ' · ' + budget.matchedCategory : ''}
                            </span>
                            <span className="qy-caption">{currencyLabel(budget.currency)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
