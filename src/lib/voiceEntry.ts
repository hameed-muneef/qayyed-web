/**
 * Hybrid Multi-Layer Voice-to-Entry Engine (BYOK Groq + System SpeechRecognizer + Safe Fallback)
 * and Local Arabic Financial Transcript Parser.
 *
 * Privacy & Security:
 * - User's optional Groq API key is encrypted locally at rest via Web Crypto AES-256-GCM.
 * - Key is NEVER logged, NEVER hardcoded, and NEVER transmitted to any Qayyed server.
 * - Layer 1 sends recorded audio directly to Groq (whisper-large-v3-turbo, language: "ar") with a 3s timeout.
 * - Any failure, missing key, or offline state seamlessly falls back to Layer 2 (System SpeechRecognition)
 *   and then Layer 3 (gentle Arabic guidance keeping manual input immediately ready).
 */

import { normalizeAmountDigits } from '../components/amountFormat';
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition as NativeSpeechRecognition } from '@capacitor-community/speech-recognition';
import {
  chooseNativeRecognitionLocale,
  chooseRecognitionLocale,
  describeRecognitionLocale,
  recognitionLanguageChain,
  DEFAULT_ARABIC_LOCALE,
  type LocaleSource,
  type RecognitionLocale,
} from './voiceLocale';
import { defineStore } from './storage';
import { extractExtendedPartyName } from './nlu/openEntities';
import {
  BILL_EXPENSE_WORDS,
  COLLECTION_PHRASES,
  CREDIT_MARKERS,
  DEBT_CONTEXT,
  DEBT_REFERENCE_PHRASES,
  PURCHASE_VERBS,
  RECEIVE_VERBS,
  SUPPLIER_PHRASES,
  EXPENSE_VERBS,
  HALF_WORDS,
  HANDOVER_OUT,
  HANDOVER_TO_ME,
  MILLION_WORDS,
  PARTIAL_WORDS,
  PARTY_STOP_WORDS,
  PAYMENT_WITH_PARTY,
  QUARTER_WORDS,
  SETTLEMENT_CONTEXT,
  SMALL_NUMBERS,
  THING_WORDS,
  THOUSAND_WORDS,
  VOICE_CATEGORIES,
  VOICE_CURRENCIES,
  VOICE_DATE_OFFSETS,
  VOICE_INTENTS,
  VOICE_METHODS,
  VOICE_SCALES,
  isPhraseIn,
  normalizeSpeech,
  phraseWeight,
  type VoiceMethod,
} from './voiceLexicon';
import { BROUGHT_TO_ME_SHAPES, PARTY_HAS_IT_SHAPES } from './moneyShapes';

export type VoiceEngineLayer = 'groq' | 'native' | 'system-online' | 'system-offline' | 'manual';

export interface VoiceStoredConfig {
  readonly encryptedKey: string | null;
  readonly iv: string | null;
  readonly salt: string | null;
  readonly preferOffline: boolean;
  readonly updatedAt: number;
}

const DEFAULT_VOICE_CONFIG: VoiceStoredConfig = {
  encryptedKey: null,
  iv: null,
  salt: null,
  preferOffline: false,
  updatedAt: 0,
};

function isVoiceConfig(value: unknown): value is VoiceStoredConfig {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  return (
    (r.encryptedKey === null || typeof r.encryptedKey === 'string') &&
    (r.iv === null || typeof r.iv === 'string') &&
    (r.salt === null || typeof r.salt === 'string') &&
    typeof r.preferOffline === 'boolean' &&
    typeof r.updatedAt === 'number'
  );
}

export const voiceConfigStore = defineStore<VoiceStoredConfig>('qy.voice.config', {
  version: 1,
  initial: () => DEFAULT_VOICE_CONFIG,
  validate: isVoiceConfig,
});

const DEVICE_SECRET_KEY = 'qy.voice.dk';

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function getOrCreateDeviceMaterial(): string {
  if (typeof window === 'undefined' || !window.localStorage) return 'qayyed-local-session-material';
  try {
    const existing = window.localStorage.getItem(DEVICE_SECRET_KEY);
    if (existing !== null && existing.length >= 32) return existing;
    const raw = new Uint8Array(32);
    crypto.getRandomValues(raw);
    const created = toBase64(raw);
    window.localStorage.setItem(DEVICE_SECRET_KEY, created);
    return created;
  } catch {
    return 'qayyed-local-session-material';
  }
}

async function deriveLocalAesKey(salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const material = new TextEncoder().encode(getOrCreateDeviceMaterial());
  const baseKey = await crypto.subtle.importKey('raw', material, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 120_000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function clearGroqQuotaCaches(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  for (const storageKey of ['qy.voice.assist', 'qy.ask.assist']) {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw === null) continue;
      const parsed = JSON.parse(raw) as { v?: unknown; data?: Record<string, unknown> };
      if (parsed.v === 1 && typeof parsed.data === 'object' && parsed.data !== null) {
        if (parsed.data.quotaDay !== null) {
          window.localStorage.setItem(
            storageKey,
            JSON.stringify({ v: 1, data: { ...parsed.data, quotaDay: null } }),
          );
        }
      }
    } catch {
      // Ignore malformed cache entries
    }
  }
}

/** Encrypts and stores the user's BYOK Groq API key locally on this device only. */
export async function saveGroqApiKey(rawKey: string): Promise<boolean> {
  const trimmed = rawKey.trim();
  if (trimmed === '') {
    clearGroqApiKey();
    return true;
  }
  const current = voiceConfigStore.get();
  if (typeof crypto === 'undefined' || typeof crypto.subtle === 'undefined') {
    return false;
  }
  const salt = new Uint8Array(new ArrayBuffer(16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const aesKey = await deriveLocalAesKey(salt);
  const plain = new TextEncoder().encode(trimmed);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plain);
  voiceConfigStore.set({
    ...current,
    encryptedKey: toBase64(new Uint8Array(cipher)),
    iv: toBase64(iv),
    salt: toBase64(salt),
    updatedAt: Date.now(),
  });
  clearGroqQuotaCaches();
  return true;
}

/** Decrypts the user's locally stored Groq API key on demand (returns null if absent or invalid). */
export async function loadGroqApiKey(): Promise<string | null> {
  const cfg = voiceConfigStore.get();
  if (cfg.encryptedKey === null || cfg.iv === null || cfg.salt === null) return null;
  if (typeof crypto === 'undefined' || typeof crypto.subtle === 'undefined') return null;
  try {
    const salt = fromBase64(cfg.salt);
    const iv = fromBase64(cfg.iv);
    const cipher = fromBase64(cfg.encryptedKey);
    const aesKey = await deriveLocalAesKey(salt);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, cipher);
    const decoded = new TextDecoder().decode(plain).trim();
    return decoded === '' ? null : decoded;
  } catch {
    return null;
  }
}

export function hasGroqApiKey(): boolean {
  const cfg = voiceConfigStore.get();
  return cfg.encryptedKey !== null && cfg.iv !== null && cfg.salt !== null;
}

export function clearGroqApiKey(): void {
  const current = voiceConfigStore.get();
  voiceConfigStore.set({
    ...current,
    encryptedKey: null,
    iv: null,
    salt: null,
    updatedAt: Date.now(),
  });
  clearGroqQuotaCaches();
}

export function setVoicePreferOffline(preferOffline: boolean): void {
  const current = voiceConfigStore.get();
  voiceConfigStore.set({ ...current, preferOffline, updatedAt: Date.now() });
}

export interface KeyTestResult {
  readonly ok: boolean;
  readonly message: string;
}

/** Validates a Groq API key directly against Groq's /models endpoint with an 8-second timeout. */
export async function testGroqApiKey(rawKey: string): Promise<KeyTestResult> {
  const key = rawKey.trim();
  if (key === '') return { ok: false, message: 'أدخل مفتاح Groq API أولاً.' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, message: 'لا يوجد اتصال بالإنترنت حالياً لاختبار المفتاح.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + key },
      signal: controller.signal,
    });
    if (res.ok) {
      return {
        ok: true,
        message: 'المفتاح شغّال ومتصل بـ Groq بنجاح (فهم الجمل + الصوت + المساعد).',
      };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: 'المفتاح غير صحيح أو منتهي الصلاحية. التطبيق يعمل بلا مفتاح.' };
    }
    if (res.status === 429) {
      return {
        ok: false,
        message: 'حصة Groq المجانية انتهت مؤقتاً. التطبيق يعمل بلا مفتاح.',
      };
    }
    return { ok: false, message: 'تعذّر التحقق من المفتاح حالياً (رمز ' + String(res.status) + ').' };
  } catch {
    return { ok: false, message: 'انتهت مهلة الاتصال أو تعذّر الوصول إلى Groq.' };
  } finally {
    clearTimeout(timer);
  }
}

/** Layer 1: Sends audio directly from browser/device to Groq Whisper Turbo with a 12s timeout. */
export async function transcribeWithGroq(audioBlob: Blob, apiKey: string): Promise<string | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const mime = audioBlob.type.toLowerCase();
    const ext = mime.includes('mp4')
      ? 'm4a'
      : mime.includes('ogg')
        ? 'ogg'
        : mime.includes('wav')
          ? 'wav'
          : mime.includes('mpeg') || mime.includes('mp3')
            ? 'mp3'
            : 'webm';
    const form = new FormData();
    form.append('file', audioBlob, 'voice.' + ext);
    form.append('model', 'whisper-large-v3-turbo');
    form.append('language', 'ar');
    form.append('response_format', 'json');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey },
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { text?: unknown };
    if (typeof data.text !== 'string') return null;
    const text = data.text.trim();
    return text === '' ? null : text;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

function getSystemSpeechConstructor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** The engines the button can use, in the order it tries them. */
export type VoiceEngineChoice = 'groq' | 'native' | 'browser' | 'none';

/**
 * Which engine hears the words. The phone's own recognizer comes first everywhere it exists - it is free and has no
 * daily limit - and the browser's recognizer next; a saved Groq key is the last resort for a device with neither,
 * because sending audio to it would spend a quota of a hundred requests a day on work the phone does for nothing.
 */
export function chooseVoiceEngine(input: {
  readonly hasKey: boolean;
  readonly preferOffline: boolean;
  readonly online: boolean;
  readonly native: boolean;
  readonly browserSupported: boolean;
  /** The value the recognizer will listen in, from voiceLocale: carried here so both read one decision, not two. */
  readonly recognitionLanguage?: string;
}): VoiceEngineChoice {
  if (input.native) return 'native';
  if (input.browserSupported) return 'browser';
  if (input.hasKey && !input.preferOffline && input.online) return 'groq';
  return 'none';
}

/** True inside the Android shell, where the phone's own SpeechRecognizer is the engine that works. */
export function isNativeVoicePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Said when no engine can run here, with the two ways forward the app actually has. */
export const VOICE_NO_ENGINE_MESSAGE =
  'التعرّف الصوتي غير متاح على هذا الجهاز. احفظ مفتاح Groq من «المزيد» ثم «الإدخال الصوتي»، أو اكتب الحركة يدويًا.';

/** Said when the phone's recognizer went quiet without answering: the words never became text. */
export const VOICE_OFFLINE_NEEDS_CONNECTION_MESSAGE =
  'تحويل الصوت يحتاج اتصالاً بالإنترنت. اكتب الحركة يدويًا، أو أعد المحاولة عند عودة الشبكة.';

/** How long the panel waits after the microphone falls quiet before it says the words did not arrive. */
export const VOICE_SILENCE_NOTICE_MS = 2_000;

/**
 * How long a listening session may go without one word of result before the panel stops claiming it is hearing
 * something. The phone's recognizer reports itself listening and then never answers — offline, that is the whole story —
 * and a panel that waits on it says «جارٍ الاستماع» for as long as the merchant is willing to stand there.
 */
export const VOICE_LISTENING_CAP_MS = 10_000;

/**
 * Watches a listening session for the moment the merchant stops talking and nothing comes back.
 *
 * The phone's recognizer can sit listening with no result for a long time — offline it may never answer at all — and a
 * panel that keeps saying «جارٍ الاستماع» is a panel that lied about what the device was doing. So: once the microphone
 * has fallen quiet (the recognizer stops listening), the panel waits two seconds for the words, then says the
 * transcription needs a connection and closes the listening state. A result that arrives later is still used; this
 * watch only decides when the silence becomes a sentence.
 */
export function watchVoiceSilence(options: {
  readonly isStillListening: () => boolean | Promise<boolean>;
  readonly onQuiet: () => void;
  readonly silentAfterMs?: number;
  readonly pollMs?: number;
  /** A session that is still listening after this long with no result is not hearing anything. */
  readonly maxListeningMs?: number;
}): { stop: () => void } {
  const silentAfterMs = options.silentAfterMs ?? VOICE_SILENCE_NOTICE_MS;
  const maxListeningMs = options.maxListeningMs ?? VOICE_LISTENING_CAP_MS;
  const startedAt = Date.now();
  const pollMs = options.pollMs ?? 400;
  let stopped = false;
  let armed = false;
  let tick: ReturnType<typeof setTimeout> | null = null;
  let quiet: ReturnType<typeof setTimeout> | null = null;

  const clearQuiet = (): void => {
    if (quiet !== null) {
      clearTimeout(quiet);
      quiet = null;
    }
  };

  const poll = async (): Promise<void> => {
    if (stopped) return;
    let listening = false;
    try {
      listening = await options.isStillListening();
    } catch {
      listening = false;
    }
    if (stopped) return;
    // The cap does not ask the recognizer anything: a plugin that cannot say whether it is listening, or says it is
    // listening and never answers, must not be able to hold the panel open. The clock owns the sheet.
    if (Date.now() - startedAt >= maxListeningMs) {
      stopped = true;
      options.onQuiet();
      return;
    }
    if (listening) {
      armed = true;
      clearQuiet();
    } else if (armed && quiet === null) {
      quiet = setTimeout(() => {
        quiet = null;
        if (!stopped) options.onQuiet();
      }, silentAfterMs);
    }
    tick = setTimeout(() => void poll(), pollMs);
  };

  tick = setTimeout(() => void poll(), pollMs);
  return {
    stop: () => {
      stopped = true;
      clearQuiet();
      if (tick !== null) clearTimeout(tick);
      tick = null;
    },
  };
}

/** Whether the phone's recognizer is still listening, and false when it cannot say. */
export async function nativeSpeechIsListening(): Promise<boolean> {
  try {
    const status = await NativeSpeechRecognition.isListening();
    return status.listening === true;
  } catch {
    return false;
  }
}

/** Said when the phone has a recognizer but refused the microphone. */
export const VOICE_PERMISSION_REFUSED_MESSAGE =
  'لم يُسمح بالوصول إلى الميكروفون. اسمح به من إعدادات الهاتف، أو احفظ مفتاح Groq من «المزيد» ثم «الإدخال الصوتي».';

/** Said when the phone has no Arabic speech service the recognizer can use. */
export const VOICE_NO_SERVICE_MESSAGE =
  'خدمة التعرّف الصوتي غير متاحة على هذا الهاتف أو لا تحمل العربية. احفظ مفتاح Groq من «المزيد» ثم «الإدخال الصوتي»، أو اكتب الحركة يدويًا.';

export interface NativeSpeechResult {
  readonly ok: boolean;
  readonly text?: string;
  readonly reason?: string;
  /** Which language it listened in, and whether the book's dialect was available on this device. */
  readonly locale?: RecognitionLocale;
  /** One readable Arabic line saying what the phone's recognizer actually did, for the panel and for a report back. */
  readonly diagnostic: string;
  readonly detail: NativeSpeechDiagnostic;
}

/** What the phone's recognizer actually did, kept whole so a merchant can read it out without a log. */
export interface NativeSpeechDiagnostic {
  readonly engine: string;
  /** The dialect the book asked for, before the device had its say. */
  readonly requested: string | null;
  readonly language: string | null;
  readonly source: LocaleSource | null;
  readonly fallbackFrom: string | null;
  /** How many languages the device said it carries, or null when it would not say. */
  readonly supported: number | null;
  readonly matches: number;
  /** How many characters came back, which is what tells "heard nothing" from "heard it and lost it". */
  readonly textLength: number;
  /** The recognizer's own error text, in its own words, so nothing is lost in translation. */
  readonly error: string | null;
  /** True when the next attempt was moved to another Arabic because this one came back with nothing. */
  readonly nextLanguage: string | null;
}

/** The recognizer's own English error strings, said in Arabic. The original is kept beside it in the diagnostic line. */
const NATIVE_ERROR_TEXT: Readonly<Record<string, string>> = {
  'No match': 'لم أسمع كلاماً واضحاً.',
  'No speech input': 'لم يصل صوت إلى الميكروفون.',
  'Audio recording error': 'خطأ في تسجيل الصوت.',
  'Client side error': 'محرّك التعرّف في الهاتف رفض الطلب.',
  'Insufficient permissions': 'إذن الميكروفون غير ممنوح.',
  'Network error': 'التعرّف يحتاج اتصالاً والشبكة غير متاحة.',
  'Network timeout': 'انتهت مهلة الشبكة أثناء التعرّف.',
  'RecognitionService busy': 'خدمة التعرّف مشغولة الآن.',
  'error from server': 'خدمة التعرّف ردّت بخطأ.',
  "Didn't understand, please try again.": 'لم أفهم الكلام.',
};

/** The recognizer's error, said in Arabic. The raw text stays visible in the diagnostic line beside it. */
export function nativeSpeechErrorText(raw: string): string {
  const key = raw.trim();
  const known = NATIVE_ERROR_TEXT[key];
  if (known !== undefined) return known;
  if (/^\d+$/.test(key)) return 'محرّك التعرّف أعاد رمز خطأ ' + key + '.';
  if (key === '') return 'لم يصل أي نص من محرّك التعرّف.';
  return 'خطأ من محرّك التعرّف: ' + key;
}

/** The language the next attempt listens in, moved on after an attempt that came back with nothing. */
let nextAttemptLanguage: string | null = null;

/** Forget the moved-on language, so the book's own dialect is tried again on the next attempt. */
export function clearVoiceLanguageFallback(): void {
  nextAttemptLanguage = null;
}

/** The language the next attempt will listen in, or null when it is still the book's own dialect. */
export function pendingVoiceLanguage(): string | null {
  return nextAttemptLanguage;
}

/** One line, in Arabic, of what the recognizer did: language, what the device said it carries, and the result. */
export function describeNativeDiagnostic(detail: NativeSpeechDiagnostic): string {
  const parts: string[] = ['المحرّك: ' + detail.engine];
  parts.push('المطلوب: ' + (detail.requested ?? 'لا دولة في الدفتر'));
  parts.push(
    detail.language === null
      ? 'المستخدم: لم تُحدد'
      : 'المستخدم: ' +
          detail.language +
          (detail.fallbackFrom === null ? '' : ' (بديل عن ' + detail.fallbackFrom + ')'),
  );
  parts.push('لغات الجهاز: ' + (detail.supported === null ? 'لم يجب' : String(detail.supported)));
  parts.push('طول النص: ' + String(detail.textLength));
  if (detail.error !== null) parts.push('الخطأ: ' + detail.error);
  if (detail.nextLanguage !== null) parts.push('المحاولة القادمة: ' + detail.nextLanguage);
  return parts.join(' · ');
}

/** How long the phone may take to say what it can listen in before we stop waiting and use the safe Arabic. */
const SUPPORTED_LANGUAGES_TIMEOUT_MS = 900;

/** How long a listening session may stay silent before the panel says so instead of waiting forever. */
const NATIVE_RESULT_TIMEOUT_MS = 20_000;

let supportedLanguagesPromise: Promise<readonly string[] | null> | null = null;

/** What the device says it can listen in, or null when the plugin cannot be asked. */
async function supportedRecognitionLanguages(): Promise<readonly string[] | null> {
  if (supportedLanguagesPromise === null) {
    supportedLanguagesPromise = (async (): Promise<readonly string[] | null> => {
      try {
        // Android 13 and newer never answer this call, and the plugin's promise then never settles. Waiting on it held
        // the whole capture before the microphone was ever opened, which looks exactly like "nothing happened".
        const result = await Promise.race([
          NativeSpeechRecognition.getSupportedLanguages(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), SUPPORTED_LANGUAGES_TIMEOUT_MS)),
        ]);
        if (result === null) return null;
        const list = (result as { languages?: unknown }).languages;
        if (!Array.isArray(list)) return null;
        return list.filter((entry): entry is string => typeof entry === 'string');
      } catch {
        return null;
      }
    })();
  }
  return supportedLanguagesPromise;
}

/** Forget what the device said, so a test or a new session asks again. */
export function resetRecognitionLanguagesCache(): void {
  supportedLanguagesPromise = null;
}

/** The device's own locale, used only when the book names no country we know. */
function deviceLocale(): string | null {
  if (typeof navigator === 'undefined') return null;
  const value = navigator.language;
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * The language the recognizer will listen in, as one readable line: what was asked for, what was used, and what it fell
 * back from. The engine choice and the recognizer both read this decision rather than each deciding for itself.
 */
export async function recognitionLocaleSummary(options?: {
  readonly country?: string | null;
}): Promise<string> {
  const choice = chooseRecognitionLocale({
    country: options?.country ?? null,
    supported: await supportedRecognitionLanguages(),
    deviceLocale: deviceLocale(),
  });
  return describeRecognitionLocale(choice);
}

/**
 * One line for the build's log: which Arabic locales this device offers, and which one the book's dialect resolved to.
 *
 * This is a diagnostic for the smoke run and for a developer's logcat, not a product surface: it prints nothing to the
 * merchant, and it never changes what the recognizer does.
 */
export async function logRecognitionLocaleDiagnostic(country?: string | null): Promise<void> {
  try {
    const supported = await supportedRecognitionLanguages();
    const arabic = (supported ?? []).filter((entry) => entry.toLowerCase().startsWith('ar'));
    const choice = chooseRecognitionLocale({
      country: country ?? null,
      supported,
      deviceLocale: deviceLocale(),
    });
    console.log(
      `[voice-locale] arabic=${arabic.join(',') || 'none'} chosen=${describeRecognitionLocale(choice)}`,
    );
  } catch {
    // A diagnostic that fails is not worth a line of the merchant's time.
  }
}

/**
 * The phone's own recognizer, through the Capacitor plugin: it asks for the microphone once, listens in Arabic, and
 * returns the words. No key, no server of ours.
 *
 * Three things here are deliberate, because each one used to end in silence on a real phone:
 *  - the device is never asked what it carries for longer than a moment, and a dialect it did not confirm is not used;
 *  - the recognizer's own error is kept and said in Arabic, instead of being replaced by one generic sentence;
 *  - an attempt that comes back with nothing moves the next attempt to the next Arabic in the chain.
 */
export async function startNativeSpeechRecognition(options?: {
  readonly country?: string | null;
}): Promise<NativeSpeechResult> {
  const country = options?.country ?? null;
  const supported = await supportedRecognitionLanguages();
  const chain = recognitionLanguageChain({ country, supported, deviceLocale: deviceLocale() });
  const armed = nextAttemptLanguage;
  const language = armed !== null && chain.includes(armed) ? armed : (chain[0] ?? DEFAULT_ARABIC_LOCALE);
  const choice = chooseNativeRecognitionLocale({ country, supported, deviceLocale: deviceLocale() });
  const locale: RecognitionLocale = { ...choice, language };

  const done = (
    detail: NativeSpeechDiagnostic,
    result: Omit<NativeSpeechResult, 'diagnostic' | 'detail' | 'locale'>,
  ): NativeSpeechResult => ({
    ...result,
    locale,
    detail,
    diagnostic: describeNativeDiagnostic(detail),
  });
  const base = {
    engine: 'النظام',
    requested: locale.wanted,
    language,
    source: locale.source,
    fallbackFrom: locale.fallbackFrom,
    supported: locale.supportedCount,
    textLength: 0,
  };

  const moveOn = (from: string): string | null => {
    const index = chain.findIndex((entry) => entry.toLowerCase() === from.toLowerCase());
    const next = index === -1 ? (chain[0] ?? null) : (chain[index + 1] ?? null);
    nextAttemptLanguage = next;
    return next;
  };

  try {
    const status = await NativeSpeechRecognition.checkPermissions();
    if (status.speechRecognition !== 'granted') {
      const asked = await NativeSpeechRecognition.requestPermissions();
      if (asked.speechRecognition !== 'granted') {
        return done(
          { ...base, matches: 0, textLength: 0, error: 'permission', nextLanguage: null },
          { ok: false, reason: VOICE_PERMISSION_REFUSED_MESSAGE },
        );
      }
    }
    const available = await NativeSpeechRecognition.available();
    if (!available.available) {
      return done(
        { ...base, matches: 0, textLength: 0, error: 'available=false', nextLanguage: null },
        { ok: false, reason: VOICE_NO_SERVICE_MESSAGE },
      );
    }

    const started = NativeSpeechRecognition.start({
      language,
      maxResults: 1,
      partialResults: false,
      popup: false,
      prompt: 'تحدث الآن…',
    });
    // A recognizer that never answers must not leave the panel waiting: the timeout is the difference between "no
    // words" and "no idea", and the merchant can read which one it was.
    const outcome = await Promise.race([
      started.then(
        (value) => ({ kind: 'result' as const, value }),
        (error: unknown) => ({ kind: 'error' as const, error }),
      ),
      new Promise<{ kind: 'timeout' }>((resolve) =>
        setTimeout(() => resolve({ kind: 'timeout' as const }), NATIVE_RESULT_TIMEOUT_MS),
      ),
    ]);

    if (outcome.kind === 'timeout') {
      await stopNativeSpeechRecognition();
      return done(
        {
          ...base,
          matches: 0,
          textLength: 0,
          error: 'timeout: لا رد من المحرّك خلال ' + String(NATIVE_RESULT_TIMEOUT_MS / 1000) + ' ثانية',
          nextLanguage: moveOn(language),
        },
        { ok: false, reason: 'لم يصل رد من محرّك التعرّف في الهاتف. جرّب مرة أخرى أو اكتب الحركة يدويًا.' },
      );
    }

    if (outcome.kind === 'error') {
      const raw = outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
      const next = moveOn(language);
      return done(
        { ...base, matches: 0, textLength: 0, error: raw, nextLanguage: next },
        {
          ok: false,
          reason:
            nativeSpeechErrorText(raw) +
            (next === null ? '' : ' جرّب مرة أخرى — سأستمع هذه المرة بـ ' + next + '.'),
        },
      );
    }

    const matches = outcome.value.matches ?? [];
    const text = (matches[0] ?? '').trim();
    if (text === '') {
      const next = moveOn(language);
      return done(
        { ...base, matches: matches.length, textLength: 0, error: 'empty', nextLanguage: next },
        {
          ok: false,
          reason:
            'لم يصل نص من محرّك التعرّف.' +
            (next === null ? '' : ' جرّب مرة أخرى — سأستمع هذه المرة بـ ' + next + '.'),
        },
      );
    }
    nextAttemptLanguage = null;
    return done(
      { ...base, matches: matches.length, textLength: text.length, error: null, nextLanguage: null },
      { ok: true, text },
    );
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    return done(
      { ...base, matches: 0, textLength: 0, error: raw, nextLanguage: moveOn(language) },
      { ok: false, reason: nativeSpeechErrorText(raw) },
    );
  }
}

/** Stops the phone's recognizer while it is listening. */
export async function stopNativeSpeechRecognition(): Promise<void> {
  try {
    // The plugin's stop() never answers on Android; the timeout keeps this from becoming a promise nothing waits for.
    await Promise.race([
      NativeSpeechRecognition.stop(),
      new Promise<void>((resolve) => setTimeout(resolve, 1_000)),
    ]);
  } catch {
    // Nothing was listening.
  }
}

export function isSystemSpeechSupported(): boolean {
  return getSystemSpeechConstructor() !== null;
}

export interface SystemSpeechHandle {
  readonly promise: Promise<
    { ok: true; text: string; engine: VoiceEngineLayer } | { ok: false; reason: string }
  >;
  readonly stop: () => void;
}

/** Layer 2: Uses the platform's built-in SpeechRecognizer (Android / Web Speech API) for free. */
export function startSystemSpeechRecognition(
  preferOffline: boolean,
  options?: { readonly country?: string | null },
): SystemSpeechHandle {
  // The browser's recognizer cannot be asked what it supports, so the book's dialect is used as it stands.
  const locale = chooseRecognitionLocale({
    country: options?.country ?? null,
    supported: null,
    deviceLocale: deviceLocale(),
  });
  const Ctor = getSystemSpeechConstructor();
  if (Ctor === null) {
    return {
      promise: Promise.resolve({
        ok: false,
        reason:
          'التعرّف الصوتي غير متاح في هذا المتصفح. يمكنك تحميل حزمة اللغة العربية في إعدادات الجهاز أو الإدخال يدوياً.',
      }),
      stop: () => undefined,
    };
  }

  let recognition: SpeechRecognitionLike | null = null;
  let settled = false;

  const promise = new Promise<
    { ok: true; text: string; engine: VoiceEngineLayer } | { ok: false; reason: string }
  >((resolve) => {
    try {
      recognition = new Ctor();
      recognition.lang = locale.language;
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      const offlineActive = preferOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
      const engine: VoiceEngineLayer = offlineActive ? 'system-offline' : 'system-online';

      recognition.onresult = (event) => {
        if (settled) return;
        settled = true;
        const transcript = event.results[0]?.[0]?.transcript?.trim() ?? '';
        if (transcript === '') {
          resolve({
            ok: false,
            reason: 'لم يُسمع نص واضح. جرّب مجدداً أو تأكد من تثبيت حزمة اللغة العربية في إعدادات الجهاز.',
          });
        } else {
          resolve({ ok: true, text: transcript, engine });
        }
      };

      recognition.onerror = () => {
        if (settled) return;
        settled = true;
        resolve({
          ok: false,
          reason:
            'تعذّر التعرّف الصوتي حالياً. يُنصح بتحميل حزمة اللغة العربية في إعدادات الجهاز، ويمكنك الإدخال يدوياً فوراً.',
        });
      };

      recognition.onend = () => {
        if (settled) return;
        settled = true;
        resolve({
          ok: false,
          reason: 'لم يُلتقط صوت. جرّب التحدث بوضوح أو استخدم الإدخال اليدوي.',
        });
      };

      recognition.start();
    } catch {
      settled = true;
      resolve({
        ok: false,
        reason: 'تعذّر تشغيل الميكروفون. يمكنك الإدخال يدوياً مباشرة.',
      });
    }
  });

  return {
    promise,
    stop: () => {
      try {
        recognition?.stop();
      } catch {
        // ignore stop errors
      }
    },
  };
}

/** Determines which voice engine layer will be attempted first right now. */
export function activeVoiceEngineLabel(): { readonly layer: VoiceEngineLayer; readonly label: string } {
  const cfg = voiceConfigStore.get();
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  if (hasGroqApiKey() && !cfg.preferOffline && online) {
    return { layer: 'groq', label: 'Groq' };
  }
  if (cfg.preferOffline || !online) {
    return { layer: 'system-offline', label: 'أوفلاين' };
  }
  return { layer: 'system-online', label: 'النظام أونلاين' };
}

/**
 * Days a merchant says as a calendar date rather than as an offset. The parser carries offsets (-1, -2, -7, -30) and
 * has no calendar to resolve these against, so they are marked as vague and the screen asks for the date.
 */
const VAGUE_PERIOD_WORDS: readonly string[] = [
  'اول الشهر',
  'أول الشهر',
  'اخر الشهر',
  'آخر الشهر',
  'اول الاسبوع',
  'أول الأسبوع',
  'يوم الخميس',
  'يوم الجمعة',
  'يوم السبت',
  'يوم الاحد',
  'يوم الأحد',
  'يوم الاثنين',
  'يوم الإثنين',
  'يوم الثلاثاء',
  'يوم الاربعاء',
  'يوم الأربعاء',
];

export type VoiceAmbiguityReason =
  | 'missing-kind'
  | 'missing-amount'
  | 'conflicting-intents'
  | 'multiple-amounts'
  | 'ambiguous-debt-side'
  | 'ambiguous-party'
  | 'vague-period'
  | 'currency-mismatch'
  | 'multiple-parties'
  | 'is-question'
  | 'partial-amount';

export type VoiceConfidence = 'high' | 'medium' | 'low';

export interface ParseVoiceOptions {
  /** Existing customer/supplier names from the merchant's ledger so names without prepositions still match. */
  readonly knownParties?: readonly string[];
  /**
   * The currency the book is kept in. When the sentence names a different one, the parse says so and the screen asks:
   * a rate is never invented, and a figure recorded in the wrong currency is a wrong amount.
   */
  readonly bookCurrency?: string;
}

export interface ParsedVoiceEntry {
  readonly rawText: string;
  readonly kind: 'INCOME' | 'EXPENSE' | 'DEBT' | 'PAYMENT' | null;
  readonly debtSide: 'RECEIVABLE' | 'PAYABLE' | null;
  readonly amountText: string | null;
  readonly currency: string | null;
  readonly category: string | null;
  readonly partyName: string | null;
  readonly note: string;
  readonly method: VoiceMethod | null;
  readonly dateOffsetDays: number;
  /** False when the sentence named no day at all: the screen then shows the default date rather than hiding it. */
  readonly dateWasSaid: boolean;
  readonly isQuestion: boolean;
  readonly detectedAmounts: readonly string[];
  readonly confidence: VoiceConfidence;
  readonly ambiguityReasons: readonly VoiceAmbiguityReason[];
}

interface AmountScanResult {
  readonly primary: string | null;
  readonly all: readonly string[];
  readonly isPartial: boolean;
}

/**
 * The figure(s) the sentence states, if it states any. A percentage and a bare half («نص المبلغ», «جزء من الدين»)
 * are not figures to record and leave the amount for the merchant to type.
 */
function scanAmounts(normalized: string, raw: string): AmountScanResult {
  if (/[%٪]/.test(raw) || isPhraseIn(normalized, 'بالميه') || isPhraseIn(normalized, 'في الميه')) {
    return { primary: null, all: [], isPartial: true };
  }
  const all = extractAllSpokenAmounts(normalized);
  const partial = PARTIAL_WORDS.some((word) => isPhraseIn(normalized, word));
  if (partial && all.length === 0) {
    return { primary: null, all: [], isPartial: true };
  }
  // A correction mid-sentence replaces the figure before it: «صرفت 500 لا 600» is 600, and reading the first one
  // would record a figure the merchant explicitly took back.
  const corrected = amountAfterCorrection(normalized);
  return { primary: corrected ?? all[0] ?? null, all, isPartial: false };
}

/** The words a merchant uses to take a figure back, and say the right one. */
const CORRECTION_MARKERS: readonly string[] = ['لا', 'بل', 'قصدي', 'اقصد', 'أقصد', 'اعني', 'أعني'];

/**
 * The figure the merchant settled on, when the sentence corrects itself: the first figure after the last correction
 * marker. Null when there is no marker, or when nothing follows it that reads as a figure.
 */
function amountAfterCorrection(normalized: string): string | null {
  const tokens = normalized.split(' ').filter((token) => token !== '');
  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    if (!CORRECTION_MARKERS.includes(tokens[index]!)) continue;
    const after = extractAllSpokenAmounts(tokens.slice(index + 1).join(' '));
    if (after.length > 0) return after[0] ?? null;
  }
  return null;
}

/** The longest matching currency phrase wins, so «ريال يمني» is YER while «ريال سعودي» is not. */
function findCurrency(normalized: string): string | null {
  let best: { code: string; weight: number } | null = null;
  for (const entry of VOICE_CURRENCIES) {
    for (const phrase of entry.phrases) {
      if (!isPhraseIn(normalized, phrase)) continue;
      const weight = phraseWeight(phrase);
      if (best === null || weight > best.weight) best = { code: entry.code, weight };
    }
  }
  return best === null ? null : best.code;
}

/** Categories are listed from the most specific to the most general, and the first one found wins. */
function findCategory(normalized: string): string | null {
  for (const entry of VOICE_CATEGORIES) {
    for (const phrase of entry.phrases) {
      if (isPhraseIn(normalized, phrase)) return entry.category;
    }
  }
  return null;
}

/** Payment channel detection (cash, bank/transfer, wallet, card, cheque) using longest-phrase match. */
function findMethod(normalized: string): VoiceMethod | null {
  let best: { method: VoiceMethod; weight: number } | null = null;
  for (const entry of VOICE_METHODS) {
    for (const phrase of entry.phrases) {
      if (!isPhraseIn(normalized, phrase)) continue;
      const weight = phraseWeight(phrase);
      if (best === null || weight > best.weight) best = { method: entry.method, weight };
    }
  }
  return best === null ? null : best.method;
}

/** Relative day cue detection: «الشهر الماضي» (-30), «الأسبوع الماضي» (-7), «قبل 3 أيام» (-3), «قبل أمس» (-2), «أمس» (-1), or today (0). */
/** True when the sentence named a day («أمس»، «أول أمس»، «قبل 3 أيام»), false when it said nothing about one. */
function findDateWasSaid(normalized: string): boolean {
  if (VOICE_DATE_OFFSETS.some((entry) => entry.phrases.some((phrase) => isPhraseIn(normalized, phrase)))) {
    return true;
  }
  return /(?:^|\s)(?:قبل|من)\s+(?:\d{1,2}|[\u0621-\u064A]+)\s*(?:ايام|يوم)(?=\s|$)/.test(normalized);
}

function findDateOffset(normalized: string): number {
  let best: { offsetDays: number; weight: number } | null = null;
  for (const entry of VOICE_DATE_OFFSETS) {
    for (const phrase of entry.phrases) {
      if (!isPhraseIn(normalized, phrase)) continue;
      const weight = phraseWeight(phrase);
      if (best === null || weight > best.weight) best = { offsetDays: entry.offsetDays, weight };
    }
  }
  if (best !== null) return best.offsetDays;

  // Dynamic past days with digits: «قبل 3 أيام» / «من 5 أيام»
  const digitPastDays = normalized.match(/(?:^|\s)(?:قبل|من)\s+(\d{1,2})\s*(?:ايام|يوم)(?=\s|$)/);
  if (digitPastDays?.[1] !== undefined) {
    const n = Number(digitPastDays[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 60) return -n;
  }

  // Dynamic past days with Arabic words: «قبل ثلاثة أيام» / «من خمسة أيام»
  const spokenPastDays = normalized.match(/(?:^|\s)(?:قبل|من)\s+([\u0621-\u064A]+)\s+(?:ايام|يوم)(?=\s|$)/);
  if (spokenPastDays?.[1] !== undefined) {
    const n = SMALL_SINGLE_LOOKUP.get(spokenPastDays[1]);
    if (n !== undefined && n >= 1 && n <= 30) return -n;
  }

  // Dynamic past weeks with digits: «قبل 3 أسابيع» / «من 2 أسابيع»
  const digitPastWeeks = normalized.match(/(?:^|\s)(?:قبل|من)\s+(\d{1,2})\s*(?:اسابيع|اسبوع)(?=\s|$)/);
  if (digitPastWeeks?.[1] !== undefined) {
    const n = Number(digitPastWeeks[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 8) return -(n * 7);
  }

  return 0;
}

interface KnownPartyMatch {
  readonly name: string | null;
  readonly ambiguous: boolean;
}

/** Matches a real known party from the user's ledger anywhere in the sentence (including with a leading «لـ»). */
function findKnownParty(normalized: string, knownParties: readonly string[] | undefined): KnownPartyMatch {
  const none: KnownPartyMatch = { name: null, ambiguous: false };
  if (knownParties === undefined || knownParties.length === 0) return none;
  const tokens = normalized.split(' ').filter((w) => w !== '');
  if (tokens.length === 0) return none;

  const sorted = [...knownParties]
    .map((original) => ({ original: original.trim(), norm: normalizeSpeech(original).trim() }))
    .filter((p) => p.original !== '' && p.norm.length >= 2)
    .sort((a, b) => b.norm.length - a.norm.length);

  const stripLi = (token: string): string =>
    token.length > 3 && token.startsWith('ل') ? token.slice(1) : token;

  /** One letter apart, same first letter: «ساليم» for «سالم», which the microphone and the speaker both produce. */
  const oneLetterApart = (a: string, b: string): boolean => {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    if (a.length < 4 || b.length < 4) return false;
    if (a[0] !== b[0]) return false;
    let i = 0;
    let j = 0;
    let edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        i += 1;
        j += 1;
        continue;
      }
      edits += 1;
      if (edits > 1) return false;
      if (a.length > b.length) i += 1;
      else if (b.length > a.length) j += 1;
      else {
        i += 1;
        j += 1;
      }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
  };

  const wholeMatches = sorted.filter((candidate) => {
    const wanted = candidate.norm.split(' ').filter((w) => w !== '');
    for (let at = 0; at + wanted.length <= tokens.length; at += 1) {
      let ok = true;
      for (let i = 0; i < wanted.length; i += 1) {
        const tok = tokens[at + i]!;
        const target = wanted[i]!;
        if (tok === target) continue;
        if (i === 0 && tok.length > 2 && tok.startsWith('ل') && tok.slice(1) === target) continue;
        ok = false;
        break;
      }
      if (ok) return true;
    }
    return false;
  });
  const multiwordMatches = wholeMatches.filter((candidate) => candidate.norm.includes(' '));
  if (multiwordMatches.length > 0) {
    const longest = multiwordMatches[0]!;
    const tied = multiwordMatches.filter((candidate) => candidate.norm === longest.norm);
    return tied.length === 1 ? { name: longest.original, ambiguous: false } : { name: null, ambiguous: true };
  }

  // A first name shared by customers is not enough to pick one, even when one customer's full name is short.
  const firstMatches = sorted.filter((candidate) => {
    const first = candidate.norm.split(' ').filter((w) => w !== '')[0] ?? '';
    return first.length >= 3 && tokens.some((tok) => stripLi(tok) === first);
  });
  if (firstMatches.length > 1) return { name: null, ambiguous: true };
  if (firstMatches.length === 1) return { name: firstMatches[0]!.original, ambiguous: false };

  const fuzzyMatches = sorted.filter((candidate) => {
    const first = candidate.norm.split(' ').filter((w) => w !== '')[0] ?? '';
    return first.length >= 4 && tokens.some((tok) => oneLetterApart(stripLi(tok), first));
  });
  if (fuzzyMatches.length > 1) return { name: null, ambiguous: true };
  return fuzzyMatches.length === 1 ? { name: fuzzyMatches[0]!.original, ambiguous: false } : none;
}

/**
 * Extracts a person's name from:
 * 1) Known ledger parties (anywhere in the sentence, including attached «لـ»),
 * 2) Marker prepositions («عند», «عندي/عندى», «عنده», «على/علي», «من», «مع», «للعميل», «للمورد», «ذمة», «لحساب»),
 * 3) Attached «لـ» after verbs/cues («سددت لأحمد», «عندي لأحمد», «باقي لأحمد»),
 * 4) Direct object after person-taking verbs («سلفت أحمد», «سدد أحمد», «دفع أحمد», «أعطاني أحمد»),
 * 5) Subject before possessive/action cue («أحمد عنده 20 ألف», «أحمد عليه 20 ألف», «أحمد سدد 20 ألف»),
 * 6) Sentence-initial «لـ<Name>» before an amount or «عندي» («لأحمد 20 ألف جنيه»).
 */
/**
 * A word the patterns capture is not always a person: «عم علي دفع لي 500» was read with the verb «دفع» as the name.
 * A verb is never a person, so a capture that is one is dropped and the next pattern gets its turn.
 */
/** The bare hand-over verbs, which the conjugated lists in the lexicon do not carry («دفع» next to «دفعت»). */
const BARE_MOVEMENT_VERBS: readonly string[] = [
  'دفع',
  'سدد',
  'حول',
  'أدى',
  'ادى',
  'أدا',
  'ادا',
  'عطى',
  'أعطى',
  'اعطى',
  'سلم',
  'جاب',
  'وصل',
  'أرسل',
  'ارسل',
];

/** A place is not a customer: «من محطة الأمانة» was recorded as a party called «محطة الأمانة». */
const PLACE_WORDS: readonly string[] = [
  'محطه',
  'محطة',
  'دكان',
  'سوق',
  'محل',
  'بقاله',
  'بقالة',
  'مطعم',
  'صيدليه',
  'صيدلية',
  'مغسله',
  'مغسلة',
  'ورشه',
  'ورشة',
  'مخبز',
  'مول',
];

function withoutVerbName(candidate: string | null): string | null {
  if (candidate === null) return null;
  const first = candidate.split(' ')[0] ?? '';
  const normalizedFirst = normalizeSpeech(first);
  if (PLACE_WORDS.includes(normalizedFirst)) return null;
  if (EXPENSE_VERBS.some((verb) => normalizeSpeech(verb) === normalizedFirst)) return null;
  if (STRONG_INCOME_VERBS.some((verb) => normalizeSpeech(verb) === normalizedFirst)) return null;
  if (BARE_MOVEMENT_VERBS.some((verb) => normalizeSpeech(verb) === normalizedFirst)) return null;
  return candidate;
}

function findParty(cleaned: string, normalized: string, knownParties?: readonly string[]): string | null {
  const known = findKnownParty(normalized, knownParties);
  if (known.name !== null || known.ambiguous) return known.name;

  // Brand-new business entities («مؤسسة السعادة», «شركة النور») & titled/kinship names («باشمهندس طارق», «شريكي عبدالرحمن»)
  const extendedParty = extractExtendedPartyName(cleaned);
  if (extendedParty !== null) {
    const cleanExtended = withoutVerbName(extendedParty);
    if (cleanExtended !== null) return cleanExtended;
  }

  // «جاب لي سالم ١٠٠٠»: the person is named straight after «جاب لي», which is not a marker the list below knows.
  const broughtBy = cleaned.match(
    /(?:^|\s)(?:جاب\s+لي|جاب\s+لى|جابلي)\s+([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)/,
  );
  if (broughtBy?.[1] !== undefined) {
    const extracted = withoutVerbName(filterPartyWords(broughtBy[1].split(' ')));
    if (extracted !== null) return extracted;
  }

  // «على حساب محمود 4000»: «حساب» is not a name, and it ate the «على» marker, so the name after it was lost. Read the
  // account phrase first, before the generic markers can take «حساب» as the person.
  const accountMatch = cleaned.match(
    /(?:^|\s)(?:على\s+)?حساب\s+([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)/,
  );
  if (accountMatch?.[1] !== undefined) {
    const extracted = filterPartyWords(accountMatch[1].split(' '));
    if (extracted !== null) return extracted;
  }

  // 1) Preposition / role markers (with word-boundary guard so we never match inside another word).
  const markerMatch = cleaned.match(
    /(?:^|\s)(?:للعميل|للمورد|العميل|المورد|على|علي|عند|عندي|عندى|عنده|عندها|من|مع|بذمه|بذمة|ذمه|ذمة|لحساب|حساب|باسم)\s+([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)/,
  );
  if (markerMatch?.[1] !== undefined) {
    const rawWords = markerMatch[1].split(' ');
    const first = rawWords[0] ?? '';
    // Handle «عندي لأحمد 20 ألف» where «لـ» is attached to the name right after «عندي».
    if (/(?:^|\s)(?:عندي|عندى)\s+ل/.test(markerMatch[0]) && first.startsWith('ل') && first.length >= 3) {
      const stripped = first.slice(1);
      const candidate = stripped.startsWith('ل')
        ? ['ال' + stripped.slice(1), ...rawWords.slice(1)]
        : [stripped, ...rawWords.slice(1)];
      const extracted = filterPartyWords(candidate);
      if (extracted !== null) return extracted;
    }
    // «علي دفع لي 500»: «علي» is the marker «on» here, and the word after it is the verb, not a person. Drop a verb
    // capture so the patterns below can still find the payer.
    const extracted = withoutVerbName(filterPartyWords(rawWords));
    if (extracted !== null) return extracted;
  }

  // 2) Attached «لـ» after an explicit payment/transfer/lending/balance cue: «سددت لأحمد 1500», «باقي لأحمد 5000», «جبت 2000 لعلي».
  const attachedMatch = cleaned.match(
    /(?:^|\s)(?:سددت|سددنا|حولت|حولنا|دفعت|دفعنا|سلفت|سلفنا|أقرضت|اقرضت|أديت|اديت|أدينا|ادينا|عطيت|أعطيت|اعطيت|عطينا|أعطينا|اعطينا|جبت|جبنا|وديت|ودينا|أرسلت|ارسلت|أرسلنا|ارسلنا|بعت|بعتت|بعثت|بعثنا|سلمت|سلمنا|ناولت|ناولنا|حطيت|حطينا|طرشت|طرشنا|رديت|ردينا|رجعت|رجعنا|صفيت|صفينا|باقي|فاضل|عندي|عندى)(?:\s+[^\s]+){0,3}\s+ل([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)/,
  );
  if (attachedMatch?.[1] !== undefined) {
    const rawWords = attachedMatch[1].split(' ');
    const first = rawWords[0] ?? '';
    // «للبائع» -> captured «لبائع» (from لل + بائع); restore «ال» so stop-word check catches «البائع»/«السوق».
    const candidateWords =
      first.startsWith('ل') && first.length >= 3 ? ['ال' + first.slice(1), ...rawWords.slice(1)] : rawWords;
    const extracted = filterPartyWords(candidateWords);
    if (extracted !== null) return extracted;
  }

  // 2b) «دفع لي سالم 2000»: the person who paid is named after «لي», which is not a marker on its own, so the name
  // was lost and the sentence read as a plain income with no party.
  const paidToMeMatch = cleaned.match(
    /(?:^|\s)(?:دفع|سدد|حول|عطاني|أعطاني|اعطاني|وصلني|أرسل|ارسل|أدى|ادى|أدا|ادا|جاب|ودا|ودى|بعث|بعت|طرش|رد|رجع|سلم|ناول)\s+(?:لي|لى)\s+([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)/,
  );
  if (paidToMeMatch?.[1] !== undefined) {
    const extracted = filterPartyWords(paidToMeMatch[1].split(' '));
    if (extracted !== null) return extracted;
  }

  // 2c) «عم علي دفع لي 500»: the payer is named before the verb, and «دفع» was being read as the name.
  const payerBeforeVerbMatch = cleaned.match(
    /(?:^|\s)([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)\s+(?:دفع|سدد|حول|أدى|ادى|أدا|ادا)\s+(?:لي|لى)(?=\s|$)/,
  );
  if (payerBeforeVerbMatch?.[1] !== undefined) {
    const extracted = filterTrailingPartyWords(payerBeforeVerbMatch[1].split(' '));
    if (extracted !== null) return extracted;
  }

  // 3) Direct object after person-taking verbs without «لـ»: «سلفت أحمد 20 ألف», «سدد أحمد 5000», «دفع أحمد 20 ألف».
  const verbObjMatch = cleaned.match(
    // «اديت العالي ٣٠ الف»: the first real transcript from his phone, and the name after the verb was being dropped, so
    // the row could not say who the money went to. A hand-over verb takes the person it went to as its object.
    /(?:^|\s)(?:سلفت|سلفنا|أقرضت|اقرضت|استلف|سدد|دفع|حول|حولت|حولنا|أخذ|اخذ|خد|أعطاني|اعطاني|أداني|اداني|عطاني|سلمني|ناولني|اديت|أديت|ادينا|أدينا|عطيت|أعطيت|اعطيت|سلمت|سلمنا|دفعته|جبت|جبنا|وديت|ودينا|أرسلت|ارسلت|بعثت|بعتت|طرشت|ناولت|رديت|رجعت)\s+([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)/,
  );
  if (verbObjMatch?.[1] !== undefined) {
    const extracted = filterPartyWords(verbObjMatch[1].split(' '));
    if (extracted !== null) return extracted;
  }

  // 4) Subject before a possessive / debt / payment cue: «أحمد عنده 20 ألف», «أحمد عليه 20 ألف», «أحمد سدد 5000».
  const subjectMatch = cleaned.match(
    /(?:^|\s)([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)\s+(?:عنده|عندها|عندهم|عليه|عليها|عليهم|له|لها|معاه|معاها|معه|سدد|دفع|استلف|أخذ|اخذ|خد|أعطاني|اعطاني|أداني|اداني|عطاني|سلمني|أدى|ادى|أدا|ادا|جاب)(?=\s|$)/,
  );
  if (subjectMatch?.[1] !== undefined) {
    const extracted = filterTrailingPartyWords(subjectMatch[1].split(' '));
    if (extracted !== null) return extracted;
  }

  // 5) Sentence-initial attached «لـ<Name>» followed by «عندي» or an amount: «لأحمد 20 ألف جنيه», «لأحمد عندي 5000».
  const leadingLiMatch = cleaned.match(
    /^\s*ل([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)\s+(?:عندي|عندى|\d|[\u0660-\u0669]|ألف|الف|ألفين|الفين|مليون|عشرين|ثلاثين|أربعين|اربعين|خمسين|ستين|سبعين|ثمانين|تسعين|مئة|مائة|مية|مئتين|ثلاث|أربع|اربع|خمس|ست|سبع|ثمان|تسع|عشر)/,
  );
  if (leadingLiMatch?.[1] !== undefined) {
    const rawWords = leadingLiMatch[1].split(' ');
    const first = rawWords[0] ?? '';
    const candidateWords =
      first.startsWith('ل') && first.length >= 3 ? ['ال' + first.slice(1), ...rawWords.slice(1)] : rawWords;
    const extracted = filterPartyWords(candidateWords);
    if (extracted !== null) return extracted;
  }

  // 6) Shorthand «<Name> <Amount>» (often happens when mic clips «عند» in «عند علي 20 ألف» -> «علي 20000 جنيه»).
  // Skip if raw text explicitly wrote «عليّ» with shadda (which means «on me», not the name Ali).
  const leadingNameAmountMatch = cleaned.match(
    /^\s*([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)\s+(?:\d|[\u0660-\u0669]|ألف|الف|ألفين|الفين|مليون|عشرين|ثلاثين|أربعين|اربعين|خمسين|ستين|سبعين|ثمانين|تسعين|مئة|مائة|مية|مئتين|ثلاث|أربع|اربع|خمس|ست|سبع|ثمان|تسع|عشر)/,
  );
  if (leadingNameAmountMatch?.[1] !== undefined && !/^\s*علي\u0651/.test(cleaned)) {
    const rawWords = leadingNameAmountMatch[1].split(' ');
    // Every leading word must be a valid name word (not a verb, category, currency, or stop word).
    if (rawWords.every((w) => !isNotAName(w) && !NAME_MARKER_WORDS.includes(normalizeSpeech(w)))) {
      return rawWords.join(' ');
    }
  }

  return null;
}

/** The shortest word that can be a person's name when the book does not already know it: «يه» out of «ليه» is not one. */
const MIN_GUESSED_NAME_LETTERS = 3;

function filterPartyWords(rawWords: readonly string[]): string | null {
  const words: string[] = [];
  for (let i = 0; i < rawWords.length; i += 1) {
    const word = rawWords[i]!;
    const norm = normalizeSpeech(word);
    // «أحمد بن علي» or «عم علي» is one person: keep the kinship word when it is followed by (or follows) a name.
    if (
      NAME_HONORIFICS.includes(norm) &&
      (words.length > 0 || i + 1 < rawWords.length)
    ) {
      words.push(word);
      continue;
    }
    if (isNotAName(word)) break;
    if (words.length === 0 && NAME_MARKER_WORDS.includes(norm)) continue;
    // A guessed name is the word the sentence gave us, and a two-letter fragment is a piece of the sentence rather than
    // a person: «ليه عندي ٢٠٠٠» was carrying «يه» as the customer. A name the book already knows is matched before any
    // guessing, so a short real name still resolves.
    if (words.length === 0 && word.length < MIN_GUESSED_NAME_LETTERS) break;
    words.push(word);
    if (words.length === 2 + (words.includes('بن') || words.includes('ابن') ? 1 : 0)) break;
  }
  if (words.length === 1 && NAME_HONORIFICS.includes(normalizeSpeech(words[0]!))) return null;
  return words.length === 0 ? null : words.join(' ');
}

/** Keeps the trailing 1-2 valid name tokens right before a verb/possessive («والله أحمد عنده» -> «أحمد»). */
/** A name a merchant says can open with a kinship word: «عم علي», «أبو أحمد», «أم خالد», «شيخ صالح». */
const NAME_HONORIFICS: readonly string[] = ['عم', 'خال', 'أبو', 'ابو', 'أم', 'ام', 'ابن', 'بن', 'شيخ', 'حاج'];

function filterTrailingPartyWords(rawWords: readonly string[]): string | null {
  const words: string[] = [];
  for (let i = rawWords.length - 1; i >= 0; i -= 1) {
    const word = rawWords[i]!;
    // «عم علي» is one person: the kinship word belongs to the name rather than being a word to drop.
    if (NAME_HONORIFICS.includes(normalizeSpeech(word))) {
      words.unshift(word);
      if (words.length === 2) break;
      continue;
    }
    if (isNotAName(word) || NAME_MARKER_WORDS.includes(normalizeSpeech(word))) break;
    words.unshift(word);
    if (words.length === 2) break;
  }
  return words.length === 0 ? null : words.join(' ');
}

/** The marker words themselves, which a captured name must not begin with. */
const NAME_MARKER_WORDS: readonly string[] = [
  'العميل',
  'المورد',
  'عميل',
  'مورد',
  'الزبون',
  'زبون',
  'الشخص',
  'شخص',
  'البائع',
  'بائع',
];

/** Words that can follow a marker without being part of a name. */
function isNotAName(word: string): boolean {
  const normalized = normalizeSpeech(word);
  const withoutAl = normalized.length > 3 && normalized.startsWith('ال') ? normalized.slice(2) : normalized;
  if (PARTY_STOP_WORDS.includes(normalized) || PARTY_STOP_WORDS.includes(withoutAl)) return true;
  if (THOUSAND_WORDS.includes(normalized) || MILLION_WORDS.includes(normalized)) return true;
  if (HALF_WORDS.includes(normalized) || QUARTER_WORDS.includes(normalized)) return true;
  if (VOICE_SCALES.some((scale) => scale.phrases.includes(normalized))) return true;
  if (SMALL_NUMBERS.some((small) => small.phrases.includes(normalized))) return true;
  return VOICE_CURRENCIES.some((entry) => entry.phrases.includes(normalized));
}

const CURRENCY_SINGLE_WORDS: ReadonlySet<string> = new Set(
  VOICE_CURRENCIES.flatMap((c) => c.phrases.flatMap((p) => p.split(' '))),
);

const SCALE_LOOKUP: ReadonlyMap<string, number> = new Map(
  VOICE_SCALES.flatMap((s) => s.phrases.map((p) => [p, s.value] as const)),
);

const SMALL_SINGLE_LOOKUP: ReadonlyMap<string, number> = new Map(
  SMALL_NUMBERS.flatMap((s) => s.phrases.filter((p) => !p.includes(' ')).map((p) => [p, s.value] as const)),
);

const SMALL_TWO_WORD_LOOKUP: ReadonlyMap<string, number> = new Map(
  SMALL_NUMBERS.flatMap((s) => s.phrases.filter((p) => p.includes(' ')).map((p) => [p, s.value] as const)),
);

function parsePlainDigitToken(token: string): number | null {
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,3})?)$/.test(token)) return null;
  const num = Number(token.replace(/,/g, ''));
  return Number.isFinite(num) && num > 0 ? num : null;
}

function isThousandToken(tok: string): boolean {
  return tok === 'الف' || tok === 'الاف';
}

function isTwoThousandToken(tok: string): boolean {
  return tok === 'الفين';
}

function isMillionToken(tok: string): boolean {
  return tok === 'مليون' || tok === 'ملايين';
}

function isTwoMillionToken(tok: string): boolean {
  return tok === 'مليونين';
}

function isHalfToken(tok: string): boolean {
  return HALF_WORDS.includes(tok);
}

function isQuarterToken(tok: string): boolean {
  return QUARTER_WORDS.includes(tok);
}

/** Strips a leading Arabic «و» conjunction when attached to a number word: «وخمسمائة» -> «خمسمائة». */
function stripLeadingWaw(tok: string): { readonly hadWaw: boolean; readonly word: string } {
  if (tok.startsWith('و') && tok.length > 1) {
    const rest = tok.slice(1);
    if (
      parsePlainDigitToken(rest) !== null ||
      SCALE_LOOKUP.has(rest) ||
      SMALL_SINGLE_LOOKUP.has(rest) ||
      isHalfToken(rest) ||
      isQuarterToken(rest) ||
      isThousandToken(rest) ||
      isTwoThousandToken(rest) ||
      isMillionToken(rest) ||
      isTwoMillionToken(rest)
    ) {
      return { hadWaw: true, word: rest };
    }
  }
  return { hadWaw: false, word: tok };
}

interface SubNumberMatch {
  readonly value: number;
  readonly consumed: number;
  readonly isStandaloneSmall: boolean;
}

/** Reads a 1-to-999 Arabic spoken or numeric sub-value starting at `index` (e.g., «خمسة وعشرين», «ثلاثمائة وخمسين», «500»). */
function readSubValue(tokens: readonly string[], startIndex: number): SubNumberMatch | null {
  const tok = tokens[startIndex];
  if (tok === undefined) return null;

  const digit = parsePlainDigitToken(tok);
  if (digit !== null) {
    return { value: digit, consumed: 1, isStandaloneSmall: false };
  }

  // Two-word teens: «خمسة عشر»
  if (startIndex + 1 < tokens.length) {
    const pair = tok + ' ' + tokens[startIndex + 1]!;
    const teen = SMALL_TWO_WORD_LOOKUP.get(pair);
    if (teen !== undefined) {
      return { value: teen, consumed: 2, isStandaloneSmall: true };
    }
  }

  // Detached hundreds: a phone says «خمس مية» as two words, and the parser used to read «خمس» alone or «مية» alone.
  // Read as one figure, the same way the attached «خمسمية» is.
  if (startIndex + 1 < tokens.length) {
    const unit = SMALL_SINGLE_LOOKUP.get(tok);
    if (unit !== undefined && unit >= 3 && unit <= 9 && HUNDRED_WORDS.has(tokens[startIndex + 1]!)) {
      let total = unit * 100;
      let consumed = 2;
      // «تسع مية وخمسين» is 950: the tens after the detached hundred belong to the same figure, and dropping them
      // recorded 900 for a figure the merchant said as 950.
      const tail = readJoinedSub(tokens, startIndex + consumed);
      if (tail !== null && tail.value < 100) {
        total += tail.value;
        consumed += tail.consumed;
      }
      return { value: total, consumed, isStandaloneSmall: false };
    }
  }

  const scaleVal = SCALE_LOOKUP.get(tok);
  if (scaleVal !== undefined) {
    let total = scaleVal;
    let consumed = 1;
    // Hundreds + «و» + tens/units: «ثلاثمائة وخمسين», «مئة و 50», «مئتين وخمسة وعشرين»
    if (scaleVal >= 100 && startIndex + consumed < tokens.length) {
      const next = readJoinedSub(tokens, startIndex + consumed);
      if (next !== null && next.value < 100) {
        total += next.value;
        consumed += next.consumed;
      }
    }
    return { value: total, consumed, isStandaloneSmall: false };
  }

  const smallVal = SMALL_SINGLE_LOOKUP.get(tok);
  if (smallVal !== undefined) {
    // Units + «و» + tens: «خمسة وعشرين» -> 25
    if (smallVal <= 9 && startIndex + 1 < tokens.length) {
      const joined = peekJoinedWord(tokens, startIndex + 1);
      if (joined !== null) {
        const tensVal = SCALE_LOOKUP.get(joined.word);
        if (tensVal !== undefined && tensVal >= 20 && tensVal <= 90) {
          return { value: smallVal + tensVal, consumed: 1 + joined.consumed, isStandaloneSmall: false };
        }
      }
    }
    return { value: smallVal, consumed: 1, isStandaloneSmall: true };
  }

  return null;
}

/** The words for a hundred on their own, which follow a unit word in «خمس مية». */
const HUNDRED_WORDS: ReadonlySet<string> = new Set(['ميه', 'مئه', 'مائه', 'مية', 'مئة']);

/** Reads an optional «و» + word pair, handling both «و خمسين» and attached «وخمسين». */
function peekJoinedWord(
  tokens: readonly string[],
  index: number,
): { readonly word: string; readonly consumed: number } | null {
  const tok = tokens[index];
  if (tok === undefined) return null;
  if (tok === 'و' && index + 1 < tokens.length) {
    return { word: tokens[index + 1]!, consumed: 2 };
  }
  const stripped = stripLeadingWaw(tok);
  if (stripped.hadWaw) {
    return { word: stripped.word, consumed: 1 };
  }
  return null;
}

/** Reads a sub-number preceded by «و» (detached or attached): «وخمسمائة», «و خمسين», «وخمسة وعشرين», «و500». */
function readJoinedSub(
  tokens: readonly string[],
  index: number,
): { readonly value: number; readonly consumed: number } | null {
  const joined = peekJoinedWord(tokens, index);
  if (joined === null) return null;
  // Build a tiny synthetic slice where the leading «و» is stripped so readSubValue can parse compounds like «وخمسة وعشرين».
  const virtualTokens = [joined.word, ...tokens.slice(index + joined.consumed)];
  const sub = readSubValue(virtualTokens, 0);
  if (sub === null) return null;
  return { value: sub.value, consumed: joined.consumed + (sub.consumed - 1) };
}

function formatParsedNumber(num: number): string {
  const rounded = Math.round(num * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/** Strips a leading Arabic «بـ» preposition when attached to a spoken number («بمليون» -> «مليون», «بألف» -> «ألف», «بنص» -> «نص»). */
function stripLeadingBa(tok: string): string {
  if (tok.startsWith('ب') && tok.length > 2) {
    const rest = tok.slice(1);
    if (
      parsePlainDigitToken(rest) !== null ||
      SCALE_LOOKUP.has(rest) ||
      SMALL_SINGLE_LOOKUP.has(rest) ||
      isHalfToken(rest) ||
      isQuarterToken(rest) ||
      isThousandToken(rest) ||
      isTwoThousandToken(rest) ||
      isMillionToken(rest) ||
      isTwoMillionToken(rest)
    ) {
      return rest;
    }
  }
  return tok;
}

/**
 * Scans the normalised Arabic sentence left-to-right and extracts EVERY distinct spoken or digit amount,
 * handling compound phrases like «ألف ونص» (1500), «ثلاثة آلاف وخمسمائة» (3500), «نص مليون» (500000),
 * «بمليون» (1000000), «خمسة وعشرين ألف» (25000), «ألف» (1000), and detecting multiple separate figures.
 */
/** The words that introduce a date or a clock time rather than a figure. */
const DATE_TIME_WORDS: ReadonlySet<string> = new Set([
  'بتاريخ',
  'تاريخ',
  'الموافق',
  'يوم',
  'الساعه',
  'الساعة',
  'ساعه',
  'ساعة',
]);

/** Weekday names, which are a date rather than a figure wherever they sit in the sentence. */
const WEEKDAY_WORDS: readonly string[] = [
  'السبت',
  'الاحد',
  'الأحد',
  'الاثنين',
  'الإثنين',
  'الثلاثاء',
  'الاربعاء',
  'الأربعاء',
  'الخميس',
  'الجمعه',
  'الجمعة',
];

/**
 * A date or a clock time is not money. «صرفت ١٢٠٠ يوم ٣» was recording 3 — the day replaced the amount it sat next to,
 * and the same happened with «الساعة ١٢» and «يوم الخميس ١٢». The date and time phrases are cut out of the sentence
 * before the figures are read, so what remains is what the merchant said he spent.
 */
function stripDateTimePhrases(normalized: string): string {
  const tokens = normalized.split(' ').filter((token) => token !== '');
  const kept: string[] = [];
  const isNumber = (token: string | undefined): boolean =>
    token !== undefined && /^[0-9\u0660-\u0669]{1,4}$/.test(token);
  const asNumber = (token: string): number =>
    Number(token.replace(/[\u0660-\u0669]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))));
  // A day of the month, a month number or a clock hour: all of them sit below 32, and a figure that size beside a date
  // word is the date, not the money.
  const isDateNumber = (token: string | undefined): boolean => isNumber(token) && asNumber(token!) <= 31;

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (WEEKDAY_WORDS.includes(tok)) {
      // «يوم الخميس ١٢»: the weekday and the day number beside it are one date.
      if (isDateNumber(tokens[i + 1])) i += 1;
      continue;
    }
    if (DATE_TIME_WORDS.has(tok)) {
      // «بتاريخ ٥/١٢», «يوم ١٢», «الساعة ٣»: the word and the figure (or the two figures of a date) it introduces.
      const first = tokens[i + 1];
      if (isDateNumber(first) || (isNumber(first) && asNumber(first!) <= 24)) {
        i += 1;
        const second = tokens[i + 1];
        if (isDateNumber(second) || (isNumber(second) && second!.length === 4)) i += 1;
      }
      continue;
    }
    // A bare «٥/١٢» where the normaliser kept the slash.
    if (/^[0-9\u0660-\u0669]{1,2}\/[0-9\u0660-\u0669]{1,2}(\/[0-9\u0660-\u0669]{2,4})?$/.test(tok)) continue;
    kept.push(tok);
  }
  return kept.join(' ');
}

function extractAllSpokenAmounts(rawNormalized: string): string[] {
  const normalized = stripDateTimePhrases(rawNormalized);
  const tokens = normalized
    .split(' ')
    .filter((t) => t !== '')
    .map(stripLeadingBa);
  const results: string[] = [];
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i]!;

    // Pattern 0: «ثلاث أرباع الألف» (750): a count of quarters of a thousand. A third of a thousand is not a whole
    // riyal, so «ثلث الألف» is left for the sheet to ask.
    if (
      i + 2 < tokens.length &&
      (tokens[i + 1] === 'ارباع' || tokens[i + 1] === 'أرباع' || tokens[i + 1] === 'اربع') &&
      isThousandToken(
        tokens[i + 2]!.length > 3 && tokens[i + 2]!.startsWith('ال')
          ? tokens[i + 2]!.slice(2)
          : tokens[i + 2]!,
      )
    ) {
      const quarters =
        SMALL_SINGLE_LOOKUP.get(tok) ??
        (parsePlainDigitToken(tok) === null ? null : parsePlainDigitToken(tok));
      if (quarters !== null && quarters >= 1 && quarters <= 3) {
        results.push(formatParsedNumber(quarters * 250));
        i += 3;
        continue;
      }
    }

    // Pattern 1: «نص ألف» (500), «ربع ألف» (250), «نص مليون» (500000), «ربع مليون» (250000),
    // and «ربع المية ألف» (25000) / «نص المية ألف» (50000): a fraction of a hundred thousand.
    if ((isHalfToken(tok) || isQuarterToken(tok)) && i + 1 < tokens.length) {
      const next = tokens[i + 1]!;
      const frac = isHalfToken(tok) ? 0.5 : 0.25;
      const bareNext = next.length > 3 && next.startsWith('ال') ? next.slice(2) : next;
      if (
        (HUNDRED_WORDS.has(next) || HUNDRED_WORDS.has(bareNext)) &&
        i + 2 < tokens.length &&
        isThousandToken(tokens[i + 2]!)
      ) {
        results.push(formatParsedNumber(frac * 100 * 1000));
        i += 3;
        continue;
      }
      if (isThousandToken(next)) {
        results.push(formatParsedNumber(frac * 1000));
        i += 2;
        continue;
      }
      if (isMillionToken(next)) {
        results.push(formatParsedNumber(frac * 1_000_000));
        i += 2;
        continue;
      }
    }

    // Pattern 2: Standalone «مليون» / «مليونين» + optional «ونص» / «وربع» / «وخمسمائة ألف»
    if (isMillionToken(tok) || isTwoMillionToken(tok)) {
      let total = isTwoMillionToken(tok) ? 2_000_000 : 1_000_000;
      let consumed = 1;
      const tail = readMultiplierTail(tokens, i + consumed, 1_000_000);
      total += tail.added;
      consumed += tail.consumed;
      results.push(formatParsedNumber(total));
      i += consumed;
      continue;
    }

    // Pattern 3: Standalone «ألف» / «ألفين» + optional «ونص» (1500 / 2500) / «وربع» / «وخمسمائة»
    if (isThousandToken(tok) || isTwoThousandToken(tok)) {
      let total = isTwoThousandToken(tok) ? 2000 : 1000;
      let consumed = 1;
      const tail = readMultiplierTail(tokens, i + consumed, 1000);
      total += tail.added;
      consumed += tail.consumed;
      results.push(formatParsedNumber(total));
      i += consumed;
      continue;
    }

    // Pattern 4: Digit or spoken sub-value, optionally followed by «ألف» / «مليون» and a «و...» tail.
    // Also recognise an attached «و» directly before a digit after a non-number word («بنزين و3000»).
    const wawDigit =
      tok.startsWith('و') && tok.length > 1 && parsePlainDigitToken(tok.slice(1)) !== null
        ? tok.slice(1)
        : null;
    const sub =
      wawDigit !== null
        ? { value: parsePlainDigitToken(wawDigit)!, consumed: 1, isStandaloneSmall: false }
        : readSubValue(tokens, i);
    if (sub !== null) {
      let total = sub.value;
      let consumed = sub.consumed;
      const after = tokens[i + consumed];

      if (after !== undefined && isMillionToken(after)) {
        total = sub.value * 1_000_000;
        consumed += 1;
        const tail = readMultiplierTail(tokens, i + consumed, 1_000_000);
        total += tail.added;
        consumed += tail.consumed;
        results.push(formatParsedNumber(total));
        i += consumed;
        continue;
      }

      if (after !== undefined && isThousandToken(after)) {
        total = sub.value * 1000;
        consumed += 1;
        const tail = readMultiplierTail(tokens, i + consumed, 1000);
        total += tail.added;
        consumed += tail.consumed;
        results.push(formatParsedNumber(total));
        i += consumed;
        continue;
      }

      // Skip time-duration numbers («بعد 10 أيام», «قبل 3 أيام», «خلال 2 أسابيع», «بعد 3 شهور») so they are
      // never mistaken for money amounts or trigger false multiple-amount warnings.
      const afterSubTok = tokens[i + consumed] ?? '';
      const bareAfterSub =
        afterSubTok.length > 3 && afterSubTok.startsWith('ال') ? afterSubTok.slice(2) : afterSubTok;
      // «1200 اليوم» is a figure and a day, not a duration: «اليوم», «أمس» and «الشهر الماضي» are dates, and stripping
      // their «ال» used to make them read as «يوم», «أسبوع», «شهر» and the figure was dropped with them.
      const restAfterFigure = tokens.slice(i + consumed).join(' ');
      const followedByDate = VOICE_DATE_OFFSETS.some((entry) =>
        entry.phrases.some(
          (phrase) => restAfterFigure === phrase || restAfterFigure.startsWith(phrase + ' '),
        ),
      );
      if (!followedByDate && (TIME_UNIT_WORDS.has(afterSubTok) || TIME_UNIT_WORDS.has(bareAfterSub))) {
        i += consumed + 1;
        continue;
      }

      // Guard against colloquial standalone «واحد» («someone») or bare small words without a currency:
      // allow standalone small numbers 1..19 ONLY when immediately followed by a currency word («عشرة ريال»).
      if (sub.isStandaloneSmall) {
        const nextTok = tokens[i + consumed] ?? '';
        const bareNext = nextTok.length > 3 && nextTok.startsWith('ال') ? nextTok.slice(2) : nextTok;
        if (CURRENCY_SINGLE_WORDS.has(nextTok) || CURRENCY_SINGLE_WORDS.has(bareNext)) {
          results.push(formatParsedNumber(total));
        }
        i += consumed;
        continue;
      }

      results.push(formatParsedNumber(total));
      i += consumed;
      continue;
    }

    i += 1;
  }

  return results;
}

/** Time-unit nouns that mark a preceding number as a duration («قبل 3 أيام», «بعد 10 أيام») rather than money. */
const TIME_UNIT_WORDS: ReadonlySet<string> = new Set([
  'يوم',
  'ايام',
  'اسبوع',
  'اسابيع',
  'شهر',
  'شهور',
  'اشهر',
  'سنه',
  'سنين',
  'سنوات',
  'ساعه',
  'ساعات',
  'دقيقه',
  'دقائق',
]);

/** Reads «ونص», «وربع», or «و <smaller number>» immediately following an «ألف» or «مليون» phrase. */
function readMultiplierTail(
  tokens: readonly string[],
  index: number,
  unitScale: 1000 | 1_000_000,
): { readonly added: number; readonly consumed: number } {
  const joined = peekJoinedWord(tokens, index);
  if (joined === null) return { added: 0, consumed: 0 };

  if (isHalfToken(joined.word)) {
    return { added: unitScale * 0.5, consumed: joined.consumed };
  }
  if (isQuarterToken(joined.word)) {
    return { added: unitScale * 0.25, consumed: joined.consumed };
  }

  const sub = readJoinedSub(tokens, index);
  if (sub === null) return { added: 0, consumed: 0 };

  if (unitScale === 1_000_000) {
    const afterSub = tokens[index + sub.consumed];
    if (afterSub !== undefined && isThousandToken(afterSub)) {
      return { added: sub.value * 1000, consumed: sub.consumed + 1 };
    }
    if (sub.value < 1_000_000) {
      // «مليون وميتين» is 1,200,000 and «مليون وخمس مية» is 1,500,000: a spoken hundred or ten after a million counts
      // thousands, the way a shopkeeper says it. A figure typed as digits («مليون و 200») is taken as it is written.
      const spoken = parsePlainDigitToken(joined.word) === null;
      const thousands = spoken && sub.value < 1000 ? sub.value * 1000 : sub.value;
      return { added: thousands, consumed: sub.consumed };
    }
    return { added: 0, consumed: 0 };
  }

  // After «ألف»: add a remainder strictly smaller than 1000 (e.g., «ثلاثة آلاف وخمسمائة» -> +500).
  if (sub.value < 1000) {
    return { added: sub.value, consumed: sub.consumed };
  }
  return { added: 0, consumed: 0 };
}

/**
 * The أعطى family, read from the sentence around it rather than from the verb. «أدّى لي» brings money in; «أديت له»
 * takes it out, and what follows decides whether that is a debt, a payment or an expense. A bare «أديت له 5000» is
 * left undecided on purpose: guessing between an expense and a loan is worse than letting him choose.
 */
function decideHandover(
  normalized: string,
): { readonly kind: ParsedVoiceEntry['kind']; readonly debtSide: ParsedVoiceEntry['debtSide'] } | null {
  const toMe = HANDOVER_TO_ME.some((phrase) => isPhraseIn(normalized, phrase));
  const out = HANDOVER_OUT.some((phrase) => isPhraseIn(normalized, phrase));
  if (!toMe && !out) return null;

  const saysDebt = DEBT_CONTEXT.some((word) => isPhraseIn(normalized, word));
  const saysSettlement = SETTLEMENT_CONTEXT.some((word) => isPhraseIn(normalized, word));
  const saysThing =
    THING_WORDS.some((word) => isPhraseIn(normalized, word)) ||
    VOICE_CATEGORIES.some((entry) => entry.phrases.some((phrase) => isPhraseIn(normalized, phrase)));

  if (toMe) {
    // Money reaching him on a debt is a payment; without a debt in the sentence it is income.
    if (saysSettlement || saysDebt) return { kind: 'PAYMENT', debtSide: 'RECEIVABLE' };
    return { kind: 'INCOME', debtSide: null };
  }

  if (saysSettlement) return { kind: 'PAYMENT', debtSide: 'PAYABLE' };
  if (saysDebt) return { kind: 'DEBT', debtSide: 'RECEIVABLE' };
  if (saysThing) return { kind: 'EXPENSE', debtSide: null };
  // «أديت لسالم 5000» is left open on purpose: the sentence does not say whether the named person is a customer holding
  // the merchant's money or a supplier being paid, and that difference is the balance. The party ledger answers it when
  // the person is known (inspectPartyLedgerContext); otherwise the sheet asks.
  return null;
}

/**
 * Which way a hand-over went, when the sentence says it at all: «اديت العالي ٣٠ الف» is money out of his hand, and the
 * sheet should say so rather than offer him four equal buttons. Null when the sentence carries no hand-over.
 */
export function handoverDirection(raw: string): 'OUT' | 'IN' | null {
  const normalized = normalizeSpeech(raw);
  if (HANDOVER_OUT.some((phrase) => isPhraseIn(normalized, phrase))) return 'OUT';
  if (HANDOVER_TO_ME.some((phrase) => isPhraseIn(normalized, phrase))) return 'IN';
  return null;
}

/** A sentence that opens with one of these is a question, and a question is not a movement. */
const QUESTION_WORDS: readonly string[] = [
  'كم',
  'كام',
  'مين',
  'مينو',
  'هل',
  'ليش',
  'ليه',
  'ايش',
  'إيش',
  'شو',
  'قديش',
  'بكم',
  'كيف',
  'متى',
  'وين',
];

/** «ليه عندي» and «له عندي» open with a question word but are a statement: the money sits with him. */
const QUESTION_LOOKALIKE_STATEMENTS: readonly string[] = ['ليه عندي', 'له عندي', 'لها عندي'];

/** True when the sentence is something he would ask the app rather than a movement to record. */
export function isVoiceQuestion(rawText: string): boolean {
  return isQuestion(normalizeSpeech(rawText.trim().replace(/\s+/g, ' ')));
}

/** Words a sentence opens with that carry no meaning of their own: the question comes after them. */
const FILLER_WORDS: readonly string[] = [
  'يعني',
  'والله',
  'خلاص',
  'بقى',
  'طيب',
  'عاد',
  'كذا',
  'اللي',
  'عشان',
  'منشان',
  'وش',
];

function isQuestion(normalized: string): boolean {
  // «له عندي 2000» states a debt, but «كم له عندي» asks about one: only the opening decides.
  if (QUESTION_LOOKALIKE_STATEMENTS.some((phrase) => normalized.startsWith(phrase + ' '))) return false;
  const spoken = normalized.split(' ');
  let at = 0;
  while (at < spoken.length && FILLER_WORDS.includes(spoken[at]!)) at += 1;
  const first = spoken[at] ?? '';
  return QUESTION_WORDS.includes(first);
}

/** Explicit direction words for debts; a debt phrase with none of these is flagged as needing side confirmation. */
const EXPLICIT_DEBT_DIRECTION_WORDS: readonly string[] = [
  'على',
  'علي',
  'عليه',
  'عليها',
  'عليهم',
  'عليا',
  'علينا',
  'لي',
  'له',
  'لها',
  'لهم',
  'عنده',
  'عندي',
  'عند',
  'للمورد',
  'للعميل',
  'سلفت',
  'سلفنا',
  'سلفته',
  'سلفتها',
  'اقرضت',
  'اقرضته',
  'اقترضت',
  'استلفت',
  'استلفت من',
  'تسلفت',
  'تسلفت من',
  'اتسلفت',
  'اتسلفت من',
];

/** Clear income verbs (distinct from passive nouns) used to detect conflicting income+expense sentences. */
const STRONG_INCOME_VERBS: readonly string[] = [
  'قبضت',
  'قبضنا',
  'استلمت',
  'استلمنا',
  'حصلت',
  'حصلنا',
  'بعت',
  'بعنا',
  'وصلني',
  'حول لي',
  'حولوا لي',
  'كسبت',
  'ربحت',
];

/** Clear expense verbs used to detect conflicting income+expense sentences. */
const STRONG_EXPENSE_VERBS: readonly string[] = [
  'صرفت',
  'صرفنا',
  'شريت',
  'اشتريت',
  'اشترينا',
  'دفعت',
  'دفعنا',
];

interface IntentDecision {
  readonly kind: ParsedVoiceEntry['kind'];
  readonly debtSide: ParsedVoiceEntry['debtSide'];
  readonly conflicting: boolean;
  readonly ambiguousDebtSide: boolean;
}

/** Matches a verb phrase even when prefixed with an attached Arabic «و» conjunction («وصرفت», «ودفعت»). */
function hasVerbPhrase(normalized: string, phrase: string): boolean {
  if (isPhraseIn(normalized, phrase)) return true;
  if (!phrase.includes(' ')) {
    return normalized.split(' ').some((tok) => tok === 'و' + phrase);
  }
  return false;
}

function decideIntent(
  normalized: string,
  hasParty: boolean,
  hasAmount: boolean,
  rawCleaned: string,
): IntentDecision {
  interface Candidate {
    readonly kind: ParsedVoiceEntry['kind'];
    readonly debtSide: ParsedVoiceEntry['debtSide'];
    readonly tier: number;
    readonly weight: number;
    readonly order: number;
    readonly phrase: string;
  }
  // «كم باقي عند أحمد» is a question he would ask the app, not a movement to record.
  if (isQuestion(normalized)) {
    return { kind: null, debtSide: null, conflicting: false, ambiguousDebtSide: false };
  }

  // «له عندي ٢٠٠٠» — and his «ليه عندي ٢٠٠٠» — says the money sits with him: the party has it, so the merchant owes it.
  // The side comes from the preposition on the person and the «عندي» after it, never from the verb and never from the
  // word order, so «باقي له عندي ٥٠٠» reads exactly like «له عندي ٥٠٠ باقي». The sentence names no one, so it carries no
  // party: a guessed name here would put the row on the wrong person.
  // The shapes come from the one table the query layer reads too (lib/moneyShapes.ts), so «له عندي» cannot mean one
  // thing when he asks and another when he records.
  const partyHasItAtMe = PARTY_HAS_IT_SHAPES.some((shape) => isPhraseIn(normalized, shape));
  if (
    hasAmount &&
    (partyHasItAtMe || QUESTION_LOOKALIKE_STATEMENTS.some((phrase) => normalized.startsWith(phrase + ' ')))
  ) {
    return { kind: 'DEBT', debtSide: 'PAYABLE', conflicting: false, ambiguousDebtSide: false };
  }

  if (
    hasParty &&
    hasAmount &&
    (/(?:^|\s)ل[\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,}){0,2}\s+(?:عندي|عندى)(?=\s|$)/.test(normalized) ||
      /(?:^|\s)(?:عندي|عندى)\s+ل[\u0621-\u064A]{2,}/.test(normalized))
  ) {
    return { kind: 'DEBT', debtSide: 'PAYABLE', conflicting: false, ambiguousDebtSide: false };
  }

  // «جاب لي سالم ١٠٠٠» — his ruling, 31 December: «جاب لي ممكن تكون رد دين أو سدد أو مدخول». A person and an amount
  // with no settlement named is three ways at once, so the sheet asks instead of picking the collection. The collection
  // rule below still holds for the sentences that do name a settlement.
  const broughtToMe = BROUGHT_TO_ME_SHAPES.some((shape) => isPhraseIn(normalized, shape));
  const settlementNamed =
    /(?:^|\s)(?:سدد|سددت|سداد|صفيت|وفيت|رد\s+دين|دين|حساب|باقي|فاضل|منه|منها)(?=\s|$)/.test(normalized);
  if (broughtToMe && hasParty && hasAmount && !settlementNamed) {
    return { kind: null, debtSide: null, conflicting: false, ambiguousDebtSide: false };
  }

  // Money arriving from a person against a balance is a collection, never income: «دفع لي ٧٠٠» and «جاب لي ٥٠٠» were
  // being counted as sales, so the customer's balance never moved and the debt stayed open for ever.
  const collectionPhrase = COLLECTION_PHRASES.some((phrase) => isPhraseIn(normalized, phrase));
  const collectionByWordOrder =
    /(?:استلمت|قبضت|حصلت|جاني|جاب)\s+(?:[0-9\u0660-\u0669]+\s+)?(?:منه|منها)(?=\s|$)/.test(normalized) ||
    /(?:اعطاني|أعطاني|عطاني)\s+(?:[0-9\u0660-\u0669]+\s+)?(?:على|علي)\s+حساب(?:ه|ها)(?=\s|$)/.test(
      normalized,
    );
  if (collectionPhrase || collectionByWordOrder) {
    return { kind: 'PAYMENT', debtSide: 'RECEIVABLE', conflicting: false, ambiguousDebtSide: false };
  }
  // A hand-over plus a balance being settled is a payment: «استلمت من أبو بكر ١٠٠٠ على الحساب», «دفع باقي الدين ١٨٠٠»,
  // «سالم دفع ١٠٠٠ من اللي عليه». Without this the same sentence became income, or a new debt in the opposite direction.
  const saysBalance = DEBT_REFERENCE_PHRASES.some((phrase) => isPhraseIn(normalized, phrase));
  if (saysBalance && RECEIVE_VERBS.some((verb) => hasVerbPhrase(normalized, verb))) {
    return { kind: 'PAYMENT', debtSide: 'RECEIVABLE', conflicting: false, ambiguousDebtSide: false };
  }

  // Credit: goods handed over now and paid for later create a receivable or a payable, never cash. Twelve sentences of
  // the corpus were recording a credit sale as income and a purchase on account as an expense, so neither the customer
  // nor the supplier balance ever learned about the sale.
  const saysCredit = CREDIT_MARKERS.some((phrase) => isPhraseIn(normalized, phrase));
  const saysSupplier = SUPPLIER_PHRASES.some((phrase) => isPhraseIn(normalized, phrase));
  const saysSettlementVerb = /(?:^|\s)(?:دفعت|دفعنا|سددت|سددنا|صفيت|وفيت)(?=\s|$)/.test(normalized);
  if (hasAmount && saysSupplier && !hasParty && !saysSettlementVerb) {
    return { kind: 'DEBT', debtSide: 'PAYABLE', conflicting: false, ambiguousDebtSide: false };
  }
  if (saysCredit) {
    if (saysSupplier) {
      return { kind: 'DEBT', debtSide: 'PAYABLE', conflicting: false, ambiguousDebtSide: false };
    }
    if (PURCHASE_VERBS.some((verb) => hasVerbPhrase(normalized, verb))) {
      return { kind: 'DEBT', debtSide: 'PAYABLE', conflicting: false, ambiguousDebtSide: false };
    }
    return { kind: 'DEBT', debtSide: 'RECEIVABLE', conflicting: false, ambiguousDebtSide: false };
  }

  // Goods that left the shop without money: «ساليم أخد بضاعة بـ ٢٥٠٠» is a receivable, not a purchase the merchant made.
  // Read as an expense it took money out of the drawer that never left it.
  if (
    hasParty &&
    hasAmount &&
    /(?:^|\s)(?:اخد|أخذ|اخذ|خد|خذ)\s+(?:مني\s+)?(?:بضاعه|بضاعة|بضائع|شي)(?=\s|$)/.test(normalized)
  ) {
    return { kind: 'DEBT', debtSide: 'RECEIVABLE', conflicting: false, ambiguousDebtSide: false };
  }

  // «أدّالي سالم ١٥٠٠» is his dialect for Salem owing him the money, not for money in his hand.
  if (hasParty && hasAmount && /(?:^|\s)(?:ادالي|ادالى|أدالي|أدالى)(?=\s|$)/.test(normalized)) {
    return { kind: 'DEBT', debtSide: 'RECEIVABLE', conflicting: false, ambiguousDebtSide: false };
  }

  // «دفعت ٥٠٠ لسالم» / «دفعت لأبو بكر ١٢٠٠ بضاعة» is genuinely two-way: money spent at his shop, or a settlement of what
  // the merchant owes him. The sheet opened as an expense with the party preset, so one tap wrote the wrong thing.
  if (
    hasAmount &&
    hasParty &&
    /(?:^|\s)(?:دفعت|دفعنا|دفع)\s+(?:[0-9\u0660-\u0669]+\s+)?ل[\u0621-\u064A]{2,}/.test(normalized) &&
    !/(?:^|\s)لل(?:عميل|مورد|زبون|بائع)(?=\s|$)/.test(normalized)
  ) {
    // «دفعت لسالم ٥٠٠» is two-way — money spent at his shop, or a settlement of what the merchant owes him — and the
    // merchant answered that it must stay a question rather than a guess: the sheet asks for the type.
    return { kind: null, debtSide: null, conflicting: false, ambiguousDebtSide: false };
  }

  // «دفع لي سالم 2000» / «حول لي خالد 3000» / «سالم أدى لي 5000»: a named person paying the merchant is a payment
  // received, not a plain income. The name is already found; without this the verb lost to an income cue and the money
  // was counted as sales instead of a settlement.
  if (
    hasParty &&
    /(?:^|\s)(?:دفع|سدد|حول|عطاني|أعطاني|اعطاني|وصلني|أرسل|ارسل|أدى|ادى|أدا|ادا)\s+(?:لي|لى)\s+/.test(
      normalized,
    )
  ) {
    return { kind: 'PAYMENT', debtSide: 'RECEIVABLE', conflicting: false, ambiguousDebtSide: false };
  }

  // «على حساب سالم 5000» puts the figure on Salem's account: he owes it. «على حسابي 5000» puts it on the merchant's
  // own account, which is the opposite side. Both are words in the sentence, so neither is a guess.
  if (hasAmount && /(?:^|\s)على\s+حسابي(?=\s|$)/.test(normalized)) {
    return { kind: 'DEBT', debtSide: 'PAYABLE', conflicting: false, ambiguousDebtSide: false };
  }
  if (hasParty && hasAmount && /(?:^|\s)على\s+حساب\s+/.test(normalized)) {
    return { kind: 'DEBT', debtSide: 'RECEIVABLE', conflicting: false, ambiguousDebtSide: false };
  }

  // «سجل 450 بقالة على خال راشد»: the verb records the figure, and «على <name>» puts it on that person's account.
  if (
    hasParty &&
    hasAmount &&
    /(?:^|\s)(?:سجل|سجلنا|حط|حطينا)\s/.test(normalized) &&
    /(?:^|\s)(?:على|علي)\s+/.test(normalized)
  ) {
    return { kind: 'DEBT', debtSide: 'RECEIVABLE', conflicting: false, ambiguousDebtSide: false };
  }

  // «مدين» on its own does not say which way the money sits, and guessing the side is the one mistake that puts a
  // balance on the wrong person. «مدين لأبو بكر» is on him; «مدين لي» is the other way; a bare «مدين» stays open.
  if (hasAmount && /(?:^|\s)مدين(?=\s|$)/.test(normalized)) {
    if (/(?:^|\s)مدين\s+(?:لي|لنا|عندي|عندنا)(?=\s|$)/.test(normalized)) {
      return { kind: 'DEBT', debtSide: 'RECEIVABLE', conflicting: false, ambiguousDebtSide: false };
    }
    if (/(?:^|\s)(?:انا\s+|احنا\s+)?مدين\s+ل[\u0621-\u064A]/.test(normalized)) {
      return { kind: 'DEBT', debtSide: 'PAYABLE', conflicting: false, ambiguousDebtSide: false };
    }
  }

  const candidates: Candidate[] = [];

  VOICE_INTENTS.forEach((intent, order) => {
    const tier = intent.kind === 'PAYMENT' || intent.kind === 'DEBT' ? 0 : 1;
    for (const phrase of intent.phrases) {
      if (phrase.requiresParty === true && !hasParty) continue;
      if (!isPhraseIn(normalized, phrase.text)) continue;
      candidates.push({
        kind: intent.kind,
        debtSide: intent.debtSide ?? null,
        tier,
        weight: phraseWeight(phrase.text),
        order,
        phrase: phrase.text,
      });
    }
  });

  if (hasParty) {
    for (const phrase of PAYMENT_WITH_PARTY) {
      if (!isPhraseIn(normalized, phrase.text)) continue;
      candidates.push({
        kind: 'PAYMENT',
        debtSide: null,
        tier: 0,
        weight: phraseWeight(phrase.text),
        order: -1,
        phrase: phrase.text,
      });
    }
  }

  // Detect conflicting income + expense verbs in the same sentence (e.g., «بعت بضاعة 5000 وصرفت 500 بنزين»).
  const hasStrongIncome = STRONG_INCOME_VERBS.some((v) => hasVerbPhrase(normalized, v));
  const hasStrongExpense = STRONG_EXPENSE_VERBS.some((v) => hasVerbPhrase(normalized, v));
  const conflictingCash = hasStrongIncome && hasStrongExpense;

  // Detect conflicting debt sides (e.g., both «لي عنده» and «دين علي»).
  const hasReceivableCue = candidates.some(
    (c) => c.kind === 'DEBT' && c.debtSide === 'RECEIVABLE' && c.weight >= 2,
  );
  const hasPayableCue = candidates.some(
    (c) => c.kind === 'DEBT' && c.debtSide === 'PAYABLE' && c.weight >= 2,
  );
  const conflictingDebt = hasReceivableCue && hasPayableCue;

  const handover = decideHandover(normalized);
  // A hand-over verb with no other kind around it is the whole answer, and a bare one is no answer at all.
  if (handover !== null) {
    return {
      kind: handover.kind,
      debtSide: handover.debtSide,
      conflicting: conflictingCash || conflictingDebt,
      ambiguousDebtSide: false,
    };
  }
  if (candidates.length === 0) {
    // Natural colloquial debt & payment patterns when BOTH a person and an amount are present
    // (requiring an amount ensures casual remarks like «أحمد عنده بضاعة» or «خالد عنده فلوس» stay undecided).
    if (hasParty && hasAmount) {
      // «عندي لأحمد 20 ألف» / «لأحمد عندي 20 ألف» -> merchant owes the named party (PAYABLE).
      // «عندي لأحمد 20 ألف» says the merchant owes him. A bare «لأبو بكر ٩٠٠» says only a name and a figure: the side is
      // not in the sentence, so it is left for the sheet to ask rather than guessed.
      const owedByMerchantWithLi = /(?:^|\s)(?:عندي|عندى)\s+ل[\u0621-\u064A]{2,}/.test(normalized);
      // «لأبو بكر ٩٠٠» / «لأحمد 20 ألف»: a name, a preposition and a figure with no direction. The sheet opens as a debt
      // and asks which side, because the sentence does not say it.
      if (
        /^\s*ل[\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?\s+(?:\d|[\u0660-\u0669]|الف|الفين|مليون|مئه|مائه|ميه|عشر|عشرين|ثلاثين|اربعين|خمسين|ستين|سبعين|ثمانين|تسعين|خمس|ست|سبع|ثمان|تسع|ثلاث|اربع)/.test(
          normalized,
        )
      ) {
        // The sheet opens on the debt side and asks which way: the sentence gives a name and a figure, not a direction.
        return { kind: 'DEBT', debtSide: 'PAYABLE', conflicting: false, ambiguousDebtSide: true };
      }
      if (owedByMerchantWithLi) {
        return { kind: 'DEBT', debtSide: 'PAYABLE', conflicting: false, ambiguousDebtSide: false };
      }

      // «أحمد له 20 ألف جنيه» (without «عندي» which has its own corpus entry) -> merchant owes Ahmad (PAYABLE).
      if (/(?:^|\s)[\u0621-\u064A]{2,}\s+(?:له|لها)(?=\s|$)/.test(normalized)) {
        return { kind: 'DEBT', debtSide: 'PAYABLE', conflicting: false, ambiguousDebtSide: false };
      }

      // Third-person customer payment: «أحمد دفع 20 ألف» / «دفع أحمد 20 ألف» / «حول أحمد 20 ألف».
      if (isPhraseIn(normalized, 'دفع') || isPhraseIn(normalized, 'حول')) {
        return { kind: 'PAYMENT', debtSide: 'RECEIVABLE', conflicting: false, ambiguousDebtSide: false };
      }

      // Debt held by / owed by the named person:
      // «عندي أحمد 20 ألف» (common ASR for «عند أحمد»), «أحمد عنده 20 ألف», «عنده أحمد 20 ألف»,
      // «على أحمد 20 ألف», «علي أحمد 20 ألف», «مع أحمد 20 ألف», «أحمد معاه 20 ألف», «أخذ أحمد 20 ألف».
      // «على أحمد 20 ألف» / «علي أحمد 20 ألف» — only treat على/علي as the preposition when followed by
      // an Arabic name word (not digits, spoken numbers, or currencies), so «علي 20000 جنيه» is handled
      // as shorthand «<Name> <Amount>» with ambiguousDebtSide confirmation.
      const prepositionAlaBeforeName =
        /(?:^|\s)(?:على|علي)\s+(?!(?:ريال|ريالات|جنيه|جنيهات|جنية|دولار|دولارات|درهم|دراهم|دينار|دنانير|يورو|الف|الفين|الاف|مليون|مليونين|ملايين|مئه|مائه|ميه|مئتين|ميتين|عشر|عشرة|عشره|عشرين|ثلاثين|اربعين|خمسين|ستين|سبعين|ثمانين|تسعين|نص|نصف|ربع|ثلاث|ثلاثة|ثلاثه|اربع|اربعة|اربعه|خمس|خمسة|خمسه|ست|ستة|سته|سبع|سبعة|سبعه|ثمان|ثمانية|ثمانيه|تسع|تسعة|تسعه)(?=\s|$))[\u0621-\u064A]{2,}/.test(
          normalized,
        );
      const receivablePossessive =
        isPhraseIn(normalized, 'عندي') ||
        isPhraseIn(normalized, 'عندى') ||
        isPhraseIn(normalized, 'عنده') ||
        isPhraseIn(normalized, 'عندها') ||
        prepositionAlaBeforeName ||
        isPhraseIn(normalized, 'مع') ||
        isPhraseIn(normalized, 'معاه') ||
        isPhraseIn(normalized, 'معاها') ||
        isPhraseIn(normalized, 'معه') ||
        isPhraseIn(normalized, 'اخذ') ||
        isPhraseIn(normalized, 'خد');
      if (receivablePossessive) {
        return { kind: 'DEBT', debtSide: 'RECEIVABLE', conflicting: false, ambiguousDebtSide: false };
      }

      // Shorthand «<Name> <Amount> [currency]» with no verb at all (e.g. «علي 20000 جنيه» or «أحمد 20000 جنيه»
      // when the microphone clipped «عند»): ALWAYS open the Debt sheet (never Expense!) and prompt to verify side.
      // A bare «<name> <amount>» with no verb is genuinely two-way: he took money from me, or he paid me. Deciding a
      // side here is the guess that changes a balance, so the parse says nothing and the screen asks which direction.
      const hasAnyHandover =
        HANDOVER_OUT.some((p) => isPhraseIn(normalized, p)) ||
        HANDOVER_TO_ME.some((p) => isPhraseIn(normalized, p));
      if (!hasAnyHandover) {
        return { kind: null, debtSide: null, conflicting: false, ambiguousDebtSide: false };
      }
    }

    // Explicit «عليّ 20000 جنيه» with shadda (meaning «I owe 20,000», no person named) -> DEBT PAYABLE.
    if (hasAmount && /^\s*علي\u0651/.test(rawCleaned)) {
      return { kind: 'DEBT', debtSide: 'PAYABLE', conflicting: false, ambiguousDebtSide: false };
    }

    return { kind: null, debtSide: null, conflicting: false, ambiguousDebtSide: false };
  }

  candidates.sort((a, b) => a.tier - b.tier || b.weight - a.weight || a.order - b.order);
  const winner = candidates[0]!;

  // Paying a utility/rent bill («سددت فاتورة الكهرباء 5000», «سددت الإيجار 50000») with no person and no «دين»
  // is a regular cashbook EXPENSE rather than a debt settlement.
  const isBillPayment =
    winner.kind === 'PAYMENT' &&
    !hasParty &&
    !DEBT_CONTEXT.some((w) => isPhraseIn(normalized, w)) &&
    BILL_EXPENSE_WORDS.some((w) => isPhraseIn(normalized, w));
  if (isBillPayment) {
    return {
      kind: 'EXPENSE',
      debtSide: null,
      conflicting: conflictingCash,
      ambiguousDebtSide: false,
    };
  }

  // A payment keeps the direction the sentence gives it, and a plain payment is money received.
  let debtSide: ParsedVoiceEntry['debtSide'] = winner.debtSide;
  if (winner.kind === 'PAYMENT') {
    const outgoingToSomeone =
      isPhraseIn(normalized, 'للمورد') ||
      isPhraseIn(normalized, 'عليه لي') ||
      (/(?:^|\s)(?:سددت|سددنا|صفيت|وفيت)\s+(?:له|لها|لهم|ل[\u0621-\u064A]{2,})/.test(normalized) &&
        !isPhraseIn(normalized, 'من'));
    debtSide = outgoingToSomeone ? 'PAYABLE' : 'RECEIVABLE';
  }

  // «أحمد عليه 20 ألف جنيه» names the debtor directly before «عليه» (unlike bare «عليه 900» = «عليّ»), so it is RECEIVABLE.
  if (
    winner.kind === 'DEBT' &&
    debtSide === 'PAYABLE' &&
    hasParty &&
    hasAmount &&
    !isPhraseIn(normalized, 'للمورد') &&
    !isPhraseIn(normalized, 'علينا') &&
    !isPhraseIn(normalized, 'عليا') &&
    /(?:^|\s)[\u0621-\u064A]{2,}\s+(?:عليه|عليها)(?=\s|$)/.test(normalized) &&
    !/(?:^|\s)(?:دين|باقي|فاضل|مبلغ)\s+(?:عليه|عليها)(?=\s|$)/.test(
      // «باقي عليه» with no name before it is the merchant's own balance; with a name before it, the name is the debtor
      // («الحاج أحمد ٢٠٠٠ باقي عليه»), so the exclusion must not fire on the named form.
      normalized.replace(
        /(?:^|\s)[\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?\s+(?=باقي\s+(?:عليه|عليها))/,
        ' ',
      ),
    )
  ) {
    debtSide = 'RECEIVABLE';
  }

  // «الحاج أحمد ٢٠٠٠ باقي عليه»: a named person with a remainder on him is the debtor, so the side is receivable even
  // though «عليه» alone would say the merchant owes. A supplier or creditor marker says the opposite: «للمورد ٥٠٠٠ باقي
  // عليه» is money the merchant still owes him, and reading it as receivable would tell him a supplier owes him money.
  const creditorMarker = /(?:^|\s)(?:للمورد|للموردين|للموزع|للتاجر|للمصنع|للمحل)(?=\s|$)/.test(normalized);
  if (
    winner.kind === 'DEBT' &&
    debtSide === 'PAYABLE' &&
    hasParty &&
    hasAmount &&
    !creditorMarker &&
    /(?:^|\s)(?:باقي|فاضل|المتبقي)\s+(?:عليه|عليها)(?=\s|$)/.test(normalized)
  ) {
    debtSide = 'RECEIVABLE';
  }

  const ambiguousDebtSide =
    winner.kind === 'DEBT' && !EXPLICIT_DEBT_DIRECTION_WORDS.some((w) => isPhraseIn(normalized, w));

  return {
    kind: winner.kind,
    debtSide,
    conflicting: conflictingCash || conflictingDebt,
    ambiguousDebtSide,
  };
}

/**
 * Local deterministic Arabic parser that extracts structured fields from spoken text.
 * Never auto-saves: callers populate form fields so the user verifies and confirms.
 */
export function parseArabicVoiceEntry(rawText: string, options?: ParseVoiceOptions): ParsedVoiceEntry {
  const cleaned = rawText.trim().replace(/\s+/g, ' ');
  // The digits are read first: «٥٠٠» is five hundred, and the lexicon only speaks ASCII digits.
  const normalized = normalizeSpeech(normalizeAmountDigits(cleaned));
  const question = isQuestion(normalized);

  const knownParty = findKnownParty(normalized, options?.knownParties);
  const ambiguousParty = knownParty.ambiguous;
  const partyName = ambiguousParty
    ? null
    : withoutVerbName(findParty(cleaned, normalized, options?.knownParties));
  // A day said as a calendar date («أول الشهر», «من يوم الخميس») cannot be turned into an offset here, and recording it
  // as today would quietly put the money on the wrong day.
  const vaguePeriod = VAGUE_PERIOD_WORDS.some((phrase) => isPhraseIn(normalized, phrase));
  // Two people in one sentence, each with their own figure: two rows, and the sheet must not pick one of them. The
  // names are carried out in the reason list so the screen can say both rather than choosing.
  const clauseParties = [
    ...new Set(
      cleaned
        .split(/\s+و/)
        .map((clause) => withoutVerbName(findParty(clause, normalizeSpeech(clause), options?.knownParties)))
        .filter((name): name is string => name !== null && name !== ''),
    ),
  ];
  const multipleParties = clauseParties.length > 1;

  // The sentence names a currency, and the book is kept in another one. Nothing here converts: the merchant confirms.
  const spokenCurrency = findCurrency(normalized);
  const bookCurrency = (options?.bookCurrency ?? '').trim().toUpperCase();
  const currencyMismatch =
    spokenCurrency !== null && bookCurrency !== '' && spokenCurrency.toUpperCase() !== bookCurrency;
  const amounts = scanAmounts(normalized, cleaned);
  const amountText = amounts.primary;
  const decided = decideIntent(
    normalized,
    partyName !== null || ambiguousParty,
    amountText !== null,
    cleaned,
  );

  // A verb with no figure and no one named records nothing, and a thing with no verb and no figure is not a purchase.
  const movement = decided.kind === 'EXPENSE' || decided.kind === 'PAYMENT';
  // A verb with nothing after it is a sentence that stopped early; a noun on its own («فاتورة») still says what it is.
  const saidVerb =
    EXPENSE_VERBS.some((verb) => isPhraseIn(normalized, verb)) ||
    isPhraseIn(normalized, 'سددت') ||
    isPhraseIn(normalized, 'سددنا');
  // A spend verb with no figure still says what it is, so the kind survives and the screen asks for the amount; nothing
  // is recorded until he gives it. A payment with no figure stays undecided: «دفعت» alone does not say which side.
  // «دفعت» is the verb itself, not the thing bought: a bare «دفعت» still names nothing, while «دفعت بنزين» does.
  const saysThing =
    THING_WORDS.some((word) => word !== 'دفعت' && isPhraseIn(normalized, word)) ||
    VOICE_CATEGORIES.some((entry) => entry.phrases.some((phrase) => isPhraseIn(normalized, phrase)));
  const bare =
    movement &&
    saidVerb &&
    amountText === null &&
    (decided.kind === 'PAYMENT' || amounts.isPartial || !saysThing);
  // Goods that belong to someone else are not this merchant's purchase: «أحمد عنده بضاعة» records nothing, while a
  // bare «فاتورة» still says which category it is.
  const saysSomeone =
    partyName !== null ||
    ['عنده', 'عندها', 'معاه', 'معاها', 'حق'].some((word) => isPhraseIn(normalized, word));
  const thingOnly =
    decided.kind === 'EXPENSE' &&
    amountText === null &&
    saysSomeone &&
    !EXPENSE_VERBS.some((verb) => isPhraseIn(normalized, verb));

  // A partial/percentage sentence («دفعت نص المبلغ لأحمد», «دفعت 50% من الفاتورة») never silently commits a kind.
  const kind = bare || thingOnly || amounts.isPartial ? null : decided.kind;
  // Two figures with no kind decided, or two figures on a debt/payment: committing the first one is a wrong figure.
  // A debt or payment with two figures and two people is two rows, and the splitter refuses it on purpose, so the
  // sheet must ask which figure rather than record the first one as if it were the whole sentence.
  const twoFiguresNeedAsking =
    amounts.all.length > 1 && (kind === null || kind === 'DEBT' || kind === 'PAYMENT');
  const finalAmount = twoFiguresNeedAsking ? null : amountText;
  const debtSide = kind === null ? null : decided.debtSide;

  const ambiguityReasons: VoiceAmbiguityReason[] = [];
  if (question) ambiguityReasons.push('is-question');
  if (amounts.isPartial) ambiguityReasons.push('partial-amount');
  if (!question && kind === null) ambiguityReasons.push('missing-kind');
  if (!question && finalAmount === null) ambiguityReasons.push('missing-amount');
  if (amounts.all.length > 1) ambiguityReasons.push('multiple-amounts');
  if (decided.conflicting) ambiguityReasons.push('conflicting-intents');
  if (kind === 'DEBT' && decided.ambiguousDebtSide) ambiguityReasons.push('ambiguous-debt-side');
  if (ambiguousParty) ambiguityReasons.push('ambiguous-party');
  if (vaguePeriod) ambiguityReasons.push('vague-period');
  if (currencyMismatch) ambiguityReasons.push('currency-mismatch');
  if (multipleParties) ambiguityReasons.push('multiple-parties');

  const confidence: VoiceConfidence =
    question ||
    kind === null ||
    decided.conflicting ||
    amounts.all.length > 1 ||
    amounts.isPartial ||
    ambiguousParty ||
    vaguePeriod ||
    currencyMismatch ||
    multipleParties
      ? 'low'
      : finalAmount === null || (kind === 'DEBT' && decided.ambiguousDebtSide)
        ? 'medium'
        : 'high';

  const resolvedCategory = findCategory(normalized);
  const resolvedParty = multipleParties ? null : partyName;
  // Verbs that can mean a personal expense, a loan, or a settlement when directed at a person without a category
  const hasAmbiguousPartyVerb =
    /(?:^|\s)(?:جبت|جبنا|وديت|ودينا|عطيت|أعطيت|اعطيت|عطينا|أعطينا|اعطينا|أديت|اديت|أدينا|ادينا|دفعت|دفعنا|حاسبت|حاسبنا|شحنت|شحنا|اشتريت|اشترينا|شريت|شرينا|حولت|حولنا|أرسلت|ارسلت|أرسلنا|ارسلنا|بعت|بعتت|بعثت|بعثنا|طرشت|طرشنا|سلمت|سلمنا|ناولت|ناولنا|حطيت|حطينا|صفيت|صفينا|رديت|ردينا|رجعت|رجعنا)(?=\s|$)/.test(
      normalized,
    );
  const hasExplicitKindCue =
    /(?:^|\s)(?:مصروف|مصاريف|صدقة|زكاة|هدية|مساعدة|إكرامية|اكرامية|بخشيش|سلفة|دين|قرض|سداد|تسديد|مقاضي|بقالة|أكل|اكل|دوا|دواء|علاج|فواتير|فاتورة|إيجار|ايجار|بنزين|مواصلات)(?=\s|$)/.test(
      normalized,
    );
  const keepKindOpen =
    !question &&
    kind === 'EXPENSE' &&
    resolvedParty !== null &&
    resolvedCategory === null &&
    finalAmount !== null &&
    hasAmbiguousPartyVerb &&
    !hasExplicitKindCue;
  const finalKind = keepKindOpen ? null : kind;
  const finalDebtSide = keepKindOpen ? null : debtSide;
  const finalReasons =
    keepKindOpen && !ambiguityReasons.includes('missing-kind')
      ? [...ambiguityReasons, 'missing-kind' as const]
      : ambiguityReasons;
  const finalConfidence: VoiceConfidence = keepKindOpen ? 'low' : confidence;

  return {
    rawText: cleaned,
    kind: finalKind,
    debtSide: finalDebtSide,
    amountText: finalAmount,
    currency: spokenCurrency,
    category: resolvedCategory,
    partyName: resolvedParty,
    note: cleaned,
    method: findMethod(normalized),
    dateOffsetDays: findDateOffset(normalized),
    dateWasSaid: findDateWasSaid(normalized),
    isQuestion: question,
    detectedAmounts: amounts.all,
    confidence: finalConfidence,
    ambiguityReasons: finalReasons,
  };
}
