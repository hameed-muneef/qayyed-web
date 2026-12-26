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
import { defineStore } from './storage';
import {
  DEBT_CONTEXT,
  HALF_WORDS,
  HANDOVER_OUT,
  HANDOVER_TO_ME,
  SETTLEMENT_CONTEXT,
  SMALL_NUMBERS,
  THING_WORDS,
  PARTY_STOP_WORDS,
  PARTIAL_WORDS,
  EXPENSE_VERBS,
  PAYMENT_WITH_PARTY,
  THOUSAND_WORDS,
  VOICE_CATEGORIES,
  VOICE_CURRENCIES,
  VOICE_INTENTS,
  VOICE_SCALES,
  isPhraseIn,
  normalizeSpeech,
  phraseWeight,
} from './voiceLexicon';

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
}

export function setVoicePreferOffline(preferOffline: boolean): void {
  const current = voiceConfigStore.get();
  voiceConfigStore.set({ ...current, preferOffline, updatedAt: Date.now() });
}

export interface KeyTestResult {
  readonly ok: boolean;
  readonly message: string;
}

/** Validates a Groq API key directly against Groq's /models endpoint with a 3-second timeout. */
export async function testGroqApiKey(rawKey: string): Promise<KeyTestResult> {
  const key = rawKey.trim();
  if (key === '') return { ok: false, message: 'أدخل مفتاح Groq API أولاً.' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, message: 'لا يوجد اتصال بالإنترنت حالياً لاختبار المفتاح.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_000);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + key },
      signal: controller.signal,
    });
    if (res.ok) {
      return { ok: true, message: 'المفتاح جاهز: يُستخدم لفهم الجمل التي لا يفهمها القاموس.' };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: 'المفتاح غير صحيح أو منتهي الصلاحية. التطبيق يعمل بلا مفتاح.' };
    }
    if (res.status === 429) {
      return {
        ok: false,
        message: 'حصة Groq المجانية انتهت لهذا اليوم (100 طلب). التطبيق يعمل بلا مفتاح.',
      };
    }
    return { ok: false, message: 'تعذّر التحقق من المفتاح حالياً (رمز ' + String(res.status) + ').' };
  } catch {
    return { ok: false, message: 'انتهت مهلة الاتصال (3 ثوانٍ) أو تعذّر الوصول إلى Groq.' };
  } finally {
    clearTimeout(timer);
  }
}

/** Layer 1: Sends audio directly from browser/device to Groq Whisper Turbo with strict 3s timeout. */
export async function transcribeWithGroq(audioBlob: Blob, apiKey: string): Promise<string | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_000);
  try {
    const ext = audioBlob.type.includes('mp4') ? 'm4a' : audioBlob.type.includes('ogg') ? 'ogg' : 'webm';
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
}

/**
 * The phone's own recognizer, through the Capacitor plugin: it asks for the microphone once, listens in Arabic,
 * and returns the words. No key, no server of ours.
 */
export async function startNativeSpeechRecognition(): Promise<NativeSpeechResult> {
  try {
    const status = await NativeSpeechRecognition.checkPermissions();
    if (status.speechRecognition !== 'granted') {
      const asked = await NativeSpeechRecognition.requestPermissions();
      if (asked.speechRecognition !== 'granted')
        return { ok: false, reason: VOICE_PERMISSION_REFUSED_MESSAGE };
    }
    const available = await NativeSpeechRecognition.available();
    if (!available.available) return { ok: false, reason: VOICE_NO_SERVICE_MESSAGE };
    const result = await NativeSpeechRecognition.start({
      language: 'ar-SA',
      maxResults: 1,
      partialResults: false,
      popup: false,
      prompt: 'تحدث الآن…',
    });
    const text = result.matches?.[0]?.trim() ?? '';
    if (text === '') return { ok: false, reason: VOICE_NO_SERVICE_MESSAGE };
    return { ok: true, text };
  } catch {
    return { ok: false, reason: VOICE_NO_SERVICE_MESSAGE };
  }
}

/** Stops the phone's recognizer while it is listening. */
export async function stopNativeSpeechRecognition(): Promise<void> {
  try {
    await NativeSpeechRecognition.stop();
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
export function startSystemSpeechRecognition(preferOffline: boolean): SystemSpeechHandle {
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
      recognition.lang = 'ar-SA';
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

export interface ParsedVoiceEntry {
  readonly rawText: string;
  readonly kind: 'INCOME' | 'EXPENSE' | 'DEBT' | 'PAYMENT' | null;
  readonly debtSide: 'RECEIVABLE' | 'PAYABLE' | null;
  readonly amountText: string | null;
  readonly currency: string | null;
  readonly category: string | null;
  readonly partyName: string | null;
  readonly note: string;
}

/**
 * The figure the sentence states, if it states one. A percentage and a half are not figures to record, and a sentence
 * that only says «جزء» or «نص» leaves the amount for the merchant to type.
 */
function amountOf(normalized: string, raw: string): string | null {
  if (/[%٪]/.test(raw) || isPhraseIn(normalized, 'بالميه') || isPhraseIn(normalized, 'في الميه')) {
    return null;
  }
  const partial = PARTIAL_WORDS.some((word) => isPhraseIn(normalized, word));
  const amount = extractSpokenAmount(normalized);
  if (partial && amount === null) return null;
  return amount;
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

/**
 * A name after «من»، «على»، «عند»، «للعميل» or «للمورد», two words at most, never a currency or a stop word.
 * Read from the sentence as it was said, so the name keeps its spelling when it lands in the form.
 */
function findParty(cleaned: string): string | null {
  const match = cleaned.match(
    /(?:للعميل|للمورد|العميل|المورد|على|عند|من)\s+([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)/,
  );
  if (match?.[1] === undefined) return null;
  const words: string[] = [];
  for (const word of match[1].split(' ')) {
    // A currency, an amount word or a stop word ends the name: «دين على أحمد ألفين ريال» names أحمد, not «أحمد ألفين».
    if (isNotAName(word)) break;
    // «من العميل سالم» names سالم; the marker word in front of it is not part of the name.
    if (words.length === 0 && NAME_MARKER_WORDS.includes(normalizeSpeech(word))) continue;
    words.push(word);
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
];

/** Words that can follow a marker without being part of a name. */
function isNotAName(word: string): boolean {
  const normalized = normalizeSpeech(word);
  if (PARTY_STOP_WORDS.includes(normalized)) return true;
  if (THOUSAND_WORDS.includes(normalized)) return true;
  if (HALF_WORDS.includes(normalized)) return true;
  if (VOICE_SCALES.some((scale) => scale.phrases.includes(normalized))) return true;
  return VOICE_CURRENCIES.some((entry) => entry.phrases.includes(normalized));
}

function extractSpokenAmount(normalized: string): string | null {
  // 1) Digits with a multiplier: «50 ألف», «2.5 الف».
  const withThousand = normalized.match(/(\d+(?:\.\d+)?)\s*(?:الف|الاف)/);
  if (withThousand?.[1] !== undefined) {
    const base = Number(withThousand[1]);
    if (Number.isFinite(base) && base > 0) return String(Math.round(base * 1000));
  }
  // 2) Plain digits, including a grouped «15,000».
  const numeric = normalized.match(/\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,3})?)\b/);
  if (numeric?.[1] !== undefined) return numeric[1].replace(/,/g, '');
  // 3) A spoken tens or hundreds word before ألف multiplies it: «خمسين ألف» is fifty thousand, not one.
  for (const scale of VOICE_SCALES) {
    for (const phrase of scale.phrases) {
      if (new RegExp(phrase + '\\s*(?:الف|الاف)').test(normalized)) return String(scale.value * 1000);
    }
  }
  // 3b) A small number word before آلاف multiplies it: «خمسة آلاف» is five thousand.
  for (const small of SMALL_NUMBERS) {
    for (const phrase of small.phrases) {
      if (new RegExp(phrase + '\\s*(?:الف|الاف)').test(normalized)) return String(small.value * 1000);
    }
  }
  // 4) «نص ألف» is five hundred, and «ألفين» is two thousand.
  for (const half of HALF_WORDS) {
    if (new RegExp(half + '\\s*(?:الف|الاف)').test(normalized)) return '500';
  }
  if (THOUSAND_WORDS.some((word) => word === 'الفين') && /(?:الفين)/.test(normalized)) return '2000';
  // 5) The remaining spoken quantities, largest first so «مئتين» is not read as «مئه».
  for (const scale of VOICE_SCALES) {
    if (scale.phrases.some((phrase) => isPhraseIn(normalized, phrase))) return String(scale.value);
  }
  return null;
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
  return null;
}

/**
 * Reads the kind and the direction from the lexicon. A payment or a debt always beats an income or an expense,
 * even when the other phrase is longer, because «اديت له دين» is a debt and not a hand-out; within the same tier
 * the longer phrase wins, so «له عند» beats «عند».
 */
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

function decideIntent(
  normalized: string,
  hasParty: boolean,
): { readonly kind: ParsedVoiceEntry['kind']; readonly debtSide: ParsedVoiceEntry['debtSide'] } {
  interface Candidate {
    readonly kind: ParsedVoiceEntry['kind'];
    readonly debtSide: ParsedVoiceEntry['debtSide'];
    readonly tier: number;
    readonly weight: number;
    readonly order: number;
  }
  // «كم باقي عند أحمد» is a question he would ask the app, not a movement to record.
  if (isQuestion(normalized)) return { kind: null, debtSide: null };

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
      });
    }
  }

  const handover = decideHandover(normalized);
  // A hand-over verb with no other kind around it is the whole answer, and a bare one is no answer at all.
  if (handover !== null) return handover;
  if (candidates.length === 0) return { kind: null, debtSide: null };

  candidates.sort((a, b) => a.tier - b.tier || b.weight - a.weight || a.order - b.order);
  const winner = candidates[0]!;
  // A payment keeps the direction the sentence gives it, and a plain payment is money received.
  const debtSide =
    winner.kind === 'PAYMENT'
      ? isPhraseIn(normalized, 'للمورد') || isPhraseIn(normalized, 'عليه لي')
        ? 'PAYABLE'
        : 'RECEIVABLE'
      : winner.debtSide;
  return { kind: winner.kind, debtSide };
}

/**
 * Local deterministic Arabic parser that extracts structured fields from spoken text.
 * Never auto-saves: callers populate form fields so the user verifies and confirms.
 */
export function parseArabicVoiceEntry(rawText: string): ParsedVoiceEntry {
  const cleaned = rawText.trim().replace(/\s+/g, ' ');
  // The digits are read first: «٥٠٠» is five hundred, and the lexicon only speaks ASCII digits.
  const normalized = normalizeSpeech(normalizeAmountDigits(cleaned));

  const partyName = findParty(cleaned);
  const decided = decideIntent(normalized, partyName !== null);
  const amountText = amountOf(normalized, cleaned);

  // A verb with no figure and no one named records nothing, and a thing with no verb and no figure is not a purchase.
  const movement = decided.kind === 'EXPENSE' || decided.kind === 'PAYMENT';
  // A verb with nothing after it is a sentence that stopped early; a noun on its own («فاتورة») still says what it is.
  const saidVerb =
    EXPENSE_VERBS.some((verb) => isPhraseIn(normalized, verb)) ||
    isPhraseIn(normalized, 'سددت') ||
    isPhraseIn(normalized, 'سددنا');
  const bare = movement && saidVerb && amountText === null && partyName === null;
  // Goods that belong to someone else are not this merchant's purchase: «أحمد عنده بضاعة» records nothing.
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
  const kind = bare || thingOnly ? null : decided.kind;
  const debtSide = kind === null ? null : decided.debtSide;

  return {
    rawText: cleaned,
    kind,
    debtSide,
    amountText,
    currency: findCurrency(normalized),
    category: findCategory(normalized),
    partyName,
    note: cleaned,
  };
}
