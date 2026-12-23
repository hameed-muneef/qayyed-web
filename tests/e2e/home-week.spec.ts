import { expect, test, type Page } from './fixtures';

/**
 * The two cards the home screen was missing next to the others: the shop's own month block (Screens.kt:822-967)
 * and the last seven days with its two counts of people (Screens.kt:1066-1103).
 */

/** Today in the merchant's own calendar, the way the app reads it. */
function isoToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${String(now.getFullYear())}-${month}-${day}`;
}

async function seedBusiness(page: Page): Promise<string> {
  const today = isoToday();
  await page.addInitScript((iso) => {
    const put = (key: string, data: unknown): void => {
      localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    };
    // Both books hold the demo rows: a shot or a test only chooses which one is open.
    for (const each of ['business', 'personal']) {
    put(`qy.${each}.debts.parties`, [
      { id: 'p1', name: 'بقانة البركة', phone: null, isCustomer: true, isSupplier: false, archivedAt: null, createdAt: 1 },
      { id: 'p2', name: 'مؤسسة النور', phone: null, isCustomer: false, isSupplier: true, archivedAt: null, createdAt: 2 },
    ]);
    put(`qy.${each}.debts.entries`, [
      {
        id: 'e1',
        reference: 'D-000001',
        type: 'DEBT',
        partyId: 'p1',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: 1200000,
        entryDate: iso,
        dueDate: null,
        description: null,
        createdAt: 3,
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
        amountMinor: 300000,
        entryDate: iso,
        dueDate: null,
        description: null,
        createdAt: 4,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'owner',
        purpose: '',
      },
      {
        id: 'e3',
        reference: 'D-000003',
        type: 'DEBT',
        partyId: 'p2',
        side: 'PAYABLE',
        currency: 'YER',
        amountMinor: 500000,
        entryDate: iso,
        dueDate: null,
        description: null,
        createdAt: 5,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'owner',
        purpose: '',
      },
    ]);
    put(`qy.${each}.debts.allocations`, [
      { id: 'a1', paymentEntryId: 'e2', debtEntryId: 'e1', amountMinor: 300000, createdAt: 6, voidedAt: null, origin: 'manual' },
    ]);
    put(`qy.${each}.debts.audit`, []);
    put(`qy.${each}.budgets.books`, []);
    put(`qy.${each}.cashbook.entries`, []);
    put(`qy.${each}.settings.business`, {
      name: 'بقانة البركة',
      country: 'YE',
      createdAt: 1,
      defaultCurrency: 'YER',
      fxBase: 'YER',
    });
    }
    put('qy.settings.prefs', { mode: 'business', fontScale: 1, reminder: { enabled: true, time: '08:00' }, pin: null });
  }, today);
  return today;
}

test('the grid carries the month figures the month card used to hold', async ({ page }) => {
  await seedBusiness(page);
  await page.goto('/#/');

  const grid = page.getByTestId('home-kpi');
  await expect(grid).toBeVisible();
  // The month card is gone: its money is read once, in the grid, and the cashbook keeps the period table.
  await expect(page.getByTestId('home-stats')).toHaveCount(0);
  await expect(page.getByTestId('kpi-net')).toContainText('الصافي');
  await expect(page.getByTestId('kpi-owed')).toContainText('الديون التي لك');
  await expect(page.getByTestId('kpi-owe')).toContainText('الديون التي عليك');
});

test('the week card counts the people on each side and draws the last seven days', async ({ page }) => {
  await seedBusiness(page);
  await page.goto('/#/');

  const week = page.getByTestId('home-week');
  await expect(week).toBeVisible();
  await expect(week).toContainText('آخر 7 أيام');
  // The counts are said once, in the two labelled cells, not twice.
  await expect(week.getByTestId('home-week-debtors')).toContainText('1');
  await expect(week.getByTestId('home-week-creditors')).toContainText('1');
  await expect(week.getByTestId('home-week-debtors')).toContainText('عملاء');
  await expect(week.getByTestId('home-week-creditors')).toContainText('موردون');
  await expect(week.getByTestId('home-week-chart')).toBeVisible();
  await expect(week.getByTestId('home-week-empty')).toHaveCount(0);
  // Seven days, the last of them today.
  await expect(week.locator('.qy-week__day')).toHaveCount(7);
});

test('the personal book says its own words for the same two cards', async ({ page }) => {
  const today = await seedBusiness(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'qy.settings.prefs',
      JSON.stringify({ v: 1, data: { mode: 'personal', fontScale: 1, reminder: { enabled: true, time: '08:00' }, pin: null } }),
    );
  });
  await page.goto('/#/');
  expect(today).not.toBe('');

  // The grid speaks the personal book's words, and the shop's words are gone with it.
  const grid = page.getByTestId('home-kpi');
  await expect(grid).toContainText('الديون التي لك');
  await expect(grid).not.toContainText('العملاء');

  const week = page.getByTestId('home-week');
  await expect(week.getByTestId('home-week-debtors')).toContainText('عليهم دين');
  await expect(week.getByTestId('home-week-creditors')).toContainText('لهم دين');
});
