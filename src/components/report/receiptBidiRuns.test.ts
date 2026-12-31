import { describe, expect, it } from 'vitest';
import { drawLtrRun, drawMixedText, measureMixed, splitScriptRuns } from './receiptCard';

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
  // What the paper reads: every piece placed by its x, joined in order.
  const order = () =>
    drawn
      .slice()
      .sort((a, b) => a.x - b.x)
      .map((item) => item.text)
      .join('');
  return { ctx, drawn, order };
}

describe('a date on the card', () => {
  it('is drawn in the order it must read, whatever the canvas direction is', () => {
    const { ctx, order } = recorder();
    ctx.direction = 'rtl';
    drawLtrRun(ctx, '31-12-2026', 34, 100);
    // Sorted by position, the characters on the paper read day, month, year.
    expect(order()).toBe('31-12-2026');
  });

  it('is not reversed for a year that would show the bug at a glance', () => {
    const { ctx, order } = recorder();
    drawLtrRun(ctx, '01-01-2030', 34, 100);
    expect(order()).toBe('01-01-2030');
    expect(order()).not.toBe('0302-10-10');
  });
});

describe('a reference on the card', () => {
  it('is drawn left to right, letter first', () => {
    const { ctx, order } = recorder();
    drawLtrRun(ctx, 'D-000002', 200, 100);
    expect(order()).toBe('D-000002');
  });

  it('starts where it is placed and takes the width it measured', () => {
    const { ctx, drawn } = recorder(7);
    const width = drawLtrRun(ctx, 'D-000002', 100, 50);
    expect(width).toBe(56);
    expect(drawn[0]?.x).toBe(100);
  });
});

describe('a line that mixes Arabic with Latin', () => {
  it('is split into runs of one script each', () => {
    expect(splitScriptRuns('50,000 ريال يمني')).toEqual([
      { text: '50,000 ', ltr: true },
      { text: 'ريال يمني', ltr: false },
    ]);
    expect(splitScriptRuns('D-000002')).toEqual([{ text: 'D-000002', ltr: true }]);
  });

  it('draws the Latin part un-reversed and the Arabic part as its own run', () => {
    const { ctx, order } = recorder();
    drawMixedText(ctx, 'ريال يمني (YER)', 0, 10);
    expect(order()).toBe('ريال يمني (YER)');
  });

  it('measures the same width it draws', () => {
    const { ctx } = recorder(6);
    const measured = measureMixed(ctx, 'ريال يمني (YER)');
    const drawn = drawMixedText(ctx, 'ريال يمني (YER)', 0, 10);
    expect(drawn.width).toBe(measured);
  });
});
