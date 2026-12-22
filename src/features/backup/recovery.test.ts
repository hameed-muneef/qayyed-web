import { describe, expect, it } from 'vitest';
import { formatRecoveryKey, newRecoveryKey, normalizeRecoveryKey, readRecoveryKey } from './recovery';

describe('the recovery key', () => {
  it('is 11 groups of 5 letters and digits', async () => {
    const key = await newRecoveryKey();
    const groups = key.text.split('-');
    expect(groups).toHaveLength(11);
    expect(groups.every((group) => group.length === 5)).toBe(true);
    expect(key.text).toMatch(/^[A-Z2-7]{5}(-[A-Z2-7]{5}){10}$/);
  });

  it('reads back the same key, however it was typed', async () => {
    const key = await newRecoveryKey();
    const typed = key.text.toLowerCase().replace(/-/g, ' ');
    expect(normalizeRecoveryKey(typed)).toBe(normalizeRecoveryKey(key.text));
    const read = await readRecoveryKey(typed);
    expect(read).not.toBeNull();
    expect(Array.from(read ?? [])).toEqual(Array.from(key.bytes.slice(0, 32)));
  });

  it('refuses a key with one wrong character', async () => {
    const key = await newRecoveryKey();
    const text = normalizeRecoveryKey(key.text);
    const broken = (text.charAt(0) === 'A' ? 'B' : 'A') + text.slice(1);
    expect(await readRecoveryKey(broken)).toBeNull();
  });

  it('refuses a short or empty key', async () => {
    expect(await readRecoveryKey('')).toBeNull();
    expect(await readRecoveryKey('ABCDE-ABCDE')).toBeNull();
  });

  it('formats bytes back into the same text', async () => {
    const key = await newRecoveryKey();
    expect(formatRecoveryKey(key.bytes)).toBe(key.text);
  });
});
