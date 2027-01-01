import { expect, test, type Page } from '@playwright/test';
import { pinBookClock } from './clock';

/**
 * The statement carries no footer caption.
 *
 * The two lines beside the QR («التحقق من صحة الكشف عبر تطبيق قيّد» and the automatic-export note) are gone from the
 * exported card, and the same block is gone from the A4 preview. The QR itself stays. Synthetic book only.
 */

// The seeded rows are dated December 2026, so the clock is pinned inside them.
test.beforeEach(async ({ page }) => {
  await pinBookClock(page);
});

const PARTY = {
  id: 'p1',
  name: 'أبو أحمد الشامي',
  phone: '777123456',
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

const entry = (over: Record<string, unknown>) => ({
  reference: 'D-000001',
  type: 'DEBT',
  partyId: 'p1',
  side: 'RECEIVABLE',
  currency: 'YER',
  amountMinor: 12000000,
  entryDate: '2026-12-05',
  dueDate: null,
  description: null,
  createdAt: 1,
  reversesEntryId: null,
  correctionOfId: null,
  actor: 'owner',
  purpose: '',
  ...over,
});

const ENTRIES = [
  entry({ id: 'e1', reference: 'D-000001', amountMinor: 12000000, description: 'بضاعة آجلة', createdAt: 1 }),
  entry({
    id: 'e2',
    reference: 'P-000002',
    type: 'PAYMENT',
    amountMinor: 4000000,
    entryDate: '2026-12-10',
    description: 'دفعة نقدية',
    createdAt: 2,
  }),
  entry({ id: 'e3', reference: 'D-000003', amountMinor: 450000, entryDate: '2026-12-15', createdAt: 3 }),
  entry({
    id: 'e4',
    reference: 'R-000004',
    type: 'REVERSAL',
    amountMinor: 450000,
    entryDate: '2026-12-16',
    createdAt: 4,
    reversesEntryId: 'e3',
  }),
];

async function seed(page: Page): Promise<void> {
  await page.addInitScript(
    (payload) => {
      const put = (key: string, data: unknown): void =>
        localStorage.setItem(key, JSON.stringify({ v: 1, data }));
      put('qy.debts.parties', payload.parties);
      put('qy.debts.entries', payload.entries);
      put('qy.debts.allocations', []);
      put('qy.cashbook.entries', []);
      put('qy.settings.business', {
        name: 'بقانة البركة',
        country: 'YE',
        createdAt: 1,
        defaultCurrency: 'YER',
        fxBase: '',
        registry: '5512',
      });
    },
    { parties: [PARTY], entries: ENTRIES },
  );
}

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

test('the statement has no footer caption, and keeps its QR', async ({ page }) => {
  await seed(page);
  await page.goto('/#/debts');
  await page.getByTestId('party-row').filter({ hasText: PARTY.name }).getByRole('button').first().click();
  await expect(page.getByTestId('statement-table')).toBeVisible();

  // The A4 preview: no verification caption, no issue line, and the QR still drawn.
  const statement = page.getByTestId('party-statement');
  await statement.scrollIntoViewIfNeeded();
  const text = await statement.innerText();
  expect(text).not.toContain('التحقق من صحة الكشف');
  expect(text).not.toContain('عبر تطبيق قيّد');
  expect(text).not.toContain('تم الإصدار عبر تطبيق قيّد');
  await expect(page.getByTestId('report-qr')).toBeVisible();
  await page.screenshot({ path: 'shots/statement-a4-390.png' });

  // The exported card: the file itself, for inspection.
  await page.getByTestId('statement-format-png').click();
  const downloading = page.waitForEvent('download');
  await page.getByTestId('statement-action-download').click();
  const file = await downloading;
  await file.saveAs('shots/statement-card-no-footer.png');
  const { statSync } = await import('node:fs');
  expect(statSync('shots/statement-card-no-footer.png').size).toBeGreaterThan(20000);
});
