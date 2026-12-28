/**
 * The sentences the recogniser actually produced, off his phone.
 *
 * Every other corpus line in this repo is text somebody typed. These two are the first real transcripts: the text the
 * speech recogniser handed the parser, copied from the screen exactly as it appeared, including its own spelling and
 * its «30 الف» digits-plus-word. They are the only evidence that the reader survives the step before it, so they are
 * pinned with what the app must make of them and nothing is edited to make them easier.
 */
export interface MicLine {
  /** The transcript as the recogniser returned it, character for character. */
  readonly text: string;
  /** Where it came from and when, so nobody later mistakes it for a typed line. */
  readonly source: string;
  readonly want: 'INCOME' | 'EXPENSE' | 'DEBT' | 'PAYMENT' | 'ASK';
  readonly amount: string;
  readonly currency: string;
  readonly party?: string;
  readonly why?: string;
}

export const MIC_LINES: readonly MicLine[] = [
  {
    text: 'اديت العالي 30 الف جنيه',
    source: 'his phone, first real transcript, 2026-12-28',
    want: 'ASK',
    amount: '30000',
    currency: 'EGP',
    party: 'العالي',
    why: 'a hand-over to a named man: expense or a settlement, and the sentence does not say which',
  },
  {
    text: 'سافرت فرنسا وانفكت 20 الف جنيه',
    source: 'his phone, second real transcript, 2026-12-28',
    want: 'EXPENSE',
    amount: '20000',
    currency: 'EGP',
    why: '«انفكت» is what it cost him: money out, no question to ask',
  },
];
