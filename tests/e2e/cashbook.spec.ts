import { expect, test } from './fixtures';
import { CURRENCIES } from '../../src/domain/currencies';

const BOOK_KEY = 'qy.business.cashbook.entries';

/** The sign the app prints, whichever one it is: it must be the first character and never the last. */
const SIGNS = ['-', '\u2212', '+'];

async function amountIsland(page: import('./fixtures').Page, category: string) {
  return page
    .getByTestId(/^cashbook-row-/)
    .filter({ hasText: category })
    .locator('.qy-cash__amount-text');
}

/**
 * The cashbook journey, asserted on the figures rather than on the presence of a form: a row that is typed must
 * move the balance and today's figure, and a row that is cancelled must move them back. The numbers below are read
 * off the screen, so a screen that shows a stale or invented figure fails here.
 */
test('an income and an expense move the balance, and cancelling offers an undo that puts it back', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await page.goto('/#/cashbook');
  await expect(page.getByRole('heading', { name: 'الصندوق' }).first()).toBeVisible();
  await expect(page.getByTestId('cashbook-empty')).toBeVisible();

  // The currency is named here rather than assumed: what the form opens in is its own test.
  await page.getByTestId('cashbook-currency').selectOption('SAR');

  await page.getByTestId('cashbook-amount').fill('250');
  await page.getByTestId('cashbook-category').fill('مبيعات');
  await page.getByTestId('cashbook-party').fill('سالم');
  await page.getByTestId('cashbook-save').click();

  await expect(page.getByTestId('cashbook-balance-SAR')).toHaveText('250');

  await page.getByTestId('cashbook-kind-expense').click();
  await page.getByTestId('cashbook-amount').fill('100');
  await page.getByTestId('cashbook-category').fill('طعام');
  await page.getByTestId('cashbook-save').click();

  await expect(page.getByTestId('cashbook-balance-SAR')).toHaveText('150');
  await expect(page.getByTestId('cashbook-today-SAR')).toHaveText('150');

  // Cancelling the expense: it stops counting at once, and the offer to put it back appears.
  const expenseRow = page.getByTestId(/^cashbook-row-/).filter({ hasText: 'طعام' });
  await expenseRow.getByRole('button', { name: 'إلغاء الحركة' }).click();
  await expect(page.getByTestId('cashbook-balance-SAR')).toHaveText('250');
  await expect(page.getByTestId('cashbook-today-SAR')).toHaveText('250');
  await expect(expenseRow.getByText('ملغاة')).toBeVisible();
  await expect(page.getByTestId('cashbook-undo-offer')).toBeVisible();

  // Undo puts the row and the balance back exactly, and the row keeps its own buttons.
  await page.getByTestId('cashbook-undo').click();
  await expect(page.getByTestId('cashbook-undo-offer')).toBeHidden();
  await expect(page.getByTestId('cashbook-balance-SAR')).toHaveText('150');
  await expect(expenseRow.getByText('ملغاة')).toBeHidden();
  await expect(expenseRow.getByRole('button', { name: 'إلغاء الحركة' })).toBeVisible();

  expect(errors).toEqual([]);
});

test('the undo offer goes after ten seconds and the row stays cancelled', async ({ page }) => {
  await page.goto('/#/cashbook');
  await page.getByTestId('cashbook-currency').selectOption('SAR');
  await page.getByTestId('cashbook-amount').fill('250');
  await page.getByTestId('cashbook-category').fill('مبيعات');
  await page.getByTestId('cashbook-save').click();
  await page.getByTestId('cashbook-kind-expense').click();
  await page.getByTestId('cashbook-amount').fill('100');
  await page.getByTestId('cashbook-category').fill('طعام');
  await page.getByTestId('cashbook-save').click();

  await page
    .getByTestId(/^cashbook-row-/)
    .filter({ hasText: 'طعام' })
    .getByRole('button', { name: 'إلغاء الحركة' })
    .click();

  await expect(page.getByTestId('cashbook-undo-offer')).toBeVisible();
  await expect(page.getByTestId('cashbook-undo-offer')).toBeHidden({ timeout: 15_000 });
  await expect(page.getByTestId('cashbook-balance-SAR')).toHaveText('250');
  await expect(page.getByText('ملغاة')).toBeVisible();

  // Still cancelled after a reload: the row was written, not just hidden.
  await page.reload();
  await expect(page.getByTestId('cashbook-balance-SAR')).toHaveText('250');
  await expect(page.getByText('ملغاة')).toBeVisible();
});

test('a row amount is its own LTR island, unsigned, with the currency after it', async ({
  page,
}) => {
  await page.goto('/#/cashbook');

  // An expense with fractions in a two-decimal currency.
  await page.getByTestId('cashbook-kind-expense').click();
  await page.getByTestId('cashbook-amount').fill('1234.56');
  await page.getByTestId('cashbook-category').fill('إيجار');
  await page.getByTestId('cashbook-save').click();

  // An expense with fractions in a three-decimal currency.
  await page.getByTestId('cashbook-currency').selectOption('KWD');
  await page.getByTestId('cashbook-kind-expense').click();
  await page.getByTestId('cashbook-amount').fill('7.125');
  await page.getByTestId('cashbook-category').fill('صيانة');
  await page.getByTestId('cashbook-save').click();

  // And an income, which carries the other sign.
  await page.getByTestId('cashbook-currency').selectOption('SAR');
  await page.getByTestId('cashbook-kind-income').click();
  await page.getByTestId('cashbook-amount').fill('250');
  await page.getByTestId('cashbook-category').fill('مبيعات');
  await page.getByTestId('cashbook-save').click();

  for (const [category, hasFraction] of [
    ['إيجار', true],
    ['صيانة', true],
    ['مبيعات', false],
  ] as const) {
    const island = await amountIsland(page, category);
    const facts = await island.evaluate((node) => {
      const style = getComputedStyle(node);
      const text = node.firstChild as Text;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 1);
      const first = range.getBoundingClientRect();
      range.setStart(text, text.length - 1);
      range.setEnd(text, text.length);
      const last = range.getBoundingClientRect();
      return {
        direction: style.direction,
        unicodeBidi: style.unicodeBidi,
        firstChar: text.data.slice(0, 1),
        lastChar: text.data.slice(-1),
        firstLeft: first.left,
        lastLeft: last.left,
        whole: text.data,
      };
    });

    // Isolated and left-to-right: the element itself, not just the characters in it.
    expect(facts.direction).toBe('ltr');
    expect(facts.unicodeBidi).toBe('isolate');

    // No sign on a figure: the row's colour and its arrow carry the direction.
    expect(SIGNS).not.toContain(facts.firstChar);
    expect(SIGNS).not.toContain(facts.lastChar);
    expect(facts.firstLeft).toBeLessThan(facts.lastLeft);
    // A whole amount prints without a fraction, so only the fractional rows are asserted to carry one.
    expect(facts.whole.includes('.')).toBe(hasFraction);
  }

  // The currency is a step after the number, inside the same island: number then currency, in every currency.
  const pair = await page
    .getByTestId(/^cashbook-row-/)
    .filter({ hasText: 'إيجار' })
    .locator('.qy-figure')
    .evaluate((node) => Array.from(node.children).map((child) => child.className));
  expect(pair[0]).toContain('qy-cash__amount-text');
  expect(pair[1]).toContain('qy-cur');
});

test('a card says which way its balance stands instead of signing the figure', async ({ page }) => {
  await page.goto('/#/cashbook');
  await page.getByTestId('cashbook-currency').selectOption('SAR');

  // One expense and no income: the balance and today's figure are both negative.
  await page.getByTestId('cashbook-kind-expense').click();
  await page.getByTestId('cashbook-amount').fill('1234.56');
  await page.getByTestId('cashbook-category').fill('إيجار');
  await page.getByTestId('cashbook-save').click();

  for (const testId of ['cashbook-balance-SAR', 'cashbook-today-SAR']) {
    const facts = await page.getByTestId(testId).evaluate((node) => {
      const style = getComputedStyle(node);
      const text = node.firstChild as Text;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 1);
      const first = range.getBoundingClientRect();
      range.setStart(text, text.length - 1);
      range.setEnd(text, text.length);
      const last = range.getBoundingClientRect();
      return {
        direction: style.direction,
        unicodeBidi: style.unicodeBidi,
        firstChar: text.data.slice(0, 1),
        lastChar: text.data.slice(-1),
        firstLeft: first.left,
        lastLeft: last.left,
        whole: text.data,
      };
    });

    expect(facts.whole).toContain('1,234.56');
    expect(facts.direction).toBe('ltr');
    expect(facts.unicodeBidi).toBe('isolate');
    // No sign on the card's figure either: the card's own state carries the direction.
    expect(SIGNS).not.toContain(facts.firstChar);
    expect(SIGNS).not.toContain(facts.lastChar);
  }

  await expect(page.locator('.qy-cash__card').first()).toHaveAttribute('data-direction', 'out');
});

test('the screen carries no note about what the build does not include', async ({ page }) => {
  // A merchant reads the screen, not the project's scope: a missing feature simply is not drawn, and the
  // words "this delivery" never reach him.
  await page.goto('/#/cashbook');
  await expect(page.getByTestId('cashbook-scope-note')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('التسليم');
});

test('an unreadable book cannot be written over by the ordinary save', async ({ page }) => {
  await page.addInitScript((key) => {
    window.localStorage.setItem(key, 'not json at all');
  }, BOOK_KEY);

  await page.goto('/#/cashbook');
  await expect(page.getByTestId('cashbook-unreadable')).toBeVisible();

  await page.getByTestId('cashbook-amount').fill('50');
  await page.getByTestId('cashbook-category').fill('مبيعات');
  // The button is aria-disabled, which Playwright treats as unclickable; force the click a real finger can still
  // make, so the guard behind it is what gets tested rather than the attribute.
  await page.getByTestId('cashbook-save').click({ force: true });

  // The refusal is shown, nothing is written, and the unreadable bytes are still there, untouched.
  await expect(page.getByTestId('cashbook-error')).toBeVisible();
  await expect(page.getByTestId('cashbook-unreadable')).toBeVisible();
  await expect(page.getByTestId(/^cashbook-row-/)).toHaveCount(0);
  const stored = await page.evaluate((key) => window.localStorage.getItem(key), BOOK_KEY);
  expect(stored).toBe('not json at all');
});

test('an unreadable book says so instead of showing a zero', async ({ page }) => {
  await page.addInitScript((key) => {
    window.localStorage.setItem(key, 'not json at all');
  }, BOOK_KEY);

  await page.goto('/#/cashbook');
  await expect(page.getByTestId('cashbook-unreadable')).toBeVisible();
  await expect(page.getByTestId(/^cashbook-balance-/)).toHaveCount(0);
  await expect(page.getByTestId('cashbook-empty')).toBeHidden();
});

test('rows typed on the same day come back newest first', async ({ page }) => {
  await page.goto('/#/cashbook');

  for (const category of ['أول', 'ثاني', 'ثالث']) {
    await page.getByTestId('cashbook-kind-expense').click();
    await page.getByTestId('cashbook-amount').fill('10');
    await page.getByTestId('cashbook-category').fill(category);
    await page.getByTestId('cashbook-save').click();
  }

  const order = await page
    .locator('.qy-cash__row')
    .evaluateAll((rows) => rows.map((row) => row.textContent ?? ''));
  expect(order).toHaveLength(3);
  expect(order[0]).toContain('ثالث');
  expect(order[1]).toContain('ثاني');
  expect(order[2]).toContain('أول');
});

test('a refused amount says which field and writes nothing', async ({ page }) => {
  await page.goto('/#/cashbook');
  await page.getByTestId('cashbook-amount').fill('0');
  await page.getByTestId('cashbook-category').fill('مبيعات');
  await page.getByTestId('cashbook-save').click();

  await expect(page.getByTestId('cashbook-error')).toHaveText('اكتب مبلغًا صحيحًا أكبر من صفر.');
  await expect(page.getByTestId('cashbook-empty')).toBeVisible();
});

test('the form opens in the book currency from settings', async ({ page }) => {
  // Settings says the shop works in Egyptian pounds; the form must not argue with it.
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'qy.settings.business',
      JSON.stringify({
        v: 1,
        data: { name: 'بقالة النور', country: 'EG', createdAt: 1, defaultCurrency: 'EGP', fxBase: '' },
      }),
    );
  });
  await page.goto('/#/cashbook');
  await expect(page.getByTestId('cashbook-currency')).toHaveValue('EGP');
});

test('with no book currency the form opens in the app first currency, never a hardcoded one', async ({
  page,
}) => {
  await page.goto('/#/cashbook');
  await expect(page.getByTestId('cashbook-currency')).toHaveValue(CURRENCIES[0]?.code ?? '');
  await expect(page.getByTestId('cashbook-currency')).not.toHaveValue('SAR');
});

test('with no book currency but a remembered one, the form opens in the remembered currency', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('qy.business.cashbook.lastCurrency', JSON.stringify({ v: 1, data: 'KWD' }));
  });
  await page.goto('/#/cashbook');
  await expect(page.getByTestId('cashbook-currency')).toHaveValue('KWD');
});

test('a saved row remembers its currency for the next launch', async ({ page }) => {
  await page.goto('/#/cashbook');
  await page.getByTestId('cashbook-kind-expense').click();
  await page.getByTestId('cashbook-currency').selectOption('KWD');
  await page.getByTestId('cashbook-amount').fill('1.234');
  await page.getByTestId('cashbook-category').fill('مواصلات');
  await page.getByTestId('cashbook-save').click();
  // Unsigned: an expense-only book shows the figure, and the card's own state says which way it stands.
  await expect(page.getByTestId('cashbook-balance-KWD')).toHaveText('1.234');
  await expect(page.locator('.qy-cash__card').first()).toHaveAttribute('data-direction', 'out');

  await page.reload();
  await expect(page.getByTestId('cashbook-currency')).toHaveValue('KWD');
});

/** The category field offers the book's own list, and the personal book's list is not the commercial one. */
test('the category field offers the defaults of the book that is open', async ({ page }) => {
  await page.goto('/#/cashbook');
  await expect(page.getByTestId('cashbook-category')).toBeVisible();
  const income = await page
    .locator('#cashbook-categories option')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('value') ?? ''));
  expect(income).toContain('مبيعات نقدية');
  expect(income).toContain('رصيد افتتاحي');

  await page.getByTestId('cashbook-kind-expense').click();
  await expect(page.locator('#cashbook-categories option').first()).toBeAttached();
  const expense = await page
    .locator('#cashbook-categories option')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('value') ?? ''));
  expect(expense).toContain('بضاعة نقدية');
  expect(expense).not.toContain('رصيد افتتاحي');
});
