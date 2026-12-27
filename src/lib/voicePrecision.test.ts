import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';
import type { ReferenceReading } from './voiceReferenceCorpus';
import { VOICE_REFERENCE_CORPUS } from './voiceReferenceCorpus';
import { VOICE_REFERENCE_CORPUS_HARD } from './voiceReferenceCorpusHard';

/**
 * Recording precision, field by field. A sentence can be "mostly right" and still be a wrong row, so each field is
 * scored on its own:
 * - PRECISION: when the parser wrote a value for the field, was it the value the merchant meant?
 * - RECALL: of the sentences that carry a value for the field, how many did the parser write at all?
 *
 * A field with high recall and low precision is the dangerous one: it is confidently wrong.
 */

type Field = 'amount' | 'currency' | 'kind' | 'direction' | 'party' | 'category' | 'date';

const CASES: readonly ReferenceReading[] = [...VOICE_REFERENCE_CORPUS, ...VOICE_REFERENCE_CORPUS_HARD];

interface Tally {
  written: number;
  writtenRight: number;
  expected: number;
  expectedRight: number;
  wrong: string[];
}

function expectedOf(c: ReferenceReading, field: Field): string | null {
  switch (field) {
    case 'amount':
      return c.amount;
    case 'currency':
      return c.currency ?? null;
    case 'kind':
      return c.needs_clarification ? null : c.kind;
    case 'direction':
      return c.direction;
    case 'party':
      return c.party;
    case 'category':
      return c.category;
    case 'date':
      return c.period === null ? null : String(c.period);
  }
}

function writtenOf(parsed: ReturnType<typeof parseArabicVoiceEntry>, field: Field): string | null {
  switch (field) {
    case 'amount':
      return parsed.amountText;
    case 'currency':
      return parsed.currency;
    case 'kind':
      return parsed.kind;
    case 'direction':
      return parsed.debtSide === null ? null : parsed.debtSide === 'RECEIVABLE' ? 'لي' : 'عليّ';
    case 'party':
      return parsed.partyName;
    case 'category':
      return parsed.category;
    case 'date':
      return parsed.dateOffsetDays === 0 && parsed.ambiguityReasons.includes('vague-period')
        ? null
        : String(parsed.dateOffsetDays);
  }
}

const FIELDS: readonly Field[] = ['amount', 'currency', 'kind', 'direction', 'party', 'category', 'date'];

describe('recording precision, field by field', () => {
  // A thousand sentences parsed one by one: on a slower CI runner this needs more than the default five seconds.
  it('prints precision and recall per field with the worst failures', { timeout: 60_000 }, () => {
    const lines: string[] = [];
    lines.push(`PRECISION CORPUS ${String(CASES.length)} sentences`);
    for (const field of FIELDS) {
      const tally: Tally = { written: 0, writtenRight: 0, expected: 0, expectedRight: 0, wrong: [] };
      let spurious = 0;
      for (const c of CASES) {
        const parsed = parseArabicVoiceEntry(c.text);
        const want = expectedOf(c, field);
        const got = writtenOf(parsed, field);
        if (want === null) {
          // Nothing was meant for this field. Writing one is a separate fault, counted apart from precision.
          if (got !== null) spurious += 1;
          continue;
        }
        tally.expected += 1;
        if (got === null) continue;
        tally.written += 1;
        if (got === want) tally.writtenRight += 1;
        else tally.wrong.push(`«${c.text}» wrote ${got} · meant ${want}`);
        if (got === want) tally.expectedRight += 1;
      }
      const precision = tally.written === 0 ? 100 : Math.round((tally.writtenRight / tally.written) * 100);
      const recall = tally.expected === 0 ? 100 : Math.round((tally.expectedRight / tally.expected) * 100);
      lines.push(
        `PRECISION ${field} precision ${String(precision)}% (${String(tally.writtenRight)}/${String(
          tally.written,
        )} written) recall ${String(recall)}% (${String(tally.expectedRight)}/${String(
          tally.expected,
        )} expected) written-when-not-meant ${String(spurious)}`,
      );
      for (const w of tally.wrong.slice(0, 6)) lines.push(`PRECISION FAIL ${field} ${w}`);
    }
    console.log(lines.join('\n'));
    expect(CASES.length).toBeGreaterThan(500);
  });

  it('writes the currency the sentence names, in every form a merchant says it', () => {
    const cases: readonly { text: string; currency: string }[] = [
      { text: 'صرفت 500 ريال يمني بنزين', currency: 'YER' },
      { text: 'صرفت 500 ريال سعودي بنزين', currency: 'SAR' },
      { text: 'صرفت 500 جنيه بنزين', currency: 'EGP' },
      { text: 'صرفت 500 دولار بضاعة', currency: 'USD' },
      { text: 'صرفت 500 درهم بنزين', currency: 'AED' },
      { text: 'صرفت 500 دينار كويتي بنزين', currency: 'KWD' },
      { text: 'بعت بضاعة 2000 ريال يمني', currency: 'YER' },
      { text: 'حصلت 1500 ريال سعودي من سالم', currency: 'SAR' },
      { text: 'صرفت 700 جنيه كهربا', currency: 'EGP' },
      { text: 'دفع لي سالم 900 ريال يمني', currency: 'YER' },
      { text: 'صرفت 300 دولار', currency: 'USD' },
      { text: 'صرفت 250 درهم', currency: 'AED' },
    ];
    // A bare «دينار» is several currencies, so the honest answer is to write none and ask, never to pick one.
    expect(parseArabicVoiceEntry('صرفت 500 دينار بنزين').currency).toBeNull();
    const wrong = cases.filter((c) => parseArabicVoiceEntry(c.text).currency !== c.currency);
    console.log(
      `PRECISION currency-named ${String(cases.length - wrong.length)}/${String(cases.length)}` +
        (wrong.length === 0
          ? ''
          : ' · ' +
            wrong
              .map(
                (c) =>
                  `«${c.text}» wrote ${String(parseArabicVoiceEntry(c.text).currency)} · meant ${c.currency}`,
              )
              .join(' · ')),
    );
    expect(wrong.map((c) => c.text)).toEqual([]);
  });

  it('asks when the spoken currency is not the book currency, and never converts', () => {
    const lines: string[] = [];
    const cases: readonly { text: string; book: string; mismatch: boolean }[] = [
      { text: 'صرفت 500 جنيه بنزين', book: 'YER', mismatch: true },
      { text: 'صرفت 500 دولار بضاعة', book: 'YER', mismatch: true },
      { text: 'صرفت 500 ريال يمني بنزين', book: 'YER', mismatch: false },
      { text: 'صرفت 500 ريال بنزين', book: 'YER', mismatch: false },
      { text: 'صرفت 500 جنيه بنزين', book: 'EGP', mismatch: false },
      { text: 'صرفت 500 بنزين', book: 'YER', mismatch: false },
    ];
    let right = 0;
    for (const c of cases) {
      const parsed = parseArabicVoiceEntry(c.text, { bookCurrency: c.book });
      const flagged = parsed.ambiguityReasons.includes('currency-mismatch');
      if (flagged === c.mismatch) right += 1;
      else
        lines.push(`PRECISION FAIL currency-mismatch «${c.text}» book ${c.book} flagged ${String(flagged)}`);
      // Whatever the flag says, the currency written is the one spoken: nothing is converted.
      const spoken = c.text.includes('جنيه') ? 'EGP' : c.text.includes('دولار') ? 'USD' : null;
      if (spoken !== null && parsed.currency !== spoken) {
        lines.push(`PRECISION FAIL currency-converted «${c.text}» wrote ${String(parsed.currency)}`);
      }
    }
    lines.push(`PRECISION currency-mismatch ${String(right)}/${String(cases.length)}`);
    console.log(lines.join('\n'));
    expect(right).toBe(cases.length);
  });
});
