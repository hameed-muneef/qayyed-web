import { test as base, expect, type Page } from '@playwright/test';

/**
 * Every spec but the first-run one runs on a device that already has a book.
 *
 * The first-run question shows only when neither book has ever been opened, so a test that starts from an
 * empty browser would be stopped at that question. This fixture marks the device as an established install by
 * writing the business book's empty party list before the app boots, which is what a device that has opened
 * the business book once holds. `first-run.spec.ts` deliberately skips it.
 */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      const key = 'qy.business.debts.parties';
      if (localStorage.getItem(key) === null) {
        localStorage.setItem(key, JSON.stringify({ v: 1, data: [] }));
      }
    });
    await use(page);
  },
});

export { expect };
export type { Page };
