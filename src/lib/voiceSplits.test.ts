import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';
import { parseBatchVoiceEntries } from './voiceSmart';
import { voiceWarningsFor } from './voiceGuidance';

/**
 * More than one movement in one breath. The rule is split or ask: a split gives one row per movement with its own
 * figure, and where a split is refused the parse must not quietly record the first figure as the whole sentence.
 */
interface SplitCase {
  readonly text: string;
  /** The rows the splitter must produce, in order; empty when the splitter must refuse. */
  readonly rows: readonly { kind: string; amount: string }[];
}

const CASES: readonly SplitCase[] = [
  {
    text: 'صرفت 500 بنزين ودفعت 900 إيجار',
    rows: [
      { kind: 'EXPENSE', amount: '500' },
      { kind: 'EXPENSE', amount: '900' },
    ],
  },
  {
    text: 'صرفت 500 بنزين و900 إيجار',
    rows: [
      { kind: 'EXPENSE', amount: '500' },
      { kind: 'EXPENSE', amount: '900' },
    ],
  },
  {
    text: 'بعت بضاعة 5000 وحصلت 2000 من سالم',
    rows: [
      { kind: 'INCOME', amount: '5000' },
      { kind: 'INCOME', amount: '2000' },
    ],
  },
  {
    text: 'صرفت 700 بنزين وصرفت 300 قهوة أمس',
    rows: [
      { kind: 'EXPENSE', amount: '700' },
      { kind: 'EXPENSE', amount: '300' },
    ],
  },
  {
    text: 'صرفت 500 بنزين ودخل 2000 مبيعات',
    rows: [
      { kind: 'EXPENSE', amount: '500' },
      { kind: 'INCOME', amount: '2000' },
    ],
  },
  {
    text: 'دفعت 400 كهربا و500 ماء و300 نت',
    rows: [
      { kind: 'EXPENSE', amount: '400' },
      { kind: 'EXPENSE', amount: '500' },
      { kind: 'EXPENSE', amount: '300' },
    ],
  },
  // Two payments to two people: the review sheet owns this, not the splitter, and the parse must not commit one figure.
  { text: 'دفع لي سالم 1000 وسدد محمود 1500', rows: [] },
];

describe('more than one movement in one breath', () => {
  it('splits every cash sentence into its movements, and refuses the debt/payment ones', () => {
    const lines: string[] = [];
    let right = 0;
    for (const c of CASES) {
      const batch = parseBatchVoiceEntries(c.text, 'YER');
      const rows = (batch ?? []).map((item) => ({ kind: item.kind, amount: item.amountText ?? '' }));
      const ok =
        rows.length === c.rows.length &&
        c.rows.every((row, index) => rows[index]?.kind === row.kind && rows[index]?.amount === row.amount);
      if (ok) right += 1;
      else
        lines.push(`SPLIT FAIL «${c.text}» wanted ${JSON.stringify(c.rows)} · got ${JSON.stringify(rows)}`);
    }
    lines.push(`SPLIT ${String(right)}/${String(CASES.length)}`);
    console.log(lines.join('\n'));
    expect(right).toBe(CASES.length);
  });

  it('never records one figure as if it were the whole sentence', () => {
    const failures: string[] = [];
    for (const c of CASES) {
      const batch = parseBatchVoiceEntries(c.text, 'YER');
      if (batch !== null) continue; // a split carries every figure already
      const single = parseArabicVoiceEntry(c.text);
      if (single.amountText !== null)
        failures.push(`«${c.text}» committed ${single.amountText} with no split`);
      if (!single.ambiguityReasons.includes('multiple-amounts')) {
        failures.push(`«${c.text}» committed without flagging that there were several figures`);
      }
    }
    console.log(`SPLIT-ASK ${String(CASES.length - failures.length)}/${String(CASES.length)}`);
    for (const f of failures) console.log('SPLIT-ASK FAIL', f);
    expect(failures).toEqual([]);
  });
});

describe('two people in one sentence', () => {
  it('carries both names out and picks neither', () => {
    const parsed = parseArabicVoiceEntry('دفع لي سالم 1000 وسدد محمود 1500');
    expect(parsed.ambiguityReasons).toContain('multiple-parties');
    expect(parsed.partyName).toBeNull();
    // The sheet says both figures, not the first one.
    expect(parsed.detectedAmounts).toEqual(['1000', '1500']);
    expect(parsed.amountText).toBeNull();
    const warnings = voiceWarningsFor(parsed);
    expect(warnings.some((line) => line.includes('أكثر من شخص'))).toBe(true);
  });

  it('leaves a one-person sentence alone', () => {
    const parsed = parseArabicVoiceEntry('دفع لي سالم 1000');
    expect(parsed.ambiguityReasons).not.toContain('multiple-parties');
    expect(parsed.partyName).toBe('سالم');
  });
});
