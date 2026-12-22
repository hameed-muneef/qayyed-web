import { describe, expect, it } from 'vitest';
import {
  checkPin,
  clearFailures,
  createPinRecord,
  lockRemainingMs,
  lockoutFor,
  MAX_FAILED,
  registerFailure,
  verifyPin,
} from './pin';

const FAST = 1_000;

describe('checkPin', () => {
  it('takes four to eight digits', () => {
    expect(checkPin('4827')).toEqual({ ok: true, value: '4827' });
    expect(checkPin('48273109')).toEqual({ ok: true, value: '48273109' });
  });

  it('refuses a short, long, non-numeric or guessable PIN', () => {
    expect(checkPin('482')).toEqual({ ok: false, reason: 'pin-shape' });
    expect(checkPin('482731091')).toEqual({ ok: false, reason: 'pin-shape' });
    expect(checkPin('48a7')).toEqual({ ok: false, reason: 'pin-shape' });
    expect(checkPin('1111')).toEqual({ ok: false, reason: 'pin-weak' });
    expect(checkPin('1234')).toEqual({ ok: false, reason: 'pin-weak' });
    expect(checkPin('4321')).toEqual({ ok: false, reason: 'pin-weak' });
  });
});

describe('the PIN record', () => {
  it('verifies the right PIN and refuses the wrong one, storing no PIN', async () => {
    const record = await createPinRecord('4827', 1_000, FAST);
    expect(JSON.stringify(record)).not.toContain('4827');
    expect(record.digits).toBe(4);
    expect(await verifyPin(record, '4827')).toBe(true);
    expect(await verifyPin(record, '4828')).toBe(false);
  });

  it('refuses to create a record from a PIN that fails the rule', async () => {
    await expect(createPinRecord('1234', 1, FAST)).rejects.toThrow(RangeError);
  });
});

describe('the lockout', () => {
  it('lets four wrong tries through and locks on the fifth', () => {
    expect(lockoutFor(MAX_FAILED - 1)).toBe(0);
    expect(lockoutFor(MAX_FAILED)).toBe(30_000);
    expect(lockoutFor(MAX_FAILED * 2)).toBe(60_000);
    expect(lockoutFor(MAX_FAILED * 10)).toBe(15 * 60_000);
  });

  it('counts failures and sets the lock until a time in the future', async () => {
    let record = await createPinRecord('4827', 0, FAST);
    for (let attempt = 0; attempt < MAX_FAILED; attempt += 1) record = registerFailure(record, 1_000);
    expect(record.failedAttempts).toBe(MAX_FAILED);
    expect(record.lockedUntil).toBe(31_000);
    expect(lockRemainingMs(record, 1_000)).toBe(30_000);
    expect(lockRemainingMs(record, 31_000)).toBe(0);
  });

  it('clears the count after the right PIN', async () => {
    let record = await createPinRecord('4827', 0, FAST);
    record = registerFailure(record, 1_000);
    const cleared = clearFailures(record);
    expect(cleared.failedAttempts).toBe(0);
    expect(cleared.lockedUntil).toBe(0);
  });
});
