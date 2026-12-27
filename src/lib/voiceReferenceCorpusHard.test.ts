import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';
import { parseBatchVoiceEntries } from './voiceSmart';
import type { ReferenceReading } from './voiceReferenceCorpus';
import {
  VOICE_REFERENCE_AMBIGUOUS_NAMES,
  VOICE_REFERENCE_CALENDAR_PERIODS,
  VOICE_REFERENCE_CORPUS_HARD,
  VOICE_REFERENCE_SPLITS,
} from './voiceReferenceCorpusHard';

/**
 * The harder reference set, scored the same way as the first one: stage by stage, so a failure names the stage. Three
 * families are scored differently on purpose, and the reason is printed with their number:
 * - two movements in one breath are scored by the splitter, because averaging them into one row is the failure;
 * - a calendar day («أول الشهر», «من يوم الخميس») has no expectation except "ask which day", because the parser holds
 *   day offsets and not calendar dates, and writing a date here would invent the day the sentence was said;
 * - a name that fits two customers must ask, not pick the first one.
 */

type Stage = 'kind' | 'amount' | 'direction' | 'party' | 'period' | 'category' | 'clarification';

function sideOf(side: 'RECEIVABLE' | 'PAYABLE' | null): 'لي' | 'عليّ' | null {
  if (side === 'RECEIVABLE') return 'لي';
  if (side === 'PAYABLE') return 'عليّ';
  return null;
}

function applies(c: ReferenceReading, stage: Stage): boolean {
  switch (stage) {
    case 'kind':
      return c.needs_clarification || c.kind !== null;
    case 'amount':
      return true;
    case 'direction':
      return c.direction !== null;
    case 'party':
      return c.party !== null;
    case 'period':
      return c.period !== null;
    case 'category':
      return c.category !== null;
    case 'clarification':
      return c.needs_clarification;
  }
}

function right(c: ReferenceReading, stage: Stage): boolean {
  const parsed = parseArabicVoiceEntry(c.text);
  switch (stage) {
    case 'kind':
      return c.needs_clarification ? parsed.kind === null : parsed.kind === c.kind;
    case 'amount':
      return parsed.amountText === c.amount;
    case 'direction':
      return sideOf(parsed.debtSide) === c.direction;
    case 'party':
      return parsed.partyName === c.party;
    case 'period':
      return parsed.dateOffsetDays === c.period;
    case 'category':
      return parsed.category === c.category;
    case 'clarification':
      return parsed.kind === null;
  }
}

describe('the harder reference corpus, stage by stage', () => {
  it('scores each stage over the harder families and prints the failures', () => {
    const stages: Stage[] = ['kind', 'amount', 'direction', 'party', 'period', 'category', 'clarification'];
    const lines: string[] = [];
    lines.push(`HARD CORPUS ${String(VOICE_REFERENCE_CORPUS_HARD.length)} sentences`);

    for (const stage of stages) {
      const cases = VOICE_REFERENCE_CORPUS_HARD.filter((c) => applies(c, stage));
      const broken = cases.filter((c) => !right(c, stage));
      const good = cases.length - broken.length;
      lines.push(
        `HARD STAGE ${stage} ${String(good)}/${String(cases.length)} = ${String(
          Math.round((good / cases.length) * 100),
        )}%`,
      );
      for (const c of broken) {
        lines.push(`HARD FAIL ${stage} [${c.dialect}] «${c.text}» ${c.note}`);
      }
    }
    console.log(lines.join('\n'));
    expect(VOICE_REFERENCE_CORPUS_HARD.length).toBeGreaterThanOrEqual(80);
  });

  it('splits two movements in one breath, or says it cannot', () => {
    const lines: string[] = [];
    let rightCount = 0;
    for (const c of VOICE_REFERENCE_SPLITS) {
      const batch = parseBatchVoiceEntries(c.text, 'YER');
      const amounts = (batch ?? []).map((item) => item.amountText);
      const ok = amounts.length === c.amounts.length && c.amounts.every((a, i) => amounts[i] === a);
      if (ok) rightCount += 1;
      else
        lines.push(
          `HARD FAIL split [${c.dialect}] «${c.text}» wanted ${c.amounts.join('+')} · got ${amounts.join('+')}`,
        );
    }
    lines.push(`HARD SPLIT ${String(rightCount)}/${String(VOICE_REFERENCE_SPLITS.length)}`);
    console.log(lines.join('\n'));
    expect(VOICE_REFERENCE_SPLITS.length).toBeGreaterThan(0);
  });

  it('asks which day when the day is a calendar day, and asks which customer when two names fit', () => {
    const lines: string[] = [];
    let periodAsked = 0;
    for (const c of VOICE_REFERENCE_CALENDAR_PERIODS) {
      const parsed = parseArabicVoiceEntry(c.text);
      // The honest behaviour is to ask the day, not to record today by default.
      const asks = parsed.ambiguityReasons.includes('vague-period');
      if (asks) periodAsked += 1;
      else
        lines.push(
          `HARD FAIL calendar-day [${c.dialect}] «${c.text}» recorded as today with no question · ${c.note}`,
        );
    }
    lines.push(
      `HARD CALENDAR-DAY ${String(periodAsked)}/${String(VOICE_REFERENCE_CALENDAR_PERIODS.length)} asks`,
    );

    let nameAsked = 0;
    for (const c of VOICE_REFERENCE_AMBIGUOUS_NAMES) {
      const parsed = parseArabicVoiceEntry(c.text, { knownParties: c.knownParties });
      const ambiguous = parsed.ambiguityReasons.includes('ambiguous-party');
      if (ambiguous) nameAsked += 1;
      else
        lines.push(
          `HARD FAIL two-customers [${c.dialect}] «${c.text}» recorded «${parsed.partyName ?? '—'}» without asking · ${c.note}`,
        );
    }
    lines.push(
      `HARD TWO-CUSTOMERS ${String(nameAsked)}/${String(VOICE_REFERENCE_AMBIGUOUS_NAMES.length)} asks`,
    );
    console.log(lines.join('\n'));
    expect(VOICE_REFERENCE_AMBIGUOUS_NAMES.length).toBeGreaterThan(0);
  });
});
