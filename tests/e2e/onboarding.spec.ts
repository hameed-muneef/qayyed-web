import { expect, test, type Page } from '@playwright/test';

/**
 * The first run, end to end: welcome, the kind of book, the identity, then the book exists.
 *
 * Assertions read the stores, so a step that looks finished but wrote nothing fails here. The screenshots of
 * each stage are taken at 360x800 with a doubled root font size, which is the layout the owner asked to see.
 */

async function stored(page: Page, key: string): Promise<unknown> {
  return page.evaluate((name) => {
    const raw = localStorage.getItem(name);
    return raw === null ? null : JSON.parse(raw);
  }, key);
}

async function openIdentityStep(page: Page): Promise<void> {
  await page.goto('/#/onboarding');
  await page.getByTestId('onboarding-start').click();
  await page.getByTestId('onboarding-mode-business').click();
  await expect(page.getByTestId('onboarding-identity')).toBeVisible();
}

test('the first run opens a book with a name, a country and a currency', async ({ page }) => {
  await page.goto('/#/onboarding');
  await expect(page.getByTestId('onboarding-step')).toHaveText('الخطوة 1 من ٣');
  await page.getByTestId('onboarding-start').click();

  await expect(page.getByTestId('onboarding-step')).toHaveText('الخطوة 2 من ٣');
  await page.getByTestId('onboarding-mode-business').click();

  await expect(page.getByTestId('onboarding-step')).toHaveText('الخطوة 3 من ٣');
  const submit = page.getByTestId('onboarding-submit');
  await expect(submit).toBeDisabled();

  await page.getByTestId('onboarding-name').fill('متجر النور');
  await expect(submit).toBeDisabled();
  await page.getByTestId('onboarding-country').selectOption('EG');
  await expect(submit).toBeDisabled();
  await page.getByTestId('onboarding-currency').selectOption('EGP');
  await expect(submit).toBeEnabled();

  await submit.click();
  await expect(page.getByTestId('onboarding-done')).toBeVisible();
  await expect(page.getByTestId('onboarding-done-name')).toHaveText('متجر النور');
  await expect(page.getByTestId('onboarding-done-currency')).toHaveText('جنيه مصري');

  // The saved identity is the completion marker: nothing else is written.
  const business = (await stored(page, 'qy.settings.business')) as { data: Record<string, unknown> };
  expect(business.data['name']).toBe('متجر النور');
  expect(business.data['country']).toBe('EG');
  expect(business.data['defaultCurrency']).toBe('EGP');
  expect(business.data['fxBase']).toBe('');
  expect(typeof business.data['createdAt']).toBe('number');
  expect(business.data['createdAt']).toBeGreaterThan(0);

  // The kind of book is written with the identity, and the first run keeps no storage of its own.
  const prefs = (await stored(page, 'qy.settings.prefs')) as { data: { mode: string } };
  expect(prefs.data.mode).toBe('business');
  expect(await stored(page, 'qy.onboarding.state')).toBeNull();
});

test('each missing field says what it needs, and a failed save keeps every typed value', async ({ page }) => {
  await openIdentityStep(page);

  // The reasons sit at the fields themselves, before anything is typed.
  await expect(page.getByText('اكتب الاسم.')).toBeVisible();
  await expect(page.getByText('اختر البلد.')).toBeVisible();
  await expect(page.getByText('اختر عملة الدفتر.')).toBeVisible();

  await page.getByTestId('onboarding-name').fill('دفتر');
  await page.getByTestId('onboarding-country').selectOption('YE');
  await page.getByTestId('onboarding-currency').selectOption('YER');
  await expect(page.getByTestId('onboarding-submit')).toBeEnabled();

  // A name the rule refuses: the screen stays, the values stay, and nothing is written.
  await page.getByTestId('onboarding-name').fill('   ');
  await expect(page.getByTestId('onboarding-submit')).toBeDisabled();
  await expect(page.getByTestId('onboarding-name')).toHaveValue('   ');
  expect(await stored(page, 'qy.settings.business')).toBeNull();

  await page.getByTestId('onboarding-name').fill('دفتر');
  await page.getByTestId('onboarding-submit').click();
  await expect(page.getByTestId('onboarding-done')).toBeVisible();
});

test('a saved book opens on the already-open card instead of the first run', async ({ page }) => {
  await page.goto('/#/onboarding');
  await page.evaluate(() => {
    localStorage.setItem(
      'qy.settings.business',
      JSON.stringify({
        v: 1,
        data: {
          name: 'متجر النور',
          country: 'EG',
          createdAt: 1_700_000_000_000,
          defaultCurrency: 'EGP',
          fxBase: '',
        },
      }),
    );
  });
  await page.reload();

  await expect(page.getByTestId('onboarding-already-open')).toBeVisible();
  await expect(page.getByTestId('onboarding-start')).toHaveCount(0);
});

test('the welcome screen opens the existing backup screen and does not promise a restore', async ({
  page,
}) => {
  await page.goto('/#/onboarding');
  await expect(page.getByTestId('onboarding-backup')).toHaveAttribute('href', '#/settings/backup');
  await expect(page.getByText('استعادة نسخة قديمة ليست جزءًا من هذه الشاشة بعد')).toBeVisible();

  await page.getByTestId('onboarding-backup').click();
  await expect(page).toHaveURL(/#\/settings\/backup/);
});

test('every stage reads at font scale 2.0 on a 360px screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/onboarding');
  await page.addStyleTag({ content: 'html { font-size: 32px; }' });

  const noSidewaysScroll = async (): Promise<void> => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  };

  await noSidewaysScroll();
  await page.screenshot({ path: '/downloads/onboarding-1-welcome-360-2x.png' });

  await page.getByTestId('onboarding-start').click();
  await noSidewaysScroll();
  await page.screenshot({ path: '/downloads/onboarding-2-mode-360-2x.png' });

  await page.getByTestId('onboarding-mode-business').click();
  await page.getByTestId('onboarding-name').fill('متجر النور');
  await page.getByTestId('onboarding-country').selectOption('EG');
  await page.getByTestId('onboarding-currency').selectOption('EGP');
  await noSidewaysScroll();
  await page.screenshot({ path: '/downloads/onboarding-3-identity-360-2x.png' });

  await page.getByTestId('onboarding-submit').click();
  await expect(page.getByTestId('onboarding-done')).toBeVisible();
  await noSidewaysScroll();
  await page.screenshot({ path: '/downloads/onboarding-4-done-360-2x.png' });
});
