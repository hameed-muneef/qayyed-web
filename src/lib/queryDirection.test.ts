import { describe, expect, it } from 'vitest';
import {
  DIRECTION_PHRASES,
  detectQueryDirection,
  directionOfFrame,
  frameOfPhrase,
  isDebtDirection,
  normalizeForDirection,
} from './queryDirection';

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
    for (const sentence of ['علي 500', 'حساب علي', 'علي عنده 500']) {
      expect(direction(sentence), sentence).toBe('NET');
    }
    // «باقي عليه» is a shape of its own and is read as what is still on that person. That is the frame speaking, not the
    // name: the same sentence without it has no side in it.
    expect(direction('باقي عليه 500')).toBe('TO_ME');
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

/**
 * The second specification, 1 January 2027: every case below is written the way the market writes it — no shadda, no
 * harakat — and every one names what it separates.
 */
describe('his market dialects, written without a single haraka', () => {
  it('reads «كم زلط لي عند سالم» as money people owe him, because «زلط» is money', () => {
    expect(direction('كم زلط لي عند سالم')).toBe('TO_ME');
  });

  it('reads «باقي عاد عند سالم» as his, because «عاد عند» is on his own list', () => {
    expect(direction('باقي عاد عند سالم')).toBe('TO_ME');
  });

  it('reads «سالم يطلبني كم» as money he owes, because the person is asking him for it', () => {
    expect(direction('سالم يطلبني كم')).toBe('I_OWE');
  });

  it('reads «عطاني سالم كم» as money arriving', () => {
    expect(direction('عطاني سالم كم')).toBe('INFLOW');
  });

  it('reads «جاب لي سالم كم» as money arriving, not as a sentence to record', () => {
    expect(direction('جاب لي سالم كم')).toBe('INFLOW');
  });

  it('reads the Egyptian «كام» exactly as «كم»', () => {
    expect(direction('كام لي عند سالم')).toBe('TO_ME');
    expect(direction('كام علي دين')).toBe('I_OWE');
  });

  it('reads «ليا» as «لي» even when the asking word sits inside the shape', () => {
    expect(direction('ليا كم عند سالم')).toBe('TO_ME');
  });

  it('reads «عليا كام عندي» as money he owes, through two spellings at once', () => {
    expect(direction('عليا كام عندي')).toBe('I_OWE');
  });

  it('reads «ليه عندي كم» as money he owes', () => {
    expect(direction('ليه عندي كم')).toBe('I_OWE');
  });

  it('reads the Egyptian «عايز مني كم» as money he owes', () => {
    expect(direction('عايز مني كم')).toBe('I_OWE');
  });

  it('reads the Egyptian «دخلتلي كم» as money arriving', () => {
    expect(direction('دخلتلي كم')).toBe('INFLOW');
  });

  it('reads «وش لي عند سالم» as money people owe him', () => {
    expect(direction('وش لي عند سالم')).toBe('TO_ME');
  });

  it('reads the Gulf «يبيني سالم كم» as money he owes', () => {
    expect(direction('يبيني سالم كم')).toBe('I_OWE');
  });

  it('reads the Levantine «بده مني كم» as money he owes', () => {
    expect(direction('بده مني كم')).toBe('I_OWE');
  });

  it('reads «حولت له كم» as money leaving, not as money arriving', () => {
    expect(direction('حولت له كم')).toBe('OUTFLOW');
  });
});

describe('the trap of «علي», resolved by where the word sits and nothing else', () => {
  it('reads «كم دين علي» as a person and a question with no side in it', () => {
    const reading = detectQueryDirection('كم دين علي');
    expect(reading.direction).toBe('NET');
    expect(reading.party).toBe('علي');
  });

  it('reads «كم علي دين» as money he owes, with no party at all', () => {
    const reading = detectQueryDirection('كم علي دين');
    expect(reading.direction).toBe('I_OWE');
    expect(reading.party).toBeNull();
  });

  it('reads «كم علي لعلي» as money he owes, and names the second «علي» as the person', () => {
    const reading = detectQueryDirection('كم علي لعلي');
    expect(reading.direction).toBe('I_OWE');
    expect(reading.party).toBe('علي');
  });

  it('reads «كم لي عند علي» as money owed to him, and names علي as the person', () => {
    const reading = detectQueryDirection('كم لي عند علي');
    expect(reading.direction).toBe('TO_ME');
    expect(reading.party).toBe('علي');
  });

  it('reads «علي دفع لي كم» as money arriving, with علي as the person who paid', () => {
    const reading = detectQueryDirection('علي دفع لي كم');
    expect(reading.direction).toBe('INFLOW');
    expect(reading.party).toBe('علي');
  });

  it('reads «دفعت لعلي كم» as money leaving, with the ل written onto the name', () => {
    const reading = detectQueryDirection('دفعت لعلي كم');
    expect(reading.direction).toBe('OUTFLOW');
    expect(reading.party).toBe('علي');
  });

  it('takes the person out of the question before it reads the direction', () => {
    const reading = detectQueryDirection('كم باقي عند علي لطفي', { knownParties: ['علي لطفي'] });
    expect(reading.party).toBe('علي لطفي');
    expect(reading.direction).toBe('TO_ME');
    // The name is gone from the residue, so no phrase can fire on its letters.
    expect(reading.residue).not.toContain('لطفي');
  });
});

describe('the spelling slips he named', () => {
  it('reads «علية كم» as «عليه كم»: what the person still has on him', () => {
    expect(direction('علية كم')).toBe('TO_ME');
  });

  it('reads «لية كام عندي» as money he owes', () => {
    expect(direction('لية كام عندي')).toBe('I_OWE');
  });

  it('reads «الي علي كم» as money he owes, with «الي» read as «اللي»', () => {
    expect(direction('الي علي كم')).toBe('I_OWE');
  });

  it('normalizes the harakat away, unifies the letters, and leaves the words', () => {
    expect(normalizeForDirection('كَمْ عَلَيَّ دَيْنٌ')).toBe('كم علي دين');
    expect(normalizeForDirection('عليا كام')).toBe('علي كم');
    expect(normalizeForDirection('رصيد على')).toBe('رصيد علي');
  });
});

describe('a question that names a person and no side', () => {
  it('answers NET for «حساب أحمد» and keeps the person, spelled the way the layer writes it', () => {
    const reading = detectQueryDirection('حساب أحمد');
    expect(reading.direction).toBe('NET');
    // The party comes back normalized (alef unified), the way the direction was read; the ask layer resolves it to the
    // book's own spelling before it answers.
    expect(reading.party).toBe('احمد');
  });

  it('answers NET for «رصيد خالد» and keeps the person', () => {
    const reading = detectQueryDirection('رصيد خالد');
    expect(reading.direction).toBe('NET');
    expect(reading.party).toBe('خالد');
  });

  it('answers NET for «له كم وعليه كم», the example he wrote', () => {
    const reading = detectQueryDirection('له كم وعليه كم');
    expect(reading.direction).toBe('NET');
    expect(reading.matches.map((match) => match.direction)).toContain('I_OWE');
    expect(reading.matches.map((match) => match.direction)).toContain('TO_ME');
  });

  it('never turns a collective into a person', () => {
    expect(detectQueryDirection('كم لي عند الناس').party).toBeNull();
    expect(detectQueryDirection('كم باقي عند الكل').party).toBeNull();
  });
});

/**
 * The floor: every string he wrote, in the frame it speaks. This is the test that keeps the lexicon honest when the
 * grammar changes — a phrase that stops resolving to its own frame is a phrase that stopped working.
 */
describe('his own strings, each one carried by a frame', () => {
  it('gives every string in his lists a frame, and the frame carries the list it came from', () => {
    for (const direction of ['TO_ME', 'I_OWE', 'INFLOW', 'OUTFLOW'] as const) {
      for (const phrase of DIRECTION_PHRASES[direction]) {
        const frame = frameOfPhrase(phrase);
        expect(frame, phrase).not.toBeNull();
        expect(directionOfFrame(frame!), phrase).toBe(direction);
      }
    }
  });
});

/**
 * Sentences in none of his lists, read by the frames alone. This is the proof that the layer generalises rather than
 * memorises: every sentence below is new, and each one names the frame that read it.
 */
const UNSEEN: readonly { readonly sentence: string; readonly direction: string; readonly frame: string }[] = [
  { sentence: 'كم له عند خالد', direction: 'I_OWE', frame: 'له + كم, a party at the end' },
  { sentence: 'سلمت لأحمد كم', direction: 'OUTFLOW', frame: 'a payment verb and the ل on a name' },
  { sentence: 'قبضت من سالم كم', direction: 'INFLOW', frame: 'a receipt verb and من' },
  { sentence: 'كم عليا للموزع', direction: 'I_OWE', frame: 'the asking word before علي' },
  { sentence: 'عاد عند أبو بكر كم', direction: 'TO_ME', frame: 'عاد + عند' },
  { sentence: 'حولت لسالم كم', direction: 'OUTFLOW', frame: 'a transfer verb and ل, not the له after it' },
  { sentence: 'كم لي عند الزباين', direction: 'TO_ME', frame: 'لي + عند + a collective' },
  { sentence: 'وش عليهم', direction: 'TO_ME', frame: 'the asking word and عليهم, with no كم after it' },
  { sentence: 'كم عليه', direction: 'TO_ME', frame: 'the asking word and عليه' },
  { sentence: 'استلمت من الموزع كم', direction: 'INFLOW', frame: 'a receipt verb and من' },
  { sentence: 'كم لها عندي', direction: 'I_OWE', frame: 'لها + عندي' },
  { sentence: 'عطيت الموزع كم', direction: 'OUTFLOW', frame: 'a payment verb with no preposition at all' },
  {
    sentence: 'دفعت للموزع كم',
    direction: 'OUTFLOW',
    frame: 'a payment verb and the ل written onto the name',
  },
  {
    sentence: 'سددت للمورد كم',
    direction: 'OUTFLOW',
    frame: 'a settlement verb and the ل written onto the name',
  },
  { sentence: 'كم لنا عند الناس', direction: 'TO_ME', frame: 'لنا + عند + الناس' },
  { sentence: 'كم مديون للمورد', direction: 'I_OWE', frame: 'the standing word مديون' },
];

describe('sentences in none of his lists, read by the frames', () => {
  it('reads every unseen sentence on the side its frame names', () => {
    const wrong: string[] = [];
    for (const { sentence, direction: expected, frame } of UNSEEN) {
      const reading = detectQueryDirection(sentence, { knownParties: ['أحمد', 'سالم'] });
      if (reading.direction !== expected)
        wrong.push(`${sentence} (${frame}) → ${reading.direction}, want ${expected}`);
    }
    expect(wrong, wrong.join('\n')).toEqual([]);
    expect(UNSEEN.length).toBeGreaterThanOrEqual(12);
  });
});
