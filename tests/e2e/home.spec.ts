import { expect, test, type Page } from '@playwright/test';

/**
 * The home journeys, asserted on what the book stores and on the figures the screen computed from it.
 *
 * A home that prints a number it did not compute is the failure these tests exist to catch, so every assertion
 * is either a stored row or a figure the ledger arithmetic produces from those rows.
 */

const PARTY = {
  id: 'p1',
  name: 'سامي',
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

const DEBT = {
  id: 'e1',
  reference: 'D-000001',
  type: 'DEBT',
  partyId: 'p1',
  side: 'RECEIVABLE',
  currency: 'EGP',
  amountMinor: 50_000,
  entryDate: '2026-12-01',
  dueDate: null,
  description: null,
  createdAt: 1,
  reversesEntryId: null,
  correctionOfId: null,
  actor: 'merchant',
  purpose: '',
};

const BOOK = {
  name: 'بقالة النور',
  country: 'EG',
  createdAt: 1,
  defaultCurrency: 'EGP',
  fxBase: 'EGP',
};

/** A book with a named shop, one customer and one open debt of 500.00 EGP. */
async function seedBook(page: Page): Promise<void> {
  // The first-run screen is the one route the app never redirects, so storage is written from there.
  await page.goto('/#/onboarding');
  await page.evaluate(
    (payload) => {
      localStorage.setItem('qy.settings.business', JSON.stringify({ v: 1, data: payload.book }));
      localStorage.setItem('qy.debts.parties', JSON.stringify({ v: 1, data: [payload.party] }));
      localStorage.setItem('qy.debts.entries', JSON.stringify({ v: 1, data: [payload.debt] }));
      localStorage.setItem('qy.debts.counters', JSON.stringify({ v: 1, data: { entry: 1 } }));
    },
    { book: BOOK, party: PARTY, debt: DEBT },
  );
  await page.goto('/#/');
}

/** A book that has been through the first run: its name is what the app reads as "this install is set up". */
async function seedNamedBook(page: Page): Promise<void> {
  await page.goto('/#/onboarding');
  await page.evaluate((book) => {
    localStorage.setItem('qy.settings.business', JSON.stringify({ v: 1, data: book }));
  }, BOOK);
  await page.goto('/#/');
}

test('the home route is the book itself, never the placeholder', async ({ page }) => {
  await seedNamedBook(page);
  await expect(page.getByTestId('home-screen')).toBeVisible();
  await expect(page.getByTestId('module-placeholder')).toHaveCount(0);
  // The shell's own header stays on the home route, brand mark included: the header is the app's, not the screen's.
  await expect(page.locator('.qy-topbar__mark img')).toBeVisible();
});

test('an empty book invites the first person instead of printing zeros', async ({ page }) => {
  await seedNamedBook(page);
  await expect(page.getByTestId('home-empty')).toBeVisible();
  await expect(page.getByTestId('home-kpi')).toBeVisible();
  await expect(page.getByTestId('home-recent')).toBeVisible();
});

test('the home shows the figures the stored ledger produces', async ({ page }) => {
  await seedBook(page);

  await expect(page.getByTestId('home-bar-name')).toHaveText('بقالة النور');
  await expect(page.getByTestId('kpi-owed')).toContainText('500');
  await expect(page.getByTestId('kpi-owe')).toContainText('0');
  await expect(page.getByTestId('home-recent')).toContainText('دين لك');
  await expect(page.getByTestId('home-empty')).toHaveCount(0);
});

test('the quick add offers the four rows and opens the screen that owns each one', async ({ page }) => {
  await seedBook(page);

  await page.getByTestId('home-quick-add').click();
  await expect(page.getByTestId('home-quick-sheet')).toBeVisible();
  await expect(page.getByTestId('quick-quickDebtMine')).toBeVisible();
  await expect(page.getByTestId('quick-quickDebtOnMe')).toBeVisible();
  await expect(page.getByTestId('quick-quickIncome')).toBeVisible();
  await expect(page.getByTestId('quick-quickExpense')).toBeVisible();

  await page.getByTestId('quick-quickIncome').click();
  await expect(page).toHaveURL(/#\/cashbook$/);
});

test('the privacy switch hides every figure and remembers the choice', async ({ page }) => {
  await seedBook(page);
  await expect(page.getByTestId('kpi-owed')).toContainText('500');

  await page.getByTestId('home-privacy').click();
  await expect(page.getByTestId('kpi-owed')).toContainText('••••');
  await expect(page.getByTestId('kpi-owed')).not.toContainText('500');

  await page.reload();
  await expect(page.getByTestId('kpi-owed')).toContainText('••••');
});

test('the book switch changes the home words and is remembered', async ({ page }) => {
  await seedBook(page);
  await expect(page.getByTestId('home-bar-name')).toHaveText('بقالة النور');

  await expect(page.getByTestId('home-aging')).toContainText('العملاء');

  await page.getByTestId('home-mode-personal').click();
  await expect(page.getByTestId('home-bar-name')).toHaveText('الدفتر الشخصي');
  // The personal book names people, not customers and suppliers.
  await expect(page.getByTestId('home-aging')).toContainText('الأشخاص');
  await expect(page.getByTestId('home-aging')).not.toContainText('العملاء');

  await page.reload();
  await expect(page.getByTestId('home-bar-name')).toHaveText('الدفتر الشخصي');

  await page.getByTestId('home-mode-business').click();
  await expect(page.getByTestId('home-bar-name')).toHaveText('بقالة النور');
});

test('an unreadable book says so instead of showing a zero', async ({ page }) => {
  await seedNamedBook(page);
  await page.evaluate(() => {
    localStorage.setItem('qy.debts.entries', 'not json at all');
  });
  await page.goto('/#/');

  await expect(page.getByTestId('home-damaged')).toBeVisible();
  // The screen says the book is unreadable and shows no rows it could not read.
  await expect(page.getByTestId('home-empty')).toBeVisible();
  await expect(page.getByTestId('home-recent')).toContainText('لا توجد حركات بعد.');
});

test('the home fits 360 and 390 wide, at the normal and the doubled root font size', async ({ page }) => {
  const longName = 'شركة النور للتجارة والتوزيع والاستيراد والتصدير المحدودة';
  const huge = 999_999_999_999;

  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ]) {
    // The app's own font-size preference is the lever: fontScale 2 puts the root at 32px, and every type size
    // in the tokens is in rem, so the whole screen follows it.
    for (const fontScale of [1, 2]) {
      await page.setViewportSize(viewport);
      await page.goto('/#/onboarding');
      await page.evaluate(
        (payload) => {
          localStorage.setItem('qy.settings.business', JSON.stringify({ v: 1, data: payload.book }));
          localStorage.setItem(
            'qy.debts.parties',
            JSON.stringify({ v: 1, data: [{ ...payload.party, name: payload.name }] }),
          );
          localStorage.setItem(
            'qy.debts.entries',
            JSON.stringify({
              v: 1,
              data: [
                { ...payload.debt, amountMinor: payload.huge },
                {
                  ...payload.debt,
                  id: 'e2',
                  reference: 'D-000002',
                  type: 'PAYMENT',
                  amountMinor: 1,
                  createdAt: 2,
                },
              ],
            }),
          );
          localStorage.setItem('qy.debts.counters', JSON.stringify({ v: 1, data: { entry: 2 } }));
          localStorage.setItem(
            'qy.settings.prefs',
            JSON.stringify({
              v: 1,
              data: {
                mode: 'business',
                fontScale: payload.fontScale,
                reminder: { enabled: false, time: '08:00' },
                pin: null,
              },
            }),
          );
        },
        { book: BOOK, party: PARTY, debt: DEBT, name: longName, huge, fontScale },
      );
      await page.goto('/#/');
      // A reload, because the root font size is applied when the app boots and a hash change does not boot it.
      await page.reload();

      await expect(page.getByTestId('home-screen')).toBeVisible();
      // The size the screen was drawn at is the size the test claims: a doubled font that never applied would
      // make this journey prove nothing.
      const rootPx = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
      expect(rootPx).toBe(fontScale === 1 ? '16px' : '32px');

      const box = await page.evaluate(() => {
        const doc = document.documentElement;
        const home = document.querySelector('[data-testid="home-screen"]');
        return {
          documentWidth: Math.max(doc.scrollWidth, document.body.scrollWidth),
          clientWidth: doc.clientWidth,
          homeWidth: home === null ? 0 : home.scrollWidth,
          homeClient: home === null ? 0 : home.clientWidth,
        };
      });

      expect(
        box.documentWidth,
        'the page never scrolls sideways at font scale ' + fontScale,
      ).toBeLessThanOrEqual(box.clientWidth + 1);
      expect(box.homeWidth, 'the home stays inside itself at font scale ' + fontScale).toBeLessThanOrEqual(
        box.homeClient + 1,
      );
    }
  }
});

test('the quick add never covers a figure at 360 or 390', async ({ page }) => {
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await seedBook(page);
    await expect(page.getByTestId('home-quick-add')).toBeVisible();
    // Scrolled to the top, every KPI figure must be clear of the quick-add button: the button is in the page.
    const overlaps = await page.evaluate(() => {
      const button = document.querySelector('[data-testid="home-quick-add"]');
      if (button === null) return ['no button'];
      const rect = button.getBoundingClientRect();
      const hits: string[] = [];
      for (const card of document.querySelectorAll('[data-testid^="kpi-"]')) {
        const cardRect = card.getBoundingClientRect();
        const across = cardRect.left < rect.right && rect.left < cardRect.right;
        const down = cardRect.top < rect.bottom && rect.top < cardRect.bottom;
        if (across && down) hits.push(card.getAttribute('data-testid') ?? '?');
      }
      return hits;
    });
    expect(overlaps, 'no KPI card sits under the quick add at ' + viewport.width).toEqual([]);
  }
});
