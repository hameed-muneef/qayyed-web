import { describe, expect, it } from 'vitest';
import { VOICE_CORPUS, type CorpusCase, type CorpusDialect } from './voiceCorpus';
import { parseArabicVoiceEntry } from './voiceEntry';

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

    expect(total).toBeGreaterThanOrEqual(200);
    expect(right).toBeGreaterThan(0);
  });
});
