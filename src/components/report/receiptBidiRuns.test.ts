import { describe, expect, it } from 'vitest';
import { drawLtrRun, drawMixedText, drawText, measureMixed, tokenizeBidiLine } from './canvasBidi';

/**
 * The line model, on its own.
 *
 * The canvas is faked here, so these checks are about placement and spacing, not about glyphs: what lands where, and
 * whether the gaps that make words separate survive the layout.
 */

/** A canvas context that records where every piece of text landed. */
function recorder(charWidth = 9) {
  const drawn: { text: string; x: number; y: number }[] = [];
  const ctx = {
    direction: 'rtl' as CanvasDirection,
    textAlign: 'right' as CanvasTextAlign,
    font: '',
    fillStyle: '',
    measureText: (text: string) => ({ width: text.length * charWidth }),
    fillText: (text: string, x: number, y: number) => {
      drawn.push({ text, x, y });
    },
  };
  /** What the paper reads: every piece placed by its x, with a space wherever there is a gap between pieces. */
  const compose = (): string => {
    const sorted = drawn.slice().sort((a, b) => a.x - b.x);
    let out = '';
    let previousEnd: number | null = null;
    for (const item of sorted) {
      if (previousEnd !== null && item.x - previousEnd > 0.5) out += ' ';
      out += item.text;
      previousEnd = item.x + item.text.length * charWidth;
    }
    return out;
  };
  return { ctx, drawn, compose };
}

describe('a line is cut into tokens', () => {
  it('keeps a Latin run, a date, a reference and a bracketed code in one piece each', () => {
    expect(tokenizeBidiLine('D-000002')).toEqual([{ kind: 'latin', text: 'D-000002' }]);
    expect(tokenizeBidiLine('31-12-2026')).toEqual([{ kind: 'latin', text: '31-12-2026' }]);
    expect(tokenizeBidiLine('120,000')).toEqual([{ kind: 'latin', text: '120,000' }]);
    expect(tokenizeBidiLine('(YER)')).toEqual([{ kind: 'latin', text: '(YER)' }]);
  });

  it('keeps words of one script together and cuts the line where the script changes', () => {
    expect(tokenizeBidiLine('ريال يمني')).toEqual([{ kind: 'arabic', text: 'ريال يمني' }]);
    // The space at the seam is a token of its own, so it survives as a gap between the two scripts.
    expect(tokenizeBidiLine('ريال يمني (YER)')).toEqual([
      { kind: 'arabic', text: 'ريال يمني' },
      { kind: 'space', text: ' ' },
      { kind: 'latin', text: '(YER)' },
    ]);
  });
});

describe('a date on the card', () => {
  it('is drawn in the order it must read, whatever the canvas direction is', () => {
    const { ctx, compose } = recorder();
    ctx.direction = 'rtl';
    drawLtrRun(ctx, '31-12-2026', 34, 100);
    expect(compose()).toBe('31-12-2026');
  });

  it('is not reversed for a year that would show the bug at a glance', () => {
    const { ctx, compose } = recorder();
    drawLtrRun(ctx, '01-01-2030', 34, 100);
    expect(compose()).toBe('01-01-2030');
    expect(compose()).not.toBe('0302-10-10');
  });
});

describe('a reference on the card', () => {
  it('is drawn left to right, letter first', () => {
    const { ctx, compose } = recorder();
    drawLtrRun(ctx, 'D-000002', 200, 100);
    expect(compose()).toBe('D-000002');
  });

  it('starts where it is placed and takes the width it measured', () => {
    const { ctx, drawn } = recorder(7);
    const width = drawLtrRun(ctx, 'D-000002', 100, 50);
    expect(width).toBe(56);
    expect(drawn[0]?.x).toBe(100);
  });
});

describe('a line that mixes Arabic with Latin', () => {
  it('lays the runs out right to left with their spacing intact', () => {
    const { ctx, compose } = recorder();
    drawMixedText(ctx, 'ريال يمني (YER)', 0, 10);
    expect(compose()).toBe('(YER) ريال يمني');
  });

  it('keeps the separator between two words of different scripts', () => {
    const { ctx, compose } = recorder();
    drawMixedText(ctx, 'قيّد · Qayyed', 0, 10);
    expect(compose()).toBe('Qayyed · قيّد');
  });

  it('measures the same width it draws', () => {
    const { ctx } = recorder(6);
    const measured = measureMixed(ctx, 'ريال يمني (YER)');
    const drawn = drawMixedText(ctx, 'ريال يمني (YER)', 0, 10);
    expect(drawn.width).toBe(measured);
  });

  it('honours the caller alignment when it is used as the drop-in for fillText', () => {
    const { ctx, drawn } = recorder();
    ctx.textAlign = 'center';
    drawText(ctx, 'ريال يمني (YER)', 500, 10);
    const width = measureMixed(ctx, 'ريال يمني (YER)');
    // The Arabic span is anchored by its right edge, the Latin run by its left, so the line sits on both edges of the
    // band a centred string of that width would take.
    const latin = drawn.filter((item) => item.text.length === 1);
    const arabic = drawn.find((item) => item.text.length > 1);
    expect(latin[0]?.x).toBeCloseTo(500 - width / 2, 5);
    expect(arabic?.x).toBeCloseTo(500 + width / 2, 5);
  });
});
