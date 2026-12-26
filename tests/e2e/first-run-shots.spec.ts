import { expect, test } from '@playwright/test';

/**
 * The first run as the owner sees it, screen by screen, at the two phone widths he asked for.
 *
 * This spec asserts nothing about the design; it exists to put the frames in `shots/` so the Shots workflow's artifact
 * carries them. Every screen is captured from a clean context, so the welcome is the welcome a new install gets.
 */

const WIDTHS = [360, 390] as const;

for (const width of WIDTHS) {
  test(`the first run, screen by screen, at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });

    // The very first frame: a clean install opening the app at the root, which redirects to the first run.
    await page.goto('/');
    await expect(page.getByTestId('onboarding-screen')).toBeVisible();
    await page.screenshot({ path: `shots/first-run-${String(width)}-1-welcome.png`, fullPage: true });

    // The kind of book.
    await page.getByTestId('onboarding-start').click();
    await expect(page.getByTestId('onboarding-mode-business')).toBeVisible();
    await page.screenshot({ path: `shots/first-run-${String(width)}-2-mode.png`, fullPage: true });

    // The identity, empty first: this is where the disabled button and the missing-field lines are visible.
    await page.getByTestId('onboarding-mode-business').click();
    await expect(page.getByTestId('onboarding-identity')).toBeVisible();
    await page.screenshot({ path: `shots/first-run-${String(width)}-3-identity-empty.png`, fullPage: true });

    await page.getByTestId('onboarding-name').fill('متجر النور');
    await page.getByTestId('onboarding-country').selectOption('YE');
    await page.getByTestId('onboarding-currency').selectOption('YER');
    await page.screenshot({ path: `shots/first-run-${String(width)}-4-identity-filled.png`, fullPage: true });

    // The confirmation screen.
    await page.getByTestId('onboarding-submit').click();
    await expect(page.getByTestId('onboarding-done')).toBeVisible();
    await page.screenshot({ path: `shots/first-run-${String(width)}-5-done.png`, fullPage: true });

    // The first usable home, which is where the merchant actually lands.
    await page.getByTestId('onboarding-done-home').click();
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await page.screenshot({ path: `shots/first-run-${String(width)}-6-home.png`, fullPage: true });

    // The every-time case: this device now has a named book, so the first run shows the already-open screen instead.
    await page.goto('/#/onboarding');
    await expect(page.getByTestId('onboarding-already-open')).toBeVisible();
    await page.screenshot({ path: `shots/first-run-${String(width)}-7-already-open.png`, fullPage: true });
  });
}
