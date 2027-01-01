import type { Page } from '@playwright/test';

/**
 * The journeys seed a book dated December 2026, and the screens say «هذا الشهر» from the device clock.
 *
 * Pinning the clock to a day inside that book keeps the journey about the app rather than about the day it is run: on
 * 1 January 2027 the December rows fall out of «this month», and the app answers, honestly and uselessly for the test,
 * that there was no movement. Only Date is fixed — timers still run, so animations and the undo window behave.
 */
/** The day the clock is pinned to, for a test that has to name it in a file name the app builds from its own date. */
export const BOOK_DAY = '2026-12-26';

export async function pinBookClock(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date(`${BOOK_DAY}T09:00:00`));
}
