/**
 * The understanding half of the hybrid: the dictionary decides first and always, and a model is asked only about the
 * sentences it leaves undecided. Nothing here invents a value - every field the model returns is checked against the
 * sentence before it is used, and a failed check leaves the dictionary's answer exactly as it was.
 *
 * The key is the user's own, the free quota is 100 requests a day, so the model is never reached for a sentence the
 * dictionary already understood, never twice for the same sentence, and never again once the quota says no.
 */

import { loadGroqApiKey, parseArabicVoiceEntry, isVoiceQuestion, type ParsedVoiceEntry } from './voiceEntry';
import { VOICE_CURRENCIES, isPhraseIn, normalizeSpeech } from './voiceLexicon';
import { classifyVoiceIntent } from './nlu';

/** Where the checked model answers live, so a phrasing he repeats costs nothing the second time. */
export const VOICE_ASSIST_KEY = 'qy.voice.assist';

const MAX_CACHED_SENTENCES = 200;

interface AssistEntry {
  readonly kind: 'INCOME' | 'EXPENSE' | 'DEBT' | 'PAYMENT';
  readonly debtSide: 'RECEIVABLE' | 'PAYABLE' | null;
  readonly amountText: string | null;
  readonly currency: string | null;
  readonly partyName: string | null;
  readonly at: number;
}

interface AssistStore {
  readonly entries: Record<string, AssistEntry>;
  /** The day the free quota answered 429, so the rest of that day asks nothing. */
  readonly quotaDay: string | null;
}

const EMPTY_STORE: AssistStore = { entries: {}, quotaDay: null };

/** The smallest storage surface the cache needs, so a test can hand it a plain object. */
export interface AssistStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AssistDeps {
  readonly storage?: AssistStorage | null;
  readonly apiKey?: string | null;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
  readonly online?: boolean;
  readonly knownParties?: readonly string[];
  /** The book's currency, so a sentence in another currency is flagged rather than recorded silently. */
  readonly bookCurrency?: string;
  /** When false, skip the server proxy `/api/ai/voice-entry` and only use local/BYOK parsing. */
  readonly serverProxy?: boolean;
  /** Override whether to run the embedded offline ML intent classifier when server/BYOK are unavailable. */
  readonly offlineMl?: boolean;
}

function canUseServerProxy(deps: AssistDeps): boolean {
  if (deps.serverProxy === false) return false;
  if (deps.serverProxy === true) return true;
  if (deps.apiKey !== undefined) return false;
  try {
    return typeof window !== 'undefined' && window.location.protocol.startsWith('http');
  } catch {
    return false;
  }
}

async function callServerVoiceEntry(
  text: string,
  knownParties: readonly string[],
  bookCurrency: string | undefined,
  fetchImpl: typeof fetch,
): Promise<unknown | 'quota' | 'not_configured' | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9_000);
  try {
    const res = await fetchImpl('/api/ai/voice-entry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        partyNames: knownParties.slice(0, 60),
        bookCurrency: bookCurrency ?? null,
      }),
      signal: controller.signal,
    });
    if (res.status === 503) return 'not_configured';
    if (res.status === 429) return 'quota';
    if (!res.ok) return null;
    const payload = (await res.json()) as { ok?: unknown; data?: unknown };
    return payload.ok === true ? (payload.data ?? null) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function defaultStorage(): AssistStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function dayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function readStore(storage: AssistStorage | null): AssistStore {
  if (storage === null) return EMPTY_STORE;
  try {
    const raw = storage.getItem(VOICE_ASSIST_KEY);
    if (raw === null) return EMPTY_STORE;
    const parsed = JSON.parse(raw) as { v?: unknown; data?: unknown };
    if (parsed.v !== 1 || typeof parsed.data !== 'object' || parsed.data === null) return EMPTY_STORE;
    const data = parsed.data as Partial<AssistStore>;
    const entries: Record<string, AssistEntry> = {};
    if (typeof data.entries === 'object' && data.entries !== null) {
      for (const [sentence, entry] of Object.entries(data.entries)) {
        if (typeof entry === 'object' && entry !== null) entries[sentence] = entry as AssistEntry;
      }
    }
    return { entries, quotaDay: typeof data.quotaDay === 'string' ? data.quotaDay : null };
  } catch {
    return EMPTY_STORE;
  }
}

function writeStore(storage: AssistStorage | null, store: AssistStore): void {
  if (storage === null) return;
  try {
    const keys = Object.keys(store.entries);
    const trimmed: Record<string, AssistEntry> = {};
    for (const key of keys.slice(Math.max(0, keys.length - MAX_CACHED_SENTENCES))) {
      trimmed[key] = store.entries[key]!;
    }
    storage.setItem(VOICE_ASSIST_KEY, JSON.stringify({ v: 1, data: { ...store, entries: trimmed } }));
  } catch {
    // A full or blocked storage only costs the cache, never the entry.
  }
}

/**
 * True only when the dictionary decided no kind at all. That is the one field a model can add: an amount and a name
 * must be written in the sentence, so a missing one is the user's to type, not a model's to guess. A question is not
 * one of these either - «كم باقي عند أحمد» belongs to the ask screen, not to a paid request.
 */
export function needsVoiceAssist(parsed: ParsedVoiceEntry): boolean {
  if (isVoiceQuestion(parsed.rawText)) return false;
  return parsed.kind === null;
}

const KINDS: readonly string[] = ['INCOME', 'EXPENSE', 'DEBT', 'PAYMENT'];

/** Digits only, so «5,000» and «5000» are compared as the same number. */
function digitsOnly(value: string): string {
  return value.replace(/[^\d]/g, '');
}

function amountAppearsInSentence(amount: string, sentence: string): boolean {
  const digits = digitsOnly(amount);
  if (digits === '') return false;
  const sentenceDigits = normalizeSpeech(sentence).replace(/[^\d]/g, '');
  return sentenceDigits.includes(digits);
}

function currencyFromSentence(sentence: string): string | null {
  const normalized = normalizeSpeech(sentence);
  let best: { code: string; weight: number } | null = null;
  for (const entry of VOICE_CURRENCIES) {
    for (const phrase of entry.phrases) {
      if (!isPhraseIn(normalized, phrase)) continue;
      const weight = phrase.trim().split(/\s+/).length;
      if (best === null || weight > best.weight) best = { code: entry.code, weight };
    }
  }
  return best === null ? null : best.code;
}

function normalizeModelAmount(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const trimmed = normalizeSpeech(String(raw))
    .replace(/[,\u060C\s]/g, '')
    .trim();
  if (trimmed === '') return null;
  if (/^\d+(?:\.0+)?$/.test(trimmed)) return trimmed.split('.')[0] ?? null;
  if (/^\d+\.\d+$/.test(trimmed)) return trimmed;
  const digits = digitsOnly(trimmed);
  return digits === '' ? null : digits;
}

/**
 * The check that makes the model safe to use: a kind it is allowed to say, an amount that is written in the sentence,
 * a currency the app knows and the sentence names, and a party made of words he actually said. Anything else is
 * thrown away rather than shown as a number he did not say.
 */
export function validateAssist(
  raw: unknown,
  sentence: string,
  base: ParsedVoiceEntry,
): ParsedVoiceEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;

  const kind = typeof r.kind === 'string' ? r.kind.trim().toUpperCase() : '';
  if (!KINDS.includes(kind)) return null;
  const parsedKind = kind as ParsedVoiceEntry['kind'];

  let debtSide: ParsedVoiceEntry['debtSide'] = null;
  if (parsedKind === 'DEBT' || parsedKind === 'PAYMENT') {
    const side = typeof r.debtSide === 'string' ? r.debtSide.trim().toUpperCase() : '';
    if (side === 'RECEIVABLE' || side === 'PAYABLE') debtSide = side;
    else debtSide = base.debtSide ?? 'RECEIVABLE';
  }

  // An amount that disagrees with one the dictionary already read in the sentence means the model misread it, and a
  // model that misread the amount is not trusted with the kind either.
  const saidAmount = normalizeModelAmount(r.amount);
  if (base.amountText !== null && saidAmount !== null && saidAmount !== base.amountText) return null;

  let amountText: string | null = base.amountText;
  if (amountText === null && saidAmount !== null && amountAppearsInSentence(saidAmount, sentence)) {
    amountText = saidAmount;
  }
  // No amount at all is fine: the kind is what was missing, and the sheet still asks him for the number.

  const currency = base.currency ?? currencyFromSentence(sentence);

  let partyName: string | null = base.partyName;
  if (
    partyName === null &&
    !base.ambiguityReasons.includes('ambiguous-party') &&
    typeof r.party === 'string'
  ) {
    const said = normalizeSpeech(r.party).trim();
    const sentenceNormalized = normalizeSpeech(sentence);
    if (said !== '' && said.split(/\s+/).every((word) => isPhraseIn(sentenceNormalized, word))) {
      partyName = r.party.trim();
    }
  }

  const nextReasons = base.ambiguityReasons.filter(
    (reason) => !(reason === 'missing-amount' && amountText !== null),
  );
  const nextConfidence =
    nextReasons.includes('conflicting-intents') ||
    nextReasons.includes('multiple-amounts') ||
    nextReasons.includes('partial-amount')
      ? 'low'
      : nextReasons.length > 0
        ? 'medium'
        : 'high';

  return {
    ...base,
    kind: parsedKind,
    debtSide,
    amountText,
    currency,
    partyName,
    ambiguityReasons: nextReasons,
    confidence: nextConfidence,
  };
}

const ASSIST_SYSTEM_PROMPT = [
  'تُخرج JSON فقط، بلا شرح.',
  'اقرأ جملة تاجر يمني أو مصري أو خليجي وتحوّلها إلى حقول.',
  'kind واحد من: INCOME (دخل أو قبض)، EXPENSE (صرف)، DEBT (دين على أحد)، PAYMENT (سداد دين).',
  'debtSide: RECEIVABLE إذا المال له عند الناس، PAYABLE إذا المال عليه.',
  'amount: أرقام فقط بلا فواصل، ويجب أن تكون مكتوبة في الجملة. لا تخترع رقماً.',
  'currency: واحد من YER, SAR, AED, EGP, KWD, BHD, OMR, QAR, USD, EUR أو null.',
  'party: اسم الشخص كما ورد في الجملة، أو null.',
].join('\n');

async function askModel(sentence: string, apiKey: string, fetchImpl: typeof fetch): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        temperature: 0,
        max_tokens: 120,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: ASSIST_SYSTEM_PROMPT },
          { role: 'user', content: sentence },
        ],
      }),
      signal: controller.signal,
    });
    if (res.status === 429) return 'quota';
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string') return null;
    try {
      return JSON.parse(content) as unknown;
    } catch {
      return null;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The dictionary's answer, improved only where it was undecided. Never throws, never blocks on the network for a
 * sentence the dictionary understood, and never returns a field the sentence does not support.
 */
/**
 * The typed sentence and the microphone read a sentence the same way.
 *
 * One call, so the sheet that the voice dock opens and the sheet the home buttons open cannot drift: a sentence typed
 * into either place goes through the same parser, the same party list and the same book currency. A parser that throws
 * answers null, and the sheet keeps what was typed rather than filling itself with a guess.
 */
export async function readTypedSentence(
  text: string,
  deps: AssistDeps = {},
): Promise<ParsedVoiceEntry | null> {
  try {
    const parsed = await understandVoiceEntry(text, deps);
    return parsed.ambiguityReasons.includes('missing-kind')
      ? { ...parsed, kind: null, debtSide: null }
      : parsed;
  } catch {
    return null;
  }
}

export async function understandVoiceEntry(text: string, deps: AssistDeps = {}): Promise<ParsedVoiceEntry> {
  const base = parseArabicVoiceEntry(text, {
    knownParties: deps.knownParties,
    bookCurrency: deps.bookCurrency,
  });
  if (!needsVoiceAssist(base)) return base;

  const now = deps.now ?? Date.now;
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage;
  const store = readStore(storage);
  const key = normalizeSpeech(text);

  const cached = store.entries[key];
  if (cached !== undefined) {
    const nextReasons = base.ambiguityReasons.filter(
      (reason) => !(reason === 'missing-amount' && cached.amountText !== null),
    );
    return {
      ...base,
      kind: cached.kind,
      debtSide: cached.debtSide,
      amountText: cached.amountText,
      currency: cached.currency,
      partyName: base.ambiguityReasons.includes('ambiguous-party')
        ? null
        : (base.partyName ?? cached.partyName),
      ambiguityReasons: nextReasons,
      confidence: nextReasons.length === 0 ? 'high' : 'medium',
    };
  }

  const today = dayKey(now());
  const tryOfflineMl = (): ParsedVoiceEntry | null => {
    const allowed = deps.offlineMl === true || (deps.offlineMl !== false && deps.apiKey === undefined);
    if (!allowed) return null;
    // Never fabricate a movement kind without a numeric amount already grounded in the sentence
    if (base.amountText === null) return null;
    const ml = classifyVoiceIntent(text);
    if (ml === null || ml.confidence < 0.65 || ml.margin < 0.2) return null;
    return validateAssist(
      {
        kind: ml.kind,
        debtSide: ml.debtSide,
        amount: base.amountText,
        party: base.partyName,
      },
      text,
      base,
    );
  };

  if (deps.online === false) {
    return tryOfflineMl() ?? base;
  }

  const fetchImpl = deps.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (fetchImpl === null) {
    return tryOfflineMl() ?? base;
  }

  const saveAndReturn = (improved: ParsedVoiceEntry): ParsedVoiceEntry => {
    writeStore(storage, {
      ...store,
      entries: {
        ...store.entries,
        [key]: {
          kind: improved.kind as AssistEntry['kind'],
          debtSide: improved.debtSide,
          amountText: improved.amountText,
          currency: improved.currency,
          partyName: improved.partyName,
          at: now(),
        },
      },
    });
    return improved;
  };

  // 1. Prefer the server-side AI translator chain (Gemini Flash -> Groq -> OpenRouter).
  if (canUseServerProxy(deps)) {
    const serverRaw = await callServerVoiceEntry(text, deps.knownParties ?? [], deps.bookCurrency, fetchImpl);
    if (serverRaw !== null && serverRaw !== 'quota' && serverRaw !== 'not_configured') {
      const improved = validateAssist(serverRaw, text, base);
      if (improved !== null) return saveAndReturn(improved);
    }
  }

  // 2. Optional user-supplied BYOK Groq key fallback.
  if (store.quotaDay !== today) {
    const apiKey = deps.apiKey === undefined ? await loadGroqApiKey() : deps.apiKey;
    if (apiKey !== null && apiKey !== '') {
      const raw = await askModel(text, apiKey, fetchImpl);
      if (raw === 'quota') {
        writeStore(storage, { ...store, quotaDay: today });
      } else {
        const improved = validateAssist(raw, text, base);
        if (improved !== null) return saveAndReturn(improved);
      }
    }
  }

  // 3. Embedded offline ML intent classifier (works with zero server & zero API key in Web and Android APK).
  const mlImproved = tryOfflineMl();
  if (mlImproved !== null) return mlImproved;

  return base;
}
