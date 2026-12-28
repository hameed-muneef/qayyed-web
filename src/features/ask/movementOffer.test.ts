import { describe, expect, it } from 'vitest';
import { understandVoiceEntry } from '../../lib/voiceUnderstand';
import { askLocally, type AskData } from '../../lib/ask';
import { movementOfferFor } from './movementOffer';
import { minor } from '../../domain/money';

/**
 * A movement spoken in the ask box is a movement, not a question.
 *
 * «دفعت ٥٠٠ لسالم» used to be answered with Salem's balance, which reads as if the payment had been recorded. The
 * chat now decides this before it builds any answer, and these are the two sentences that showed the problem.
 */
const DATA = {
  today: '2026-12-27',
  cashRows: [],
  entries: [],
  parties: [
    {
      id: 'p1',
      name: 'سالم',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
  ],
  displayCurrency: 'YER',
  creditLimits: [],
  closing: null,
  budget: null,
  openDebts: [
    {
      partyName: 'سالم',
      side: 'RECEIVABLE',
      currency: 'YER',
      remainingMinor: minor(200_000),
      entryDate: '2026-12-01',
      dueDate: null,
    },
  ],
} as unknown as AskData;

describe('a movement in the chat', () => {
  it('is offered, not answered with a balance', async () => {
    for (const sentence of ['دفعت ٥٠٠ لسالم', 'صرفت ٣٠٠ على بضاعة', 'صرفت ٣٠٠']) {
      const parsed = await understandVoiceEntry(sentence, { knownParties: ['سالم'], bookCurrency: 'YER' });
      const offer = movementOfferFor(parsed, { bookCurrency: 'YER', knownParties: ['سالم'] });
      expect(offer, sentence).not.toBeNull();
      expect(parsed.isQuestion, sentence).toBe(false);
    }
  });

  it('and the balance answer it used to give is still a real answer to a real question', () => {
    // The question still works; what changed is that the movement sentence never reaches it.
    const answer = askLocally('كم باقي على سالم', DATA);
    expect(answer.kind).not.toBe('unknown');
  });
});

/**
 * A transfer that names who sent it says so, without inventing a debt.
 *
 * «وصل حوالة ٥٠ ألف من أحمد» is 50,000 in from أحمد: the kind is income because nothing in the sentence says he owed it,
 * but a row that cannot say where the money came from is not traceable, so the name rides on the entry.
 */
describe('income that names where it came from', () => {
  it('carries the name into the line', async () => {
    const parsed = await understandVoiceEntry('وصل حوالة ٥٠ ألف من ماهر', { bookCurrency: 'YER' });
    const offer = movementOfferFor(parsed, { bookCurrency: 'YER', knownParties: [] });
    expect(offer).not.toBeNull();
    expect(offer?.line).toContain('دخل — 50,000');
    expect(offer?.line).toContain('من «ماهر»');
    expect(offer?.unknownParty).toBe('ماهر');
  });

  it('says nothing about a sender when the sentence names none', async () => {
    const parsed = await understandVoiceEntry('بعت بضاعة ٢٠٠٠٠ ريال', { bookCurrency: 'YER' });
    const offer = movementOfferFor(parsed, { bookCurrency: 'YER', knownParties: [] });
    expect(offer?.line).toContain('دخل — 20,000');
    expect(offer?.line).not.toContain('من «');
  });
});
