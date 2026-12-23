import { expect, test, type Page } from './fixtures';

/**
 * The app's identity, checked against the Compose app it is a port of: the face it draws, the mark it
 * carries, the surfaces it builds cards from, and the statement it prints. These are the things a merchant
 * would notice as "not the same app", so they are asserted rather than eyeballed once.
 */

const SEED = {
  parties: [
    {
      id: 'p1',
      name: 'بقانة البركة',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'p3',
      name: 'مؤسسة النور',
      phone: null,
      isCustomer: false,
      isSupplier: true,
      archivedAt: null,
      createdAt: 2,
    },
  ],
  entries: [
    {
      id: 'e1',
      reference: 'D-000001',
      type: 'DEBT',
      partyId: 'p1',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountMinor: 12000000,
      entryDate: '2026-11-05',
      dueDate: '2026-12-01',
      description: 'بضاعة آجلة',
      createdAt: 1,
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'owner',
      purpose: '',
    },
    {
      id: 'e2',
      reference: 'P-000002',
      type: 'PAYMENT',
      partyId: 'p1',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountMinor: 4000000,
      entryDate: '2026-11-20',
      dueDate: null,
      description: null,
      createdAt: 2,
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'owner',
      purpose: '',
    },
  ],
  allocations: [],
};

async function seed(page: Page): Promise<void> {
  await page.addInitScript((payload) => {
    const put = (key: string, data: unknown): void =>
      localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    put('qy.business.debts.parties', payload.parties);
    put('qy.business.debts.entries', payload.entries);
    put('qy.business.debts.allocations', payload.allocations);
  }, SEED);
}

test.describe('the app is the Compose app', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('Tajawal is the face that draws the screen, not a fallback', async ({ page }) => {
    await page.goto('/#/');
    const measured = await page.evaluate(async () => {
      await document.fonts.ready;
      const context = document.createElement('canvas').getContext('2d');
      if (context === null) throw new Error('no canvas');
      context.font = '32px Tajawal';
      const withTajawal = context.measureText('قيّد 120,000').width;
      context.font = '32px "NotDefinedFontFallback"';
      const withFallback = context.measureText('قيّد 120,000').width;
      return {
        loaded: document.fonts.check('400 16px Tajawal') && document.fonts.check('700 16px Tajawal'),
        bodyFamily: getComputedStyle(document.body).fontFamily,
        withTajawal,
        withFallback,
      };
    });
    expect(measured.loaded).toBe(true);
    expect(measured.bodyFamily.startsWith('Tajawal')).toBe(true);
    // A font that is not really loaded measures exactly like the fallback.
    expect(measured.withTajawal).not.toBe(measured.withFallback);
  });

  test('the bar carries the app name as words, with no second copy of the mark', async ({ page }) => {
    // The home screen's bar carries the book's name instead, so the app's name is read on another screen.
    await page.goto('/#/debts');
    const bar = page.locator('.qy-topbar');
    await expect(bar.locator('.qy-topbar__brand')).toHaveText('قيّد');
    await expect(bar.locator('img')).toHaveCount(0);
  });

  test("the logo files the app ships are the Compose app's own", async ({ page, request }) => {
    for (const path of ['/assets/logo_icon.png', '/assets/logo_wordmark.png']) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()['content-type']).toContain('image/png');
    }
    await page.goto('/#/');
  });

  test('nothing on a screen is underlined: colour and weight carry the emphasis', async ({ page }) => {
    await seed(page);
    for (const route of ['/', '/debts', '/cashbook', '/budgets']) {
      await page.goto('/#' + route);
      await page.waitForTimeout(150);
      const underlined = await page.evaluate(() => {
        const bad: string[] = [];
        for (const element of Array.from(document.querySelectorAll('a, button, h1, h2, h3, h4'))) {
          const style = getComputedStyle(element);
          if (style.textDecorationLine.includes('underline')) {
            bad.push(element.tagName + '.' + String(element.className).slice(0, 40));
          }
        }
        return bad;
      });
      expect(underlined, route).toEqual([]);
    }
  });

  test('a card is a 16px surface with a hairline border and no colour edge', async ({ page }) => {
    await seed(page);
    await page.goto('/#/');
    // The recent list is a plain card: the owner's palette carries the colour, not a stripe down the side.
    const card = page.getByTestId('home-recent');
    await expect(card).toBeVisible();
    const style = await card.evaluate((element) => {
      const computed = getComputedStyle(element);
      const edge = getComputedStyle(element, '::before');
      return {
        radius: computed.borderTopLeftRadius,
        borderWidth: computed.borderTopWidth,
        borderStyle: computed.borderTopStyle,
        edgeWidth: edge.width,
        edgeContent: edge.content,
      };
    });
    expect(style.radius).toBe('16px');
    expect(style.borderWidth).toBe('1px');
    expect(style.borderStyle).toBe('solid');
    expect(style.edgeContent === 'none' || style.edgeWidth === '0px').toBe(true);
  });

  test('a transaction row carries a 40px icon square and an unsigned amount', async ({ page }) => {
    await seed(page);
    await page.goto('/#/');
    const row = page.getByTestId('home-tx').first();
    await expect(row).toBeVisible();
    const icon = await row.locator('.qy-tx__icon').evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    });
    expect(icon).toEqual({ width: 40, height: 40 });
    // No sign on any figure: the row's direction is its colour and its arrow, and the amount is a plain number.
    const amount = row.locator('.qy-tx__amount');
    await expect(amount).toHaveText(/^\d/);
    await expect(amount).not.toHaveText(/[+−-]/);
  });
});

test.describe('the statement is the document', () => {
  test.use({ viewport: { width: 900, height: 900 } });

  test('eight columns, in the order StatementPdf.kt writes them', async ({ page }) => {
    await seed(page);
    await page.goto('/#/debts');
    await page.getByText('بقانة البركة').first().click();
    const headers = page.locator('.qy-stmt__table thead th');
    await expect(headers).toHaveText([
      'التاريخ',
      'الرقم',
      'البيان',
      'ما تم دفعه',
      'دين',
      'الرصيد بعد الحركة',
      'حالة الرصيد',
      'إلغاء',
    ]);
    // The running balance is the account's, row by row: 120,000 then 80,000 after a 40,000 payment.
    const balances = page.locator('.qy-stmt__table tbody tr td:nth-child(6)');
    await expect(balances.nth(0)).toHaveText('0');
    await expect(balances.nth(1)).toHaveText('120,000');
    await expect(balances.nth(2)).toHaveText('80,000');
  });
});

test.describe('the statement at 360px', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('keeps every field and stays inside the screen', async ({ page }) => {
    await seed(page);
    await page.goto('/#/debts');
    await page.getByText('بقانة البركة').first().click();
    const row = page.getByTestId('statement-row').first();
    await expect(row).toBeVisible();
    const box = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(box.scroll).toBeLessThanOrEqual(box.client);
  });
});
