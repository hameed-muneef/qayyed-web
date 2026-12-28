import { describe, expect, it } from 'vitest';
import { understandVoiceEntry } from './voiceUnderstand';
import { normalizeAmountDigits } from '../components/amountFormat';
import { normalizeNumericText, parseAmountIn } from '../domain/money';
import { askLocally, type AskData } from './ask';

/**
 * The digits a merchant actually types and speaks.
 *
 * Arabic-Indic (٠-٩), Persian (۰-۹), both mixed inside one number, the Arabic decimal separator ٫ and the Arabic
 * thousands separator ٬. Every one of them is the same figure, and every path that reads a figure has to say so:
 * the typed sentence, the voice transcript (the same parser), the amount field, and the domain parser behind them.
 */
const DATA = {
  today: '2026-12-27',
  cashRows: [],
  entries: [],
  parties: [],
  displayCurrency: 'YER',
  creditLimits: [],
  closing: null,
  budget: null,
  openDebts: [],
} as unknown as AskData;

describe('figures written in Arabic digits', () => {
  it('reads Arabic-Indic and Persian digits as the same figure', () => {
    expect(parseAmountIn('YER', '٥٠٠')).toBe(parseAmountIn('YER', '500'));
    expect(parseAmountIn('YER', '۵۰۰')).toBe(parseAmountIn('YER', '500'));
    expect(parseAmountIn('USD', '١٢٣٫٤٥')).toBe(parseAmountIn('USD', '123.45'));
    expect(parseAmountIn('YER', '١٬٢٣٤')).toBe(parseAmountIn('YER', '1234'));
    expect(parseAmountIn('YER', '٥٠٠')).not.toBeNull();
  });

  it('reads a number that mixes both digit sets', () => {
    expect(parseAmountIn('YER', '1٢3')).toBe(parseAmountIn('YER', '123'));
    expect(parseAmountIn('YER', '٤5٦')).toBe(parseAmountIn('YER', '456'));
    expect(normalizeAmountDigits('١٢٣٤')).toBe('1234');
    expect(normalizeNumericText('١٬٢٣٤')).toBe('1234');
  });

  it('reads them in the sentence a merchant speaks or types', async () => {
    const cases: readonly (readonly [string, string])[] = [
      ['صرفت ٥٠٠ ريال بنزين', '500'],
      ['صرفت ۵۰۰ ريال بنزين', '500'],
      ['صرفت 1٢3 ريال', '123'],
      ['صرفت ١٬٢٣٤ بنزين', '1234'],
      ['صرفت ١٢٣٫٥ بنزين', '123.5'],
      ['سجل عند محمد ٢٠ ألف جنيه', '20000'],
      ['دفعت لمراد ١٠ الاف', '10000'],
    ];
    for (const [sentence, expected] of cases) {
      const parsed = await understandVoiceEntry(sentence, {
        knownParties: ['محمد', 'مراد'],
        bookCurrency: 'YER',
      });
      expect(parsed.amountText, sentence).toBe(expected);
      // «دفعت لمراد ١٠ الاف» is the one two-way sentence here: paying a named person is either spending at his shop or
      // settling what the merchant owes him, so the figure is read and the kind is left for the sheet to ask.
      if (sentence !== 'دفعت لمراد ١٠ الاف') expect(parsed.kind, sentence).not.toBeNull();
    }
  });

  it('never reads a thousands separator as the whole figure', async () => {
    // The bug this holds shut: «١٬٢٣٤» was read as 1, because the separator stopped the scan.
    const parsed = await understandVoiceEntry('صرفت ١٬٢٣٤ بنزين', { knownParties: [], bookCurrency: 'YER' });
    expect(parsed.amountText).toBe('1234');
  });

  it('keeps a question a question when it carries Arabic digits', () => {
    const answer = askLocally('صرفت كام ٥٠٠', DATA);
    expect(answer.kind).not.toBe('unknown');
  });
});
