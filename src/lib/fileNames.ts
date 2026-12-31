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
    if (/[\u064B-\u065F\u0670]/.test(character)) continue;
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

/**
 * A file name in Arabic, for the file that lands on the phone.
 *
 * He asked for it in his own words: «المفروض يكون الاسم بالعربي». The ASCII stem above exists for the browser, where
 * Chrome drops a name it cannot render and calls the file «download»; on the phone the name is written through
 * MediaStore by the app itself, so Arabic is what the merchant sees in his file manager and what he can search for.
 * Letters, digits, spaces and dashes are kept; everything else becomes a dash; the stem is trimmed to a sane length.
 */
export function arabicFileStem(text: string, fallback = 'قيّد'): string {
  const kept = [...text.trim()]
    .map((character) => (/[\u0621-\u064A0-9A-Za-z]/.test(character) ? character : ' '))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ /g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return kept === '' ? fallback : kept;
}

/**
 * The same name, ready for a browser download.
 *
 * The phone keeps the Arabic name; the anchor download gets an ASCII one, because Chrome drops a name it cannot render.
 * Both name the same document: the stem is transliterated, the extension is kept.
 */
export function asciiFileName(fileName: string, fallback = 'qayyed'): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return asciiFileStem(fileName, fallback);
  const extension = fileName.slice(dot + 1);
  return (
    asciiFileStem(fileName.slice(0, dot), fallback) +
    (/^[A-Za-z0-9]+$/.test(extension) ? '.' + extension : '')
  );
}

/**
 * The name the phone itself keeps: Arabic kept, path separators and reserved symbols removed.
 *
 * One name for one document, whether it is saved into Download/qayyed or handed to the share sheet. The merchant reads
 * it in his file manager and in WhatsApp, and it has to be the name he would say out loud.
 */
export function phoneFileName(fileName: string, fallback = 'قيّد'): string {
  const lastSegment = fileName.split(/[\\/]/).pop() ?? '';
  const cleaned = [...lastSegment.trim()]
    .filter((ch) => ch.charCodeAt(0) >= 32 && !/[<>:"/\\|?*]/.test(ch))
    .join('')
    .replace(/\.\.+/g, '.')
    .replace(/^\.+/, '')
    .trim();
  return cleaned === '' ? fallback : cleaned;
}
