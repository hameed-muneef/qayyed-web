import { test, type Page } from '@playwright/test';

/** Temporary: renders the three corrected numbers so a human can look at them. */

const PARTY = {
  id: 'p1',
  name: 'بقانة البركة',
  phone: '777123456',
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

const entry = (over: Record<string, unknown>) => ({
  reference: 'D-000001',
  type: 'DEBT',
  partyId: 'p1',
  side: 'RECEIVABLE',
  currency: 'YER',
  amountMinor: 120050,
  entryDate: '2026-12-15',
  dueDate: null,
  description: null,
  createdAt: 1,
  reversesEntryId: null,
  correctionOfId: null,
  actor: 'owner',
  purpose: '',
  ...over,
});

async function seed(page: Page): Promise<void> {
  await page.addInitScript(
    (payload) => {
      const put = (key: string, data: unknown): void =>
        localStorage.setItem(key, JSON.stringify({ v: 1, data }));
      put('qy.debts.parties', payload.parties);
      put('qy.debts.entries', payload.entries);
      put('qy.debts.allocations', []);
      put('qy.budgets.books', payload.budgets);
      put('qy.cashbook.entries', payload.cash);
      put('qy.cashbook.transfers', payload.transfers);
      put('qy.settings.prefs', {
        mode: 'business',
        fontScale: 1,
        reminder: { enabled: false, time: '08:00' },
        pin: null,
      });
      put('qy.settings.business', {
        name: 'بقانة البركة',
        country: 'YE',
        createdAt: 1,
        defaultCurrency: 'YER',
        fxBase: '',
        registry: '5512',
      });
    },
    {
      parties: [PARTY],
      entries: [
        entry({ id: 'e1', reference: 'D-000001', amountMinor: 120050, createdAt: 1 }),
        entry({
          id: 'e2',
          reference: 'P-000002',
          type: 'PAYMENT',
          amountMinor: 120050,
          entryDate: '2026-12-20',
          createdAt: 2,
        }),
      ],
      budgets: [
        {
          id: 'b1',
          name: 'ميزانية ديسمبر',
          currency: 'YER',
          period: { start: '2026-12-01', end: '2026-12-31' },
          lines: [{ category: 'إيجار المحل', budgetedMinor: 500000, responsible: '', partyId: null }],
        },
      ],
      cash: [
        {
          id: 'c1',
          kind: 'EXPENSE',
          category: 'إيجار ومرافق',
          currency: 'YER',
          amountMinor: 125075,
          dateIso: '2026-12-10',
          note: 'إيجار / كهرباء',
          party: null,
          method: 'cash',
          cancelled: false,
          cancelledAt: null,
        },
        {
          id: 'c2',
          kind: 'INCOME',
          category: 'مبيعات',
          currency: 'YER',
          amountMinor: 415025,
          dateIso: '2026-12-25',
          note: null,
          party: null,
          method: 'cash',
          cancelled: false,
          cancelledAt: null,
        },
      ],
      transfers: [
        {
          id: 't1',
          dateIso: '2026-12-25',
          currency: 'YER',
          amountMinor: 200000,
          from: 'drawer',
          to: 'bank',
          note: null,
          cancelled: false,
        },
      ],
    },
  );
}

test('fixes: the three corrected numbers', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await seed(page);

  // 1. A payment saved without allocating: the list must not still say the money is owed.
  await page.goto('/#/debts');
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'shots/fix1-debts.png', fullPage: false });

  // 2. A closing on a day with a transfer: the stored revision is the drawer, not the drawer plus the bank.
  await page.goto('/#/cashbook');
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'جرد وإغلاق' }).first().click();
  await page.waitForTimeout(400);
  const counted = page.locator('input[inputmode="decimal"], input[type="text"]').last();
  await counted.fill('2150.25');
  await page.waitForTimeout(300);
  // Save it: the revision the app stores must be the figure the panel just showed, not the drawer plus the bank.
  await page.getByRole('button', { name: 'حفظ الإغلاق' }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'shots/fix2-closing-saved.png', fullPage: false });

  // 3. The budget line must count the cashbook's own category name.
  await page.goto('/#/budgets');
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'shots/fix3-budget.png', fullPage: false });
});
