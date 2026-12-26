/**
 * «اسأل» — six questions answered from his own books.
 *
 * Every figure on this screen is summed from the cashbook and the ledger on this device; nothing is sent anywhere to
 * be computed. A question the dictionary does not recognise is refused plainly with three examples he can tap, and
 * the only thing a saved key may do is say which of the six a free phrasing meant.
 */

import { useEffect, useState } from 'react';
import { ArrowRight, Mic, Send, Square } from 'lucide-react';
import { useRouter } from '../../app/router';
import { useVoiceCapture } from '../../components/useVoiceCapture';
import { todayIso } from '../../lib/dates';
import { ASK_EXAMPLES, answerAsk, askLocally, type AskAnswer, type AskData } from '../../lib/ask';
import { chooseAskQuery } from '../../lib/askModel';
import { cashbookStore } from '../cashbook/store';
import { entriesStore, partiesStore } from '../debts/store';
import { businessStore } from '../settings/store';
import './ask.css';

function useStored<T>(store: { get(): T; subscribe(listener: (value: T) => void): () => void }): T {
  const [value, setValue] = useState<T>(() => store.get());
  useEffect(() => store.subscribe(setValue), [store]);
  return value;
}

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
  const { navigate } = useRouter();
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
      // Only an unrecognised question may cost a request, and even then it may only pick one of the six.
      const chosen = await chooseAskQuery(trimmed, data.parties);
      setAnswer(chosen === null ? local : answerAsk(chosen, data));
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="qy-ask" data-testid="ask-screen">
      <div className="qy-ask__bar">
        <button
          type="button"
          className="qy-ask__back"
          aria-label="رجوع"
          data-testid="ask-back"
          onClick={() => navigate('/')}
        >
          <ArrowRight size={20} aria-hidden="true" />
        </button>
        <h1 className="qy-ask__title">اسأل</h1>
      </div>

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
