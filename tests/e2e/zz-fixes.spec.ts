import { test, type Page } from '@playwright/test';

/** Temporary: renders the three corrected numbers so a human can look at them. */

const today = (): string => new Date().toISOString().slice(0, 10);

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
      ],
      transfers: [],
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

  // 2. The budget line must count the cashbook's own category name.
  await page.goto('/#/budgets');
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'shots/fix3-budget.png', fullPage: false });
});
