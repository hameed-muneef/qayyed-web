import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Party } from '../../domain/types';
import { askLocally, type AskData, type AskCashRow } from '../../lib/ask';
import { resolveAskTurn } from './askTurn';
import { EMPTY_BOT_CONTEXT } from './botIntelligence';

/**
 * The two surfaces that answer a question must give the same answer.
 *
 * The merchant's question reaches the book through two layers: the ask screen's own bot (features/ask/botIntelligence,
 * through askTurn) and the library's answerer (lib/ask askLocally). They disagreed about «كم دين علي»: the bot answered
 * the obligation, the library refused it as a person called علي the book does not hold, and only the screen's answer is
 * the one he reads. That is how two truths get into one codebase, so every sentence either surface can answer is asked of
 * both here and the answers must be the same sentence.
 */
const TODAY = '2026-12-26';

function party(id: string, name: string): Party {
  return { id, name, phone: null, isCustomer: true, isSupplier: false, archivedAt: null, createdAt: 1 };
}

function row(overrides: Partial<AskCashRow>): AskCashRow {
  return {
    kind: overrides.kind ?? 'EXPENSE',
    category: overrides.category ?? 'بضاعة ومخزون',
    currency: overrides.currency ?? 'YER',
    amountMinor: overrides.amountMinor ?? minor(0),
    dateIso: overrides.dateIso ?? TODAY,
    note: overrides.note ?? null,
    party: overrides.party ?? null,
    cancelled: overrides.cancelled ?? false,
  };
}

function book(parties: readonly Party[]): AskData {
  return {
    today: TODAY,
    parties,
    entries: [],
    displayCurrency: 'YER',
    openDebts: [],
    cashRows: [
      row({ amountMinor: minor(20_000), dateIso: '2026-12-10' }),
      row({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(50_000), dateIso: '2026-12-12' }),
    ],
  };
}

/** The sentences that used to be answered two ways, and the neighbours that must keep their own answer. */
const QUESTIONS: readonly string[] = [
  'كم دين علي',
  'كم علي دين',
  'كم باقي عند خالد',
  'كم لي عند الناس',
  'كم علي للناس',
  'كم صرفت هذا الشهر',
  'كم في الصندوق',
  'كم باقي عند أحمد',
];

function bothSurfaces(question: string, data: AskData): { phone: string; library: string } {
  const turn = resolveAskTurn({ question, context: EMPTY_BOT_CONTEXT, data });
  return { phone: turn.reply.headline, library: askLocally(question, data).headline };
}

describe('the ask screen and the library answer the same sentence the same way', () => {
  for (const holdsAli of [false, true]) {
    it(holdsAli ? 'on a book that holds علي' : 'on a book that holds no علي', () => {
      const data = book(holdsAli ? [party('p1', 'علي'), party('p2', 'أحمد')] : [party('p2', 'أحمد')]);
      const disagreements = QUESTIONS.map((question) => ({
        question,
        ...bothSurfaces(question, data),
      })).filter((row) => row.phone !== row.library);
      expect(disagreements, JSON.stringify(disagreements, null, 2)).toEqual([]);
    });
  }

  it('reads «كم دين علي» as the obligation when the book holds no علي', () => {
    // His decision at 04:52, kept on purpose: the sentence is what he owes, not a customer called علي.
    const data = book([party('p2', 'أحمد')]);
    expect(askLocally('كم دين علي', data).headline).toContain('عليك');
    expect(askLocally('كم دين علي', data).headline).not.toContain('ما لقيت حساباً');
  });

  it('still answers about علي when the book holds him', () => {
    // The other half of the precedence: a book that knows علي answers about him, and both surfaces say so.
    const data = book([party('p1', 'علي'), party('p2', 'أحمد')]);
    expect(askLocally('كم دين علي', data).headline).toContain('علي');
    expect(askLocally('كم دين علي', data).headline).not.toContain('عليك');
  });

  it('keeps a person the book does not hold a refusal on both surfaces', () => {
    // The refusal that must not be swallowed by the obligation rule: «باقي عند» names a person, not a debt.
    const data = book([party('p2', 'أحمد')]);
    const { phone, library } = bothSurfaces('كم باقي عند خالد', data);
    expect(phone).toContain('ما لقيت حساباً');
    expect(library).toContain('ما لقيت حساباً');
  });
});
