/**
 * When a question matches none of the six, the user's own key may say which one it meant - and nothing else.
 *
 * The model never sees the books and never returns a number. It returns one of the six names plus the party or the
 * category the question mentioned, and every one of those is checked against the question and against the book before
 * it is used. A wrong or invented answer simply leaves the question unanswered, which the screen already handles.
 */

import type { Party } from '../domain/types';
import { normalizeSpeech } from './voiceLexicon';
import {
  partyInQuestion,
  resolvePeriod,
  snapshotNumbers,
  type AskDirection,
  type AskIntent,
  type AskPeriod,
  type AskQuery,
  type AskSnapshot,
} from './ask';
import { loadGroqApiKey } from './voiceEntry';
import { parsePlan, type Plan } from './plan';

export const ASK_ASSIST_KEY = 'qy.ask.assist';

const INTENTS: readonly AskIntent[] = [
  'PARTY_BALANCE',
  'MONTH_SPENT',
  'MONTH_INCOME',
  'CASHBOX',
  'WHO_OWES',
  'LAST_MOVEMENT',
  'TOP_CATEGORY',
];

const PERIODS: readonly AskPeriod[] = [
  'TODAY',
  'YESTERDAY',
  'THIS_WEEK',
  'LAST_WEEK',
  'THIS_MONTH',
  'LAST_MONTH',
  'THIS_YEAR',
];

interface AskAssistStore {
  readonly entries: Record<string, AskQuery>;
  readonly quotaDay: string | null;
}

export interface AskAssistStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AskRecentContext {
  readonly topic?: string | null;
  readonly partyName?: string | null;
  readonly category?: string | null;
  readonly period?: string | null;
}

export interface AskAssistDeps {
  readonly storage?: AskAssistStorage | null;
  readonly apiKey?: string | null;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
  readonly online?: boolean;
  /** When false, skip the server proxy `/api/ai/ask-plan` and only use explicit BYOK key if any. */
  readonly serverProxy?: boolean;
  /** Compact previous-turn metadata (no amounts or rows) so follow-ups resolve cleanly. */
  readonly recentContext?: AskRecentContext | null;
}

function canUseServerProxy(deps: AskAssistDeps): boolean {
  if (deps.serverProxy === false) return false;
  if (deps.serverProxy === true) return true;
  // Preserve direct BYOK behavior when callers explicitly provide apiKey (including null in unit tests).
  if (deps.apiKey !== undefined) return false;
  try {
    return typeof window !== 'undefined' && window.location.protocol.startsWith('http');
  } catch {
    return false;
  }
}

async function callServerAskPlan(
  question: string,
  partyNames: readonly string[],
  categoryNames: readonly string[],
  recentContext: AskRecentContext | null,
  fetchImpl: typeof fetch,
): Promise<unknown | 'quota' | 'not_configured' | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9_000);
  try {
    const res = await fetchImpl('/api/ai/ask-plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        partyNames: partyNames.slice(0, 60),
        categoryNames: categoryNames.slice(0, 60),
        recentContext,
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

function defaultStorage(): AskAssistStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function readStore(storage: AskAssistStorage | null): AskAssistStore {
  if (storage === null) return { entries: {}, quotaDay: null };
  try {
    const raw = storage.getItem(ASK_ASSIST_KEY);
    if (raw === null) return { entries: {}, quotaDay: null };
    const parsed = JSON.parse(raw) as { v?: unknown; data?: unknown };
    if (parsed.v !== 1 || typeof parsed.data !== 'object' || parsed.data === null) {
      return { entries: {}, quotaDay: null };
    }
    const data = parsed.data as Partial<AskAssistStore>;
    return {
      entries: typeof data.entries === 'object' && data.entries !== null ? data.entries : {},
      quotaDay: typeof data.quotaDay === 'string' ? data.quotaDay : null,
    };
  } catch {
    return { entries: {}, quotaDay: null };
  }
}

function writeStore(storage: AskAssistStorage | null, store: AskAssistStore): void {
  if (storage === null) return;
  try {
    const keys = Object.keys(store.entries);
    const entries: Record<string, AskQuery> = {};
    for (const key of keys.slice(Math.max(0, keys.length - 200))) entries[key] = store.entries[key]!;
    storage.setItem(ASK_ASSIST_KEY, JSON.stringify({ v: 1, data: { entries, quotaDay: store.quotaDay } }));
  } catch {
    // A blocked storage costs the cache, never the answer.
  }
}

const PROMPT = [
  'تُخرج JSON فقط.',
  'صنّف سؤال تاجر إلى واحد من هذه الأنواع فقط:',
  'PARTY_BALANCE (كم باقي على شخص أو كم له عندي)، MONTH_SPENT (كم صرفت في فترة)،',
  'MONTH_INCOME (كم دخل في فترة)، CASHBOX (كم في الصندوق)، WHO_OWES (مين عليه دين)،',
  'LAST_MOVEMENT (آخر حركة)، TOP_CATEGORY (أكثر شيء صرفت عليه).',
  'period واحد من TODAY, YESTERDAY, THIS_WEEK, LAST_WEEK, THIS_MONTH, LAST_MONTH, THIS_YEAR أو null.',
  'أرجع {"intent": "...", "party": "الاسم كما في السؤال أو null", "direction": "OWED_TO_ME" أو "OWED_BY_ME" أو null}.',
  'لا ترجع أي رقم. إذا لم تعرف أرجع {"intent": null}.',
].join('\n');

/**
 * The model's reading, checked: the intent must be one of the six, and the party must be a name he actually said and
 * one the book holds. Anything else is refused rather than guessed.
 */
export function validateAskChoice(
  raw: unknown,
  question: string,
  parties: readonly Party[],
): AskQuery | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const intent = typeof r.intent === 'string' ? (r.intent.trim().toUpperCase() as AskIntent) : null;
  if (intent === null || !INTENTS.includes(intent)) return null;

  const saidPeriod = typeof r.period === 'string' ? (r.period.trim().toUpperCase() as AskPeriod) : null;
  const period = saidPeriod !== null && PERIODS.includes(saidPeriod) ? saidPeriod : undefined;

  if (intent !== 'PARTY_BALANCE') {
    return period === undefined ? { intent } : { intent, period };
  }

  const said = partyInQuestion(question, parties);
  if (said === null) return null;
  const direction: AskDirection =
    typeof r.direction === 'string' && r.direction.trim().toUpperCase() === 'OWED_BY_ME'
      ? 'OWED_BY_ME'
      : 'OWED_TO_ME';
  return period === undefined
    ? { intent, partyName: said.name, direction }
    : { intent, partyName: said.name, direction, period };
}

async function askModel(question: string, apiKey: string, fetchImpl: typeof fetch): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        temperature: 0,
        max_tokens: 80,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: PROMPT },
          { role: 'user', content: question },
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
 * The dictionary missed; the key may pick one of the six. Never throws, never returns a figure, and asks nothing when
 * there is no key, no connection, or the day's quota is already spent.
 */
export async function chooseAskQuery(
  question: string,
  parties: readonly Party[],
  deps: AskAssistDeps = {},
): Promise<AskQuery | null> {
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage;
  const store = readStore(storage);
  const key = normalizeSpeech(question);
  const cached = store.entries[key];
  if (cached !== undefined) return cached;

  const now = deps.now ?? Date.now;
  const today = new Date(now()).toISOString().slice(0, 10);
  if (store.quotaDay === today) return null;
  if (deps.online === false) return null;

  const apiKey = deps.apiKey === undefined ? await loadGroqApiKey() : deps.apiKey;
  if (apiKey === null || apiKey === '') return null;
  const fetchImpl = deps.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (fetchImpl === null) return null;

  const raw = await askModel(question, apiKey, fetchImpl);
  if (raw === 'quota') {
    writeStore(storage, { ...store, quotaDay: today });
    return null;
  }
  const chosen = validateAskChoice(raw, question, parties);
  if (chosen === null) return null;
  writeStore(storage, { ...store, entries: { ...store.entries, [key]: chosen } });
  return chosen;
}

/**
 * The grounded answer, for a question none of the named queries matched: the model reads a small snapshot of
 * aggregates and answers in Arabic from it. Every figure it says must be one the snapshot holds, and any name it
 * uses must be a name in the snapshot; an answer that fails either check is thrown away and the screen refuses
 * plainly instead. The model never sees a raw row and never has a figure of its own to offer.
 */
export interface GroundedAnswer {
  readonly headline: string;
  readonly period: string;
}

const GROUNDED_PROMPT = [
  'أنت تجيب تاجراً عن دفتره. عندك ملخص أرقام فقط.',
  'أجب بالعربية بجملة واحدة قصيرة، ولا تذكر رقماً غير موجود في الملخص، ولا اسماً غير موجود فيه.',
  'أرجع JSON: {"answer": "...", "period": "TODAY|YESTERDAY|THIS_WEEK|LAST_WEEK|THIS_MONTH|LAST_MONTH|THIS_YEAR"}',
  'إذا كان السؤال لا يمكن الإجابة عليه من الملخص، أرجع {"answer": null}.',
].join('\n');

/** Arabic-Indic digits and separators out, plain digits left, so «12,000» and «١٢٠٠٠» compare equal. */
function digitsIn(text: string): readonly string[] {
  const normalized = text
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[,\u060C\s]/g, '');
  const found = normalized.match(/\d+/g) ?? [];
  return found.map((value) => String(Number(value)));
}

export function validateGroundedAnswer(
  raw: unknown,
  snapshot: AskSnapshot,
  knownParties: readonly string[],
  knownCategories: readonly string[],
): GroundedAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.answer !== 'string') return null;
  const answer = r.answer.trim();
  if (answer === '') return null;

  const allowed = snapshotNumbers(snapshot);
  for (const number of digitsIn(answer)) {
    if (!allowed.has(number)) return null;
  }

  const inSnapshotParties = new Set(snapshot.parties.map((party) => normalizeSpeech(party.name)));
  const saidNormalized = normalizeSpeech(answer);
  for (const name of knownParties) {
    const normalized = normalizeSpeech(name);
    if (normalized === '') continue;
    if (!saidNormalized.includes(normalized)) continue;
    if (!inSnapshotParties.has(normalized)) return null;
  }

  const inSnapshotCategories = new Set(
    [...snapshot.categories.thisMonth, ...snapshot.categories.thisYear].map((item) =>
      normalizeSpeech(item.name),
    ),
  );
  for (const name of knownCategories) {
    const normalized = normalizeSpeech(name);
    if (normalized === '') continue;
    if (!saidNormalized.includes(normalized)) continue;
    if (!inSnapshotCategories.has(normalized)) return null;
  }

  const period = typeof r.period === 'string' ? (r.period.trim().toUpperCase() as AskPeriod) : null;
  if (period === null || !PERIODS.includes(period)) return null;
  return { headline: answer, period: resolvePeriod(period, snapshot.today).label };
}

/**
 * Ask the model to answer from the snapshot. Null when there is no key, no connection, the day's quota is spent, or
 * the answer fails its checks - and every one of those ends in the same plain refusal, never a blank screen.
 */
export async function answerFromSnapshot(
  question: string,
  snapshot: AskSnapshot,
  knownParties: readonly string[],
  knownCategories: readonly string[],
  deps: AskAssistDeps = {},
): Promise<GroundedAnswer | null> {
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage;
  const store = readStore(storage);

  const now = deps.now ?? Date.now;
  const today = new Date(now()).toISOString().slice(0, 10);
  if (store.quotaDay === today) return null;
  if (deps.online === false) return null;

  const apiKey = deps.apiKey === undefined ? await loadGroqApiKey() : deps.apiKey;
  if (apiKey === null || apiKey === '') return null;
  const fetchImpl = deps.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (fetchImpl === null) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        temperature: 0,
        max_tokens: 160,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: GROUNDED_PROMPT },
          { role: 'user', content: JSON.stringify({ question, snapshot }) },
        ],
      }),
      signal: controller.signal,
    });
    if (res.status === 429) {
      writeStore(storage, { ...store, quotaDay: today });
      return null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string') return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(content) as unknown;
    } catch {
      return null;
    }
    return validateGroundedAnswer(parsed, snapshot, knownParties, knownCategories);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One request for a question the dictionary did not match: the model fills a plan from the closed vocabulary, and the
 * app computes it from the book. One question, one request, and the same plain refusal when the reply is outside the
 * vocabulary.
 */
export type AskModelOutcome =
  | { readonly kind: 'plan'; readonly plan: Plan }
  | { readonly kind: 'query'; readonly query: AskQuery }
  | { readonly kind: 'answer'; readonly headline: string; readonly period: string };

/**
 * The plan prompt: the model fills seven fields from a closed vocabulary, and the app does the arithmetic.
 *
 * It is shown no row and returns no figure. A field it invents is refused by parsePlan, and a category or a party the
 * book does not hold is refused by the computation in the merchant's own words - so a wrong plan is a sentence, never
 * a wrong number.
 */
const PLAN_PROMPT = [
  'أرجع JSON فقط: خطة واحدة يحسبها التطبيق من دفتر التاجر. أنت لا تحسب شيئاً ولا ترى أي رقم.',
  'metric: SPENT | INCOME | NET | CASHBOX | COUNT | OWED_TO_ME | OWED_BY_ME',
  'entity: BOOK | CATEGORY | PARTY. وإن كانت CATEGORY أو PARTY فاملأ name بنص الاسم كما جاء في السؤال.',
  'period: TODAY | YESTERDAY | THIS_WEEK | LAST_WEEK | THIS_MONTH | LAST_MONTH | THIS_YEAR | ALL_TIME',
  'group_by: NONE | CATEGORY | PARTY | CURRENCY | DAY',
  'order: DESC | ASC',
  'limit: عدد صحيح من 1 إلى 20',
  'compare: NONE | PREVIOUS_PERIOD',
  'أمثلة:',
  '«كم صرفت الشهر الماضي؟» → {"metric":"SPENT","entity":"BOOK","name":null,"period":"LAST_MONTH","group_by":"NONE","order":"DESC","limit":5,"compare":"NONE"}',
  '«أكثر بند صرفت عليه هذا الشهر» → {"metric":"SPENT","entity":"BOOK","name":null,"period":"THIS_MONTH","group_by":"CATEGORY","order":"DESC","limit":5,"compare":"NONE"}',
  '«كم باقي عند أحمد؟» → {"metric":"OWED_TO_ME","entity":"PARTY","name":"أحمد","period":"ALL_TIME","group_by":"NONE","order":"DESC","limit":5,"compare":"NONE"}',
  '«كم صرفت على البضاعة هذا الشهر مقارنة بالشهر الماضي» → {"metric":"SPENT","entity":"CATEGORY","name":"البضاعة","period":"THIS_MONTH","group_by":"NONE","order":"DESC","limit":5,"compare":"PREVIOUS_PERIOD"}',
  'ملاحظة مهمة: مع CASHBOX و OWED_TO_ME و OWED_BY_ME يجب أن تكون period="ALL_TIME" دائماً.',
  'عند اختيار entity="CATEGORY" أو "PARTY" استخدم الاسم المطابق من snapshot إن وُجد.',
  'إن لم تفهم السؤال أرجع {"metric": null}.',
].join('\n');

async function postModel(
  system: string,
  user: string,
  apiKey: string,
  fetchImpl: typeof fetch,
  maxTokens: number,
): Promise<unknown | 'quota'> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        temperature: 0,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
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

export async function askQuestion(
  question: string,
  snapshot: AskSnapshot,
  parties: readonly Party[],
  knownCategories: readonly string[],
  deps: AskAssistDeps = {},
): Promise<AskModelOutcome | null> {
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage;
  const store = readStore(storage);
  const now = deps.now ?? Date.now;
  const today = new Date(now()).toISOString().slice(0, 10);
  if (deps.online === false) return null;

  const fetchImpl = deps.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (fetchImpl === null) return null;

  const validateOutcome = (raw: unknown): AskModelOutcome | null => {
    if (typeof raw !== 'object' || raw === null) return null;
    const plan = parsePlan(raw);
    if (plan !== null) return { kind: 'plan', plan };
    const named = validateAskChoice(raw, question, parties);
    if (named !== null) return { kind: 'query', query: named };
    const grounded = validateGroundedAnswer(
      raw,
      snapshot,
      parties.map((party) => party.name),
      knownCategories,
    );
    if (grounded !== null) {
      return { kind: 'answer', headline: grounded.headline, period: grounded.period };
    }
    return null;
  };

  // 1. Prefer the server-side AI translator chain (Gemini Flash -> Groq -> OpenRouter).
  //    Only question text, party names, category names, and compact context leave the device — never figures or rows.
  if (canUseServerProxy(deps)) {
    const serverRaw = await callServerAskPlan(
      question,
      parties.filter((p) => p.archivedAt === null).map((p) => p.name),
      knownCategories,
      deps.recentContext ?? null,
      fetchImpl,
    );
    if (serverRaw !== null && serverRaw !== 'quota' && serverRaw !== 'not_configured') {
      const validated = validateOutcome(serverRaw);
      if (validated !== null) return validated;
    }
  }

  // 2. Optional user-supplied BYOK Groq key fallback (works even if no server proxy is configured).
  if (store.quotaDay === today) return null;
  const apiKey = deps.apiKey === undefined ? await loadGroqApiKey() : deps.apiKey;
  if (apiKey === null || apiKey === '') return null;

  const raw = await postModel(PLAN_PROMPT, JSON.stringify({ question, snapshot }), apiKey, fetchImpl, 200);
  if (raw === 'quota') {
    writeStore(storage, { ...store, quotaDay: today });
    return null;
  }
  return validateOutcome(raw);
}
