/**
 * Shared Arabic/English/Arabizi feature extractor for Qayyed's embedded tiny ML classifiers.
 *
 * Used identically by both the build-time training script (`scripts/train-arabic-nlu.ts`)
 * and the offline browser/APK runtime (`src/lib/nlu/index.ts`) to prevent train/serve skew.
 *
 * Extracts multi-granularity sparse text features:
 *  - Word unigrams (`w:`)
 *  - Arabic light-stemmed roots (`s:`)
 *  - Adjacent word bigrams (`b:`) — preserves crucial direction cues («كم لي» vs «كم علي»)
 *  - Boundary-aware character 3-grams & 4-grams (`c3:`, `c4:`) — provides typo & inflection tolerance
 */

const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_ZERO = 0x06f0;

const ARABIC_STOP_PREFIXES = ['وال', 'بال', 'فال', 'كال', 'لل', 'ال'] as const;
const ARABIC_STOP_SUFFIXES = [
  'ياتنا',
  'ياتكم',
  'ياتهم',
  'ياتي',
  'اتنا',
  'اتكم',
  'اتهم',
  'اتي',
  'يات',
  'ون',
  'ين',
  'ات',
  'نا',
  'هم',
  'كم',
  'ها',
  'تي',
  'ني',
  'ي',
  'ه',
] as const;

/** Normalizes Arabic dialects, orthography, digits, punctuation, and elongated typos cleanly. */
export function normalizeForNlu(raw: string): string {
  let text = raw.toLowerCase();

  // Convert Arabic-Indic & Persian digits to ASCII digits
  text = text.replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - ARABIC_INDIC_ZERO));
  text = text.replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - EXTENDED_ARABIC_ZERO));

  // Strip Arabic diacritics & tatweel
  text = text.replace(/[\u064B-\u065F\u0670\u0640]/g, '');

  // Unify hamza forms, taa marbuta, alif maqsura, waw/yaa with hamza
  text = text
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');

  // Remove punctuation & symbols
  text = text.replace(/[؟?!.,،؛:"'`()[\]{}\-—_/+\\|@#$%^&*~<>]/g, ' ');

  // Normalize common dialect spelling variants to shared concepts (preserving direction words!)
  text = text
    .replace(/(^|\s)(كام|قديش|شحال|شكثر)(?=\s|$)/g, '$1كم')
    .replace(/(^|\s)(ايه|ايش|وش|شو|واش)(?=\s|$)/g, '$1ايش')
    .replace(/(^|\s)(فين|وين|وينها|فينها)(?=\s|$)/g, '$1وين')
    .replace(/(^|\s)(عايز|بدي|بغيت|ابغي|ابي)(?=\s|$)/g, '$1اريد')
    .replace(/(^|\s)(هالشهر|ده الشهر|الشهر ده|الشهر دا|الشهر الحالي)(?=\s|$)/g, '$1هذا الشهر')
    .replace(/(^|\s)(اللي فات|الفائت|الماضي|الي فات)(?=\s|$)/g, '$1الماضي')
    .replace(/(^|\s)(الحين|هلق|دلوقتي|دحين|الان)(?=\s|$)/g, '$1الان')
    .replace(/(^|\s)(امبارح|امس|البارحه|البارح)(?=\s|$)/g, '$1امس')
    .replace(/(^|\s)(لي)(?=\s|$)/g, '$1لي')
    .replace(/(^|\s)(ليا|الي|لنا)(?=\s|$)/g, '$1لي')
    .replace(/(^|\s)(عليا|علينا)(?=\s|$)/g, '$1علي')
    .replace(/(^|\s)(اكتر)(?=\s|$)/g, '$1اكثر')
    .replace(/(^|\s)(الزباين|الزبون)(?=\s|$)/g, '$1عميل')
    .replace(/(^|\s)(وريني|هاتلي|هات لي|اعطني|عطني|طلع لي|اعرض)(?=\s|$)/g, '$1اعرض')
    .replace(/(^|\s)(لسه|عاد|عاده|عادها|باقيلي|فاضل|فاضلي)(?=\s|$)/g, '$1باقي')
    .replace(/(^|\s)(قد)(?=\s|$)/g, '$1')
    .replace(/(^|\s)(مصاري|بيزات|قروش|فلوسي|دراهم)(?=\s|$)/g, '$1فلوس')
    .replace(/(^|\s)(اللي|الي)(?=\s|$)/g, '$1اللي')
    .replace(/(^|\s)(بره|برا)(?=\s|$)/g, '$1برا')
    .replace(/(^|\s)(خزنه|خزينه|الخزنه|الخزينه|درج|الدرج|الصناديق)(?=\s|$)/g, '$1صندوق')
    .replace(/(^|\s)(كهربا)(?=\s|$)/g, '$1كهرباء');

  // Collapse repeated characters (e.g. «مصرررروف» -> «مصروف») while keeping 2 digits
  text = text.replace(/([a-z\u0621-\u064A])\1{2,}/g, '$1$1');

  // Replace raw numeric values with a single placeholder token so numbers generalize cleanly
  text = text.replace(/\b\d+(?:\.\d+)?\b/g, 'NUM');

  return text.replace(/\s+/g, ' ').trim();
}

/** Light morphological stemmer preserving core root (>= 3 chars). */
export function lightStemArabic(token: string): string {
  if (token === 'NUM' || /^[a-z]+$/.test(token) || token.length <= 3) return token;
  let w = token
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
  if (w.length <= 3) return w;

  for (const pre of ARABIC_STOP_PREFIXES) {
    if (w.startsWith(pre) && w.length - pre.length >= 3) {
      w = w.slice(pre.length);
      break;
    }
  }
  if (w.length > 4 && (w.startsWith('و') || w.startsWith('ب') || w.startsWith('ف'))) {
    const cand = w.slice(1);
    if (cand.length >= 3) w = cand;
  }

  for (const suf of ARABIC_STOP_SUFFIXES) {
    if (w.endsWith(suf) && w.length - suf.length >= 3) {
      w = w.slice(0, w.length - suf.length);
      break;
    }
  }

  // Collapse single accidental doubled consonant in stemmed Arabic word (e.g. «احممد» -> «احمد»)
  w = w.replace(/([\u0621-\u064A])\1/g, '$1');
  return w;
}

/**
 * Extracts multi-granularity string features with raw term frequencies.
 * Designed specifically for short Arabic/English/Arabizi merchant utterances.
 */
export function extractTextFeatures(raw: string): Map<string, number> {
  const counts = new Map<string, number>();
  const norm = normalizeForNlu(raw);
  if (norm === '') return counts;

  const tokens = norm.split(' ').filter((t) => t !== '');
  const stems = tokens.map(lightStemArabic);

  const add = (feat: string, weight = 1): void => {
    counts.set(feat, (counts.get(feat) ?? 0) + weight);
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    const st = stems[i]!;

    add(`w:${tok}`, 1.2);
    if (st !== tok) add(`s:${st}`, 1.1);
    else add(`s:${st}`, 0.6);

    // Adjacent word bigrams (and stem bigrams) capture word order & directionality!
    if (i + 1 < tokens.length) {
      add(`b:${tokens[i]!}_${tokens[i + 1]!}`, 1.3);
      if (st !== tokens[i] || stems[i + 1] !== tokens[i + 1]) {
        add(`bs:${st}_${stems[i + 1]!}`, 1.0);
      }
    }

    // Character n-grams (3 and 4) inside word boundary markers for typo/inflection resilience
    if (tok !== 'NUM' && tok.length >= 3) {
      const padded = `^${tok}$`;
      for (let j = 0; j + 3 <= padded.length; j += 1) {
        add(`c3:${padded.slice(j, j + 3)}`, 0.45);
      }
      for (let j = 0; j + 4 <= padded.length; j += 1) {
        add(`c4:${padded.slice(j, j + 4)}`, 0.55);
      }
    }
  }

  // L2 normalize so short & long sentences sit on the same decision scale
  let normSq = 0;
  for (const v of counts.values()) normSq += v * v;
  const inv = normSq > 0 ? 1 / Math.sqrt(normSq) : 1;
  if (inv !== 1) {
    for (const [k, v] of counts.entries()) counts.set(k, v * inv);
  }

  return counts;
}
