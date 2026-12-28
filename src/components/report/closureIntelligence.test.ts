/**
 * The closure report must come out of a book whatever shape its closings are in.
 *
 * A closing is meant to carry at least one revision, but a book written by an older build can hold one with the list
 * missing, and reading `revisions.length` on it threw: the merchant pressed the closure pill, the screen said only that
 * the report had failed, and no file was written. These three cases pin the shapes a real book can hold.
 */
import { describe, expect, it } from 'vitest';
import { buildClosureIntelligenceDocument } from './closureIntelligenceData';
import { generateClosureIntelligencePdf } from './debtsClosurePdf';
import type { DailyClosing } from '../../features/cashbook/closing';

const revision = {
  revision: 1,
  closedAt: 1_766_900_000_000,
  openingMinor: 0,
  incomeMinor: 1_700_000,
  expenseMinor: 0,
  customerCollectionsMinor: 0,
  supplierPaymentsMinor: 0,
  expectedMinor: 1_700_000,
  countedMinor: 1_680_000,
  differenceMinor: -20_000,
  status: 'SHORTAGE' as const,
  note: null,
  correctionReason: null,
  cashOnly: true,
};

const base = {
  currencies: ['YER'],
  cadence: 'daily' as const,
  today: '2026-12-28',
  shopName: 'بقانة البركة',
  ownerName: 'حامد',
  showSignature: true,
  showStamp: true,
  showQr: true,
  cashItems: [],
  transfers: [],
};

const build = (closings: readonly unknown[]) =>
  buildClosureIntelligenceDocument({ ...base, closings: closings as readonly DailyClosing[] });

describe('the closure report and the shapes a closing can hold', () => {
  it('builds a report from a closing whose revisions list is missing', async () => {
    const doc = build([{ dateIso: '2026-12-28', currency: 'YER' }]);
    const blob = await generateClosureIntelligencePdf(doc);
    expect(blob.size).toBeGreaterThan(1000);
  });

  it('builds a report from a closing whose revisions list is empty', async () => {
    const doc = build([{ dateIso: '2026-12-28', currency: 'YER', revisions: [] }]);
    const blob = await generateClosureIntelligencePdf(doc);
    expect(blob.size).toBeGreaterThan(1000);
  });

  it('builds a report from a closing with several revisions, and reads the last one', async () => {
    const doc = build([
      {
        dateIso: '2026-12-28',
        currency: 'YER',
        revisions: [
          revision,
          { ...revision, revision: 2, countedMinor: 1_700_000, differenceMinor: 0, status: 'BALANCED' },
        ],
      },
    ]);
    const blob = await generateClosureIntelligencePdf(doc);
    expect(blob.size).toBeGreaterThan(1000);
    expect(JSON.stringify(doc)).toContain('BALANCED');
  });
});
