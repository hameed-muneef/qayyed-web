import { describe, expect, it } from 'vitest';
import { ASK_GATE_CONFIDENCE, askLocally, gatedIntent, type AskData } from './ask';

/**
 * The classifier gate: it may only speak where the rule engine has nothing, only when it is confident, and never on a
 * question that names a period — the classifier carries no period, so answering would print this month's figure for a
 * question about last week.
 */

const data: AskData = {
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
};

describe('the confidence gate', () => {
  it('answers a sentence the rule engine cannot read, when the classifier is sure', () => {
    // «قد معي كم بالريال اليمني» asks the drawer's balance; the rule engine has no reading for it.
    expect(gatedIntent('قد معي كم بالريال اليمني')).toBe('CASHBOX');
    const answer = askLocally('قد معي كم بالريال اليمني', data);
    expect(answer.kind).not.toBe('unknown');
  });

  it('keeps its mouth shut on a question that names a period', () => {
    // The classifier reads the intent but carries no period, and this month's figure is not last week's.
    expect(gatedIntent('قد معي كم بالريال اليمني الأسبوع الماضي')).toBeNull();
  });

  it('leaves a sentence it cannot place to the engine, which asks', () => {
    expect(gatedIntent('كيف حال السوق اليوم')).toBeNull();
    expect(askLocally('كيف حال السوق اليوم', data).kind).toBe('unknown');
  });

  it('is off when the caller turns it off, so the rule engine can be measured alone', () => {
    const gated = askLocally('قد معي كم بالريال اليمني', data);
    const plain = askLocally('قد معي كم بالريال اليمني', data, { gate: false });
    expect(gated.kind).not.toBe('unknown');
    expect(plain.kind).toBe('unknown');
  });

  it('states its threshold where the data put it', () => {
    // 0.70 keeps 17 of the 19 sentences the gate can recover and sits above every wrong classifier reading under 0.77.
    expect(ASK_GATE_CONFIDENCE).toBe(0.7);
  });

  it('never answers an average, which the app refuses on purpose', () => {
    expect(gatedIntent('كم معدل صرفي اليومي')).toBeNull();
  });
});
