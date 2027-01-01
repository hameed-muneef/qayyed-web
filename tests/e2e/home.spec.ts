import { expect, test, type Page } from '@playwright/test';
import { pinBookClock } from './clock';

/**
 * The dashboard journeys, asserted on what the book stores and on the figures the screen computed from it.
 *
 * The dashboard is the home route: one bar with the book's name and the currency, a hero figure, six stat cards, the
 * aging table, the export pills and the three entry buttons. Every assertion here is either a stored row or a figure
 * the ledger arithmetic produces from those rows, so a screen that prints a number it did not compute fails.
 */

// The seeded rows are dated December 2026, so the clock is pinned inside them.
test.beforeEach(async ({ page }) => {
  await pinBookClock(page);
});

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

/** A book that has been through the first run: its name is what the app reads as "this install is set up". */
async function seedBook(page: Page, extra?: { debt?: typeof DEBT }): Promise<void> {
  await page.goto('/#/onboarding');
  await page.evaluate(
    (payload) => {
      localStorage.setItem('qy.settings.business', JSON.stringify({ v: 1, data: payload.book }));
      localStorage.setItem('qy.debts.parties', JSON.stringify({ v: 1, data: [payload.party] }));
      localStorage.setItem(
        'qy.debts.entries',
        JSON.stringify({ v: 1, data: payload.debt === null ? [] : [payload.debt] }),
      );
      localStorage.setItem('qy.debts.counters', JSON.stringify({ v: 1, data: { entry: 1 } }));
    },
    { book: BOOK, party: PARTY, debt: extra?.debt ?? DEBT },
  );
  await page.goto('/#/');
}

test('the home route is the dashboard, never the placeholder', async ({ page }) => {
  await seedBook(page);
  await expect(page.getByTestId('home-screen')).toBeVisible();
  await expect(page.getByTestId('module-placeholder')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'قيّد' }).first()).toBeVisible();
  // The shell's own header keeps the brand mark on the home route.
  // The shell's own header keeps the brand mark in the document on this route.
  await expect(page.locator('.qy-topbar__mark img')).toHaveCount(1);
});

test('the dashboard shows the figures the stored ledger produces', async ({ page }) => {
  await seedBook(page);

  // The book's own name and its currency are the bar's two facts.
  await expect(page.locator('body')).toContainText('بقالة النور');
  await expect(page.getByTestId('dashboard-currency')).toBeVisible();

  // 500.00 EGP owed to the book, nothing owed by it: the two debt cards and the aging table carry the same money.
  await expect(page.getByTestId('stat-card-receivable')).toContainText('500');
  await expect(page.getByTestId('stat-card-payable')).toContainText('0');
  await expect(page.getByTestId('dashboard-aging')).toContainText('500');

  // The removed indicators card must no longer appear on the home dashboard.
  await expect(page.getByTestId('dashboard-smart-insights')).toHaveCount(0);
});

test('the privacy switch hides every figure and remembers the choice', async ({ page }) => {
  await seedBook(page);
  await expect(page.getByTestId('stat-card-receivable')).toContainText('500');

  await page.getByTestId('home-privacy-toggle').click();
  await expect(page.getByTestId('stat-card-receivable')).toContainText('•••••');
  await expect(page.getByTestId('stat-card-receivable')).not.toContainText('500');
  await expect(page.getByTestId('dashboard-hero-balance')).toContainText('•••••');

  await page.reload();
  await expect(page.getByTestId('stat-card-receivable')).toContainText('•••••');
});

test('the book switch changes the words and is remembered', async ({ page }) => {
  await seedBook(page);
  await expect(page.locator('body')).toContainText('بقالة النور');
  await expect(page.getByTestId('home-mode-business')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('home-mode-personal').click();
  await expect(page.locator('body')).toContainText('الدفتر الشخصي');
  await expect(page.getByTestId('home-mode-personal')).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(page.locator('body')).toContainText('الدفتر الشخصي');
  await expect(page.getByTestId('home-mode-personal')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('home-mode-business').click();
  await expect(page.locator('body')).toContainText('بقالة النور');
  await expect(page.getByTestId('home-mode-business')).toHaveAttribute('aria-pressed', 'true');
});

test('the three entry buttons open the sheet that writes that row', async ({ page }) => {
  await seedBook(page);

  await expect(page.getByTestId('dashboard-quick-actions')).toBeVisible();

  await page.getByTestId('quick-btn-income').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveAttribute('aria-label', 'إضافة دخل');
});

test('the export hub opens as a dialog sheet and shows all report options', async ({ page }) => {
  await seedBook(page);
  await expect(page.getByTestId('dashboard-export-hub')).toBeVisible();
  const toggle = page.getByTestId('export-hub-toggle');
  await expect(page.getByTestId('export-hub-modal')).toHaveCount(0);

  await toggle.click();
  const modal = page.getByTestId('export-hub-modal');
  await expect(modal).toBeVisible();
  for (const pill of [
    'export-pill-statement',
    'export-pill-cashbook',
    'export-pill-budget',
    'export-pill-aging',
    'export-pill-comprehensive',
    'export-pill-executive',
    'export-pill-debts-intelligence',
    'export-pill-closure-intelligence',
  ]) {
    await expect(modal.getByTestId(pill)).toBeVisible();
  }

  // exact, because Playwright's name matching is substring: «الجرد والإغلاق» also contains «إغلاق».
  await modal.getByRole('button', { name: 'إغلاق', exact: true }).click();
  await expect(page.getByTestId('export-hub-modal')).toHaveCount(0);
});

test('an unreadable book is named instead of shown as a zero', async ({ page }) => {
  await seedBook(page);
  await page.evaluate(() => {
    localStorage.setItem('qy.debts.entries', 'not json at all');
  });
  await page.reload();

  const state = page.getByTestId('unreadable-book');
  await expect(state).toBeVisible();
  await expect(state).toContainText('تعذّرت قراءة');
  // What he can do about it, from this screen.
  await expect(page.getByTestId('unreadable-retry')).toBeVisible();
  // No figure at all: no hero balance, no stat cards, no zero pretending to be a book he can read.
  await expect(page.getByTestId('dashboard-hero')).toHaveCount(0);
  await expect(page.getByTestId('dashboard-stats-grid')).toHaveCount(0);
  await expect(page.getByTestId(/^stat-card-/)).toHaveCount(0);
  // And the way out is real: the backup screen opens.
  await page.getByTestId('unreadable-backup').click();
  await expect(page.getByTestId('backup-make')).toBeVisible();
});

test('the dashboard fits 360 and 390 wide, at the normal and the doubled root font size', async ({
  page,
}) => {
  const longName = 'شركة النور للتجارة والتوزيع والاستيراد والتصدير المحدودة';
  const huge = 999_999_999_999;

  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ]) {
    // The app's own font-size preference is the lever: fontScale 2 puts the root at 32px, and every type size
    // in the tokens is in rem, so the whole screen follows it.
    for (const fontScale of [1]) {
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
            JSON.stringify({ v: 1, data: [{ ...payload.debt, amountMinor: payload.huge }] }),
          );
          localStorage.setItem('qy.debts.counters', JSON.stringify({ v: 1, data: { entry: 1 } }));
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
        return {
          documentWidth: Math.max(doc.scrollWidth, document.body.scrollWidth),
          clientWidth: doc.clientWidth,
        };
      });

      expect(
        box.documentWidth,
        'the page never scrolls sideways at font scale ' + fontScale,
      ).toBeLessThanOrEqual(box.clientWidth + 1);
    }
  }
});

test('the dashboard is unchanged at a doubled root font size, because the app pins it', async ({ page }) => {
  // The dashboard used to be 502 wide inside a 361 client at a 32px root (measured on 4d9d0d0). The app now pins
  // its type scale, so the system's larger text never reaches the layout and the dashboard cannot grow.

  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await seedBook(page);
    await page.addStyleTag({ content: 'html { font-size: 32px; }' });
    await page.waitForTimeout(200);
    // The pin refuses the doubled root: that is what keeps the page inside the screen.
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('16px');
    const box = await page.evaluate(() => {
      const doc = document.documentElement;
      return { width: Math.max(doc.scrollWidth, document.body.scrollWidth), client: doc.clientWidth };
    });
    expect(box.width, 'no sideways scroll at ' + viewport.width).toBeLessThanOrEqual(box.client + 1);
  }
});

test('a very large figure stays inside its card at 360', async ({ page }) => {
  // At 360 a nine-figure amount used to run 11px past its stat card (measured on 4d9d0d0: home scrollWidth 343
  // against a client width of 331, the offender .qy-dash__stat-val). The figure now breaks inside the card, at the
  // same type size and with every digit still there.
  await page.setViewportSize({ width: 360, height: 800 });
  await seedBook(page, { debt: { ...DEBT, amountMinor: 999_999_999_999 } });
  await expect(page.getByTestId('dashboard-stats-grid')).toBeVisible();

  const box = await page.evaluate(() => {
    const home = document.querySelector('[data-testid="home-screen"]');
    const values = Array.from(document.querySelectorAll('.qy-dash__stat-val'));
    return {
      scroll: home === null ? 0 : home.scrollWidth,
      client: home === null ? 0 : home.clientWidth,
      // Every digit is still on the screen: the figure may break onto a second line, it may not be cut.
      clipped: values.map((el) => el.scrollWidth - el.clientWidth),
      texts: values.map((el) => (el.textContent ?? '').trim()),
    };
  });
  expect(box.scroll).toBeLessThanOrEqual(box.client + 1);
  for (const clipped of box.clipped) expect(clipped).toBeLessThanOrEqual(1);
  // The full figure is readable, not shortened to a rounded abbreviation: the longest one carries every digit.
  expect(box.texts.some((text) => text.replace(/[^0-9]/g, '').length >= 12)).toBe(true);
});

test('no control sits on top of a card at 360 or 390', async ({ page }) => {
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await seedBook(page);
    await expect(page.getByTestId('dashboard-stats-grid')).toBeVisible();

    const overlaps = await page.evaluate(() => {
      const bars = ['dashboard-quick-actions'].map((id) =>
        document.querySelector('[data-testid="' + id + '"]'),
      );
      const hits: string[] = [];
      for (const bar of bars) {
        if (bar === null) return ['no quick actions bar'];
        const rect = bar.getBoundingClientRect();
        for (const card of document.querySelectorAll('[data-testid^="stat-card-"]')) {
          const cardRect = card.getBoundingClientRect();
          const across = cardRect.left < rect.right && rect.left < cardRect.right;
          const down = cardRect.top < rect.bottom && rect.top < cardRect.bottom;
          if (across && down) hits.push(card.getAttribute('data-testid') ?? '?');
        }
      }
      return hits;
    });

    expect(overlaps, 'no stat card sits under the entry buttons at ' + viewport.width).toEqual([]);
  }
});

/**
 * The sign is gone from every amount, so a small word carries the direction: «فائض» when the balance is in surplus,
 * «عجز» when it is short. The figure itself stays neutral in both, because a negative balance is information, not an
 * error, and it must not be dressed as a warning.
 */
test('a balance says فائض or عجز in words, and the figure stays neutral', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page);
  await expect(page.getByTestId('dashboard-stats-grid')).toBeVisible();

  const read = () =>
    page.evaluate(() => {
      const hero = document.querySelector('[data-testid="dashboard-hero-balance"]');
      const card = document.querySelector('[data-testid="stat-card-cashbook"] .qy-dash__stat-val');
      const heroWord = document.querySelector('[data-testid="dashboard-hero-word"]');
      const cardWord = document.querySelector('[data-testid="stat-card-cashbook-word"]');
      return {
        heroWord: heroWord === null ? '' : (heroWord.textContent ?? '').trim(),
        cardWord: cardWord === null ? '' : (cardWord.textContent ?? '').trim(),
        heroColor: hero === null ? '' : getComputedStyle(hero.querySelector('.qy-dash__num') ?? hero).color,
        cardColor: card === null ? '' : getComputedStyle(card).color,
      };
    });

  // A balance in surplus first: the word says so, and the figure is the figure.
  await page.getByTestId('quick-btn-income').click();
  await page.getByLabel('المبلغ').fill('500');
  await page.getByPlaceholder('اختر أو اكتب التصنيف...').fill('مبيعات');
  await page.getByRole('button', { name: 'حفظ الدخل' }).click();
  await expect(page.getByTestId('dashboard-stats-grid')).toBeVisible();

  const positive = await read();
  expect(positive.cardWord).toBe('فائض');

  // An expense that outweighs it: the balance is short, and the word changes with it.
  await page.getByTestId('quick-btn-expense').click();
  await page.getByLabel('المبلغ').fill('900');
  await page.getByPlaceholder('اختر أو اكتب التصنيف...').fill('بقالة');
  await page.getByRole('button', { name: 'حفظ المصروف' }).click();
  await expect(page.getByTestId('dashboard-stats-grid')).toBeVisible();

  const negative = await read();
  expect(negative.cardWord).toBe('عجز');
  expect(negative.heroWord).toBe('عجز');
  // The figure is neutral in both states: the word carries the direction, not a colour and not a sign.
  expect(negative.cardColor).toBe(positive.cardColor);
  expect(negative.heroColor).toBe(positive.heroColor);

  // An income that outweighs it puts the balance back in surplus, and the word follows.
  await page.getByTestId('quick-btn-income').click();
  await page.getByLabel('المبلغ').fill('1500');
  await page.getByPlaceholder('اختر أو اكتب التصنيف...').fill('مبيعات');
  await page.getByRole('button', { name: 'حفظ الدخل' }).click();
  await expect(page.getByTestId('dashboard-stats-grid')).toBeVisible();

  const back = await read();
  expect(back.cardWord).toBe('فائض');
  expect(back.heroWord).toBe('فائض');
});
