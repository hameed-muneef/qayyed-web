import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { HELP_TOPICS, normalizeHelp, topicsFor } from './topics';
import { ASK_UNKNOWN_HEADLINE, askLocally, type AskData } from '../../lib/ask';
import { minor } from '../../domain/money';

/**
 * The help section is static copy about the app, and the ask screen is figures from the book. These tests hold the two
 * apart: every topic is present and answerable, the search finds it, and no ask path ever answers with help text.
 */

const BOOK: AskData = {
  today: '2026-12-27',
  cashRows: [],
  entries: [],
  parties: [],
  displayCurrency: 'YER',
};

describe('the topics', () => {
  it('carries every topic the merchant needs, once each', () => {
    const ids = HELP_TOPICS.map((topic) => topic.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(HELP_TOPICS.length).toBeGreaterThanOrEqual(14);
    for (const id of [
      'record-debt',
      'collect-debt',
      'installments',
      'close-day',
      'statement-export',
      'where-files',
      'backup',
      'reminders',
      'budgets',
      'currencies',
      'audit',
      'trash',
      'ask',
    ]) {
      expect(ids, id).toContain(id);
    }
  });

  it('gives every topic a title, an answer and search words, in the merchant’s Arabic', () => {
    for (const topic of HELP_TOPICS) {
      expect(topic.title.trim(), topic.id).not.toBe('');
      expect(topic.answer.trim().length, topic.id).toBeGreaterThan(30);
      expect(topic.keywords.length, topic.id).toBeGreaterThan(0);
      // No English prose and no placeholder in a sentence a merchant reads.
      expect(topic.answer, topic.id).not.toMatch(/TODO|lorem|undefined|\[object/);
    }
  });

  it('finds a topic by the words the screens use, however they are written', () => {
    expect(topicsFor('نسخة').map((t) => t.id)).toContain('backup');
    expect(topicsFor('قسط').map((t) => t.id)).toContain('installments');
    expect(topicsFor('اقساط').map((t) => t.id)).toContain('installments');
    expect(topicsFor('PDF').map((t) => t.id)).toContain('statement-export');
    expect(topicsFor('واتساب').map((t) => t.id)).toContain('statement-export');
    expect(topicsFor('إغلاق').map((t) => t.id)).toContain('close-day');
    expect(topicsFor('اغلاق').map((t) => t.id)).toContain('close-day');
  });

  it('shows everything when the search is empty, and nothing when it cannot match', () => {
    expect(topicsFor('').length).toBe(HELP_TOPICS.length);
    expect(topicsFor('   ').length).toBe(HELP_TOPICS.length);
    expect(topicsFor('ززززز').length).toBe(0);
  });

  it('folds the spellings of Arabic the way the rest of the app does', () => {
    expect(normalizeHelp('أقساط')).toBe(normalizeHelp('اقساط'));
    expect(normalizeHelp('مساعده')).toBe(normalizeHelp('مساعدة'));
  });
});

describe('the ask screen never answers with help text', () => {
  it('never returns a help answer from any question, known or not', () => {
    const questions = [
      'كم صرفت هذا الشهر',
      'كم باقي عند أحمد',
      'أعمار الديون',
      'كيف أسجل دين',
      'ازاي اطلع نسخة احتياطية',
      'فين بيتحفظ الملف',
      'كيف أشغل الميزانية',
      'كيف أضيف عملة',
      'ايه هي المساعدة',
      'كيف حال السوق اليوم',
    ];
    for (const question of questions) {
      const answer = askLocally(question, BOOK);
      const text = answer.headline + ' ' + answer.lines.join(' ');
      for (const topic of HELP_TOPICS) {
        expect(text, question + ' / ' + topic.id).not.toContain(topic.answer);
      }
      // The one line the screen adds under the generic refusal is not part of the answer itself.
      expect(text).not.toContain('المساعدة فيها الشرح');
    }
  });

  it('reads a how-to question as a how-to, not as a question about the book', () => {
    // Without this, «كيف أسجل دين جديد» is read as a debts question and answered with a figure refusal - and the bridge
    // would never appear on the sentence a merchant is most likely to type.
    for (const question of [
      'كيف أسجل دين جديد',
      'ازاي أطلع نسخة احتياطية',
      'إزاي أضيف عملة تانية',
      'طريقة أحفظ كشف الحساب',
    ]) {
      const answer = askLocally(question, BOOK);
      expect(answer.kind, question).toBe('unknown');
      expect(answer.headline, question).toBe(ASK_UNKNOWN_HEADLINE);
    }
  });

  it('leaves a figure question that merely opens with «كيف» as the figure question it is', () => {
    // His own line: it asks for a comparison, and the how-to rule must not swallow it.
    const answer = askLocally('كيف ادائي المالي هذا الشهر مقارنة بالسابق', BOOK);
    expect(answer.headline).not.toBe(ASK_UNKNOWN_HEADLINE);
  });

  it('keeps the party and account refusals out of the bridge', () => {
    // These are money questions with the book in hand: they ask which person, not how the app works.
    const withParty: AskData = {
      ...BOOK,
      parties: [
        {
          id: 'p1',
          name: 'أحمد علي',
          phone: null,
          isCustomer: true,
          isSupplier: false,
          archivedAt: null,
          createdAt: 1,
        },
        {
          id: 'p2',
          name: 'أحمد العمري',
          phone: null,
          isCustomer: true,
          isSupplier: false,
          archivedAt: null,
          createdAt: 1,
        },
      ],
      entries: [
        {
          id: 'e1',
          reference: 'D-000001',
          type: 'DEBT',
          partyId: 'p1',
          side: 'RECEIVABLE',
          currency: 'YER',
          amountMinor: minor(100_000),
          entryDate: '2026-12-20',
          dueDate: null,
          description: null,
          createdAt: 1,
          reversesEntryId: null,
          correctionOfId: null,
          actor: 'user',
          purpose: '',
        },
      ],
    };
    const ambiguous = askLocally('كم باقي عند أحمد', withParty);
    expect(ambiguous.kind).toBe('unknown');
    expect(ambiguous.headline).not.toBe(ASK_UNKNOWN_HEADLINE);
    const missing = askLocally('كم باقي عند خالد', withParty);
    expect(missing.kind).toBe('unknown');
    expect(missing.headline).not.toBe(ASK_UNKNOWN_HEADLINE);
  });

  it('does not read the help copy into the ask layer at all', () => {
    const askSource = readFileSync('src/lib/ask.ts', 'utf8');
    expect(askSource).not.toContain('features/help');
    expect(askSource).not.toContain('HELP_TOPICS');
    for (const topic of HELP_TOPICS) {
      expect(askSource, topic.id).not.toContain(topic.title);
    }
  });
});
