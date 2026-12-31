import { describe, expect, it } from 'vitest';
import { VOICE_CORPUS, type CorpusCase, type CorpusDialect } from './voiceCorpus';
import { parseArabicVoiceEntry } from './voiceEntry';
import { needsVoiceAssist } from './voiceUnderstand';

interface Failure {
  readonly sentence: string;
  readonly dialect: CorpusDialect;
  readonly wanted: string;
  readonly got: string;
}

function wanted(c: CorpusCase): string {
  const parts = [c.kind ?? 'بلا نوع'];
  if (c.side !== undefined) parts.push(c.side === 'RECEIVABLE' ? 'لي' : 'عليّ');
  if (c.amount !== undefined) parts.push(c.amount);
  if (c.currency !== undefined) parts.push(c.currency);
  if (c.party !== undefined) parts.push(c.party);
  return parts.join(' · ');
}

function got(c: CorpusCase): string {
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

function isRight(c: CorpusCase): boolean {
  const parsed = parseArabicVoiceEntry(c.text);
  if (parsed.kind !== c.kind) return false;
  if (c.side !== undefined && parsed.debtSide !== c.side) return false;
  if (c.amount !== undefined && parsed.amountText !== c.amount) return false;
  if (c.currency !== undefined && parsed.currency !== c.currency) return false;
  if (c.party !== undefined && parsed.partyName !== c.party) return false;
  return true;
}

describe('the parser against the corpus', () => {
  it('scores every sentence and lists what it got wrong', () => {
    const failures: Failure[] = [];
    const byDialect = new Map<CorpusDialect, { right: number; total: number }>();

    for (const c of VOICE_CORPUS) {
      const tally = byDialect.get(c.dialect) ?? { right: 0, total: 0 };
      tally.total += 1;
      if (isRight(c)) tally.right += 1;
      else failures.push({ sentence: c.text, dialect: c.dialect, wanted: wanted(c), got: got(c) });
      byDialect.set(c.dialect, tally);
    }

    const total = VOICE_CORPUS.length;
    const right = total - failures.length;
    const lines: string[] = [];
    lines.push(`CORPUS ${String(right)}/${String(total)} = ${String(Math.round((right / total) * 100))}%`);
    for (const [dialect, tally] of byDialect) {
      lines.push(
        `CORPUS ${dialect} ${String(tally.right)}/${String(tally.total)} = ${String(
          Math.round((tally.right / tally.total) * 100),
        )}%`,
      );
    }
    for (const f of failures) {
      lines.push(`CORPUS FAIL [${f.dialect}] «${f.sentence}» wanted ${f.wanted} · got ${f.got}`);
    }
    console.log(lines.join('\n'));

    // A floor, not a scoreboard: the corpus printed its misses and passed as long as one sentence was right, which is a
    // gate that cannot catch a regression. The floors sit at today's numbers, so any new miss fails the build.
    expect(total).toBeGreaterThanOrEqual(400);
    expect(right).toBeGreaterThanOrEqual(415);
    expect(byDialect.get('يمني')?.right ?? 0).toBeGreaterThanOrEqual(164);
    expect(byDialect.get('مصري')?.right ?? 0).toBeGreaterThanOrEqual(126);
    expect(byDialect.get('خليجي')?.right ?? 0).toBeGreaterThanOrEqual(125);
  });

  /**
   * The number that says what the key buys: a sentence the dictionary leaves undecided or incomplete is the only one
   * worth spending a request on, and the free quota is a hundred a day.
   */
  it('counts the sentences the dictionary leaves undecided, per dialect', () => {
    const byDialect = new Map<CorpusDialect, { undecided: number; total: number }>();
    let undecided = 0;
    let decideNothing = 0;
    for (const c of VOICE_CORPUS) {
      const tally = byDialect.get(c.dialect) ?? { undecided: 0, total: 0 };
      tally.total += 1;
      if (needsVoiceAssist(parseArabicVoiceEntry(c.text))) {
        undecided += 1;
        tally.undecided += 1;
        // Sentences that should decide nothing at all: a model call there is spent and changes nothing.
        if (c.kind === undefined) decideNothing += 1;
      }
      byDialect.set(c.dialect, tally);
    }

    const lines: string[] = [
      `CORPUS MODEL ${String(undecided)}/${String(VOICE_CORPUS.length)} would be sent to the model`,
      `CORPUS MODEL ${String(decideNothing)} of those should decide nothing at all`,
    ];
    for (const [dialect, tally] of byDialect) {
      lines.push(`CORPUS MODEL ${dialect} ${String(tally.undecided)}/${String(tally.total)}`);
    }
    console.log(lines.join('\n'));

    // The dictionary is the first engine, so most sentences must never reach the model.
    expect(undecided).toBeLessThan(VOICE_CORPUS.length / 2);
  });
});
