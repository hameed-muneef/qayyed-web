/**
 * The last closing's difference, in the merchant's own words.
 *
 * A shortage is «عجز» and a surplus is «فائض», never a minus sign. A book that has never been closed has no difference,
 * so it says that instead of printing a zero that would read as "everything matched".
 */
import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import { askLocally, matchAskQuery, type AskClosingStatus, type AskData } from './ask';

function data(closing: AskClosingStatus | null): AskData {
  return {
    today: '2026-12-27',
    cashRows: [],
    entries: [],
    parties: [],
    displayCurrency: 'YER',
    openDebts: [],
    closing,
  };
}

const SHORT: AskClosingStatus = {
  dateIso: '2026-12-26',
  currency: 'YER',
  expectedMinor: minor(500_000),
  countedMinor: minor(480_000),
  differenceMinor: minor(-20_000),
  revision: 1,
};

describe('closing difference', () => {
  it('is read from a question about a shortage, a count, or the closing itself', () => {
    expect(matchAskQuery('هل في عجز في الصندوق', [], [])?.intent).toBe('CLOSURE_DIFF');
    expect(matchAskQuery('فروقات الجرد', [], [])?.intent).toBe('CLOSURE_DIFF');
    expect(matchAskQuery('كم الفرق بين الدفتري والفعلي', [], [])?.intent).toBe('CLOSURE_DIFF');
  });

  it('calls a shortage «عجز» and prints no minus sign', () => {
    const answer = askLocally('هل في عجز في الصندوق', data(SHORT));
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('عجز');
    expect(answer.headline).not.toContain('-');
    expect(answer.headline).toContain('200');
    // The span is the day the closing is about, in the words the rest of the answers use for a day: a difference with
    // no day on it is a figure he cannot check.
    expect(answer.period).toBe('أمس 26 ديسمبر');
    expect(answer.headline).toContain('آخر إغلاق أمس 26 ديسمبر');
  });

  it('says there is no closing for today rather than answering with yesterday’s', () => {
    // The book's last closing is yesterday's. A question about today gets that said first, then the last closing with
    // its own day, so the figure cannot be read as today's.
    const answer = askLocally('هل في عجز في الصندوق اليوم', data(SHORT));
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('ما في تقفيل لليوم');
    expect(answer.headline).toContain('آخر تقفيل أمس 26 ديسمبر');
    expect(answer.headline).toContain('عجز');
    expect(answer.period).toBe('أمس 26 ديسمبر');
  });

  it('answers a question about the closing’s own day without the warning', () => {
    const answer = askLocally('كم عجز أمس في التقفيل', data(SHORT));
    expect(answer.headline).not.toContain('ما في تقفيل');
    expect(answer.headline).toContain('آخر إغلاق أمس 26 ديسمبر');
  });

  it('calls a surplus «فائض»', () => {
    const answer = askLocally('هل في عجز في الصندوق', data({ ...SHORT, differenceMinor: minor(30_000) }));
    expect(answer.headline).toContain('فائض');
    expect(answer.headline).not.toContain('عجز');
  });

  it('says the closing matched when the difference is zero', () => {
    const answer = askLocally('هل الجرد مطابق', data({ ...SHORT, differenceMinor: minor(0) }));
    expect(answer.headline).toContain('مطابق');
  });

  it('refuses with words when the book has never been closed', () => {
    const answer = askLocally('هل في عجز في الصندوق', data(null));
    expect(answer.kind).toBe('unknown');
    expect(answer.headline).toContain('ما في إغلاق');
    expect(answer.headline).toContain('كم في الصندوق');
  });
});
