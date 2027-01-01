import { expect, test, type Page } from '@playwright/test';
import { pinBookClock } from './clock';

/** The shop's own settings: profile, currencies, rates, font size, the lock and the reminder. */

async function seedShop(page: Page): Promise<void> {
  await page.goto('/#/settings');
  await page.getByTestId('settings-business-name').fill('بقالة النور');
  await page.getByTestId('settings-business-country').selectOption('EG');
  await page.getByTestId('settings-business-save').click();
  await expect(page.getByTestId('settings-business-message')).toContainText('حُفظت');
}

// The seeded rows are dated December 2026, so the clock is pinned inside them.
test.beforeEach(async ({ page }) => {
  await pinBookClock(page);
});

test('the shop profile is saved and survives a reload', async ({ page }) => {
  await seedShop(page);
  await page.reload();
  await expect(page.getByTestId('settings-business-name')).toHaveValue('بقالة النور');
  await expect(page.getByTestId('settings-business-country')).toHaveValue('EG');
});

test('the profile refuses an empty name instead of saving one', async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByTestId('settings-business-name').fill('   ');
  await page.getByTestId('settings-business-save').click();
  await expect(page.getByTestId('settings-business-message')).toContainText('اكتب اسم المتجر');
});

// A text-size choice was dropped by the owner on 24 Dec 2026: the app pins one standard type scale, so there is no
// setting to offer and no journey to keep. The pin is asserted where it bites, in design.spec and nav-scale.spec.

test('the book currency cannot be switched off, and a second currency can be added', async ({ page }) => {
  await seedShop(page);
  await expect(page.getByTestId('settings-currency-off-EGP')).toHaveCount(0);
  await page.getByTestId('settings-currency-pick').selectOption('USD');
  await page.getByTestId('settings-currency-add').click();
  await expect(page.getByTestId('settings-rate-USD')).toBeVisible();
});

test('a rate is saved and refused when it is dated in the future', async ({ page }) => {
  await seedShop(page);
  await page.getByTestId('settings-currency-pick').selectOption('USD');
  await page.getByTestId('settings-currency-add').click();

  await page.getByTestId('settings-rate-USD-value').fill('48.5');
  await page.getByTestId('settings-rate-USD-date').fill('2030-01-01');
  await page.getByTestId('settings-rate-USD-save').click();
  await expect(page.getByTestId('settings-rate-USD-message')).toContainText('لا يكون في المستقبل');

  await page.getByTestId('settings-rate-USD-date').fill('2026-12-20');
  await page.getByTestId('settings-rate-USD-save').click();
  await expect(page.getByTestId('settings-rate-USD-message')).toContainText('حُفظ السعر');

  await page.reload();
  await expect(page.getByTestId('settings-rate-USD-value')).toHaveValue('48.5');
  await expect(page.getByTestId('settings-rate-USD')).toContainText('2026-12-20');
});

test('the PIN locks the settings screen, refuses a wrong PIN and opens with the right one', async ({
  page,
}) => {
  await page.goto('/#/settings');
  await page.getByTestId('settings-pin-start').click();
  await page.getByTestId('settings-pin-new').fill('4827');
  await page.getByTestId('settings-pin-repeat').fill('4827');
  await page.getByTestId('settings-pin-save').click();
  await expect(page.getByTestId('settings-lock-state')).toContainText('القفل مفعّل');

  await page.reload();
  await expect(page.getByTestId('lock-gate')).toBeVisible();
  await expect(page.getByTestId('settings-business')).toHaveCount(0);

  await page.getByTestId('lock-pin').fill('9999');
  await page.getByTestId('lock-open').click();
  await expect(page.getByTestId('lock-message')).toContainText('الرمز غير صحيح');

  await page.getByTestId('lock-pin').fill('4827');
  await page.getByTestId('lock-open').click();
  await expect(page.getByTestId('settings-business')).toBeVisible();
});

test('the lock covers the whole app, not only the settings screen', async ({ page }) => {
  // A book on the device: without one the app is still in the first run, and there is no bottom bar to cover.
  await page.addInitScript(() => {
    localStorage.setItem(
      'qy.settings.business',
      JSON.stringify({
        v: 1,
        data: {
          name: 'بقالة النور',
          country: 'EG',
          createdAt: 1,
          defaultCurrency: 'EGP',
          fxBase: '',
          registry: '',
        },
      }),
    );
  });
  await page.goto('/#/settings');
  await page.getByTestId('settings-pin-start').click();
  await page.getByTestId('settings-pin-new').fill('4827');
  await page.getByTestId('settings-pin-repeat').fill('4827');
  await page.getByTestId('settings-pin-save').click();
  await expect(page.getByTestId('settings-lock-state')).toContainText('القفل مفعّل');

  await page.goto('/#/');
  await page.reload();
  await expect(page.getByTestId('lock-gate')).toBeVisible();
  await page.getByTestId('lock-pin').fill('4827');
  await page.getByTestId('lock-open').click();
  await expect(page.getByRole('link', { name: 'الرئيسية' })).toBeVisible();
});

test('a guessable PIN is refused with the reason', async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByTestId('settings-pin-start').click();
  await page.getByTestId('settings-pin-new').fill('1234');
  await page.getByTestId('settings-pin-repeat').fill('1234');
  await page.getByTestId('settings-pin-save').click();
  await expect(page.getByTestId('settings-pin-message')).toContainText('سهل التخمين');
  await expect(page.getByTestId('settings-lock-state')).toContainText('لا يوجد رمز');
});

test('the reminder time is validated and saved', async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByTestId('settings-reminder-time').fill('07:30');
  await page.getByTestId('settings-reminder-enabled').check();
  await page.getByTestId('settings-reminder-save').click();
  // What this journey protects is the saved reminder, and a reload is the proof of it: the screen no longer prints
  // a saved line of its own, so the stored value is what is asserted.
  await page.reload();
  await expect(page.getByTestId('settings-reminder-time')).toHaveValue('07:30');
  await expect(page.getByTestId('settings-reminder-enabled')).toBeChecked();
});
