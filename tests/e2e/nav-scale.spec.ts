import { expect, test, type Page } from '@playwright/test';

/** A book that has been through the first run, so the shell opens on its home and not on the first-run flow. */
const BOOK = {
  name: 'بقالة النور',
  country: 'EG',
  createdAt: 1,
  defaultCurrency: 'EGP',
  fxBase: 'EGP',
};

async function openSetUpBook(page: Page): Promise<void> {
  await page.goto('/#/onboarding');
  await page.evaluate((book) => {
    localStorage.setItem('qy.settings.business', JSON.stringify({ v: 1, data: book }));
  }, BOOK);
  await page.goto('/');
}

const NAV_LABELS = ['الرئيسية', 'الصندوق', 'الميزانيات', 'الديون', 'الإعدادات'];

interface Box {
  readonly name: string;
  readonly x: number;
  readonly width: number;
  readonly top: number;
  readonly bottom: number;
}

async function navBoxes(page: Page): Promise<{ bar: Box; items: Box[] }> {
  return page.evaluate(() => {
    const nav = document.querySelector('.qy-nav');
    if (nav === null) throw new Error('the bottom bar is missing');
    const rect = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, width: r.width, top: r.top, bottom: r.bottom };
    };
    const navRect = rect(nav);
    const items = [...nav.querySelectorAll('a')].map((a) => ({
      name: (a.textContent ?? '').trim(),
      ...rect(a),
    }));
    return { bar: { name: 'nav', ...navRect }, items };
  });
}

function overlaps(a: Box, b: Box): boolean {
  const horizontal = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const vertical = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return horizontal > 0.5 && vertical > 0.5;
}

/** Asserts the bar fits the screen and no two tabs sit on top of each other. */
async function assertBarFits(page: Page, width: number): Promise<void> {
  const { bar, items } = await navBoxes(page);

  expect(items).toHaveLength(5);
  expect(bar.width).toBeLessThanOrEqual(width + 0.5);
  expect(bar.x).toBeGreaterThanOrEqual(-0.5);

  for (const item of items) {
    expect(item.x, item.name + ' starts inside the screen').toBeGreaterThanOrEqual(-0.5);
    expect(item.x + item.width, item.name + ' ends inside the screen').toBeLessThanOrEqual(width + 0.5);
    expect(item.width, item.name + ' has width').toBeGreaterThan(0);
  }

  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const a = items[i];
      const b = items[j];
      if (a === undefined || b === undefined) continue;
      expect(overlaps(a, b), a.name + ' overlaps ' + b.name).toBe(false);
    }
  }
}

test.describe('the bottom bar at 360px', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('holds at the normal root font size', async ({ page }) => {
    await openSetUpBook(page);
    for (const label of NAV_LABELS) {
      await expect(page.getByRole('navigation').getByRole('link', { name: label })).toBeVisible();
    }
    await assertBarFits(page, 360);
    // At the normal size the words are shown.
    await expect(page.locator('.qy-nav')).toHaveAttribute('data-compact', 'false');
  });

  test('holds when the root font size is doubled, and every tab is still reachable', async ({ page }) => {
    await openSetUpBook(page);
    await page.addStyleTag({ content: 'html { font-size: 32px; }' });
    // The bar must not widen with the text, and the five tabs must not land on each other.
    await assertBarFits(page, 360);
    // Five Arabic labels cannot fit at this scale, so the bar falls back to its icons; the names stay.
    await expect(page.locator('.qy-nav')).toHaveAttribute('data-compact', 'true');

    const nav = page.getByRole('navigation');
    for (const label of NAV_LABELS) {
      await expect(nav.getByRole('link', { name: label })).toBeVisible();
    }

    // The last tab is the one that used to fall off the screen: it still navigates.
    await nav.getByRole('link', { name: 'الإعدادات' }).click();
    await expect(page.getByTestId('theme-card')).toBeVisible();
  });
});
