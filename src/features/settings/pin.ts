/**
 * The screen lock: a PIN hashed with PBKDF2-SHA256, and a lockout after repeated wrong tries.
 *
 * What this is, said plainly because it matters: a screen lock. It stops whoever picks up the phone from
 * opening the settings and the backup screens. It does not encrypt the book, and anything in the browser's
 * storage is readable by someone with the device and a developer console. The encrypted backup file is the
 * real protection; docs/REWRITE-PLAN.md §6.4 leaves the encryption question to the owner.
 *
 * The PIN is never stored: only a random salt and the derived hash, compared in constant time.
 */

import { accept, refuse, type Decision } from './decision';

export const PIN_MIN = 4;
export const PIN_MAX = 8;
export const PIN_ITERATIONS = 600_000;
export const MAX_FAILED = 5;
export const LOCKOUT_BASE_MS = 30_000;
export const LOCKOUT_MAX_MS = 15 * 60_000;

const DIGITS = /^\d+$/;

function isWeak(pin: string): boolean {
  const first = pin.charAt(0);
  let same = true;
  for (const char of pin) if (char !== first) same = false;
  if (same) return true;
  let ascending = true;
  let descending = true;
  for (let index = 1; index < pin.length; index += 1) {
    const step = Number(pin.charAt(index)) - Number(pin.charAt(index - 1));
    if (step !== 1) ascending = false;
    if (step !== -1) descending = false;
  }
  return ascending || descending;
}

/** The PIN rule: 4 to 8 digits, and not a run like 1111 or 1234 that anyone guesses first. */
export function checkPin(pin: string): Decision<string> {
  if (!DIGITS.test(pin)) return refuse('pin-shape');
  if (pin.length < PIN_MIN || pin.length > PIN_MAX) return refuse('pin-shape');
  if (isWeak(pin)) return refuse('pin-weak');
  return accept(pin);
}

export function cryptoAvailable(): boolean {
  const api = globalThis.crypto;
  return typeof api !== 'undefined' && typeof api.subtle !== 'undefined';
}

export function randomSalt(bytes = 16): Uint8Array {
  const out = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(out);
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
  return out;
}

export async function derivePin(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return new Uint8Array(bits);
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return diff === 0;
}

export interface PinRecordLike {
  readonly salt: string;
  readonly hash: string;
  readonly iterations: number;
  readonly digits: number;
  readonly updatedAt: number;
  readonly failedAttempts: number;
  readonly lockedUntil: number;
}

export async function createPinRecord(
  pin: string,
  now: number,
  iterations: number = PIN_ITERATIONS,
): Promise<PinRecordLike> {
  const checked = checkPin(pin);
  if (!checked.ok) throw new RangeError('refusing a PIN that fails the rule: ' + checked.reason);
  const salt = randomSalt();
  const hash = await derivePin(pin, salt, iterations);
  return {
    salt: toBase64(salt),
    hash: toBase64(hash),
    iterations,
    digits: pin.length,
    updatedAt: now,
    failedAttempts: 0,
    lockedUntil: 0,
  };
}

export async function verifyPin(record: PinRecordLike, pin: string): Promise<boolean> {
  if (!DIGITS.test(pin)) return false;
  const hash = await derivePin(pin, fromBase64(record.salt), record.iterations);
  return equalBytes(hash, fromBase64(record.hash));
}

/** How long a lock lasts after this many failures: 30s, then 1m, 2m, 4m, and 15m at the top. */
export function lockoutFor(failedAttempts: number): number {
  if (failedAttempts < MAX_FAILED) return 0;
  const block = Math.floor(failedAttempts / MAX_FAILED) - 1;
  return Math.min(LOCKOUT_BASE_MS * 2 ** block, LOCKOUT_MAX_MS);
}

export function lockRemainingMs(record: PinRecordLike, now: number): number {
  return Math.max(0, record.lockedUntil - now);
}

export function registerFailure(record: PinRecordLike, now: number): PinRecordLike {
  const failedAttempts = record.failedAttempts + 1;
  const lockout = lockoutFor(failedAttempts);
  return {
    ...record,
    failedAttempts,
    lockedUntil: lockout === 0 ? record.lockedUntil : now + lockout,
  };
}

export function clearFailures(record: PinRecordLike): PinRecordLike {
  return { ...record, failedAttempts: 0, lockedUntil: 0 };
}
