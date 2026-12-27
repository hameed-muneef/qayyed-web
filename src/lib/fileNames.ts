/**
 * A file name a browser will actually keep.
 *
 * Chrome drops a download name it cannot render and calls the file "download", which is how a customer statement
 * arrives with no name at all. So a file the merchant hands to someone gets an ASCII stem: Arabic letters are
 * transliterated, anything else outside letters, digits and dashes becomes a dash, and the Arabic itself stays inside
 * the document where it belongs.
 */
const ARABIC: Readonly<Record<string, string>> = {
  ا: 'a',
  أ: 'a',
  إ: 'a',
  آ: 'a',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'j',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'dh',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  و: 'w',
  ي: 'y',
  ى: 'a',
  ة: 'h',
  ء: '',
  ئ: 'y',
  ؤ: 'w',
};

/** A short, stable, ASCII stem for a name: «بقانة البركة» → «bqanh-albrkh». */
export function asciiFileStem(name: string, fallback = 'qayyed'): string {
  let out = '';
  for (const character of name.trim()) {
    const mapped = ARABIC[character];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    if (/[A-Za-z0-9]/.test(character)) {
      out += character;
      continue;
    }
    out += '-';
  }
  const cleaned = out.replace(/-+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 48);
  return cleaned === '' ? fallback : cleaned;
}
