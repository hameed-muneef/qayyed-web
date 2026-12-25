import { useEffect, useRef, useState } from 'react';
import {
  activeVoiceEngineLabel,
  chooseVoiceEngine,
  hasGroqApiKey,
  isNativeVoicePlatform,
  isSystemSpeechSupported,
  loadGroqApiKey,
  startNativeSpeechRecognition,
  startSystemSpeechRecognition,
  stopNativeSpeechRecognition,
  transcribeWithGroq,
  VOICE_NO_ENGINE_MESSAGE,
  voiceConfigStore,
  type ParsedVoiceEntry,
  type SystemSpeechHandle,
} from '../lib/voiceEntry';
import { understandVoiceEntry } from '../lib/voiceUnderstand';

export type VoicePhase =
  'idle' | 'recording-groq' | 'transcribing-groq' | 'listening-system' | 'done' | 'fallback';

export interface VoiceCapture {
  readonly phase: VoicePhase;
  readonly engineLabel: string;
  readonly message: string | null;
  readonly transcript: string | null;
  readonly active: boolean;
  start(): Promise<void>;
  stop(): void;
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

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechHandleRef = useRef<SystemSpeechHandle | null>(null);
  const nativeListeningRef = useRef<boolean>(false);
  const autoStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      cleanupMedia();
      speechHandleRef.current?.stop();
    };
  }, []);

  const runNativeLayer = async (fallbackNotice?: string): Promise<void> => {
    setPhase('listening-system');
    setEngineLabel('النظام (الهاتف)');
    setMessage(fallbackNotice ?? 'تحدث الآن (مثلاً: صرفت 500 ريال بنزين)…');
    nativeListeningRef.current = true;
    const result = await startNativeSpeechRecognition();
    nativeListeningRef.current = false;
    if (result.ok && result.text !== undefined) {
      const parsed = await understandVoiceEntry(result.text);
      setTranscript(result.text);
      setMessage('تم تعبئة الحقول تلقائياً — راجعها ثم احفظ.');
      setPhase('done');
      onParsed(parsed);
      return;
    }
    setPhase('fallback');
    setEngineLabel('أوفلاين');
    setMessage(result.reason ?? VOICE_NO_ENGINE_MESSAGE);
  };

  const runSystemLayer = async (preferOffline: boolean, fallbackNotice?: string): Promise<void> => {
    setPhase('listening-system');
    setEngineLabel(
      preferOffline || (typeof navigator !== 'undefined' && !navigator.onLine) ? 'أوفلاين' : 'النظام أونلاين',
    );
    setMessage(fallbackNotice ?? 'تحدث الآن (مثلاً: صرفت 500 ريال بنزين)…');

    const handle = startSystemSpeechRecognition(preferOffline);
    speechHandleRef.current = handle;
    const result = await handle.promise;
    speechHandleRef.current = null;

    if (result.ok) {
      const parsed = await understandVoiceEntry(result.text);
      setEngineLabel(result.engine === 'system-offline' ? 'أوفلاين' : 'النظام أونلاين');
      setTranscript(result.text);
      setMessage('تم تعبئة الحقول تلقائياً — راجعها ثم احفظ.');
      setPhase('done');
      onParsed(parsed);
      return;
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
        void stopNativeSpeechRecognition();
        nativeListeningRef.current = false;
        setPhase('idle');
        return;
      }
      speechHandleRef.current?.stop();
      return;
    }
    setPhase('idle');
    setMessage(null);
  };

  const startVoice = async (): Promise<void> => {
    if (phase === 'recording-groq' || phase === 'listening-system') {
      stopActive();
      return;
    }

    setTranscript(null);
    setMessage(null);
    const cfg = voiceConfigStore.get();
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    const engine = chooseVoiceEngine({
      hasKey: hasGroqApiKey(),
      preferOffline: cfg.preferOffline,
      online,
      native: isNativeVoicePlatform(),
      browserSupported: isSystemSpeechSupported(),
    });
    if (engine === 'none') {
      setPhase('fallback');
      setEngineLabel('بلا محرك');
      setMessage(VOICE_NO_ENGINE_MESSAGE);
      return;
    }
    const canTryGroq =
      engine === 'groq' &&
      !cfg.preferOffline &&
      online &&
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined';

    if (canTryGroq) {
      const apiKey = await loadGroqApiKey();
      if (apiKey !== null) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
            if (blob.size === 0) {
              void (isNativeVoicePlatform() ? runNativeLayer() : runSystemLayer(cfg.preferOffline));
              return;
            }
            setPhase('transcribing-groq');
            setEngineLabel('Groq');
            setMessage('جارٍ تحويل الصوت عبر Groq…');

            void transcribeWithGroq(blob, apiKey).then(async (text) => {
              if (text !== null) {
                const parsed = await understandVoiceEntry(text);
                setTranscript(text);
                setMessage('تم تعبئة الحقول تلقائياً — راجعها ثم احفظ.');
                setPhase('done');
                onParsed(parsed);
              } else {
                // Automatic silent fallback to the next engine if Groq failed or timed out (>3s)
                void (isNativeVoicePlatform()
                  ? runNativeLayer('تم التحويل إلى التعرّف الصوتي للنظام… تحدث الآن')
                  : runSystemLayer(cfg.preferOffline, 'تم التحويل إلى التعرّف الصوتي للنظام… تحدث الآن'));
              }
            });
          };

          setPhase('recording-groq');
          setEngineLabel('Groq');
          setMessage('جارٍ التسجيل… اضغط إيقاف عند الانتهاء');
          recorder.start();
          autoStopTimerRef.current = setTimeout(() => {
            if (recorder.state === 'recording') recorder.stop();
          }, 8_000);
          return;
        } catch {
          cleanupMedia();
          // Microphone or recorder error -> fall back cleanly to Layer 2
        }
      }
    }

    if (engine === 'native') {
      await runNativeLayer();
      return;
    }
    if (engine === 'browser') {
      await runSystemLayer(cfg.preferOffline);
      return;
    }
    setPhase('fallback');
    setEngineLabel('أوفلاين');
    setMessage(VOICE_NO_ENGINE_MESSAGE);
  };

  const active = phase === 'recording-groq' || phase === 'listening-system' || phase === 'transcribing-groq';

  return { phase, engineLabel, message, transcript, active, start: startVoice, stop: stopActive };
}
