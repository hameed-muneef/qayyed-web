import { expect, test } from '@playwright/test';
import { pinBookClock } from './clock';

/**
 * A write the device refuses must not look saved, and the merchant must be able to finish the entry.
 *
 * The failure is synthetic and safe: the page's own storage refuses writes to the cashbook keys while a flag is set,
 * the way a full or locked device would, and nothing is filled or exhausted. What is asserted is the whole promise:
 * the sheet stays open with the entry intact, the screen says the row is not on the device, the retry after the
 * device accepts writes lands once, and the row is not duplicated.
 */

test.use({ viewport: { width: 390, height: 800 } });

// The seeded rows are dated December 2026, so the clock is pinned inside them.
test.beforeEach(async ({ page }) => {
  await pinBookClock(page);
});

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
  await page.evaluate(() => {
    (window as unknown as { refuseReceiptWrites: boolean }).refuseReceiptWrites = true;
  });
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

test('a movement that landed is not called unsaved because its photo did not', async ({ page }) => {
  // The refusal is armed in sessionStorage, so it is still armed after any reload the app does, and it is armed before
  // the photo is chosen: the photo's write is refused, and it stays refused through the save.
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function setItem(key: string, value: string): void {
      const armed = window.sessionStorage.getItem('refuseReceiptWrites') === '1';
      if (armed && String(key).startsWith('qy.cashbook.receipts')) {
        throw new DOMException('the device refused the photo', 'QuotaExceededError');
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
    // A row that was already in the book, with a photo already stored for it.
    put('qy.cashbook.entries', [
      {
        id: 'old-row',
        kind: 'INCOME',
        category: 'مبيعات',
        currency: 'YER',
        amountMinor: 100,
        dateIso: '2026-12-20',
        note: null,
        party: null,
        method: 'cash',
        cancelled: false,
        cancelledAt: null,
      },
    ]);
    put('qy.cashbook.receipts', { 'old-row': 'data:image/png;base64,AAAA' });
  });
  await page.goto('/#/');
  await page.evaluate(() => {
    window.sessionStorage.setItem('refuseReceiptWrites', '1');
  });
  await page.waitForTimeout(800);

  await page.getByTestId('quick-btn-income').click();
  await page.getByTestId('cashbook-receipt-input').setInputFiles({
    name: 'receipt.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await page.getByTestId('cashbook-amount').fill('300');
  await page.getByTestId('cashbook-category').fill('مبيعات');
  await page.getByRole('button', { name: 'حفظ الدخل' }).click();

  // The movement is on the device: the sheet closes as saved and is never labelled unsaved.
  await expect(page.getByTestId('cashbook-amount')).toHaveCount(0);
  const after = await page.evaluate(() => ({
    entries: localStorage.getItem('qy.cashbook.entries'),
    receipts: localStorage.getItem('qy.cashbook.receipts'),
  }));
  const rows = (JSON.parse(after.entries ?? '{"data":[]}') as { data: { id: string }[] }).data;
  // The movement the merchant just recorded is there, next to the row that was already in the book.
  expect(rows.map((row) => row.id)).toContain('old-row');
  expect(rows).toHaveLength(2);
  // The photo that was already stored is untouched by the refused one.
  const receipts = (JSON.parse(after.receipts ?? '{"data":{}}') as { data: Record<string, string> }).data;
  expect(receipts['old-row']).toBe('data:image/png;base64,AAAA');

  // The message names the two halves: the movement is saved, the photo is not, and the movement is not to be redone.
  const notice = page.getByTestId('receipt-failure-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('الحركة اتحفظت');
  await expect(notice).toContainText('مش محتاج تسجّل الحركة تاني');
  // The book-wide notice does not call the movement lost, because it did reach the device.
  await expect(page.getByTestId('save-failure-notice')).toHaveCount(0);
  await page.screenshot({ path: 'shots/receipt-photo-failed-390.png' });
});
