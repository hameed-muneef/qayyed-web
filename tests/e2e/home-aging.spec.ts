import { expect, test } from '@playwright/test';

/**
 * The aging card, seeded with the two receivables that made it lie: سالم owes 400.00 from 15/09/2026 and
 * 1,200.50 from 15/11/2026. The older money belongs in +90 and must stay there; it used to fall into 0–30 as
 * soon as the second receivable existed, so the merchant chased a debt the card said was fresh.
 */
const PARTY = {
  id: 'p-salem',
  name: 'سالم',
  phone: '777123456',
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

const entry = (
  id: string,
  amountMinor: number,
  entryDate: string,
  dueDate: string | null,
  createdAt: number,
): Record<string, unknown> => ({
  id,
  reference: 'D-' + id.padStart(6, '0'),
  type: 'DEBT',
  partyId: PARTY.id,
  side: 'RECEIVABLE',
  currency: 'YER',
  amountMinor,
  entryDate,
  dueDate,
  description: null,
  createdAt,
  reversesEntryId: null,
  correctionOfId: null,
  actor: 'merchant',
  purpose: '',
});

/** A day as the app writes it: YYYY-MM-DD, counted back from today so the journey never depends on the clock. */
function daysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

test.describe('a debt entered on the home screen ages from the day it happened', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('the oldest receivable stays in +90 when a second one is added', async ({ page }) => {
    // The first run leaves a book name, which is what the app reads as "this install is set up".
    await page.goto('/#/onboarding');
    await page.evaluate(() => {
      const put = (key: string, data: unknown): void =>
        localStorage.setItem(key, JSON.stringify({ v: 1, data }));
      put('qy.settings.business', {
        name: 'بقانة البركة',
        country: 'YE',
        createdAt: 1,
        defaultCurrency: 'YER',
        fxBase: '',
        registry: '5512',
      });
      put('qy.debts.parties', []);
      put('qy.debts.entries', []);
      put('qy.debts.allocations', []);
      put('qy.debts.counters', { entry: 0 });
    });

    await page.goto('/#/');
    const card = page.getByTestId('dashboard-aging');
    await expect(card).toBeVisible();

    // An old receivable, typed in today: سالم owes 400.00 since a hundred days ago, due the same day.
    await page.getByTestId('quick-btn-debt').click();
    await page.getByPlaceholder('اسم العميل أو المورد').fill('سالم');
    await page.getByLabel(/المبلغ/).fill('400');
    await page.getByTestId('quick-debt-entry-date').fill(daysAgo(100));
    await page.getByLabel('تاريخ الاستحقاق (اختياري)').fill(daysAgo(100));
    await page.getByRole('button', { name: 'حفظ الدين' }).click();

    await expect(card.getByTestId('aging-bucket-d90')).toContainText('400');

    // A second, fresh receivable for the same person must not drag the old money into the young band.
    await page.getByTestId('quick-btn-debt').click();
    await page.getByPlaceholder('اسم العميل أو المورد').fill('سالم');
    await page.getByLabel(/المبلغ/).fill('1,200.50');
    await page.getByTestId('quick-debt-entry-date').fill(daysAgo(10));
    await page.getByLabel('تاريخ الاستحقاق (اختياري)').fill(daysAgo(1));
    await page.getByRole('button', { name: 'حفظ الدين' }).click();

    await expect(card.getByTestId('aging-bucket-d90')).toContainText('400');
    await expect(card.getByTestId('aging-bucket-d0')).toContainText('1,200.50');
    await expect(card.getByTestId('aging-bucket-d0')).not.toContainText('1,600.50');
  });
});
