import { test, type Page } from '@playwright/test';

/** Temporary: the month view at 360 and at 1280, so a human can see the figures. */

const PARTY = {
  id: 'p1',
  name: 'أحمد علي',
  phone: '777123456',
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

const base = {
  partyId: 'p1',
  side: 'RECEIVABLE',
  currency: 'YER',
  dueDate: null,
  description: null,
  reversesEntryId: null,
  correctionOfId: null,
  actor: 'owner',
  purpose: '',
};

const ENTRIES = [
  {
    ...base,
    id: 'n1',
    reference: 'D-000001',
    type: 'DEBT',
    amountMinor: 120050,
    entryDate: '2026-11-15',
    dueDate: '2026-12-15',
    createdAt: 1,
  },
  {
    ...base,
    id: 'n2',
    reference: 'P-000002',
    type: 'PAYMENT',
    amountMinor: 50025,
    entryDate: '2026-12-01',
    createdAt: 2,
  },
];

async function open(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: width < 500 ? 800 : 1000 });
  await page.addInitScript(
    (payload) => {
      const put = (key: string, data: unknown): void =>
        localStorage.setItem(key, JSON.stringify({ v: 1, data }));
      put('qy.debts.parties', [payload.party]);
      put('qy.debts.entries', payload.entries);
      put('qy.debts.allocations', []);
      put('qy.settings.business', {
        name: 'بقانة البركة',
        country: 'YE',
        createdAt: 1,
        defaultCurrency: 'YER',
        fxBase: '',
        registry: '5512',
      });
    },
    { party: PARTY, entries: ENTRIES },
  );
  await page.goto('/#/debts');
  await page
    .getByTestId('party-row')
    .filter({ hasText: 'أحمد علي' })
    .getByRole('button')
    .first()
    .click({ timeout: 15_000 });
  await page.getByText('هذا الشهر').first().click();
  await page.waitForTimeout(500);
}

test('batch1: the month view on a phone', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, 390);
  await page.getByTestId('statement-sheet').screenshot({ path: 'shots/batch1-month-phone.png' });
});

test('batch1: the month view on a wide screen', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, 1280);
  await page.getByTestId('statement-sheet').screenshot({ path: 'shots/batch1-month-desktop.png' });
});
