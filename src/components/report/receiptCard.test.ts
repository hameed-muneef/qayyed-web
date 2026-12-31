import { afterEach, describe, expect, it } from 'vitest';
import { renderReceiptCardPng, type ReceiptCardData } from './receiptCard';

function installRecordingCanvas(): {
  drawn: { text: string; x: number; y: number }[];
  drawnAt: (y: number) => { text: string; x: number; y: number }[];
  orderAt: (y: number) => string;
} {
  const drawn: { text: string; x: number; y: number }[] = [];
  const context = {
    measureText: (text: string) => ({ width: text.length * 9 }),
    fillText: (text: string, x: number, y: number) => {
      drawn.push({ text, x, y });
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
  return {
    drawn,
    drawnAt: (y: number) => drawn.filter((item) => Math.abs(item.y - y) < 0.5).sort((a, b) => a.x - b.x),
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

    // The date strip is one line of paper. Read by position, left to right, it must be the entry's date.
    const label = canvas.drawn.find((item) => item.text.includes('التاريخ'));
    expect(label, 'the date label is on the card').toBeDefined();
    const chars = canvas
      .drawnAt(label!.y)
      .filter((item) => item.text.length === 1)
      .map((item) => item.text)
      .join('');
    expect(chars).toContain('31-12-2026');
    expect(chars).toContain('D-000002');

    // And the strip as a whole never shows either of them backwards.
    const strip = canvas.orderAt(label!.y);
    expect(strip).not.toContain('6202-12-13');
    expect(strip).not.toContain('200000-D');
  });
});
