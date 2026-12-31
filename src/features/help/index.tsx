/**
 * «مساعدة» — how this app actually works, in plain words, offline.
 *
 * A separate section on purpose: the ask screen answers with figures from the book and nothing else, so the place a
 * merchant reads about buttons and screens is here. Every answer in `topics.ts` was read off the code on the commit it
 * shipped with; nothing on this screen is generated, fetched or guessed.
 */

import { Search } from 'lucide-react';
import { useMemo, useState, type ReactElement } from 'react';
import { HELP_TOPICS, topicsFor } from './topics';
import './help.css';

export function HelpScreen(): ReactElement {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => topicsFor(query), [query]);

  return (
    <div className="qy-help" data-testid="help-screen">
      <header className="qy-help__head">
        <h1 className="qy-help__title">مساعدة</h1>
        <p className="qy-help__intro">
          شرح طريقة الاستخدام، من غير أرقام. السؤال عن دفترك مكانه شاشة السؤال.
        </p>
      </header>

      <label className="qy-help__search">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="ابحث في المساعدة"
          aria-label="ابحث في المساعدة"
          data-testid="help-search"
          autoComplete="off"
        />
      </label>

      {shown.length === 0 ? (
        <p className="qy-help__empty" data-testid="help-empty">
          مافيش موضوع بالكلمة دي. جرّب كلمة تانية، أو شوف كل المواضيع من غير بحث.
        </p>
      ) : (
        <ul className="qy-help__list" data-testid="help-topics">
          {shown.map((topic) => (
            <li key={topic.id} className="qy-help__topic" data-testid="help-topic" data-topic={topic.id}>
              <h2 className="qy-help__topic-title">{topic.title}</h2>
              <p className="qy-help__topic-answer">{topic.answer}</p>
            </li>
          ))}
        </ul>
      )}

      <p className="qy-help__count" data-testid="help-count">
        {shown.length === HELP_TOPICS.length
          ? `${String(HELP_TOPICS.length)} موضوع`
          : `${String(shown.length)} من ${String(HELP_TOPICS.length)}`}
      </p>
    </div>
  );
}

export default HelpScreen;
