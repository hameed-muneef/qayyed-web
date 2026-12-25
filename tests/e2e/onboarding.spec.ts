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

test('the welcome screen opens the restore card in place and does not promise a restore', async ({
  page,
}) => {
  await page.goto('/#/onboarding');

  // The note under the invitation names what it does, in the screen's own words, before anything is opened.
  await expect(page.getByText('استرجع دفترك فورًا من ملف نسخة احتياطية مشفّرة')).toBeVisible();

  // The invitation opens the restore card on this screen rather than a separate route, so the journey is the card
  // and the way back to the first run.
  await page.getByTestId('onboarding-backup').click();
  await expect(page.getByTestId('onboarding-restore')).toBeVisible();
  await expect(page.getByTestId('backup-restore')).toBeVisible();
  await expect(page.getByTestId('backup-file')).toBeVisible();

  await page.getByTestId('onboarding-back').click();
  await expect(page.getByTestId('onboarding-start')).toBeVisible();
});

/**
 * Nothing at the bottom of a step may be trapped under the fixed bottom bar.
 *
 * Scrolled as far as the page goes, the lowest of the given controls has to end above the bar's own top edge and
 * inside the screen. Measured against the bar's box, never by eye: this is the check that would have caught the
 * welcome screen's button sitting under the bar at a doubled font size.
 */
async function expectLastControlClearOfBar(page: Page, testIds: readonly string[]): Promise<void> {
  // Wait for the font before scrolling. Tajawal arrives after the first paint, and a scroll taken before the
  // swap is clamped to the shorter document: it then reads a position the reader never reaches (measured:
  // scrollY 84 against a maximum of 1140 at a doubled root font size), which looks like a covered control.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Instant, not smooth: a smooth scroll is still animating when the boxes are read, which measures a position
  // the reader never sees.
  await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
  await page.waitForTimeout(200);
  // Scroll again once the layout has settled: a late re-measure can still lengthen the document, and the
  // second scroll is what makes "as far as the page goes" true at the moment of measuring.
  await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
  await page.waitForTimeout(50);
  const measured = await page.evaluate((ids) => {
    const bar = document.querySelector('.qy-nav');
    if (bar === null) return null;
    const barBox = bar.getBoundingClientRect();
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
  expect(measured, 'the step has a control to measure').not.toBeNull();
  expect(measured?.gapToBar ?? -1, measured?.id + ' clears the bottom bar').toBeGreaterThanOrEqual(0);
  expect(measured?.height ?? 0, measured?.id + ' is tall enough to tap').toBeGreaterThan(40);
  expect(measured?.insideScreen, measured?.id + ' sits inside the screen').toBe(true);
}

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
  await expectLastControlClearOfBar(page, ['onboarding-start', 'onboarding-backup']);
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.screenshot({ path: test.info().outputPath('onboarding-1-welcome-360-2x.png') });

  await page.getByTestId('onboarding-start').click();
  await noSidewaysScroll();
  await expectLastControlClearOfBar(page, [
    'onboarding-mode-business',
    'onboarding-mode-personal',
    'onboarding-back',
  ]);
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.screenshot({ path: test.info().outputPath('onboarding-2-mode-360-2x.png') });

  await page.getByTestId('onboarding-mode-business').click();
  await page.getByTestId('onboarding-name').fill('متجر النور');
  await page.getByTestId('onboarding-country').selectOption('EG');
  await page.getByTestId('onboarding-currency').selectOption('EGP');
  await noSidewaysScroll();
  await expectLastControlClearOfBar(page, ['onboarding-currency', 'onboarding-submit', 'onboarding-back']);
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.screenshot({ path: test.info().outputPath('onboarding-3-identity-360-2x.png') });

  await page.getByTestId('onboarding-submit').click();
  await expect(page.getByTestId('onboarding-done')).toBeVisible();
  await noSidewaysScroll();
  await expectLastControlClearOfBar(page, ['onboarding-done-home', 'onboarding-done-settings']);
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.screenshot({ path: test.info().outputPath('onboarding-4-done-360-2x.png') });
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
  await expect(page.getByTestId('onboarding-screen').or(page.locator('h1'))).toBeVisible();

  // Once the book has a name, the home route is the dashboard again and the redirect leaves it alone.
  await page.goto('/#/onboarding');
  await page.getByTestId('onboarding-start').click();
  await page.getByTestId('onboarding-mode-business').click();
  await page.getByTestId('onboarding-name').fill('بقالة النور');
  await page.getByTestId('onboarding-country').selectOption('EG');
  await page.getByTestId('onboarding-currency').selectOption('EGP');
  await page.getByTestId('onboarding-submit').click();
  await expect(page.getByTestId('onboarding-done')).toBeVisible();

  await page.goto('/#/');
  await expect(page.getByTestId('dashboard-stats-grid')).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
});
