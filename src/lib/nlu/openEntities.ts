/**
 * Open-ended Arabic entity & unknown-item extractor for Qayyed's offline NLU engine.
 *
 * Zero external dependencies, 100% offline. Handles what fixed dictionaries cannot:
 *  1. Brand-new expense/income items not in any hardcoded category list
 *     (e.g. «صرفت 2500 على كاميرا مراقبة» -> «كاميرا مراقبة»,
 *           «دفعت 600 حق علف غنم» -> «علف غنم»,
 *           «اشتريت طابعة باركود ب 12000» -> «طابعة باركود»).
 *  2. Brand-new personal & business party names after transaction cues
 *     (e.g. «دين على مؤسسة السعادة 10000» -> «مؤسسة السعادة»,
 *           «سددت لباشمهندس طارق 5000» -> «باشمهندس طارق»,
 *           «سلفت شريكي عبدالرحمن 3000» -> «شريكي عبدالرحمن»).
 *  3. Open-ended item/topic extraction from Ask chatbot questions
 *     (e.g. «كم صرفت على كاميرا مراقبة؟» -> «كاميرا مراقبة») so the bot can
 *     search real book `category` and `note` rows without fabricating numbers.
 */

import { lightStemArabic, normalizeForNlu } from './arabicFeatures';

const ARABIC_WORD = /^[\u0621-\u064A]+$/;

const STOP_ITEM_WORDS = new Set<string>([
  'و',
  'في',
  'من',
  'الى',
  'على',
  'علي',
  'عن',
  'مع',
  'ب',
  'ل',
  'حق',
  'عشان',
  'علشان',
  'لاجل',
  'مقابل',
  'ثمن',
  'قيمه',
  'بدل',
  'بمبلغ',
  'مبلغ',
  'قدر',
  'قدره',
  'حوالي',
  'تقريبا',
  'بند',
  'تحت',
  'تصنيف',
  'فئه',
  'مصروف',
  'مصاريف',
  'مصروفات',
  'صرفت',
  'صرفنا',
  'صرف',
  'دفعت',
  'دفعنا',
  'دفع',
  'شريت',
  'شرينا',
  'اشتريت',
  'اشترينا',
  'جبت',
  'جبنا',
  'طلعت',
  'طلعنا',
  'خرجت',
  'خرجنا',
  'اديت',
  'ادينا',
  'حاسبت',
  'كلفني',
  'تكلفه',
  'انفقت',
  'سجلت',
  'سجل',
  'قيد',
  'حط',
  'اضف',
  'اضيف',
  'اكتب',
  'قبضت',
  'استلمت',
  'حصلت',
  'دخل',
  'دخلت',
  'ايراد',
  'ايرادات',
  'بعت',
  'بعنا',
  'كاش',
  'نقدا',
  'نقد',
  'نقدي',
  'تحويل',
  'حواله',
  'بنك',
  'بنكي',
  'بطاقه',
  'شبكه',
  'فيزا',
  'شيك',
  'محفظه',
  'جوالي',
  'كريمي',
  'فلوس',
  'قروش',
  'مصاري',
  'بيزات',
  'دراهم',
  'ريال',
  'ريالات',
  'يمني',
  'سعودي',
  'درهم',
  'دراهم',
  'جنيه',
  'جنيهات',
  'دولار',
  'دولارات',
  'دينار',
  'يورو',
  'قرش',
  'هلله',
  'فلس',
  'ر',
  'س',
  'ي',
  'الف',
  'الاف',
  'الفين',
  'ميه',
  'مائه',
  'مئه',
  'مئتين',
  'مليون',
  'ونص',
  'ونصف',
  'ربع',
  'ثلث',
  'واحد',
  'اثنين',
  'ثلاث',
  'ثلاثه',
  'اربع',
  'اربعه',
  'خمس',
  'خمسه',
  'ست',
  'سته',
  'سبع',
  'سبعه',
  'ثمان',
  'ثماني',
  'ثمانيه',
  'تسع',
  'تسعه',
  'عشر',
  'عشره',
  'عشرين',
  'ثلاثين',
  'اربعين',
  'خمسين',
  'ستين',
  'سبعين',
  'ثمانين',
  'تسعين',
  'اليوم',
  'النهارده',
  'امس',
  'امبارح',
  'البارح',
  'البارحه',
  'اول',
  'قبل',
  'هذا',
  'هذه',
  'هالشهر',
  'ده',
  'دي',
  'دا',
  'الشهر',
  'الاسبوع',
  'السنه',
  'الماضي',
  'الفات',
  'اللي',
  'الي',
  'الان',
  'الحين',
  'دلوقتي',
  'هلق',
  'دحين',
  'جديد',
  'جديده',
  'شي',
  'شيء',
  'حاجه',
  'حاجة',
  'غرض',
  'كم',
  'قديش',
  'شحال',
  'كام',
  'شكثر',
  'ايش',
  'وش',
  'شو',
  'ايه',
  'وين',
  'فين',
  'لو',
  'سمحت',
  'عندي',
  'معي',
  'الدرج',
  'الخزنه',
  'الصندوق',
  'الدفتر',
  'المحل',
  'المكتب',
  'البيت',
  'انا',
  'احنا',
  'نحن',
  'هو',
  'هي',
  'الكل',
  'كلها',
  'كله',
  'فقط',
  'بس',
  'كمان',
  'برضه',
  'يعني',
  'مثلا',
  'تم',
  'عملت',
  'دفعه',
  'قسط',
  'دين',
  'ديون',
  'سلف',
  'سلفه',
  'اجل',
  'ذمه',
  'سداد',
  'تسديد',
  'حساب',
  'حسابه',
  'حسابي',
  'العميل',
  'عميل',
  'المورد',
  'مورد',
  'الزبون',
  'زبون',
  'اكثر',
  'اكبر',
  'اعلى',
  'اعلي',
  'اقل',
  'مجموع',
  'اجمالي',
  'كم',
  'باقي',
  'فاضل',
  'متبقي',
  'وريني',
  'اعرض',
  'عطني',
  'اعطني',
  'هات',
]);

const GENERIC_EXPENSE_WORDS = new Set<string>([
  'مصروف',
  'مصاريف',
  'مصروفات',
  'مشتريات',
  'اغراض',
  'أغراض',
  'حاجات',
  'أشياء',
  'اشياء',
  'نفقات',
  'مبيعات',
  'دخل',
  'إيراد',
  'ايراد',
  'ربح',
  'أرباح',
  'ارباح',
  'فلوس',
  'مبلغ',
]);

/** Extended Arabic titles & kinship prefixes merchants use with brand-new party names. */
export const EXTENDED_PARTY_HONORIFICS: readonly string[] = [
  'أبو',
  'ابو',
  'أم',
  'ام',
  'عم',
  'عمي',
  'خال',
  'خالي',
  'أخوي',
  'اخوي',
  'أخي',
  'اخي',
  'أختي',
  'اختي',
  'شريكي',
  'شريك',
  'زميلي',
  'صاحبي',
  'جاري',
  'أستاذ',
  'استاذ',
  'الأستاذ',
  'الاستاذ',
  'دكتور',
  'الدكتور',
  'مهندس',
  'المهندس',
  'باشمهندس',
  'الباشمهندس',
  'كابتن',
  'الكابتن',
  'شيخ',
  'الشيخ',
  'حاج',
  'الحاج',
  'سيد',
  'السيد',
  'ابن',
  'بن',
  'ولدي',
  'والدي',
  'الوالد',
  'بنتي',
  'تاجر',
  'التاجر',
];

/** Business/organization prefixes that represent a real party when named after a debt/payment/transfer cue. */
export const BUSINESS_PARTY_PREFIXES: readonly string[] = [
  'شركة',
  'شركه',
  'مؤسسة',
  'مؤسسه',
  'مكتب',
  'معرض',
  'متجر',
  'مصنع',
  'مطبعة',
  'مطبعه',
  'مركز',
  'مجمع',
  'مختبر',
  'وكالة',
  'وكاله',
  'مستودع',
  'شراكة',
  'شراكه',
];

function stripDiacritics(s: string): string {
  return s.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
}

function normSimple(s: string): string {
  return stripDiacritics(s)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .trim();
}

function isStopToken(rawToken: string): boolean {
  const n = normSimple(rawToken);
  if (n === '' || /^\d/.test(n)) return true;
  if (n.length < 2) return true;
  if (STOP_ITEM_WORDS.has(n)) return true;
  // Also check without leading «ال» or attached «ب» / «ل» / «و»
  if (n.length > 3 && n.startsWith('ال') && STOP_ITEM_WORDS.has(n.slice(2))) return true;
  if (n.length > 3 && (n.startsWith('و') || n.startsWith('ب')) && STOP_ITEM_WORDS.has(n.slice(1))) {
    return true;
  }
  if (n.length > 4 && n.startsWith('بال') && STOP_ITEM_WORDS.has(n.slice(3))) {
    return true;
  }
  return false;
}

function cleanDisplayToken(raw: string): string {
  return raw
    .replace(/[؟?!.,،؛:"'`()[\]{}\-—_/+\\|]/g, '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .trim();
}

/**
 * Strips leading currency / amount / preposition fragments and keeps 1–3 crisp content words
 * suitable as a category label (e.g. «كاميرا مراقبة», «تصليح مكيف», «طابعة باركود»).
 */
function cleanItemPhrase(rawPhrase: string, maxWords = 3): string | null {
  const parts = rawPhrase
    .split(/\s+/)
    .map(cleanDisplayToken)
    .filter((w) => w !== '');

  const kept: string[] = [];
  for (const word of parts) {
    // Strip attached «ب» only if it's «بـ<item>» with length >= 4 and not a known word starting with ب
    const wNorm = normSimple(word);
    if (!ARABIC_WORD.test(stripDiacritics(word)) && !/^[a-zA-Z]{2,}$/.test(word)) {
      if (kept.length > 0) break;
      continue;
    }
    if (isStopToken(word)) {
      // Stop collecting once we already captured content words and hit a date/currency/method/filler word
      if (kept.length > 0) break;
      continue;
    }
    // Single-word generic nouns like «مصروف» or «أغراض» are not useful new category names
    if (kept.length === 0 && GENERIC_EXPENSE_WORDS.has(wNorm)) continue;
    kept.push(word);
    if (kept.length >= maxWords) break;
  }

  if (kept.length === 0) return null;
  const label = kept.join(' ').trim();
  if (label.length < 3 || label.length > 36) return null;
  return label;
}

/**
 * Extracts a brand-new expense/income item description from a spoken or typed Arabic entry
 * even when that item does not exist in any predefined category list.
 *
 * Returns `null` when the sentence is a question, a debt/payment to a person, or has no clear item.
 */
export function extractUnknownItemLabel(rawText: string): string | null {
  const cleaned = rawText.trim().replace(/\s+/g, ' ');
  if (cleaned === '' || /[؟?]/.test(cleaned)) return null;

  // Don't extract items from obvious questions
  if (
    /^(?:كم|كام|قديش|شحال|شكثر|مين|من|وين|فين|هل|ليش|ليه|متى|كيف|ايش|ايه|وش|شو)\s/.test(normSimple(cleaned))
  ) {
    return null;
  }

  // Strip numbers/comma-amounts cleanly for syntactic pattern matching while keeping original words
  const masked = cleaned
    .replace(/[\u0660-\u0669\u06F0-\u06F9\d]+(?:[.,،]\d+)?/g, ' __NUM__ ')
    .replace(/\s+/g, ' ')
    .trim();

  // 1) Explicit Arabic expense/purpose cues («على <item>», «حق <item>», «عشان <item>», «مقابل <item>», «ثمن <item>», «بند <item>»)
  const cuePatterns: readonly RegExp[] = [
    /(?:^|\s)(?:تحت\s+بند|بند|تصنيف|فئة|فئه)\s+([^__]+?)(?=\s+__NUM__|\s+(?:ب|بمبلغ|كاش|نقدا|تحويل|اليوم|امس|أمس|ريال|دولار|درهم|جنيه|دينار)|$)/,
    /(?:^|\s)(?:على|علي|حق|عشان|علشان|لأجل|لاجل|مقابل|ثمن|قيمة|قيمه|بدل|رسوم|أتعاب|اتعاب|اشتراك|فاتورة|فاتوره|تصليح|صيانة|صيانه|تعبئة|تعبئه|شراء|توصيل|شحن|تأمين|تامين|ترخيص|ضريبة|ضريبه)\s+([^__]+?)(?=\s+__NUM__|\s+(?:بمبلغ|كاش|نقدا|تحويل|اليوم|امس|أمس|ريال|دولار|درهم|جنيه|دينار)|$)/,
  ];

  // For noun-modifier cues like «تصليح مكيف», «اشتراك انترنت», «رسوم ترخيص», «أتعاب محامي», keep the cue noun itself!
  const keepCueMatch = masked.match(
    /(?:^|\s)((?:رسوم|أتعاب|اتعاب|اشتراك|فاتورة|فاتوره|تصليح|صيانة|صيانه|تعبئة|تعبئه|توصيل|شحن|تأمين|تامين|ترخيص|ضريبة|ضريبه)\s+[\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)/,
  );
  if (keepCueMatch?.[1] !== undefined) {
    const label = cleanItemPhrase(keepCueMatch[1], 3);
    if (label !== null) return label;
  }

  for (const pat of cuePatterns) {
    const m = masked.match(pat);
    if (m?.[1] !== undefined) {
      const candidate = cleanItemPhrase(m[1], 3);
      if (candidate !== null) return candidate;
    }
  }

  // 2) «اشتريت <item> ب 12000» / «شريت <item> 2000» / «جبت <item> بمبلغ 500»
  const buyItemFirst = masked.match(
    /(?:^|\s)(?:اشتريت|اشترينا|شريت|شرينا|جبت|جبنا|دفعنا|دفعت|سجلت|سجل|مصروف)\s+([\u0621-\u064A\s]{2,32}?)\s+(?:ب|بـ|بمبلغ\s+)?__NUM__/,
  );
  if (buyItemFirst?.[1] !== undefined) {
    const candidate = cleanItemPhrase(buyItemFirst[1], 3);
    if (candidate !== null) return candidate;
  }

  // 3) «صرفت 2500 [ريال] <item>» / «دفعت 600 <item>» / «طلعت 900 <item>»
  const verbAmountItem = masked.match(
    /(?:^|\s)(?:صرفت|صرفنا|دفعت|دفعنا|طلعت|طلعنا|خرجت|خرجنا|انفقت|أنفقت|أديت|اديت|حاسبت|كلفني)\s+__NUM__(?:\s+(?:ريال|يمني|سعودي|درهم|جنيه|دولار|دينار|يورو|الف|ألف|الفين|ألفين|الاف|آلاف|مية|مائة|مئة|ونص|ونصف)){0,3}\s+([\u0621-\u064A\s]{2,35})/,
  );
  if (verbAmountItem?.[1] !== undefined) {
    const candidate = cleanItemPhrase(verbAmountItem[1], 3);
    if (candidate !== null) return candidate;
  }

  // 4) «<item> 2500 [ريال]» (only when no debt/party markers exist)
  if (
    !/(?:^|\s)(?:دين|سلف|سلفه|سدد|سداد|استلف|آجل|اجل|علي|على|عند|للمورد|للعميل|عميل|مورد)(?=\s|$)/.test(
      normSimple(cleaned),
    )
  ) {
    const leadingItem = masked.match(
      /^([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,}){0,2})\s+(?:ب|بـ|بمبلغ\s+)?__NUM__/,
    );
    if (leadingItem?.[1] !== undefined) {
      const candidate = cleanItemPhrase(leadingItem[1], 3);
      if (candidate !== null) return candidate;
    }
  }

  return null;
}

/**
 * Extracts a brand-new business or titled party name from a spoken/typed debt, payment, or transfer sentence
 * (e.g. «دين على مؤسسة السعادة للتجارة 10000» -> «مؤسسة السعادة للتجارة»,
 *       «سددت لباشمهندس طارق 5000» -> «باشمهندس طارق»,
 *       «سلفت شريكي عبدالرحمن 3000» -> «شريكي عبدالرحمن»).
 */
export function extractExtendedPartyName(cleaned: string): string | null {
  const s = cleaned.trim().replace(/\s+/g, ' ');
  if (s === '') return null;

  // 1) Explicit business entity after a debt/payment/transfer preposition or attached «لـ»
  const bizPrefixAlt = BUSINESS_PARTY_PREFIXES.join('|');
  const bizRe = new RegExp(
    `(?:^|\\s)(?:على|علي|عند|من|للمورد|للعميل|لحساب|باسم|حساب|ل|إلى|الى|مع)\\s?((?:${bizPrefixAlt})\\s+[\\u0621-\\u064A]{2,}(?:\\s+[\\u0621-\\u064A]{2,}){0,2})`,
  );
  const bizMatch = s.match(bizRe);
  if (bizMatch?.[1] !== undefined) {
    const words = bizMatch[1]
      .split(' ')
      .map(cleanDisplayToken)
      .filter((w) => w !== '');
    const kept: string[] = [];
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i]!;
      if (i > 0 && isStopToken(w)) break;
      if (!ARABIC_WORD.test(stripDiacritics(w))) break;
      kept.push(w);
      if (kept.length >= 3) break;
    }
    if (kept.length >= 2) return kept.join(' ');
  }

  // 2) Titled / kinship party name («أخوي عمر», «باشمهندس طارق», «الدكتور خالد», «شريكي عبدالرحمن»)
  const honorificAlt = EXTENDED_PARTY_HONORIFICS.join('|');
  const honRe = new RegExp(
    `(?:^|\\s)(?:على|علي|عند|من|للمورد|للعميل|لحساب|باسم|حساب|سددت\\s+ل|دفعت\\s+ل|حولت\\s+ل|سلفت|أديت\\s+ل|اديت\\s+ل|سلمت|أخذت\\s+من|اخذت\\s+من|استلمت\\s+من|قبضت\\s+من|دفع\\s+لي|سدد\\s+لي|ل)?\\s*((?:${honorificAlt})\\s+[\\u0621-\\u064A]{2,}(?:\\s+[\\u0621-\\u064A]{2,})?)`,
  );
  const honMatch = s.match(honRe);
  if (honMatch?.[1] !== undefined) {
    const words = honMatch[1]
      .split(' ')
      .map(cleanDisplayToken)
      .filter((w) => w !== '');
    const kept: string[] = [];
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i]!;
      if (i > 0 && isStopToken(w)) break;
      if (!ARABIC_WORD.test(stripDiacritics(w))) break;
      kept.push(w);
      if (kept.length >= 2) break;
    }
    if (kept.length >= 2) return kept.join(' ');
  }

  return null;
}

/**
 * Extracts a new/custom spending item from an Ask chatbot question such as:
 *   «كم صرفت على كاميرا مراقبة؟» -> «كاميرا مراقبة»
 *   «كم دفعت حق علف غنم الشهر الماضي؟» -> «علف غنم»
 *   «مصاريف طابعة الباركود؟» -> «طابعة الباركود»
 */
export function extractItemQueryFromAsk(rawQuestion: string): string | null {
  const cleaned = rawQuestion
    .trim()
    .replace(/[؟?!.,،]/g, ' ')
    .replace(/\s+/g, ' ');
  if (cleaned === '') return null;

  const patterns: readonly RegExp[] = [
    /(?:كم|كام|قديش|شحال|شكثر|مجموع|اجمالي|إجمالي)\s+(?:صرفت|صرفنا|دفعت|دفعنا|انفقت|أنفقت|كلفتني|كلفني|تكلفة|تكلفه|مصاريف|مصروف|مصروفات)\s+(?:على|علي|في|حق|لـ|ل|عشان|علشان|من)?\s*(.+)$/,
    /(?:مصاريف|مصروف|مصروفات|تكلفة|تكلفه|فواتير|فاتورة|فاتوره)\s+(.+)$/,
  ];

  for (const pat of patterns) {
    const m = cleaned.match(pat);
    if (m?.[1] !== undefined) {
      const label = cleanItemPhrase(m[1], 3);
      if (label !== null) return label;
    }
  }
  return null;
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const cols = b.length + 1;
  let prev = Array.from({ length: cols }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const curr = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const sub = (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      curr[j] = Math.min((prev[j] ?? 0) + 1, (curr[j - 1] ?? 0) + 1, sub);
    }
    prev = curr;
  }
  return prev[cols - 1] ?? 3;
}

/**
 * Matches a cashbook row's `category` or `note` against a searched item phrase using
 * Arabic normalization, light stemming, and bounded typo tolerance so «كميرا مراقبة» matches
 * «كاميرات مراقبه» or «شراء كاميرا مراقبة».
 */
export function matchesItemInBookText(
  queryPhrase: string,
  rowCategory: string,
  rowNote: string | null,
): boolean {
  const qNorm = normalizeForNlu(queryPhrase);
  if (qNorm === '') return false;
  const qTokens = qNorm
    .split(' ')
    .filter((t) => t !== '' && t.length >= 2)
    .map(lightStemArabic);
  if (qTokens.length === 0) return false;

  const hayRaw = `${rowCategory} ${rowNote ?? ''}`;
  const hayNorm = normalizeForNlu(hayRaw);
  if (hayNorm === '') return false;
  if (hayNorm.includes(qNorm)) return true;

  const hayStems = new Set(
    hayNorm
      .split(' ')
      .filter((t) => t !== '')
      .map(lightStemArabic),
  );
  let matched = 0;
  for (const qt of qTokens) {
    if (hayStems.has(qt)) {
      matched += 1;
      continue;
    }
    const maxEdits = qt.length >= 6 ? 2 : qt.length >= 4 ? 1 : 0;
    for (const hs of hayStems) {
      if (qt.length >= 3 && hs.length >= 3 && (hs.includes(qt) || qt.includes(hs))) {
        matched += 1;
        break;
      }
      if (maxEdits > 0 && hs.length >= 4 && editDistance(qt, hs) <= maxEdits) {
        matched += 1;
        break;
      }
    }
  }
  return matched === qTokens.length;
}
