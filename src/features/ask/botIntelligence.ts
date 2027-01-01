/**
 * Conversational intelligence layer for «بوت قيّد» (Qayyed Smart Chatbot).
 *
 * Pure, deterministic, 100% offline-first helpers layered cleanly on top of `src/lib/ask.ts` and
 * `src/lib/compute.ts`:
 *  - Understands greetings, thanks, and help naturally while refusing off-domain questions cleanly.
 *  - Computes real Net Profit / Period Summaries, Overdue Debts, Payables (what I owe suppliers),
 *    Total Receivables, Dynamic Custom Cashbook Categories, and Full Party Profiles — all using
 *    integer `Minor` arithmetic without ever mixing currencies.
 *  - Supports partial party-name matching («سالم» -> «سالم العتيبي») and multi-match disambiguation
 *    («محمد» -> lists both «محمد صالح» and «محمد علي» with real balances + clickable chips).
 *  - Remembers conversation context (active party, topic, category, period) for natural multi-turn
 *    follow-ups («والشهر اللي فات؟», «والدخل؟», «والصافي؟», «وكم له عندي؟», «والمتأخرين؟»).
 *  - Generates real-data starter chips, contextual follow-ups, one-tap action buttons, and
 *    per-book session persistence.
 */

import { addAmounts, minor, subtractAmounts, type Minor } from '../../domain/money';
import type { Party } from '../../domain/types';
import {
  answerAsk,
  askLocally,
  matchAskQuery,
  partyInQuestion,
  periodIn,
  resolvePeriod,
  spanWord,
  type AskAnswer,
  type AskData,
  type AskPeriod,
} from '../../lib/ask';
import {
  cashboxSums,
  cashRowsOf,
  groupedSums,
  moneyText,
  netOf,
  orderedTotals,
  partyAccountSums,
  sideBalances,
  sumsOf,
} from '../../lib/compute';
import { normalizeSpeech } from '../../lib/voiceLexicon';
import { isDebtCashName } from '../cashbook/reserved';
import {
  buildAllDebtsOverviewAnswer,
  dialectPeriodIn,
  matchDialectOrPlanLocally,
  normalizeDialect,
} from './dialectEngine';
import { lookupLearnedPhrase } from './phraseMemory';
import { runSemanticNlu } from './semanticNlu';
import { classifyAskIntent, extractItemQueryFromAsk, matchesItemInBookText } from '../../lib/nlu';
import { computePlan } from '../../lib/plan';

export type BotTopic =
  | 'cashbox'
  | 'expenses'
  | 'income'
  | 'net_summary'
  | 'top_expense'
  | 'debts'
  | 'payables'
  | 'overdue'
  | 'party'
  | 'category'
  | 'last'
  | 'greeting'
  | 'thanks'
  | 'help'
  | 'unknown';

export interface BotContext {
  readonly topic: BotTopic | null;
  readonly partyId: string | null;
  readonly partyName: string | null;
  readonly category: string | null;
  readonly period?: AskPeriod | null;
}

export const EMPTY_BOT_CONTEXT: BotContext = {
  topic: null,
  partyId: null,
  partyName: null,
  category: null,
  period: null,
};

export interface BotReplyAction {
  readonly id: string;
  readonly label: string;
  readonly kind: 'navigate' | 'export_party' | 'export_report' | 'whatsapp';
  readonly path?: '/cashbook' | '/debts' | '/budgets';
  readonly partyId?: string;
  readonly phone?: string | null;
  readonly whatsappText?: string;
}

export interface StoredUserMessage {
  readonly id: string;
  readonly role: 'user';
  readonly text: string;
  readonly time: string;
}

export interface StoredAssistantMessage {
  readonly id: string;
  readonly role: 'assistant';
  readonly answer: AskAnswer;
  readonly time: string;
  readonly topic: BotTopic;
  readonly partyId?: string | null;
  readonly partyName?: string | null;
  readonly actions?: readonly BotReplyAction[];
  readonly customFollowups?: readonly string[];
  readonly learnedNote?: string;
}

export type BotChatMessage = StoredUserMessage | StoredAssistantMessage;

export interface BotLocalResolution {
  readonly answer: AskAnswer;
  readonly topic: BotTopic;
  readonly matchedParty: Party | null;
  readonly resolvedQuestion: string;
  readonly period: AskPeriod | null;
  readonly customFollowups?: readonly string[];
  readonly learnedNote?: string;
}

function normArabic(raw: string): string {
  return raw
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[؟?!،,.:\-—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripDefiniteArticle(word: string): string {
  return word.length > 4 && word.startsWith('ال') ? word.slice(2) : word;
}

/** Words that must never trigger a partial party-name match by accident. */
const PARTY_STOP_WORDS = new Set([
  'كم',
  'كام',
  'قديش',
  'بكم',
  'باقي',
  'عند',
  'عنده',
  'عندي',
  'علي',
  'عليه',
  'عليها',
  'عليهم',
  'له',
  'لها',
  'لهم',
  'لي',
  'من',
  'منه',
  'مين',
  'منو',
  'ايش',
  'شو',
  'وش',
  'حساب',
  'حسابه',
  'رصيد',
  'رصيدي',
  'رصيده',
  'كشف',
  'تفاصيل',
  'ملخص',
  'دين',
  'ديون',
  'ديوني',
  'ذمم',
  'فلوس',
  'فلوسي',
  'مبلغ',
  'صرفت',
  'مصروف',
  'مصاريف',
  'مصاريفي',
  'انفقت',
  'دفعت',
  'دخل',
  'دخلي',
  'دخلني',
  'ايراد',
  'ايرادات',
  'مبيعات',
  'مبيعاتي',
  'ربح',
  'ربحت',
  'ارباح',
  'صافي',
  'فائض',
  'عجز',
  'خساره',
  'صندوق',
  'الصندوق',
  'بالصندوق',
  'الخزينه',
  'خزينه',
  'درج',
  'كاش',
  'معي',
  'معاي',
  'اليوم',
  'امس',
  'امبارح',
  'البارحه',
  'شهر',
  'الشهر',
  'اسبوع',
  'الاسبوع',
  'سنه',
  'السنه',
  'عام',
  'العام',
  'الماضي',
  'الماضيه',
  'السابق',
  'الحالي',
  'اللي',
  'فات',
  'فاتت',
  'هذا',
  'هذه',
  'ده',
  'دي',
  'اخر',
  'حركه',
  'عمليه',
  'دفعه',
  'قيد',
  'اكثر',
  'اكبر',
  'اعلي',
  'بند',
  'فئه',
  'شي',
  'شيء',
  'متاخر',
  'متاخره',
  'متاخرين',
  'موردين',
  'عملاء',
  'الناس',
  'شركه',
  'مؤسسه',
  'محل',
  'محلات',
  'مكتب',
  'بقاله',
  'سوبر',
  'ماركت',
  'ابو',
  'ام',
  'بن',
  'عبد',
  'السوق',
  'الوضع',
  'المالي',
  'تقرير',
  'سداد',
  'موعد',
  'مستحقات',
  'استحقاقات',
  'مطلوب',
  'اجل',
]);

/**
 * Matches a party from a question:
 *  1) Exact full-name match (longest name wins, preserving «أبو أحمد» > «أحمد»).
 *  2) Unique or multi-match partial token match against active parties (e.g. «سالم» -> «سالم العتيبي»).
 */
export function findMatchingParties(
  rawQuestion: string,
  parties: readonly Party[],
): { readonly exact: Party | null; readonly partial: readonly Party[] } {
  const exact = partyInQuestion(rawQuestion, parties);
  if (exact !== null) {
    return { exact, partial: [] };
  }

  const qNorm = normArabic(rawQuestion);
  if (qNorm === '') return { exact: null, partial: [] };

  const qTokens = qNorm
    .split(' ')
    .map((w) => w.replace(/^ل/, '').trim())
    .filter(
      (w) => w.length >= 3 && !PARTY_STOP_WORDS.has(w) && !PARTY_STOP_WORDS.has(stripDefiniteArticle(w)),
    );

  if (qTokens.length === 0) return { exact: null, partial: [] };

  const activeParties = parties.filter((p) => p.archivedAt === null);
  const candidates: Party[] = [];
  const seen = new Set<string>();

  for (const party of activeParties) {
    const pTokens = normArabic(party.name)
      .split(' ')
      .filter((t) => t.length >= 3 && !PARTY_STOP_WORDS.has(t));
    if (pTokens.length === 0) continue;

    const matched = qTokens.some((qt) => {
      const qtStripped = stripDefiniteArticle(qt);
      return pTokens.some((pt) => pt === qt || stripDefiniteArticle(pt) === qtStripped);
    });

    if (matched && !seen.has(party.id)) {
      seen.add(party.id);
      candidates.push(party);
    }
  }

  return { exact: null, partial: candidates };
}

/** Format a currency-to-Minor map with displayCurrency first, skipping zero entries. */
function formatCurrencyMap(
  totals: ReadonlyMap<string, Minor>,
  displayCurrency: string,
  marked = false,
): readonly string[] {
  return orderedTotals(totals, displayCurrency).map((item) =>
    moneyText(item.amountMinor, item.currency, marked),
  );
}

function sumCurrencyMaps(maps: readonly ReadonlyMap<string, Minor>[]): Map<string, Minor> {
  const out = new Map<string, Minor>();
  for (const m of maps) {
    for (const [currency, amount] of m) {
      if (amount <= 0) continue;
      out.set(currency, addAmounts(out.get(currency) ?? minor(0), amount));
    }
  }
  return out;
}

/** Pure conversational greeting / thanks / help detection (strictly anchored so real queries never false-trigger). */
function matchConversationalIntent(n: string): 'greeting' | 'thanks' | 'help' | null {
  if (
    /^(السلام عليكم( ورحمه الله( وبركاته)?)?|وعليكم السلام|سلام عليكم|سلام|مرحبا( بك)?|اهلا( وسهلا| بك| فيك)?|هلا( والله| بك)?|صباح الخير|صباح النور|مساء الخير|مساء النور|هاي|هلو|ازيك|كيف حالك|كيفك|شلونك|شخبارك|اخبارك)(\s+(يا\s+)?(بوت|مساعد|قيد|اخي|صديقي))?$/.test(
      n,
    )
  ) {
    return 'greeting';
  }
  if (
    /^(شكرا( جزيلا| لك)?|مشكور|تسلم( ايدك| لي)?|يعطيك العافيه|الله يعافيك|جزاك الله خير|ممتاز|رائع|تمام|حلو|كفو|يسلمو)(\s+(يا\s+)?(بوت|قيد|بطل))?$/.test(
      n,
    )
  ) {
    return 'thanks';
  }
  if (
    /^(مساعده|ساعدني|ايش تقدر تسوي|شو تقدر تسوي|وش تقدر تسوي|وش تسوي|ايش تسوي|كيف استخدمك|كيف تشتغل|وش اسالك|ايش اسالك|الاوامر|خيارات|قائمه الاسئله)$/.test(
      n,
    )
  ) {
    return 'help';
  }
  return null;
}

function buildGreetingAnswer(data: AskData): AskAnswer {
  const cashLines = formatCurrencyMap(cashboxSums(data), data.displayCurrency, true);
  const lines: string[] = [];
  if (cashLines.length > 0) {
    lines.push(`رصيد الصندوق الآن: ${cashLines.join(' · ')}`);
  }
  return {
    kind: 'answer',
    headline: 'أهلاً بك! أنا بوت قيّد — اسألني عن رصيدك، مصاريفك، صافي الربح، أو حساب أي عميل.',
    period: 'متصل بدفترك',
    lines,
    understoodAs: 'ترحيب',
  };
}

function buildThanksAnswer(): AskAnswer {
  return {
    kind: 'answer',
    headline: 'العفو! جاهز لأي سؤال ثاني عن دفترك في أي وقت.',
    period: 'بوت قيّد',
    lines: [],
    understoodAs: 'شكر',
  };
}

function buildHelpAnswer(): AskAnswer {
  return {
    kind: 'answer',
    headline: 'أقدر أحسب لك من دفترك مباشرة وبسرعة:',
    period: 'قدرات بوت قيّد',
    lines: [
      '• رصيد الصندوق، الدخل، المصاريف، وصافي الربح (اليوم، أمس، الأسبوع، الشهر، السنة)',
      '• أكثر بند صرف أو مصروف أي فئة مسجّلة في دفترك',
      '• حساب أي عميل أو مورد، الديون اللي لك واللي عليك، والديون المتأخرة',
    ],
    understoodAs: 'مساعدة',
  };
}

/** Computes Net Profit / Financial Summary for any period using pure Minor arithmetic per currency. */
function buildNetSummaryAnswer(
  period: AskPeriod | undefined,
  data: AskData,
  includeCashbox: boolean,
): AskAnswer {
  const span = resolvePeriod(period, data.today);
  const word = spanWord(period);
  const rows = cashRowsOf(data, { span });
  const incomeMap = sumsOf(rows.filter((r) => r.kind === 'INCOME'));
  const expenseMap = sumsOf(rows.filter((r) => r.kind === 'EXPENSE'));
  const netMap = netOf(rows);

  const currencies = new Set<string>([...incomeMap.keys(), ...expenseMap.keys(), ...netMap.keys()]);
  if (currencies.size === 0) {
    const lines: string[] = [];
    if (includeCashbox) {
      const box = formatCurrencyMap(cashboxSums(data), data.displayCurrency, true);
      if (box.length > 0) lines.push(`رصيد الصندوق الكلي: ${box.join(' · ')}`);
    }
    return {
      kind: 'answer',
      headline: `ملخص ${word}: ما في دخل أو مصروف مسجّل.`,
      period: span.label,
      lines,
      understoodAs: `ملخص ${word}`,
    };
  }

  const orderedCurrencies = [...currencies].sort((a, b) => {
    if (a === data.displayCurrency) return -1;
    if (b === data.displayCurrency) return 1;
    return a.localeCompare(b);
  });

  const primaryCurrency = orderedCurrencies[0]!;
  const primaryInc = incomeMap.get(primaryCurrency) ?? minor(0);
  const primaryExp = expenseMap.get(primaryCurrency) ?? minor(0);
  const primaryNet = subtractAmounts(primaryInc, primaryExp);

  const headline =
    primaryNet < 0
      ? `صافي ${word}: ${moneyText(primaryNet, primaryCurrency, true)}`
      : primaryNet === 0
        ? `صافي ${word}: متعادل (0)`
        : `صافي ${word}: فائض ${moneyText(primaryNet, primaryCurrency)}`;

  const lines: string[] = [
    `الدخل: ${moneyText(primaryInc, primaryCurrency)}`,
    `المصاريف: ${moneyText(primaryExp, primaryCurrency)}`,
  ];

  for (const currency of orderedCurrencies.slice(1)) {
    const inc = incomeMap.get(currency) ?? minor(0);
    const exp = expenseMap.get(currency) ?? minor(0);
    const net = subtractAmounts(inc, exp);
    lines.push(
      `عملة أخرى: صافي ${moneyText(net, currency, true)} (دخل ${moneyText(inc, currency)} · مصروف ${moneyText(exp, currency)})`,
    );
  }

  if (includeCashbox) {
    const box = formatCurrencyMap(cashboxSums(data), data.displayCurrency, true);
    if (box.length > 0) {
      lines.push(`رصيد الصندوق الآن: ${box.join(' · ')}`);
    }
  }

  return {
    kind: 'answer',
    headline,
    period: span.label,
    lines,
    understoodAs: includeCashbox ? `ملخص ${word}` : `صافي ${word}`,
  };
}

/** Computes what the merchant OWES suppliers/others (PAYABLE balances). */
function buildPayablesAnswer(data: AskData): AskAnswer {
  const payables = sideBalances(data, 'PAYABLE');
  const active = payables.filter((item) => {
    const formatted = formatCurrencyMap(item.sums, data.displayCurrency);
    return (
      formatted.length > 0 && orderedTotals(item.sums, data.displayCurrency).some((t) => t.amountMinor > 0)
    );
  });

  if (active.length === 0) {
    return {
      kind: 'answer',
      headline: 'ما عليك أي ديون مسجّلة للغير حالياً.',
      period: 'حتى اليوم',
      lines: [],
      understoodAs: 'الديون اللي عليك',
    };
  }

  const grandTotals = sumCurrencyMaps(active.map((item) => item.sums));
  const totalStrings = formatCurrencyMap(grandTotals, data.displayCurrency);
  const detailLines = active.slice(0, 6).map((item) => {
    const perCurr = orderedTotals(item.sums, data.displayCurrency)
      .filter((t) => t.amountMinor > 0)
      .map((t) => moneyText(t.amountMinor, t.currency));
    return `• ${item.name}: ${perCurr.join(' · ')}`;
  });

  if (totalStrings.length > 1) {
    detailLines.unshift(`باقي العملات: ${totalStrings.slice(1).join(' · ')}`);
  }

  return {
    kind: 'answer',
    headline: `إجمالي اللي عليك: ${totalStrings[0] ?? '0'} (${String(active.length)} ${active.length === 1 ? 'حساب' : 'حسابات'})`,
    period: 'حتى اليوم',
    lines: detailLines,
    understoodAs: 'الديون اللي عليك',
  };
}

/** Computes total receivables owed TO the merchant across all customers. */
function buildTotalReceivablesAnswer(data: AskData): AskAnswer {
  const receivables = sideBalances(data, 'RECEIVABLE').filter((item) =>
    orderedTotals(item.sums, data.displayCurrency).some((t) => t.amountMinor > 0),
  );

  if (receivables.length === 0) {
    return {
      kind: 'answer',
      headline: 'ما لك أي ديون قائمة عند العملاء حالياً.',
      period: 'حتى اليوم',
      lines: [],
      understoodAs: 'إجمالي الديون اللي لك',
    };
  }

  const grandTotals = sumCurrencyMaps(receivables.map((item) => item.sums));
  const totalStrings = formatCurrencyMap(grandTotals, data.displayCurrency);
  const detailLines = receivables.slice(0, 6).map((item) => {
    const perCurr = orderedTotals(item.sums, data.displayCurrency)
      .filter((t) => t.amountMinor > 0)
      .map((t) => moneyText(t.amountMinor, t.currency));
    return `• ${item.name}: ${perCurr.join(' · ')}`;
  });

  if (totalStrings.length > 1) {
    detailLines.unshift(`باقي العملات: ${totalStrings.slice(1).join(' · ')}`);
  }

  return {
    kind: 'answer',
    headline: `إجمالي الديون اللي لك: ${totalStrings[0] ?? '0'} (${String(receivables.length)} ${receivables.length === 1 ? 'عميل' : 'عملاء'})`,
    period: 'حتى اليوم',
    lines: detailLines,
    understoodAs: 'إجمالي الديون اللي لك',
  };
}

/**
 * «صافي الديون»: what the two sides of the book come to when one is set against the other, in each currency.
 *
 * The debts screen already prints this figure beside the same words («فائض لصالحك» / «مستحق عليك»), and the ask reads
 * the same open debts it reads, so the two screens cannot disagree. A currency is never set against another one.
 */
function buildDebtsNetAnswer(data: AskData): AskAnswer {
  const open = data.openDebts;
  if (open === undefined) {
    return {
      kind: 'unknown',
      headline: 'ما أقدر أقرأ الديون من هنا. افتح شاشة الديون وأسألني مرة ثانية.',
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  const receivable = new Map<string, Minor>();
  const payable = new Map<string, Minor>();
  for (const debt of open) {
    const side = debt.side === 'RECEIVABLE' ? receivable : payable;
    side.set(debt.currency, addAmounts(side.get(debt.currency) ?? minor(0), debt.remainingMinor));
  }
  const currencies = [...new Set([...receivable.keys(), ...payable.keys()])].sort((a, b) =>
    a === data.displayCurrency ? -1 : b === data.displayCurrency ? 1 : a.localeCompare(b),
  );
  if (currencies.length === 0) {
    return {
      kind: 'answer',
      headline: 'ما في ديون قائمة، فما في صافي.',
      period: 'حتى اليوم',
      lines: [],
      understoodAs: 'صافي الديون',
    };
  }
  const netOf = (currency: string): Minor =>
    subtractAmounts(receivable.get(currency) ?? minor(0), payable.get(currency) ?? minor(0));
  const word = (net: Minor): string =>
    net > 0 ? 'فائض لصالحك' : net < 0 ? 'مستحق عليك' : 'الحسابات متوازنة';
  const figure = (net: Minor, currency: string): string =>
    `${moneyText(net < 0 ? minor(-net) : net, currency)} ${word(net)}`;

  const first = currencies[0]!;
  const rest = currencies.slice(1);
  return {
    kind: 'answer',
    headline: `صافي الديون: ${figure(netOf(first), first)}`,
    period: 'حتى اليوم',
    lines: rest.length > 0 ? [`باقي العملات: ${rest.map((c) => figure(netOf(c), c)).join(' · ')}`] : [],
    understoodAs: 'صافي الديون',
  };
}

/**
 * «كم تحصيل الشهر»: the money that came in against debts.
 *
 * It is not income — the cashbook prints it as its own line and the reports leave it out of sales — so an income figure
 * under the collections name is a different number wearing the right word.
 */
function buildCollectionsAnswer(period: AskPeriod | undefined, data: AskData): AskAnswer {
  const span = resolvePeriod(period, data.today);
  const word = spanWord(period);
  const rows = cashRowsOf(data, { span }).filter(
    (row) => row.kind === 'INCOME' && isDebtCashName(row.category),
  );
  const totals = formatCurrencyMap(sumsOf(rows), data.displayCurrency);
  if (totals.length === 0) {
    return {
      kind: 'answer',
      headline: `ما في تحصيل مسجّل ${word}.`,
      period: span.label,
      lines: [],
      understoodAs: `تحصيل الديون ${word}`,
    };
  }
  return {
    kind: 'answer',
    headline: `تحصيل الديون ${word}: ${totals[0]!}`,
    period: span.label,
    lines: totals.slice(1).map((line) => `باقي العملات: ${line}`),
    understoodAs: `تحصيل الديون ${word}`,
  };
}

/** Computes overdue receivable accounts where a non-reversed DEBT has dueDate <= today and remaining balance > 0. */
function buildOverdueDebtsAnswer(data: AskData): AskAnswer {
  const reversedIds = new Set<string>();
  for (const e of data.entries) {
    if (e.reversesEntryId !== null) reversedIds.add(e.reversesEntryId);
  }

  const earliestDueByParty = new Map<string, string>();
  for (const e of data.entries) {
    if (e.side !== 'RECEIVABLE' || e.type !== 'DEBT') continue;
    if (e.reversesEntryId !== null || reversedIds.has(e.id)) continue;
    if (e.dueDate === null || e.dueDate > data.today) continue;
    const prev = earliestDueByParty.get(e.partyId);
    if (prev === undefined || e.dueDate < prev) {
      earliestDueByParty.set(e.partyId, e.dueDate);
    }
  }

  const overdueRows: { party: Party; sums: Map<string, Minor>; dueDate: string }[] = [];
  for (const [partyId, dueDate] of earliestDueByParty) {
    const party = data.parties.find((p) => p.id === partyId);
    if (party === undefined) continue;
    const sums = partyAccountSums(data, partyId, 'RECEIVABLE');
    const positiveEntries = orderedTotals(sums, data.displayCurrency).filter((t) => t.amountMinor > 0);
    if (positiveEntries.length === 0) continue;
    overdueRows.push({ party, sums, dueDate });
  }

  overdueRows.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  if (overdueRows.length === 0) {
    return {
      kind: 'answer',
      headline: 'ممتاز! ما في ديون متأخرة عن موعد سدادها.',
      period: `حتى ${data.today}`,
      lines: [],
      understoodAs: 'الديون المتأخرة',
    };
  }

  const grandTotals = sumCurrencyMaps(overdueRows.map((r) => r.sums));
  const totalStrings = formatCurrencyMap(grandTotals, data.displayCurrency);
  const lines = overdueRows.slice(0, 6).map((r) => {
    const amounts = orderedTotals(r.sums, data.displayCurrency)
      .filter((t) => t.amountMinor > 0)
      .map((t) => moneyText(t.amountMinor, t.currency));
    const tag = r.dueDate === data.today ? 'يستحق اليوم' : `منذ ${r.dueDate}`;
    return `• ${r.party.name}: ${amounts.join(' · ')} (${tag})`;
  });

  return {
    kind: 'answer',
    headline: `ديون متأخرة على ${String(overdueRows.length)} ${overdueRows.length === 1 ? 'عميل' : 'عملاء'}: ${totalStrings[0] ?? ''}`,
    period: `حتى ${data.today}`,
    lines,
    understoodAs: 'الديون المتأخرة',
  };
}

/** Builds a rich, practical single-party profile (receivable + payable + last movement date). */
function buildPartyProfileAnswer(party: Party, data: AskData): AskAnswer {
  const recSums = partyAccountSums(data, party.id, 'RECEIVABLE');
  const paySums = partyAccountSums(data, party.id, 'PAYABLE');
  const recList = orderedTotals(recSums, data.displayCurrency)
    .filter((t) => t.amountMinor > 0)
    .map((t) => moneyText(t.amountMinor, t.currency));
  const payList = orderedTotals(paySums, data.displayCurrency)
    .filter((t) => t.amountMinor > 0)
    .map((t) => moneyText(t.amountMinor, t.currency));

  const reversedIds = new Set<string>();
  for (const e of data.entries) {
    if (e.reversesEntryId !== null) reversedIds.add(e.reversesEntryId);
  }
  const activeEntries = data.entries
    .filter((e) => e.partyId === party.id && e.reversesEntryId === null && !reversedIds.has(e.id))
    .slice()
    .sort((a, b) =>
      a.entryDate < b.entryDate ? 1 : a.entryDate > b.entryDate ? -1 : b.createdAt - a.createdAt,
    );

  const lines: string[] = [];
  let headline: string;

  if (recList.length > 0) {
    headline = `${party.name} باقي عليه ${recList[0]!}`;
    if (recList.length > 1) lines.push(`عملات أخرى عليه: ${recList.slice(1).join(' · ')}`);
    if (payList.length > 0) lines.push(`له عندك: ${payList.join(' · ')}`);
  } else if (payList.length > 0) {
    headline = `${party.name} له عندك ${payList[0]!}`;
    if (payList.length > 1) lines.push(`عملات أخرى له: ${payList.slice(1).join(' · ')}`);
  } else {
    headline = `حساب ${party.name} مصفّى — ما عليه ولا له شيء حالياً.`;
  }

  const latest = activeEntries[0];
  if (latest !== undefined) {
    const typeLabel = latest.type === 'PAYMENT' ? 'دفعة' : 'قيد دين';
    lines.push(
      `آخر حركة: ${typeLabel} ${moneyText(latest.amountMinor, latest.currency)} بتاريخ ${latest.entryDate}`,
    );
  }

  return {
    kind: 'answer',
    headline,
    period: 'حتى اليوم',
    lines,
    understoodAs: `حساب ${party.name}`,
  };
}

/** Builds a clean disambiguation answer when multiple parties share a first name (e.g. «محمد»). */
function buildAmbiguousPartiesAnswer(matches: readonly Party[], data: AskData): BotLocalResolution {
  const lines = matches.slice(0, 5).map((p) => {
    const rec = orderedTotals(partyAccountSums(data, p.id, 'RECEIVABLE'), data.displayCurrency)
      .filter((t) => t.amountMinor > 0)
      .map((t) => moneyText(t.amountMinor, t.currency));
    const pay = orderedTotals(partyAccountSums(data, p.id, 'PAYABLE'), data.displayCurrency)
      .filter((t) => t.amountMinor > 0)
      .map((t) => moneyText(t.amountMinor, t.currency));

    if (rec.length > 0) return `• ${p.name}: باقي عليه ${rec.join(' · ')}`;
    if (pay.length > 0) return `• ${p.name}: له عندك ${pay.join(' · ')}`;
    return `• ${p.name}: الحساب مصفّى (0)`;
  });

  return {
    answer: {
      kind: 'answer',
      headline: `لقيت ${String(matches.length)} حسابات بهذا الاسم:`,
      period: 'حتى اليوم',
      lines,
      understoodAs: 'أكثر من حساب بنفس الاسم',
    },
    topic: 'debts',
    matchedParty: null,
    resolvedQuestion: 'مين عليه دين؟',
    period: null,
    customFollowups: matches.slice(0, 3).map((p) => `كم باقي عند ${p.name}؟`),
  };
}

/** Matches a custom category that actually exists in the user's cashRows (e.g. «صيانة», «شحن», «إنترنت»). */
function dynamicCategoryIn(normalizedQuestion: string, data: AskData): string | null {
  const distinct = [
    ...new Set(data.cashRows.filter((r) => !r.cancelled).map((r) => r.category.trim())),
  ].filter((c) => c !== '');
  // Longest category name wins
  distinct.sort((a, b) => b.length - a.length);

  const qTokens = normalizedQuestion.split(' ').map(stripDefiniteArticle);
  for (const cat of distinct) {
    const catNorm = normArabic(cat);
    const catStripped = stripDefiniteArticle(catNorm);
    if (
      normalizedQuestion.includes(catNorm) ||
      (catStripped.length >= 3 && normalizedQuestion.includes(catStripped))
    ) {
      return cat;
    }
    const catWords = catNorm.split(' ').filter((w) => w.length >= 3);
    if (catWords.length > 0 && catWords.some((cw) => qTokens.includes(stripDefiniteArticle(cw)))) {
      return cat;
    }
  }
  return null;
}

/** Top spending breakdown answer with top 3 categories in lines. */
function buildTopSpendingBreakdownAnswer(period: AskPeriod | undefined, data: AskData): AskAnswer {
  const base = answerAsk({ intent: 'TOP_CATEGORY', period }, data);
  const span = resolvePeriod(period, data.today);
  const totals = groupedSums(data, span, 'EXPENSE', data.displayCurrency, (row) => row.category);
  const sorted = [...totals.entries()].filter(([, amount]) => amount > 0).sort((a, b) => b[1] - a[1]);

  if (sorted.length <= 1) return base;
  const extraLines = sorted
    .slice(1, 4)
    .map(
      ([category, amount], idx) =>
        `${String(idx + 2)}. ${category}: ${moneyText(amount, data.displayCurrency)}`,
    );

  return {
    ...base,
    lines: extraLines,
  };
}

/**
 * Classifies what topic a question/answer relates to so follow-ups and reply actions stay relevant.
 */
export function detectBotTopic(question: string, answer: AskAnswer, matchedParty: Party | null): BotTopic {
  if (answer.kind === 'unknown') return 'unknown';
  if (matchedParty !== null) return 'party';
  const q = normArabic(question);
  const u = normArabic(answer.understoodAs ?? '');
  const combined = `${q} ${u}`;

  if (u === 'ترحيب') return 'greeting';
  if (u === 'شكر') return 'thanks';
  if (u === 'مساعده') return 'help';
  if (/(متاخر|متاخره|فات موعد)/.test(combined)) return 'overdue';
  if (/(الديون اللي عليك|علي ديون|له عندي|للموردين|مطلوب مني)/.test(combined)) return 'payables';
  if (/(صافي|ربح|ملخص|فائض|الوضع المالي)/.test(combined)) return 'net_summary';
  if (/(صندوق|خزينه|درج|رصيد الصندوق|معي كم|كم معاي|كم عندي كاش|كم في الصندوق|رصيدي|فلوسي)/.test(combined))
    return 'cashbox';
  if (/(اخر حركه|اخر عمليه|اخر قيد)/.test(combined)) return 'last';
  if (/(اكثر|اكبر|اعلي|اغلب|توزيع).*(صرف|بند|فئه|شيء|مصروف|مصاريف)/.test(combined)) return 'top_expense';
  if (/(مين عليه|من عليه|ديون|ذمم|مستحقات|مطالب|مديون|الديون)/.test(combined)) return 'debts';
  if (/(دخل|ايراد|مبيعات|قبضت|استلمت|حصلت)/.test(combined)) return 'income';
  if (/(صرفت علي|مصروف علي|بند)/.test(combined)) return 'category';
  if (/(صرفت|مصروف|مصاريف|انفقت|نفقات|دفعت)/.test(combined)) return 'expenses';
  return 'cashbox';
}

/**
 * Resolves short conversational follow-up questions against the previous turn's context.
 */
export function resolveQuestionWithContext(
  rawQuestion: string,
  context: BotContext,
  data: AskData,
): { readonly resolved: string; readonly matchedParty: Party | null; readonly usedContext: boolean } {
  const trimmed = rawQuestion.trim();
  const explicitParty = partyInQuestion(trimmed, data.parties);
  if (explicitParty !== null) {
    return { resolved: trimmed, matchedParty: explicitParty, usedContext: false };
  }

  const n = normArabic(trimmed);
  const wordCount = n === '' ? 0 : n.split(' ').length;

  // 1. Period-only follow-ups (e.g. "وأمس؟", "والشهر اللي فات؟", "وهذه السنة؟", "واليوم؟", "والأسبوع الماضي؟")
  const periodFollowup =
    /^(و\s*)?(اليوم|النهارده|امس|البارحه|امبارح|هذا الشهر|الشهر ده|الشهر الحالي|الشهر الماضي|الشهر اللي فات|الشهر السابق|هذا الاسبوع|الاسبوع ده|الاسبوع الماضي|الاسبوع اللي فات|اخر اسبوع|هذه السنه|السنه دي|السنه الماضيه|السنه اللي فاتت)$/.exec(
      n,
    );
  if (periodFollowup !== null && context.topic !== null) {
    const span = periodFollowup[2] ?? '';
    if (context.topic === 'expenses') {
      return { resolved: `كم صرفت ${span}؟`, matchedParty: null, usedContext: true };
    }
    if (context.topic === 'income') {
      return { resolved: `كم الدخل ${span}؟`, matchedParty: null, usedContext: true };
    }
    if (context.topic === 'net_summary') {
      return { resolved: `صافي الربح ${span}؟`, matchedParty: null, usedContext: true };
    }
    if (context.topic === 'top_expense') {
      return { resolved: `أكثر بند صرفت عليه ${span}؟`, matchedParty: null, usedContext: true };
    }
    if (context.topic === 'category' && context.category !== null) {
      return {
        resolved: `كم صرفت على ${context.category} ${span}؟`,
        matchedParty: null,
        usedContext: true,
      };
    }
  }

  // 2. Topic-switch follow-ups that inherit the previous period (e.g. after "كم صرفت أمس؟" -> "والدخل؟", "والصافي؟", "وأكثر بند؟")
  const ctxPeriodText =
    context.period !== undefined && context.period !== null ? ` ${spanWord(context.period)}` : '';
  if (wordCount <= 4 && context.topic !== null) {
    if (/^(و\s*)?(كم\s+)?(الدخل|دخل|الايراد|الايرادات|المبيعات)$/.test(n)) {
      return { resolved: `كم الدخل${ctxPeriodText}؟`, matchedParty: null, usedContext: true };
    }
    if (/^(و\s*)?(كم\s+)?(المصاريف|المصروف|مصاريف|صرفت)$/.test(n)) {
      return { resolved: `كم صرفت${ctxPeriodText}؟`, matchedParty: null, usedContext: true };
    }
    if (/^(و\s*)?(كم\s+)?(الصافي|صافي|الربح|ربحت)$/.test(n)) {
      return { resolved: `صافي الربح${ctxPeriodText}؟`, matchedParty: null, usedContext: true };
    }
    if (/^(و\s*)?(اكثر بند|اكبر مصروف|اعلي مصروف)$/.test(n)) {
      return { resolved: `أكثر بند صرفت عليه${ctxPeriodText}؟`, matchedParty: null, usedContext: true };
    }
    if (/^(و\s*)?(المتاخرين|المتاخره|مين متاخر|الديون المتاخره)$/.test(n)) {
      return { resolved: 'الديون المتأخرة', matchedParty: null, usedContext: true };
    }
    if (/^(و\s*)?(مين له عندي|اللي علي|الموردين|كم علي)$/.test(n)) {
      return { resolved: 'مين له عندي فلوس؟', matchedParty: null, usedContext: true };
    }
  }

  // A sentence that names a collective is a question about the whole book, and it must never be read as a follow-up
  // about the last party in the conversation. «الناس اللي عندهم ليك كام» carries «عندهم», which the pronoun branch
  // below reads as «عنده» and answers about the previous customer - a figure the merchant did not ask for.
  const namesCollective =
    /(?:^|\s)(الناس|الكل|العالم|الجميع|العملاء|الزباين|الموردين|المورد|الموزع|الغير|للناس|للكل)(?=\s|$)/.test(
      n,
    );

  // 3. Pronoun follow-ups referring to the active party in context
  if (!namesCollective && context.partyId !== null && context.partyName !== null && wordCount <= 6) {
    const contextParty = data.parties.find((p) => p.id === context.partyId) ?? null;
    if (contextParty !== null) {
      // A spend word in the question means the pronoun belongs to the sentence, not to the party in context:
      // «أيش أكثر شيء صرفت عليه؟» asks what the money went on, and answering it with that customer's balance is a
      // figure the merchant did not ask for.
      const speaksOfSpending = /(صرفت|دفعت|انفقت|اشتريت|مصروف|مصاريف|اكثر|اكبر|اعلي|بند|تصنيف)/.test(n);
      if (!speaksOfSpending) {
        if (/(له عندي|لها عندي|كم له|باقي له|له علي)/.test(n)) {
          return {
            resolved: `كم له عندي ${contextParty.name}؟`,
            matchedParty: contextParty,
            usedContext: true,
          };
        }
        if (/(تفاصيله|كشفه|ملخصه|اخر حركه|اخر دفعه|اخر عمليه|متي دفع)/.test(n)) {
          return {
            resolved: `تفاصيل حساب ${contextParty.name}`,
            matchedParty: contextParty,
            usedContext: true,
          };
        }
        if (/(عنده|عليه|حسابه|رصيده|باقي عليه|دينه|ديونه)/.test(n)) {
          return {
            resolved: `كم باقي عند ${contextParty.name}؟`,
            matchedParty: contextParty,
            usedContext: true,
          };
        }
      }
    }
  }

  return { resolved: trimmed, matchedParty: null, usedContext: false };
}

/**
 * Full practical local resolver for «بوت قيّد».
 * Handles greetings, thanks, help, context follow-ups, partial & ambiguous party matching,
 * net profit/summary, payables, overdue debts, total receivables, dynamic custom categories,
 * expanded colloquial synonyms, and all core `askLocally` queries — with 100% real local math.
 */
export function answerBotLocally(
  rawQuestion: string,
  context: BotContext,
  data: AskData,
  allowLearned = true,
): BotLocalResolution | null {
  const trimmed = rawQuestion.trim();
  if (trimmed === '') return null;

  // 0. On-device personal dialect memory (phrases the user previously taught the bot)
  if (allowLearned) {
    const learnedTarget = lookupLearnedPhrase(trimmed);
    if (learnedTarget !== null) {
      const fromLearned = answerBotLocally(learnedTarget, context, data, false);
      if (fromLearned !== null) {
        return {
          ...fromLearned,
          learnedNote: `فهمتها من عباراتك المحفوظة ← «${learnedTarget}»`,
        };
      }
    }
  }

  const normalizedRaw = normArabic(trimmed);
  const dialectNorm = normalizeDialect(trimmed);

  // A request to predict is not a question the book can answer, and the lexicon below refuses it in words. Answering
  // it here would print this month's figure to a merchant asking about next month.
  if (/(توقع|توقعات|بتوقع|توقّع|متوقع|تنبؤ|predict|forecast)/.test(normalizedRaw)) return null;

  // «كم الفرق بين اللي لك واللي عليك» names both sides of the debts, so it is the debts' own three figures and not a
  // period comparison. The branches below read «الفرق» as a month-against-month question and answered it with a spend
  // figure; declining here lets the lexicon answer it on the side it names.
  const namesMySide =
    /(?:^|\s)(?:اللي|الذي|الي)\s+(?:لك|ليك|لنا)(?=\s|$)/.test(normalizedRaw) ||
    /(?:^|\s)لك(?=\s|$)/.test(normalizedRaw);
  const namesTheirSide =
    /(?:^|\s)(?:اللي|الذي|الي)\s+(?:عليك|علي|عليا|علينا)(?=\s|$)/.test(normalizedRaw) ||
    /(?:^|\s)عليك(?=\s|$)/.test(normalizedRaw);
  if (namesMySide && namesTheirSide) return null;

  // 1. Conversational intents (pure greeting / thanks / help)
  const social = matchConversationalIntent(normalizedRaw);
  if (social === 'greeting') {
    return {
      answer: buildGreetingAnswer(data),
      topic: 'greeting',
      matchedParty: null,
      resolvedQuestion: trimmed,
      period: null,
    };
  }
  if (social === 'thanks') {
    return {
      answer: buildThanksAnswer(),
      topic: 'thanks',
      matchedParty: null,
      resolvedQuestion: trimmed,
      period: null,
    };
  }
  if (social === 'help') {
    return {
      answer: buildHelpAnswer(),
      topic: 'help',
      matchedParty: null,
      resolvedQuestion: trimmed,
      period: null,
    };
  }

  // 2. Resolve contextual follow-ups first (try raw then dialect-normalized)
  const ctxRes = resolveQuestionWithContext(trimmed, context, data);
  const resolved = ctxRes.usedContext ? ctxRes.resolved : dialectNorm !== '' ? dialectNorm : trimmed;
  const ctxParty = ctxRes.matchedParty;
  const n = normalizeDialect(resolved);
  const namedPeriod = dialectPeriodIn(resolved) ?? periodIn(trimmed);
  const effectivePeriod = namedPeriod === null || namedPeriod === 'THIS_MONTH' ? undefined : namedPeriod;

  // 3. Detailed party profile (e.g. «تفاصيل حساب سالم», «ملخص سالم», «كشف سالم»)
  const rawPartySearch =
    ctxParty !== null ? { exact: ctxParty, partial: [] } : findMatchingParties(resolved, data.parties);
  const rawResolvedParty =
    rawPartySearch.exact ?? (rawPartySearch.partial.length === 1 ? rawPartySearch.partial[0]! : null);

  // Guard: If a party is literally named «علي», don't hijack prepositional phrases like «كم علي ديون» or «كم صرفت على ...»
  const isAliPrepositionHijack =
    rawResolvedParty !== null &&
    normArabic(rawResolvedParty.name) === 'علي' &&
    !/(عند علي|حساب علي|كشف علي|تفاصيل علي|ملخص علي|له عندي علي|باقي علي علي|علي علي|ل علي)/.test(n) &&
    /(صرفت علي|مصروف علي|كم علي ديون|ديون علي|الديون اللي علي|لي وعلي|اللي لي واللي علي)/.test(n);

  const partySearch = isAliPrepositionHijack ? { exact: null, partial: [] } : rawPartySearch;
  const resolvedParty = isAliPrepositionHijack ? null : rawResolvedParty;

  // A question shaped like «كم باقي عند فلان» names a person. If the book holds nobody by that name, the answer is
  // that there is no such account - not another customer's balance, which is what a fuzzy match prints and what a
  // merchant would read as the balance of the person he asked about.
  const namesAPerson = /(باقي عند|كم عند)\s+(?!ي\b|نا\b|ك\b|ه\b|ها\b|هم\b|هي\b|هو\b)\S/.test(n);
  // «كم عندي ديون» and «كم علي ديون» name no person: they ask about the book, and the debt branches below answer them.
  const bookWideDebt = /(دين|ديون|ذمم|مستحقات|موردين|مورد|عملاء|سلف|اقساط)/.test(n);
  if (resolvedParty === null && partySearch.partial.length === 0 && namesAPerson && !bookWideDebt) {
    // A misspelt name his semantic layer can still recognise is answered by that layer, not refused here.
    const semantic = runSemanticNlu(resolved, data);
    // A typo of the name he typed is the same person; a different name is a different person. Two edits apart is a
    // typo («احمذ» for «أحمد»); «أبو أحمد» for «محمد صالح» is not, and answering it would print the wrong man's money.
    const named = /(?:باقي عند|كم عند)\s+(\S+)/.exec(n)?.[1] ?? '';
    const closeEnough =
      named !== '' &&
      semantic !== null &&
      semantic.matchedParty !== null &&
      Math.min(
        editsApart(normalizeSpeech(named), normalizeSpeech(semantic.matchedParty.name.split(' ')[0] ?? '')),
        editsApart(normalizeSpeech(named), normalizeSpeech(semantic.matchedParty.name)),
      ) <= 2;
    if (semantic !== null && semantic.matchedParty !== null && closeEnough) {
      return {
        answer: semantic.answer,
        topic: semantic.topic,
        matchedParty: semantic.matchedParty,
        resolvedQuestion: resolved,
        period: semantic.period,
      };
    }
    // Otherwise silence: the lexicon below says «ما لقيت حساباً باسم …» in words, and one refusal path is enough.
    // What must not happen is the fuzzy match answering with somebody else's balance.
    return null;
  }

  if (resolvedParty !== null && /(تفاصيل|ملخص|كشف|تقرير|حساب)/.test(n)) {
    return {
      answer: buildPartyProfileAnswer(resolvedParty, data),
      topic: 'party',
      matchedParty: resolvedParty,
      resolvedQuestion: resolved,
      period: null,
    };
  }

  // 4. Overdue debts («مين متأخر؟», «الديون المتأخرة», «استحقاقات اليوم», «فات موعده»)
  if (/(متاخر|متاخره|متاخرين|فات موعد|استحقاقات|مواعيد السداد|المتعث)/.test(n)) {
    return {
      answer: buildOverdueDebtsAnswer(data),
      topic: 'overdue',
      matchedParty: null,
      resolvedQuestion: resolved,
      period: null,
    };
  }

  // 4b. A question that names its side is answered on that side, before any classifier gets a vote.
  // «كم لك عند الناس» asks what people owe him and «كم عليك للناس» asks what he owes. On a book where the two sides
  // differ, an answer that carries the other side's figure is not a near miss: it is the merchant telling a supplier
  // he is owed money. A sentence that names both sides («كم لي وعلي») is left to the overview below.
  if (resolvedParty === null) {
    const saysMine = /(^|\s)(لك|لي|لنا)(?=\s|$)/.test(n);
    const saysYours = /(^|\s)(عليك|علي|علينا)(?=\s|$)/.test(n);
    const aboutTheBook = /(^|\s)(الناس|العملاء|الموردين|الغير|الكل|ديون|دين|الديون|الذمم)(?=\s|$)/.test(n);
    if (saysMine && !saysYours && aboutTheBook) {
      return {
        answer: buildTotalReceivablesAnswer(data),
        topic: 'debts',
        matchedParty: null,
        resolvedQuestion: resolved,
        period: null,
      };
    }
    if (saysYours && !saysMine && aboutTheBook) {
      return {
        answer: buildPayablesAnswer(data),
        topic: 'payables',
        matchedParty: null,
        resolvedQuestion: resolved,
        period: null,
      };
    }
  }

  // 4c. «صافي الديون» is the debts screen's net, and «تحصيل» is the cashbook's own line. Both share a word with a
  // cash figure («صافي» with the month net, «تحصيل» with income), so they are read before any classifier can send them
  // to the cash summary: a figure from a different question wearing the right words is worse than a refusal.
  if (resolvedParty === null) {
    const saysNet = /(^|\s)(صافي|صافى|الصافي|الصافى)(?=\s|$)/.test(n);
    const saysDebts = /(^|\s)(الديون|ديون|الذمم|ذمم|الدين|دين)(?=\s|$)/.test(n);
    if (saysNet && saysDebts) {
      return {
        answer: buildDebtsNetAnswer(data),
        topic: 'debts',
        matchedParty: null,
        resolvedQuestion: resolved,
        period: null,
      };
    }
    if (/(^|\s)(تحصيل|التحصيل|تحصيلات|التحصيلات|محصل|المحصل)(?=\s|$)/.test(n)) {
      return {
        answer: buildCollectionsAnswer(namedPeriod ?? undefined, data),
        topic: 'debts',
        matchedParty: null,
        resolvedQuestion: resolved,
        period: namedPeriod,
      };
    }
  }

  // 5 & 6. Semantic Debt-Direction Classifier (handles ANY word order: «كم لي ديون», «ديون لي», «كم لي فلوس»,
  // «كم باقي لي», «كم علينا ديون», «كم للموردين», «كم للناس عندي», «كم عندي ديون», «كم لي وعلي»)
  if (resolvedParty === null) {
    const hasDebtConcept =
      /(^|\s)(دين|ديون|ديوني|الديون|ذمم|الذمم|سلف|السلف|سلفه|اجل|الاجل|مستحقات|المستحقات|مديونيه|المديونيه|موردين|الموردين|للموردين|عملاء|العملاء)(?=\s|$)/.test(
        n,
      ) ||
      /(^|\s)(كم لي|اللي لي|لي كم|باقي لي|كم باقي لي|كم لنا|لنا كم|كم اطلب|فلوسي برا|لي برا|لي عند الناس|كم علي|اللي علي|علي كم|كم علينا|علينا كم|مطلوب مني|مين له عندي|من له عندي|علي فلوس|للناس عندي)(?=\s|$)/.test(
        n,
      );

    // Never match an unknown person's name after «عند <name>» (e.g. «كم باقي عند خالد»)
    const hasUnknownPartyAfterEnd =
      /(^|\s)عند\s+(?!الناس(?:\s|$)|العملاء(?:\s|$)|الموردين(?:\s|$)|الغير(?:\s|$)|مين(?:\s|$))/.test(n);

    if (
      hasDebtConcept &&
      !hasUnknownPartyAfterEnd &&
      !/(له عندي|لها عندي|لهم عندي)/.test(n.replace(/مين له عندي|من له عندي/g, ''))
    ) {
      const hasReceivableCue =
        /(^|\s)(لي|لنا|عند الناس|عند العملاء|علي الناس|علي العملاء|برا|اطلب|باقي لي|فلوسي برا|عملاء|العملاء)(?=\s|$)/.test(
          n,
        ) || /(اجمالي الديون|مجموع الديون|اجمالي الذمم|كم مجموع الديون)/.test(n);

      const withoutOnPeople = n.replace(/(علي الناس|علي العملاء)/g, '');
      const hasPayableCue =
        /(^|\s)(علي|علينا|ديوني|للناس|للغير|للموردين|موردين|الموردين|مطلوب مني|مين له عندي|من له عندي|للناس عندي)(?=\s|$)/.test(
          withoutOnPeople,
        );

      if (hasReceivableCue && !hasPayableCue) {
        return {
          answer: buildTotalReceivablesAnswer(data),
          topic: 'debts',
          matchedParty: null,
          resolvedQuestion: resolved,
          period: null,
        };
      }
      if (hasPayableCue && !hasReceivableCue) {
        return {
          answer: buildPayablesAnswer(data),
          topic: 'payables',
          matchedParty: null,
          resolvedQuestion: resolved,
          period: null,
        };
      }
    }
  }

  // 6b. Analytical root-NLU intents (daily average, profit/expense ratio, financial health check)
  // Run before generic Net/Expense rules so «متوسط مصروفي اليومي» or «نسبة الربح» aren't shadowed.
  if (resolvedParty === null && /(متوسط|معدل|نسب|بالمي|مئوي|كويس|جيد|زين|ممتاز|ربحان|خسران)/.test(n)) {
    const analytical = runSemanticNlu(resolved, data);
    if (analytical !== null) {
      return {
        answer: analytical.answer,
        topic: analytical.topic,
        matchedParty: analytical.matchedParty,
        resolvedQuestion: resolved,
        period: analytical.period,
      };
    }
  }

  // 7. Net Profit / Period Financial Summary («كم ربحت؟», «صافي الربح», «ملخص الشهر», «ملخص اليوم», «وضعي المالي»)
  if (
    resolvedParty === null &&
    !/(قارن|مقارنه|الفرق بين.*والشهر)/.test(n) &&
    /(صافي|ربح|ربحت|ارباح|فائض|الفرق بين الدخل والمصروف|ملخص|وضعي المالي|الوضع المالي|الحاله الماليه)/.test(n)
  ) {
    const includeCashbox = /(ملخص|وضعي المالي|الوضع المالي|الحاله الماليه)/.test(n);
    return {
      answer: buildNetSummaryAnswer(effectivePeriod, data, includeCashbox),
      topic: 'net_summary',
      matchedParty: null,
      resolvedQuestion: resolved,
      period: namedPeriod ?? 'THIS_MONTH',
    };
  }

  // 7b. Complex local plans & unified debts overview (comparisons, counts, busiest day, lowest category, top customer, «كم عندي ديون»)
  if (resolvedParty === null) {
    const earlyDialect = matchDialectOrPlanLocally(resolved, data);
    if (
      earlyDialect !== null &&
      (earlyDialect.intentKind === 'comparison' ||
        earlyDialect.intentKind === 'count' ||
        earlyDialect.intentKind === 'busiest_day' ||
        earlyDialect.intentKind === 'lowest_category' ||
        earlyDialect.intentKind === 'top_customer' ||
        earlyDialect.intentKind === 'all_debts')
    ) {
      const mappedTopic: BotTopic =
        earlyDialect.intentKind === 'all_debts'
          ? 'debts'
          : earlyDialect.intentKind === 'comparison' || earlyDialect.intentKind === 'count'
            ? 'expenses'
            : earlyDialect.intentKind === 'top_customer'
              ? 'income'
              : 'top_expense';
      return {
        answer: earlyDialect.answer,
        topic: mappedTopic,
        matchedParty: null,
        resolvedQuestion: resolved,
        period: earlyDialect.period,
      };
    }
  }

  // 8. Core local dictionary (exact match via src/lib/ask.ts)
  // First check dynamic custom category spending (when user asks about a custom category not in the 5 built-ins)
  if (resolvedParty === null && /(صرفت|مصروف|مصاريف|انفقت|دفعت|نفقات|بند)/.test(n)) {
    const dynCat = dynamicCategoryIn(n, data);
    if (dynCat !== null) {
      const answer = answerAsk({ intent: 'MONTH_SPENT', category: dynCat, period: effectivePeriod }, data);
      return {
        answer,
        topic: 'category',
        matchedParty: null,
        resolvedQuestion: resolved,
        period: namedPeriod ?? 'THIS_MONTH',
      };
    }
  }

  // 8b. Dynamic open-ended item / new-category spending search (searches real book `category` & `note` rows
  //     BEFORE generic `MONTH_SPENT` so «كم صرفت على علف غنم؟» never wrongly returns all expenses!).
  if (resolvedParty === null) {
    const searchedItem = extractItemQueryFromAsk(resolved);
    if (searchedItem !== null) {
      const p = namedPeriod ?? 'THIS_MONTH';
      const span = resolvePeriod(p, data.today);
      const inPeriod = cashRowsOf(data, { kind: 'EXPENSE', span });
      const matched = inPeriod.filter((row) => matchesItemInBookText(searchedItem, row.category, row.note));
      if (matched.length > 0) {
        const totalsByCurrency = new Map<string, Minor>();
        for (const row of matched) {
          const prev = totalsByCurrency.get(row.currency) ?? minor(0);
          totalsByCurrency.set(row.currency, addAmounts(prev, row.amountMinor));
        }
        const primaryCur = totalsByCurrency.has(data.displayCurrency)
          ? data.displayCurrency
          : (matched[0]?.currency ?? data.displayCurrency);
        const primaryTotal = totalsByCurrency.get(primaryCur) ?? minor(0);
        const extraCurrencyLines = [...totalsByCurrency.entries()]
          .filter(([cur]) => cur !== primaryCur)
          .map(([cur, amt]) => `وبعملة ${cur}: ${moneyText(amt, cur)}`);
        const rowLines = matched.slice(0, 4).map((row) => {
          const desc = row.note !== null && row.note.trim() !== '' ? row.note.trim() : row.category;
          return `${row.dateIso}: ${moneyText(row.amountMinor, row.currency)} — ${desc}`;
        });
        return {
          answer: {
            kind: 'answer',
            headline: `صرفت على «${searchedItem}» ${spanWord(p)}: ${moneyText(primaryTotal, primaryCur)}`,
            period: `${span.start} — ${span.end}`,
            lines: [...extraCurrencyLines, `عدد الحركات المطابقة: ${matched.length}`, ...rowLines],
            understoodAs: `بحث في التصنيفات والملاحظات عن «${searchedItem}»`,
          },
          topic: 'category',
          matchedParty: null,
          resolvedQuestion: resolved,
          period: p,
        };
      }
    }
  }

  const directLocal = askLocally(resolved, data);
  // A closing question with no closing to read is answered by that sentence. The local layer already refuses it in
  // words, and letting it fall through here is what put the drawer's figure in place of the closing's.
  if (
    directLocal.kind === 'unknown' &&
    matchAskQuery(
      resolved,
      data.parties,
      data.cashRows.map((row) => row.category),
    )?.intent === 'CLOSURE_DIFF'
  ) {
    return {
      answer: directLocal,
      topic: 'cashbox',
      matchedParty: null,
      resolvedQuestion: resolved,
      period: null,
    };
  }
  if (directLocal.kind === 'answer') {
    const topic = detectBotTopic(resolved, directLocal, resolvedParty);
    const enriched =
      topic === 'top_expense' ? buildTopSpendingBreakdownAnswer(effectivePeriod, data) : directLocal;
    return {
      answer: enriched,
      topic,
      matchedParty: resolvedParty,
      resolvedQuestion: resolved,
      period: namedPeriod,
    };
  }

  // 9. Partial party match resolution (single party -> real balance; multiple matches -> disambiguate!)
  if (partySearch.exact === null && partySearch.partial.length === 1) {
    const single = partySearch.partial[0]!;
    const isPayableQuery = /(له عندي|لها عندي|له علي|كم له|باقي له)/.test(n);
    const answer = isPayableQuery
      ? answerAsk({ intent: 'PARTY_BALANCE', direction: 'OWED_BY_ME', partyName: single.name }, data)
      : /(باقي|عليه|عليها|عند|مطلوب|دين|كم)/.test(n)
        ? answerAsk({ intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', partyName: single.name }, data)
        : buildPartyProfileAnswer(single, data);
    return {
      answer,
      topic: 'party',
      matchedParty: single,
      resolvedQuestion: resolved,
      period: null,
    };
  }

  if (partySearch.exact === null && partySearch.partial.length > 1) {
    return buildAmbiguousPartiesAnswer(partySearch.partial, data);
  }

  // Exact bare party name (e.g. user simply typed «سالم العتيبي» or «أحمد»)
  if (partySearch.exact !== null) {
    return {
      answer: buildPartyProfileAnswer(partySearch.exact, data),
      topic: 'party',
      matchedParty: partySearch.exact,
      resolvedQuestion: resolved,
      period: null,
    };
  }

  // 10. Expanded colloquial synonyms for Cashbox / Top Expense / Expenses / Income
  if (
    /(رصيدي|الرصيد|كم معاي|كم باقي معي|كم كاش|الخزينه|خزينه|كم فلوسي|فلوسي كم|كم عندي فلوس|كم عندي كاش)/.test(
      n,
    )
  ) {
    return {
      answer: answerAsk({ intent: 'CASHBOX' }, data),
      topic: 'cashbox',
      matchedParty: null,
      resolvedQuestion: resolved,
      period: null,
    };
  }

  if (/(اعلي مصروف|توزيع المصاريف|وين تروح فلوسي|اكثر فئه|اعلي بند|اكثر مصاريف)/.test(n)) {
    return {
      answer: buildTopSpendingBreakdownAnswer(effectivePeriod, data),
      topic: 'top_expense',
      matchedParty: null,
      resolvedQuestion: resolved,
      period: namedPeriod ?? 'THIS_MONTH',
    };
  }

  if (/(مصاريف|مصاريفي|كم دفعت|كم انفقت|النفقات|نفقاتي|صرفياتي|صرفي)/.test(n)) {
    return {
      answer: answerAsk({ intent: 'MONTH_SPENT', period: effectivePeriod }, data),
      topic: 'expenses',
      matchedParty: null,
      resolvedQuestion: resolved,
      period: namedPeriod ?? 'THIS_MONTH',
    };
  }

  if (/(ايرادات|ايراداتي|مبيعاتي|مبيعات|دخلي|كم حصلت|الايراد|المبيعات)/.test(n)) {
    return {
      answer: answerAsk({ intent: 'MONTH_INCOME', period: effectivePeriod }, data),
      topic: 'income',
      matchedParty: null,
      resolvedQuestion: resolved,
      period: namedPeriod ?? 'THIS_MONTH',
    };
  }

  // 11. Broad multi-dialect weighted intent scorer (handles inverted word order & Gulf/Egyptian/Levantine/Yemeni/Maghrebi phrasing)
  const dialectMatch = matchDialectOrPlanLocally(resolved, data);
  if (dialectMatch !== null) {
    const mappedTopic: BotTopic =
      dialectMatch.intentKind === 'all_debts'
        ? 'debts'
        : dialectMatch.intentKind === 'cashbox'
          ? 'cashbox'
          : dialectMatch.intentKind === 'income' || dialectMatch.intentKind === 'top_customer'
            ? 'income'
            : dialectMatch.intentKind === 'top_expense' ||
                dialectMatch.intentKind === 'busiest_day' ||
                dialectMatch.intentKind === 'lowest_category'
              ? 'top_expense'
              : 'expenses';
    return {
      answer: dialectMatch.answer,
      topic: mappedTopic,
      matchedParty: null,
      resolvedQuestion: resolved,
      period: dialectMatch.period,
    };
  }

  // 12. Root-level semantic NLU fallback (Arabic light-stemmer, typo tolerance, English, and Arabizi)
  const semantic =
    runSemanticNlu(resolved, data) ?? (resolved !== trimmed ? runSemanticNlu(trimmed, data) : null);
  if (semantic !== null) {
    return {
      answer: semantic.answer,
      topic: semantic.topic,
      matchedParty: semantic.matchedParty,
      resolvedQuestion: resolved,
      period: semantic.period,
    };
  }

  // 13. Trained offline ML intent classifier (compact quantized softmax model, < 0.5 ms, 100% offline).
  //     Refuses OUT_OF_DOMAIN, low-confidence, unknown-party, and bare-pronoun queries rather than guessing.
  const unknownAfterEnd =
    /(^|\s)عند\s+(?!الناس(?:\s|$)|العملاء(?:\s|$)|الموردين(?:\s|$)|الغير(?:\s|$)|مين(?:\s|$))/.test(n);
  const barePronounPayable = /(^|\s)(له عندي|لها عندي|لهم عندي)(?=\s|$)/.test(n) && !/(مين|من)/.test(n);

  if (!unknownAfterEnd && !barePronounPayable) {
    const ml = classifyAskIntent(resolved);
    if (ml !== null && ml.label !== 'OUT_OF_DOMAIN' && ml.confidence >= 0.5 && ml.margin >= 0.12) {
      const p = namedPeriod ?? 'THIS_MONTH';
      const eff = namedPeriod === null || namedPeriod === 'THIS_MONTH' ? undefined : namedPeriod;
      switch (ml.label) {
        case 'CASHBOX':
          return {
            answer: answerAsk({ intent: 'CASHBOX' }, data),
            topic: 'cashbox',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: null,
          };
        case 'SPENT':
          return {
            answer: answerAsk({ intent: 'MONTH_SPENT', period: eff }, data),
            topic: 'expenses',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: p,
          };
        case 'INCOME':
          return {
            answer: answerAsk({ intent: 'MONTH_INCOME', period: eff }, data),
            topic: 'income',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: p,
          };
        case 'NET':
          return {
            answer: buildNetSummaryAnswer(eff, data, true),
            topic: 'net_summary',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: p,
          };
        case 'TOP_CATEGORY':
          return {
            answer: buildTopSpendingBreakdownAnswer(eff, data),
            topic: 'top_expense',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: p,
          };
        case 'COMPARE': {
          const cmp = computePlan(
            {
              metric: /(دخل|مبيع|ايراد)/.test(n) ? 'INCOME' : /(ربح|صافي)/.test(n) ? 'NET' : 'SPENT',
              entity: 'BOOK',
              name: null,
              period: p === 'TODAY' || p === 'THIS_WEEK' || p === 'THIS_MONTH' ? p : 'THIS_MONTH',
              group_by: 'NONE',
              order: 'DESC',
              limit: 5,
              compare: 'PREVIOUS_PERIOD',
            },
            data,
          );
          if (cmp.kind === 'plan') {
            return {
              answer: {
                kind: 'answer',
                headline: cmp.headline,
                period: cmp.period,
                lines: [...cmp.lines, ...cmp.compare],
                understoodAs: cmp.understoodAs,
              },
              topic: 'expenses',
              matchedParty: null,
              resolvedQuestion: resolved,
              period: p,
            };
          }
          break;
        }
        case 'DEBTS_OVERDUE':
          return {
            answer: buildOverdueDebtsAnswer(data),
            topic: 'overdue',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: null,
          };
        case 'DEBTS_AGING': {
          // Nothing aging is said in words: falling through here answered the question with a figure about something else.
          const aging = answerAsk({ intent: 'DEBTS_AGING' }, data);
          return {
            answer: aging,
            topic: 'debts',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: null,
          };
        }
        case 'BUDGET_STATUS': {
          // No budget is said in words, never replaced by the month's spending.
          const budget = answerAsk({ intent: 'BUDGET_STATUS', period: eff }, data);
          return {
            answer: budget,
            topic: 'expenses',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: p,
          };
        }
        case 'CLOSURE_DIFF': {
          // The closing question is answered by the closing or not at all. When there is no closing to read, the answer
          // is that sentence - never the drawer's balance standing in for a figure about the closing.
          const closing = answerAsk({ intent: 'CLOSURE_DIFF' }, data);
          return {
            answer: closing,
            topic: 'cashbox',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: null,
          };
        }
        case 'LAST_MOVEMENT':
          return {
            answer: answerAsk({ intent: 'LAST_MOVEMENT' }, data),
            topic: 'last',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: null,
          };
        case 'ALL_DEBTS':
          return {
            answer: buildAllDebtsOverviewAnswer(data),
            topic: 'debts',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: null,
          };
        case 'PAYABLES':
          return {
            answer: buildPayablesAnswer(data),
            topic: 'payables',
            matchedParty: null,
            resolvedQuestion: resolved,
            period: null,
          };
        case 'DAILY_AVERAGE': {
          const avg = runSemanticNlu(resolved, data);
          if (avg !== null) {
            return {
              answer: avg.answer,
              topic: avg.topic,
              matchedParty: avg.matchedParty,
              resolvedQuestion: resolved,
              period: avg.period,
            };
          }
          break;
        }
        case 'PARTY_BALANCE':
          // Never guess a party balance without an actual matched party in the book
          break;
      }
    }
  }

  // Truly unrecognized — let caller fall back cleanly to ASK_EXAMPLES
  return null;
}

/**
 * Extracts updated conversation context after a turn finishes.
 */
export function nextBotContext(
  prev: BotContext,
  topic: BotTopic,
  matchedParty: Party | null,
  question: string,
  data: AskData,
  explicitPeriod?: AskPeriod | null,
): BotContext {
  if (topic === 'unknown' || topic === 'greeting' || topic === 'thanks' || topic === 'help') return prev;
  const n = normArabic(question);
  let matchedCategory: string | null = prev.category;
  if (topic === 'category') {
    const dyn = dynamicCategoryIn(n, data);
    if (dyn !== null) {
      matchedCategory = dyn;
    } else {
      const cats = [...new Set(data.cashRows.map((r) => r.category).filter((c) => c.trim() !== ''))];
      const found = cats.find((c) => normalizeSpeech(question).includes(normalizeSpeech(c)));
      if (found !== undefined) matchedCategory = found;
    }
  }
  const detectedPeriod = explicitPeriod !== undefined ? explicitPeriod : periodIn(question);
  return {
    topic,
    partyId: matchedParty !== null ? matchedParty.id : prev.partyId,
    partyName: matchedParty !== null ? matchedParty.name : prev.partyName,
    category: matchedCategory,
    period: detectedPeriod ?? prev.period ?? null,
  };
}

/**
 * Computes 4 live, zero-hallucination starter prompts tailored to the user's REAL book.
 */
export function buildStarterPrompts(data: AskData): readonly string[] {
  const prompts: string[] = ['كم في الصندوق؟', 'كم صرفت هذا الشهر؟'];

  // Pick a real active party with non-zero activity so the user sees their own customer name!
  const activePartyIds = new Set<string>();
  for (const e of data.entries) {
    if (e.reversesEntryId === null) activePartyIds.add(e.partyId);
  }
  const realParty = data.parties.find((p) => p.archivedAt === null && activePartyIds.has(p.id));
  if (realParty !== undefined) {
    prompts.push(`كم باقي عند ${realParty.name}؟`);
  } else {
    prompts.push('كم الدخل هذا الشهر؟');
  }

  if (activePartyIds.size > 0) {
    prompts.push('مين عليه دين؟');
  } else {
    prompts.push('أكثر بند صرفت عليه؟');
  }

  return prompts;
}

/**
 * Suggests 3 smart contextual follow-up chips right after the latest bot reply.
 */
export function buildFollowupSuggestions(
  topic: BotTopic | null,
  context: BotContext,
  data: AskData,
): readonly string[] {
  switch (topic) {
    case 'cashbox':
      return ['ملخص هذا الشهر', 'كم صرفت هذا الشهر؟', 'مين عليه دين؟'];
    case 'expenses':
      return ['أكثر بند صرفت عليه؟', 'والشهر اللي فات؟', 'والصافي؟'];
    case 'income':
      return ['والمصاريف؟', 'والشهر اللي فات؟', 'والصافي؟'];
    case 'net_summary':
      return ['والشهر اللي فات؟', 'أكثر بند صرفت عليه؟', 'كم في الصندوق؟'];
    case 'top_expense':
      return ['كم صرفت هذا الشهر؟', 'والشهر اللي فات؟', 'كم في الصندوق؟'];
    case 'debts': {
      const firstParty = data.parties.find(
        (p) => p.archivedAt === null && data.entries.some((e) => e.partyId === p.id),
      );
      return firstParty !== undefined
        ? [`كم باقي عند ${firstParty.name}؟`, 'الديون المتأخرة', 'مين له عندي فلوس؟']
        : ['الديون المتأخرة', 'مين له عندي فلوس؟', 'كم في الصندوق؟'];
    }
    case 'payables':
      return ['مين عليه دين؟', 'كم في الصندوق؟', 'ملخص هذا الشهر'];
    case 'overdue':
      return ['مين عليه دين؟', 'كم في الصندوق؟', 'ملخص هذا الشهر'];
    case 'party':
      return ['وكم له عندي؟', 'مين عليه دين؟', 'كم في الصندوق؟'];
    case 'last':
      return ['كم في الصندوق؟', 'كم صرفت اليوم؟', 'كم الدخل اليوم؟'];
    case 'greeting':
    case 'thanks':
    case 'help':
      return buildStarterPrompts(data).slice(0, 3);
    default: {
      if (context.partyName !== null) {
        return [`كم باقي عند ${context.partyName}؟`, 'كم في الصندوق؟', 'ملخص هذا الشهر'];
      }
      return buildStarterPrompts(data).slice(0, 3);
    }
  }
}

/**
 * Builds crisp one-tap action buttons embedded inside a bot answer bubble.
 */
export function buildReplyActions(
  topic: BotTopic,
  matchedParty: Party | null,
  answer: AskAnswer,
): readonly BotReplyAction[] {
  if (answer.kind === 'unknown') return [];
  if (topic === 'greeting' || topic === 'thanks' || topic === 'help') return [];

  if (topic === 'party' && matchedParty !== null) {
    const actions: BotReplyAction[] = [
      {
        id: 'export-party',
        label: 'تصدير كشفه PDF',
        kind: 'export_party',
        partyId: matchedParty.id,
      },
      {
        id: 'open-debts',
        label: 'صفحة الديون',
        kind: 'navigate',
        path: '/debts',
      },
    ];
    if (matchedParty.phone !== null && matchedParty.phone.trim() !== '') {
      actions.push({
        id: 'wa-party',
        label: 'واتساب',
        kind: 'whatsapp',
        phone: matchedParty.phone,
        whatsappText: `${answer.headline}\n${answer.lines.slice(0, 3).join('\n')}`.trim(),
      });
    }
    return actions;
  }

  if (topic === 'debts' || topic === 'payables' || topic === 'overdue') {
    return [
      { id: 'open-debts', label: 'فتح الديون', kind: 'navigate', path: '/debts' },
      { id: 'export-debts', label: 'تصدير تقرير الديون', kind: 'export_report' },
    ];
  }

  if (
    topic === 'cashbox' ||
    topic === 'expenses' ||
    topic === 'income' ||
    topic === 'net_summary' ||
    topic === 'top_expense' ||
    topic === 'category' ||
    topic === 'last'
  ) {
    return [{ id: 'open-cashbook', label: 'فتح الصندوق', kind: 'navigate', path: '/cashbook' }];
  }

  return [];
}

const HISTORY_KEY_PREFIX = 'qy.bot.session.v1.';
const MAX_STORED_MESSAGES = 30;

export function loadBotSession(bookKey: string): {
  readonly messages: readonly BotChatMessage[];
  readonly context: BotContext;
} {
  try {
    if (typeof sessionStorage === 'undefined') {
      return { messages: [], context: EMPTY_BOT_CONTEXT };
    }
    const raw = sessionStorage.getItem(HISTORY_KEY_PREFIX + bookKey);
    if (raw === null) return { messages: [], context: EMPTY_BOT_CONTEXT };
    const parsed = JSON.parse(raw) as {
      messages?: unknown;
      context?: unknown;
    };
    const messages = Array.isArray(parsed.messages) ? (parsed.messages as BotChatMessage[]) : [];
    const ctx =
      typeof parsed.context === 'object' && parsed.context !== null
        ? (parsed.context as BotContext)
        : EMPTY_BOT_CONTEXT;
    return { messages: messages.slice(-MAX_STORED_MESSAGES), context: ctx };
  } catch {
    return { messages: [], context: EMPTY_BOT_CONTEXT };
  }
}

export function saveBotSession(
  bookKey: string,
  messages: readonly BotChatMessage[],
  context: BotContext,
): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(
      HISTORY_KEY_PREFIX + bookKey,
      JSON.stringify({
        messages: messages.slice(-MAX_STORED_MESSAGES),
        context,
      }),
    );
  } catch {
    // Storage quota or restricted mode
  }
}

export function clearBotSession(bookKey: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.removeItem(HISTORY_KEY_PREFIX + bookKey);
  } catch {
    // Ignore
  }
}

/** Levenshtein distance, for telling a typo of a name from a different name. */
function editsApart(a: string, b: string): number {
  if (a === b) return 0;
  const rows = a.length + 1;
  const cols = b.length + 1;
  let previous = Array.from({ length: cols }, (_, index) => index);
  for (let i = 1; i < rows; i += 1) {
    const current = [i];
    for (let j = 1; j < cols; j += 1) {
      const substitution = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current[j] = Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, substitution);
    }
    previous = current;
  }
  return previous[cols - 1] ?? Math.max(a.length, b.length);
}
