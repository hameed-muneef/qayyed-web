/**
 * «بوت قيّد» — Sleek, clutter-free RTL financial chatbot backed 100% by the user's own local books.
 *
 * Designed like a modern AI chat interface:
 *  - Single compact chat header with Bot icon + live online status + reset button (no double header).
 *  - Zero marketing paragraphs or giant instructional cards — opens straight into conversation.
 *  - Remembers conversation context across turns (party, category, period follow-ups).
 *  - Generates real-data starter chips and smart contextual follow-ups above the composer.
 *  - Embeds one-tap interactive actions right inside bot replies (export customer PDF, open cashbook, WhatsApp).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpLeft,
  Bot,
  Calendar,
  Check,
  ChevronRight,
  Copy,
  FileOutput,
  MessageCircle,
  Mic,
  RotateCcw,
  Send,
  Square,
  HelpCircle,
} from 'lucide-react';
import { useRouter } from '../../app/router';
import { UnifiedExportSheet } from '../../components/report/UnifiedExportSheet';
import { VoiceStatus } from '../../components/VoiceStatus';
import { useVoiceCapture } from '../../components/useVoiceCapture';
import { todayIso } from '../../lib/dates';
import {
  ASK_EXAMPLES,
  ASK_UNKNOWN_HEADLINE,
  isHowToQuestion,
  answerAsk,
  buildAskSnapshot,
  partyInQuestion,
  type AskAnswer,
  type AskData,
} from '../../lib/ask';
import { computePlan } from '../../lib/plan';
import { askQuestion } from '../../lib/askModel';
import { whatsappPhoneLink } from '../../lib/share';
import { consumePendingAskQuestion } from '../../lib/voiceGuidance';
import { understandVoiceEntry } from '../../lib/voiceUnderstand';
import { deliverVoiceHandoff } from '../../lib/voiceHandoff';
import { movementOfferFor } from './movementOffer';
import type { ParsedVoiceEntry } from '../../lib/voiceEntry';
import { cashbookStore } from '../cashbook/store';
import { allocationsStore, entriesStore, partiesStore } from '../debts/store';
import { openDebts, partyBalances } from '../debts/selectors';
import { creditLimitsStore } from '../debts/whatsapp';
import { budgetSummaryForCurrency } from '../home/dashboardHelpers';
import { budgetProgress } from '../budgets/rules';
import { readSpending } from '../budgets/spending';
import { budgetsStore } from '../budgets/store';
import { closingsStore } from '../cashbook/closing';
import { businessStore } from '../settings/store';
import {
  EMPTY_BOT_CONTEXT,
  buildFollowupSuggestions,
  buildReplyActions,
  buildStarterPrompts,
  clearBotSession,
  detectBotTopic,
  loadBotSession,
  nextBotContext,
  saveBotSession,
  type BotChatMessage,
  type BotContext,
  type BotReplyAction,
  type StoredAssistantMessage,
  type StoredUserMessage,
} from './botIntelligence';
import { resolveAskTurn } from './askTurn';
import { learnPhraseMapping } from './phraseMemory';
import './ask.css';

function nowTimeLabel(): string {
  try {
    return new Intl.DateTimeFormat('ar-SA', { hour: '2-digit', minute: '2-digit' }).format(new Date());
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function nextMessageId(): string {
  return `m-${String(Date.now())}-${String(Math.floor(Math.random() * 10_000))}`;
}

/** Reads the single source of truth stores on this device. */
function readData(): AskData {
  const business = businessStore.get();
  const currency = business.defaultCurrency !== '' ? business.defaultCurrency : 'YER';
  const entries = entriesStore.get();
  const parties = partiesStore.get();
  const today = todayIso();
  const nameById = new Map(parties.map((party) => [party.id, party.name]));
  return {
    today,
    cashRows: cashbookStore.get().map((row) => ({
      kind: row.kind,
      category: row.category,
      currency: row.currency,
      amountMinor: row.amountMinor,
      dateIso: row.dateIso,
      note: row.note,
      party: row.party,
      cancelled: row.cancelled,
    })),
    entries,
    parties,
    displayCurrency: currency,
    // The same open debts the debts screen draws, so aging and overdue here are that screen's figures.
    // The budget as the home screen computes it, so the ask cannot print a different planned or spent figure.
    budget: (() => {
      const summary = budgetSummaryForCurrency(
        budgetsStore.get(),
        cashbookStore.get() as unknown as Parameters<typeof budgetSummaryForCurrency>[1],
        currency,
        today,
      );
      if (!summary.hasBudget || summary.budget === null) return null;
      const active = summary.budget;
      // One calculation, two readers: the budget screen draws this same progress object.
      const progress = budgetProgress(active, readSpending().rowsFor(active.period), today);
      return {
        name: active.name,
        currency: active.currency,
        // The period's two ends, so the answer can name its span in the same words every other answer uses
        // («هذا الشهر: من 1 يناير إلى 31 يناير») instead of printing two ISO dates at the merchant.
        periodLabel: 'من ' + active.period.start + ' إلى ' + active.period.end,
        periodStartIso: active.period.start,
        periodEndIso: active.period.end,
        plannedMinor: summary.plannedMinor,
        spentMinor: summary.spentMinor,
        remainingMinor: summary.remainingMinor,
        percent: summary.percent,
        status: summary.status,
        availableTodayMinor: progress.availableToday,
        ended: progress.state === 'ENDED',
        lines: progress.lines.map((line) => ({
          category: line.line.category,
          budgetedMinor: line.line.budgetedMinor,
          spentMinor: line.spent,
          remainingMinor: line.remaining,
          percent: line.percent,
          overLimit: line.overLimit,
        })),
      };
    })(),
    // The credit limits he set, with what each customer already owes against them.
    creditLimits: Object.entries(creditLimitsStore.get()).flatMap(([partyId, limit]) => {
      const partyName = nameById.get(partyId);
      if (partyName === undefined) return [];
      const used = partyBalances(entries, partyId).find(
        (row) => row.currency === limit.currency && row.side === 'RECEIVABLE',
      );
      return [
        {
          partyName,
          currency: limit.currency,
          limitMinor: limit.limitMinor,
          usedMinor: used === undefined ? (0 as never) : used.balance,
        },
      ];
    }),
    // The last closing for this currency, with its latest revision, so the difference is the one the closing screen shows.
    closing: (() => {
      const forCurrency = closingsStore.get().filter((row) => row.currency === currency);
      if (forCurrency.length === 0) return null;
      const latest = forCurrency.reduce((best, row) => (row.dateIso > best.dateIso ? row : best));
      const revision = latest.revisions[latest.revisions.length - 1];
      if (revision === undefined) return null;
      return {
        dateIso: latest.dateIso,
        currency: latest.currency,
        expectedMinor: revision.expectedMinor,
        countedMinor: revision.countedMinor,
        differenceMinor: revision.differenceMinor,
        revision: revision.revision,
      };
    })(),
    openDebts: openDebts(entries, allocationsStore.get(), today).map((debt) => ({
      partyName: nameById.get(debt.entry.partyId) ?? 'بدون اسم',
      side: debt.entry.side,
      currency: debt.entry.currency,
      remainingMinor: debt.remaining,
      entryDate: debt.entry.entryDate,
      dueDate: debt.entry.dueDate,
    })),
  };
}

function formatAnswerForCopy(answer: AskAnswer): string {
  const parts: string[] = [answer.headline];
  if (answer.period !== '') parts.push(`الفترة: ${answer.period}`);
  for (const line of answer.lines) parts.push(`• ${line}`);
  return parts.join('\n');
}

export default function AskScreen(): React.ReactElement {
  const { navigate } = useRouter();
  const bookKey = useMemo(() => {
    const biz = businessStore.get();
    return `${biz.name || 'default'}-${biz.defaultCurrency || 'YER'}`;
  }, []);

  const initialSession = useMemo(() => loadBotSession(bookKey), [bookKey]);
  const [text, setText] = useState('');
  const [messages, setMessages] = useState<readonly BotChatMessage[]>(initialSession.messages);
  const [context, setContext] = useState<BotContext>(initialSession.context);
  const [asking, setAsking] = useState(false);
  /**
   * A sentence the ask engine could not read as a question, but the voice parser reads as a movement. Offered, never
   * written: the button hands it to the review sheet that already knows how to save it.
   */
  const [movementOffer, setMovementOffer] = useState<{
    readonly parsed: ParsedVoiceEntry;
    readonly line: string;
  } | null>(null);
  const [movementHandoffFailed, setMovementHandoffFailed] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportState, setExportState] = useState<{
    readonly open: boolean;
    readonly partyId: string;
    readonly kind: 'statement' | 'comprehensive';
  }>({ open: false, partyId: '', kind: 'statement' });

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const contextRef = useRef<BotContext>(context);
  contextRef.current = context;
  const lastVoiceTranscriptRef = useRef<string | null>(null);
  const pendingUnknownRef = useRef<string | null>(null);
  const voice = useVoiceCapture(() => undefined);

  const liveData = useMemo(() => {
    void bookKey;
    return readData();
  }, [bookKey]);
  const starterPrompts = useMemo(() => buildStarterPrompts(liveData), [liveData]);

  const latestAssistant = useMemo<StoredAssistantMessage | null>(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m?.role === 'assistant') return m;
    }
    return null;
  }, [messages]);

  const activeChips = useMemo(() => {
    if (messages.length === 0) return starterPrompts;
    if (latestAssistant?.customFollowups !== undefined && latestAssistant.customFollowups.length > 0) {
      return latestAssistant.customFollowups;
    }
    return buildFollowupSuggestions(latestAssistant?.topic ?? null, context, liveData);
  }, [messages.length, starterPrompts, latestAssistant, context, liveData]);

  // Persist session chat history while navigating around the app
  useEffect(() => {
    saveBotSession(bookKey, messages, context);
  }, [bookKey, messages, context]);

  const ask = useCallback(
    async (question: string, options?: { readonly fromChip?: boolean }): Promise<void> => {
      const trimmed = question.trim();
      if (trimmed === '') return;

      // Level 2: If the user just tapped a suggested question right after an unrecognized phrase,
      // learn that personal dialect mapping locally on this device so it works automatically next time.
      let justLearnedNote: string | undefined;
      if (options?.fromChip === true && pendingUnknownRef.current !== null) {
        const saved = learnPhraseMapping(pendingUnknownRef.current, trimmed);
        if (saved) {
          justLearnedNote = 'تعلّمت عبارتك — بفهمها تلقائياً المرة الجاية';
        }
        pendingUnknownRef.current = null;
      } else if (options?.fromChip !== true) {
        pendingUnknownRef.current = null;
      }

      const userMsg: StoredUserMessage = {
        id: nextMessageId(),
        role: 'user',
        text: trimmed,
        time: nowTimeLabel(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setText('');
      setAsking(true);
      setMovementOffer(null);
      setMovementHandoffFailed(false);

      try {
        const data = readData();

        const pushReply = (
          reply: AskAnswer,
          resolvedQuestion: string,
          partyOverride: ReturnType<typeof partyInQuestion> = null,
          topicOverride?: StoredAssistantMessage['topic'],
          customFollowups?: readonly string[],
          periodOverride?: BotContext['period'],
          learnedNoteOverride?: string,
        ): void => {
          if (reply.kind === 'unknown') {
            pendingUnknownRef.current = trimmed;
          }
          const finalParty = partyOverride ?? partyInQuestion(resolvedQuestion, data.parties);
          const topic = topicOverride ?? detectBotTopic(resolvedQuestion, reply, finalParty);
          const actions = reply.understoodAs === 'حركة' ? [] : buildReplyActions(topic, finalParty, reply);
          const updatedCtx = nextBotContext(
            contextRef.current,
            topic,
            finalParty,
            resolvedQuestion,
            data,
            periodOverride,
          );
          contextRef.current = updatedCtx;
          setContext(updatedCtx);

          const assistantMsg: StoredAssistantMessage = {
            id: nextMessageId(),
            role: 'assistant',
            answer: reply,
            time: nowTimeLabel(),
            topic,
            partyId: finalParty?.id ?? null,
            partyName: finalParty?.name ?? null,
            actions,
            customFollowups,
            learnedNote: justLearnedNote ?? learnedNoteOverride,
          };
          setMessages((prev) => [...prev, assistantMsg]);
        };

        /**
         * A how-to is not a question about the book: «كيف أسجل دين جديد» asks for the way, and the way is in the help
         * section. Answered as the generic refusal so the bridge under it can take him there - before the movement
         * offer and before any layer reads a word of it as a figure.
         */
        if (isHowToQuestion(trimmed)) {
          pushReply(
            { kind: 'unknown', headline: ASK_UNKNOWN_HEADLINE, period: '', lines: [], understoodAs: null },
            trimmed,
          );
          return;
        }

        /**
         * A movement is not a question, and it is decided first.
         *
         * «دفعت ٥٠٠ لسالم» used to be answered with Salem's balance, which reads as if the payment had been recorded.
         * A sentence the parser reads as a movement with a figure is offered for review before any answer is built.
         */
        if (movementOffer !== null) {
          const cmd = trimmed.trim().toLowerCase();
          const isConfirm = /^(?:تأكيد|تاكيد|أكد|اكد|تمام|موافق|نعم|ايوه|أيوه|أيوة|احفظ|سجلها|سجله|مظبوط|صح|confirm|yes|ok|save)$/i.test(cmd);
          const isEdit = /^(?:تعديل|عدل|عدّل|غير|غيّر|edit|change)$/i.test(cmd);
          const isCancel = /^(?:إلغاء|الغاء|الغي|ألغي|تجاهل|لا|خلاص|cancel|no|dismiss)$/i.test(cmd);
          if (isConfirm || isEdit) {
            const delivered = deliverVoiceHandoff(movementOffer.parsed);
            if (delivered) {
              const target =
                movementOffer.parsed.kind === 'DEBT' || movementOffer.parsed.kind === 'PAYMENT'
                  ? { label: 'عرض في الديون', path: '/debts' }
                  : { label: 'عرض في الصندوق', path: '/cashbook' };
              setMovementOffer(null);
              pushReply(
                {
                  kind: 'answer',
                  headline: isEdit ? 'فتحت الحركة للتعديل' : 'فتحت الحركة للتأكيد والحفظ',
                  period: '',
                  lines: [`بعد الحفظ تقدر تراجعها من «${target.label.replace('عرض في ', '')}».`],
                  understoodAs: 'حركة',
                },
                trimmed,
              );
            } else {
              setMovementHandoffFailed(true);
            }
            return;
          }
          if (isCancel) {
            setMovementOffer(null);
            setMovementHandoffFailed(false);
            pushReply(
              {
                kind: 'answer',
                headline: 'تم إلغاء الحركة',
                period: '',
                lines: ['ما سجّلت شيئًا. اكتب حركة جديدة أو اسألني أي سؤال.'],
                understoodAs: 'حركة',
              },
              trimmed,
            );
            return;
          }
        }

        const knownParties = data.parties.map((party) => party.name);
        const parsedMovement = await understandVoiceEntry(trimmed, {
          knownParties,
          bookCurrency: data.displayCurrency,
        });
        const offer = movementOfferFor(parsedMovement, { bookCurrency: data.displayCurrency, knownParties });
        if (offer !== null && !parsedMovement.isQuestion) {
          setMovementOffer({ parsed: parsedMovement, line: offer.line });
          pushReply(
            {
              kind: 'answer',
              headline: 'فهمت حركة: ' + offer.line,
              period: '',
              lines: ['لم يُسجّل شيء بعد — اختر النوع أو اكتب «إلغاء».'],
              understoodAs: 'حركة',
            },
            trimmed,
          );
          return;
        }

        // The turn's order of layers lives in askTurn.resolveAskTurn, which is what the conversation corpus drives: one
        // code path, so a fixture that passes here is a conversation that works on the screen.
        const turn = resolveAskTurn({ question: trimmed, context: contextRef.current, data });
        if (turn.outcome !== 'needsModel') {
          pushReply(
            turn.reply,
            turn.resolvedQuestion,
            turn.matchedParty,
            turn.topic,
            turn.customFollowups,
            turn.context.period ?? undefined,
            turn.learnedNote,
          );
          return;
        }

        const resolved = turn.resolvedQuestion;
        const ctxParty = turn.matchedParty;
        const local = turn.reply;

        // 2. Optional closed-vocabulary planner when the local engine didn't match
        const snapshot = buildAskSnapshot(data);
        const knownCategories = [...new Set(data.cashRows.map((row) => row.category))];
        const outcome = await askQuestion(resolved, snapshot, data.parties, knownCategories, {
          recentContext: {
            topic: contextRef.current.topic,
            partyName: contextRef.current.partyName,
            category: contextRef.current.category,
            period: contextRef.current.period,
          },
        });
        if (outcome === null) {
          pushReply(local, resolved, ctxParty);
          return;
        }
        if (outcome.kind === 'plan') {
          const plan = outcome.plan;
          const said = plan.entity === 'PARTY' ? partyInQuestion(resolved, data.parties) : null;
          const computed = computePlan(said === null ? plan : { ...plan, name: said.name }, data);
          pushReply(
            {
              kind: 'answer',
              headline: computed.headline,
              period: computed.period,
              lines: [...computed.lines, ...computed.compare],
              understoodAs: computed.understoodAs,
            },
            resolved,
            said,
          );
          return;
        }
        pushReply(
          outcome.kind === 'query'
            ? answerAsk(outcome.query, data)
            : {
                kind: 'answer',
                headline: outcome.headline,
                period: outcome.period,
                lines: [],
                understoodAs: 'سؤالك',
              },
          resolved,
        );
      } finally {
        setAsking(false);
      }
    },
    [],
  );

  // Hands-free voice flow: send spoken question immediately once captured.
  useEffect(() => {
    if (voice.phase !== 'done') {
      if (voice.phase === 'idle') lastVoiceTranscriptRef.current = null;
      return;
    }
    const spoken = voice.transcript?.trim() ?? '';
    if (spoken === '' || spoken === lastVoiceTranscriptRef.current) return;
    lastVoiceTranscriptRef.current = spoken;
    void ask(spoken);
    voice.dismiss();
  }, [voice, ask]);

  // Pick up spoken questions handed off from the global bottom-bar microphone.
  useEffect(() => {
    const handedOff = consumePendingAskQuestion();
    if (handedOff !== null) {
      void ask(handedOff);
    }
  }, [ask]);

  useEffect(() => {
    if (messages.length === 0 && !asking) return;
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, asking]);

  const copyTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopy = async (id: string, answer: AskAnswer): Promise<void> => {
    try {
      await navigator.clipboard?.writeText(formatAnswerForCopy(answer));
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      setCopiedId(id);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedId((current) => (current === id ? null : current));
      }, 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleResetChat = (): void => {
    setMessages([]);
    setContext(EMPTY_BOT_CONTEXT);
    contextRef.current = EMPTY_BOT_CONTEXT;
    clearBotSession(bookKey);
    setText('');
    voice.dismiss();
  };

  const handleAction = (action: BotReplyAction): void => {
    if (action.kind === 'navigate' && action.path !== undefined) {
      navigate(action.path);
      return;
    }
    if (action.kind === 'export_party' && action.partyId !== undefined) {
      setExportState({ open: true, partyId: action.partyId, kind: 'statement' });
      return;
    }
    if (action.kind === 'export_report') {
      setExportState({ open: true, partyId: '', kind: 'statement' });
    }
  };

  return (
    <div className="qy-bot" data-testid="ask-screen">
      {/* 1. Single Compact Chat Top Bar */}
      <header className="qy-bot__bar">
        <div className="qy-bot__bar-start">
          <button
            type="button"
            className="qy-bot__back"
            aria-label="رجوع"
            data-testid="topbar-back"
            onClick={() => navigate('/')}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>

          <div className="qy-bot__persona">
            <span className="qy-bot__avatar" aria-hidden="true">
              <Bot size={20} />
              <span className="qy-bot__online-dot" />
            </span>
            <div className="qy-bot__persona-text">
              <h1 className="qy-bot__name">بوت قيّد</h1>
              <span className="qy-bot__status">متصل بدفترك</span>
            </div>
          </div>
        </div>

        {messages.length > 0 ? (
          <button
            type="button"
            className="qy-bot__reset"
            onClick={handleResetChat}
            aria-label="محادثة جديدة"
            data-testid="ask-clear-chat"
          >
            <RotateCcw size={15} aria-hidden="true" />
            <span>جديد</span>
          </button>
        ) : null}
      </header>

      {/* 2. Clean Conversation Stage */}
      <div className="qy-bot__stage">
        {messages.length === 0 ? (
          <div className="qy-bot__empty">
            <div className="qy-bot__empty-icon" aria-hidden="true">
              <Bot size={30} />
            </div>
            <p className="qy-bot__empty-greeting">أهلاً! اسألني عن رصيدك، مصاريفك، أو أي عميل</p>
          </div>
        ) : (
          <div className="qy-bot__thread" role="log" aria-live="polite">
            {messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="qy-bot__row qy-bot__row--user">
                    <div className="qy-bot__bubble qy-bot__bubble--user">
                      <p className="qy-bot__user-text">{msg.text}</p>
                      <span className="qy-bot__time qy-bot__time--user">{msg.time}</span>
                    </div>
                  </div>
                );
              }

              const isLatest = msg.id === latestAssistant?.id;
              const { answer } = msg;
              const isUnknown = answer.kind === 'unknown';
              const actions = msg.actions ?? [];

              return (
                <div key={msg.id} className="qy-bot__row qy-bot__row--assistant">
                  <span className="qy-bot__msg-avatar" aria-hidden="true">
                    <Bot size={15} />
                  </span>

                  <article
                    className={'qy-bot__bubble qy-bot__bubble--assistant' + (isUnknown ? ' is-unknown' : '')}
                    data-testid={isLatest ? 'ask-answer' : undefined}
                  >
                    <p className="qy-bot__headline" data-testid={isLatest ? 'ask-headline' : undefined}>
                      {answer.headline}
                    </p>

                    {answer.period !== '' ? (
                      <div className="qy-bot__meta-row">
                        <span className="qy-bot__period-chip">
                          <Calendar size={12} aria-hidden="true" />
                          <span data-testid={isLatest ? 'ask-period' : undefined}>{answer.period}</span>
                        </span>
                        <span className="qy-bot__time">{msg.time}</span>
                      </div>
                    ) : null}

                    {answer.lines.length > 0 ? (
                      <div className="qy-bot__lines">
                        {answer.lines.map((line) => (
                          <p key={line} className="qy-bot__line">
                            {line}
                          </p>
                        ))}
                      </div>
                    ) : null}

                    {msg.learnedNote !== undefined ? (
                      <p className="qy-bot__learned-note" data-testid="ask-learned-note">
                        {msg.learnedNote}
                      </p>
                    ) : null}

                    {isUnknown && answer.headline === ASK_UNKNOWN_HEADLINE ? (
                      <div className="qy-bot__help-bridge" data-testid="ask-help-bridge">
                        <p className="qy-bot__help-line">
                          مش فاهم السؤال. لو بتسأل عن طريقة الاستخدام، المساعدة فيها الشرح.
                        </p>
                        <button
                          type="button"
                          className="qy-bot__help-btn"
                          data-testid="ask-help-open"
                          onClick={() => navigate('/help')}
                        >
                          <HelpCircle size={14} aria-hidden="true" />
                          <span>افتح المساعدة</span>
                        </button>
                      </div>
                    ) : null}

                    {isUnknown ? (
                      <div
                        className="qy-bot__unknown-chips"
                        data-testid={isLatest ? 'ask-examples' : undefined}
                      >
                        {ASK_EXAMPLES.map((example) => (
                          <button
                            key={example}
                            type="button"
                            className="qy-bot__inline-chip"
                            data-testid={isLatest ? 'ask-example' : undefined}
                            onClick={() => void ask(example, { fromChip: true })}
                          >
                            {example}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <>
                        {actions.length > 0 ? (
                          <div className="qy-bot__actions">
                            {actions.map((action) =>
                              action.kind === 'whatsapp' && action.whatsappText !== undefined ? (
                                <a
                                  key={action.id}
                                  href={whatsappPhoneLink(action.phone ?? null, action.whatsappText)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="qy-bot__action-btn qy-bot__action-btn--wa"
                                >
                                  <MessageCircle size={13} aria-hidden="true" />
                                  <span>{action.label}</span>
                                </a>
                              ) : (
                                <button
                                  key={action.id}
                                  type="button"
                                  className="qy-bot__action-btn"
                                  onClick={() => handleAction(action)}
                                >
                                  {action.kind === 'export_party' || action.kind === 'export_report' ? (
                                    <FileOutput size={13} aria-hidden="true" />
                                  ) : (
                                    <ArrowUpLeft size={13} aria-hidden="true" />
                                  )}
                                  <span>{action.label}</span>
                                </button>
                              ),
                            )}
                          </div>
                        ) : null}

                        <div className="qy-bot__foot">
                          <span
                            className="qy-bot__understood"
                            data-testid={isLatest ? 'ask-understood' : undefined}
                          >
                            {answer.understoodAs ?? ''}
                          </span>
                          <button
                            type="button"
                            className={'qy-bot__copy' + (copiedId === msg.id ? ' is-copied' : '')}
                            onClick={() => void handleCopy(msg.id, answer)}
                            aria-label="نسخ الإجابة"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check size={12} aria-hidden="true" />
                                <span>تم</span>
                              </>
                            ) : (
                              <>
                                <Copy size={12} aria-hidden="true" />
                                <span>نسخ</span>
                              </>
                            )}
                          </button>
                        </div>
                      </>
                    )}
                  </article>
                </div>
              );
            })}

            {asking ? (
              <div className="qy-bot__row qy-bot__row--assistant">
                <span className="qy-bot__msg-avatar" aria-hidden="true">
                  <Bot size={15} />
                </span>
                <div className="qy-bot__typing" role="status" aria-label="جارٍ الحساب">
                  <span className="qy-bot__dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                </div>
              </div>
            ) : null}

            {movementOffer !== null ? (() => {
          const isOpenKind = movementOffer.parsed.kind === null;
          const isIncomingAmbiguous =
            isOpenKind &&
            /(?:^|\s)(?:جاب|ودا|ودى|دفع|سدد|حول|أرسل|ارسل|بعث|بعت|طرش|رد|رجع|سلم|ناول)\s+(?:لي|لى)(?=\s|$)|(?:^|\s)(?:عطاني|أعطاني|اعطاني|أداني|اداني|وصلني|سلمني|ناولني)(?=\s|$)/.test(
              movementOffer.parsed.rawText,
            );
          const handoffWith = (
            nextKind: 'INCOME' | 'EXPENSE' | 'DEBT' | 'PAYMENT',
            nextSide: 'RECEIVABLE' | 'PAYABLE' | null,
            overridePartyName?: string,
          ) => {
            const delivered = deliverVoiceHandoff({
              ...movementOffer.parsed,
              kind: nextKind,
              debtSide: nextSide,
              ...(overridePartyName ? { partyName: overridePartyName } : {}),
              ambiguityReasons: movementOffer.parsed.ambiguityReasons.filter(
                (r) => r !== 'missing-kind',
              ),
              confidence: 'medium',
            });
            if (delivered) setMovementOffer(null);
            else setMovementHandoffFailed(true);
          };
          const matchingReceivables = (() => {
            if (!isOpenKind || !isIncomingAmbiguous) return [];
            const spokenName = movementOffer.parsed.partyName?.trim();
            if (!spokenName) return [];
            const normName = (v: string) =>
              v.trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
            const needle = normName(spokenName);
            const cur = movementOffer.parsed.currency;
            const entries = entriesStore.get();
            const allParties = partiesStore.get();
            const scoredParties = allParties
              .map((pt) => {
                const pn = normName(pt.name);
                const tokens = pn.split(/\s+/);
                const rank =
                  pn === needle
                    ? 1
                    : pn.startsWith(needle + ' ')
                      ? 2
                      : tokens.includes(needle)
                        ? 3
                        : 0;
                return { pt, rank };
              })
              .filter((x) => x.rank > 0)
              .sort((a, b) => a.rank - b.rank);
            const results: Array<{
              id: string;
              name: string;
              currency: string;
              rawBal: number;
              amountText: string;
            }> = [];
            for (const { pt } of scoredParties) {
              const rows = partyBalances(entries, pt.id).filter(
                (row) => row.side === 'RECEIVABLE' && (!cur || row.currency === cur),
              );
              for (const row of rows) {
                const rawBal =
                  'remaining' in row && typeof row.remaining === 'number'
                    ? row.remaining
                    : 'balance' in row && typeof row.balance === 'number'
                      ? row.balance
                      : 0;
                if (rawBal <= 0) continue;
                results.push({
                  id: `${pt.id}-${row.currency}`,
                  name: pt.name,
                  currency: row.currency,
                  rawBal,
                  amountText: (rawBal / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }),
                });
              }
            }
            return results.slice(0, 3);
          })();
          const budgetHint = (() => {
            const p = movementOffer.parsed;
            const cat = p.category;
            if (!cat) return null;
            if (p.kind !== 'EXPENSE' && !(isOpenKind && !isIncomingAmbiguous)) return null;
            try {
              const todayIso = new Date().toISOString().slice(0, 10);
              const cur = p.currency ?? '';
              if (!cur) return null;
              const summary = budgetSummaryForCurrency(
                budgetsStore.get(),
                cashbookStore.get() as unknown as Parameters<typeof budgetSummaryForCurrency>[1],
                cur,
                todayIso,
              );
              if (!summary.hasBudget || summary.budget === null) return null;
              const active = summary.budget;
              const progress = budgetProgress(active, readSpending().rowsFor(active.period), todayIso);
              const match = progress.lines.find(
                (l) => l.line.category.trim().toLowerCase() === cat.trim().toLowerCase(),
              );
              if (!match || match.remaining === null) return null;
              const pct = Math.round(match.percent);
              const remMajor = (match.remaining / 100).toLocaleString('en-US', {
                maximumFractionDigits: 2,
              });
              if (match.overLimit || match.remaining < 0) {
                const overMajor = (Math.abs(match.remaining) / 100).toLocaleString('en-US', {
                  maximumFractionDigits: 2,
                });
                return `تنبيه ميزانية «${cat}»: تجاوزت الحد بـ ${overMajor} ${cur} (${pct}%)`;
              }
              return `ميزانية «${cat}»: مستهلك ${pct}% · متبقي ${remMajor} ${cur}`;
            } catch {
              return null;
            }
          })();
          return (
            <div className="qy-bot__movement" role="status" data-testid="ask-movement-offer">
              {budgetHint !== null ? (
                <p className="qy-bot__movement-note" data-testid="ask-movement-budget-hint">
                  {budgetHint}
                </p>
              ) : null}
              <p className="qy-bot__movement-line">
                {isOpenKind
                  ? isIncomingAmbiguous
                    ? 'اختر نوع المبلغ الوارد:'
                    : 'اختر نوع المبلغ:'
                  : 'إجراء على الحركة المعلّقة'}
              </p>
              {movementHandoffFailed ? (
                <p className="qy-bot__movement-note">
                  تعذّر فتح شاشة الحركة. اضغط زر الميكروفون الأسفل وقل الجملة نفسها.
                </p>
              ) : null}
              <div className="qy-bot__movement-actions">
                {isOpenKind ? (
                  isIncomingAmbiguous ? (
                    <>
                      {matchingReceivables.map((rec) => (
                        <button
                          key={rec.id}
                          type="button"
                          className="qy-bot__movement-open"
                          data-testid="ask-movement-pick-payment"
                          onClick={() => handoffWith('PAYMENT', 'RECEIVABLE', rec.name)}
                        >
                          {`سداد: ${rec.name} (${rec.amountText} ${rec.currency})`}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="qy-bot__movement-open"
                        data-testid="ask-movement-pick-income"
                        onClick={() => handoffWith('INCOME', null)}
                      >
                        دخل
                      </button>
                      <button
                        type="button"
                        className="qy-bot__movement-open"
                        data-testid="ask-movement-pick-debt"
                        onClick={() => handoffWith('DEBT', 'PAYABLE')}
                      >
                        دين (عليك)
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="qy-bot__movement-open"
                        data-testid="ask-movement-pick-expense"
                        onClick={() => handoffWith('EXPENSE', null)}
                      >
                        مصروف
                      </button>
                      <button
                        type="button"
                        className="qy-bot__movement-open"
                        data-testid="ask-movement-pick-debt"
                        onClick={() => handoffWith('DEBT', 'RECEIVABLE')}
                      >
                        دين (لك عليه)
                      </button>
                    </>
                  )
                ) : (
                  <button
                    type="button"
                    className="qy-bot__movement-open"
                    data-testid="ask-movement-open"
                    onClick={() => {
                      const delivered = deliverVoiceHandoff(movementOffer.parsed);
                      if (delivered) setMovementOffer(null);
                      else setMovementHandoffFailed(true);
                    }}
                  >
                    تأكيد / تعديل
                  </button>
                )}
                <button
                  type="button"
                  className="qy-bot__movement-dismiss"
                  data-testid="ask-movement-dismiss"
                  onClick={() => setMovementOffer(null)}
                >
                  تجاهل
                </button>
              </div>
            </div>
          );
        })() : null}

            <div ref={threadEndRef} />
          </div>
        )}
      </div>

      {/* 3. Docked Suggestions + Voice + Sleek Chat Composer */}
      <div className="qy-bot__dock">
        {!asking && movementOffer === null && activeChips.length > 0 ? (
          <div className="qy-bot__chips" aria-label="اقتراحات سريعة">
            {activeChips.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="qy-bot__chip"
                data-testid="ask-prompt-chip"
                onClick={() => void ask(prompt, { fromChip: true })}
              >
                {prompt}
              </button>
            ))}
          </div>
        ) : null}

        

        <VoiceStatus voice={voice} hint="اسأل بالصوت مباشرة…" />

        <form
          className="qy-bot__composer"
          onSubmit={(event) => {
            event.preventDefault();
            void ask(text);
          }}
        >
          <input
            className="qy-bot__input"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="اكتب سؤالك هنا…"
            aria-label="سؤالك"
            data-testid="ask-input"
          />
          <button
            type="button"
            className={'qy-bot__mic' + (voice.active ? ' is-live' : '')}
            aria-label={voice.active ? 'إيقاف الإدخال الصوتي' : 'اسأل بالصوت'}
            data-testid="ask-mic"
            onClick={() => void (voice.active ? voice.stop() : voice.start())}
          >
            {voice.active ? <Square size={16} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
          </button>
          <button
            type="submit"
            className="qy-bot__send"
            aria-label="إرسال"
            data-testid="ask-send"
            disabled={asking || text.trim() === ''}
          >
            <Send size={16} aria-hidden="true" />
          </button>
        </form>
      </div>

      <UnifiedExportSheet
        open={exportState.open}
        onClose={() => setExportState((prev) => ({ ...prev, open: false }))}
        initialKind={exportState.kind}
        initialPartyId={exportState.partyId}
      />
    </div>
  );
}
