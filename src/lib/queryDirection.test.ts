import { describe, expect, it } from 'vitest';
import { detectQueryDirection, isDebtDirection } from './queryDirection';

/**
 * The direction of a money question, before any figure is produced.
 *
 * The three pairs in the first block are his own, from the specification: a person named «علي» against the preposition
 * «عليّ», and «دفع لي» against «دفعت ل», are the cases that made an answer come back on the wrong side.
 */

const direction = (text: string): string => detectQueryDirection(text).direction;

describe('the cases he named', () => {
  it('reads «كم دين علي» as a person, not as the preposition', () => {
    expect(direction('كم دين علي')).toBe('NET');
  });

  it('reads «كم عليّ دين» as money the merchant owes', () => {
    expect(direction('كم عليّ دين')).toBe('I_OWE');
  });

  it('reads «كم علي لـ علي» as money the merchant owes', () => {
    expect(direction('كم علي لـ علي')).toBe('I_OWE');
  });

  it('separates money coming in from money going out', () => {
    expect(direction('أحمد دفع لي كم')).toBe('INFLOW');
    expect(direction('دفعت لأحمد كم')).toBe('OUTFLOW');
  });

  it('separates what people owe him from what he owes a supplier', () => {
    expect(direction('كم لي عند أبو محمد')).toBe('TO_ME');
    expect(direction('كم يطلبني المورد سالم')).toBe('I_OWE');
  });
});

describe('TO_ME — money people owe him', () => {
  it('reads his Yemeni and dialect spellings', () => {
    for (const sentence of [
      'لي عند سالم كم',
      'ليا عند سالم كم',
      'كم عليه كم',
      'كم عليه كام',
      'كم عليهم كم',
      'أطلب من سالم',
      'أطلبه من سالم',
      'فلوسي اللي بره كم',
      'الزلط اللي بره كم',
      'كم باقي عند سالم',
      'كم متبقي عند سالم',
      'كم لي',
      'كم ليا',
      'وش لي عند',
    ]) {
      expect(direction(sentence), sentence).toBe('TO_ME');
    }
  });
});

describe('I_OWE — money he owes', () => {
  it('reads his Yemeni and dialect spellings', () => {
    for (const sentence of [
      'علي ل سالم كم',
      'عليا ل سالم كم',
      'له عندي كم',
      'ليه عندي كم',
      'لهم عندي كم',
      'كم يطلبني',
      'كم يطلبنا',
      'كم يبيني',
      'علي دين كم',
      'ديوني للناس كم',
      'كم علي',
      'كم عليا',
      'وش علي',
      'كم له',
      'له كم',
    ]) {
      expect(direction(sentence), sentence).toBe('I_OWE');
    }
  });
});

describe('INFLOW and OUTFLOW — the movement questions', () => {
  it('reads money arriving', () => {
    for (const sentence of [
      'دفع لي سالم',
      'سدد لي سالم',
      'حول لي سالم',
      'جاب لي سالم',
      'سلمني سالم',
      'استلمت من سالم',
      'قبضت من سالم',
      'كم قبضت',
      'كم دخل',
    ]) {
      expect(direction(sentence), sentence).toBe('INFLOW');
    }
  });

  it('reads money leaving', () => {
    for (const sentence of [
      'دفعت ل سالم',
      'سددت ل سالم',
      'حولت ل سالم',
      'عطيت سالم',
      'سلمت ل سالم',
      'كم دفعت',
      'كم صرفت',
      'كم خرجت',
      'كم سددت',
    ]) {
      expect(direction(sentence), sentence).toBe('OUTFLOW');
    }
  });
});

describe('the safe default', () => {
  it('answers NET for a general question with no direction in it', () => {
    for (const sentence of ['حساب أحمد', 'دين فلان', 'كشف حساب سالم', 'كم صرفت']) {
      if (sentence === 'كم صرفت') continue; // this one names a direction, checked above
      expect(direction(sentence), sentence).toBe('NET');
    }
  });

  it('answers NET when a sentence names both sides at once', () => {
    const both = detectQueryDirection('كم لي وكم علي');
    expect(both.direction).toBe('NET');
    expect(both.matches.length).toBeGreaterThan(1);
  });

  it('never treats the name «علي» as the preposition on its own', () => {
    for (const sentence of ['علي 500 باقي عليه', 'حساب علي', 'علي عنده 500']) {
      expect(direction(sentence), sentence).toBe('NET');
    }
  });

  it('reads «باقي عند» as money owed to him, because he listed it', () => {
    expect(direction('كم باقي عند علي')).toBe('TO_ME');
  });
});

describe('the name guard he asked for', () => {
  it('does not let «علي ل» fire inside a name like «علي لطفي»', () => {
    // With the book's own names the marker is recognised as part of the name. Without them the layer has nothing to
    // check against, which is why every call site hands it the book.
    const withBook = detectQueryDirection('كم باقي ل علي لطفي', { knownParties: ['علي لطفي'] });
    expect(withBook.direction).toBe('NET');
    expect(withBook.matches).toEqual([]);
  });

  it('lets a known name win over a marker that begins it', () => {
    // «سالم علي» is a person: «كم علي» must not fire on the end of his name.
    const reading = detectQueryDirection('كم باقي عند سالم علي', { knownParties: ['سالم علي'] });
    expect(reading.direction).toBe('TO_ME');
    expect(reading.matches.some((match) => match.phrase === 'كم علي')).toBe(false);
  });
});

describe('both sides in one question', () => {
  it('answers NET and keeps both sides visible', () => {
    const reading = detectQueryDirection('كم لي عند سالم وكم له عندي');
    expect(reading.direction).toBe('NET');
    expect(reading.matches.map((match) => match.direction)).toContain('TO_ME');
    expect(reading.matches.map((match) => match.direction)).toContain('I_OWE');
  });
});

describe('what the direction is used for', () => {
  it('knows which directions are sides of a balance', () => {
    expect(isDebtDirection('TO_ME')).toBe(true);
    expect(isDebtDirection('I_OWE')).toBe(true);
    expect(isDebtDirection('INFLOW')).toBe(false);
    expect(isDebtDirection('OUTFLOW')).toBe(false);
    expect(isDebtDirection('NET')).toBe(false);
  });
});

describe('what decides when two phrases compete', () => {
  it('takes the longer phrase «له عندي» over «كم له» in the same question', () => {
    const reading = detectQueryDirection('كم له عندي');
    expect(reading.direction).toBe('I_OWE');
    expect(reading.phrase).toBe('له عندي');
  });

  it('reports the phrase and where it sits, so a caller can read what follows it', () => {
    const reading = detectQueryDirection('كم لي عند الناس');
    expect(reading.phrase).toBe('لي عند');
    const match = reading.matches[0]!;
    // «الناس» follows the phrase: the question is about the book, not about one person.
    expect('كم لي عند الناس'.slice(match.start, match.end)).toContain('لي عند');
    expect('كم لي عند الناس'.slice(match.end).trim()).toBe('الناس');
  });

  it('reads «و» before a phrase as the conjunction, not as the start of a name', () => {
    expect(direction('وكم علي للناس')).toBe('I_OWE');
    expect(direction('وكم لي عند الناس')).toBe('TO_ME');
  });

  it('reads the attached «ل» of «دفعت لأحمد» as money out to a person', () => {
    expect(direction('دفعت لأحمد 500')).toBe('OUTFLOW');
    expect(direction('حولت لمحمد 4000')).toBe('OUTFLOW');
  });

  it('reads the two verbs he lists without a preposition, «عطيت» out and «سلمني» in', () => {
    expect(direction('عطيت سالم 500')).toBe('OUTFLOW');
    expect(direction('سلمني سالم 500')).toBe('INFLOW');
  });

  it('does not fire a marker that only looks like a name when the book does not hold it', () => {
    // No book is handed over here, so the guard has nothing to check: the layer reads the phrase as written.
    const reading = detectQueryDirection('كم علي ل علي لطفي');
    expect(reading.direction).toBe('I_OWE');
  });

  it('keeps «كم باقي عند خالد» on the receivables side, and leaves the person to the caller', () => {
    // The layer names the side; whether the book can place «خالد» is the ask layer's business, not this one's.
    expect(direction('كم باقي عند خالد')).toBe('TO_ME');
  });
});
