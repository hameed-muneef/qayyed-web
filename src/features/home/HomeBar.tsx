import { useMemo, useState } from 'react';
import { Eye, EyeOff, Search, X } from 'lucide-react';
import { useRouter } from '../../app/router';
import { useStored } from '../debts/useStored';
import { useStored as useWritable } from '../settings/hooks';
import { partiesStore } from '../debts/store';
import { businessStore, prefsStore } from '../settings/store';
import { setBook } from '../../lib/storage';
import { privacyStore } from '../../lib/privacy';
import { useMode } from '../../i18n/mode';
import type { StringKey } from '../../i18n';

/**
 * The home screen's own bar: whose book this is, which book is open, the privacy toggle and a quick search.
 *
 * Everything here is display. The switch writes the same preference the settings screen writes, and the eye only
 * decides whether a figure is printed; no book is created behind the merchant's back and no stored value changes.
 */
export function HomeBar({ tx }: { readonly tx: (key: StringKey) => string }) {
  const mode = useMode();
  const hidden = useStored(privacyStore);
  const [privacy, setPrivacy] = useWritable(privacyStore);
  const [prefs, writePrefs] = useWritable(prefsStore);
  const book = useStored(businessStore);
  const parties = useStored(partiesStore);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const router = useRouter();

  const name =
    mode === 'personal' ? tx('home.barPersonal') : book.name !== '' ? book.name : tx('home.barBusiness');
  const found = useMemo(() => {
    const needle = query.trim();
    if (needle === '') return [];
    return parties.filter((party) => party.name.includes(needle)).slice(0, 6);
  }, [parties, query]);

  const switchTo = (next: 'business' | 'personal'): void => {
    if (next === prefs.mode) return;
    writePrefs({ ...prefs, mode: next });
    setBook(next);
    window.location.replace(window.location.pathname + '#/');
    window.location.reload();
  };

  return (
    <section className="qy-homebar" data-testid="home-bar">
      <div className="qy-homebar__row">
        <span className="qy-homebar__name" data-testid="home-bar-name">
          {name}
        </span>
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
        >
          <div className="qy-sheet__panel">
            <div className="qy-sheet__head">
              <h2 className="qy-card__title">{tx('home.search')}</h2>
              <button
                type="button"
                className="qy-homebar__icon"
                aria-label={tx('home.close')}
                onClick={() => {
                  setSearching(false);
                  setQuery('');
                }}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <input
              className="qy-input"
              autoFocus
              placeholder={tx('home.searchPlaceholder')}
              aria-label={tx('home.searchPlaceholder')}
              data-testid="home-search-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {found.length === 0 ? (
              <p className="qy-caption">
                {query.trim() === '' ? tx('home.searchHint') : tx('home.searchNone')}
              </p>
            ) : (
              <ul className="qy-lines">
                {found.map((party) => (
                  <li key={party.id}>
                    <button
                      type="button"
                      className="qy-row qy-row--button"
                      onClick={() => {
                        setSearching(false);
                        setQuery('');
                        router.navigate('/debts');
                      }}
                    >
                      <span>{party.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
