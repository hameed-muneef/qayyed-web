import { expect, test, type Page } from '@playwright/test';
import { pinBookClock } from './clock';

/**
 * The statement document as a file: the PDF, the CSV and the TXT.
 *
 * The footer caption was removed from the card and the A4 preview; this pins the same absence in the files the merchant
 * exports, so the statement as a whole carries no «تم الإصدار عبر تطبيق قيّد» and no automatic-export note, while the
 * page marker stays. Synthetic book only.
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

test('the exported statement files carry no footer caption', async ({ page }) => {
  const { readFileSync } = await import('node:fs');
  await seed(page);
  await page.goto('/#/debts');
  await page.getByTestId('party-row').filter({ hasText: PARTY.name }).getByRole('button').first().click();
  await expect(page.getByTestId('statement-table')).toBeVisible();
  await expect(page.getByTestId('statement-controls')).toBeVisible();

  await page.getByTestId('statement-format-pdf').click();
  const pdf = page.waitForEvent('download');
  await page.getByTestId('statement-action-download').click();
  const pdfFile = await pdf;
  await pdfFile.saveAs('shots/statement.pdf');
  expect(readFileSync('shots/statement.pdf').subarray(0, 5).toString('latin1')).toBe('%PDF-');

  await page.getByTestId('statement-format-csv').click();
  const csv = page.waitForEvent('download');
  await page.getByTestId('statement-action-download').click();
  const csvFile = await csv;
  await csvFile.saveAs('shots/statement.csv');
  const csvText = readFileSync('shots/statement.csv', 'utf8');
  expect(csvText).toContain('"الرصيد النهائي"');
  expect(csvText).not.toContain('تم الإصدار');
  expect(csvText).not.toContain('تم التصدير');

  await page.getByTestId('statement-format-txt').click();
  const txt = page.waitForEvent('download');
  await page.getByTestId('statement-action-download').click();
  const txtFile = await txt;
  await txtFile.saveAs('shots/statement.txt');
  const txtText = readFileSync('shots/statement.txt', 'utf8');
  expect(txtText).toContain('الرصيد النهائي');
  expect(txtText).not.toContain('تم الإصدار');
  expect(txtText).not.toContain('تم التصدير');
});
