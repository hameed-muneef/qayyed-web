import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';
import { VOICE_REFERENCE_CORPUS, type ReferenceReading } from './voiceReferenceCorpus';

/**
 * The reference corpus scored stage by stage. A single percentage hides which stage is wrong, so each stage is scored on
 * its own over the cases that name an answer for it, and the failures are printed by stage.
 */

type Stage =
  'kind' | 'amount' | 'amount-asked' | 'direction' | 'party' | 'period' | 'category' | 'clarification';

const STAGE_LABEL: Readonly<Record<Stage, string>> = {
  kind: 'kind',
  amount: 'amount',
  'amount-asked': 'amount-asked-for',
  direction: 'direction',
  party: 'party',
  period: 'period',
  category: 'category',
  clarification: 'asks-when-two-way',
};

function parsedOf(c: ReferenceReading) {
  return parseArabicVoiceEntry(c.text);
}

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
    case 'amount-asked':
      // The kind is known and the figure is not: the screen has to ask for the figure and record nothing.
      return c.kind !== null && c.amount === null && !c.needs_clarification;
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
  const parsed = parsedOf(c);
  switch (stage) {
    case 'kind':
      return c.needs_clarification ? parsed.kind === null : parsed.kind === c.kind;
    case 'amount':
      return parsed.amountText === c.amount;
    case 'amount-asked':
      return parsed.amountText === null && parsed.ambiguityReasons.includes('missing-amount');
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

describe('the reference corpus, stage by stage', () => {
  // Its own budget: the corpus parses every sentence in the file, and on a slow runner that ran past vitest's 5s default
  // and turned main red without a single assertion failing. The assertions are untouched.
  it('scores each stage and prints the failures with their stage', { timeout: 60_000 }, () => {
    const stages: Stage[] = [
      'kind',
      'amount',
      'amount-asked',
      'direction',
      'party',
      'period',
      'category',
      'clarification',
    ];
    const lines: string[] = [];
    const total = VOICE_REFERENCE_CORPUS.length;
    lines.push(
      `REF CORPUS ${String(total)} sentences across ${String(new Set(VOICE_REFERENCE_CORPUS.map((c) => c.dialect)).size)} dialects`,
    );

    for (const stage of stages) {
      const cases = VOICE_REFERENCE_CORPUS.filter((c) => applies(c, stage));
      const broken = cases.filter((c) => !right(c, stage));
      const good = cases.length - broken.length;
      const pct = cases.length === 0 ? 100 : Math.round((good / cases.length) * 100);
      lines.push(`REF STAGE ${STAGE_LABEL[stage]} ${String(good)}/${String(cases.length)} = ${String(pct)}%`);
      for (const c of broken.slice(0, 12)) {
        lines.push(`REF FAIL ${STAGE_LABEL[stage]} [${c.dialect}] «${c.text}» ${c.note}`);
      }
      if (broken.length > 12)
        lines.push(`REF FAIL ${STAGE_LABEL[stage]} … ${String(broken.length - 12)} more`);
    }

    for (const dialect of ['يمني', 'مصري', 'خليجي'] as const) {
      const cases = VOICE_REFERENCE_CORPUS.filter((c) => c.dialect === dialect);
      const good = cases.filter((c) => right(c, 'kind'));
      lines.push(
        `REF DIALECT ${dialect} ${String(good.length)}/${String(cases.length)} = ${String(
          Math.round((good.length / cases.length) * 100),
        )}%`,
      );
    }

    console.log(lines.join('\n'));
    // The stick may not shrink: this corpus is the reference set, and it is scored stage by stage.
    expect(total).toBeGreaterThanOrEqual(800);
  });
});
