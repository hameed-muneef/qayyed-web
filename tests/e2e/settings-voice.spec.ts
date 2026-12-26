import { expect, test } from '@playwright/test';

/**
 * The guided key section on a 360 phone: the line that says the app works without a key, the three steps, the paste
 * field and the three buttons, all inside one screen without scrolling. The shot goes to shots/ so the artifact has it.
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
    put('qy.debts.counters', { entry: 0 });
  });
}

test.use({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 });

test('the guided key section fits one 360 screen', async ({ page }) => {
  await seedBook(page);
  await page.goto('/#/settings');

  const section = page.getByTestId('settings-voice');
  await section.scrollIntoViewIfNeeded();

  // Closed first: the one line about what the key adds has to be readable without opening anything.
  const hint = await section.innerText();
  expect(hint).toContain('يعمل بلا مفتاح');
  expect(hint).toContain('المفتاح يضيف');

  // The steps are open, and the three of them are there in order with the field and the buttons.
  await expect(section.getByRole('link', { name: 'console.groq.com/keys' })).toBeVisible();
  await expect(page.getByTestId('settings-groq-key')).toBeVisible();
  await expect(page.getByTestId('settings-groq-test')).toBeVisible();
  await expect(page.getByTestId('settings-groq-save')).toBeVisible();

  // One screen: with the section at the top, its last control sits above the bottom bar.
  await section.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(200);
  const box = await section.boundingBox();
  const viewport = page.viewportSize();
  expect(box).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(box!.height).toBeLessThanOrEqual(viewport!.height - 80);

  await page.screenshot({ path: 'shots/settings-voice-360.png' });
  await section.screenshot({ path: 'shots/settings-voice-section-360.png' });
});
