import { expect, test } from '@playwright/test';

/**
 * The cashbook journey, asserted on the figures rather than on the presence of a form: a row that is typed must
 * move the balance and today's figure, and a row that is cancelled must move them back. The numbers below are read
 * off the screen, so a screen that shows a stale or invented figure fails here.
 */
test('typing an income moves the balance and today, and cancelling it moves them back', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await page.goto('/#/cashbook');
  await expect(page.getByRole('heading', { name: 'الصندوق' }).first()).toBeVisible();

  // A fresh book: the screen says so instead of showing a zero it did not compute.
  await expect(page.getByTestId('cashbook-empty')).toBeVisible();

  await page.getByTestId('cashbook-amount').fill('250');
  await page.getByTestId('cashbook-category').fill('مبيعات');
  await page.getByTestId('cashbook-party').fill('سالم');
  await page.getByTestId('cashbook-save').click();

  await expect(page.getByTestId('cashbook-balance-SAR')).toHaveText('250');
  await expect(page.getByTestId('cashbook-today-SAR')).toHaveText('250');
  await expect(page.getByText('مبيعات')).toBeVisible();
  await expect(page.getByText('سالم')).toBeVisible();

  // A second row, an expense: the balance is the subtraction, not the last figure typed.
  await page.getByTestId('cashbook-kind-expense').click();
  await page.getByTestId('cashbook-amount').fill('100');
  await page.getByTestId('cashbook-category').fill('طعام');
  await page.getByTestId('cashbook-save').click();

  await expect(page.getByTestId('cashbook-balance-SAR')).toHaveText('150');
  await expect(page.getByTestId('cashbook-today-SAR')).toHaveText('150');

  // Cancelling the expense: the row stays on the screen, marked, and stops counting.
  // The expense row, named by its own category: two rows on one day must not be told apart by position.
  await page
    .getByTestId(/^cashbook-row-/)
    .filter({ hasText: 'طعام' })
    .getByRole('button', { name: 'إلغاء الحركة' })
    .click();
  await expect(page.getByTestId('cashbook-balance-SAR')).toHaveText('250');
  await expect(page.getByTestId('cashbook-today-SAR')).toHaveText('250');
  await expect(page.getByText('ملغاة')).toBeVisible();

  // And it survives a reload, because it is in the book and not in the render.
  await page.reload();
  await expect(page.getByTestId('cashbook-balance-SAR')).toHaveText('250');

  expect(errors).toEqual([]);
});

test('a refused amount says which field and writes nothing', async ({ page }) => {
  await page.goto('/#/cashbook');
  await page.getByTestId('cashbook-amount').fill('0');
  await page.getByTestId('cashbook-category').fill('مبيعات');
  await page.getByTestId('cashbook-save').click();

  await expect(page.getByTestId('cashbook-error')).toHaveText('اكتب مبلغًا صحيحًا أكبر من صفر.');
  await expect(page.getByTestId('cashbook-empty')).toBeVisible();
});
