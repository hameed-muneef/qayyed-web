import { expect, test } from './fixtures';

/**
 * At a doubled text size nothing is cut.
 *
 * The reference on a row is a figure the merchant reads off the screen, so a clipped reference is lost data,
 * not a cosmetic flaw. This walks the screens that carry numbers and references and asserts that no element
 * draws more content than the box it sits in, and that every reference is present in full.
 */

/** The elements that carry a figure the merchant reads: a reference, a date, an amount, a total. */
const CARRIERS = '.qy-tx__ref, .qy-tx__meta, .qy-tx__amount, .qy-report__table td, .qy-report__item-facts dd, .qy-budgets__total-value';

async function clipped(page: import('./fixtures').Page): Promise<string[]> {
  return page.evaluate((selector) => {
    const out: string[] = [];
    for (const element of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      // A value that wraps is as broken as one that is cut: it needs more than one box to be drawn.
      if (element.scrollWidth > element.clientWidth + 1 || element.getClientRects().length > 1) {
        out.push((element.textContent ?? '').trim().slice(0, 40));
      }
    }
    return out;
  }, CARRIERS);
}

/** A book with rows, so the home screen has references on it. */
async function seedRows(page: import('./fixtures').Page): Promise<void> {
  await page.addInitScript(() => {
    const put = (key: string, data: unknown): void => {
      localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    };
    put('qy.business.debts.parties', [
      {
        id: 'p1',
        name: 'مؤسسة النور',
        phone: null,
        isCustomer: true,
        isSupplier: false,
        archivedAt: null,
        createdAt: 1,
      },
    ]);
    put('qy.business.debts.entries', [
      {
        id: 'e1',
        reference: 'D-000004',
        type: 'DEBT',
        partyId: 'p1',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: 8000000,
        entryDate: '2026-12-05',
        dueDate: null,
        description: null,
        createdAt: 2,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'owner',
        purpose: '',
      },
    ]);
    put('qy.business.debts.allocations', []);
    put('qy.business.debts.audit', []);
  });
}

async function atDoubleText(page: import('./fixtures').Page, route: string): Promise<void> {
  await page.goto('/#/' + route);
  await page.addStyleTag({ content: 'html{font-size:32px}' });
  await page.evaluate(() => {
    document.documentElement.dataset.fontScale = '2';
  });
  await page.waitForTimeout(400);
}

test('the home rows keep every reference whole at a doubled text size', async ({ page }) => {
  await seedRows(page);
  await atDoubleText(page, '');

  const refs = page.locator('.qy-tx__ref');
  await expect(refs.first()).toBeVisible();
  const texts = await refs.allTextContents();
  for (const text of texts) expect(text).toMatch(/^[A-Z]-\d{6}$/);

  expect(await clipped(page)).toEqual([]);
});

test('the statement and the budgets keep their figures whole at a doubled text size', async ({ page }) => {
  await atDoubleText(page, 'debts');
  expect(await clipped(page)).toEqual([]);

  await atDoubleText(page, 'budgets');
  expect(await clipped(page)).toEqual([]);
});
