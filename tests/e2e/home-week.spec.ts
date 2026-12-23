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

test('the shop has its month block between the two buttons and the cashbook', async ({ page }) => {
  await seedBusiness(page);
  await page.goto('/#/');

  const stats = page.getByTestId('home-stats');
  await expect(stats).toBeVisible();
  await expect(stats).toHaveAttribute('data-variant', 'business');
  await expect(stats).toContainText('ملخص هذا الشهر');
  await expect(stats).toContainText('دُفِعَ لي هذا الشهر');
  await expect(stats).toContainText('مشتريات من الموردين');
  // The shop's two figures: what it was paid this month, and what it bought from suppliers.
  await expect(stats).toContainText('3,000');
  await expect(stats).toContainText('5,000');
  // No period chips in the shop: its block is the month (Screens.kt:959-963).
  await expect(stats.getByRole('button')).toHaveCount(0);
});

test('the week card counts the people on each side and draws the last seven days', async ({ page }) => {
  await seedBusiness(page);
  await page.goto('/#/');

  const week = page.getByTestId('home-week');
  await expect(week).toBeVisible();
  await expect(week).toContainText('آخر 7 أيام');
  await expect(week).toContainText('عميل واحد عليه دين');
  await expect(week).toContainText('مورد واحد له دين');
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

  const stats = page.getByTestId('home-stats');
  await expect(stats).toHaveAttribute('data-variant', 'personal');
  await expect(stats).toContainText('إحصائيات');
  await expect(stats).toContainText('هذا الشهر');

  const week = page.getByTestId('home-week');
  await expect(week).toContainText('شخص واحد عليه دين');
  await expect(week).toContainText('شخص واحد له دين');
});
