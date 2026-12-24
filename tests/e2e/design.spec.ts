import { expect, test, type Page } from '@playwright/test';

/**
 * The design contract, checked the way a thumb meets it: 360px wide, at the normal root font size and at
 * double it. A screen that scrolls sideways, overlaps itself or hides its labels fails here.
 */

const ROUTES = ['/', '/cashbook', '/budgets', '/debts', '/settings', '/settings/backup', '/onboarding'];

/** A book that has been through the first run, so every route is the screen itself and not the first-run flow. */
const BOOK = {
  name: 'بقالة النور',
  country: 'EG',
  createdAt: 1,
  defaultCurrency: 'EGP',
  fxBase: 'EGP',
};

/**
 * The route as the app draws it for a set-up install. The first-run route is left alone: that screen is the one
 * a fresh install opens, and it is measured as a fresh install sees it.
 */
async function openRoute(page: Page, route: string): Promise<void> {
  if (route !== '/onboarding') {
    await page.goto('/#/onboarding');
    await page.evaluate((book) => {
      localStorage.setItem('qy.settings.business', JSON.stringify({ v: 1, data: book }));
    }, BOOK);
  }
  await page.goto('/#' + route);
}

async function overflow(page: Page): Promise<{ scrollWidth: number; clientWidth: number; widest: string }> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    let widest = '';
    let widestRight = 0;
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      // The skip link parks itself off-screen on purpose; it is not a layout overflow.
      if (el.classList.contains('qy-skip')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0) continue;
      const over = Math.max(rect.right - window.innerWidth, -rect.left);
      if (over > widestRight) {
        widestRight = over;
        widest = el.tagName.toLowerCase() + '.' + String(el.className).slice(0, 60);
      }
    }
    return {
      scrollWidth: Math.max(doc.scrollWidth, document.body.scrollWidth),
      clientWidth: doc.clientWidth,
      widest: widestRight > 0.5 ? widest + ' overflows by ' + widestRight.toFixed(1) + 'px' : '',
    };
  });
}

test.describe('every screen at 360px', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  for (const route of ROUTES) {
    test('fits the screen at the normal font size: ' + route, async ({ page }) => {
      await openRoute(page, route);
      await expect(page.locator('.qy-topbar h1')).toBeVisible();
      const box = await overflow(page);
      expect(box.widest).toBe('');
      expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
    });

    test('fits the screen at a doubled root font size: ' + route, async ({ page }) => {
      await openRoute(page, route);
      await page.addStyleTag({ content: 'html { font-size: 32px; }' });
      await page.waitForTimeout(120);
      const box = await overflow(page);
      expect(box.widest).toBe('');
      expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
    });
  }
});

test.describe('the page title in the bar', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  for (const route of ROUTES) {
    test('stays one line at the normal size and whole at double it: ' + route, async ({ page }) => {
      await openRoute(page, route);
      const title = page.locator('.qy-topbar h1');
      await expect(title).toBeVisible();

      const single = await title.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const line =
          parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.3;
        return { lines: Math.round(rect.height / line), clipped: el.scrollWidth - el.clientWidth };
      });
      expect(single.lines).toBe(1);
      expect(single.clipped).toBeLessThanOrEqual(1);

      await page.addStyleTag({ content: 'html { font-size: 32px; }' });
      await page.waitForTimeout(120);
      const doubled = await title.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return {
          clipped: el.scrollWidth - el.clientWidth,
          inside: rect.left >= -0.5 && rect.right <= window.innerWidth + 0.5,
        };
      });
      expect(doubled.clipped).toBeLessThanOrEqual(1);
      expect(doubled.inside).toBe(true);
    });
  }
});

test.describe('the shell', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('names the page once and offers a way back from a sub-screen', async ({ page }) => {
    await page.goto('/#/settings');
    await expect(page.locator('.qy-topbar h1')).toHaveText('الإعدادات');
    await expect(page.locator('main h1')).toHaveCount(0);

    await page.getByTestId('settings-to-backup').click();
    await expect(page.locator('.qy-topbar h1')).toHaveText('النسخ الاحتياطي');
    await page.getByTestId('topbar-back').click();
    await expect(page.locator('.qy-topbar h1')).toHaveText('الإعدادات');
  });

  test('every control carries a name', async ({ page }) => {
    await page.goto('/#/settings');
    const unnamed = await page.evaluate(() => {
      const bad: string[] = [];
      for (const el of Array.from(document.querySelectorAll('button, a'))) {
        const name = (el.textContent ?? '').trim() || el.getAttribute('aria-label') || '';
        if (name === '') bad.push(el.tagName + '.' + String(el.className).slice(0, 40));
      }
      return bad;
    });
    expect(unnamed).toEqual([]);
  });

  test('a disabled action looks and behaves disabled', async ({ page }) => {
    await page.goto('/#/settings/backup');
    const erase = page.getByTestId('backup-erase-run');
    await expect(erase).toBeDisabled();
    await page.getByTestId('backup-erase-word').fill('حذف');
    await expect(erase).toBeEnabled();
  });

  test('the theme is applied from the token set, in both directions', async ({ page }) => {
    await page.goto('/#/settings');
    // The canvas colour is a gradient, so the token itself is what changes, not background-color.
    const read = () =>
      page.evaluate(() => ({
        theme: document.documentElement.getAttribute('data-theme'),
        bg: getComputedStyle(document.documentElement).getPropertyValue('--qy-bg').trim(),
      }));

    await page.getByTestId('theme-card').getByRole('button', { name: 'فاتح' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const light = await read();
    await expect(page.getByTestId('theme-resolved')).toHaveText('فاتح');

    await page.getByTestId('theme-card').getByRole('button', { name: 'داكن' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('theme-resolved')).toHaveText('داكن');
    const dark = await read();
    expect(dark.bg).not.toBe('');
    expect(dark.bg).not.toBe(light.bg);
  });
});

test.describe('an anchor drawn as a control', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  for (const route of ROUTES) {
    test('carries no underline: ' + route, async ({ page }) => {
      await openRoute(page, route);
      // The screen has to be on the page before it can be measured: the module is lazy, and an empty document
      // would pass this test by having no controls at all.
      await expect(page.locator('.qy-topbar h1')).toBeVisible();
      if (route === '/') await expect(page.getByTestId('home-screen')).toBeVisible();

      const measured = await page.evaluate(() => {
        // The classes the app draws as controls. The same control is an <a> on one screen and a <button> on the
        // next, so the underline has to be decided by the class and not by the element.
        const control = /qy-btn|qy-card__action|qy-kpi|qy-nav__item|qy-quick__tile|qy-row/;
        const underlined: string[] = [];
        let examined = 0;
        for (const anchor of Array.from(document.querySelectorAll('a'))) {
          if (!control.test(String(anchor.className))) continue;
          const box = anchor.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) continue;
          examined += 1;
          if (getComputedStyle(anchor).textDecorationLine.includes('underline')) {
            underlined.push(
              String(anchor.className).slice(0, 50) + ': ' + (anchor.textContent ?? '').trim().slice(0, 30),
            );
          }
        }
        return { underlined, examined };
      });

      expect(measured.examined, 'the route has controls that are anchors to measure').toBeGreaterThan(0);
      expect(measured.underlined, 'a control that is an anchor is not underlined').toEqual([]);
    });
  }

  test('a link that is meant to read as a link keeps its underline', async ({ page }) => {
    await openRoute(page, '/');
    // The skip link is the one anchor on the home that is a link rather than a control.
    const underlined = await page.evaluate(() => {
      const skip = document.querySelector('a.qy-skip');
      if (skip === null) return 'missing';
      return getComputedStyle(skip).textDecorationLine.includes('underline') ? 'yes' : 'no';
    });
    expect(underlined).toBe('yes');
  });
});
