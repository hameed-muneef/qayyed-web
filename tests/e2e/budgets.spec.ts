import { expect, test, type Page } from './fixtures';

/**
 * The budgets journeys. Assertions read the store, not just the screen: a saved budget is checked by what
 * `qy.budgets.books` holds, and the refusal cases are checked by the book not changing.
 */

async function stored(page: Page, key: string): Promise<unknown> {
  return page.evaluate((name) => {
    const raw = localStorage.getItem(name);
    return raw === null ? null : JSON.parse(raw);
  }, key);
}

interface StoredBudget {
  id: string;
  name: string;
  currency: string;
  period: { start: string; end: string };
  lines: { category: string; budgetedMinor: number; responsible: string }[];
}

async function fillLine(page: Page, index: number, category: string, amount: string): Promise<void> {
  await page.getByLabel('الصنف').nth(index).fill(category);
  await page.getByLabel('المبلغ المخطَّط').nth(index).fill(amount);
}

test('a budget is saved with its cap, its period and its lines', async ({ page }) => {
  await page.goto('/#/budgets');

  // A book whose cashbook has never been written has really spent nothing: that is a zero, not "not counted".
  await expect(page.getByTestId('spending-unavailable')).toHaveCount(0);

  await page.getByRole('button', { name: 'ميزانية جديدة' }).click();
  await page.getByLabel('اسم الميزانية').fill('ميزانية البيت');
  await fillLine(page, 0, 'بقالة', '1000.00');
  await page.getByRole('button', { name: 'إضافة بند' }).click();
  await fillLine(page, 1, 'مواصلات', '200.00');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();

  await expect(page.getByTestId('budget-card')).toBeVisible();
  await expect(page.getByTestId('budget-planned')).toContainText('1,200');
  // Nothing has been typed in the cashbook, so the book has really spent nothing: a zero, not "not counted".
  await expect(page.getByTestId('budget-spent')).toContainText('0');
  await expect(page.getByTestId('budget-remaining')).toContainText('1,200');

  const books = (await stored(page, 'qy.business.budgets.books')) as { data: StoredBudget[] };
  expect(books.data).toHaveLength(1);
  const budget = books.data[0];
  expect(budget?.name).toBe('ميزانية البيت');
  expect(budget?.currency).toBe('YER');
  expect(budget?.period.start).toMatch(/^\d{4}-\d{2}-01$/);
  expect(budget?.period.end).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(budget?.lines.map((line) => line.category)).toEqual(['بقالة', 'مواصلات']);
  expect(budget?.lines.map((line) => line.budgetedMinor)).toEqual([100000, 20000]);
});

test('a duplicate category is refused and the stored budget does not change', async ({ page }) => {
  await page.goto('/#/budgets');
  await page.getByRole('button', { name: 'ميزانية جديدة' }).click();
  await page.getByLabel('اسم الميزانية').fill('ميزانية المحل');
  await fillLine(page, 0, 'بقالة', '500.00');
  await page.getByRole('button', { name: 'إضافة بند' }).click();
  await fillLine(page, 1, 'بقاله', '100.00');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();

  await expect(page.getByTestId('refusal')).toHaveText('هذا الصنف موجود في الميزانية مرتين.');
  expect(await stored(page, 'qy.business.budgets.books')).toBeNull();

  // Fix the second line and save: the refusal was not a dead end.
  await page.getByLabel('الصنف').nth(1).fill('كهرباء');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  const books = (await stored(page, 'qy.business.budgets.books')) as { data: StoredBudget[] };
  expect(books.data[0]?.lines.map((line) => line.category)).toEqual(['بقالة', 'كهرباء']);
});

test('an existing budget is edited and the store keeps the new cap', async ({ page }) => {
  await page.goto('/#/budgets');
  await page.getByRole('button', { name: 'ميزانية جديدة' }).click();
  await page.getByLabel('اسم الميزانية').fill('ميزانية السفر');
  await fillLine(page, 0, 'تذاكر', '3000.00');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();

  await page.getByRole('button', { name: 'تعديل' }).click();
  await page.getByLabel('المبلغ المخطَّط').first().fill('3500.00');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();

  const books = (await stored(page, 'qy.business.budgets.books')) as { data: StoredBudget[] };
  expect(books.data).toHaveLength(1);
  expect(books.data[0]?.lines[0]?.budgetedMinor).toBe(350000);
});

test('damaged budget data is named, not shown as an empty book', async ({ page }) => {
  await page.goto('/#/budgets');
  await page.evaluate(() => {
    localStorage.setItem('qy.business.budgets.books', JSON.stringify({ v: 1, data: [{ nonsense: true }] }));
  });
  await page.reload();

  await expect(page.getByTestId('damaged-data')).toBeVisible();
  await expect(page.getByText('لا توجد ميزانية بعد')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ميزانية جديدة' })).toHaveCount(0);
});

test('the budgets screen reads at font scale 2.0 without sideways scroll', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/budgets');
  await page.getByRole('button', { name: 'ميزانية جديدة' }).click();
  await page.getByLabel('اسم الميزانية').fill('ميزانية البيت والسفر الطويل');
  await fillLine(page, 0, 'بقالة ومواد التنظيف', '1000.00');
  await page.getByRole('button', { name: 'إضافة بند' }).click();
  await fillLine(page, 1, 'مواصلات', '200.00');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.getByTestId('budget-line').first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('budgets-rtl-2x.png'), fullPage: true });
});
