import { expect, test, type Page } from '@playwright/test';

/**
 * The home debt composer's party picker.
 *
 * It used to render a `<select>` with no empty option, so with nothing chosen the browser showed the first party's name
 * while the state held none — and the save then refused with «اختر الشخص أو العميل أولاً.» over a name the merchant could
 * see on screen. These three assertions pin the shape of the fix: the placeholder on open, the name only after a pick,
 * and the refusal still guarding a save with nobody chosen.
 */

const PARTY = {
  id: 'p1',
  name: 'سامي',
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

const SECOND = { ...PARTY, id: 'p2', name: 'أحمد علي' };

const BOOK = {
  name: 'بقالة النور',
  country: 'EG',
  createdAt: 1,
  defaultCurrency: 'EGP',
  fxBase: 'EGP',
};

/** A book that has been through the first run, with two parties and no entries. */
async function seedBook(page: Page): Promise<void> {
  await page.goto('/#/onboarding');
  await page.evaluate(
    (payload) => {
      const put = (key: string, data: unknown): void =>
        localStorage.setItem(key, JSON.stringify({ v: 1, data }));
      put('qy.settings.business', payload.book);
      put('qy.debts.parties', [payload.party, payload.second]);
      put('qy.debts.entries', []);
      put('qy.debts.allocations', []);
      put('qy.debts.counters', { entry: 0 });
    },
    { book: BOOK, party: PARTY, second: SECOND },
  );
  await page.goto('/#/');
}

test.describe('the home debt composer picks a party honestly', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('carries a real empty option, shows a name only when one is picked, and refuses a save with nobody chosen', async ({
    page,
  }) => {
    await seedBook(page);
    await page.getByTestId('quick-btn-debt').click();

    const sheet = page.getByRole('dialog', { name: 'إضافة دين جديد' });
    await expect(sheet).toBeVisible();
    const select = sheet.getByTestId('quick-debt-party-select');

    // The empty option exists and is first: that is what the browser shows when the state holds no party, instead of
    // printing the first party's name over an empty state.
    await expect(select.locator('option')).toHaveText(['اختر الشخص', 'سامي', 'أحمد علي']);
    expect(await select.locator('option').first().getAttribute('value')).toBe('');

    // Choosing it is choosing nobody: the screen says «اختر الشخص», and the save is refused in words, writing nothing.
    await select.selectOption('');
    await expect(select).toHaveValue('');
    await expect(select.locator('option:checked')).toHaveText('اختر الشخص');
    await sheet.getByLabel(/المبلغ/).fill('500');
    await sheet.getByRole('button', { name: /حفظ/ }).first().click();
    await expect(sheet.getByText('اختر الشخص أو العميل أولاً.')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('qy.debts.entries'))).toBe(
      JSON.stringify({ v: 1, data: [] }),
    );

    // A pick is what puts a name on the screen, and the same save then goes through.
    await select.selectOption('p2');
    await expect(select).toHaveValue('p2');
    await expect(select.locator('option:checked')).toHaveText('أحمد علي');
    await sheet.getByRole('button', { name: /حفظ/ }).first().click();
    await expect(sheet).toBeHidden();
  });
});
