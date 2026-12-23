/**
 * Presentation-only formatting: a date and a time written the way the rest of the app writes numbers.
 *
 * Latin digits, Arabic month names: the same choice `domain/money.ts` makes for amounts, so a screen never
 * shows Arabic-Indic digits in one line and Latin digits in the next. Nothing here computes or changes a
 * stored value; it only renders one.
 */

const DATE = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const TIME = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
});

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK = /^(\d{2}):(\d{2})$/;

/** "2026-12-20" → "20 ديسمبر 2026". An unreadable date renders as an empty string, never as a guess. */
export function longDate(iso: string): string {
  const match = ISO_DAY.exec(iso);
  if (match === null) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  const date = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(date.getTime())) return '';
  return DATE.format(date);
}

/** "07:30" → "7:30 ص". An unreadable time renders as an empty string. */
export function clockLabel(value: string): string {
  const match = CLOCK.exec(value);
  if (match === null) return '';
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return '';
  return TIME.format(new Date(Date.UTC(2026, 0, 1, hour, minute)));
}
