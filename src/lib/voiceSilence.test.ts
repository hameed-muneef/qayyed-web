import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  VOICE_OFFLINE_NEEDS_CONNECTION_MESSAGE,
  VOICE_LISTENING_CAP_MS,
  VOICE_SILENCE_NOTICE_MS,
  watchVoiceSilence,
} from './voiceEntry';

/**
 * The panel may not keep saying «جارٍ الاستماع» for a microphone that has already stopped listening. Once the
 * recognizer falls quiet the panel waits two seconds for the words, says the transcription needs a connection, and
 * closes the listening state. A result that arrives later is still used - the watch only times the sentence.
 */

describe('the silence after the merchant stops talking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('says the transcription needs a connection two seconds after the microphone falls quiet', async () => {
    let listening = true;
    const quiet = vi.fn();
    const watch = watchVoiceSilence({ isStillListening: () => listening, onQuiet: quiet, pollMs: 400 });

    await vi.advanceTimersByTimeAsync(1_000);
    expect(quiet).not.toHaveBeenCalled();

    listening = false;
    await vi.advanceTimersByTimeAsync(VOICE_SILENCE_NOTICE_MS - 500);
    expect(quiet).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_000);
    expect(quiet).toHaveBeenCalledTimes(1);
    watch.stop();
  });

  it('stays quiet itself while the recognizer is listening and still within its time', async () => {
    const quiet = vi.fn();
    const watch = watchVoiceSilence({ isStillListening: () => true, onQuiet: quiet, pollMs: 400 });
    await vi.advanceTimersByTimeAsync(VOICE_LISTENING_CAP_MS - 2_000);
    expect(quiet).not.toHaveBeenCalled();
    watch.stop();
  });

  it('closes the panel even when the recognizer cannot say whether it is listening', async () => {
    // A plugin that throws, or reports false forever, must not be able to hold the sheet open: the clock owns it.
    const quiet = vi.fn();
    const watch = watchVoiceSilence({ isStillListening: () => false, onQuiet: quiet, pollMs: 400 });
    await vi.advanceTimersByTimeAsync(VOICE_LISTENING_CAP_MS - 2_000);
    expect(quiet).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(quiet).toHaveBeenCalledTimes(1);
    watch.stop();
  });

  it('closes the panel on the clock even when the recognizer throws every time', async () => {
    const quiet = vi.fn();
    const watch = watchVoiceSilence({
      isStillListening: () => {
        throw new Error('plugin not available');
      },
      onQuiet: quiet,
      pollMs: 400,
    });
    await vi.advanceTimersByTimeAsync(VOICE_LISTENING_CAP_MS + 2_000);
    expect(quiet).toHaveBeenCalledTimes(1);
    watch.stop();
  });

  it('does not speak once a result has arrived and the watch is stopped', async () => {
    let listening = true;
    const quiet = vi.fn();
    const watch = watchVoiceSilence({ isStillListening: () => listening, onQuiet: quiet, pollMs: 400 });
    await vi.advanceTimersByTimeAsync(1_000);
    listening = false;
    watch.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(quiet).not.toHaveBeenCalled();
  });

  it('reads a recognizer that cannot answer as a microphone that is not listening', async () => {
    let calls = 0;
    const quiet = vi.fn();
    const watch = watchVoiceSilence({
      isStillListening: () => {
        calls += 1;
        if (calls === 1) return true;
        throw new Error('plugin not available');
      },
      onQuiet: quiet,
      pollMs: 400,
    });
    await vi.advanceTimersByTimeAsync(4_000);
    expect(quiet).toHaveBeenCalledTimes(1);
    watch.stop();
  });

  it('stops claiming to hear a recognizer that never answers', async () => {
    // The emulator's recognizer reports itself listening for as long as anyone waits: offline it never answers.
    const quiet = vi.fn();
    const watch = watchVoiceSilence({ isStillListening: () => true, onQuiet: quiet, pollMs: 400 });
    await vi.advanceTimersByTimeAsync(VOICE_LISTENING_CAP_MS - 1_000);
    expect(quiet).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(quiet).toHaveBeenCalledTimes(1);
    watch.stop();
  });

  it('says the words it does say plainly', () => {
    expect(VOICE_OFFLINE_NEEDS_CONNECTION_MESSAGE).toContain('اتصال');
    expect(VOICE_OFFLINE_NEEDS_CONNECTION_MESSAGE).toContain('يدوي');
    expect(VOICE_OFFLINE_NEEDS_CONNECTION_MESSAGE).not.toContain('Groq');
    expect(VOICE_SILENCE_NOTICE_MS).toBe(2_000);
  });
});
