import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import type { AskData } from '../../lib/ask';
import { resolveAskTurn } from './askTurn';
import type { BotContext } from './botIntelligence';

/**
 * A sentence that names a collective is a whole-book question, even when the conversation was about one person.
 *
 * On the phone this bled: after a turn about محمد, «الناس اللي عندهم ليك كام» was answered «محمد باقي عليه 20,000» -
 * «عندهم» matched the pronoun «عنده» in the follow-up branch, and the sentence was read as being about the customer in
 * context. The empty-context test passed while the phone failed, which is why every case here carries a previous party.
 */
const TODAY = '2026-12-26';

function party(id: string, name: string): Party {
  return { id, name, phone: null, isCustomer: true, isSupplier: false, archivedAt: null, createdAt: 1 };
}

function entry(partyId: string, side: 'RECEIVABLE' | 'PAYABLE', amountMinor: number): LedgerEntry {
  return {
    id: 'e-' + partyId + side,
    reference: 'D-' + partyId,
    type: 'DEBT',
    partyId,
    side,
    currency: 'YER',
    amountMinor: minor(amountMinor),
    entryDate: '2026-12-05',
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'user',
    purpose: '',
  } as LedgerEntry;
}

const DATA: AskData = {
  today: TODAY,
  cashRows: [],
  entries: [entry('p1', 'RECEIVABLE', 2_000_000), entry('p2', 'PAYABLE', 500_000)],
  parties: [party('p1', 'محمد'), party('p2', 'أبو بكر')],
  displayCurrency: 'YER',
  openDebts: [],
} as unknown as AskData;

/** The conversation as the phone had it: the last thing answered was about محمد. */
const AFTER_MOHAMED: BotContext = {
  topic: 'party',
  partyId: 'p1',
  partyName: 'محمد',
  category: null,
  period: null,
};

const ask = (question: string): string =>
  resolveAskTurn({ question, context: AFTER_MOHAMED, data: DATA }).reply.headline;

const COLLECTIVES: readonly string[] = [
  'الناس اللي عندهم ليك كام',
  'الناس عليهم كم',
  'كم على الكل',
  'العملاء عندهم لي كام',
  'الموردين عليهم كم',
  'كم لي عند الناس',
];

describe('a collective question is never answered about the party in context', () => {
  it('never answers about the customer the conversation was just about', () => {
    // This is the bleed itself: before the guard, «الناس اللي عندهم ليك كام» was answered «محمد باقي عليه 20,000»
    // because «عندهم» matched the pronoun «عنده» in the follow-up branch.
    const bleeding = COLLECTIVES.filter((question) => ask(question).includes('محمد'));
    expect(bleeding).toEqual([]);
  });

  it('answers the ones the lexicon can read on the side they name', () => {
    expect(ask('الناس اللي عندهم ليك كام')).toContain('لك');
    expect(ask('كم لي عند الناس')).toContain('لك');
  });

  it('reports which collective sentences are still refused, so the gap is visible', () => {
    // Printed, not asserted: these are the collective sentences the bot and the lexicon cannot answer yet, and naming
    // them here is how the next piece of work is chosen instead of remembered.
    const refused = COLLECTIVES.filter((question) => ask(question).includes('ما فهمت'));
    const answered = COLLECTIVES.filter((question) => !refused.includes(question));
    console.log('COLLECTIVES answered: ' + JSON.stringify(answered));
    console.log('COLLECTIVES refused:  ' + JSON.stringify(refused));
    expect(answered.length + refused.length).toBe(COLLECTIVES.length);
  });

  it('still answers a pronoun follow-up about the party in context', () => {
    // The guard must not break the follow-up it protects: «وكم عنده؟» is about محمد and must stay about him.
    expect(ask('وكم عنده')).toContain('محمد');
  });
});
