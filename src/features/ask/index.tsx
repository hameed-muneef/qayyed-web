/**
 * «اسأل» — six questions answered from his own books.
 *
 * Every figure on this screen is summed from the cashbook and the ledger on this device; nothing is sent anywhere to
 * be computed. A question the dictionary does not recognise is refused plainly with three examples he can tap, and
 * the only thing a saved key may do is say which of the six a free phrasing meant.
 */

import { useEffect, useState } from 'react';
import { Mic, Send, Square } from 'lucide-react';
import { useVoiceCapture } from '../../components/useVoiceCapture';
import { todayIso } from '../../lib/dates';
import {
  ASK_EXAMPLES,
  answerAsk,
  askLocally,
  buildAskSnapshot,
  partyInQuestion,
  type AskAnswer,
  type AskData,
} from '../../lib/ask';
import { computePlan } from '../../lib/plan';
import { askQuestion } from '../../lib/askModel';
import { cashbookStore } from '../cashbook/store';
import { entriesStore, partiesStore } from '../debts/store';
import { businessStore } from '../settings/store';
import './ask.css';

/** The books, as the pure answerer wants them. */
function readData(): AskData {
  const business = businessStore.get();
  const currency = business.defaultCurrency !== '' ? business.defaultCurrency : 'YER';
  return {
    today: todayIso(),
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
    entries: entriesStore.get(),
    parties: partiesStore.get(),
    displayCurrency: currency,
  };
}

export default function AskScreen(): React.ReactElement {
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [asking, setAsking] = useState(false);
  const voice = useVoiceCapture(() => undefined);

  // What the microphone heard is the question; nothing else about the entry path is used here.
  useEffect(() => {
    if (voice.transcript !== null && voice.transcript.trim() !== '') setText(voice.transcript.trim());
  }, [voice.transcript]);

  const ask = async (question: string): Promise<void> => {
    const trimmed = question.trim();
    if (trimmed === '') return;
    setText(trimmed);
    setAsking(true);
    try {
      const data = readData();
      const local = askLocally(trimmed, data);
      if (local.kind === 'answer') {
        setAnswer(local);
        return;
      }
      // Only an unrecognised question may cost a request, and it is one request: the model fills a plan from the closed
      // vocabulary, and the figure is computed here - never sent, never taken from the reply. A reply that is not a
      // plan is checked as a grounded answer instead, and a reply that is neither is refused plainly.
      const snapshot = buildAskSnapshot(data);
      const knownCategories = [...new Set(data.cashRows.map((row) => row.category))];
      const outcome = await askQuestion(trimmed, snapshot, data.parties, knownCategories);
      if (outcome === null) {
        setAnswer(local);
        return;
      }
      if (outcome.kind === 'plan') {
        // The model named a plan; the figure is computed here, from this device's book, by the same functions the named
        // questions call. A party it named is matched against the book the way the dictionary matches one, so a name
        // the book spells differently still finds its account - and a name it does not hold is refused in words.
        const plan = outcome.plan;
        const said = plan.entity === 'PARTY' ? partyInQuestion(trimmed, data.parties) : null;
        const computed = computePlan(said === null ? plan : { ...plan, name: said.name }, data);
        setAnswer({
          kind: 'answer',
          headline: computed.headline,
          period: computed.period,
          lines: [...computed.lines, ...computed.compare],
          understoodAs: computed.understoodAs,
        });
        return;
      }
      setAnswer(
        outcome.kind === 'query'
          ? answerAsk(outcome.query, data)
          : {
              kind: 'answer',
              headline: outcome.headline,
              period: outcome.period,
              lines: [],
              understoodAs: 'سؤالك',
            },
      );
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="qy-ask" data-testid="ask-screen">
      <p className="qy-ask__hint">
        الأرقام تُحسب هنا من دفترك. وإذا سألت بالصوت، يتولّى خدمة التعرّف الصوتي في هاتفك تحويل الكلام.
      </p>

      <form
        className="qy-ask__form"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(text);
        }}
      >
        <input
          className="qy-input qy-ask__input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="مثلاً: كم باقي عند أحمد؟"
          aria-label="سؤالك"
          data-testid="ask-input"
        />
        <button
          type="button"
          className={'qy-ask__mic' + (voice.active ? ' is-live' : '')}
          aria-label={voice.active ? 'إيقاف الإدخال الصوتي' : 'اسأل بالصوت'}
          data-testid="ask-mic"
          onClick={() => void (voice.active ? voice.stop() : voice.start())}
        >
          {voice.active ? <Square size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
        </button>
        <button
          type="submit"
          className="qy-ask__send"
          aria-label="اسأل"
          data-testid="ask-send"
          disabled={asking}
        >
          <Send size={18} aria-hidden="true" />
        </button>
      </form>

      {answer === null ? (
        <div className="qy-ask__examples" data-testid="ask-examples">
          <span className="qy-ask__examples-title">جرّب واحداً من هذه:</span>
          {ASK_EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              className="qy-ask__chip"
              data-testid="ask-example"
              onClick={() => void ask(example)}
            >
              {example}
            </button>
          ))}
        </div>
      ) : (
        <div
          className={'qy-ask__answer' + (answer.kind === 'unknown' ? ' qy-ask__answer--unknown' : '')}
          data-testid="ask-answer"
        >
          <p className="qy-ask__headline" data-testid="ask-headline">
            {answer.headline}
          </p>
          {answer.period !== '' ? (
            <p className="qy-ask__period" data-testid="ask-period">
              {answer.period}
            </p>
          ) : null}
          {answer.lines.map((line) => (
            <p key={line} className="qy-ask__line">
              {line}
            </p>
          ))}
          {answer.kind === 'unknown' ? (
            <div className="qy-ask__examples" data-testid="ask-examples">
              {ASK_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  className="qy-ask__chip"
                  data-testid="ask-example"
                  onClick={() => void ask(example)}
                >
                  {example}
                </button>
              ))}
            </div>
          ) : (
            <p className="qy-ask__understood" data-testid="ask-understood">
              فهمتها: {answer.understoodAs ?? ''}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
