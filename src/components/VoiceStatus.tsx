import type { ReactElement } from 'react';
import type { VoiceCapture } from './useVoiceCapture';
import './voiceEntry.css';

/**
 * The bar under a microphone: which engine is listening, what was heard, and what to do next. Shared by the entry
 * sheet's button and the home screen's mic so both say the same thing the same way.
 */
export function VoiceStatus({ voice }: { readonly voice: VoiceCapture }): ReactElement | null {
  if (voice.phase === 'idle') return null;
  const listening = voice.phase === 'recording-groq' || voice.phase === 'listening-system';
  return (
    <div className="qy-voice-bar" role="status" data-testid="voice-entry-status">
      <div className="qy-voice-bar__top">
        <span className="qy-voice-bar__status">
          <span
            className={
              'qy-voice-dot ' +
              (listening
                ? 'qy-voice-dot--live'
                : voice.phase === 'done'
                  ? 'qy-voice-dot--ok'
                  : 'qy-voice-dot--warn')
            }
            aria-hidden="true"
          />
          <span>
            {listening
              ? 'جارٍ الاستماع…'
              : voice.phase === 'transcribing-groq'
                ? 'جارٍ المعالجة…'
                : voice.phase === 'done'
                  ? 'تم التعرّف الصوتي'
                  : 'الإدخال اليدوي متاح'}
          </span>
        </span>
        <span className="qy-voice-engine" data-testid="voice-engine-badge">
          {voice.engineLabel}
        </span>
      </div>
      {voice.transcript !== null ? <p className="qy-voice-bar__text">«{voice.transcript}»</p> : null}
      {voice.message !== null ? <p className="qy-voice-bar__text">{voice.message}</p> : null}
    </div>
  );
}
