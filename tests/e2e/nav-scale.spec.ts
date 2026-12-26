import { expect, test, type Page } from '@playwright/test';

// Four tabs: settings left the bottom bar in the redesign and is reached from the header gear, so the bar this rule
// protects is the four-tab one.
const NAV_LABELS = ['الرئيسية', 'الديون', 'الصندوق', 'الميزانية'];

/**
 * The bottom bar belongs to a book: the first run draws no tabs at all, so a bar to measure needs a named book on
 * the device before the app opens.
 */
async function setUpShop(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      'qy.settings.business',
      JSON.stringify({
        v: 1,
        data: {
          name: 'بقالة النور',
          country: 'EG',
          createdAt: 1,
          defaultCurrency: 'EGP',
          fxBase: '',
          registry: '',
        },
      }),
    );
  });
}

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

  // Four tabs are drawn. The nav still carries a zero-width «المزيد» anchor from the old five-tab bar, which draws
  // nothing and cannot be reached by touch, so the bar is measured on the tabs that have a box.
  const drawn = items.filter((item) => item.width > 0);
  expect(drawn).toHaveLength(4);
  expect(items.length - drawn.length).toBeLessThanOrEqual(1);
  expect(bar.width).toBeLessThanOrEqual(width + 0.5);
  expect(bar.x).toBeGreaterThanOrEqual(-0.5);

  for (const item of drawn) {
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
    await setUpShop(page);
    await page.goto('/');
    for (const label of NAV_LABELS) {
      await expect(page.getByRole('navigation').getByRole('link', { name: label })).toBeVisible();
    }
    await assertBarFits(page, 360);
    // At the normal size the words are shown.
    await expect(page.locator('.qy-nav')).toHaveAttribute('data-compact', 'false');
  });

  test('is unchanged when the root font size is doubled, because the app pins it', async ({ page }) => {
    await setUpShop(page);
    await page.goto('/');
    const before = await page.locator('.qy-nav').boundingBox();
    await page.addStyleTag({ content: 'html { font-size: 32px; }' });
    // The app pins its type scale, so the doubled root never lands: the bar keeps its standard height and its
    // words, and the four tabs stay where they were.
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('16px');
    await assertBarFits(page, 360);
    await expect(page.locator('.qy-nav')).toHaveAttribute('data-compact', 'false');
    const after = await page.locator('.qy-nav').boundingBox();
    expect(after?.height).toBeCloseTo(before?.height ?? 0, 1);
    expect(after?.width).toBeCloseTo(before?.width ?? 0, 1);

    const nav = page.getByRole('navigation');
    for (const label of NAV_LABELS) {
      await expect(nav.getByRole('link', { name: label })).toBeVisible();
    }

    // The last tab is the one that used to fall off the screen: it still navigates. The bar ends at «الميزانية» now
    // that settings has its own control in the header.
    await nav.getByRole('link', { name: 'الميزانية' }).click();
    await expect(page).toHaveURL(/#\/budgets$/);
  });
});
