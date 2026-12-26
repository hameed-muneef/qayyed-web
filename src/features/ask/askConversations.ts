import type { AskData } from '../../lib/ask';
import { askDataOf, SHOP } from '../../lib/scenarios/books';
import { resolveAskTurn, type AskTurn, type AskTurnOutcome } from './askTurn';
import { EMPTY_BOT_CONTEXT, type BotContext } from './botIntelligence';

/**
 * Conversations, not single questions.
 *
 * `askCorpus.ts` asks 55 questions one at a time, each from a fresh book and a fresh chat. That is the right way to
 * measure the vocabulary, and it is blind to the failure that actually reached a merchant tonight: «أيش أكثر شيء
 * صرفت عليه؟» asked after a customer's balance was answered with that customer's balance. Every isolated question
 * passed; the conversation was wrong. A turn here is judged on what it says *after* the turns before it.
 *
 * The expectations are deliberately structural rather than hand-computed figures: a turn must answer, it must not
 * repeat the previous turn's answer when the merchant changed the subject, it must move the period when he changed
 * the period, and it must name the party he named. That keeps the corpus honest when the fixture book changes, and it
 * still catches the one thing that matters - a confident answer to a question nobody asked.
 */
export interface ConversationTurn {
  readonly says: string;
  /** What the merchant means by it, so a failing row reads as a sentence and not as a regex. */
  readonly means: string;
  /** Words the reply must carry: the party he named, the period he named, the category he named. */
  readonly mustCarry?: readonly string[];
  /** Words the reply must not carry: the previous turn's subject, typically. */
  readonly mustNotCarry?: readonly string[];
  /** How the turn should be answered. Omitted means "answered from the book, however the engine gets there". */
  readonly outcome?: AskTurnOutcome;
  /** The person the turn asks about: on a book that holds nobody by that name the right answer is a refusal. */
  readonly party?: string;
}

export interface AskConversation {
  readonly name: string;
  readonly about: string;
  readonly turns: readonly ConversationTurn[];
}

export const ASK_CONVERSATIONS: readonly AskConversation[] = [
  {
    name: 'من رصيد عميل إلى أكبر بند',
    about: 'السؤال الذي وصل للم merchant: بدّل الموضوع، والرد رجع رصيد العميل',
    turns: [
      { says: 'كم باقي عند أبو أحمد؟', means: 'رصيد عميل', mustCarry: ['أبو أحمد'], party: 'أبو أحمد' },
      {
        says: 'أيش أكثر شيء صرفت عليه؟',
        means: 'أكبر بند مصروف، لا رصيد العميل',
        mustNotCarry: ['أبو أحمد'],
      },
      { says: 'وكم صرفت هذا الشهر؟', means: 'مصروف الشهر', mustNotCarry: ['أبو أحمد'] },
    ],
  },
  {
    name: 'شهر ثم أمس',
    about: 'الفترة تتغيّر داخل المحادثة، والرقم يجب أن يتغيّر معها',
    turns: [
      { says: 'كم صرفت هذا الشهر؟', means: 'مصروف ديسمبر' },
      { says: 'وأمس؟', means: 'مصروف أمس', mustCarry: ['أمس'] },
      { says: 'واليوم؟', means: 'مصروف اليوم', mustCarry: ['اليوم'] },
    ],
  },
  {
    name: 'من المصروف إلى الصندوق',
    about: 'موضوع جديد تماماً في منتصف المحادثة',
    turns: [
      { says: 'كم صرفت هذا الشهر؟', means: 'مصروف ديسمبر' },
      { says: 'وكم في الصندوق؟', means: 'رصيد الصندوق، لا مصروف الشهر' },
      { says: 'ومين عليه دين؟', means: 'كل من عليه دين' },
    ],
  },
  {
    name: 'عميل ثم مورد',
    about: 'الشخص يتغيّر، والجواب يجب أن يتبع الاسم المذكور',
    turns: [
      { says: 'كم باقي عند أبو أحمد؟', means: 'دين على عميل', mustCarry: ['أبو أحمد'], party: 'أبو أحمد' },
      { says: 'وكم له عندي؟', means: 'ما له هو نفسه عندي', party: 'أبو أحمد' },
    ],
  },
  {
    name: 'سؤال لا يعرفه',
    about: 'ما لا يُحسب يُقال له لا، ولا يُخمّن',
    turns: [
      { says: 'كم صرفت هذا الشهر؟', means: 'مصروف ديسمبر' },
      { says: 'توقع لي صرف الشهر الجاي', means: 'تنبؤ، وهذا خارج المفردات', outcome: 'needsModel' },
    ],
  },
  {
    name: 'تحية ثم سؤال',
    about: 'التحية لا تُفسد السياق ولا تُحسب سؤالاً عن الدفتر',
    turns: [
      { says: 'السلام عليكم', means: 'تحية', outcome: 'bot' },
      { says: 'كم في الصندوق؟', means: 'رصيد الصندوق' },
    ],
  },
];

export interface ConversationRow {
  readonly conversation: string;
  readonly says: string;
  readonly means: string;
  readonly outcome: AskTurnOutcome;
  readonly kind: 'answer' | 'unknown';
  readonly said: string;
  /** The rule this turn broke, empty when it broke none. */
  readonly broken: readonly string[];
}

export interface ConversationScore {
  readonly conversations: number;
  readonly turns: number;
  readonly answered: number;
  readonly needsModel: number;
  readonly broken: number;
  readonly rows: readonly ConversationRow[];
}

/** Runs one conversation through the same turn function the ask screen calls, carrying the context forward. */
export function runConversation(
  conversation: AskConversation,
  data: AskData,
): readonly { turn: AskTurn; said: string; broken: readonly string[] }[] {
  let context: BotContext = EMPTY_BOT_CONTEXT;
  const out: { turn: AskTurn; said: string; broken: readonly string[] }[] = [];
  let previousAnswer: string | null = null;
  for (const turn of conversation.turns) {
    const result = resolveAskTurn({ question: turn.says, context, data });
    context = result.context;
    const said =
      result.reply.headline + (result.reply.lines.length > 0 ? ' · ' + result.reply.lines.join(' · ') : '');
    const broken: string[] = [];
    const bookHoldsParty =
      turn.party === undefined ||
      data.parties.some((party) => party.name.includes(turn.party!) || turn.party!.includes(party.name));
    const expected: AskTurnOutcome | 'answer' | 'refusal' =
      turn.outcome ?? (bookHoldsParty ? 'answer' : 'refusal');
    if (expected === 'refusal') {
      if (result.reply.kind !== 'unknown') broken.push('answered about a person the book does not hold');
    } else if (expected === 'needsModel') {
      if (result.outcome !== 'needsModel') broken.push('answered what the vocabulary cannot express');
    } else if (expected === 'bot') {
      if (result.outcome !== 'bot') broken.push('not answered by the on-device bot');
    } else if (result.reply.kind !== 'answer') {
      broken.push('refused a question it should answer');
    }
    for (const word of expected === 'refusal' ? [] : (turn.mustCarry ?? [])) {
      if (!said.includes(word)) broken.push('missing «' + word + '»');
    }
    for (const word of turn.mustNotCarry ?? []) {
      if (said.includes(word)) broken.push('carried «' + word + '» from another question');
    }
    if (previousAnswer !== null && said === previousAnswer) broken.push('repeated the previous answer');
    if (result.reply.kind === 'answer' && result.reply.understoodAs === null) {
      broken.push('answered without saying what it understood');
    }
    if (result.reply.kind === 'answer' && result.reply.period.trim() === '') {
      broken.push('answered without a span');
    }
    if (result.reply.kind === 'answer') previousAnswer = said;
    out.push({ turn: result, said, broken });
  }
  return out;
}

export function scoreConversations(data: AskData = askDataOf(SHOP)): ConversationScore {
  const rows: ConversationRow[] = [];
  for (const conversation of ASK_CONVERSATIONS) {
    const results = runConversation(conversation, data);
    results.forEach((result, index) => {
      const turn = conversation.turns[index]!;
      rows.push({
        conversation: conversation.name,
        says: turn.says,
        means: turn.means,
        outcome: result.turn.outcome,
        kind: result.turn.reply.kind,
        said: result.said,
        broken: result.broken,
      });
    });
  }
  return {
    conversations: ASK_CONVERSATIONS.length,
    turns: rows.length,
    answered: rows.filter((row) => row.kind === 'answer').length,
    needsModel: rows.filter((row) => row.outcome === 'needsModel').length,
    broken: rows.reduce((sum, row) => sum + row.broken.length, 0),
    rows,
  };
}

/** The score as a readable table, one line per turn. */
export function conversationsTable(score: ConversationScore): string {
  const head = '| المحادثة | السؤال | المعنى | الطريق | الرد | ما انكسر |';
  const rule = '| --- | --- | --- | --- | --- | --- |';
  const lines = score.rows.map(
    (row) =>
      '| ' +
      [row.conversation, row.says, row.means, row.outcome, row.said.slice(0, 80), row.broken.join('، ')].join(
        ' | ',
      ) +
      ' |',
  );
  return [head, rule, ...lines].join('\n');
}
