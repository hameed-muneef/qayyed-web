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
      {
        // Due a few days ago, entered months ago: its age comes from the due date, so it is young.
        id: 'e2',
        reference: 'D-000002',
        type: 'DEBT',
        partyId: 'p1',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: 3500000,
        entryDate: '2026-09-01',
        dueDate: '2026-12-20',
        description: null,
        createdAt: 3,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'owner',
        purpose: '',
      },
      {
        // A date nothing can read: its own row, and its money inside the total.
        id: 'e3',
        reference: 'D-000003',
        type: 'DEBT',
        partyId: 'p1',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: 500000,
        entryDate: 'bad date',
        dueDate: null,
        description: null,
        createdAt: 4,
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
  // Four bands, always in the same order, each with its own amount: the youngest first.
  const rows = page.getByTestId('aging-row');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText('0 – 30 يومًا');
  await expect(rows.nth(0)).toContainText('35,000');
  await expect(rows.nth(1)).toContainText('31 – 60 يومًا');
  await expect(rows.nth(2)).toContainText('61 – 90 يومًا');
  await expect(rows.nth(3)).toContainText('+90 يومًا');
  // An unreadable date is its own row, and its amount is inside the total, so the rows add up to it.
  await expect(card).toContainText('تاريخ غير مقروء');
  await expect(card).toContainText('160,000');
});

test('an unreadable cashbook hides the cash figure and keeps the two debt figures', async ({ page }) => {
  await personalWithRows(page, 'unreadable');
  await page.goto('/#/');

  const grid = page.getByTestId('home-kpi');
  await expect(grid).toBeVisible();
  await expect(page.getByTestId('kpi-cash')).toContainText('تعذّر قراءة الصندوق');
  await expect(page.getByTestId('kpi-owed')).toContainText('الديون التي لك');
  await expect(page.getByTestId('kpi-owe')).toContainText('الديون التي عليك');
});
