import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';
import {
  VOICE_BATCH_EXTENDED,
  VOICE_CORPUS_EXTENDED,
  type ExtendedCase,
  type ExtendedDialect,
  type ExtendedFamily,
} from './voiceCorpusExtended';
import { parseBatchVoiceEntries } from './voiceSmart';

/**
 * The harder corpus, scored the same way as the first one: what the merchant meant against what the parser answers.
 *
 * While the parser is being brought up to it, this test prints the score and the failures and asserts only that the
 * corpus itself does not shrink. An accuracy floor is added once the fixes for the first round are in, so a green run
 * here never means "accurate", only "measured".
 */

function wanted(c: ExtendedCase): string {
  const parts = [c.kind ?? 'بلا نوع'];
  if (c.side !== undefined) parts.push(c.side === 'RECEIVABLE' ? 'لي' : 'عليّ');
  if (c.amount !== undefined) parts.push(c.amount);
  if (c.currency !== undefined) parts.push(c.currency);
  if (c.party !== undefined) parts.push(c.party);
  return parts.join(' · ');
}

function isRight(c: ExtendedCase): boolean {
  const parsed = parseArabicVoiceEntry(c.text);
  if (c.mustNotDecide === true) return parsed.kind === null;
  if (parsed.kind !== c.kind) return false;
  // A sentence that names the kind but not the figure must leave the figure absent and ask for it.
  if (c.mustAskAmount === true) {
    return parsed.amountText === null && parsed.ambiguityReasons.includes('missing-amount');
  }
  if (c.side !== undefined && parsed.debtSide !== c.side) return false;
  if (c.amount !== undefined && parsed.amountText !== c.amount) return false;
  if (c.currency !== undefined && parsed.currency !== c.currency) return false;
  if (c.party !== undefined && parsed.partyName !== c.party) return false;
  return true;
}

function got(c: ExtendedCase): string {
  const parsed = parseArabicVoiceEntry(c.text);
  const parts = [parsed.kind ?? 'بلا نوع'];
  if (parsed.kind === 'DEBT' || parsed.kind === 'PAYMENT') {
    parts.push(parsed.debtSide === 'PAYABLE' ? 'عليّ' : 'لي');
  }
  if (parsed.amountText !== null) parts.push(parsed.amountText);
  if (parsed.currency !== null) parts.push(parsed.currency);
  if (parsed.partyName !== null) parts.push(parsed.partyName);
  return parts.join(' · ');
}

describe('the parser against the harder corpus', () => {
  it('scores every sentence, by dialect and by family, and lists what it got wrong', () => {
    const lines: string[] = [];
    const byDialect = new Map<ExtendedDialect, { right: number; total: number }>();
    const byFamily = new Map<ExtendedFamily, { right: number; total: number }>();
    let right = 0;
    let decidedWhenItShouldNot = 0;

    for (const c of VOICE_CORPUS_EXTENDED) {
      const ok = isRight(c);
      if (ok) right += 1;
      const d = byDialect.get(c.dialect) ?? { right: 0, total: 0 };
      d.total += 1;
      if (ok) d.right += 1;
      byDialect.set(c.dialect, d);
      const f = byFamily.get(c.family) ?? { right: 0, total: 0 };
      f.total += 1;
      if (ok) f.right += 1;
      byFamily.set(c.family, f);
      if (c.mustNotDecide === true && !ok) decidedWhenItShouldNot += 1;
      if (!ok) {
        lines.push(`CORPUS2 FAIL [${c.dialect}/${c.family}] «${c.text}» wanted ${wanted(c)} · got ${got(c)}`);
      }
    }

    const total = VOICE_CORPUS_EXTENDED.length;
    lines.push(`CORPUS2 ${String(right)}/${String(total)} = ${String(Math.round((right / total) * 100))}%`);
    for (const [dialect, tally] of byDialect) {
      lines.push(
        `CORPUS2 DIALECT ${dialect} ${String(tally.right)}/${String(tally.total)} = ${String(
          Math.round((tally.right / tally.total) * 100),
        )}%`,
      );
    }
    for (const [family, tally] of byFamily) {
      lines.push(
        `CORPUS2 FAMILY ${family} ${String(tally.right)}/${String(tally.total)} = ${String(
          Math.round((tally.right / tally.total) * 100),
        )}%`,
      );
    }
    const askOnly = VOICE_CORPUS_EXTENDED.filter((c) => c.mustNotDecide === true).length;
    lines.push(`CORPUS2 ASK-ONLY ${String(decidedWhenItShouldNot)}/${String(askOnly)} decided anyway`);
    console.log(lines.join('\n'));

    // Only the corpus itself is asserted here: the stick may not shrink, and no accuracy floor exists yet.
    expect(total).toBeGreaterThanOrEqual(60);
    expect(askOnly).toBeGreaterThanOrEqual(5);
  });

  /**
   * The same corpus scored stage by stage instead of sentence by sentence. A flat percentage says a sentence failed;
   * this says which stage did: the kind, the figure, the direction, the name, the currency, or the decision to ask.
   * A stage is only scored on the cases that name an answer for it, so a stage is never credited for cases it cannot
   * get wrong.
   */
  it('scores each stage separately, so a failure names the stage that broke', () => {
    const stages: { readonly name: string; readonly test: (c: ExtendedCase) => boolean }[] = [
      { name: 'kind', test: (c) => parseArabicVoiceEntry(c.text).kind === c.kind },
      {
        name: 'amount',
        test: (c) => {
          const parsed = parseArabicVoiceEntry(c.text);
          if (c.mustAskAmount === true) return parsed.amountText === null;
          return parsed.amountText === c.amount;
        },
      },
      {
        name: 'direction',
        test: (c) => {
          const parsed = parseArabicVoiceEntry(c.text);
          if (c.side === undefined) return true;
          return parsed.debtSide === c.side;
        },
      },
      {
        name: 'party',
        test: (c) => {
          const parsed = parseArabicVoiceEntry(c.text);
          if (c.party === undefined) return true;
          return parsed.partyName === c.party;
        },
      },
      {
        name: 'currency',
        test: (c) => {
          const parsed = parseArabicVoiceEntry(c.text);
          if (c.currency === undefined) return true;
          return parsed.currency === c.currency;
        },
      },
      {
        name: 'asks-when-two-way',
        test: (c) => c.mustNotDecide !== true || parseArabicVoiceEntry(c.text).kind === null,
      },
    ];

    const lines: string[] = [];
    for (const stage of stages) {
      const cases = VOICE_CORPUS_EXTENDED.filter((c) => {
        if (stage.name === 'kind') return c.mustNotDecide !== true;
        if (stage.name === 'amount') return c.amount !== undefined || c.mustAskAmount === true;
        if (stage.name === 'direction') return c.side !== undefined;
        if (stage.name === 'party') return c.party !== undefined;
        if (stage.name === 'currency') return c.currency !== undefined;
        return c.mustNotDecide === true;
      });
      const right = cases.filter((c) => stage.test(c));
      const broken = cases.filter((c) => !stage.test(c));
      lines.push(`STAGE ${stage.name} ${String(right.length)}/${String(cases.length)}`);
      for (const c of broken) lines.push(`STAGE FAIL ${stage.name} «${c.text}» wanted ${wanted(c)}`);
    }
    console.log(lines.join('\n'));
    expect(lines.length).toBeGreaterThan(0);
  });

  it('scores the multi-entry sentences', () => {
    const lines: string[] = [];
    let right = 0;
    for (const c of VOICE_BATCH_EXTENDED) {
      const batch = parseBatchVoiceEntries(c.text, 'YER');
      const amounts = (batch ?? []).map((item) => item.amountText);
      const ok = amounts.length === c.amounts.length && c.amounts.every((a, i) => amounts[i] === a);
      if (ok) right += 1;
      else
        lines.push(
          `BATCH2 FAIL [${c.dialect}] «${c.text}» wanted ${c.amounts.join('+')} · got ${amounts.join('+')}`,
        );
    }
    lines.push(`BATCH2 ${String(right)}/${String(VOICE_BATCH_EXTENDED.length)} split as meant`);
    console.log(lines.join('\n'));
    expect(VOICE_BATCH_EXTENDED.length).toBeGreaterThanOrEqual(5);
  });
});
