import { expect, test } from '@playwright/test';
import { pinBookClock } from './clock';

/**
 * The home screen after the chatbot card came out, at the two phone widths and one desktop width.
 *
 * Two jobs. It asserts the promise the merchant was given: at the end of the page the floating bot launcher
 * must not sit on top of any card, so the «الميزانية» figures and everything below them stay readable. And it
 * puts frames in `shots/` so the Shots artifact carries them for review.
 */

// The seeded rows are dated December 2026, so the clock is pinned inside them.
test.beforeEach(async ({ page }) => {
  await pinBookClock(page);
});

const WIDTHS = [360, 390, 1024] as const;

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
    put('qy.debts.parties', []);
    put('qy.debts.entries', []);
    put('qy.debts.allocations', []);
    put('qy.debts.counters', { entry: 1 });
    put('qy.cashbook.entries', [
      {
        id: 'c1',
        kind: 'INCOME',
        category: 'مبيعات',
        currency: 'YER',
        amountMinor: 900000,
        dateIso: '2026-12-25',
        note: null,
        party: null,
        cancelled: false,
        cancelledAt: null,
        method: 'cash',
      },
      {
        id: 'c2',
        kind: 'EXPENSE',
        category: 'بضاعة ومخزون',
        currency: 'YER',
        amountMinor: 450000,
        dateIso: '2026-12-24',
        note: null,
        party: null,
        cancelled: false,
        cancelledAt: null,
        method: 'cash',
      },
    ]);
  });
}

for (const width of WIDTHS) {
  test(`home without the chatbot card, at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await seedBook(page);
    await page.goto('/#/');
    await page.waitForTimeout(1200);

    await page.screenshot({ path: `shots/home-fab-${String(width)}-top.png` });
    await page.screenshot({ path: `shots/home-fab-${String(width)}-full.png`, fullPage: true });

    // The end of the page: the floating button must not be sitting on the «الميزانية» card, or any other card.
    await page.evaluate(() => {
      const el = document.scrollingElement ?? document.documentElement;
      el.scrollTop = el.scrollHeight;
      window.scrollTo(0, el.scrollHeight);
    });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `shots/home-fab-${String(width)}-bottom.png` });

    const clearance = await page.evaluate(() => {
      const fab = document.querySelector('.qy-bot-fab');
      const main = document.querySelector('.qy-main');
      if (fab === null || main === null) return { ok: false, reason: 'launcher or screen missing' };
      const fabRect = fab.getBoundingClientRect();
      let contentBottom = 0;
      let worst = '';
      for (const el of Array.from(main.querySelectorAll('*'))) {
        if (getComputedStyle(el).position === 'fixed') continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.bottom > contentBottom) {
          contentBottom = r.bottom;
          worst = el.className;
        }
      }
      return {
        ok: fabRect.top >= contentBottom,
        fabTop: Math.round(fabRect.top),
        contentBottom: Math.round(contentBottom),
        worst,
      };
    });

    expect(
      clearance,
      `the floating launcher overlaps the end of the screen at ${String(width)}`,
    ).toMatchObject({
      ok: true,
    });
  });
}
