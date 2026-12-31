/**
 * Canvas text that keeps its direction.
 *
 * This WebView's canvas ignores the bidi isolate characters (U+2066/U+2069) and reverses any run carrying Latin
 * letters, digits or hyphens while the context direction is rtl: a receipt for 2026-12-31 came out «6202-12-13» and a
 * reference D-000002 came out «200000-D», and both were baked into the PNG a customer receives. Nothing here leans on
 * a control character. A Latin run is placed character by character at measured positions, so the order on the paper
 * is the order given here, whatever the canvas thinks about direction.
 */

/** The slice of the 2D context this file needs, so the drawing can be checked without a canvas. */
export interface TextContext {
  measureText(text: string): { width: number };
  fillText(text: string, x: number, y: number): void;
  textAlign: CanvasTextAlign;
  direction: CanvasDirection;
}

/** One stretch of a string in a single script: Arabic reads right to left, everything else left to right. */
export interface ScriptRun {
  readonly text: string;
  readonly ltr: boolean;
}

const ARABIC_LETTER = /[\u0621-\u064A]/;

/**
 * Split a string into the runs that must each keep their own direction: «50,000 ريال يمني» is a Latin run and an
 * Arabic run, and «D-000002» is one Latin run.
 */
export function splitScriptRuns(text: string): readonly ScriptRun[] {
  const runs: ScriptRun[] = [];
  let current = '';
  let currentLtr = false;
  for (const character of text) {
    const arabic = ARABIC_LETTER.test(character);
    const latin = /[A-Za-z0-9]/.test(character);
    // Spaces and punctuation belong to the run they sit in: a space between two Arabic words must not split them.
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

/** The width a string takes when it is drawn run by run. */
export function measureMixed(ctx: TextContext, text: string): number {
  return splitScriptRuns(text).reduce((total, run) => total + ctx.measureText(run.text).width, 0);
}

/**
 * Draw a string that mixes Arabic with Latin letters, digits or hyphens, keeping each run in its own direction.
 *
 * `x` is the left edge of the whole string. The runs are laid out left to right physically, and the Arabic runs are
 * right-aligned inside their own slot, which is the order an Arabic reader expects: «ريال يمني» then its figure.
 */
export function drawMixedText(
  ctx: TextContext,
  text: string,
  x: number,
  y: number,
): { readonly width: number } {
  const runs = splitScriptRuns(text);
  const widths = runs.map((run) => ctx.measureText(run.text).width);
  const total = widths.reduce((sum, width) => sum + width, 0);
  const previousAlign = ctx.textAlign;
  const previousDirection = ctx.direction;
  let cursor = x;
  runs.forEach((run, index) => {
    const width = widths[index] ?? 0;
    if (run.ltr) {
      drawLtrRun(ctx, run.text, cursor, y);
    } else {
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillText(run.text, cursor + width, y);
    }
    cursor += width;
  });
  ctx.textAlign = previousAlign;
  ctx.direction = previousDirection;
  return { width: total };
}

/**
 * Draw a line where the caller's own `textAlign` decides where it sits, the way `fillText` would.
 *
 * This is the drop-in for every `fillText` on a card: same anchor, same alignment, but no run is left for the canvas
 * to reverse.
 */
export function drawText(ctx: TextContext, text: string, x: number, y: number): { readonly width: number } {
  const align = ctx.textAlign;
  const width = measureMixed(ctx, text);
  const left =
    align === 'right'
      ? x - width
      : align === 'center'
        ? x - width / 2
        : align === 'start'
          ? ctx.direction === 'rtl'
            ? x - width
            : x
          : align === 'end'
            ? ctx.direction === 'rtl'
              ? x
              : x - width
            : x;
  return drawMixedText(ctx, text, left, y);
}
