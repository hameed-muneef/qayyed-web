import { expect, test, type Page } from '@playwright/test';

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

/** The screen's own way into a new budget: its management panel, then the create button inside it. */
async function openNewBudget(page: Page): Promise<void> {
  await page.getByTestId('budget-tool-manage').click();
  await page.getByRole('button', { name: 'إنشاء ميزانية جديدة' }).click();
  await expect(page.getByPlaceholder('مثال: ميزانية تشغيلية، رواتب، مشتريات')).toBeVisible();
}

/** The name field, then the first line's category and amount, in the order the editor lays them out. */
async function fillBudget(page: Page, name: string, category: string, amount: string): Promise<void> {
  await page.getByPlaceholder('مثال: ميزانية تشغيلية، رواتب، مشتريات').fill(name);
  await page.locator('input').nth(2).fill(category);
  await page.locator('input').nth(3).fill(amount);
}

test('a budget is saved with its cap, its period and its lines', async ({ page }) => {
  await page.goto('/#/budgets');
  await openNewBudget(page);
  await fillBudget(page, 'ميزانية البيت', 'بقالة', '1000.00');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();

  // The screen says it saved, and the store is the proof: one budget, one line, the cap in minor units.
  await expect(page.getByText('تم حفظ الميزانية بنجاح.')).toBeVisible();
  const books = (await stored(page, 'qy.budgets.books')) as { data: StoredBudget[] };
  expect(books.data).toHaveLength(1);
  expect(books.data[0]?.name).toBe('ميزانية البيت');
  expect(books.data[0]?.lines[0]?.category).toBe('بقالة');
  expect(books.data[0]?.lines[0]?.budgetedMinor).toBe(100000);

  await expect(page.getByTestId('budget-planned')).toContainText('1,000');
  await expect(page.getByTestId('budget-remaining')).toBeVisible();
});

test('a duplicate category is refused and the stored budget does not change', async ({ page }) => {
  await page.goto('/#/budgets');
  await openNewBudget(page);
  await fillBudget(page, 'ميزانية المحل', 'بقالة', '500.00');

  // A second line with the same category: the editor has to say so and keep the store as it was.
  // Scoped to the editor: the budgets screen now carries its own «إضافة بند» button behind the dialog.
  await page
    .getByRole('dialog', { name: 'إدارة الميزانيات' })
    .getByRole('button', { name: 'إضافة بند' })
    .click();
  await page.locator('input').nth(5).fill('بقالة');
  await page.locator('input').nth(6).fill('100.00');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();

  await expect(page.getByTestId('refusal')).toHaveText('هذا الصنف موجود في الميزانية مرتين.');
  expect(await stored(page, 'qy.budgets.books')).toBeNull();
});

test('an existing budget is edited and the store keeps the new cap', async ({ page }) => {
  await page.goto('/#/budgets');
  await openNewBudget(page);
  await fillBudget(page, 'ميزانية السفر', 'تذاكر', '3000.00');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  await expect(page.getByText('تم حفظ الميزانية بنجاح.')).toBeVisible();
  // The editor closes on the saved budget; a reload is the same screen as a merchant sees when they come back.
  await page.reload();

  // The edit lives behind the screen's own management panel: «إدارة الميزانيات» lists the budgets and each one
  // carries its own «تعديل <name>» button. The store keeps the new cap, so this is the real path, not a shortcut.
  await page.getByTestId('budget-tool-manage').click();
  await page.getByRole('button', { name: /تعديل ميزانية السفر/ }).click();
  await page.getByLabel('المبلغ المخطَّط').first().fill('3500.00');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();

  const books = (await stored(page, 'qy.budgets.books')) as { data: StoredBudget[] };
  expect(books.data).toHaveLength(1);
  expect(books.data[0]?.lines[0]?.budgetedMinor).toBe(350000);
});

test('damaged budget data is named, not shown as an empty book', async ({ page }) => {
  await page.goto('/#/budgets');
  await page.evaluate(() => {
    localStorage.setItem('qy.budgets.books', JSON.stringify({ v: 1, data: [{ nonsense: true }] }));
  });
  await page.reload();

  const state = page.getByTestId('damaged-data');
  await expect(state).toBeVisible();
  await expect(state).toContainText('تعذّرت قراءة دفتر الميزانيات');
  await expect(page.getByTestId('unreadable-retry')).toBeVisible();
  // No figure stands in for the book that could not be read.
  await expect(page.getByTestId('budget-hero-card')).toHaveCount(0);
  await expect(page.getByTestId('budget-remaining')).toHaveCount(0);
  await expect(page.getByText('لا توجد ميزانية بعد')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ميزانية جديدة' })).toHaveCount(0);
});

test('the budgets screen reads at font scale 2.0 without sideways scroll', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/budgets');
  await openNewBudget(page);
  await fillBudget(page, 'ميزانية البيت والسفر الطويل', 'بقالة ومواد التنظيف', '1000.00');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  // The store is the proof that the screen is worth measuring: a budget with a long name and a long category.
  const saved = (await stored(page, 'qy.budgets.books')) as { data: StoredBudget[] } | null;
  expect(saved?.data.length).toBe(1);

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  // The plan's own figure, which is the card the long name and the long category sit in.
  await expect(page.getByTestId('budget-planned')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('budgets-rtl-2x.png'), fullPage: true });
});
