/**
 * Display-only thousands-separator helpers for money input fields.
 *
 * Commas are ONLY added when rendering into the input element and are always stripped before
 * reaching React state, domain parsing (`parseAmount`), integer `Minor` storage, or exports.
 */

const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_ZERO = 0x06f0;

/** Converts Arabic-Indic (٠-٩) and Persian (۰-۹) digits to ASCII (0-9), and Arabic decimal ٫ to '.'. */
export function normalizeAmountDigits(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      out += String(code - ARABIC_INDIC_ZERO);
    } else if (code >= EXTENDED_ARABIC_ZERO && code <= EXTENDED_ARABIC_ZERO + 9) {
      out += String(code - EXTENDED_ARABIC_ZERO);
    } else if (code === 0x066b) {
      out += '.';
    } else {
      out += text[i] ?? '';
    }
  }
  return out;
}

/** Strips display-only grouping separators (',', '٬', spaces) and normalizes digits for pure storage/parsing. */
export function stripAmountFormatting(display: string): string {
  return normalizeAmountDigits(display).replace(/[,٬\s]/g, '');
}

function groupDigits(digits: string): string {
  let out = '';
  for (let end = digits.length; end > 0; end -= 3) {
    const start = Math.max(0, end - 3);
    const part = digits.slice(start, end);
    out = out === '' ? part : part + ',' + out;
  }
  return out;
}

/** Formats a plain or formatted numeric string with commas every 3 integer digits for display only. */
export function formatAmountInputDisplay(raw: string): string {
  const cleaned = stripAmountFormatting(raw);
  if (cleaned === '') return '';
  const match = /^(\d+)(\.\d*)?$/.exec(cleaned);
  if (!match) return cleaned;
  const whole = match[1] ?? '';
  const frac = match[2] ?? '';
  return groupDigits(whole) + frac;
}

function isSeparatorChar(ch: string): boolean {
  return ch === ',' || ch === '٬' || ch === ' ' || ch === '\u00a0';
}

/** Maps a caret index in the user-edited text to the matching logical position in the formatted display string. */
export function caretAfterFormatting(
  editedDisplay: string,
  selectionEnd: number,
  nextFormatted: string,
): number {
  let nonSepBefore = 0;
  const limit = Math.min(Math.max(selectionEnd, 0), editedDisplay.length);
  for (let i = 0; i < limit; i++) {
    if (!isSeparatorChar(editedDisplay[i] ?? '')) nonSepBefore++;
  }
  if (nonSepBefore === 0) return 0;

  let seen = 0;
  for (let i = 0; i < nextFormatted.length; i++) {
    if (!isSeparatorChar(nextFormatted[i] ?? '')) {
      seen++;
      if (seen === nonSepBefore) return i + 1;
    }
  }
  return nextFormatted.length;
}

/** Handles Backspace/Delete directly adjacent to a visual comma so deleting skips the comma and removes the digit. */
export function deleteAdjacentDigitForComma(
  display: string,
  caret: number,
  direction: 'backward' | 'forward',
): { readonly nextRaw: string; readonly nextCaret: number } | null {
  if (direction === 'backward' && caret >= 2 && display[caret - 1] === ',') {
    const spliced = display.slice(0, caret - 2) + display.slice(caret);
    const nextRaw = stripAmountFormatting(spliced);
    const nextFormatted = formatAmountInputDisplay(nextRaw);
    const nextCaret = caretAfterFormatting(spliced, caret - 2, nextFormatted);
    return { nextRaw, nextCaret };
  }
  if (direction === 'forward' && caret < display.length - 1 && display[caret] === ',') {
    const spliced = display.slice(0, caret) + display.slice(caret + 2);
    const nextRaw = stripAmountFormatting(spliced);
    const nextFormatted = formatAmountInputDisplay(nextRaw);
    const nextCaret = caretAfterFormatting(spliced, caret, nextFormatted);
    return { nextRaw, nextCaret };
  }
  return null;
}
