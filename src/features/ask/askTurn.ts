import type { Party } from '../../domain/types';
import { askLocally, type AskAnswer, type AskData, type AskPeriod } from '../../lib/ask';
import {
  answerBotLocally,
  detectBotTopic,
  nextBotContext,
  resolveQuestionWithContext,
  type BotContext,
  type BotTopic,
} from './botIntelligence';

/**
 * One turn of «بوت قيّد», as a function with no screen in it.
 *
 * The ask screen used to hold this order inside its `ask` callback, which meant the only way to check a follow-up was
 * to drive the whole screen: the pronoun bug that answered «أيش أكثر شيء صرفت عليه؟» with the previous customer's
 * balance passed every isolated question in the corpus and only showed up in a real conversation. The order lives here
 * now, the screen calls it, and the conversation corpus calls the same thing the merchant gets.
 *
 * The layers, in the order the screen has always used them:
 *  1. the on-device bot: greetings, thanks, help, learned phrases, context follow-ups, partial party names, the core
 *     book answers (botIntelligence.answerBotLocally);
 *  2. the question rewritten by the context it inherits, then the local lexicon (ask.ts askLocally);
 *  3. only when both are silent, the model - which is a request, and is reported here as `needsModel` rather than
 *     being made from a pure function.
 */
export type AskTurnOutcome = 'bot' | 'local' | 'needsModel';

export interface AskTurn {
  /** What the screen shows. On `needsModel` this is the lexicon's refusal, which is what a keyless device shows. */
  readonly reply: AskAnswer;
  readonly resolvedQuestion: string;
  readonly matchedParty: Party | null;
  readonly topic: BotTopic;
  readonly context: BotContext;
  readonly outcome: AskTurnOutcome;
  readonly customFollowups?: readonly string[];
  readonly learnedNote?: string;
}

export interface AskTurnInput {
  readonly question: string;
  readonly context: BotContext;
  readonly data: AskData;
}

export function resolveAskTurn(input: AskTurnInput): AskTurn {
  const trimmed = input.question.trim();
  const { context, data } = input;

  const fromBot = answerBotLocally(trimmed, context, data);
  if (fromBot !== null) {
    const topic = fromBot.topic;
    return {
      reply: fromBot.answer,
      resolvedQuestion: fromBot.resolvedQuestion,
      matchedParty: fromBot.matchedParty,
      topic,
      context: nextBotContext(
        context,
        topic,
        fromBot.matchedParty,
        fromBot.resolvedQuestion,
        data,
        fromBot.period,
      ),
      outcome: 'bot',
      customFollowups: fromBot.customFollowups,
      learnedNote: fromBot.learnedNote,
    };
  }

  const { resolved, matchedParty } = resolveQuestionWithContext(trimmed, context, data);
  const local = askLocally(resolved, data);
  const topic = detectBotTopic(resolved, local, matchedParty);
  const nextContext = nextBotContext(context, topic, matchedParty, resolved, data);

  return {
    reply: local,
    resolvedQuestion: resolved,
    matchedParty,
    topic,
    context: nextContext,
    outcome: local.kind === 'answer' ? 'local' : 'needsModel',
  };
}

/** The period a turn settled on, for a corpus that wants to assert the span as well as the figure. */
export function turnPeriod(turn: AskTurn): AskPeriod | null {
  return turn.context.period ?? null;
}
