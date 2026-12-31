/**
 * Canvas text that keeps its direction and its spacing.
 *
 * This WebView's canvas ignores the bidi isolate characters (U+2066/U+2069) and reverses any run carrying Latin
 * letters, digits or hyphens while the context direction is rtl: a receipt for 2026-12-31 came out «6202-12-13» and a
 * reference D-000002 came out «200000-D», and both were baked into the PNG a customer receives.
 *
 * Nothing here leans on the canvas for direction. A line is cut into tokens — an Arabic run, a Latin run, a space, a
 * piece of punctuation — and laid out right to left by measured width, the way the PDF writer already lays out these
 * same lines. A Latin token is then drawn character by character at its own x, so the order on the paper is the order
 * given here, whatever the canvas thinks about direction.
 */

/** The slice of the 2D context this file needs, so the drawing can be checked without a canvas. */
export interface TextContext {
  measureText(text: string): { width: number };
  fillText(text: string, x: number, y: number): void;
  textAlign: CanvasTextAlign;
  direction: CanvasDirection;
}

/** One stretch of a line that is drawn as a unit: an Arabic word, a Latin run, a space, or punctuation. */
export interface BidiToken {
  readonly kind: 'arabic' | 'latin' | 'space' | 'punct';
  readonly text: string;
}

/** One stretch of a string in a single script: Arabic reads right to left, everything else left to right. */
export interface ScriptRun {
  readonly text: string;
  readonly ltr: boolean;
}

const ARABIC_LETTER = /[\u0621-\u064A]/;

/**
 * A Latin run keeps its own internal punctuation, so a date, a reference, a figure or a Latin parenthetical stays one
 * token and is never cut apart: `S-2026-000123`, `31-12-2026`, `120,000`, `(YER)`, `45%`. A document number keeps its
 * leading `#`, which is part of the number and not punctuation to be moved to the other end of it.
 */
const BIDI_TOKEN =
  /\([A-Za-z0-9#][A-Za-z0-9\s._+/-]*\)|#[A-Za-z0-9][A-Za-z0-9._/,:%-]*|[A-Za-z0-9][A-Za-z0-9._/,:%-]*|[\u0600-\u06FF]+|\s+|./gu;

/** Brackets are mirrored when they are drawn inside an Arabic line, the way the PDF writer mirrors them. */
const MIRRORED: Readonly<Record<string, string>> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
};

/**
 * Cut a line into the tokens that are placed one by one.
 *
 * Words of one script stay together, spaces included, so a line of Arabic is still drawn as one piece: only a change
 * of script cuts the line, and the space at that seam stays a gap of its own.
 */
export function tokenizeBidiLine(text: string): readonly BidiToken[] {
  const tokens: BidiToken[] = [];
  for (const match of text.matchAll(BIDI_TOKEN)) {
    const raw = match[0];
    if (/^\s+$/.test(raw)) {
      tokens.push({ kind: 'space', text: ' ' });
    } else if (/^[\u0600-\u06FF]+$/.test(raw)) {
      tokens.push({ kind: 'arabic', text: raw });
    } else if (/[A-Za-z0-9]/.test(raw)) {
      tokens.push({ kind: 'latin', text: raw });
    } else {
      tokens.push({ kind: 'punct', text: raw });
    }
  }
  return mergeArabicSpans(tokens);
}

/** Glue an Arabic word back onto the Arabic span before it, so the space between them is the canvas's business again. */
function mergeArabicSpans(tokens: readonly BidiToken[]): readonly BidiToken[] {
  const merged: BidiToken[] = [];
  for (const token of tokens) {
    const last = merged[merged.length - 1];
    const beforeLast = merged[merged.length - 2];
    if (token.kind === 'arabic' && last?.kind === 'space' && beforeLast?.kind === 'arabic') {
      merged.splice(merged.length - 2, 2, {
        kind: 'arabic',
        text: `${beforeLast.text} ${token.text}`,
      });
      continue;
    }
    merged.push(token);
  }
  return merged;
}

/** The width a line takes when it is drawn token by token. */
export function measureBidiLine(ctx: TextContext, text: string): number {
  return tokenizeBidiLine(text).reduce((total, token) => total + ctx.measureText(token.text).width, 0);
}

/** Draw a left-to-right run character by character, so the canvas cannot reorder it. */
export function drawLtrRun(ctx: TextContext, text: string, x: number, y: number): number {
  const previousAlign = ctx.textAlign;
  const previousDirection = ctx.direction;
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
  let cursor = x;
  for (const character of text) {
    ctx.fillText(character, cursor, y);
    cursor += ctx.measureText(character).width;
  }
  ctx.textAlign = previousAlign;
  ctx.direction = previousDirection;
  return cursor - x;
}

/**
 * Draw a line right to left from its right edge, one token at a time.
 *
 * Spaces are not drawn: they keep their width as a gap, so the words of a line stay apart on the paper instead of
 * being glued together.
 */
export function drawRtlLine(
  ctx: TextContext,
  text: string,
  rightEdge: number,
  y: number,
): { readonly width: number } {
  const tokens = tokenizeBidiLine(text);
  const previousAlign = ctx.textAlign;
  const previousDirection = ctx.direction;
  let cursor = rightEdge;
  let total = 0;
  for (const token of tokens) {
    const width = ctx.measureText(token.text).width;
    cursor -= width;
    total += width;
    if (token.kind === 'space') continue;
    if (token.kind === 'latin') {
      drawLtrRun(ctx, token.text, cursor, y);
    } else {
      const glyph = token.kind === 'punct' ? (MIRRORED[token.text] ?? token.text) : token.text;
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillText(glyph, cursor + width, y);
    }
  }
  ctx.textAlign = previousAlign;
  ctx.direction = previousDirection;
  return { width: total };
}

/** Draw a line whose `x` is its left edge. */
export function drawMixedText(
  ctx: TextContext,
  text: string,
  x: number,
  y: number,
): { readonly width: number } {
  const width = measureBidiLine(ctx, text);
  drawRtlLine(ctx, text, x + width, y);
  return { width };
}

/**
 * Draw a line where the caller's own `textAlign` decides where it sits, the way `fillText` would.
 *
 * This is the drop-in for every `fillText` on a card: same anchor, same alignment, but the direction and the spacing
 * are the drawer's job, not the canvas's.
 */
export function drawText(ctx: TextContext, text: string, x: number, y: number): { readonly width: number } {
  const align = ctx.textAlign;
  const width = measureBidiLine(ctx, text);
  const rightEdge =
    align === 'right'
      ? x
      : align === 'center'
        ? x + width / 2
        : align === 'start'
          ? ctx.direction === 'rtl'
            ? x
            : x + width
          : align === 'end'
            ? ctx.direction === 'rtl'
              ? x + width
              : x
            : x + width;
  return drawRtlLine(ctx, text, rightEdge, y);
}

/**
 * Split a string into the runs that must each keep their own direction.
 *
 * Kept for the run-level checks: «50,000 ريال يمني» is a Latin run and an Arabic run, and «D-000002» is one Latin run.
 */
export function splitScriptRuns(text: string): readonly ScriptRun[] {
  const runs: ScriptRun[] = [];
  let current = '';
  let currentLtr = false;
  for (const character of text) {
    const arabic = ARABIC_LETTER.test(character);
    const latin = /[A-Za-z0-9]/.test(character);
    if (arabic || latin) {
      const ltr = latin;
      if (current !== '' && ltr !== currentLtr) {
        runs.push({ text: current, ltr: currentLtr });
        current = '';
      }
      currentLtr = ltr;
    }
    current += character;
  }
  if (current !== '') runs.push({ text: current, ltr: currentLtr });
  return runs;
}

/** The width a string takes when it is drawn run by run. */
export function measureMixed(ctx: TextContext, text: string): number {
  return measureBidiLine(ctx, text);
}
