import { expect, test } from '@playwright/test';

/**
 * The voice button on the web build. It is one pill labelled «بالصوت» at the top of the entry sheet, and pressing
 * it must open a listening bar rather than do nothing. The phone's own engine is a native path this browser
 * cannot exercise; what is asserted here is that the web build keeps its own engine and its own button.
 */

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

test.describe('voice entry on the web build', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('the cashbook entry sheet carries the button and pressing it listens', async ({ page }) => {
    await seedBook(page);
    await page.goto('/#/cashbook');
    await page.getByTestId('cashbook-open-expense').click();

    const voice = page.getByTestId('voice-entry-btn');
    await expect(voice).toBeVisible();
    await expect(voice).toContainText('بالصوت');

    await voice.click();
    // The bar names the engine and tells him to speak; it is not a dead button.
    await expect(page.getByTestId('voice-entry-status')).toBeVisible();
    await expect(page.getByTestId('voice-entry-status')).toContainText('تحدث الآن');
  });
});

test.describe('the microphone on the home screen', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('sits under the quick buttons and listens when pressed', async ({ page }) => {
    await seedBook(page);
    await page.goto('/#/');

    const mic = page.getByTestId('quick-btn-voice');
    await expect(mic).toBeVisible();
    await expect(mic).toHaveAttribute('aria-label', 'إدخال بالصوت');
    // It is on screen when the dashboard opens, not at the end of the page: no scrolling to reach it.
    const box = await mic.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeLessThan(200);
    // It does not fight with «+ دين»: both are on the screen and neither is hidden behind the other.
    await expect(page.getByTestId('quick-btn-debt')).toBeVisible();

    await mic.click();
    await expect(page.getByTestId('voice-entry-status')).toBeVisible();
    await expect(page.getByTestId('voice-entry-status')).toContainText('تحدث الآن');
  });
});
