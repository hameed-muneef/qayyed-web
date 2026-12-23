import { expect, test } from '@playwright/test';

/**
 * First run: the question, and the book it creates. This spec deliberately does not use the shared fixture,
 * because it is the one case where the device has no book at all.
 */

test('a fresh install asks which book to create, and the answer opens that book', async ({ page }) => {
  await page.goto('/#/');
  // Three screens before any book exists: the welcome, the choice, then the name and the country.
  await expect(page.getByTestId('first-run-welcome')).toBeVisible();
  await expect(page.getByTestId('first-run-welcome')).toContainText('بياناتك على هذا الهاتف فقط');
  await page.getByTestId('welcome-start').click();

  await expect(page.getByTestId('first-run-mode')).toContainText('كيف ستستخدم قيّد؟');
  await page.getByTestId('first-run-personal').click();

  await expect(page.getByTestId('first-run-name')).toBeVisible();
  // The name is required: an empty book is not created.
  await page.getByTestId('first-run-next').click();
  await expect(page.getByTestId('first-run-name-refused')).toBeVisible();
  await page.getByTestId('first-run-name-input').fill('دفتر البيت');
  await page.getByTestId('first-run-country').selectOption('EG');
  await page.getByTestId('first-run-next').click();

  await expect(page.getByTestId('first-run')).toHaveCount(0);
  await expect(page.getByTestId('home-screen')).toBeVisible();

  // The personal book was created and is the one open.
  const mode = await page.evaluate(() => {
    const raw = localStorage.getItem('qy.settings.prefs');
    return raw === null ? null : (JSON.parse(raw) as { data: { mode: string } }).data.mode;
  });
  expect(mode).toBe('personal');
  const book = await page.evaluate(() => {
    const raw = localStorage.getItem('qy.personal.settings.business');
    return raw === null
      ? null
      : (JSON.parse(raw) as { data: { name: string; country: string; defaultCurrency: string } }).data;
  });
  expect(book?.name).toBe('دفتر البيت');
  expect(book?.country).toBe('EG');
  expect(book?.defaultCurrency).toBe('EGP');

  // And it is not asked again.
  await page.reload();
  await expect(page.getByTestId('first-run')).toHaveCount(0);
  await expect(page.getByTestId('home-screen')).toBeVisible();
});
