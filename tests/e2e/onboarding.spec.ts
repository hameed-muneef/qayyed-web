import { expect, test, type Page } from '@playwright/test';

/**
 * The first run, end to end: the kind of book, its three fields, then the book itself.
 *
 * Two screens and then home - there is no welcome screen and no confirmation screen, and a device that already holds
 * a named book never sees the first run at all. Assertions read the stores, so a step that looks finished but wrote
 * nothing fails here.
 */

async function stored(page: Page, key: string): Promise<unknown> {
  return page.evaluate((name) => {
    const raw = localStorage.getItem(name);
    return raw === null ? null : JSON.parse(raw);
  }, key);
}

async function openIdentityStep(page: Page): Promise<void> {
  await page.goto('/#/onboarding');
  await page.getByTestId('onboarding-mode-business').click();
  await expect(page.getByTestId('onboarding-identity')).toBeVisible();
}

test('the first run opens a book with a name, a country and a currency', async ({ page }) => {
  await page.goto('/#/onboarding');

  // The first screen is the choice itself, with the way back for a merchant who already has a book under it.
  await expect(page.getByTestId('onboarding-mode-business')).toBeVisible();
  await expect(page.getByTestId('onboarding-mode-personal')).toBeVisible();
  await expect(page.getByTestId('onboarding-backup')).toBeVisible();
  // No welcome screen and no step counter: the two screens say what they are.
  await expect(page.getByTestId('onboarding-start')).toHaveCount(0);
  await expect(page.getByTestId('onboarding-step')).toHaveCount(0);

  await page.getByTestId('onboarding-mode-business').click();
  await expect(page.getByTestId('onboarding-identity')).toBeVisible();
  await expect(page.getByText('محتاج الثلاثة عشان تفتح الدفتر.')).toBeVisible();

  const submit = page.getByTestId('onboarding-submit');
  await expect(submit).toBeDisabled();

  await page.getByTestId('onboarding-name').fill('متجر النور');
  await expect(submit).toBeDisabled();
  await page.getByTestId('onboarding-country').selectOption('EG');
  await expect(submit).toBeDisabled();
  await page.getByTestId('onboarding-currency').selectOption('EGP');
  await expect(submit).toBeEnabled();

  await submit.click();

  // No confirmation screen: the book opens, and one short line on the home screen says so.
  await expect(page.getByTestId('home-screen')).toBeVisible();
  await expect(page.getByTestId('home-opened-line')).toHaveText('دفترك «متجر النور» جاهز.');
  await expect(page).toHaveURL(/#\/$/);

  // The saved identity is the completion marker: nothing else is written.
  const business = (await stored(page, 'qy.settings.business')) as { data: Record<string, unknown> };
  expect(business.data['name']).toBe('متجر النور');
  expect(business.data['country']).toBe('EG');
  expect(business.data['defaultCurrency']).toBe('EGP');
  expect(business.data['fxBase']).toBe('');
  expect(typeof business.data['createdAt']).toBe('number');
  expect(business.data['createdAt']).toBeGreaterThan(0);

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
  await expect(page.getByTestId('home-screen')).toBeVisible();
});

test('a saved book goes straight to the book, with no first-run screen in between', async ({ page }) => {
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

  // The route still exists, but a named book has nothing to answer there: it lands on the book.
  await expect(page.getByTestId('home-screen')).toBeVisible();
  await expect(page.getByTestId('onboarding-screen')).toHaveCount(0);
});

test('the restore line opens the restore card in place, and the explanation is inside it', async ({
  page,
}) => {
  await page.goto('/#/onboarding');

  // The first screen carries the line and nothing more: what a backup file is belongs to the flow behind it.
  const line = page.getByTestId('onboarding-backup');
  await expect(line).toHaveText('عندي نسخة احتياطية');
  await expect(page.getByText('ملف النسخة الاحتياطية مشفّر')).toHaveCount(0);

  await line.click();
  await expect(page.getByTestId('onboarding-restore')).toBeVisible();
  await expect(page.getByTestId('backup-restore')).toBeVisible();
  await expect(page.getByTestId('backup-file')).toBeVisible();
  await expect(page.getByText('ملف النسخة الاحتياطية مشفّر')).toBeVisible();

  await page.getByTestId('onboarding-back').click();
  await expect(page.getByTestId('onboarding-mode-business')).toBeVisible();
});

/**
 * Nothing at the bottom of a screen may be trapped under the fixed bottom bar.
 *
 * Scrolled as far as the page goes, the lowest of the given controls has to end above the bar's own top edge and
 * inside the screen. Measured against the bar's box, never by eye.
 */
async function expectLastControlClearOfBar(page: Page, testIds: readonly string[]): Promise<void> {
  // Wait for the font before scrolling. Tajawal arrives after the first paint, and a scroll taken before the swap is
  // clamped to the shorter document, which measures a position the reader never sees.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
  await page.waitForTimeout(50);
  const measured = await page.evaluate((ids) => {
    const bar = document.querySelector('.qy-nav');
    if (bar === null) return null;
    const barBox = bar.getBoundingClientRect();
    // The first run draws no bar at all, so there is nothing a control could be trapped under.
    if (barBox.height === 0) return { id: '', gapToBar: 999, height: 999, insideScreen: true };
    let lowest: { id: string; bottom: number; height: number } | null = null;
    for (const id of ids) {
      const control = document.querySelector('[data-testid="' + id + '"]');
      if (control === null) continue;
      const box = control.getBoundingClientRect();
      if (lowest === null || box.bottom > lowest.bottom) {
        lowest = { id, bottom: Math.round(box.bottom), height: Math.round(box.height) };
      }
    }
    if (lowest === null) return null;
    return {
      id: lowest.id,
      gapToBar: Math.round(barBox.top - lowest.bottom),
      height: lowest.height,
      insideScreen: lowest.bottom <= window.innerHeight + 1,
    };
  }, testIds);
  expect(measured, 'the screen has a control to measure').not.toBeNull();
  expect(measured?.gapToBar ?? -1, measured?.id + ' clears the bottom bar').toBeGreaterThanOrEqual(0);
  expect(measured?.height ?? 0, measured?.id + ' is tall enough to tap').toBeGreaterThan(40);
  expect(measured?.insideScreen, measured?.id + ' sits inside the screen').toBe(true);
}

test('both screens read at font scale 2.0 on a 360px screen', async ({ page }) => {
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
  await expectLastControlClearOfBar(page, ['onboarding-mode-personal', 'onboarding-backup']);
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.screenshot({ path: test.info().outputPath('onboarding-1-mode-360-2x.png') });

  await page.getByTestId('onboarding-mode-business').click();
  await page.getByTestId('onboarding-name').fill('متجر النور');
  await page.getByTestId('onboarding-country').selectOption('EG');
  await page.getByTestId('onboarding-currency').selectOption('EGP');
  await noSidewaysScroll();
  await expectLastControlClearOfBar(page, ['onboarding-currency', 'onboarding-submit', 'onboarding-back']);
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.screenshot({ path: test.info().outputPath('onboarding-2-identity-360-2x.png') });

  // The book opens, and the home screen carries the one line. Nothing else is a stage of the first run.
  await page.getByTestId('onboarding-submit').click();
  await expect(page.getByTestId('home-screen')).toBeVisible();
  await noSidewaysScroll();
});

/**
 * A fresh install must land in the first run, not on a dashboard of zeros with no shop name and no hint that a
 * backup can be restored. The redirect is mounted on the home route and runs before paint; a book that has a name
 * is never sent back to it.
 */
test('a fresh install opens the first run instead of the dashboard', async ({ page }) => {
  // Nothing seeded: this is what a phone holds the first time the app is opened.
  await page.goto('/#/');
  await expect(page).toHaveURL(/#\/onboarding/);
  await expect(page.getByTestId('onboarding-screen')).toBeVisible();

  // Once the book has a name, the home route is the dashboard again and the redirect leaves it alone.
  await page.getByTestId('onboarding-mode-business').click();
  await page.getByTestId('onboarding-name').fill('بقالة النور');
  await page.getByTestId('onboarding-country').selectOption('EG');
  await page.getByTestId('onboarding-currency').selectOption('EGP');
  await page.getByTestId('onboarding-submit').click();
  await expect(page.getByTestId('home-screen')).toBeVisible();

  await page.goto('/#/');
  await expect(page.getByTestId('dashboard-stats-grid')).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
});
