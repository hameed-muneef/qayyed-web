/**
 * Smart Auto-Lock preferences (timeout + optional WebAuthn Platform Biometrics).
 *
 * PIN hashing remains strictly PBKDF2-SHA256 in `pin.ts` (never plaintext).
 * Biometrics uses the browser/OS WebAuthn Platform Authenticator when available and always falls back to PIN.
 */

import { defineStore } from '../../lib/storage';

/** -1 = disabled, 0 = immediate on background/exit, 30 / 60 / 300 seconds. */
export type AutoLockTimeoutSec = -1 | 0 | 30 | 60 | 300;

export interface AutoLockPrefs {
  readonly timeoutSec: AutoLockTimeoutSec;
  readonly biometricEnabled: boolean;
  readonly biometricCredentialId: string | null;
}

export const DEFAULT_AUTO_LOCK: AutoLockPrefs = {
  timeoutSec: 60,
  biometricEnabled: false,
  biometricCredentialId: null,
};

function isTimeoutSec(value: unknown): value is AutoLockTimeoutSec {
  return value === -1 || value === 0 || value === 30 || value === 60 || value === 300;
}

function isAutoLockPrefs(value: unknown): value is AutoLockPrefs {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  return (
    isTimeoutSec(r.timeoutSec) &&
    typeof r.biometricEnabled === 'boolean' &&
    (r.biometricCredentialId === null || typeof r.biometricCredentialId === 'string')
  );
}

export const autoLockStore = defineStore<AutoLockPrefs>('qy.settings.autolock', {
  version: 1,
  initial: () => DEFAULT_AUTO_LOCK,
  validate: isAutoLockPrefs,
});

export function setAutoLockTimeout(timeoutSec: AutoLockTimeoutSec): void {
  const current = autoLockStore.get();
  autoLockStore.set({ ...current, timeoutSec });
}

export function setBiometricState(enabled: boolean, credentialId: string | null): void {
  const current = autoLockStore.get();
  autoLockStore.set({
    ...current,
    biometricEnabled: enabled,
    biometricCredentialId: enabled ? credentialId : null,
  });
}

/**
 * Pure rule determining whether the app should lock now based on configured timeout,
 * last user interaction timestamp, and optional time spent hidden in background.
 */
export function shouldAutoLock(input: {
  readonly hasPin: boolean;
  readonly timeoutSec: AutoLockTimeoutSec;
  readonly lastActiveAt: number;
  readonly hiddenSince: number | null;
  readonly now: number;
}): boolean {
  if (!input.hasPin || input.timeoutSec < 0) return false;
  if (input.timeoutSec === 0) {
    return input.hiddenSince !== null && input.now >= input.hiddenSince;
  }
  const thresholdMs = input.timeoutSec * 1000;
  if (input.hiddenSince !== null && input.now - input.hiddenSince >= thresholdMs) {
    return true;
  }
  return input.now - input.lastActiveAt >= thresholdMs;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export async function isPlatformBiometricAvailable(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    typeof PublicKeyCredential === 'undefined' ||
    typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function'
  ) {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function registerPlatformBiometric(): Promise<
  { readonly ok: true; readonly credentialId: string } | { readonly ok: false; readonly reason: string }
> {
  const available = await isPlatformBiometricAvailable();
  if (!available || typeof navigator === 'undefined' || !navigator.credentials?.create) {
    return { ok: false, reason: 'البصمة غير متاحة في هذا المتصفح أو الجهاز. سيبقى رمز PIN فعالاً.' };
  }
  try {
    const challenge = new Uint8Array(32);
    const userId = new Uint8Array(16);
    crypto.getRandomValues(challenge);
    crypto.getRandomValues(userId);
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'قيّد — Qayyed' },
        user: {
          id: userId,
          name: 'qayyed-local-user',
          displayName: 'مستخدم قيّد',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
        },
        timeout: 45_000,
      },
    })) as PublicKeyCredential | null;
    if (cred === null) {
      return { ok: false, reason: 'تم إلغاء تفعيل البصمة.' };
    }
    return { ok: true, credentialId: bytesToBase64(new Uint8Array(cred.rawId)) };
  } catch {
    return { ok: false, reason: 'تعذّر تفعيل البصمة في هذا الوضع. يمكنك الاعتماد على رمز PIN.' };
  }
}

export async function verifyPlatformBiometric(credentialId: string | null): Promise<boolean> {
  if (
    credentialId === null ||
    typeof navigator === 'undefined' ||
    !navigator.credentials?.get
  ) {
    return false;
  }
  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [{ type: 'public-key', id: base64ToBytes(credentialId) }],
        userVerification: 'required',
        timeout: 45_000,
      },
    });
    return assertion !== null;
  } catch {
    return false;
  }
}

export const AUTO_LOCK_OPTIONS: readonly { readonly value: AutoLockTimeoutSec; readonly label: string }[] = [
  { value: 0, label: 'فوري عند الخروج من التطبيق' },
  { value: 30, label: 'بعد 30 ثانية' },
  { value: 60, label: 'بعد دقيقة واحدة' },
  { value: 300, label: 'بعد 5 دقائق' },
  { value: -1, label: 'معطّل (قفل يدوي فقط)' },
];
