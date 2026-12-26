/**
 * When a question matches none of the six, the user's own key may say which one it meant - and nothing else.
 *
 * The model never sees the books and never returns a number. It returns one of the six names plus the party or the
 * category the question mentioned, and every one of those is checked against the question and against the book before
 * it is used. A wrong or invented answer simply leaves the question unanswered, which the screen already handles.
 */

import type { Party } from '../domain/types';
import { normalizeSpeech } from './voiceLexicon';
import { partyInQuestion, type AskDirection, type AskIntent, type AskQuery } from './ask';
import { loadGroqApiKey } from './voiceEntry';

export const ASK_ASSIST_KEY = 'qy.ask.assist';

const INTENTS: readonly AskIntent[] = [
  'PARTY_BALANCE',
  'MONTH_SPENT',
  'MONTH_INCOME',
  'CASHBOX',
  'WHO_OWES',
  'LAST_MOVEMENT',
];

interface AskAssistStore {
  readonly entries: Record<string, AskQuery>;
  readonly quotaDay: string | null;
}

export interface AskAssistStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AskAssistDeps {
  readonly storage?: AskAssistStorage | null;
  readonly apiKey?: string | null;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
  readonly online?: boolean;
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
  'PARTY_BALANCE (كم باقي على شخص أو كم له عندي)، MONTH_SPENT (كم صرفت هذا الشهر)،',
  'MONTH_INCOME (كم دخل هذا الشهر)، CASHBOX (كم في الصندوق)، WHO_OWES (مين عليه دين)،',
  'LAST_MOVEMENT (آخر حركة).',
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

  if (intent !== 'PARTY_BALANCE') return { intent };

  const said = partyInQuestion(question, parties);
  if (said === null) return null;
  const direction: AskDirection =
    typeof r.direction === 'string' && r.direction.trim().toUpperCase() === 'OWED_BY_ME'
      ? 'OWED_BY_ME'
      : 'OWED_TO_ME';
  return { intent, partyName: said.name, direction };
}

async function askModel(question: string, apiKey: string, fetchImpl: typeof fetch): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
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
