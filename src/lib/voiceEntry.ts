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
      return { ok: true, message: 'المفتاح صالح ومتصل بخدمة Groq بنجاح.' };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: 'المفتاح غير صحيح أو منتهي الصلاحية.' };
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
 * Which engine the button reaches for. A saved Groq key wins everywhere, as it always did; inside the Android
 * app the phone's own recognizer comes next, because the WebView has no Web Speech API; the browser's recognizer
 * is last, and with none of them the button says where to go instead of failing silently.
 */
export function chooseVoiceEngine(input: {
  readonly hasKey: boolean;
  readonly preferOffline: boolean;
  readonly online: boolean;
  readonly native: boolean;
  readonly browserSupported: boolean;
}): VoiceEngineChoice {
  if (input.hasKey && !input.preferOffline && input.online) return 'groq';
  if (input.native) return 'native';
  if (input.browserSupported) return 'browser';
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

const CURRENCY_PATTERNS: readonly { readonly code: string; readonly re: RegExp }[] = [
  { code: 'SAR', re: /(?:ريال\s*سعودي|سعودي|ر\.?س|\bSAR\b)/i },
  { code: 'USD', re: /(?:دولار(?:ات)?|امريكي|أمريكي|\bUSD\b|\$)/i },
  { code: 'AED', re: /(?:درهم|اماراتي|إماراتي|\bAED\b)/i },
  { code: 'EUR', re: /(?:يورو|\bEUR\b|€)/i },
  { code: 'EGP', re: /(?:جنيه|مصري|\bEGP\b)/i },
  { code: 'KWD', re: /(?:دينار\s*كويتي|كويتي|\bKWD\b)/i },
  { code: 'OMR', re: /(?:ريال\s*عماني|عماني|\bOMR\b)/i },
  { code: 'QAR', re: /(?:ريال\s*قطري|قطري|\bQAR\b)/i },
  { code: 'YER', re: /(?:ريال\s*يمني|يمني|\bYER\b)/i },
];

const CATEGORY_PATTERNS: readonly { readonly category: string; readonly re: RegExp }[] = [
  { category: 'طعام وشراب', re: /(?:قهوة|غداء|عشاء|فطور|مطعم|أكل|اكل|شاي|عصير|ماء)/ },
  { category: 'مواصلات', re: /(?:بنزين|بترول|ديزل|مواصلات|تاكسي|أجرة|اجرة|باص|سيارة)/ },
  { category: 'رواتب وأجور', re: /(?:راتب|رواتب|يومية|عامل|عمال|أجور|اجور|مرتب)/ },
  { category: 'إيجار ومرافق', re: /(?:إيجار|ايجار|كهرباء|مياه|انترنت|إنترنت|نت|فاتورة)/ },
  { category: 'بضاعة ومخزون', re: /(?:بضاعة|بضاعه|مخزون|توريد|مشتريات|جملة)/ },
  { category: 'مبيعات', re: /(?:مبيعات|بيع|بعت|نقدية|دخل اليوم)/ },
  { category: 'مقاضي ومنزل', re: /(?:مقاضي|بيت|منزل|سوبرماركت|بقالة|خضار)/ },
  { category: 'صحة', re: /(?:دواء|صيدلية|مستشفى|دكتور|علاج|طبيب)/ },
];

/** A spoken tens or hundreds word, so «خمسين ألف» can be fifty thousand instead of one thousand. */
const SPOKEN_SCALES: readonly { readonly re: RegExp; readonly value: number }[] = [
  { re: /(?:خمسين|خمسون)/, value: 50 },
  { re: /(?:عشرين|عشرون)/, value: 20 },
  { re: /(?:ثلاثين|ثلاثون)/, value: 30 },
  { re: /(?:أربعين|اربعين|أربعون)/, value: 40 },
  { re: /(?:ستين|ستون)/, value: 60 },
  { re: /(?:سبعين|سبعون)/, value: 70 },
  { re: /(?:ثمانين|ثمانون)/, value: 80 },
  { re: /(?:تسعين|تسعون)/, value: 90 },
  { re: /(?:مئتين|مائتين|مئتان|مائتان)/, value: 200 },
  { re: /(?:مئة|مائة|مية|ميه)/, value: 100 },
];

function extractSpokenAmount(normalized: string): string | null {
  // 1) Explicit number + multiplier ("50 ألف", "2.5 الف")
  const withThousand = normalized.match(/(\d+(?:\.\d+)?)\s*(?:ألف|الف|الاف|آلاف)/);
  if (withThousand?.[1] !== undefined) {
    const base = Number(withThousand[1]);
    if (Number.isFinite(base) && base > 0) return String(Math.round(base * 1000));
  }
  // 2) Standard digits (including formatted commas like 15,000)
  const numeric = normalized.match(/\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,3})?)\b/);
  if (numeric?.[1] !== undefined) {
    return numeric[1].replace(/,/g, '');
  }
  // 3) A spoken tens or hundreds word right before ألف multiplies it: «خمسين ألف» is fifty thousand, not one.
  if (/(?:خمسمائة|خمسمية|خمسمئة)\s*(?:ألف|الف|آلاف|الاف)/.test(normalized)) return '500000';
  for (const scale of SPOKEN_SCALES) {
    if (new RegExp(scale.re.source + '\\s*(?:ألف|الف|آلاف|الاف)').test(normalized)) {
      return String(scale.value * 1000);
    }
  }
  // 4) Common spoken Arabic quantities
  if (/(?:ألفين|الفين)/.test(normalized)) return '2000';
  if (/(?:نص\s*(?:ألف|الف)|خمسمائة|خمسمية|خمسمئة)/.test(normalized)) return '500';
  if (/(?:ألف|الف)/.test(normalized)) return '1000';
  if (/(?:ميتين|مائتين|مئتين)/.test(normalized)) return '200';
  if (/(?:مية|مائة|مئة)/.test(normalized)) return '100';
  if (/(?:خمسين)/.test(normalized)) return '50';
  return null;
}

/**
 * Local deterministic Arabic parser that extracts structured fields from spoken text.
 * Never auto-saves: callers populate form fields so the user verifies and confirms.
 */
export function parseArabicVoiceEntry(rawText: string): ParsedVoiceEntry {
  const cleaned = rawText.trim().replace(/\s+/g, ' ');
  const normalized = normalizeAmountDigits(cleaned);

  // Extract optional party name ("على أحمد", "من محمد علي", "للعميل صالح", "للمورد النور")
  let partyName: string | null = null;
  const partyMatch = normalized.match(
    /(?:للعميل|للمورد|العميل|المورد|على|عند|من|لـ)\s+([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)/,
  );
  if (partyMatch?.[1] !== undefined) {
    const candidate = partyMatch[1].trim();
    const stopWords = /^(?:ريال|دولار|درهم|يمني|سعودي|دين|سداد|مصروف|دخل|الصندوق|البنك|نقد|ألف|الف)$/;
    if (!stopWords.test(candidate)) {
      partyName = candidate;
    }
  }

  // Detect kind
  let kind: ParsedVoiceEntry['kind'] = null;
  let debtSide: ParsedVoiceEntry['debtSide'] = null;

  // «دفعة» and «دفعنا» are money paid on a debt when the sentence names who it was for; «دفعت» alone stays an
  // expense, so «دفعت إيجار» keeps going to the cashbook.
  const saysPayment =
    /(?:سداد|سدد|سددت|تسديد)/.test(normalized) || (/(?:دفعة|دفعنا)/.test(normalized) && partyName !== null);

  if (saysPayment) {
    kind = 'PAYMENT';
    debtSide = /(?:للمورد|عليه لي|دفعت دين|سددت ل)/.test(normalized) ? 'PAYABLE' : 'RECEIVABLE';
  } else if (/(?:دين|سلف|آجل|اجل|ذمة|عليه|له عند)/.test(normalized)) {
    kind = 'DEBT';
    debtSide = /(?:عليّ|علي\s|عليه|عليها|عليهم|عليك|للمورد|له\s)/.test(normalized) ? 'PAYABLE' : 'RECEIVABLE';
  } else if (/(?:قبضت|استلمت|دخل|مبيعات|بعت|إيراد|ايراد|راتب|تحصيل|حصلت|أرباح|ارباح)/.test(normalized)) {
    kind = 'INCOME';
  } else if (
    /(?:دفعت|صرفت|مصروف|اشتريت|شراء|فاتورة|إيجار|ايجار|قهوة|بنزين|يومية|بضاعة|مقاضي)/.test(normalized)
  ) {
    kind = 'EXPENSE';
  }

  const amountText = extractSpokenAmount(normalized);

  let currency: string | null = null;
  for (const item of CURRENCY_PATTERNS) {
    if (item.re.test(normalized)) {
      currency = item.code;
      break;
    }
  }

  let category: string | null = null;
  for (const item of CATEGORY_PATTERNS) {
    if (item.re.test(normalized)) {
      category = item.category;
      break;
    }
  }

  return {
    rawText: cleaned,
    kind,
    debtSide,
    amountText,
    currency,
    category,
    partyName,
    note: cleaned,
  };
}
