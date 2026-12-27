import type { ParsedVoiceEntry } from './voiceEntry';

/**
 * A movement the ask screen understood, handed to the one sheet that writes movements.
 *
 * The ask screen never writes. A sentence that is a movement is offered there, and when the merchant taps to open it the
 * parsed entry is delivered here; the global voice dock owns the review sheet and is the only listener.
 */
type Listener = (parsed: ParsedVoiceEntry) => void;

const listeners = new Set<Listener>();

/** Listen for an offered movement. Returns the unsubscribe, so a screen that unmounts takes its listener with it. */
export function subscribeVoiceHandoff(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Hand a parsed movement to the dock. True when something took it, false when no dock is listening. */
export function deliverVoiceHandoff(parsed: ParsedVoiceEntry): boolean {
  if (listeners.size === 0) return false;
  for (const listener of listeners) listener(parsed);
  return true;
}
