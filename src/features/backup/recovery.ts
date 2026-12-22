/**
 * The recovery key: 32 random bytes, plus 2 check bytes, shown as 11 groups of 5 letters and digits.
 *
 * It is the way back into a backup when the password is forgotten. It is shown once, when the backup is
 * written, and never stored: the app keeps only what it needs to open a file the merchant brings back.
 *
 * The check bytes are the first two bytes of SHA-256 over the 32 key bytes, so a mistyped key is refused
 * before anything is decrypted.
 */

import { base32Decode, base32Encode, concat, randomBytes, sha256 } from './crypto';

export const RECOVERY_KEY_BYTES = 32;
export const RECOVERY_CHECK_BYTES = 2;
export const RECOVERY_GROUP = 5;

export function formatRecoveryKey(bytes: Uint8Array): string {
  const text = base32Encode(bytes);
  const groups: string[] = [];
  for (let at = 0; at < text.length; at += RECOVERY_GROUP) groups.push(text.slice(at, at + RECOVERY_GROUP));
  return groups.join('-');
}

/** Uppercase, no spaces, no dashes: what a merchant types, however he typed it. */
export function normalizeRecoveryKey(text: string): string {
  return text.toUpperCase().replace(/[^A-Z2-7]/g, '');
}

/** A fresh key: 32 random bytes with their two check bytes appended. */
export async function newRecoveryKey(): Promise<{ bytes: Uint8Array; text: string }> {
  const key = randomBytes(RECOVERY_KEY_BYTES);
  const check = (await sha256(key)).slice(0, RECOVERY_CHECK_BYTES);
  const bytes = concat([key, check]);
  return { bytes, text: formatRecoveryKey(bytes) };
}

/**
 * The 32 key bytes behind the typed text, or null when the text is not a whole key or its check bytes
 * do not match.
 */
export async function readRecoveryKey(text: string): Promise<Uint8Array | null> {
  const bytes = base32Decode(normalizeRecoveryKey(text));
  if (bytes === null) return null;
  if (bytes.length !== RECOVERY_KEY_BYTES + RECOVERY_CHECK_BYTES) return null;
  const key = bytes.slice(0, RECOVERY_KEY_BYTES);
  const check = bytes.slice(RECOVERY_KEY_BYTES);
  const expected = (await sha256(key)).slice(0, RECOVERY_CHECK_BYTES);
  for (let index = 0; index < RECOVERY_CHECK_BYTES; index += 1) {
    if ((check[index] ?? 0) !== (expected[index] ?? 0)) return null;
  }
  return key;
}
