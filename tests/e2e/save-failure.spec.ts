import { expect, test } from '@playwright/test';

/**
 * A write the device refuses must not look saved, and the merchant must be able to finish the entry.
 *
 * The failure is synthetic and safe: the page's own storage refuses writes to the cashbook keys while a flag is set,
 * the way a full or locked device would, and nothing is filled or exhausted. What is asserted is the whole promise:
 * the sheet stays open with the entry intact, the screen says the row is not on the device, the retry after the
 * device accepts writes lands once, and the row is not duplicated.
 */

test.use({ viewport: { width: 390, height: 800 } });

test('a refused save says so, keeps the entry, and does not duplicate it on retry', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    const flags = window as unknown as { refuseCashbookWrites: boolean };
    flags.refuseCashbookWrites = true;
    Storage.prototype.setItem = function setItem(key: string, value: string): void {
      if (flags.refuseCashbookWrites && String(key).startsWith('qy.cashbook.')) {
        throw new DOMException('the device refused the write', 'QuotaExceededError');
      }
      original.call(this, key, value);
    };
  });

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
    put('qy.debts.counters', { entry: 1 });
  });

  await page.goto('/#/');
  await page.waitForTimeout(1200);
  await expect(page.getByTestId('save-failure-notice')).toHaveCount(0);

  await page.getByTestId('quick-btn-income').click();
  await page.getByTestId('cashbook-amount').fill('500');
  await page.getByTestId('cashbook-category').fill('مبيعات');
  await page.getByRole('button', { name: 'حفظ الدخل' }).click();

  // The sheet stays open with the entry still in it, and says on the spot that it is not on the device.
  await expect(page.getByTestId('cashbook-amount')).toBeVisible();
  await expect(page.getByTestId('cashbook-amount')).toHaveValue('500');
  await expect(page.getByTestId('cashbook-error')).toContainText('ما اتحفظتش');
  // The retry control stays reachable: the sheet scrolls to it, and it is the control the merchant presses again.
  const retryButton = page.getByRole('button', { name: 'حفظ الدخل' });
  await retryButton.scrollIntoViewIfNeeded();
  await expect(retryButton).toBeVisible();
  await expect(retryButton).toBeEnabled();
  await expect(page.getByTestId('cashbook-error')).toBeVisible();
  await page.screenshot({ path: 'shots/save-failure-sheet.png' });
  // The global notice steps aside for a dialog, because the sheet is already saying it where the merchant looks.
  await expect(page.getByTestId('save-failure-notice')).toHaveCount(0);

  const beforeRetry = await page.evaluate(() => localStorage.getItem('qy.cashbook.entries'));
  expect(beforeRetry === null || !beforeRetry.includes('500')).toBe(true);

  // The device accepts writes again: the same save, retried, lands once.
  await page.evaluate(() => {
    (window as unknown as { refuseCashbookWrites: boolean }).refuseCashbookWrites = false;
  });
  await page.getByRole('button', { name: 'حفظ الدخل' }).click();
  await expect(page.getByTestId('cashbook-amount')).toHaveCount(0);

  const afterRetry = await page.evaluate(() => localStorage.getItem('qy.cashbook.entries'));
  expect(afterRetry).not.toBeNull();
  const rows = (JSON.parse(afterRetry ?? '{"data":[]}') as { data: { kind: string }[] }).data;
  expect(rows).toHaveLength(1);
  expect(rows[0]?.kind).toBe('INCOME');

  // The notice is a book-wide signal: a preference key the same save touched can stay unwritten even after the row
  // lands, and the notice then stays up, which is honest. What this test pins is the row: one of it, and the sheet
  // closed only because the device confirmed the write.
});
