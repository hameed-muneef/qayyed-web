import { expect, test } from '@playwright/test';
import { pinBookClock } from './clock';

/**
 * «اسأل»: the six questions answered from the book on the device. The journey seeds a small book, walks in from the
 * home screen, asks three questions and reads the answers - a figure, the period it covers, and a plain refusal with
 * three examples when the question is not one of the six.
 */

const PARTY = {
  id: 'p1',
  name: 'أحمد',
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

function entry(id: string, amountMinor: number, type: string): Record<string, unknown> {
  return {
    id,
    reference: 'D-00000' + id.slice(-1),
    type,
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor,
    entryDate: '2026-12-20',
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'user',
    purpose: '',
  };
}

function cashRow(
  id: string,
  kind: string,
  category: string,
  amountMinor: number,
  dateIso: string,
): Record<string, unknown> {
  return {
    id,
    kind,
    category,
    currency: 'YER',
    amountMinor,
    dateIso,
    note: null,
    party: null,
    cancelled: false,
    cancelledAt: null,
    method: 'cash',
  };
}

async function seedBook(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/#/onboarding');
  await page.evaluate(
    (seed) => {
      const put = (key: string, data: unknown): void =>
        localStorage.setItem(key, JSON.stringify({ v: 1, data }));
      put('qy.settings.business', {
        name: 'بقانة البركة',
        country: 'YE',
        createdAt: 1,
        defaultCurrency: 'YER',
        fxBase: '',
        registry: '5512',
      });
      put('qy.debts.parties', [seed.party]);
      put('qy.debts.entries', seed.entries);
      put('qy.debts.allocations', []);
      put('qy.debts.counters', { entry: 2 });
      put('qy.cashbook.entries', seed.rows);
    },
    {
      party: PARTY,
      entries: [entry('d1', 2_000_000, 'DEBT'), entry('d2', 800_000, 'PAYMENT')],
      rows: [
        cashRow('c1', 'EXPENSE', 'بضاعة ومخزون', 450_000, '2026-12-24'),
        cashRow('c2', 'INCOME', 'مبيعات', 900_000, '2026-12-25'),
      ],
    },
  );
}

test.use({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 });

// The seeded book is dated December 2026, so the clock is pinned inside it.
test.beforeEach(async ({ page }) => {
  await pinBookClock(page);
});

test('asks a question, reads the answer and its period, and refuses what it does not know', async ({
  page,
}) => {
  await seedBook(page);

  // Reachable from the home screen, which is where he starts.
  await page.goto('/#/');
  await page.getByTestId('floating-bot-btn').click();
  await expect(page.getByTestId('ask-screen')).toBeVisible();

  // A party balance: 20,000 owed minus an 8,000 payment.
  await page.getByTestId('ask-input').fill('كم باقي عند أحمد؟');
  await page.getByTestId('ask-send').click();
  await expect(page.getByTestId('ask-headline')).toContainText('أحمد');
  await expect(page.getByTestId('ask-headline')).toContainText('12,000');
  await expect(page.getByTestId('ask-period')).toHaveText('حتى اليوم');

  // A month total, with the month and its days named.
  await page.getByTestId('ask-input').fill('كم صرفت الشهر ده؟');
  await page.getByTestId('ask-send').click();
  await expect(page.getByTestId('ask-headline')).toContainText('4,500');
  await expect(page.getByTestId('ask-period')).toContainText('ديسمبر');

  // The category he spent the most on, with its figure and the period.
  await page.getByTestId('ask-input').fill('أيش أكثر شيء صرفت عليه؟');
  await page.getByTestId('ask-send').click();
  await expect(page.getByTestId('ask-headline')).toContainText('بضاعة ومخزون');
  await expect(page.getByTestId('ask-headline')).toContainText('4,500');
  await expect(page.getByTestId('ask-period')).toContainText('هذا الشهر');
  await page.screenshot({ path: 'shots/ask-top-360.png' });

  // A day total.
  await page.getByTestId('ask-input').fill('كم صرفت أمس؟');
  await page.getByTestId('ask-send').click();
  await expect(page.getByTestId('ask-period')).toContainText('أمس');

  // Something it does not know: a plain refusal and the three examples.
  await page.getByTestId('ask-input').fill('كيف حال السوق اليوم');
  await page.getByTestId('ask-send').click();
  await expect(page.getByTestId('ask-headline')).toContainText('ما فهمت');
  await expect(page.getByTestId('ask-example')).toHaveCount(3);

  await page.screenshot({ path: 'shots/ask-360.png' });

  // A tapped example answers like a typed question.
  await page.getByTestId('ask-example').first().click();
  await expect(page.getByTestId('ask-period')).toHaveText('حتى اليوم');

  await page.screenshot({ path: 'shots/ask-answer-360.png' });
});
