import { expect, test } from '@playwright/test';

/**
 * A receipt photo is kept as a photo, and nothing is scanned or sent.
 *
 * Hameed's call: automatic reading of the receipt goes away. What stays is the photo, the attachment and the manual
 * entry, and this test pins all three: the picture attaches, the row saves, the scan control is gone, and the page
 * makes no request to the old reading route.
 */

const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function seedBook(page: import('@playwright/test').Page): Promise<void> {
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
    put('qy.cashbook.entries', []);
    put('qy.debts.parties', []);
    put('qy.debts.entries', []);
    put('qy.debts.allocations', []);
  });
}

test.use({ viewport: { width: 390, height: 800 } });

test('the receipt photo is attached and the row saved, with no scan and no request', async ({ page }) => {
  const apiCalls: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/')) apiCalls.push(request.url());
  });

  await seedBook(page);
  await page.goto('/#/cashbook');
  await page.getByTestId('cashbook-open-expense').click();

  await page.getByTestId('cashbook-receipt-input').setInputFiles({
    name: 'receipt.png',
    mimeType: 'image/png',
    buffer: ONE_PIXEL_PNG,
  });
  // The photo is kept; the control that used to read it is gone.
  const thumb = page.locator('.qy-receipt-thumb');
  await expect(thumb).toHaveCount(1);
  await expect(thumb).toHaveAttribute('src', /^data:image\//);
  await expect(page.getByTestId('cashbook-ocr-scan')).toHaveCount(0);

  await page.getByTestId('cashbook-amount').fill('250');
  await page.getByTestId('cashbook-category').fill('بضاعة ومخزون');
  await page.getByRole('button', { name: 'حفظ المصروف' }).click();

  await expect(page.getByTestId('cashbook-open-expense')).toBeVisible();
  await page.waitForTimeout(500);
  expect(apiCalls).toEqual([]);
});
