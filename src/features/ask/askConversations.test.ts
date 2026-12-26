import { describe, expect, it } from 'vitest';
import { askDataOf, HOUSEHOLD, SHOP, WHOLESALE } from '../../lib/scenarios/books';
import {
  ASK_CONVERSATIONS,
  conversationsTable,
  runConversation,
  scoreConversations,
} from './askConversations';

/**
 * The chat, turn by turn.
 *
 * The corpus in askCorpus.ts asks each question cold. These conversations carry the context forward the way the screen
 * does, so a reply that answers the previous question fails here even though it passes there.
 */

describe('a conversation, not a question', () => {
  const score = scoreConversations(askDataOf(SHOP));

  it('breaks no rule it states', () => {
    const broken = score.rows.filter((row) => row.broken.length > 0);
    expect(
      broken.map(
        (row) => row.conversation + ' / ' + row.says + ' → ' + row.said + ' [' + row.broken.join('، ') + ']',
      ),
    ).toEqual([]);
  });

  it('prints the conversations and their turns', () => {
    console.log(
      [
        'ASK CONVERSATIONS ' +
          String(score.conversations) +
          ' conversations, ' +
          String(score.turns) +
          ' turns',
        'ASK CONVERSATIONS ' + String(score.answered) + ' answered from the book',
        'ASK CONVERSATIONS ' + String(score.needsModel) + ' would need a model',
        conversationsTable(score),
      ].join('\n'),
    );
    expect(score.conversations).toBeGreaterThanOrEqual(5);
    expect(score.answered).toBeGreaterThan(0);
  });

  it('keeps every answer tied to the span it covers', () => {
    for (const conversation of ASK_CONVERSATIONS) {
      for (const result of runConversation(conversation, askDataOf(SHOP))) {
        if (result.turn.reply.kind !== 'answer') continue;
        expect(result.turn.reply.period.trim(), conversation.name).not.toBe('');
      }
    }
  });

  it('runs on the other books without breaking a rule', () => {
    for (const book of [WHOLESALE, HOUSEHOLD]) {
      const other = scoreConversations(askDataOf(book));
      const broken = other.rows.filter((row) => row.broken.length > 0);
      expect(
        broken.map(
          (row) => book.key + ' / ' + row.says + ' → ' + row.said + ' [' + row.broken.join('، ') + ']',
        ),
      ).toEqual([]);
    }
  });
});

import { minor } from '../../domain/money';
import { resolveAskTurn } from './askTurn';
import { EMPTY_BOT_CONTEXT } from './botIntelligence';

/** Two customers who share a first name: the chat must ask which one, never pick one of them. */
const SAME_FIRST_NAME = {
  today: '2026-12-26',
  displayCurrency: 'YER',
  parties: [
    {
      id: 'p1',
      name: 'أحمد الحميري',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'p2',
      name: 'أحمد صالح',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
  ],
  cashRows: [],
  entries: [
    {
      id: 'e1',
      reference: 'D-1',
      type: 'DEBT' as const,
      partyId: 'p1',
      side: 'RECEIVABLE' as const,
      currency: 'YER',
      amountMinor: minor(30_000),
      entryDate: '2026-12-01',
      dueDate: null,
      description: null,
      createdAt: 1,
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'user' as const,
      purpose: '' as const,
    },
    {
      id: 'e2',
      reference: 'D-2',
      type: 'DEBT' as const,
      partyId: 'p2',
      side: 'RECEIVABLE' as const,
      currency: 'YER',
      amountMinor: minor(11_000),
      entryDate: '2026-12-02',
      dueDate: null,
      description: null,
      createdAt: 1,
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'user' as const,
      purpose: '' as const,
    },
  ],
};

describe('a name two customers share', () => {
  it('asks which one instead of choosing a balance', () => {
    const turn = resolveAskTurn({
      question: 'كم باقي عند أحمد؟',
      context: EMPTY_BOT_CONTEXT,
      data: SAME_FIRST_NAME,
    });
    const said = turn.reply.headline + ' ' + turn.reply.lines.join(' ');
    expect(said).toContain('أحمد الحميري');
    expect(said).toContain('أحمد صالح');
    expect(turn.reply.headline).toContain('حسابات');
  });
});
