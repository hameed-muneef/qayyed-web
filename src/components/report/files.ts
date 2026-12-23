/**
 * The two things a PDF needs that the browser does not hand over in the shape the drawing code wants: bytes as
 * base64, and Arabic in its joined forms.
 *
 * A PDF library places one glyph at a time, so the joining that a browser does while it lays out a line has to
 * be done here, before the text reaches the page.
 */

import { ArabicShaper } from 'arabic-persian-reshaper';

/**
 * Arabic as the PDF draws it: joined forms, right to left.
 *
 * The shaper reads «أ», «إ» and «آ» as letters that join to what follows them, which is wrong: they join only to
 * the letter before, so «الإصدار» came out as one glued run and printed broken. Each of the three is therefore
 * its own break: the text is split at them, every piece is shaped on its own, and the letter is put back as
 * itself between the pieces.
 */
export function shaped(text: string): string {
  // A string with no Arabic in it is left alone: the shaper rewrites digits and hyphens too, and a date drawn
  // through it loses everything after its first group.
  if (!/[\u0600-\u06FF]/.test(text)) return text;
  const breaks = /([\u0623\u0625\u0622])/;
  // Word by word: the shaper reverses a string, and a space caught in the reversal is a space the PDF drops.
  return text
    .split(' ')
    .map((word) =>
      word
        .split(breaks)
        .map((part) => (breaks.test(part) ? part : ArabicShaper.convertArabic(part)))
        .join(''),
    )
    .join(' ');
}

/** Bytes as the one string a PDF library accepts for an embedded font or image. */
export function base64(bytes: ArrayBuffer): string {
  let binary = '';
  const view = new Uint8Array(bytes);
  for (let index = 0; index < view.length; index += 1) binary += String.fromCharCode(view[index] ?? 0);
  return btoa(binary);
}

/** One file, as the CSV and text exports write it: a quoted cell, and a leading apostrophe on a formula. */
export function csvCell(text: string): string {
  const safe = /^[=+\-@]/.test(text) ? "'" + text : text;
  return '"' + safe.split('"').join('""') + '"';
}
