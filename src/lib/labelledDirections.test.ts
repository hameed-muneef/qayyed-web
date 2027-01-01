import { describe, expect, it } from 'vitest';
import type { Party } from '../domain/types';
import { askLocally, matchAskQuery, type AskCashRow, type AskData } from './ask';
import { minor } from '../domain/money';

/**
 * The direction and the surface of his own 56 sentences, one rule at a time.
 *
 * Every line here was read the wrong way on 1 January, and each is pinned with the frame or reader that was changed for
 * it: the party the grammar found winning over a lookalike name the book holds, the side of the book when nobody is
 * named, the verbs he uses for money moving, and the two questions that were answered on the wrong surface. His
 * sentence is written exactly as he sent it, so a change to a spelling of his is a failing test, not a quiet edit.
 */
const PARTIES = [
  { id: 'p1', name: 'احمد' },
  { id: 'p2', name: 'علي' },
  { id: 'p3', name: 'سالم' },
  { id: 'p4', name: 'حسن' },
  { id: 'p5', name: 'محمد' },
  { id: 'p6', name: 'خالد' },
  { id: 'p7', name: 'فهد' },
  { id: 'p8', name: 'سعيد' },
  { id: 'p9', name: 'ابو حسن' },
  { id: 'p10', name: 'فارس' },
  { id: 'p11', name: 'راشد' },
  { id: 'p12', name: 'عمر' },
  { id: 'p13', name: 'ابو صالح' },
  { id: 'p14', name: 'ابو محمد' },
  { id: 'p15', name: 'ابو يوسف' },
  { id: 'p16', name: 'ناصر' },
].map((row) => ({
  ...row,
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
})) as readonly Party[];

const CATEGORIES = ['بضاعة ومخزون', 'مبيعات', 'مواصلات', 'إيجار ومرافق', 'فواتير', 'غير مصنّف من الديون'];

const read = (text: string) => matchAskQuery(text, PARTIES, CATEGORIES);

describe('«علي» in his sentences: the obligation, or the customer', () => {
  it('reads «كم عاد علي لحسن» as what is owed on him to حسن', () => {
    const query = read('كم عاد علي لحسن');
    expect(query).toMatchObject({ intent: 'PARTY_BALANCE', direction: 'OWED_BY_ME', partyName: 'حسن' });
  });

  it('reads «كم علي لمحمد حق القمح» the same way, and does not stop at the name علي', () => {
    expect(read('كم علي لمحمد حق القمح')).toMatchObject({
      intent: 'PARTY_BALANCE',
      direction: 'OWED_BY_ME',
      partyName: 'محمد',
    });
  });

  it('keeps علي as the party when the sentence puts him after «ل»', () => {
    expect(read('كم عليا لعلي')).toMatchObject({
      intent: 'PARTY_BALANCE',
      direction: 'OWED_BY_ME',
      partyName: 'علي',
    });
  });

  it('reads «كم باقي علي من حساب الجملة» as what he owes everyone, naming nobody', () => {
    expect(read('كم باقي علي من حساب الجملة')).toMatchObject({ intent: 'DEBTS_I_OWE' });
  });

  it('reads «كم دين علي» as the net of the debts, which is his own label for it', () => {
    expect(read('كم دين علي')).toMatchObject({ intent: 'DEBTS_BOTH' });
  });
});

describe('a side of the book with nobody named', () => {
  it('answers «الزلط اللي لي بره عند الناس كم» with the receivables', () => {
    expect(read('الزلط اللي لي بره عند الناس كم')).toMatchObject({ intent: 'DEBTS_TO_ME' });
  });

  it('answers «الزلط اللي علي للغير كم توصل» with the payables', () => {
    expect(read('الزلط اللي علي للغير كم توصل')).toMatchObject({ intent: 'DEBTS_I_OWE' });
  });

  it('answers «من اللي يطلبوني بيس» with the payables, not a refusal', () => {
    expect(read('من اللي يطلبوني بيس')).toMatchObject({ intent: 'DEBTS_I_OWE' });
  });

  it('answers «الآجل اللي عند الزباين كم واصل» with the receivables, not a person called الزباين', () => {
    expect(read('الآجل اللي عند الزباين كم واصل')).toMatchObject({ intent: 'DEBTS_TO_ME' });
  });
});

describe('the verbs he uses for money moving', () => {
  it('reads «كم وصلني حول من فهد» as money in from فهد', () => {
    expect(read('كم وصلني حول من فهد')).toMatchObject({ intent: 'PARTY_COLLECTED', partyName: 'فهد' });
  });

  it('reads «محمد وافى كم من دينه» as what محمد paid', () => {
    expect(read('محمد وافى كم من دينه')).toMatchObject({ intent: 'PARTY_COLLECTED', partyName: 'محمد' });
  });

  it('reads «علي عطاني كم هذا الاسبوع» as money in from علي', () => {
    expect(read('علي عطاني كم هذا الاسبوع')).toMatchObject({ intent: 'PARTY_COLLECTED', partyName: 'علي' });
  });

  it('reads «كم حولت بيس لخالد» as money out to خالد', () => {
    expect(read('كم حولت بيس لخالد')).toMatchObject({ intent: 'PARTY_PAID', partyName: 'خالد' });
  });

  it('reads «ايش اللي دخل الدرج اليوم» as what came in, one side', () => {
    expect(read('ايش اللي دخل الدرج اليوم')).toMatchObject({ intent: 'MONTH_INCOME', period: 'TODAY' });
  });

  it('reads «ايش اللي خرج من الدرج امس» as what went out, one side', () => {
    expect(read('ايش اللي خرج من الدرج امس')).toMatchObject({ intent: 'MONTH_SPENT', period: 'YESTERDAY' });
  });
});

describe('a person asked about both ways', () => {
  it('answers «سعيد له كم وعليه كم» with both sides', () => {
    expect(read('سعيد له كم وعليه كم')).toMatchObject({ intent: 'PARTY_BOTH', partyName: 'سعيد' });
  });

  it('answers «وريني حساب احمد كم» with both sides', () => {
    expect(read('وريني حساب احمد كم')).toMatchObject({ intent: 'PARTY_BOTH', partyName: 'احمد' });
  });

  it('answers «ايش وضع حسابي مع ابو حسن» with both sides', () => {
    expect(read('ايش وضع حسابي مع ابو حسن')).toMatchObject({ intent: 'PARTY_BOTH', partyName: 'ابو حسن' });
  });

  it('does not turn a one-sided question into both sides: «فارس عليه كم لي بالضبط»', () => {
    expect(read('فارس عليه كم لي بالضبط')).toMatchObject({
      intent: 'PARTY_BALANCE',
      direction: 'OWED_TO_ME',
      partyName: 'فارس',
    });
  });
});

describe('the surface a question is answered on', () => {
  it('reads «قفلنا الصندوق امس على كم» as the closing figure, not the drawer', () => {
    expect(read('قفلنا الصندوق امس على كم')).toMatchObject({ intent: 'CLOSURE_DIFF' });
  });

  it('reads «كم اطلب من سالم» as money owed to him, not owed by him', () => {
    expect(read('كم اطلب من سالم')).toMatchObject({
      intent: 'PARTY_BALANCE',
      direction: 'OWED_TO_ME',
      partyName: 'سالم',
    });
  });
});

describe('a person the sentence points at but does not name', () => {
  it('asks which supplier «المورد الفلاني كم عاد له عندنا» means, instead of answering the whole book', () => {
    expect(read('المورد الفلاني كم عاد له عندنا')).toMatchObject({ intent: 'PARTY_NEEDED' });
  });

  it('asks which customer «كم متبقي على الزبون هذا» means', () => {
    expect(read('كم متبقي على الزبون هذا')).toMatchObject({ intent: 'PARTY_NEEDED' });
  });

  it('leaves a statement as the customer balance: «وريني كشف حساب سعيد كامل»', () => {
    expect(read('وريني كشف حساب سعيد كامل')).toMatchObject({
      intent: 'PARTY_BALANCE',
      partyName: 'سعيد',
    });
  });
});

describe('money in the drawer with his name on it', () => {
  const row = (over: Partial<AskCashRow>): AskCashRow => ({
    kind: over.kind ?? 'INCOME',
    category: over.category ?? 'مبيعات',
    currency: over.currency ?? 'YER',
    amountMinor: over.amountMinor ?? minor(500_000),
    dateIso: over.dateIso ?? '2026-12-27',
    note: null,
    party: over.party ?? null,
    cancelled: over.cancelled ?? false,
  });
  const book = (rows: readonly AskCashRow[]): AskData =>
    ({
      today: '2026-12-27',
      cashRows: rows,
      entries: [],
      parties: PARTIES,
      displayCurrency: 'YER',
      openDebts: [],
    }) as unknown as AskData;

  it('answers «كم جاب لي احمد اليوم» with the income row recorded in his name', () => {
    const answer = askLocally('كم جاب لي احمد اليوم', book([row({ party: 'احمد' })]));
    expect(answer.headline).toBe('استلمت من احمد: 5,000 ريال يمني');
    expect(answer.period).toBe('اليوم');
  });

  it('does not count a row from another day when the sentence asks about today', () => {
    const answer = askLocally('كم جاب لي احمد اليوم', book([row({ party: 'احمد', dateIso: '2026-12-20' })]));
    expect(answer.headline).toBe('ما في تحصيل مسجّل من احمد.');
  });

  it('still says there is none when the drawer holds nothing in his name', () => {
    const answer = askLocally('ابو صالح سلمني كم', book([row({ party: 'احمد' })]));
    expect(answer.headline).toBe('ما في تحصيل مسجّل من ابو صالح.');
  });
});
