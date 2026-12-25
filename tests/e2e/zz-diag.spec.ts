import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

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
  amountMinor: 12000000,
  entryDate: '2026-12-05',
  dueDate: null,
  description: null,
  createdAt: 1,
  reversesEntryId: null,
  correctionOfId: null,
  actor: 'owner',
  purpose: '',
  ...over,
});

const ENTRIES = [
  entry({ id: 'e1', reference: 'D-000001', amountMinor: 12000000, description: 'بضاعة آجلة', createdAt: 1 }),
  entry({
    id: 'e2',
    reference: 'P-000002',
    type: 'PAYMENT',
    amountMinor: 4000000,
    entryDate: '2026-12-10',
    createdAt: 2,
  }),
  entry({ id: 'e3', reference: 'D-000003', amountMinor: 450000, entryDate: '2026-12-15', createdAt: 3 }),
  entry({
    id: 'e4',
    reference: 'R-000004',
    type: 'REVERSAL',
    amountMinor: 450000,
    entryDate: '2026-12-16',
    createdAt: 4,
    reversesEntryId: 'e3',
  }),
];

const BUDGET = {
  id: 'b1',
  name: 'ميزانية ديسمبر',
  currency: 'YER',
  period: { start: '2026-12-01', end: '2026-12-31' },
  lines: [
    { category: 'بضاعة', budgetedMinor: 500000, responsible: 'حميد', partyId: null },
    { category: 'إيجار', budgetedMinor: 200000, responsible: '', partyId: null },
  ],
};

const CASH = [
  {
    id: 'c1',
    kind: 'EXPENSE',
    category: 'بضاعة',
    currency: 'YER',
    amountMinor: 420000,
    dateIso: '2026-12-10',
    note: null,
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
    amountMinor: 900000,
    dateIso: '2026-12-11',
    note: null,
    party: null,
    method: 'cash',
    cancelled: false,
    cancelledAt: null,
  },
];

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
      put('qy.settings.business', {
        name: 'بقانة البركة',
        country: 'YE',
        createdAt: 1,
        defaultCurrency: 'YER',
        fxBase: '',
        registry: '5512',
      });
    },
    { parties: [PARTY], entries: ENTRIES, budgets: [BUDGET], cash: CASH },
  );
}

async function openStatement(page: Page): Promise<void> {
  await seed(page);
  await page.goto('/#/debts');
  // The party's own row, not the shop's name in the shell: the shop is called بقانة البركة too, and the first
  // match on the page was that name, so the click went nowhere.
  await page.getByTestId('party-row').filter({ hasText: 'بقانة البركة' }).getByRole('button').first().click();
  await expect(page.getByTestId('statement-table')).toBeVisible();
}

/** The column labels alone: a money column carries the currency's name on a second line, and that is not its title. */

test('diagnostic: what makes the statement wrap scroll at 360', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openStatement(page);
  const report = await page.evaluate(() => {
    const wrap = document.querySelector('[data-testid="statement-sheet"] .qy-a4__table-wrap') as HTMLElement;
    const wrapRect = wrap.getBoundingClientRect();
    const out: string[] = ['wrap client=' + wrap.clientWidth + ' scroll=' + wrap.scrollWidth];
    wrap.querySelectorAll('*').forEach((el) => {
      const node = el as HTMLElement;
      const rect = node.getBoundingClientRect();
      const right = Math.round(rect.right - wrapRect.right);
      const left = Math.round(wrapRect.left - rect.left);
      if (right > 0 || left > 0) {
        const cs = getComputedStyle(node);
        out.push(
          'OVER r=' +
            right +
            ' l=' +
            left +
            ' <' +
            node.tagName.toLowerCase() +
            ' class="' +
            node.className +
            '"> "' +
            (node.textContent ?? '').slice(0, 30) +
            '" w=' +
            Math.round(rect.width) +
            ' ws=' +
            cs.whiteSpace +
            ' fs=' +
            cs.fontSize,
        );
      }
    });
    return out.join('\n');
  });
  console.log('DIAG\n' + report);
  expect(true).toBe(true);
});
