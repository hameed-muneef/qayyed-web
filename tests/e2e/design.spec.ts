import { expect, test, type Page } from './fixtures';

/**
 * The design contract, checked the way a thumb meets it: 360px wide, at the normal root font size and at
 * double it. A screen that scrolls sideways, overlaps itself or hides its labels fails here.
 */

const ROUTES = ['/', '/cashbook', '/budgets', '/debts', '/settings', '/settings/backup', '/onboarding'];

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
      await page.goto('/#' + route);
      // The home screen carries its own bar, so its title is the book's name there; every other screen names itself
      // in the shell's bar.
      await expect(page.locator('.qy-topbar h1, .qy-homebar h1')).toBeVisible();
      const box = await overflow(page);
      expect(box.widest).toBe('');
      expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
    });

    test('fits the screen at a doubled root font size: ' + route, async ({ page }) => {
      await page.goto('/#' + route);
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
      await page.goto('/#' + route);
      const title = page.locator('.qy-topbar h1, .qy-homebar h1').first();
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

  test('the canvas is the owner\u2019s light token, with no second theme to switch to', async ({ page }) => {
    await page.goto('/#/settings');
    const bg = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--qy-bg').trim(),
    );
    expect(bg.toLowerCase()).toBe('#f8fafc');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
    // Nothing on the settings screen offers a theme: the palette is fixed.
    await expect(page.getByTestId('theme-card')).toHaveCount(0);
    await expect(page.getByTestId('theme-resolved')).toHaveCount(0);
  });
});
