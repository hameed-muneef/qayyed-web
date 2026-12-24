import { useEffect, useState } from 'react';
import { BookOpen, Check, ChevronDown, Plus, Store, Trash2, User, X } from 'lucide-react';
import { CURRENCIES, currencyOf } from '../domain/currencies';
import type { Mode } from '../domain/types';
import {
  booksRegistryStore,
  createBook,
  deleteBook,
  listBooks,
  switchBook,
  syncActiveBookMeta,
  type BookRefusal,
} from '../lib/books';
import { DEFAULT_BOOK_ID, activeBookId } from '../lib/storage';
import { COUNTRIES } from '../features/settings/countries';
import { businessStore, prefsStore } from '../features/settings/store';
import { useStored } from '../features/debts/useStored';

const REFUSAL_TEXT: Record<BookRefusal, string> = {
  'name-empty': 'اكتب اسمًا للدفتر الجديد.',
  'name-too-long': 'اسم الدفتر أطول من 60 حرفًا.',
  'currency-unknown': 'اختر عملة صحيحة من القائمة.',
  'book-not-found': 'هذا الدفتر غير موجود.',
  'cannot-delete-default': 'لا يمكن حذف الدفتر الأساسي من هنا.',
};

interface BookSwitcherProps {
  /** Compact button for top/home bars, or wider sidebar trigger for desktop navigation rail. */
  readonly variant?: 'compact' | 'rail';
}

/**
 * Multi-book switcher: lets one merchant or individual keep completely isolated Business and Personal
 * books on the same device and move between them in one tap.
 */
export function BookSwitcher({ variant = 'compact' }: BookSwitcherProps) {
  const registry = useStored(booksRegistryStore);
  const profile = useStored(businessStore);
  const prefs = useStored(prefsStore);

  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<Mode>('personal');
  const [country, setCountry] = useState(profile.country || 'YE');
  const [currency, setCurrency] = useState(profile.defaultCurrency || 'SAR');
  const [error, setError] = useState<string | null>(null);

  const currentId = activeBookId();

  // Keep the active book's title/mode/currency mirrored in the device registry.
  useEffect(() => {
    syncActiveBookMeta({
      name: profile.name,
      mode: prefs.mode,
      country: profile.country,
      currency: profile.defaultCurrency,
      createdAt: profile.createdAt,
    });
  }, [profile.name, profile.country, profile.defaultCurrency, profile.createdAt, prefs.mode, currentId]);

  const books = listBooks({
    name: profile.name,
    mode: prefs.mode,
    country: profile.country,
    currency: profile.defaultCurrency,
    createdAt: profile.createdAt,
  });

  // Reference registry so React re-renders cleanly when the list updates.
  void registry;

  const activeLabel =
    profile.name.trim() !== ''
      ? profile.name
      : prefs.mode === 'personal'
        ? 'الدفتر الشخصي'
        : 'الدفتر التجاري';
  const activeModeLabel = prefs.mode === 'personal' ? 'شخصي' : 'تجاري';

  const onSelectBook = (bookId: string): void => {
    const res = switchBook(bookId);
    if (!res.ok) {
      setError(REFUSAL_TEXT[res.reason]);
      return;
    }
    setError(null);
    setConfirmDeleteId(null);
    setCreating(false);
    setOpen(false);
  };

  const onCreate = (): void => {
    const res = createBook({ name, mode, country, currency });
    if (!res.ok) {
      setError(REFUSAL_TEXT[res.reason]);
      return;
    }
    setName('');
    setError(null);
    setCreating(false);
    setOpen(false);
  };

  const onDelete = (bookId: string): void => {
    const res = deleteBook(bookId);
    if (!res.ok) {
      setError(REFUSAL_TEXT[res.reason]);
      return;
    }
    setConfirmDeleteId(null);
    setError(null);
  };

  return (
    <>
      <button
        type="button"
        className={variant === 'rail' ? 'qy-bookbtn qy-bookbtn--rail' : 'qy-bookbtn'}
        onClick={() => setOpen(true)}
        data-testid={variant === 'rail' ? 'rail-book-switcher' : 'book-switcher-trigger'}
        aria-label="تبديل الدفتر"
      >
        <span className="qy-bookbtn__icon" aria-hidden="true">
          {prefs.mode === 'personal' ? <User size={16} /> : <Store size={16} />}
        </span>
        <span className="qy-bookbtn__meta">
          <span className="qy-bookbtn__name">{activeLabel}</span>
          <span className="qy-bookbtn__sub">
            {activeModeLabel}
            {books.length > 1 ? ' · ' + String(books.length) + ' دفاتر' : ''}
          </span>
        </span>
        <ChevronDown size={16} className="qy-bookbtn__chev" aria-hidden="true" />
      </button>

      {open ? (
        <div
          className="qy-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="دفاترك على هذا الجهاز"
          data-testid="book-switcher-sheet"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div className="qy-sheet__panel">
            <div className="qy-sheet__handle" aria-hidden="true" />
            <div className="qy-sheet__head">
              <div className="qy-inline">
                <BookOpen size={18} aria-hidden="true" />
                <h2 className="qy-card__title">دفاترك على هذا الجهاز</h2>
              </div>
              <button
                type="button"
                className="qy-homebar__icon"
                aria-label="إغلاق"
                onClick={() => {
                  setOpen(false);
                  setCreating(false);
                  setError(null);
                }}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <p className="qy-caption">
              افصل حسابات متجرك عن مصروفك الشخصي. كل دفتر له صندوقه وديونه وميزانياته المستقلة تمامًا.
            </p>

            {error !== null ? (
              <p className="qy-notice qy-notice--error" role="alert">
                {error}
              </p>
            ) : null}

            <ul className="qy-booklist">
              {books.map((book) => {
                const isActive = book.id === currentId;
                const displayName =
                  book.name.trim() !== ''
                    ? book.name
                    : book.mode === 'personal'
                      ? 'الدفتر الشخصي'
                      : 'الدفتر التجاري';
                const currLabel =
                  book.currency !== '' ? (currencyOf(book.currency)?.nameAr ?? book.currency) : '';
                return (
                  <li key={book.id} className="qy-booklist__item" data-active={isActive ? 'true' : 'false'}>
                    <button
                      type="button"
                      className="qy-booklist__pick"
                      onClick={() => onSelectBook(book.id)}
                      data-testid={'book-pick-' + book.id}
                    >
                      <span className="qy-booklist__icon" aria-hidden="true">
                        {book.mode === 'personal' ? <User size={18} /> : <Store size={18} />}
                      </span>
                      <span className="qy-booklist__body">
                        <span className="qy-booklist__title">{displayName}</span>
                        <span className="qy-caption">
                          {book.mode === 'personal' ? 'شخصي' : 'تجاري'}
                          {currLabel !== '' ? ' · ' + currLabel : ''}
                          {book.id === DEFAULT_BOOK_ID ? ' · الأساسي' : ''}
                        </span>
                      </span>
                      {isActive ? (
                        <Check size={18} className="qy-booklist__check" aria-hidden="true" />
                      ) : null}
                    </button>
                    {book.id !== DEFAULT_BOOK_ID ? (
                      confirmDeleteId === book.id ? (
                        <div className="qy-booklist__confirm">
                          <button
                            type="button"
                            className="qy-btn qy-btn--rust qy-btn--sm"
                            onClick={() => onDelete(book.id)}
                          >
                            تأكيد الحذف
                          </button>
                          <button
                            type="button"
                            className="qy-btn qy-btn--ghost qy-btn--sm"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="qy-homebar__icon"
                          aria-label={'حذف ' + displayName}
                          onClick={() => setConfirmDeleteId(book.id)}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      )
                    ) : null}
                  </li>
                );
              })}
            </ul>

            {!creating ? (
              <button
                type="button"
                className="qy-btn qy-btn--primary qy-btn--block"
                data-testid="book-create-open"
                onClick={() => {
                  setCreating(true);
                  setMode(prefs.mode === 'business' ? 'personal' : 'business');
                  setError(null);
                }}
              >
                <Plus size={18} aria-hidden="true" />
                <span>فتح دفتر جديد ({prefs.mode === 'business' ? 'شخصي أو تجاري' : 'تجاري أو شخصي'})</span>
              </button>
            ) : (
              <div className="qy-stack qy-bookcreate" data-testid="book-create-form">
                <h3 className="qy-card__title">دفتر جديد</h3>
                <div className="qy-segmented" role="group" aria-label="نوع الدفتر الجديد">
                  <button
                    type="button"
                    aria-pressed={mode === 'business'}
                    onClick={() => setMode('business')}
                  >
                    دفتر تجاري
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === 'personal'}
                    onClick={() => setMode('personal')}
                  >
                    دفتر شخصي
                  </button>
                </div>
                <label className="qy-field">
                  <span className="qy-field__label">
                    {mode === 'personal' ? 'اسم الدفتر' : 'اسم المتجر أو النشاط'}
                  </span>
                  <input
                    className="qy-input"
                    value={name}
                    maxLength={60}
                    placeholder={mode === 'personal' ? 'مثال: مصروف البيت' : 'مثال: متجر الأمل'}
                    data-testid="book-create-name"
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <div className="qy-grid-2">
                  <label className="qy-field">
                    <span className="qy-field__label">البلد</span>
                    <select
                      className="qy-select"
                      value={country}
                      onChange={(event) => setCountry(event.target.value)}
                    >
                      {COUNTRIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.nameAr}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="qy-field">
                    <span className="qy-field__label">العملة الأساسية</span>
                    <select
                      className="qy-select"
                      value={currency}
                      data-testid="book-create-currency"
                      onChange={(event) => setCurrency(event.target.value)}
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.nameAr}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="qy-inline">
                  <button
                    type="button"
                    className="qy-btn qy-btn--primary"
                    data-testid="book-create-submit"
                    onClick={onCreate}
                  >
                    <Check size={18} aria-hidden="true" />
                    <span>إنشاء وفتح الدفتر</span>
                  </button>
                  <button
                    type="button"
                    className="qy-btn qy-btn--ghost"
                    onClick={() => {
                      setCreating(false);
                      setError(null);
                    }}
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
