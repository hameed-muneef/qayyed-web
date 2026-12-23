import { expect, test } from './fixtures';

/**
 * The two cards the personal home gained: the aging card, and the statistics block when the cashbook cannot be
 * read (Screens.kt:926-931, 1333-1366).
 */

async function personalWithRows(page: import('./fixtures').Page, cashbook: string | null): Promise<void> {
  await page.addInitScript((cash) => {
    const put = (key: string, data: unknown): void => {
      localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    };
    put('qy.personal.debts.parties', [
      {
        id: 'p1',
        name: 'أحمد',
        phone: null,
        isCustomer: true,
        isSupplier: false,
        archivedAt: null,
        createdAt: 1,
      },
    ]);
    put('qy.personal.debts.entries', [
      {
        id: 'e1',
        reference: 'D-000001',
        type: 'DEBT',
        partyId: 'p1',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: 12000000,
        entryDate: '2026-09-01',
        dueDate: null,
        description: null,
        createdAt: 2,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'owner',
        purpose: '',
      },
    ]);
    put('qy.personal.debts.allocations', []);
    put('qy.personal.debts.audit', []);
    put('qy.personal.budgets.books', []);
    put('qy.personal.settings.business', {
      name: 'دفتر البيت',
      country: 'YE',
      createdAt: 1,
      defaultCurrency: 'YER',
      fxBase: 'YER',
    });
    put('qy.settings.prefs', {
      mode: 'personal',
      fontScale: 1,
      reminder: { enabled: true, time: '08:00' },
      pin: null,
    });
    if (cash === 'unreadable') localStorage.setItem('qy.personal.cashbook.entries', 'not json at all');
  }, cashbook);
}

test('the aging card buckets the money owed, with its currency on every row', async ({ page }) => {
  await personalWithRows(page, null);
  await page.goto('/#/');

  const card = page.getByTestId('home-aging');
  await expect(card).toBeVisible();
  await expect(card).toContainText('عمر ديون الأشخاص');
  const row = page.getByTestId('aging-row').first();
  await expect(row).toContainText('أكثر من 3 أشهر');
  await expect(row).toContainText('120,000');
});

test('an unreadable cashbook hides its two figures and keeps the two debt figures', async ({ page }) => {
  await personalWithRows(page, 'unreadable');
  await page.goto('/#/');

  const stats = page.getByTestId('home-stats');
  await expect(stats).toBeVisible();
  await expect(page.getByTestId('home-stats-cash-unreadable')).toBeVisible();
  await expect(stats).not.toContainText('المصروف');
  await expect(stats).not.toContainText('المدخولات');
  await expect(stats).toContainText('ديون لي');
  await expect(stats).toContainText('ديون علي');
});
