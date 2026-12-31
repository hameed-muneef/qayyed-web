import { afterEach, describe, expect, it } from 'vitest';
import { renderReceiptCardPng, type ReceiptCardData } from './receiptCard';

function installRecordingCanvas(): {
  drawn: { text: string; x: number; y: number; align: CanvasTextAlign }[];
  drawnAt: (y: number) => { text: string; x: number; y: number }[];
  composeAt: (y: number) => string;
  lines: () => { y: number; composed: string }[];
  orderAt: (y: number) => string;
} {
  const drawn: { text: string; x: number; y: number; align: CanvasTextAlign }[] = [];
  const context = {
    measureText: (text: string) => ({ width: text.length * 9 }),
    fillText: (text: string, x: number, y: number) => {
      // The anchor means different edges depending on the alignment, so the record keeps it.
      drawn.push({ text, x, y, align: context.textAlign });
    },
    textAlign: 'left' as CanvasTextAlign,
    direction: 'rtl' as CanvasDirection,
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    arc: () => undefined,
    arcTo: () => undefined,
    closePath: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    fillRect: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    translate: () => undefined,
    scale: () => undefined,
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    clip: () => undefined,
    quadraticCurveTo: () => undefined,
    bezierCurveTo: () => undefined,
    rect: () => undefined,
    setLineDash: () => undefined,
    drawImage: () => undefined,
    rotate: () => undefined,
    measureTextWidth: () => 0,
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
    toDataURL: () => 'data:image/png;base64,',
    toBlob: (callback: (blob: Blob | null) => void) => callback(new Blob(['x'])),
  };
  // @ts-expect-error a stub document, enough for the card's own use of it
  globalThis.document = { createElement: () => canvas, fonts: { ready: Promise.resolve() } };
  const at = (y: number) => drawn.filter((item) => Math.abs(item.y - y) < 0.5).sort((a, b) => a.x - b.x);
  const edges = (item: { text: string; x: number; align: CanvasTextAlign }) => {
    const width = item.text.length * 9;
    const left =
      item.align === 'right' ? item.x - width : item.align === 'center' ? item.x - width / 2 : item.x;
    return { left, right: left + width };
  };
  /** Every line of the card as it reads on the paper: a space wherever the drawer left a gap between pieces. */
  const lines = (): { y: number; composed: string }[] =>
    [...new Set(drawn.map((item) => item.y))]
      .sort((a, b) => a - b)
      .map((y) => {
        let composed = '';
        let previousEnd: number | null = null;
        for (const item of at(y)) {
          const edge = edges(item);
          if (previousEnd !== null && edge.left - previousEnd > 0.5) composed += ' ';
          composed += item.text;
          previousEnd = edge.right;
        }
        return { y, composed };
      });
  return {
    drawn,
    drawnAt: at,
    composeAt: (y: number) => lines().find((line) => line.y === y)?.composed ?? '',
    lines,
    orderAt: (y: number) =>
      drawn
        .filter((item) => Math.abs(item.y - y) < 0.5)
        .sort((a, b) => a.x - b.x)
        .map((item) => item.text)
        .join(''),
  };
}

const CARD: ReceiptCardData = {
  receiptType: 'receipt',
  businessName: 'بقانة البركة',
  partyName: 'محمد الصبري',
  reference: 'D-000002',
  dateIso: '2026-12-31',
  paidMinor: 50_000 as never,
  currency: 'YER',
};

describe('the card as it is actually drawn', () => {
  afterEach(() => {
    // @ts-expect-error the stub is removed after each case
    delete globalThis.document;
  });

  it('draws the date and the reference in the order the entry has them', async () => {
    const canvas = installRecordingCanvas();
    await renderReceiptCardPng(CARD);

    // Nothing on the card may lean on a bidi control character: this WebView's canvas drops them and
    // reverses the run instead, which is exactly how the date reached a customer backwards.
    const text = canvas.drawn.map((item) => item.text).join('');
    for (const control of ['\u2066', '\u2067', '\u2068', '\u2069', '\u200e', '\u200f', '\u202a', '\u202b']) {
      expect(text, `no ${control} on the card`).not.toContain(control);
    }

    const composed = canvas.lines().map((line) => line.composed);
    // The date strip, read left to right off the paper, is the entry's own date.
    expect(
      composed.some((line) => line.includes('31-12-2026')),
      'the date reads day first',
    ).toBe(true);
    expect(composed.some((line) => line.includes('6202-12-13'))).toBe(false);
    // The reference reads letter first, then its digits.
    expect(
      composed.some((line) => line.includes('D-000002')),
      'the reference reads letter first',
    ).toBe(true);
    expect(composed.some((line) => line.includes('200000-D'))).toBe(false);
  });

  it('keeps the separator and the spacing of a line that mixes the two scripts', async () => {
    const canvas = installRecordingCanvas();
    await renderReceiptCardPng(CARD);
    const composed = canvas.lines().map((line) => line.composed);

    // The brand line is a line of its own: exactly the shop's own words, the dot between them, a gap on each side.
    expect(composed, 'the brand line').toContain('Qayyed · قيّد');

    // The currency row: the code stays one bracketed piece, the Arabic name stays whole, and the space between them
    // is a real gap on the paper rather than two words glued together.
    expect(
      composed.some((line) => line.includes('(YER) ريال يمني')),
      'the currency row',
    ).toBe(true);
    expect(composed.some((line) => line.includes('ريال يمنيYER'))).toBe(false);
    expect(composed.some((line) => line.includes('(ريال'))).toBe(false);
  });
});
