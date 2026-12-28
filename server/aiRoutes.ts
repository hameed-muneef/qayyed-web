import express, { type Request, type Response, type Router } from 'express';
import { GoogleGenAI } from '@google/genai';

export type AiProviderName = 'gemini' | 'groq' | 'openrouter';

export interface AskPlanContext {
  readonly topic?: string | null;
  readonly partyName?: string | null;
  readonly category?: string | null;
  readonly period?: string | null;
}

export interface AskPlanPayload {
  readonly question: string;
  readonly partyNames: readonly string[];
  readonly categoryNames: readonly string[];
  readonly recentContext: AskPlanContext | null;
}

export interface VoiceEntryPayload {
  readonly text: string;
  readonly partyNames: readonly string[];
  readonly bookCurrency: string | null;
}

export interface ProviderResult {
  readonly kind: 'ok';
  readonly provider: AiProviderName;
  readonly data: unknown;
}

export interface ProviderFailure {
  readonly kind: 'not_configured' | 'quota' | 'upstream_error';
}

export type ChainOutcome = ProviderResult | ProviderFailure;

export interface ProviderCallFn {
  readonly name: AiProviderName;
  readonly configured: () => boolean;
  readonly call: () => Promise<unknown | 'quota' | null>;
}

const MAX_TEXT_LENGTH = 500;
const MAX_LIST_ITEMS = 60;
const MAX_NAME_LENGTH = 60;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const UPSTREAM_TIMEOUT_MS = 8_000;

const ASK_PLAN_SYSTEM = [
  'أنت مترجم أسئلة مالية باللهجات العربية (اليمنية، الخليجية، المصرية، الشامية، المغرب العربي، العربيزي، والإنجليزية) إلى JSON فقط.',
  'أنت لا تحسب شيئاً ولا ترى أي أرقام أو صفوف مالية. دورك فقط تحديد الخطة المناسبة ليحسبها التطبيق محلياً.',
  'metric: SPENT | INCOME | NET | CASHBOX | COUNT | OWED_TO_ME | OWED_BY_ME | null',
  'entity: BOOK | CATEGORY | PARTY',
  'period: TODAY | YESTERDAY | THIS_WEEK | LAST_WEEK | THIS_MONTH | LAST_MONTH | THIS_YEAR | ALL_TIME',
  'group_by: NONE | CATEGORY | PARTY | CURRENCY | DAY',
  'order: DESC | ASC',
  'limit: عدد صحيح بين 1 و 20',
  'compare: NONE | PREVIOUS_PERIOD',
  'قواعد مهمة:',
  '- مع CASHBOX و OWED_TO_ME و OWED_BY_ME استخدم period="ALL_TIME" دائماً.',
  '- إذا ذكر المستخدم اسماً أو فئة موجودة في partyNames أو categoryNames فاستخدم نفس الهجاء.',
  '- إذا كان السؤال متابعة قصيرة («والشهر اللي فات؟»، «وكم له عندي؟»، «والدخل؟») فاستفد من recentContext.',
  '- «كم لي عند الناس / كم لي ديون» → OWED_TO_ME و entity="BOOK".',
  '- «كم علي ديون / كم للموردين / كم مطلوب مني» → OWED_BY_ME و entity="BOOK".',
  '- «أكتر بند / وين طارت فلوسي» → SPENT مع group_by="CATEGORY" و order="DESC".',
  '- «كم كاش / كم في الدرج / كم معاي / كم بالخزنة» → CASHBOX و entity="BOOK".',
  '- «كم ربحت / صافي الربح / الفرق بين الدخل والمصروف» → NET و entity="BOOK".',
  '- إن كان السؤال خارج الحسابات (الطقس، الأخبار، توقعات المستقبل، إلخ) أرجع {"metric": null}.',
].join('\n');

const VOICE_ENTRY_SYSTEM = [
  'أنت مترجم جمل مالية منطوقة باللهجات العربية (اليمنية، الخليجية، المصرية، الشامية، المغرب العربي) إلى JSON فقط.',
  'kind: INCOME (دخل أو قبض أو مبيعات) | EXPENSE (صرف أو شراء نقدي أو دفع فاتورة/إيجار/بنزين) | DEBT (دين آجل جديد) | PAYMENT (سداد أو تحصيل دين سابق) | null',
  'debtSide: RECEIVABLE (لي عند الناس/العميل) | PAYABLE (علي للناس/المورد) | null',
  'amount: أرقام فقط بدون فواصل كما نُطقت في الجملة (مثال: "5000") أو null. لا تخترع رقماً غير مذكور.',
  'currency: YER | SAR | AED | EGP | KWD | BHD | OMR | QAR | USD | EUR | null',
  'party: اسم الشخص أو الجهة كما ورد في الجملة (طابق مع partyNames إن وُجد) أو null.',
  'قواعد مهمة:',
  '- «أديت لـ / أعطيت / سلّمت / دفعت لـ» بدون سياق دين تكون EXPENSE؛ وإن ذكر «دين / سلفة / آجل» أو «حق الدين» تكون PAYMENT أو DEBT.',
  '- «قبضت من / وصلتني / استلمت من / سدّد لي / دفع لي» → إذا كان سداد دين فـ PAYMENT/RECEIVABLE، وإذا كان بيعاً أو دخلاً فـ INCOME.',
  '- «بعت لـ ... آجل / دين على ...» → DEBT/RECEIVABLE.',
  '- «أخذت من ... آجل / دين علي لـ ...» → DEBT/PAYABLE.',
  '- إن لم تكن الجملة حركة مالية واضحة أرجع {"kind": null, "debtSide": null, "amount": null, "currency": null, "party": null}.',
].join('\n');

const ASK_PLAN_SCHEMA = {
  type: 'object',
  properties: {
    metric: {
      type: ['string', 'null'],
      enum: ['SPENT', 'INCOME', 'NET', 'CASHBOX', 'COUNT', 'OWED_TO_ME', 'OWED_BY_ME', null],
    },
    entity: { type: 'string', enum: ['BOOK', 'CATEGORY', 'PARTY'] },
    name: { type: ['string', 'null'] },
    period: {
      type: 'string',
      enum: [
        'TODAY',
        'YESTERDAY',
        'THIS_WEEK',
        'LAST_WEEK',
        'THIS_MONTH',
        'LAST_MONTH',
        'THIS_YEAR',
        'ALL_TIME',
      ],
    },
    group_by: { type: 'string', enum: ['NONE', 'CATEGORY', 'PARTY', 'CURRENCY', 'DAY'] },
    order: { type: 'string', enum: ['DESC', 'ASC'] },
    limit: { type: 'integer' },
    compare: { type: 'string', enum: ['NONE', 'PREVIOUS_PERIOD'] },
  },
  required: ['metric', 'entity', 'name', 'period', 'group_by', 'order', 'limit', 'compare'],
};

const VOICE_ENTRY_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: ['string', 'null'], enum: ['INCOME', 'EXPENSE', 'DEBT', 'PAYMENT', null] },
    debtSide: { type: ['string', 'null'], enum: ['RECEIVABLE', 'PAYABLE', null] },
    amount: { type: ['string', 'null'] },
    currency: {
      type: ['string', 'null'],
      enum: ['YER', 'SAR', 'AED', 'EGP', 'KWD', 'BHD', 'OMR', 'QAR', 'USD', 'EUR', null],
    },
    party: { type: ['string', 'null'] },
  },
  required: ['kind', 'debtSide', 'amount', 'currency', 'party'],
};

function cleanString(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '') return null;
  return trimmed.slice(0, maxLen);
}

function cleanStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (out.length >= MAX_LIST_ITEMS) break;
    const cleaned = cleanString(item, MAX_NAME_LENGTH);
    if (cleaned === null || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

/** Validates and strips `/api/ai/ask-plan` input down to non-sensitive metadata only. */
export function sanitizeAskPlanInput(body: unknown): AskPlanPayload | null {
  if (typeof body !== 'object' || body === null) return null;
  const r = body as Record<string, unknown>;
  const question = cleanString(r.question, MAX_TEXT_LENGTH);
  if (question === null) return null;

  let recentContext: AskPlanContext | null = null;
  if (typeof r.recentContext === 'object' && r.recentContext !== null) {
    const c = r.recentContext as Record<string, unknown>;
    const topic = cleanString(c.topic, 32);
    const partyName = cleanString(c.partyName, MAX_NAME_LENGTH);
    const category = cleanString(c.category, MAX_NAME_LENGTH);
    const period = cleanString(c.period, 32);
    if (topic !== null || partyName !== null || category !== null || period !== null) {
      recentContext = { topic, partyName, category, period };
    }
  }

  return {
    question,
    partyNames: cleanStringList(r.partyNames),
    categoryNames: cleanStringList(r.categoryNames),
    recentContext,
  };
}

/** Validates and strips `/api/ai/voice-entry` input down to sentence + name hints only. */
export function sanitizeVoiceEntryInput(body: unknown): VoiceEntryPayload | null {
  if (typeof body !== 'object' || body === null) return null;
  const r = body as Record<string, unknown>;
  const text = cleanString(r.text, MAX_TEXT_LENGTH);
  if (text === null) return null;

  const rawCurrency = cleanString(r.bookCurrency, 8);
  const bookCurrency =
    rawCurrency !== null && /^[A-Z]{3}$/.test(rawCurrency.toUpperCase()) ? rawCurrency.toUpperCase() : null;

  return {
    text,
    partyNames: cleanStringList(r.partyNames),
    bookCurrency,
  };
}

/** Safely parses JSON text returned by any provider (stripping optional markdown fences). */
export function parseJsonObject(raw: string | undefined | null): unknown {
  if (typeof raw !== 'string') return null;
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  if (trimmed === '') return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

/** Runs configured providers in priority order; fails over cleanly on quota or upstream error. */
export async function runProviderChain(providers: readonly ProviderCallFn[]): Promise<ChainOutcome> {
  const active = providers.filter((p) => p.configured());
  if (active.length === 0) {
    return { kind: 'not_configured' };
  }

  let sawQuota = false;
  for (const provider of active) {
    try {
      const result = await provider.call();
      if (result === 'quota') {
        sawQuota = true;
        continue;
      }
      if (result !== null && typeof result === 'object') {
        return { kind: 'ok', provider: provider.name, data: result };
      }
    } catch {
      continue;
    }
  }

  return { kind: sawQuota ? 'quota' : 'upstream_error' };
}

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKey = '';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (apiKey === '') return null;
  if (cachedGeminiClient !== null && cachedGeminiKey === apiKey) {
    return cachedGeminiClient;
  }
  cachedGeminiKey = apiKey;
  cachedGeminiClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return cachedGeminiClient;
}

function isQuotaError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const r = err as Record<string, unknown>;
  if (r.status === 429 || r.code === 429) return true;
  if (typeof r.message === 'string' && /(429|RESOURCE_EXHAUSTED|quota|rate limit)/i.test(r.message)) {
    return true;
  }
  return false;
}

async function callGeminiJson(
  systemInstruction: string,
  userContent: string,
  schema: Record<string, unknown>,
): Promise<unknown | 'quota' | null> {
  const ai = getGeminiClient();
  if (ai === null) return null;
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: userContent,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      store: false,
    });
    return parseJsonObject(interaction.output_text);
  } catch (err) {
    if (isQuotaError(err)) return 'quota';
    return null;
  }
}

async function callOpenAiCompatJson(
  endpoint: string,
  apiKey: string,
  model: string,
  systemInstruction: string,
  userContent: string,
): Promise<unknown | 'quota' | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 220,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userContent },
        ],
      }),
      signal: controller.signal,
    });
    if (res.status === 429) return 'quota';
    if (!res.ok) return null;
    const payload = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = payload.choices?.[0]?.message?.content;
    return typeof content === 'string' ? parseJsonObject(content) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function buildDefaultProviders(
  systemInstruction: string,
  userContent: string,
  schema: Record<string, unknown>,
): readonly ProviderCallFn[] {
  const geminiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  const groqKey = process.env.GROQ_API_KEY?.trim() ?? '';
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim() ?? '';
  const openRouterModel = process.env.OPENROUTER_MODEL?.trim() || 'qwen/qwen-2.5-72b-instruct:free';

  return [
    {
      name: 'gemini',
      configured: () => geminiKey !== '',
      call: () => callGeminiJson(systemInstruction, userContent, schema),
    },
    {
      name: 'groq',
      configured: () => groqKey !== '',
      call: () =>
        callOpenAiCompatJson(
          'https://api.groq.com/openai/v1/chat/completions',
          groqKey,
          'llama-3.3-70b-versatile',
          systemInstruction,
          userContent,
        ),
    },
    {
      name: 'openrouter',
      configured: () => openRouterKey !== '',
      call: () =>
        callOpenAiCompatJson(
          'https://openrouter.ai/api/v1/chat/completions',
          openRouterKey,
          openRouterModel,
          systemInstruction,
          userContent,
        ),
    },
  ];
}

function createRateLimiter(): (req: Request, res: Response, next: express.NextFunction) => void {
  const hits = new Map<string, number[]>();
  return (req, res, next) => {
    const key = req.ip || 'local';
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
      res
        .status(429)
        .json({ ok: false, reason: 'rate_limited', error: 'تجاوزت الحد المؤقت للطلبات، جرّب بعد لحظة.' });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    // Keep map bounded in memory
    if (hits.size > 1_000) {
      for (const [ip, list] of hits.entries()) {
        if (list.every((ts) => now - ts >= RATE_LIMIT_WINDOW_MS)) hits.delete(ip);
      }
    }
    next();
  };
}

function sendChainResponse(res: Response, outcome: ChainOutcome): void {
  if (outcome.kind === 'ok') {
    res.json({ ok: true, provider: outcome.provider, data: outcome.data });
    return;
  }
  if (outcome.kind === 'not_configured') {
    res.status(503).json({ ok: false, reason: 'not_configured' });
    return;
  }
  if (outcome.kind === 'quota') {
    res.status(429).json({ ok: false, reason: 'quota' });
    return;
  }
  res.status(502).json({ ok: false, reason: 'upstream_error' });
}

export function createAiRouter(): Router {
  const router = express.Router();
  const limit = createRateLimiter();

  router.use(express.json({ limit: '16kb' }));
  router.use(limit);

  router.post('/ask-plan', async (req: Request, res: Response) => {
    const payload = sanitizeAskPlanInput(req.body);
    if (payload === null) {
      res.status(400).json({ ok: false, reason: 'invalid_input', error: 'السؤال غير صالح.' });
      return;
    }
    const userContent = JSON.stringify(payload);
    const providers = buildDefaultProviders(ASK_PLAN_SYSTEM, userContent, ASK_PLAN_SCHEMA);
    const outcome = await runProviderChain(providers);
    sendChainResponse(res, outcome);
  });

  router.post('/voice-entry', async (req: Request, res: Response) => {
    const payload = sanitizeVoiceEntryInput(req.body);
    if (payload === null) {
      res.status(400).json({ ok: false, reason: 'invalid_input', error: 'الجملة غير صالحة.' });
      return;
    }
    const userContent = JSON.stringify(payload);
    const providers = buildDefaultProviders(VOICE_ENTRY_SYSTEM, userContent, VOICE_ENTRY_SCHEMA);
    const outcome = await runProviderChain(providers);
    sendChainResponse(res, outcome);
  });

  return router;
}
