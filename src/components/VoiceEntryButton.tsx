import { Mic, Square } from 'lucide-react';
import { VoiceStatus } from './VoiceStatus';
import { useVoiceCapture } from './useVoiceCapture';
import type { ParsedVoiceEntry } from '../lib/voiceEntry';
import './voiceEntry.css';

interface VoiceEntryButtonProps {
  /** Called with parsed draft fields so the user can review and confirm before saving. */
  readonly onParsed: (parsed: ParsedVoiceEntry) => void;
  /** Compact icon-only mode for tight headers. */
  readonly compact?: boolean;
}

export function VoiceEntryButton({ onParsed, compact = false }: VoiceEntryButtonProps) {
  const voice = useVoiceCapture(onParsed);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <button
        type="button"
        className={'qy-voice-trigger' + (voice.active ? ' qy-voice-trigger--active' : '')}
        onClick={() => void voice.start()}
        aria-label={voice.active ? 'إيقاف الإدخال الصوتي' : 'إدخال بالصوت'}
        data-testid="voice-entry-btn"
      >
        {voice.active ? <Square size={14} aria-hidden="true" /> : <Mic size={14} aria-hidden="true" />}
        {compact ? null : <span>{voice.active ? 'إيقاف' : 'بالصوت'}</span>}
      </button>

      <VoiceStatus voice={voice} />
    </div>
  );
}
