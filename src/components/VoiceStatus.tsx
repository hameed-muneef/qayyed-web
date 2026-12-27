import type { ReactElement } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Mic, Square, X } from 'lucide-react';
import type { VoiceCapture } from './useVoiceCapture';
import './voiceEntry.css';

/**
 * The studio bar under a microphone: live acoustic waveform while listening, clear stop/retry/dismiss controls,
 * active engine badge, and what was heard. Shared across Home, Cashbook entry sheet, and Ask assistant.
 */
export function VoiceStatus({
  voice,
  hint,
}: {
  readonly voice: VoiceCapture;
  readonly hint?: string;
}): ReactElement | null {
  if (voice.phase === 'idle') return null;

  const listening = voice.phase === 'recording-groq' || voice.phase === 'listening-system';
  const processing = voice.phase === 'transcribing-groq' || voice.phase === 'finishing';
  const isDone = voice.phase === 'done';

  const toneClass = listening
    ? ' qy-voice-bar--live'
    : processing
      ? ' qy-voice-bar--processing'
      : isDone
        ? ' qy-voice-bar--done'
        : ' qy-voice-bar--fallback';

  return (
    <div className={'qy-voice-bar' + toneClass} role="status" data-testid="voice-entry-status">
      <div className="qy-voice-bar__top">
        <span className="qy-voice-bar__status">
          {listening ? (
            <span className="qy-voice-wave" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
              <span />
            </span>
          ) : processing ? (
            <Loader2 size={16} className="qy-voice-spin" aria-hidden="true" />
          ) : isDone ? (
            <CheckCircle2 size={16} className="qy-voice-ico--ok" aria-hidden="true" />
          ) : (
            <AlertCircle size={16} className="qy-voice-ico--warn" aria-hidden="true" />
          )}
          <span>
            {listening
              ? 'جارٍ الاستماع…'
              : voice.phase === 'finishing'
                ? 'جارٍ قراءة ما سمعته…'
                : processing
                  ? 'جارٍ تحويل الصوت…'
                  : isDone
                    ? 'تم التعرّف الصوتي'
                    : 'الإدخال اليدوي متاح'}
          </span>
        </span>

        <div className="qy-voice-bar__meta">
          <span className="qy-voice-engine" data-testid="voice-engine-badge">
            {voice.engineLabel}
          </span>
          {!listening && !processing ? (
            <button
              type="button"
              className="qy-voice-close"
              aria-label="إغلاق شريط الصوت"
              onClick={() => voice.dismiss()}
            >
              <X size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {voice.transcript !== null ? (
        <p className="qy-voice-bar__transcript" data-testid="voice-transcript">
          «{voice.transcript}»
        </p>
      ) : null}

      {voice.message !== null ? <p className="qy-voice-bar__text">{voice.message}</p> : null}
      {voice.diagnostic !== null ? (
        <p className="qy-voice-bar__diagnostic" dir="auto" data-testid="voice-diagnostic">
          {voice.diagnostic}
        </p>
      ) : null}
      {listening && hint !== undefined ? <p className="qy-voice-bar__hint">{hint}</p> : null}

      {listening ? (
        <div className="qy-voice-bar__actions">
          <button type="button" className="qy-voice-btn qy-voice-btn--stop" onClick={() => voice.stop()}>
            <Square size={12} aria-hidden="true" />
            <span>إيقاف وإرسال</span>
          </button>
          <button type="button" className="qy-voice-btn qy-voice-btn--ghost" onClick={() => voice.dismiss()}>
            <span>إلغاء</span>
          </button>
        </div>
      ) : !processing ? (
        <div className="qy-voice-bar__actions">
          <button
            type="button"
            className="qy-voice-btn qy-voice-btn--retry"
            onClick={() => void voice.start()}
          >
            <Mic size={13} aria-hidden="true" />
            <span>تحدث مجدداً</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
