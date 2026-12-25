import { expect, test } from '@playwright/test';

/**
 * The aging card, seeded with the two receivables that made it lie: سالم owes 400.00 from 15/09/2026 and
 * 1,200.50 from 15/11/2026. The older money belongs in +90 and must stay there; it used to fall into 0–30 as
 * soon as the second receivable existed, so the merchant chased a debt the card said was fresh.
 */
const PARTY = {
  id: 'p-salem',
  name: 'سالم',
  phone: '777123456',
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

const entry = (
  id: string,
  amountMinor: number,
  entryDate: string,
  dueDate: string | null,
  createdAt: number,
): Record<string, unknown> => ({
  id,
  reference: 'D-' + id.padStart(6, '0'),
  type: 'DEBT',
  partyId: PARTY.id,
  side: 'RECEIVABLE',
  currency: 'YER',
  amountMinor,
  entryDate,
  dueDate,
  description: null,
  createdAt,
  reversesEntryId: null,
  correctionOfId: null,
  actor: 'local',
  purpose: 'SALE',
});

test.describe('the aging card with two receivables for one person', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('keeps the oldest money in +90', async ({ page }) => {
    // The first run leaves a book name, which is what the app reads as "this install is set up".
    await page.goto('/#/onboarding');
    await page.evaluate(
      (payload) => {
        const put = (key: string, data: unknown): void =>
          localStorage.setItem(key, JSON.stringify({ v: 1, data }));
        put('qy.settings.business', payload.book);
        put('qy.debts.parties', payload.parties);
        put('qy.debts.entries', payload.entries);
        put('qy.debts.allocations', []);
        put('qy.debts.counters', { entry: 2 });
      },
      {
        book: {
          name: 'بقانة البركة',
          country: 'YE',
          createdAt: 1,
          defaultCurrency: 'YER',
          fxBase: '',
          registry: '5512',
        },
        parties: [PARTY],
        entries: [
          entry('1', 40_000, '2026-09-15', '2026-09-15', 10),
          entry('2', 120_050, '2026-11-15', '2026-12-15', 20),
        ],
      },
    );

    await page.goto('/#/');
    const card = page.getByTestId('dashboard-aging');
    await expect(card).toBeVisible();

    await expect(card.getByTestId('aging-bucket-d90')).toContainText('400');
    await expect(card.getByTestId('aging-bucket-d0')).toContainText('1,200.50');
    await expect(card.getByTestId('aging-bucket-d90')).not.toContainText('1,600.50');
  });
});
