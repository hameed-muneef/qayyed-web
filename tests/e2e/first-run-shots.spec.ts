import { expect, test } from '@playwright/test';

/**
 * The first run as the owner sees it, at the two phone widths he asked for.
 *
 * This spec asserts nothing about the design; it exists to put the frames in `shots/` so the Shots workflow's artifact
 * carries them. Every screen is captured from a clean context, so what it shows is what a new install gets.
 */

const WIDTHS = [360, 390] as const;

for (const width of WIDTHS) {
  test(`the first run, screen by screen, at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });

    // The very first frame: a clean install opening the app at the root, which redirects to the first run.
    await page.goto('/');
    await expect(page.getByTestId('onboarding-screen')).toBeVisible();
    await page.screenshot({ path: `shots/first-run-${String(width)}-1-choice.png`, fullPage: true });

    // The identity, empty first: this is where the disabled button and the three missing-field lines are visible.
    await page.getByTestId('onboarding-mode-business').click();
    await expect(page.getByTestId('onboarding-identity')).toBeVisible();
    await page.screenshot({ path: `shots/first-run-${String(width)}-2-identity-empty.png`, fullPage: true });

    await page.getByTestId('onboarding-name').fill('متجر النور');
    await page.getByTestId('onboarding-country').selectOption('YE');
    await page.getByTestId('onboarding-currency').selectOption('YER');
    await page.screenshot({ path: `shots/first-run-${String(width)}-3-identity-filled.png`, fullPage: true });

    // The book opens on the home screen, with the one line that says it opened and then fades.
    await page.getByTestId('onboarding-submit').click();
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByTestId('home-opened-line')).toBeVisible();
    await page.screenshot({ path: `shots/first-run-${String(width)}-4-home.png`, fullPage: true });

    // The restore flow, reached from the quiet line under the two choices.
    await page.evaluate(() => localStorage.clear());
    await page.goto('/#/onboarding');
    await page.getByTestId('onboarding-backup').click();
    await expect(page.getByTestId('onboarding-restore')).toBeVisible();
    await page.screenshot({ path: `shots/first-run-${String(width)}-5-restore.png`, fullPage: true });
  });
}
