import { useEffect, useRef, useState } from 'react';
import {
  activeVoiceEngineLabel,
  chooseVoiceEngine,
  hasGroqApiKey,
  isNativeVoicePlatform,
  isSystemSpeechSupported,
  loadGroqApiKey,
  nativeSpeechIsListening,
  startNativeSpeechRecognition,
  startSystemSpeechRecognition,
  stopNativeSpeechRecognition,
  transcribeWithGroq,
  VOICE_NO_ENGINE_MESSAGE,
  VOICE_LISTENING_CAP_MS,
  VOICE_OFFLINE_NEEDS_CONNECTION_MESSAGE,
  watchVoiceSilence,
  voiceConfigStore,
  type ParsedVoiceEntry,
  type SystemSpeechHandle,
} from '../lib/voiceEntry';
import { understandVoiceEntry } from '../lib/voiceUnderstand';
import { partiesStore } from '../features/debts/store';
import { businessStore } from '../features/settings/store';

/**
 * The book's country, which is what decides the dialect the recognizer listens in. Read once here and handed to both
 * the engine choice and the recognizer, so they cannot disagree.
 */
/** The book's currency, so a sentence spoken in another one is flagged instead of recorded silently. */
function activeBookCurrency(): string | null {
  try {
    const currency = businessStore.get().defaultCurrency;
    return typeof currency === 'string' && currency.trim() !== '' ? currency.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

function activeBookCountry(): string | null {
  try {
    const country = businessStore.get().country;
    return typeof country === 'string' && country.trim() !== '' ? country.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

function activePartyNames(): readonly string[] {
  try {
    return partiesStore
      .get()
      .filter((p) => p.archivedAt === null)
      .map((p) => p.name);
  } catch {
    return [];
  }
}

export type VoicePhase =
  | 'idle'
  | 'recording-groq'
  | 'transcribing-groq'
  | 'listening-system'
  /** The microphone was stopped and the recognizer is still reading what it heard: not idle, and not silent. */
  | 'finishing'
  | 'done'
  | 'fallback';

export interface VoiceCapture {
  readonly phase: VoicePhase;
  readonly engineLabel: string;
  readonly message: string | null;
  readonly transcript: string | null;
  /**
   * One line of what the recognizer actually did - the language it was asked for, the one it used, how long the
   * transcript was, and the error code if any - so a merchant can read it back without a log.
   */
  readonly diagnostic: string | null;
  readonly active: boolean;
  start(): Promise<void>;
  stop(): void;
  dismiss(): void;
}

/**
 * One voice capture, wherever the microphone is pressed: the entry sheet's button and the home screen's mic share
 * this, so the engine order, the fallbacks and the parse are the same in both places.
 */
export function useVoiceCapture(onParsed: (parsed: ParsedVoiceEntry) => void): VoiceCapture {
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [engineLabel, setEngineLabel] = useState<string>(() => activeVoiceEngineLabel().label);
  const [message, setMessage] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [diagnostic, setDiagnostic] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechHandleRef = useRef<SystemSpeechHandle | null>(null);
  const nativeListeningRef = useRef<boolean>(false);
  const autoStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismissedRef = useRef<boolean>(false);

  const cleanupMedia = (): void => {
    if (autoStopTimerRef.current !== null) {
      clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
    if (mediaStreamRef.current !== null) {
      for (const track of mediaStreamRef.current.getTracks()) track.stop();
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      dismissedRef.current = true;
      cleanupMedia();
      speechHandleRef.current?.stop();
    };
  }, []);

  const runNativeLayer = async (fallbackNotice?: string): Promise<void> => {
    setPhase('listening-system');
    setEngineLabel('النظام (الهاتف)');
    setMessage(fallbackNotice ?? 'تحدث الآن — مثلاً: صرفت 500 ريال بنزين…');
    nativeListeningRef.current = true;
    // The phone's recognizer can sit listening with no result for twenty seconds, and offline it may never answer. Once
    // it falls quiet the panel waits two seconds for the words, then says what is missing and leaves the listening
    // state — and a result that arrives after that is still used.
    const watch = watchVoiceSilence({
      isStillListening: () => nativeSpeechIsListening(),
      maxListeningMs: VOICE_LISTENING_CAP_MS,
      onQuiet: () => {
        if (dismissedRef.current) return;
        nativeListeningRef.current = false;
        // The phone is not going to answer, so the app stops waiting on it and closes the listening state itself: the
        // panel ends with the sentence rather than another minute of «جارٍ الاستماع».
        void stopNativeSpeechRecognition();
        setPhase('fallback');
        setEngineLabel('أوفلاين');
        setMessage(VOICE_OFFLINE_NEEDS_CONNECTION_MESSAGE);
      },
    });
    const result = await startNativeSpeechRecognition({ country: activeBookCountry() });
    watch.stop();
    nativeListeningRef.current = false;
    setDiagnostic(result.diagnostic);
    if (dismissedRef.current) return;
    if (result.ok && result.text !== undefined) {
      const parsed = await understandVoiceEntry(result.text, {
        knownParties: activePartyNames(),
        bookCurrency: activeBookCurrency() ?? undefined,
      });
      if (dismissedRef.current) return;
      setTranscript(result.text);
      setMessage(
        parsed.confidence === 'high'
          ? 'تم تعبئة الحقول تلقائياً — راجعها ثم احفظ.'
          : 'يوجد تفاصيل تحتاج تأكيدك قبل الحفظ.',
      );
      setPhase('done');
      onParsed(parsed);
      return;
    }
    setPhase('fallback');
    setEngineLabel('أوفلاين');
    setMessage(result.reason ?? VOICE_NO_ENGINE_MESSAGE);
  };

  const runGroqLayer = async (
    preferOffline: boolean,
    fallbackNotice?: string,
    allowSystemFallback = true,
  ): Promise<boolean> => {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (
      preferOffline ||
      !online ||
      typeof navigator === 'undefined' ||
      typeof navigator.mediaDevices?.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      return false;
    }
    const apiKey = await loadGroqApiKey();
    if (apiKey === null || dismissedRef.current) return false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (dismissedRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return true;
      }
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        cleanupMedia();
        if (dismissedRef.current) return;
        if (blob.size === 0) {
          if (allowSystemFallback && (isNativeVoicePlatform() || isSystemSpeechSupported())) {
            void (isNativeVoicePlatform()
              ? runNativeLayer()
              : runSystemLayer(preferOffline, undefined, false));
          } else {
            setPhase('fallback');
            setEngineLabel('Groq');
            setMessage('لم يُلتقط صوت. جرّب التحدث بوضوح أو استخدم الإدخال اليدوي.');
          }
          return;
        }
        setPhase('transcribing-groq');
        setEngineLabel('Groq');
        setMessage('جارٍ تحويل الصوت بدقة عالية…');

        void transcribeWithGroq(blob, apiKey).then(async (text) => {
          if (dismissedRef.current) return;
          if (text !== null) {
            const parsed = await understandVoiceEntry(text, {
              knownParties: activePartyNames(),
              bookCurrency: activeBookCurrency() ?? undefined,
            });
            if (dismissedRef.current) return;
            setTranscript(text);
            setMessage(
              parsed.confidence === 'high'
                ? 'تم تعبئة الحقول تلقائياً — راجعها ثم احفظ.'
                : 'يوجد تفاصيل تحتاج تأكيدك قبل الحفظ.',
            );
            setPhase('done');
            onParsed(parsed);
          } else if (allowSystemFallback && (isNativeVoicePlatform() || isSystemSpeechSupported())) {
            void (isNativeVoicePlatform()
              ? runNativeLayer('تم التحويل إلى التعرّف الصوتي للنظام… تحدث الآن')
              : runSystemLayer(preferOffline, 'تم التحويل إلى التعرّف الصوتي للنظام… تحدث الآن', false));
          } else {
            setPhase('fallback');
            setEngineLabel('Groq');
            setMessage('تعذّر تحويل الصوت عبر Groq حالياً. تأكد من المفتاح والاتصال أو أدخل الحركة يدوياً.');
          }
        });
      };

      setPhase('recording-groq');
      setEngineLabel('Groq');
      setMessage(fallbackNotice ?? 'تحدث الآن… واضغط إيقاف وإرسال عند الانتهاء');
      recorder.start();
      autoStopTimerRef.current = setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, 8_000);
      return true;
    } catch {
      cleanupMedia();
      return false;
    }
  };

  const runSystemLayer = async (
    preferOffline: boolean,
    fallbackNotice?: string,
    allowGroqFallback = true,
  ): Promise<void> => {
    setPhase('listening-system');
    setEngineLabel(
      preferOffline || (typeof navigator !== 'undefined' && !navigator.onLine) ? 'أوفلاين' : 'النظام أونلاين',
    );
    setMessage(fallbackNotice ?? 'تحدث الآن — مثلاً: صرفت 500 ريال بنزين…');

    const handle = startSystemSpeechRecognition(preferOffline, { country: activeBookCountry() });
    speechHandleRef.current = handle;
    const result = await handle.promise;
    speechHandleRef.current = null;
    if (dismissedRef.current) return;

    if (result.ok) {
      const parsed = await understandVoiceEntry(result.text, {
        knownParties: activePartyNames(),
        bookCurrency: activeBookCurrency() ?? undefined,
      });
      if (dismissedRef.current) return;
      setEngineLabel(result.engine === 'system-offline' ? 'أوفلاين' : 'النظام أونلاين');
      setTranscript(result.text);
      setMessage(
        parsed.confidence === 'high'
          ? 'تم تعبئة الحقول تلقائياً — راجعها ثم احفظ.'
          : 'يوجد تفاصيل تحتاج تأكيدك قبل الحفظ.',
      );
      setPhase('done');
      onParsed(parsed);
      return;
    }

    if (allowGroqFallback && hasGroqApiKey() && !preferOffline) {
      const startedGroq = await runGroqLayer(
        preferOffline,
        'تم التحويل إلى Groq Whisper… تحدث الآن ثم اضغط إيقاف',
        false,
      );
      if (startedGroq) return;
    }

    setPhase('fallback');
    setEngineLabel('أوفلاين');
    setMessage(result.reason);
  };

  const stopActive = (): void => {
    if (phase === 'recording-groq' && mediaRecorderRef.current !== null) {
      if (mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      return;
    }
    if (phase === 'listening-system') {
      if (nativeListeningRef.current) {
        nativeListeningRef.current = false;
        // Stopping the microphone is not the end of the capture: the recognizer still has to answer, and dropping to
        // idle here is what made a stopped recording look like nothing had happened at all.
        setPhase('finishing');
        setMessage('جارٍ قراءة ما سمعته…');
        void stopNativeSpeechRecognition();
        return;
      }
      speechHandleRef.current?.stop();
      return;
    }
    if (phase === 'finishing') return;
    setPhase('idle');
    setMessage(null);
  };

  const dismissVoice = (): void => {
    dismissedRef.current = true;
    if (mediaRecorderRef.current !== null && mediaRecorderRef.current.state === 'recording') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore already-stopped recorder
      }
    }
    cleanupMedia();
    if (nativeListeningRef.current) {
      void stopNativeSpeechRecognition();
      nativeListeningRef.current = false;
    }
    speechHandleRef.current?.stop();
    speechHandleRef.current = null;
    setPhase('idle');
    setMessage(null);
    setTranscript(null);
  };

  const startVoice = async (): Promise<void> => {
    if (phase === 'recording-groq' || phase === 'listening-system') {
      stopActive();
      return;
    }

    dismissedRef.current = false;
    setTranscript(null);
    setDiagnostic(null);
    setMessage(null);
    const cfg = voiceConfigStore.get();
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    const engine = chooseVoiceEngine({
      hasKey: hasGroqApiKey(),
      preferOffline: cfg.preferOffline,
      online,
      native: isNativeVoicePlatform(),
      browserSupported: isSystemSpeechSupported(),
      // The same country the recognizer is given, so the engine choice and the listening language come from one read.
      recognitionLanguage: activeBookCountry() ?? undefined,
    });
    if (engine === 'none') {
      setPhase('fallback');
      setEngineLabel('بلا محرك');
      setMessage(VOICE_NO_ENGINE_MESSAGE);
      return;
    }

    if (engine === 'groq') {
      const started = await runGroqLayer(cfg.preferOffline);
      if (started || dismissedRef.current) return;
    }

    if (dismissedRef.current) return;
    if (engine === 'native') {
      await runNativeLayer();
      return;
    }
    if (engine === 'browser') {
      await runSystemLayer(cfg.preferOffline, undefined, true);
      return;
    }
    setPhase('fallback');
    setEngineLabel('أوفلاين');
    setMessage(VOICE_NO_ENGINE_MESSAGE);
  };

  const active =
    phase === 'recording-groq' ||
    phase === 'listening-system' ||
    phase === 'transcribing-groq' ||
    phase === 'finishing';

  return {
    phase,
    engineLabel,
    message,
    transcript,
    diagnostic,
    active,
    start: startVoice,
    stop: stopActive,
    dismiss: dismissVoice,
  };
}
