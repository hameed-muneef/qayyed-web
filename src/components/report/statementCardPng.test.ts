import { afterEach, describe, expect, it } from 'vitest';
import type { StatementFile } from '../../features/debts/statementFiles';
import { generateStatementCardPng } from './statementCardPng';

/**
 * The statement card as a customer receives it.
 *
 * The card draws under an RTL context, and this WebView's canvas reverses any run carrying Latin letters, digits or
 * hyphens: the reference, the period, the dates and every figure would come out mirrored. These checks read what
 * actually reached `fillText` and where it landed, so they judge the picture, not the string that went in.
 */

const file: StatementFile = {
  heading: 'كشف حساب',
  shopName: 'بقانة البركة',
  registry: 'السجل التجاري: 5512',
  reference: '#QYD-2026-5187',
  referenceLabel: 'رقم الكشف',
  qrCaption: '',
  partyName: 'أحمد علي',
  customerLabel: 'العميل',
  partyPhone: '777123456',
  phoneLabel: 'رقم الهاتف',
  periodLabel: 'الفترة',
  period: 'من 01/12/2026 إلى 23/12/2026',
  issuedLabel: 'تاريخ الإصدار',
  issued: '2026-12-23',
  columns: ['التاريخ', 'الوصف', 'دين جديد', 'مدفوع', 'صافي الدين', 'الحالة'],
  rows: [
    ['05/12/2026', 'D-000001 · فاتورة', '120,000', '—', '120,000', 'مستحق'],
    ['20/12/2026', 'P-000002 · دفعة', '—', '40,000', '80,000', 'مسدد'],
  ],
  summary: {
    debt: '120,000',
    paid: '40,000',
    balance: '80,000',
    state: 'مستحق الدفع',
    settled: false,
    stateTone: 'due',
  },
  opening: '0',
  reconciliation: [
    { label: 'رصيد أول المدة', value: '0' },
    { label: 'إجمالي الديون', value: '120,000' },
    { label: 'المدفوعات', value: '40,000' },
    { label: 'الرصيد النهائي', value: '80,000' },
  ],
  cancelledDebt: 0,
  cancelledPayment: 0,
  cancelledDebtLabel: 'دين ملغي',
  cancelledPaymentLabel: 'دفعة ملغاة',
  summaryLabels: ['إجمالي الديون', 'المدفوعات', 'صافي الدين'],
  totals: [
    {
      currency: 'YER',
      label: 'الرصيد النهائي',
      debt: '120,000',
      paid: '40,000',
      balance: '80,000',
      state: 'مستحق لك',
      stateTone: 'due' as const,
    },
  ],
  pageLabel: 'صفحة',
  pageOf: 'من',
  activeWord: 'مستحق',
  cancelledWord: 'ملغى',
  reversalWord: 'عكس قيد',
  audit: [],
  auditTitle: 'سجل الإلغاء',
  reconciliationTitle: 'من أين جاء الرصيد:',
  previousPeriod: null,
  signature: 'توقيع أو ختم المحل:',
  balanceInWords: 'ثمانون ألف ريال يمني فقط لا غير (لك)',
};

interface DrawnText {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly align: CanvasTextAlign;
}

function installRecordingCanvas(): {
  drawn: DrawnText[];
  composed: () => string[];
  /** Every line of the card: the pieces at one y, in the order they sit on the paper. */
  lines: () => { y: number; text: string; chars: string }[];
} {
  const drawn: DrawnText[] = [];
  const context = {
    measureText: (text: string) => ({ width: text.length * 9 }),
    fillText: (text: string, x: number, y: number) => {
      // The anchor means different edges depending on the alignment, so the record keeps it.
      drawn.push({ text, x, y, align: context.textAlign });
    },
    textAlign: 'left' as CanvasTextAlign,
    direction: 'rtl' as CanvasDirection,
    textBaseline: 'alphabetic' as CanvasTextBaseline,
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    beginPath: () => undefined,
    closePath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    arc: () => undefined,
    arcTo: () => undefined,
    quadraticCurveTo: () => undefined,
    bezierCurveTo: () => undefined,
    rect: () => undefined,
    clip: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    fillRect: () => undefined,
    clearRect: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    translate: () => undefined,
    scale: () => undefined,
    rotate: () => undefined,
    setLineDash: () => undefined,
    drawImage: () => undefined,
    createLinearGradient: () => ({ addColorStop: () => undefined }),
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
    toBlob: (callback: (blob: Blob | null) => void) => callback(new Blob(['x'])),
    toDataURL: () => 'data:image/png;base64,',
  };
  class FakeImage {
    crossOrigin = '';
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_value: string) {
      this.onerror?.();
    }
  }
  // @ts-expect-error a stub document, enough for the card's own use of it
  globalThis.document = { createElement: () => canvas };
  // @ts-expect-error a stub image that never loads, so the card falls back to its drawn mark
  globalThis.Image = FakeImage;
  return {
    drawn,
    composed: () => {
      const byY = new Map<number, DrawnText[]>();
      for (const item of drawn) {
        const list = byY.get(item.y) ?? [];
        list.push(item);
        byY.set(item.y, list);
      }
      return [...byY.values()].map((items) => {
        let out = '';
        let previousEnd: number | null = null;
        for (const item of items.slice().sort((a, b) => a.x - b.x)) {
          const width = item.text.length * 9;
          const left =
            item.align === 'right' ? item.x - width : item.align === 'center' ? item.x - width / 2 : item.x;
          if (previousEnd !== null && left - previousEnd > 0.5) out += ' ';
          out += item.text;
          previousEnd = left + width;
        }
        return out;
      });
    },
    lines: () => {
      const byY = new Map<number, DrawnText[]>();
      for (const item of drawn) {
        const list = byY.get(item.y) ?? [];
        list.push(item);
        byY.set(item.y, list);
      }
      return [...byY.entries()].map(([y, items]) => {
        const sorted = items.slice().sort((a, b) => a.x - b.x);
        return {
          y,
          text: sorted.map((item) => item.text).join(''),
          // Only single characters count: a whole string drawn in one call is exactly what the canvas reorders.
          chars: sorted
            .filter((item) => item.text.length === 1)
            .map((item) => item.text)
            .join(''),
        };
      });
    },
  };
}

describe('the statement card as it is drawn', () => {
  afterEach(() => {
    // @ts-expect-error the stubs are removed after each case
    delete globalThis.document;
    // @ts-expect-error the stubs are removed after each case
    delete globalThis.Image;
  });

  it('draws the reference, the period, the dates and the figures in reading order', async () => {
    const canvas = installRecordingCanvas();
    await generateStatementCardPng(file);

    const lines = canvas.lines();
    const has = (needle: string): boolean => lines.some((line) => line.chars.includes(needle));

    // The document number and the period, which a customer quotes back when something is wrong.
    expect(has('#QYD-2026-5187'), 'the reference reads hash, letters, then digits').toBe(true);
    expect(has('01/12/2026'), 'the period start reads day first').toBe(true);
    expect(has('23/12/2026'), 'the period end reads day first').toBe(true);
    // A movement row's date and figure, and a headline figure.
    expect(has('05/12/2026'), 'a row date reads day first').toBe(true);
    expect(has('120,000'), 'a figure reads its digits in order').toBe(true);

    // The composed lines: each mixed line keeps its runs, its separators and the gaps between them.
    const composed = canvas.composed();
    // The document number keeps its hash in front, where a document number is written.
    expect(
      composed.some((line) => line === '#QYD-2026-5187 :رقم المستند'),
      'the document number line reads as one piece with its label',
    ).toBe(true);
    expect(composed.some((line) => line.includes('QYD-2026-5187#'))).toBe(false);

    // The amount in words carries no direction marker: the KPIs and the rows already say which way the balance runs.
    expect(
      composed.some((line) => line.includes('فقط لا غير')),
      'the words line',
    ).toBe(true);
    expect(composed.some((line) => line.includes('(لك)'))).toBe(false);
    expect(composed.some((line) => line.includes('(عليك)'))).toBe(false);

    // And nothing leans on a bidi control character: this canvas drops them.
    const text = canvas.drawn.map((item) => item.text).join('');
    for (const control of ['\u2066', '\u2067', '\u2068', '\u2069', '\u200e', '\u200f', '\u202a', '\u202b']) {
      expect(text, `no ${control} on the card`).not.toContain(control);
    }
  });
});
