import { expect, test, type Page } from '@playwright/test';

/**
 * The home journeys, asserted on what the book stores and on the figures the screen computed from it.
 *
 * A home that prints a number it did not compute is the failure these tests exist to catch, so every assertion
 * is either a stored row or a figure the ledger arithmetic produces from those rows.
 */

async function stored(page: Page, key: string): Promise<unknown> {
  return page.evaluate((name) => {
    const raw = localStorage.getItem(name);
    return raw === null ? null : JSON.parse(raw);
  }, key);
}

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
  await page.goto('/#/');
  await page.evaluate(
    (payload) => {
      localStorage.setItem('qy.settings.business', JSON.stringify({ v: 1, data: payload.book }));
      localStorage.setItem('qy.debts.parties', JSON.stringify({ v: 1, data: [payload.party] }));
      localStorage.setItem('qy.debts.entries', JSON.stringify({ v: 1, data: [payload.debt] }));
      localStorage.setItem('qy.debts.counters', JSON.stringify({ v: 1, data: { entry: 1 } }));
    },
    { book: BOOK, party: PARTY, debt: DEBT },
  );
  await page.reload();
}

test('the home route is the book itself, never the placeholder', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.getByTestId('home-screen')).toBeVisible();
  await expect(page.getByTestId('module-placeholder')).toHaveCount(0);
  await expect(page.getByTestId('home-empty')).toBeVisible();
  await expect(page.getByTestId('home-collect-empty')).toBeVisible();
  await expect(page.getByTestId('home-new')).toBeVisible();
});

test('a first debt recorded on the home reaches the summary and the collection list', async ({ page }) => {
  await page.goto('/#/');
  await page.evaluate((book) => {
    localStorage.setItem('qy.settings.business', JSON.stringify({ v: 1, data: book }));
  }, BOOK);
  await page.reload();

  await page.getByTestId('home-new').click();
  await expect(page.getByTestId('home-form')).toBeVisible();
  // The form opens in the book's own currency, not in the first one the app happens to know.
  await expect(page.getByTestId('home-currency')).toHaveValue('EGP');

  await page.getByTestId('home-newparty').click();
  await page.getByTestId('home-newparty-name').fill('أحمد علي');
  await page.getByTestId('home-amount').fill('500');
  await page.getByTestId('home-save').click();

  await expect(page.getByTestId('home-saved')).toBeVisible();
  await expect(page.getByTestId('home-saved')).toContainText('D-000001');

  await expect(page.getByTestId('home-collect-row')).toHaveCount(1);
  await expect(page.getByTestId('home-collect-row').first()).toContainText('أحمد علي');
  await expect(page.getByTestId('home-collect-row').first()).toContainText('500');
  await expect(page.getByTestId('home-total-EGP')).toContainText('500');

  const entries = (await stored(page, 'qy.debts.entries')) as {
    data: { type: string; amountMinor: number; currency: string }[];
  };
  expect(entries.data).toHaveLength(1);
  expect(entries.data[0]?.type).toBe('DEBT');
  expect(entries.data[0]?.amountMinor).toBe(50_000);
  expect(entries.data[0]?.currency).toBe('EGP');
});

test('a payment closes what it covers, and the ten-second undo takes it back', async ({ page }) => {
  await seedBook(page);
  await expect(page.getByTestId('home-collect-row').first()).toContainText('500');

  await page.getByTestId('home-new').click();
  await page.getByTestId('home-kind-paidIn').click();
  await page.getByTestId('home-party').selectOption('p1');
  await page.getByTestId('home-amount').fill('200');
  await page.getByTestId('home-save').click();

  await expect(page.getByTestId('home-saved')).toBeVisible();
  await expect(page.getByTestId('home-collect-row').first()).toContainText('300');

  await page.getByTestId('home-undo').click();
  await expect(page.getByTestId('home-notice')).toContainText('تم التراجع');

  const entries = (await stored(page, 'qy.debts.entries')) as { data: { type: string }[] };
  expect(entries.data.map((row) => row.type)).toEqual(['DEBT', 'PAYMENT', 'REVERSAL']);
  // The reversal is a row of its own: the payment is still there, cancelled, as the ledger keeps it.
  await expect(page.getByTestId('home-collect-row').first()).toContainText('500');
  await expect(page.getByTestId('home-move').first()).toContainText('إلغاء');
});

test('a refused amount writes nothing and says why', async ({ page }) => {
  await seedBook(page);

  await page.getByTestId('home-new').click();
  await page.getByTestId('home-party').selectOption('p1');
  await page.getByTestId('home-amount').fill('0');
  await page.getByTestId('home-save').click();

  await expect(page.getByTestId('home-refusal')).toHaveText('المبلغ يجب أن يكون أكبر من صفر.');
  const entries = (await stored(page, 'qy.debts.entries')) as { data: unknown[] };
  expect(entries.data).toHaveLength(1);
});

test('an unreadable book says so instead of showing a zero', async ({ page }) => {
  await page.goto('/#/');
  await page.evaluate(() => {
    localStorage.setItem('qy.debts.entries', 'not json at all');
  });
  await page.reload();

  await expect(page.getByTestId('home-damaged')).toBeVisible();
  await expect(page.getByTestId('home-total-EGP')).toHaveCount(0);
  await expect(page.getByTestId('home-empty')).toHaveCount(0);
  await expect(page.getByTestId('home-collect-row')).toHaveCount(0);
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
      await page.goto('/#/');
      await page.evaluate(
        (payload) => {
          localStorage.setItem('qy.settings.business', JSON.stringify({ v: 1, data: payload.book }));
          localStorage.setItem(
            'qy.debts.parties',
            JSON.stringify({
              v: 1,
              data: [{ ...payload.party, name: payload.name }],
            }),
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

      // The form is the other screen in this file, and the one with the most fields side by side.
      await page.getByTestId('home-new').click();
      await expect(page.getByTestId('home-form')).toBeVisible();
      const formBox = await page.evaluate(() => {
        const doc = document.documentElement;
        return { width: doc.scrollWidth, client: doc.clientWidth };
      });
      expect(formBox.width, 'the form never scrolls sideways at font scale ' + fontScale).toBeLessThanOrEqual(
        formBox.client + 1,
      );
    }
  }
});
